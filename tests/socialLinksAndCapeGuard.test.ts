import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {describe, it} from 'node:test';
import {
  isCapeCategory,
  resolveSafeCapePreviewFace,
  resolveViewerCosmeticMode,
} from '../shared/cape.ts';
import {
  SOCIAL_PLATFORMS,
  validateAndNormalizeSocialLink,
} from '../shared/socialLinks.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  deleteUserSocialLink,
  listUserSocialLinks,
  upsertUserSocialLink,
} from '../server/services/socialLinksRepo.ts';

describe('Cape bbmodel & flat-sheet guards', () => {
  it('detects all cape/cloak category spellings', () => {
    assert.equal(isCapeCategory('cloaks'), true);
    assert.equal(isCapeCategory('cloak'), true);
    assert.equal(isCapeCategory('cape'), true);
    assert.equal(isCapeCategory('CAPES'), true);
    assert.equal(isCapeCategory('animated_cape'), true);
    assert.equal(isCapeCategory('wings'), false);
    assert.equal(isCapeCategory('hats'), false);
    assert.equal(isCapeCategory(''), false);
  });

  it('never resolves cape cosmetics into bbmodel viewer mode', () => {
    assert.equal(
      resolveViewerCosmeticMode({
        mode: 'bbmodel',
        cosmeticCategory: 'cloaks',
        hasBbmodel: true,
        src: '',
      }),
      'cape',
    );
    assert.equal(
      resolveViewerCosmeticMode({
        cosmeticCategory: 'cape',
        hasBbmodel: true,
        src: '',
      }),
      'cape',
    );
    assert.equal(
      resolveViewerCosmeticMode({
        cosmeticCategory: 'wings',
        hasBbmodel: true,
        src: '',
      }),
      'bbmodel',
    );
  });

  it('never renders capes as flat sprite sheets unless explicitly opted in', () => {
    assert.equal(resolveSafeCapePreviewFace('sheet'), 'back');
    assert.equal(resolveSafeCapePreviewFace('sheet', false), 'back');
    assert.equal(resolveSafeCapePreviewFace('sheet', true), 'sheet');
    assert.equal(resolveSafeCapePreviewFace('front'), 'front');
    assert.equal(resolveSafeCapePreviewFace('back'), 'back');
  });
});

describe('Social profile linking validation & persistence', () => {
  it('contains all 19 Connect Services platforms', () => {
    const ids = SOCIAL_PLATFORMS.map((p) => p.id);
    assert.equal(ids.length, 19);
    for (const expected of [
      'discord',
      'github',
      'gitlab',
      'spotify',
      'apple_music',
      'twitch',
      'youtube',
      'twitter',
      'tiktok',
      'reddit',
      'linkedin',
      'steam',
      'xbox',
      'epic_games',
      'chess',
      'crowdin',
      'bluesky',
      'roblox',
      'pinterest',
    ]) {
      assert.ok(ids.includes(expected as (typeof ids)[number]), `Missing platform: ${expected}`);
    }
  });

  it('validates handles and https:// profile URLs and rejects unsafe inputs', () => {
    const gh = validateAndNormalizeSocialLink('github', 'octocat');
    assert.equal(gh.ok, true);
    if (gh.ok) assert.equal(gh.profileUrl, 'https://github.com/octocat');

    const yt = validateAndNormalizeSocialLink('youtube', '@mapleclient');
    assert.equal(yt.ok, true);
    if (yt.ok) assert.equal(yt.profileUrl, 'https://www.youtube.com/@mapleclient');

    const bsky = validateAndNormalizeSocialLink('bluesky', 'maple.bsky.social');
    assert.equal(bsky.ok, true);
    if (bsky.ok) assert.equal(bsky.profileUrl, 'https://bsky.app/profile/maple.bsky.social');

    // Reject dangerous URI schemes & wrong domains
    assert.equal(validateAndNormalizeSocialLink('github', 'javascript:alert(1)').ok, false);
    assert.equal(validateAndNormalizeSocialLink('github', 'http://github.com/octocat').ok, false);
    assert.equal(validateAndNormalizeSocialLink('github', 'https://evil.example/octocat').ok, false);
    assert.equal(validateAndNormalizeSocialLink('twitter', 'data:text/html,<script>').ok, false);
    assert.equal(validateAndNormalizeSocialLink('unknown_platform', 'alice').ok, false);
    assert.equal(validateAndNormalizeSocialLink('twitch', '   ').ok, false);
  });

  it('persists, updates, lists, and deletes social links in SQLite', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-social-test-'));
    const config = {
      nodeEnv: 'test',
      port: 0,
      appUrl: 'http://localhost:3000',
      databaseUrl: '',
      sqlitePath: path.join(dir, 'maple.sqlite'),
      cookieSecret: 'test-cookie-secret-1234567890',
      corsOrigins: ['http://localhost:3000'],
    } as unknown as ServerConfig;
    const db = createDatabase(config);
    try {
      await runMigrations(db);
      const userId = 'usr_social_test_1';

      const created = await upsertUserSocialLink(db, {
        userId,
        platform: 'github',
        handle: 'maple-player',
        profileUrl: 'https://github.com/maple-player',
      });
      assert.equal(created.platform, 'github');
      assert.equal(created.handle, 'maple-player');

      const updated = await upsertUserSocialLink(db, {
        userId,
        platform: 'github',
        handle: 'maple-dev',
        profileUrl: 'https://github.com/maple-dev',
      });
      assert.equal(updated.handle, 'maple-dev');

      await upsertUserSocialLink(db, {
        userId,
        platform: 'bluesky',
        handle: 'maple.bsky.social',
        profileUrl: 'https://bsky.app/profile/maple.bsky.social',
      });

      const list = await listUserSocialLinks(db, userId);
      assert.equal(list.length, 2);

      const deleted = await deleteUserSocialLink(db, userId, 'github');
      assert.equal(deleted, true);

      const afterDelete = await listUserSocialLinks(db, userId);
      assert.equal(afterDelete.length, 1);
      assert.equal(afterDelete[0].platform, 'bluesky');
    } finally {
      await db.close();
      fs.rmSync(dir, {recursive: true, force: true});
    }
  });
});
