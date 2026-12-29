import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {encode} from 'fast-png';
import {createMapleApiApp} from '../server/app.ts';
import {loadServerConfig} from '../server/config/env.ts';
import {createSession} from '../server/services/accountRepo.ts';
import {SESSION_COOKIE_NAME} from '../server/utils/cookies.ts';
import {inspectServerBanner, normalizeServerAddress} from '../shared/serverBanner.ts';

function png(width: number, height: number, shade = 0): Buffer {
  return Buffer.from(encode({width, height, channels: 3, data: new Uint8Array(width * height * 3).fill(shade)}));
}

/** Only the parts of a JPEG that say how large it is and how many colors it has. */
function jpegHeader(width: number, height: number, channels: number): Uint8Array {
  return Uint8Array.from([
    0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2,
    0xff, 0xc2, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, channels, 0, 0, 0, 0, 0, 0,
  ]);
}

const dataUrl = (bytes: Buffer) => `data:image/png;base64,${bytes.toString('base64')}`;

test('one server has one spelling', () => {
  for (const spelling of ['play.example.com', ' Play.Example.COM ', 'play.example.com.', 'play.example.com:25565']) {
    assert.equal(normalizeServerAddress(spelling), 'play.example.com', spelling);
  }
  assert.equal(normalizeServerAddress('play.example.com:25566'), 'play.example.com:25566');
  assert.equal(normalizeServerAddress('203.0.113.7'), '203.0.113.7');
  assert.equal(normalizeServerAddress('münchen.example'), 'xn--mnchen-3ya.example');
  for (const bad of ['', 'https://play.example.com', 'play.example.com/x', 'a b.com', 'a..com', 'a.com:0', 'a.com:70000', 'a.com:x', '-a.com']) {
    assert.equal(normalizeServerAddress(bad), null, bad);
  }
});

test('banners are checked by content', () => {
  assert.deepEqual(inspectServerBanner(png(1220, 128)), {ok: true, image: {mimeType: 'image/png', width: 1220, height: 128}});
  const jpeg = inspectServerBanner(jpegHeader(1220, 128, 3));
  assert.ok(jpeg.ok && jpeg.image.width === 1220 && jpeg.image.height === 128 && jpeg.image.mimeType === 'image/jpeg');
  assert.equal(inspectServerBanner(jpegHeader(1220, 128, 4)).ok, false, 'CMYK');
  assert.equal(inspectServerBanner(jpegHeader(5000, 128, 3)).ok, false, 'too wide');
  assert.equal(inspectServerBanner(png(63, 16)).ok, false, 'too small');
  assert.equal(inspectServerBanner(new Uint8Array(2 * 1024 * 1024 + 1)).ok, false, 'too heavy');
  for (const other of ['GIF89a..........................................', 'RIFF....WEBPVP8 ................................', '<svg xmlns="http://www.w3.org/2000/svg"></svg>', '']) {
    assert.equal(inspectServerBanner(Buffer.from(other)).ok, false, other);
  }
  assert.equal(inspectServerBanner(jpegHeader(1220, 128, 3).subarray(0, 14)).ok, false, 'cut off');
});

test('staff give servers banners, and the game gets them', async () => {
  const config = {...loadServerConfig(), sqlitePath: ':memory:', databaseUrl: null, appUrl: 'https://mapleclient.net'};
  const {app, db} = await createMapleApiApp({config});
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function signIn(id: string, role: string): Promise<string> {
    const now = new Date().toISOString();
    await db.execute(
      `INSERT INTO maple_users (id, handle, handle_lower, primary_email, primary_email_lower, role, account_status, created_at, updated_at)
       VALUES ($1, $1, $1, $2, $2, $3, 'active', $4, $4)`,
      [id, `${id}@example.com`, role, now],
    );
    return `${SESSION_COOKIE_NAME}=${encodeURIComponent((await createSession(db, id, {userAgent: 'node-test'})).token)}`;
  }
  async function call(method: string, path: string, cookie = '', body?: unknown) {
    const res = await fetch(base + path, {
      method,
      headers: {'Content-Type': 'application/json', 'X-Requested-With': 'maple-web', ...(cookie ? {Cookie: cookie} : {})},
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return {status: res.status, json: (await res.json()) as any};
  }
  const feed = async () => (await call('GET', '/api/v1/client/servers/partners')).json;
  const BANNERS = '/api/v1/staff/server-banners';

  try {
    const staff = await signIn('sam', 'staff');
    const player = await signIn('pat', 'player');
    const partner = {name: 'Partner', minecraftAddress: 'Play.Partner.example:25565', status: 'published'};
    const created = await call('POST', '/api/v1/staff/partners', staff, partner);
    assert.equal(created.status, 201);
    await call('POST', '/api/v1/staff/partners', staff, {...partner, name: 'Draft', minecraftAddress: 'draft.example', status: 'draft'});

    assert.deepEqual((await feed()).banners, []);
    assert.equal((await feed()).servers[0].bannerUrl, null);

    const banner = {address: 'play.partner.example', label: 'Winter', dataUrl: dataUrl(png(1220, 128))};
    assert.equal((await call('POST', BANNERS, '', banner)).status, 401);
    assert.equal((await call('POST', BANNERS, player, banner)).status, 403);
    assert.equal((await call('GET', BANNERS, player)).status, 403);
    const added = await call('POST', BANNERS, staff, banner);
    assert.equal(added.status, 201);
    assert.equal(added.json.banners[0].isPartner, true);
    assert.equal((await call('POST', BANNERS, staff, {...banner, address: 'PLAY.partner.example.'})).status, 409);
    assert.equal((await call('POST', BANNERS, staff, {...banner, address: 'not an address'})).status, 400);
    assert.equal((await call('POST', BANNERS, staff, {address: 'x.example', dataUrl: 'data:image/png;base64,R0lGODlh'})).status, 400);

    // Neither a server without a partnership nor a draft counts as a partner.
    for (const address of ['friend.example:25566', 'draft.example']) {
      assert.equal((await call('POST', BANNERS, staff, {address, dataUrl: dataUrl(png(640, 64, 90))})).status, 201);
    }
    const full = await feed();
    assert.deepEqual(full.servers.map((s: {address: string}) => s.address), ['Play.Partner.example:25565']);
    assert.deepEqual(full.banners.map((b: {address: string}) => b.address), ['draft.example', 'friend.example:25566']);
    const url: string = full.servers[0].bannerUrl;
    assert.match(url, /^https:\/\/mapleclient\.net\/api\/v1\/public\/server-banners\/sban_[0-9a-f]+\/[0-9a-f]{24}\.png$/);

    const fetchImage = (address: string) => fetch(base + new URL(address).pathname, {redirect: 'manual'});
    const image = await fetchImage(url);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.match(image.headers.get('cache-control') ?? '', /immutable/);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), png(1220, 128));

    // A note keeps the picture's address, a new picture changes it.
    const id = added.json.id;
    assert.equal((await call('PATCH', `${BANNERS}/${id}`, staff, {label: 'Spring'})).status, 200);
    assert.equal((await feed()).servers[0].bannerUrl, url);
    assert.equal((await call('PATCH', `${BANNERS}/${id}`, staff, {address: 'draft.example'})).status, 409);
    assert.equal((await call('PATCH', `${BANNERS}/${id}`, staff, {dataUrl: dataUrl(png(1220, 128, 200))})).status, 200);
    const next: string = (await feed()).servers[0].bannerUrl;
    assert.notEqual(next, url);
    assert.equal((await fetchImage(url)).status, 404);
    assert.equal((await fetchImage(next)).status, 200);

    // The largest banner fits through the upload limit.
    const heavy = Buffer.concat([png(1220, 128), Buffer.alloc(2 * 1024 * 1024)]).subarray(0, 2 * 1024 * 1024);
    assert.equal((await call('PATCH', `${BANNERS}/${id}`, staff, {dataUrl: dataUrl(heavy)})).status, 200);

    // An archived partner loses the star and keeps the banner.
    await call('POST', `/api/v1/staff/partners/${created.json.server.id}/archive`, staff, {archive: true});
    const archived = await feed();
    assert.deepEqual(archived.servers, []);
    assert.equal(archived.banners.length, 3);

    assert.equal((await call('DELETE', `${BANNERS}/${id}`, player, {})).status, 403);
    assert.equal((await call('DELETE', `${BANNERS}/${id}`, staff, {})).status, 200);
    assert.equal((await call('DELETE', `${BANNERS}/${id}`, staff, {})).status, 404);
    assert.equal((await feed()).banners.length, 2);
  } finally {
    server.close();
  }
});
