import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {resolveCapeUvLayout} from '../shared/cape.ts';
import {resolveLinkPreviewForPath} from '../src/config/linkPreview.ts';
import {buildPath, normalizeSafeReturnTo, parseLocation} from '../src/lib/router.ts';

test('resolveCapeUvLayout handles 2:1, HD, minimal 22x17, and legacy square capes', () => {
  assert.deepEqual(resolveCapeUvLayout(64, 32), {texW: 64, texH: 32});
  assert.deepEqual(resolveCapeUvLayout(128, 64), {texW: 64, texH: 32});
  assert.deepEqual(resolveCapeUvLayout(256, 128), {texW: 64, texH: 32});
  assert.deepEqual(resolveCapeUvLayout(512, 256), {texW: 64, texH: 32});
  assert.deepEqual(resolveCapeUvLayout(22, 17), {texW: 22, texH: 17});
  assert.deepEqual(resolveCapeUvLayout(64, 64), {texW: 64, texH: 64});
  assert.deepEqual(resolveCapeUvLayout(128, 128), {texW: 64, texH: 64});
});

test('router separates /store and /shards independently with safe returnTo', () => {
  assert.equal(parseLocation('/store', '').page, 'store');
  assert.equal(parseLocation('/shop', '').page, 'store');
  assert.equal(parseLocation('/shards', '').page, 'shards');
  assert.equal(parseLocation('/canopy', '').page, 'shards');

  assert.equal(buildPath('store'), '/store');
  assert.equal(buildPath('shards'), '/shards');

  assert.equal(normalizeSafeReturnTo('/store'), '/store');
  assert.equal(normalizeSafeReturnTo('/shards'), '/shards');
  assert.equal(normalizeSafeReturnTo('https://evil.example/shards'), null);
});

test('link preview metadata separates Store from Shards', () => {
  const storePreview = resolveLinkPreviewForPath('/store');
  const shardsPreview = resolveLinkPreviewForPath('/shards');
  const canopyPreview = resolveLinkPreviewForPath('/canopy');

  assert.equal(storePreview.routeKey, 'store');
  assert.equal(storePreview.canonicalPath, '/store');
  assert.doesNotMatch(storePreview.title, /Maple Leaf's|Shards|Coming Soon/i);
  assert.doesNotMatch(storePreview.description, /Maple Leaf's|Shards|upcoming/i);

  assert.equal(shardsPreview.routeKey, 'shards');
  assert.equal(shardsPreview.canonicalPath, '/shards');
  assert.equal(canopyPreview.routeKey, 'shards');
});

test('StorePage and StorePreviewSection contain zero fake products, Coming Soon copy, or Shards bundles', () => {
  const storePageSrc = fs.readFileSync(path.resolve('src/pages/StorePage.tsx'), 'utf8');
  const storePreviewSrc = fs.readFileSync(
    path.resolve('src/components/StorePreviewSection.tsx'),
    'utf8',
  );
  const navbarSrc = fs.readFileSync(path.resolve('src/components/Navbar.tsx'), 'utf8');

  for (const forbidden of [
    'COSMETIC_PREVIEWS',
    'PREVIEW_CATALOG',
    'MAPLE_SHARDS_BUNDLES',
    'SHARDS_DISCOUNT_SCHEDULE',
    'openShardsModal',
    'Coming Soon',
    'launching soon',
  ]) {
    assert.equal(
      storePageSrc.includes(forbidden),
      false,
      `StorePage.tsx must not contain "${forbidden}"`,
    );
    assert.equal(
      storePreviewSrc.includes(forbidden),
      false,
      `StorePreviewSection.tsx must not contain "${forbidden}"`,
    );
  }

  assert.equal(
    navbarSrc.includes('Store (Coming Soon)'),
    false,
    'Navbar.tsx must not label Store as Coming Soon',
  );
  assert.equal(
    navbarSrc.includes('Store · Soon'),
    false,
    'Navbar.tsx must not label Store tooltip as Soon',
  );
});
