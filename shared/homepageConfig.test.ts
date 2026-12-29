import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HOMEPAGE_CONFIG,
  computeBarPercent,
  computeFpsGainPercent,
  deriveAuthorInitials,
  detectAllowedImageMimeFromBytes,
  isHomepageAssetSlot,
  isValidSafeAssetUrl,
  parseHomepageConfigFromJson,
  sanitizeHomepageConfigPatch,
} from './homepageConfig';

test('default homepage config hides FPS comparison, reviews, and core features with empty arrays', () => {
  assert.equal(DEFAULT_HOMEPAGE_CONFIG.visibility.showFpsComparison, false);
  assert.equal(DEFAULT_HOMEPAGE_CONFIG.visibility.showReviews, false);
  assert.equal(DEFAULT_HOMEPAGE_CONFIG.visibility.showCoreFeatures, false);
  assert.deepEqual(DEFAULT_HOMEPAGE_CONFIG.fpsCompetitors, []);
  assert.deepEqual(DEFAULT_HOMEPAGE_CONFIG.fpsRigBenchmarks, []);
  assert.deepEqual(DEFAULT_HOMEPAGE_CONFIG.reviews, []);
  assert.equal(DEFAULT_HOMEPAGE_CONFIG.assets.heroBackdropImageUrl, null);
  assert.equal(DEFAULT_HOMEPAGE_CONFIG.assets.heroImageUrl, null);
  assert.equal(DEFAULT_HOMEPAGE_CONFIG.assets.showcaseImageUrl, null);
  assert.equal(DEFAULT_HOMEPAGE_CONFIG.assets.launcherImageUrl, null);
});

test('computeFpsGainPercent guards against zero, negative, and NaN inputs', () => {
  assert.equal(computeFpsGainPercent(900, 450), 100);
  assert.equal(computeFpsGainPercent(450, 900), -50);
  assert.equal(computeFpsGainPercent(100, 0), null);
  assert.equal(computeFpsGainPercent(100, -10), null);
  assert.equal(computeFpsGainPercent(-5, 100), null);
  assert.equal(computeFpsGainPercent(Number.NaN, 100), null);
});

test('computeBarPercent clamps safely and avoids NaN', () => {
  assert.equal(computeBarPercent(0, 0), 0);
  assert.equal(computeBarPercent(-50, 100), 0);
  assert.equal(computeBarPercent(50, 200), 25);
  assert.equal(computeBarPercent(400, 200), 100);
});

test('isValidSafeAssetUrl rejects dangerous schemes and protocol-relative URLs', () => {
  assert.equal(isValidSafeAssetUrl('https://cdn.example.com/a.png'), true);
  assert.equal(isValidSafeAssetUrl('/api/v1/public/homepage-config/assets/hero'), true);
  assert.equal(isValidSafeAssetUrl('//evil.example.com/x.png'), false);
  assert.equal(isValidSafeAssetUrl('javascript:alert(1)'), false);
  assert.equal(isValidSafeAssetUrl('data:image/svg+xml,<svg/>'), false);
});

test('sanitizeHomepageConfigPatch accepts valid feedback-sourced entries and rejects invalid numbers', () => {
  const okRes = sanitizeHomepageConfigPatch(DEFAULT_HOMEPAGE_CONFIG, {
    visibility: {showFpsComparison: true, showCoreFeatures: true},
    fpsCompetitors: [
      {
        id: 'lunar',
        name: 'Lunar Client',
        mapleFps: 620,
        competitorFps: 400,
        logoKey: 'lunar',
        feedbackRef: 'FB-102',
        sourceLabel: 'Community Feedback',
        verifiedFromFeedback: true,
      },
    ],
    reviews: [
      {
        id: 'rev-1',
        author: 'Alex Maple',
        lines: ['Smooth 1.21 gameplay', 'Great frame pacing'],
        highlight: 'Verified FPS',
        feedbackRef: 'FB-105',
        verifiedFromFeedback: true,
      },
    ],
  });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.next.visibility.showFpsComparison, true);
    assert.equal(okRes.next.visibility.showCoreFeatures, true);
    assert.equal(okRes.next.fpsCompetitors.length, 1);
    assert.equal(okRes.next.fpsCompetitors[0].feedbackRef, 'FB-102');
    assert.equal(okRes.next.reviews[0].avatarInitials, 'AM');
  }

  const badRes = sanitizeHomepageConfigPatch(DEFAULT_HOMEPAGE_CONFIG, {
    fpsCompetitors: [{id: 'bad', name: 'Other', mapleFps: 500, competitorFps: 0, logoKey: 'generic'}],
  });
  assert.equal(badRes.ok, false);
});

test('parseHomepageConfigFromJson falls back safely on malformed JSON', () => {
  const parsed = parseHomepageConfigFromJson('{bad json', {
    heroBackdropImageUrl: '/backdrop.png',
    heroImageUrl: '/hero.png',
    showcaseImageUrl: null,
    launcherImageUrl: null,
  });
  assert.equal(parsed.visibility.showFpsComparison, false);
  assert.equal(parsed.assets.heroImageUrl, '/hero.png');
  assert.deepEqual(parsed.reviews, []);
});

test('detectAllowedImageMimeFromBytes allows PNG/JPEG/WebP and rejects SVG/text', () => {
  assert.equal(
    detectAllowedImageMimeFromBytes(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]),
    ),
    'image/png',
  );
  assert.equal(
    detectAllowedImageMimeFromBytes(
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]),
    ),
    'image/jpeg',
  );
  assert.equal(
    detectAllowedImageMimeFromBytes(
      new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]),
    ),
    'image/webp',
  );
  assert.equal(
    detectAllowedImageMimeFromBytes(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')),
    null,
  );
  assert.equal(isHomepageAssetSlot('heroBackdrop'), true);
  assert.equal(isHomepageAssetSlot('hero'), true);
  assert.equal(isHomepageAssetSlot('showcase'), true);
  assert.equal(isHomepageAssetSlot('launcher'), true);
  assert.equal(isHomepageAssetSlot('other'), false);
  assert.equal(deriveAuthorInitials('Alex Maple'), 'AM');
});
