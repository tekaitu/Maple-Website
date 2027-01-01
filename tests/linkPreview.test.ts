import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type {Request} from 'express';
import {injectLinkPreviewIntoHtml} from '../server/utils/linkPreview.ts';
import {LINK_PREVIEW_TEMPLATE, resolveLinkPreviewForPath} from '../src/config/linkPreview.ts';

const EXPECTED_IMAGE_PATH = '/assets/og-maple-embed.png';
const EXPECTED_WIDTH = 1200;
const EXPECTED_HEIGHT = 630;
const EXPECTED_TYPE = 'image/png';

function makeMockRequest(reqPath: string, host = 'mapleclient.net', proto = 'https'): Request {
  return {
    path: reqPath,
    protocol: proto,
    headers: {
      'x-forwarded-host': host,
      'x-forwarded-proto': proto,
    },
    get(header: string) {
      if (header.toLowerCase() === 'host') return host;
      return undefined;
    },
  } as unknown as Request;
}

test('Embed image asset exists in public directory and matches template dimensions', () => {
  const assetFile = path.resolve(process.cwd(), 'public', EXPECTED_IMAGE_PATH.replace(/^\/+/, ''));
  assert.equal(fs.existsSync(assetFile), true, 'Expected social embed image file to exist in public/');
  const buf = fs.readFileSync(assetFile);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'Asset must be a valid PNG');
  assert.equal(buf.readUInt32BE(16), EXPECTED_WIDTH);
  assert.equal(buf.readUInt32BE(20), EXPECTED_HEIGHT);
  assert.equal(LINK_PREVIEW_TEMPLATE.defaultImage.path, EXPECTED_IMAGE_PATH);
  assert.equal(LINK_PREVIEW_TEMPLATE.defaultImage.width, EXPECTED_WIDTH);
  assert.equal(LINK_PREVIEW_TEMPLATE.defaultImage.height, EXPECTED_HEIGHT);
  assert.equal(LINK_PREVIEW_TEMPLATE.defaultImage.type, EXPECTED_TYPE);
});

test('Static index.html and server link preview injection expose the social embed image across all routes', () => {
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(
    indexHtml.includes(`<meta\n      property="og:image"\n      content="https://mapleclient.net${EXPECTED_IMAGE_PATH}"`),
  );
  assert.ok(
    indexHtml.includes(`<meta\n      name="twitter:image"\n      content="https://mapleclient.net${EXPECTED_IMAGE_PATH}"`),
  );
  assert.ok(indexHtml.includes(`<meta property="og:image:type" content="${EXPECTED_TYPE}" />`));
  assert.ok(indexHtml.includes(`<meta property="og:image:width" content="${EXPECTED_WIDTH}" />`));
  assert.ok(indexHtml.includes(`<meta property="og:image:height" content="${EXPECTED_HEIGHT}" />`));

  for (const routePath of ['/', '/store', '/support', '/support/requests/new', '/account', '/staff', '/feedback/uninstall']) {
    const preview = resolveLinkPreviewForPath(routePath);
    assert.equal(preview.imagePath, EXPECTED_IMAGE_PATH);
    assert.equal(preview.imageWidth, EXPECTED_WIDTH);
    assert.equal(preview.imageHeight, EXPECTED_HEIGHT);
    assert.equal(preview.imageType, EXPECTED_TYPE);

    const rendered = injectLinkPreviewIntoHtml(indexHtml, makeMockRequest(routePath));
    assert.ok(
      rendered.includes(`<meta property="og:image" content="https://mapleclient.net${EXPECTED_IMAGE_PATH}" />`),
      `Missing og:image for ${routePath}`,
    );
    assert.ok(
      rendered.includes(`<meta property="og:image:secure_url" content="https://mapleclient.net${EXPECTED_IMAGE_PATH}" />`),
      `Missing og:image:secure_url for ${routePath}`,
    );
    assert.ok(
      rendered.includes(`<meta name="twitter:image" content="https://mapleclient.net${EXPECTED_IMAGE_PATH}" />`),
      `Missing twitter:image for ${routePath}`,
    );
    assert.ok(
      rendered.includes(`<meta property="og:image:type" content="${EXPECTED_TYPE}" />`),
      `Missing og:image:type for ${routePath}`,
    );
    assert.ok(
      rendered.includes(`<meta property="og:image:width" content="${EXPECTED_WIDTH}" />`),
      `Missing og:image:width for ${routePath}`,
    );
    assert.ok(
      rendered.includes(`<meta property="og:image:height" content="${EXPECTED_HEIGHT}" />`),
      `Missing og:image:height for ${routePath}`,
    );
  }

  const localHttpRendered = injectLinkPreviewIntoHtml(
    indexHtml,
    makeMockRequest('/', '127.0.0.1:3000', 'http'),
  );
  assert.ok(
    localHttpRendered.includes(`<meta property="og:image" content="http://127.0.0.1:3000${EXPECTED_IMAGE_PATH}" />`),
  );
  assert.equal(localHttpRendered.includes('og:image:secure_url'), false);
});
