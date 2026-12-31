import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  addCartItem,
  computeCartTotals,
  normalizeStoredCart,
  removeCartItem,
  updateCartItemQuantity,
} from '../src/lib/storeCart.ts';
import {
  classifyPanelDomainPagePath,
  classifySupportDomainPagePath,
  resolveOldStoreRedirectUrl,
} from '../shared/storeSurface.ts';
import {buildPath, normalizeSafeReturnTo, parseLocation} from '../src/lib/router.ts';

test('storeCart handles add, deduplicate, quantity rules, remove, and totals', () => {
  let items = normalizeStoredCart([
    {id: 'bad'},
    {id: 'cape-1', name: 'Crimson Cloak', kind: 'cosmetic', priceUsdCents: 499, priceShards: 500, quantity: 3, tebexReady: true},
    {id: 'cape-1', name: 'Dup Cloak', kind: 'cosmetic', priceUsdCents: 100, priceShards: 100, quantity: 1},
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].name, 'Crimson Cloak');

  // Cosmetics stay at quantity 1 even when added again
  items = addCartItem(items, {
    id: 'cape-1',
    name: 'Crimson Cloak',
    kind: 'cosmetic',
    priceUsdCents: 499,
    priceShards: 500,
    tebexReady: true,
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].quantity, 1);

  // Shards bundles stack quantity up to 10
  items = addCartItem(items, {
    id: 'bundle-1200',
    name: '1,200 Shards',
    kind: 'shards_bundle',
    priceUsdCents: 999,
    priceShards: 0,
    quantity: 2,
    tebexReady: true,
  });
  assert.equal(items.length, 2);
  assert.equal(items[1].quantity, 2);

  items = updateCartItemQuantity(items, 'bundle-1200', 25);
  assert.equal(items[1].quantity, 10);

  const totals = computeCartTotals(items);
  assert.equal(totals.totalCount, 11);
  assert.equal(totals.totalUsdCents, 499 + 999 * 10);
  assert.equal(totals.totalShards, 500);
  assert.equal(totals.hasUsdItems, true);
  assert.equal(totals.hasShardItems, true);

  items = removeCartItem(items, 'cape-1');
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'bundle-1200');
});

test('router and domain helpers route /maple-plus to dedicated empty store section', () => {
  assert.equal(parseLocation('/maple-plus', '', {isStoreSurface: true}).page, 'maple_plus');
  assert.equal(parseLocation('/store/maple-plus', '', {isStoreSurface: true}).page, 'maple_plus');
  assert.equal(parseLocation('/mapleplus', '', {isStoreSurface: false}).page, 'maple_plus');
  assert.equal(buildPath('maple_plus'), '/maple-plus');
  assert.equal(normalizeSafeReturnTo('/maple-plus'), '/maple-plus');

  assert.equal(classifyPanelDomainPagePath('/maple-plus'), 'redirect_store');
  assert.equal(classifySupportDomainPagePath('/maple-plus'), 'redirect_store');
  assert.equal(
    resolveOldStoreRedirectUrl('/store/maple-plus', '', 'https://store.mapleclient.net'),
    'https://store.mapleclient.net/maple-plus',
  );
});

test('StoreHeader removes duplicate Currency, Cart, and Checkout and StorePage toolbar hosts them', () => {
  const headerSrc = fs.readFileSync(path.resolve('src/components/store/StoreHeader.tsx'), 'utf8');
  assert.equal(headerSrc.includes('Maple+ Subscription'), false);
  assert.equal(headerSrc.includes('All Categories'), false);
  assert.equal(headerSrc.includes('CurrencySwitcherPopover'), false);
  assert.equal(headerSrc.includes('Checkout'), false);
  assert.equal(headerSrc.includes('ShoppingCart'), false);

  const storePageSrc = fs.readFileSync(path.resolve('src/pages/StorePage.tsx'), 'utf8');
  const currencyIdx = storePageSrc.indexOf('<CurrencySwitcherPopover variant="toolbar" />');
  const cartIdx = storePageSrc.indexOf("openCart('cart')", currencyIdx);
  const checkoutIdx = storePageSrc.indexOf("openCart('checkout')", cartIdx);
  assert.ok(currencyIdx > 0);
  assert.ok(cartIdx > currencyIdx);
  assert.ok(checkoutIdx > cartIdx);
});
