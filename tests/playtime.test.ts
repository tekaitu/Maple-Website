import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import {loadServerConfig} from '../server/config/env.ts';
import {
  type PlaySessionReport,
  PLAYTIME_OPEN_MS,
  getPlaytimeSummary,
  readPlaySession,
  recordPlaySessions,
} from '../server/services/playtimeRepo.ts';

const ALICE = `${'a'.repeat(12)}4${'a'.repeat(3)}8${'a'.repeat(15)}`;
const BOB = `${'b'.repeat(12)}4${'b'.repeat(3)}8${'b'.repeat(15)}`;
const id = (n: number) => n.toString(16).padStart(32, '0');
const NOW = Date.parse('2026-12-20T12:00:00.000Z');
const MIN = 60_000;

/** `PLAYTIME_TEST_DATABASE_URL` runs the same tests on PostgreSQL. */
async function start() {
  const databaseUrl = process.env.PLAYTIME_TEST_DATABASE_URL ?? null;
  const minecraftFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const owner = {'Bearer mc-alice': {id: ALICE, name: 'Alice'}}[new Headers(init?.headers).get('Authorization') ?? ''];
    if (!owner) return new Response('{}', {status: 401});
    if (String(input).includes('/entitlements/')) return Response.json({items: [{name: 'game_minecraft'}, {name: 'product_minecraft'}]});
    return Response.json({...owner, skins: []});
  }) as typeof fetch;
  const config = {...loadServerConfig(), sqlitePath: ':memory:', databaseUrl, appUrl: 'https://mapleclient.net'};
  const {app, db} = await createMapleApiApp({config, minecraftFetch});
  await db.execute('DELETE FROM maple_play_sessions');
  await db.execute('DELETE FROM maple_social_privacy_settings');
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const call = async (method: string, path: string, token: string | null, body?: unknown) => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1${path}`, {
      method,
      headers: {'Content-Type': 'application/json', ...(token ? {Authorization: `Bearer ${token}`} : {})},
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return {status: res.status, json: (await res.json()) as any};
  };
  return {
    db,
    call,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await (db as {close?: () => Promise<void> | void}).close?.();
    },
  };
}

const report = (n: number, startedMinutesAgo: number, minutes: number, more: Partial<PlaySessionReport> = {}): PlaySessionReport => ({
  sessionId: id(n),
  minecraftVersion: '1.21.11',
  loader: 'fabric',
  startedAtMs: NOW - startedMinutesAgo * MIN,
  playedSeconds: minutes * 60,
  ended: true,
  serverAddress: null,
  ...more,
});

test('playtime: repeated and late reports never count twice or take time away', async () => {
  const {db, close} = await start();
  try {
    await recordPlaySessions(db, ALICE, [report(1, 60, 5, {ended: false})], NOW - 55 * MIN);
    await recordPlaySessions(db, ALICE, [report(1, 60, 50)], NOW);
    await recordPlaySessions(db, ALICE, [report(1, 60, 50)], NOW);
    await recordPlaySessions(db, ALICE, [report(1, 60, 5, {ended: false})], NOW);
    const summary = await getPlaytimeSummary(db, ALICE, NOW);
    assert.equal(summary.totalSeconds, 50 * 60);
    assert.equal(summary.sessionCount, 1);
    assert.equal(summary.playingNow, false, 'an old report does not reopen a session that has ended');
    assert.equal((await getPlaytimeSummary(db, BOB, NOW)).sessionCount, 0);
  } finally {
    await close();
  }
});

test('playtime: a minute in two games at once counts once, in whatever order the reports arrive', async () => {
  for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
    const {db, close} = await start();
    try {
      const sessions = [
        report(1, 120, 60, {minecraftVersion: '1.8.9', loader: 'vanilla'}),
        report(2, 90, 60),
        report(3, 100, 10),
      ];
      for (const i of order) await recordPlaySessions(db, ALICE, [sessions[i]], NOW);
      const summary = await getPlaytimeSummary(db, ALICE, NOW);
      assert.equal(summary.totalSeconds, 90 * 60);
      assert.deepEqual(summary.versions, [
        {minecraftVersion: '1.8.9', seconds: 60 * 60},
        {minecraftVersion: '1.21.11', seconds: 30 * 60},
      ]);
      assert.equal(summary.lastPlayedVersion, '1.21.11');
    } finally {
      await close();
    }
  }
});

test('playtime: a session that never ended stops counting as running', async () => {
  const {db, close} = await start();
  try {
    await recordPlaySessions(db, ALICE, [report(1, 10, 10, {ended: false})], NOW);
    assert.equal((await getPlaytimeSummary(db, ALICE, NOW + MIN)).playingNow, true);
    const later = await getPlaytimeSummary(db, ALICE, NOW + PLAYTIME_OPEN_MS);
    assert.equal(later.playingNow, false);
    assert.equal(later.totalSeconds, 600);
  } finally {
    await close();
  }
});

test('playtime: the server is kept unless the player hides their presence from everyone', async () => {
  const {db, close} = await start();
  try {
    await recordPlaySessions(db, ALICE, [report(1, 30, 10, {serverAddress: 'play.example.net'})], NOW);
    assert.equal((await getPlaytimeSummary(db, ALICE, NOW)).lastServerAddress, 'play.example.net');
    await db.execute(
      `INSERT INTO maple_social_privacy_settings (minecraft_uuid, presence_policy, updated_at) VALUES ($1, 'nobody', $2)`,
      [ALICE, new Date(NOW).toISOString()],
    );
    await recordPlaySessions(db, ALICE, [report(1, 30, 20, {serverAddress: 'play.example.net'})], NOW);
    assert.equal((await getPlaytimeSummary(db, ALICE, NOW)).lastServerAddress, null);
  } finally {
    await close();
  }
});

test('playtime: refuses what can not be true and corrects a wrong clock', () => {
  const wire = {sessionId: id(1), minecraftVersion: '1.8.9', loader: 'vanilla', startedAtMs: NOW - 10 * MIN, playedSeconds: 300, ended: true};
  assert.equal(readPlaySession(wire, 0, NOW)?.playedSeconds, 300);
  assert.equal(readPlaySession({...wire, playedSeconds: 1e9}, 0, NOW)?.playedSeconds, 600, 'no longer than since the start');
  // The clock of this computer is three days ahead.
  const ahead = 3 * 24 * 60 * MIN;
  assert.equal(readPlaySession({...wire, startedAtMs: wire.startedAtMs + ahead}, -ahead, NOW)?.startedAtMs, wire.startedAtMs);
  for (const bad of [
    null,
    {...wire, sessionId: 'x'},
    {...wire, minecraftVersion: '25w14a'},
    {...wire, loader: 'forge'},
    {...wire, startedAtMs: NOW + 60 * MIN},
    {...wire, startedAtMs: NOW - 61 * 24 * 60 * MIN},
    {...wire, playedSeconds: -1},
    {...wire, playedSeconds: '300'},
  ]) {
    assert.equal(readPlaySession(bad, 0, NOW), null, JSON.stringify(bad));
  }
  assert.equal(readPlaySession({...wire, serverAddress: '<script>'}, 0, NOW)?.serverAddress, null);
});

test('playtime: over HTTP only the full launcher token writes, for its own player', async () => {
  const {call, close} = await start();
  try {
    const signedIn = await call('POST', '/client/auth/exchange', null, {minecraftAccessToken: 'mc-alice'});
    const launcher = signedIn.json.accessToken as string;
    const mod = (await call('POST', '/client/auth/mod-token', launcher, {})).json.accessToken as string;
    const sentAtMs = Date.now();
    const session = {sessionId: id(7), minecraftVersion: '1.21.11', loader: 'fabric', startedAtMs: sentAtMs - 20 * MIN, playedSeconds: 900, ended: true};
    const body = {sentAtMs, sessions: [session, {...session, sessionId: id(8), minecraftVersion: 'nope'}], minecraftUuid: BOB};
    assert.equal((await call('POST', '/client/playtime/sessions', null, body)).status, 401);
    assert.equal((await call('POST', '/client/playtime/sessions', mod, body)).status, 403);
    assert.equal((await call('POST', '/client/playtime/sessions', launcher, {sentAtMs, sessions: []})).status, 400);
    const sent = await call('POST', '/client/playtime/sessions', launcher, body);
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
    assert.deepEqual(sent.json.accepted, [id(7)]);
    assert.deepEqual(sent.json.rejected, [id(8)]);
    const read = await call('GET', '/client/playtime', launcher);
    assert.equal(read.json.playtime.totalSeconds, 900);
    assert.equal(read.json.playtime.days.length, 1);
    assert.equal((await call('GET', '/account/playtime', null)).status, 401);
    assert.equal((await call('DELETE', '/client/playtime', launcher)).status, 200);
    assert.equal((await call('GET', '/client/playtime', launcher)).json.playtime.sessionCount, 0);
  } finally {
    await close();
  }
});
