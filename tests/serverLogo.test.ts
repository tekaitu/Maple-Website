import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getServerMonogram,
  normalizeServerAddressHost,
  resolveServerLogo,
  sanitizeExplicitLogoUrl,
} from '../src/lib/serverLogo';

test('normalizeServerAddressHost accepts valid domains, IPv4, and ports while rejecting junk', () => {
  assert.equal(normalizeServerAddressHost('mc.hypixel.net'), 'mc.hypixel.net');
  assert.equal(normalizeServerAddressHost('PLAY.MAPLE.GG:25565'), 'play.maple.gg:25565');
  assert.equal(normalizeServerAddressHost('192.0.2.10:25565'), '192.0.2.10:25565');
  assert.equal(normalizeServerAddressHost('minecraft://play.example.com/'), 'play.example.com');

  assert.equal(normalizeServerAddressHost(''), null);
  assert.equal(normalizeServerAddressHost('   '), null);
  assert.equal(normalizeServerAddressHost('My Favorite Server'), null);
  assert.equal(normalizeServerAddressHost('evil.com/path?x=1'), null);
  assert.equal(normalizeServerAddressHost('user@play.example.com'), null);
  assert.equal(normalizeServerAddressHost('play.example.com:99999'), null);
  assert.equal(normalizeServerAddressHost('play.example.com:0'), null);
});

test('sanitizeExplicitLogoUrl allows https, http, and single-slash relative paths only', () => {
  assert.equal(
    sanitizeExplicitLogoUrl('https://cdn.example.com/logo.png'),
    'https://cdn.example.com/logo.png',
  );
  assert.equal(sanitizeExplicitLogoUrl('/assets/maple-logo.png'), '/assets/maple-logo.png');

  assert.equal(sanitizeExplicitLogoUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExplicitLogoUrl('data:image/svg+xml,<svg/>'), null);
  assert.equal(sanitizeExplicitLogoUrl('//evil.example/logo.png'), null);
  assert.equal(sanitizeExplicitLogoUrl(''), null);
});

test('resolveServerLogo prefers explicit logoUrl, otherwise falls back to mcsrvstat icon API', () => {
  const partner = resolveServerLogo({
    logoUrl: 'https://cdn.example.com/partner.png',
    serverAddress: 'play.partner.net',
    serverName: 'Partner Network',
  });
  assert.deepEqual(partner, {
    src: 'https://cdn.example.com/partner.png',
    isPixelFavicon: false,
    host: 'play.partner.net',
  });

  const inferred = resolveServerLogo({
    logoUrl: null,
    serverAddress: null,
    serverName: 'play.hypixel.net',
  });
  assert.deepEqual(inferred, {
    src: 'https://api.mcsrvstat.us/icon/play.hypixel.net',
    isPixelFavicon: true,
    host: 'play.hypixel.net',
  });

  const unsafe = resolveServerLogo({
    logoUrl: 'javascript:alert(1)',
    serverAddress: 'mc.mapleclient.com',
  });
  assert.deepEqual(unsafe, {
    src: 'https://api.mcsrvstat.us/icon/mc.mapleclient.com',
    isPixelFavicon: true,
    host: 'mc.mapleclient.com',
  });

  assert.equal(resolveServerLogo({serverName: 'Offline Lobby'}), null);
});

test('getServerMonogram generates readable 1-2 character codes', () => {
  assert.equal(getServerMonogram('mc.hypixel.net'), 'HY');
  assert.equal(getServerMonogram('Maple SMP'), 'MS');
  assert.equal(getServerMonogram('play.donut.gg'), 'DO');
  assert.equal(getServerMonogram(''), 'MC');
});
