import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DOWNLOAD_PLATFORMS,
  getDownloadPlatform,
  getHeroDownloadButtonLabel,
} from './downloadPlatforms';

test('includes Windows (Beta Access), macOS (Coming Soon), and Linux (Coming Soon)', () => {
  assert.deepEqual(
    DOWNLOAD_PLATFORMS.map((platform) => ({
      id: platform.id,
      status: platform.status,
      statusLabel: platform.statusLabel,
      available: platform.available,
    })),
    [
      {id: 'windows', status: 'beta_access', statusLabel: 'Beta Access', available: false},
      {id: 'macos', status: 'coming_soon', statusLabel: 'Coming Soon', available: false},
      {id: 'linux', status: 'coming_soon', statusLabel: 'Coming Soon', available: false},
    ],
  );
});

test('getDownloadPlatform returns matching platform details', () => {
  assert.equal(getDownloadPlatform('macos').name, 'macOS');
  assert.equal(getDownloadPlatform('linux').name, 'Linux');
  assert.equal(getDownloadPlatform('windows').name, 'Windows');
});

test('getHeroDownloadButtonLabel formats optional release tag', () => {
  assert.equal(getHeroDownloadButtonLabel(null), 'Download for Windows');
  assert.equal(getHeroDownloadButtonLabel('v0.4.0'), 'Download for Windows (v0.4.0)');
});
