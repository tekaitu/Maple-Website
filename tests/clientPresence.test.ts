import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import {loadServerConfig} from '../server/config/env.ts';
import {
  CLIENT_PRESENCE_HEARTBEAT_SECONDS,
  CLIENT_PRESENCE_TTL_MS,
  endClientPresence,
  listActiveClientUuids,
  reportClientPresence,
} from '../server/services/clientPresenceRepo.ts';

const uuid = (n: number) => n.toString(16).padStart(12, '0') + '4' + '0'.repeat(3) + '8' + '0'.repeat(15);
const session = (n: number) => n.toString(16).padStart(32, '0');
const ALICE = uuid(0xa11ce);
const BOB = uuid(0xb0b);
const STRANGER = uuid(0x57a);

async function start() {
  // Mojang's answer for each Minecraft access token. Nobody here has a Maple account.
  const owners: Record<string, {id: string; name: string}> = {
    'mc-alice': {id: ALICE, name: 'Alice'},
    'mc-bob': {id: BOB, name: 'Bob'},
  };
  const minecraftFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const owner = owners[(new Headers(init?.headers).get('Authorization') ?? '').replace('Bearer ', '')];
    if (!owner) return new Response('{}', {status: 401});
    if (url.includes('/entitlements/')) return Response.json({items: [{name: 'game_minecraft'}, {name: 'product_minecraft'}]});
    return Response.json({...owner, skins: []});
  }) as typeof fetch;
  const config = {...loadServerConfig(), sqlitePath: ':memory:', databaseUrl: null, appUrl: 'https://mapleclient.net'};
  const {app, db} = await createMapleApiApp({config, minecraftFetch});
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/client`;
  const post = async (path: string, token: string | null, body: unknown = {}) => {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', ...(token ? {Authorization: `Bearer ${token}`} : {})},
      body: JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return {status: res.status, json: (await res.json()) as any};
  };
  const signIn = async (minecraftAccessToken: string) => {
    const exchanged = await post('/auth/exchange', null, {minecraftAccessToken});
    assert.equal(exchanged.status, 200, JSON.stringify(exchanged.json));
    const launcher = exchanged.json.accessToken as string;
    const mod = await post('/auth/mod-token', launcher);
    assert.ok(mod.status < 300, JSON.stringify(mod.json));
    return {launcher, mod: mod.json.accessToken as string};
  };
  const active = async (token: string, uuids: string[]) =>
    (await post('/mod/players/lookup', token, {uuids})).json.activeUuids as string[];
  return {db, post, signIn, active, close: () => new Promise((resolve) => server.close(resolve))};
}

test('two players without a Maple account see each other while both are in game', async () => {
  const {db, post, signIn, active, close} = await start();
  try {
    const alice = await signIn('mc-alice');
    const bob = await signIn('mc-bob');

    // Both are known to Maple, and neither is in game: known is not enough.
    const known = await post('/mod/players/lookup', alice.mod, {uuids: [BOB]});
    assert.deepEqual(known.json.verifiedUuids, [BOB]);
    assert.deepEqual(known.json.activeUuids, []);

    const reported = await post('/mod/presence', bob.mod, {sessionId: session(1)});
    assert.equal(reported.status, 200);
    assert.equal(reported.json.heartbeatSeconds, CLIENT_PRESENCE_HEARTBEAT_SECONDS);
    assert.deepEqual(await active(alice.mod, [BOB, STRANGER, 'nonsense']), [BOB]);
    const dashed = BOB.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-').toUpperCase();
    assert.deepEqual(await active(alice.mod, [dashed]), [BOB]);

    assert.equal((await post('/mod/presence/end', bob.mod, {sessionId: session(1)})).status, 200);
    assert.deepEqual(await active(alice.mod, [BOB]), []);

    const columns = await db.queryAll<{name: string}>(`SELECT name FROM pragma_table_info('maple_client_presence')`);
    assert.deepEqual(columns.map((c) => c.name).sort(), ['expires_at', 'minecraft_uuid', 'session_id'], 'nothing else is stored');
  } finally {
    await close();
  }
});

test('nobody can report or end the presence of someone else', async () => {
  const {post, signIn, active, close} = await start();
  try {
    const alice = await signIn('mc-alice');
    const bob = await signIn('mc-bob');
    assert.equal((await post('/auth/exchange', null, {minecraftAccessToken: 'mc-forged'})).status, 401);

    const spoof = {sessionId: session(1), minecraftUuid: BOB, uuid: BOB};
    assert.equal((await post('/mod/presence', alice.mod, spoof)).status, 200);
    assert.deepEqual(await active(alice.mod, [BOB]), [], 'a UUID in the body is ignored');
    assert.deepEqual(await active(alice.mod, [ALICE]), [ALICE]);

    await post('/mod/presence', bob.mod, {sessionId: session(1)});
    await post('/mod/presence/end', alice.mod, {sessionId: session(1), minecraftUuid: BOB});
    assert.deepEqual(await active(alice.mod, [ALICE, BOB]), [BOB], 'the same session id of another player is another session');

    for (const path of ['/mod/presence', '/mod/presence/end']) {
      assert.equal((await post(path, null, {sessionId: session(1)})).status, 401);
      assert.equal((await post(path, 'mpl_md_forged', {sessionId: session(1)})).status, 401);
      assert.equal((await post(path, bob.launcher, {sessionId: session(1)})).status, 403, 'an open launcher is not a running game');
      assert.equal((await post(path, bob.mod, {sessionId: 'x'})).status, 400);
    }
    assert.equal((await post('/mod/players/lookup', null, {uuids: [BOB]})).status, 401);

    assert.ok((await post('/auth/revoke', bob.launcher)).status < 300);
    assert.equal((await post('/mod/presence', bob.mod, {sessionId: session(1)})).status, 401, 'signing out ends the right to report');
  } finally {
    await close();
  }
});

test('presence expires, survives a missed report, and follows each session', async () => {
  const {db, close} = await start();
  const never = () => 1;
  try {
    await reportClientPresence(db, BOB, session(1), 0, never);
    const missedTwo = CLIENT_PRESENCE_HEARTBEAT_SECONDS * 2000;
    assert.deepEqual(await listActiveClientUuids(db, [BOB], missedTwo), [BOB]);
    assert.deepEqual(await listActiveClientUuids(db, [BOB], CLIENT_PRESENCE_TTL_MS), [], 'a crashed game expires');

    // Reconnect: a new game while the old one has not expired. The late goodbye of the old one must not hide the new one.
    await reportClientPresence(db, BOB, session(1), 200_000, never);
    await reportClientPresence(db, BOB, session(2), 210_000, never);
    await endClientPresence(db, BOB, session(1));
    assert.deepEqual(await listActiveClientUuids(db, [BOB], 220_000), [BOB]);
    await endClientPresence(db, BOB, session(2));
    assert.deepEqual(await listActiveClientUuids(db, [BOB], 220_000), []);

    for (let i = 0; i < 20; i++) await reportClientPresence(db, BOB, session(i), 300_000 + i, never);
    const kept = await db.queryAll<{session_id: string}>(`SELECT session_id FROM maple_client_presence WHERE minecraft_uuid = $1`, [BOB]);
    assert.ok(kept.length <= 5, `${kept.length} sessions kept`);
    assert.ok(kept.some((row) => row.session_id === session(19)), 'the newest stays');

    await reportClientPresence(db, ALICE, session(1), 900_000, () => 0);
    const left = await db.queryAll<{minecraft_uuid: string}>(`SELECT minecraft_uuid FROM maple_client_presence`);
    assert.deepEqual(left.map((row) => row.minecraft_uuid), [ALICE], 'the sweep removes expired rows');
  } finally {
    await close();
  }
});

test('a batch is one query, also with many players online', async () => {
  const {db, close} = await start();
  try {
    const now = Date.now();
    await db.transaction(async (tx) => {
      for (let i = 0; i < 20_000; i++) {
        await tx.execute(`INSERT INTO maple_client_presence VALUES ($1, $2, $3)`, [uuid(i), session(i), new Date(now + 60_000).toISOString()]);
      }
    });
    let queries = 0;
    const counting = {...db, queryAll: ((...args: Parameters<typeof db.queryAll>) => (queries++, db.queryAll(...args))) as typeof db.queryAll};
    const batch = Array.from({length: 60}, (_, i) => uuid(i * 700));
    const started = performance.now();
    for (let i = 0; i < 100; i++) await listActiveClientUuids(counting, batch, now);
    const each = (performance.now() - started) / 100;
    assert.equal(queries, 100);
    assert.equal((await listActiveClientUuids(db, batch, now)).length, 29, 'at most 50 UUIDs are looked up');
    console.log(`Lookup of 50 among 20,000 online players: ${each.toFixed(2)} ms`);
    assert.ok(each < 50, `${each} ms`);
  } finally {
    await close();
  }
});
