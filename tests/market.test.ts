import assert from 'node:assert/strict';
import test from 'node:test';
import {loadServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  acceptTradeOffer,
  buyMarketListing,
  cancelMarketListing,
  cancelTradeOffer,
  countPendingIncomingTrades,
  createMarketListing,
  createTradeOffer,
  getPlayerInventory,
  rejectTradeOffer,
  sanitizeCosmeticIdList,
  sanitizeListingPriceShards,
  sanitizeTradeNote,
  sanitizeTradeShards,
  togglePlayerCosmeticEquip,
} from '../server/services/marketRepo.ts';

async function setupSeededTestDb() {
  const baseCfg = loadServerConfig();
  const db = createDatabase({
    ...baseCfg,
    databaseUrl: null,
    sqlitePath: ':memory:',
  });
  await runMigrations(db);
  const now = new Date().toISOString();

  const playerA = {
    userId: 'usr_player_a',
    uuid: '11111111111111111111111111111111',
    username: 'AliceMC',
    subject: 'ms_sub_a',
    shards: 500,
  };
  const playerB = {
    userId: 'usr_player_b',
    uuid: '22222222222222222222222222222222',
    username: 'BobMC',
    subject: 'ms_sub_b',
    shards: 1000,
  };

  for (const p of [playerA, playerB]) {
    await db.execute(
      `INSERT INTO maple_users (id, handle, handle_lower, email_verified, maple_account_completed, role, account_status, shards_balance, pending_shards_balance, created_at, updated_at)
       VALUES ($1, $2, $3, 1, 1, 'player', 'active', $4, 0, $5, $5)`,
      [p.userId, p.username, p.username.toLowerCase(), p.shards, now],
    );
    await db.execute(
      `INSERT INTO minecraft_entitlements (minecraft_uuid, current_username, skin_url, skin_variant, shards_balance, pending_shards_balance, created_at, updated_at)
       VALUES ($1, $2, 'https://mc-heads.net/avatar/Steve/64', 'classic', $3, 0, $4, $4)`,
      [p.uuid, p.username, p.shards, now],
    );
    await db.execute(
      `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'https://mc-heads.net/avatar/Steve/64', 'classic', 1, $6, $6)`,
      [`lmc_${p.userId}`, p.userId, p.subject, p.uuid, p.username, now],
    );
  }

  // Give Alice two cloaks (one equipped) and Bob one hat (equipped)
  await db.execute(
    `INSERT INTO minecraft_owned_cosmetics (id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped, status, granted_at)
     VALUES ('c1', $1, 'maple_cloak_ember', 'Ember Cloak', 'cloaks', 1, 'active', $2)`,
    [playerA.uuid, now],
  );
  await db.execute(
    `INSERT INTO minecraft_owned_cosmetics (id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped, status, granted_at)
     VALUES ('c2', $1, 'maple_cloak_frost', 'Frost Cloak', 'cloaks', 0, 'active', $2)`,
    [playerA.uuid, now],
  );
  await db.execute(
    `INSERT INTO minecraft_owned_cosmetics (id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped, status, granted_at)
     VALUES ('c3', $1, 'maple_hat_crown', 'Autumn Crown', 'hats', 1, 'active', $2)`,
    [playerB.uuid, now],
  );

  return {db, playerA, playerB};
}

test('pure market sanitizers validate bounds and strip control characters', () => {
  assert.equal(sanitizeListingPriceShards(250), 250);
  assert.equal(sanitizeListingPriceShards('1000'), 1000);
  assert.equal(sanitizeListingPriceShards(0), null);
  assert.equal(sanitizeListingPriceShards(-10), null);
  assert.equal(sanitizeListingPriceShards(12.5), null);
  assert.equal(sanitizeListingPriceShards(2_000_000), null);

  assert.equal(sanitizeTradeShards(undefined), 0);
  assert.equal(sanitizeTradeShards(0), 0);
  assert.equal(sanitizeTradeShards(300), 300);
  assert.equal(sanitizeTradeShards(-1), null);

  assert.deepEqual(sanitizeCosmeticIdList(['a', 'b', 'a', '  ']), ['a', 'b']);
  assert.equal(sanitizeCosmeticIdList(['1', '2', '3', '4', '5', '6', '7']), null);

  assert.equal(sanitizeTradeNote('  Swap capes?\u0000\n  '), 'Swap capes?');
  assert.equal(sanitizeTradeNote('   '), null);
});

test('equip toggle enforces ownership and one-equipped-per-kind', async () => {
  const {db, playerA} = await setupSeededTestDb();
  try {
    const denied = await togglePlayerCosmeticEquip(db, playerA.uuid, 'maple_hat_crown', true);
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.status, 403);

    const equipRes = await togglePlayerCosmeticEquip(db, playerA.uuid, 'maple_cloak_frost', true);
    assert.equal(equipRes.ok, true);

    const inv = await getPlayerInventory(db, playerA.uuid);
    const ember = inv.find((i) => i.cosmeticId === 'maple_cloak_ember');
    const frost = inv.find((i) => i.cosmeticId === 'maple_cloak_frost');
    assert.equal(ember?.equipped, false);
    assert.equal(frost?.equipped, true);
  } finally {
    await db.close();
  }
});

test('market listing prevents duplicates, enforces seller cancel auth, and transfers atomically on buy', async () => {
  const {db, playerA, playerB} = await setupSeededTestDb();
  try {
    const unowned = await createMarketListing(db, playerA.uuid, {
      cosmeticId: 'maple_hat_crown',
      priceShards: 100,
    });
    assert.equal(unowned.ok, false);

    const created = await createMarketListing(db, playerA.uuid, {
      cosmeticId: 'maple_cloak_ember',
      priceShards: 400,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const dup = await createMarketListing(db, playerA.uuid, {
      cosmeticId: 'maple_cloak_ember',
      priceShards: 300,
    });
    assert.equal(dup.ok, false);
    if (!dup.ok) assert.equal(dup.status, 409);

    const unauthorizedCancel = await cancelMarketListing(db, playerB.uuid, created.listing.id);
    assert.equal(unauthorizedCancel.ok, false);
    if (!unauthorizedCancel.ok) assert.equal(unauthorizedCancel.status, 403);

    const bought = await buyMarketListing(db, playerB.uuid, playerB.userId, created.listing.id);
    assert.equal(bought.ok, true);
    if (!bought.ok) return;
    assert.equal(bought.listing.status, 'sold');
    assert.equal(bought.buyerShardsBalance, 600);

    const bobInv = await getPlayerInventory(db, playerB.uuid);
    const movedCloak = bobInv.find((i) => i.cosmeticId === 'maple_cloak_ember');
    assert.ok(movedCloak, 'Bob should own Ember Cloak after buy');
    assert.equal(movedCloak?.equipped, false, 'Transferred cosmetic must start unequipped');

    const aliceEnt = await db.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [playerA.uuid],
    );
    const aliceUser = await db.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM maple_users WHERE id = $1`,
      [playerA.userId],
    );
    assert.equal(aliceEnt?.shards_balance, 900);
    assert.equal(aliceUser?.shards_balance, 900);
  } finally {
    await db.close();
  }
});

test('trade offers reject insufficient Shards, update pending count, and swap atomically on accept', async () => {
  const {db, playerA, playerB} = await setupSeededTestDb();
  try {
    const tooExpensive = await createTradeOffer(db, playerA.uuid, {
      recipientUuid: playerB.uuid,
      offeredCosmeticIds: ['maple_cloak_ember'],
      requestedCosmeticIds: ['maple_hat_crown'],
      offeredShards: 9999,
    });
    assert.equal(tooExpensive.ok, false);
    if (!tooExpensive.ok) assert.equal(tooExpensive.code, 'INSUFFICIENT_SHARDS');

    const created = await createTradeOffer(db, playerA.uuid, {
      recipientUuid: playerB.uuid,
      offeredCosmeticIds: ['maple_cloak_ember'],
      requestedCosmeticIds: ['maple_hat_crown'],
      offeredShards: 100,
      note: 'Want to trade?',
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.equal(await countPendingIncomingTrades(db, playerB.uuid), 1);
    assert.equal(await countPendingIncomingTrades(db, playerA.uuid), 0);

    // Sender cannot accept or reject their own outgoing trade
    const selfAccept = await acceptTradeOffer(db, playerA.uuid, playerA.userId, created.trade.id);
    assert.equal(selfAccept.ok, false);
    const wrongReject = await rejectTradeOffer(db, playerA.uuid, created.trade.id);
    assert.equal(wrongReject.ok, false);
    const wrongCancel = await cancelTradeOffer(db, playerB.uuid, created.trade.id);
    assert.equal(wrongCancel.ok, false);

    // Recipient accepts — swaps both cosmetics (unequipped) + moves 100 Shards
    const accepted = await acceptTradeOffer(db, playerB.uuid, playerB.userId, created.trade.id);
    assert.equal(accepted.ok, true);
    if (!accepted.ok) return;
    assert.equal(accepted.trade.status, 'accepted');
    assert.equal(await countPendingIncomingTrades(db, playerB.uuid), 0);

    const aliceInv = await getPlayerInventory(db, playerA.uuid);
    const bobInv = await getPlayerInventory(db, playerB.uuid);
    assert.equal(aliceInv.some((i) => i.cosmeticId === 'maple_hat_crown' && !i.equipped), true);
    assert.equal(aliceInv.some((i) => i.cosmeticId === 'maple_cloak_ember'), false);
    assert.equal(bobInv.some((i) => i.cosmeticId === 'maple_cloak_ember' && !i.equipped), true);
    assert.equal(bobInv.some((i) => i.cosmeticId === 'maple_hat_crown'), false);

    const aliceEnt = await db.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [playerA.uuid],
    );
    const bobEnt = await db.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [playerB.uuid],
    );
    assert.equal(aliceEnt?.shards_balance, 400);
    assert.equal(bobEnt?.shards_balance, 1100);
  } finally {
    await db.close();
  }
});
