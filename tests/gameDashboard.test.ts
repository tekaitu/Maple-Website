import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import {loadServerConfig} from '../server/config/env.ts';
import {createPartnerServer} from '../server/services/partnersRepo.ts';

test('the game gets partners, news and the store', async () => {
  const config = {
    ...loadServerConfig(),
    sqlitePath: ':memory:',
    databaseUrl: null,
    appUrl: 'https://mapleclient.net',
    storeUrl: 'https://store.mapleclient.net',
  };
  const {app, db} = await createMapleApiApp({config});
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const ask = async () => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/client/dashboard`, {redirect: 'manual'});
    assert.equal(res.status, 200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (await res.json()) as any;
  };
  const announce = (id: string, title: string, body: string, link: string | null, active: number, expires: string | null, created: string) =>
    db.execute(
      `INSERT INTO community_announcements (id, title, body, severity, link_label, link_url, is_active, expires_at, created_at, updated_at)
       VALUES ($1, $2, $3, 'info', NULL, $4, $5, $6, $7, $7)`,
      [id, title, body, link, active, expires, created],
    );
  try {
    await db.execute(`DELETE FROM community_announcements`);
    assert.deepEqual(await ask(), {
      schema: 1,
      store: {label: 'STORE', url: 'https://store.mapleclient.net/', enabled: true},
      partners: [],
      news: [],
    });

    const partner = {name: 'Maple SMP', minecraftAddress: 'play.maple.example', description: 'Survival\nfor everyone'};
    await createPartnerServer(db, {...partner, status: 'published', logoUrl: '/logos/smp.png'}, null);
    await createPartnerServer(db, {...partner, name: 'Not ready', status: 'draft'}, null);
    await announce('ann_old', 'Older', 'word '.repeat(100), '/support', 1, null, '2026-12-01T00:00:00.000Z');
    await announce('ann_new', 'Newer', 'Line one.\nLine two.', 'http://plain.example', 1, null, '2026-12-02T00:00:00.000Z');
    await announce('ann_off', 'Paused', 'x', null, 0, null, '2026-12-03T00:00:00.000Z');
    await announce('ann_gone', 'Expired', 'x', null, 1, '2026-12-04T00:00:00.000Z', '2026-12-03T00:00:00.000Z');

    const {partners, news} = await ask();
    assert.deepEqual(partners, [
      {
        id: 'maple-smp',
        name: 'Maple SMP',
        address: 'play.maple.example',
        tagline: 'Survival for everyone',
        iconUrl: 'https://mapleclient.net/logos/smp.png',
        featured: false,
        order: 0,
      },
    ]);
    assert.deepEqual(news.map((item: {id: string}) => item.id), ['ann_new', 'ann_old']);
    assert.equal(news[0].body, 'Line one. Line two.');
    assert.equal(news[0].url, '', 'the game opens https only');
    assert.equal(news[1].url, 'https://mapleclient.net/support');
    assert.ok(news[1].body.length <= 300 && news[1].body.endsWith('word…'));
  } finally {
    server.close();
  }
});
