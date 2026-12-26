import assert from 'node:assert/strict';
import test from 'node:test';
import {
  THEME_COOKIE_MAX_AGE_SEC,
  THEME_STORAGE_KEY,
  buildThemeCookieString,
  parseThemePreferenceFromCookie,
  resolveInitialTheme,
  resolveThemeCookieDomain,
} from './theme.ts';

test('resolveThemeCookieDomain shares cookie across mapleclient.net subdomains only', () => {
  assert.equal(resolveThemeCookieDomain('mapleclient.net'), '.mapleclient.net');
  assert.equal(resolveThemeCookieDomain('STORE.MAPLECLIENT.NET:443'), '.mapleclient.net');
  assert.equal(resolveThemeCookieDomain('support.mapleclient.net'), '.mapleclient.net');
  assert.equal(resolveThemeCookieDomain('panel.mapleclient.net'), '.mapleclient.net');

  assert.equal(resolveThemeCookieDomain('localhost'), null);
  assert.equal(resolveThemeCookieDomain('127.0.0.1:3000'), null);
  assert.equal(resolveThemeCookieDomain('evilmapleclient.net'), null);
  assert.equal(resolveThemeCookieDomain('mapleclient.net.example.com'), null);
  assert.equal(resolveThemeCookieDomain(''), null);
});

test('parseThemePreferenceFromCookie extracts valid dark/light values safely', () => {
  assert.equal(parseThemePreferenceFromCookie(''), null);
  assert.equal(parseThemePreferenceFromCookie(`foo=bar; ${THEME_STORAGE_KEY}=dark; x=1`), 'dark');
  assert.equal(parseThemePreferenceFromCookie(`${THEME_STORAGE_KEY}=LIGHT`), 'light');
  assert.equal(parseThemePreferenceFromCookie(`${THEME_STORAGE_KEY}=invalid`), null);
  assert.equal(parseThemePreferenceFromCookie(`other_${THEME_STORAGE_KEY}=dark`), null);
});

test('resolveInitialTheme prioritizes cookie over localStorage and DOM class', () => {
  assert.equal(
    resolveInitialTheme({
      cookieString: `${THEME_STORAGE_KEY}=dark`,
      localStorageValue: 'light',
      hasDarkClass: false,
    }),
    true,
  );
  assert.equal(
    resolveInitialTheme({
      cookieString: `${THEME_STORAGE_KEY}=light`,
      localStorageValue: 'dark',
      hasDarkClass: true,
    }),
    false,
  );
  assert.equal(
    resolveInitialTheme({
      cookieString: '',
      localStorageValue: 'dark',
      hasDarkClass: false,
    }),
    true,
  );
  assert.equal(
    resolveInitialTheme({
      cookieString: 'foo=bar',
      localStorageValue: 'light',
      hasDarkClass: true,
    }),
    false,
  );
  assert.equal(
    resolveInitialTheme({
      cookieString: '',
      localStorageValue: null,
      hasDarkClass: true,
    }),
    true,
  );
  assert.equal(
    resolveInitialTheme({
      cookieString: '',
      localStorageValue: null,
      hasDarkClass: false,
    }),
    false,
  );
});

test('buildThemeCookieString sets Domain and Secure only when appropriate', () => {
  const prod = buildThemeCookieString('dark', 'store.mapleclient.net', 'https:');
  assert.equal(
    prod,
    `${THEME_STORAGE_KEY}=dark; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE_SEC}; SameSite=Lax; Domain=.mapleclient.net; Secure`,
  );

  const localHttp = buildThemeCookieString('light', 'localhost', 'http:');
  assert.equal(
    localHttp,
    `${THEME_STORAGE_KEY}=light; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE_SEC}; SameSite=Lax`,
  );
});
