import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  normalizeSupportAgentDisplayName,
  resolveSupportAgentDisplayName,
  SUPPORT_AGENT_DISPLAY_NAME_MAX,
} from './supportAgentName.ts';

describe('normalizeSupportAgentDisplayName', () => {
  it('clears the override for null, undefined, empty, or whitespace-only input', () => {
    assert.deepEqual(normalizeSupportAgentDisplayName(null), {ok: true, displayName: null});
    assert.deepEqual(normalizeSupportAgentDisplayName(undefined), {ok: true, displayName: null});
    assert.deepEqual(normalizeSupportAgentDisplayName(''), {ok: true, displayName: null});
    assert.deepEqual(normalizeSupportAgentDisplayName('   '), {ok: true, displayName: null});
    assert.deepEqual(normalizeSupportAgentDisplayName('@@@'), {ok: true, displayName: null});
  });

  it('trims, collapses whitespace, and strips leading @ characters', () => {
    assert.deepEqual(normalizeSupportAgentDisplayName('  @Alex   Miller  '), {
      ok: true,
      displayName: 'Alex Miller',
    });
    assert.deepEqual(normalizeSupportAgentDisplayName('@@Maple Care'), {
      ok: true,
      displayName: 'Maple Care',
    });
  });

  it('rejects non-string values', () => {
    assert.equal(normalizeSupportAgentDisplayName(123).ok, false);
    assert.equal(normalizeSupportAgentDisplayName({}).ok, false);
    assert.equal(normalizeSupportAgentDisplayName([]).ok, false);
  });

  it('rejects names shorter than minimum or longer than maximum length', () => {
    assert.equal(normalizeSupportAgentDisplayName('A').ok, false);
    assert.equal(normalizeSupportAgentDisplayName('  @A  ').ok, false);
    assert.deepEqual(normalizeSupportAgentDisplayName('Al'), {ok: true, displayName: 'Al'});
    const maxValid = 'A'.repeat(SUPPORT_AGENT_DISPLAY_NAME_MAX);
    assert.deepEqual(normalizeSupportAgentDisplayName(maxValid), {ok: true, displayName: maxValid});
    assert.equal(normalizeSupportAgentDisplayName(`${maxValid}B`).ok, false);
  });

  it('rejects control characters, newlines, tabs, and angle brackets', () => {
    assert.equal(normalizeSupportAgentDisplayName('Alex\nSupport').ok, false);
    assert.equal(normalizeSupportAgentDisplayName('Alex\rSupport').ok, false);
    assert.equal(normalizeSupportAgentDisplayName('Alex\tSupport').ok, false);
    assert.equal(normalizeSupportAgentDisplayName('Alex\u0000Support').ok, false);
    assert.equal(normalizeSupportAgentDisplayName('<script>alert(1)</script>').ok, false);
    assert.equal(normalizeSupportAgentDisplayName('Alex > Bob').ok, false);
  });
});

describe('resolveSupportAgentDisplayName', () => {
  it('prefers the custom display name without leading @', () => {
    assert.equal(resolveSupportAgentDisplayName('Alex Miller', '@alex_real'), 'Alex Miller');
    assert.equal(resolveSupportAgentDisplayName('@@Maple  Support', 'alex_real'), 'Maple Support');
  });

  it('falls back to handle without leading @ when custom display name is absent', () => {
    assert.equal(resolveSupportAgentDisplayName(null, '@alex_real'), 'alex_real');
    assert.equal(resolveSupportAgentDisplayName('   ', '@@alex_real'), 'alex_real');
  });

  it('falls back to Maple Support when both are absent', () => {
    assert.equal(resolveSupportAgentDisplayName(null, null), 'Maple Support');
    assert.equal(resolveSupportAgentDisplayName('', '   '), 'Maple Support');
  });
});
