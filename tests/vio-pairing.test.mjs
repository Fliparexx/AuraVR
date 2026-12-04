import assert from 'node:assert/strict';
import test from 'node:test';
import { readVioPairing } from '../src/AuraVR.Server/wwwroot/vio-pairing.mjs';

const server = 'https://192.0.2.20:8443';
const key = 'ab'.repeat(32);
const pin = '92'.repeat(32);
const fragment = `#vio=${key}.${pin}`;

function browserTab(url, storage = new Map()) {
  const browser = {
    location: new URL(url),
    sessionStorage: {
      getItem: (name) => storage.get(name),
      setItem: (name, value) => storage.set(name, value)
    }
  };
  browser.history = { replaceState: (_state, _title, next) => { browser.location = new URL(next); } };
  return browser;
}

test('uses the HTTPS QR and removes credentials from the viewer address', () => {
  const browser = browserTab(`${server}/?mode=vr${fragment}`);
  const pair = readVioPairing(browser);
  assert.equal(pair.key, key);
  assert.equal(browser.location.href, `${server}/?mode=vr`);
  assert.equal(pair.viewerLink, `${server}/${fragment}`);
  const link = new URL(pair.androidLink);
  assert.equal(link.protocol, 'intent:');
  assert.equal(link.host, 'connect');
  assert.deepEqual(Object.fromEntries(link.searchParams), { server, key, pin });
  assert.equal(link.hash, '#Intent;scheme=auravr;package=com.auravr.vio;end');
});

test('restores a pairing on reload within the tab and preserves unrelated fragments', () => {
  const storage = new Map();
  const initial = readVioPairing(browserTab(`${server}/${fragment}`, storage));
  const reload = browserTab(`${server}/#settings`, storage);
  assert.deepEqual(readVioPairing(reload), initial);
  assert.equal(reload.location.hash, '#settings');
  assert.equal(readVioPairing(browserTab(`${server}/`)), null);
});

test('accepts only a full key and pin on HTTPS and still clears pairing fragments', () => {
  for (const url of [`${server}/#vio=${key}`, `${server}/#vio=${key}.${pin}extra`, `http://192.0.2.20/${fragment}`]) {
    const storage = new Map();
    const browser = browserTab(url, storage);
    assert.equal(readVioPairing(browser), null);
    assert.equal(browser.location.hash, '');
    assert.equal(storage.size, 0);
  }
});

test('uses a valid QR for the current page when storage is blocked', () => {
  const browser = browserTab(`${server}/${fragment}`);
  Object.defineProperty(browser, 'sessionStorage', { get() { throw new Error('storage unavailable'); } });
  assert.equal(readVioPairing(browser).key, key);
  assert.equal(readVioPairing(browser), null);
});
