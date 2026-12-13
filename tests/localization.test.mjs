import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { localeFor, tr, localize } from '../src/AuraVR.Server/wwwroot/i18n.mjs';

const root = new URL('../', import.meta.url);
const web = 'src/AuraVR.Server/wwwroot/';
const read = path => readFileSync(new URL(path, root), 'utf8');
const catalog = code => JSON.parse(read(web + 'i18n/' + code + '.json'));
const languages = catalog('languages');
const source = catalog('es');
const formats = text => text.match(/%(?:\.\d+)?[dsfn]/g) || [];

test('all twelve languages include matching keys, Java formats and calibration filenames', () => {
  assert.deepEqual(Object.keys(languages), [
    'es', 'en', 'fr', 'it', 'de', 'pt-BR', 'pl', 'ru', 'ja', 'ko', 'zh-Hans', 'zh-Hant'
  ]);
  for (const code of Object.keys(languages)) {
    const messages = catalog(code);
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(source).sort());
    for (const [key, translation] of Object.entries(messages)) {
      assert.ok(translation.trim(), code + ' ' + key);
      assert.deepEqual(formats(translation), formats(key), code + ' ' + key);
      for (const file of ['kalibr_imucam_chain.yaml', 'kalibr_imu_chain.yaml'])
        if (key.includes(file)) assert.ok(translation.includes(file), code + ' ' + file);
    }
    assert.match(messages['Recentrar (Ctrl+Alt+R)'], /Ctrl\+Alt\+R/);
    assert.equal(localeFor(code, languages), code);
  }
});

test('language selection respects scripts, regional variants and unknown locales', () => {
  for (const [input, expected] of Object.entries({
    'zh-Hant-CN': 'zh-Hant', 'zh-Hans-TW': 'zh-Hans', 'zh_HK': 'zh-Hant',
    'zh-TW': 'zh-Hant', 'zh-CN': 'zh-Hans', 'pt-PT': 'pt-BR',
    'es-CO': 'es', 'de-AT': 'de', 'en-US': 'en', 'fi-FI': 'en'
  })) assert.equal(localeFor(input, languages), expected);
  assert.equal(tr('Unmapped device label'), 'Unmapped device label');
});

test('browser preference persists and embedded views honor their host language', async t => {
  const saved = new Map();
  let reloaded = false;
  const location = {search:'', href:'https://localhost/#vio=example', reload() { reloaded = true; }};
  const selector = {hidden:true, options:[], add(entry) { this.options.push(entry); }};
  const node = {parentElement:{tagName:'BUTTON'}, data:' Recentrar '};
  const document = {
    documentElement: {}, body:{}, getElementById: () => selector,
    querySelectorAll: () => [],
    createTreeWalker: () => {
      let visited = false;
      return {currentNode:node, nextNode(){ if (visited) return false; visited = true; return true; }};
    }
  };
  const browser = {
    document, location, NodeFilter:{SHOW_TEXT:4},
    localStorage:{getItem:key => saved.get(key), setItem:(k,v) => saved.set(k,v)},
    Option:class {constructor(label, key) {this.label=label; this.key=key;}},
    fetch:async url => ({ok:true, json:() => JSON.parse(readFileSync(url, 'utf8'))}),
    auravrTranslate:undefined
  };
  for (const [key,value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    t.after(() => previous ? Object.defineProperty(globalThis,key,previous) : delete globalThis[key]);
  }
  saved.set('auravr.language','de');
  await localize();
  assert.equal(selector.options.length,12);
  assert.equal(selector.value,'de');
  assert.equal(node.data,' Zentrieren ');
  selector.value='ja';
  selector.onchange();
  assert.equal(saved.get('auravr.language'),'ja');
  assert.equal(reloaded,true);
  assert.equal(location.href,'https://localhost/#vio=example');
  for (const code of Object.keys(languages)) {
    selector.hidden = true;
    node.data = ' Recentrar ';
    location.search = '?auravrViewer=1&lang=' + code;
    await localize();
    assert.equal(document.documentElement.lang, code);
    assert.equal(selector.hidden, true);
    assert.equal(node.data, ' ' + catalog(code).Recentrar + ' ');
    assert.equal(globalThis.auravrTranslate('Manos'), catalog(code).Manos);
  }
});

test('all literal lookups in the server, Android app and viewer are in the shared catalog', () => {
  const paths = ['src/AuraVR.Server/', 'src/AuraVR.Server/Core/', web, web + 'body/',
    'android/app/src/main/java/com/auravr/vio/'];
  const missing = [];
  for (const dir of paths) {
    for (const name of readdirSync(new URL(dir, root)).filter(file => /\.(java|cs|js|mjs)$/.test(file))) {
      const text = read(dir + name);
      const lookup = /\b(?:I18n\.t|UiText\.T|tr|handText)\((["'])((?:\\.|(?!\1).)*)\1\)/g;
      for (const [, , literal] of text.matchAll(lookup)) {
        const key = literal.replace(/\\n/g, ' ').replace(/\\\\/g, '\\').trim().replace(/\s+/g, ' ');
        if (!Object.hasOwn(source, key)) missing.push([name, key]);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test('static controls and calibration guide resolve in the same catalog', () => {
  const normalize = text => text.replaceAll('&amp;', '&').replaceAll('\\n', ' ').trim().replace(/\s+/g, ' ');
  const labels = new Set();
  for (const path of ['src/AuraVR.Server/MainWindow.xaml', 'android/app/src/main/res/layout/local_tracking_test.xml']) {
    for (const match of read(path).matchAll(/\b(?:Title|ToolTip|Header|Text|Content|android:text)="([^"]+)"/g)) {
      const key = normalize(match[1]);
      if (/\p{Letter}/u.test(key) && !/^(?:\{|\d|VR$|AuraVR 2K$)/.test(key)) labels.add(key);
    }
  }
  const guide = read('android/app/src/main/res/values/imu_guide.xml');
  for (const match of guide.matchAll(/<string name="[^"]+">([^<]+)<\/string>/g)) labels.add(normalize(match[1]));
  for (const path of [web + 'index.html', web + 'body/index.html']) {
    const markup = read(path).replace(/<style>.*?<\/style>/gs, '');
    for (const [, text] of markup.matchAll(/>([^<>]+)</g)) {
      const key = normalize(text);
      if (/[a-záéíóúñ]/i.test(key) && !/^(?:\d|AuraVR|Webcam$|Ctrl \+ Alt)/.test(key)) labels.add(key);
    }
  }
  assert.deepEqual([...labels].filter(key => !Object.hasOwn(source, key)), []);
});
