import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8').replaceAll('\r\n', '\n');
const languages = JSON.parse(read('src/AuraVR.Server/wwwroot/i18n/languages.json'));
const page = lang => new URL(lang === 'en' ? 'README.md' : 'docs/readme/' + lang + '.md', root);
const english = read(page('en'));

// Resolve from each page, as GitHub does when navigating into docs/readme/.
function targets(text, base) {
  return [...text.matchAll(/\]\(([^)]+)\)|(?:src|href)="([^"]+)"/g)]
    .map(match => new URL(match[1] ?? match[2], base));
}

for (const [code, name] of Object.entries(languages)) {
  test('README navigation and content parity: ' + code, () => {
    const base = page(code);
    const text = read(base);
    const menus = [...text.matchAll(/^🌐 [^\n]+\n[^\n]+/gm)];
    assert.equal(menus.length, 2);
    const pages = Object.keys(languages).filter(lang => lang !== code).map(lang => page(lang).href).sort();
    for (const [menu] of menus) {
      assert.ok(menu.includes(name));
      assert.deepEqual(targets(menu, base).map(url => url.href).sort(), pages);
    }
    const links = targets(text, base);
    for (const name of ['servidor-windows.png', 'conexion-android.png']) {
      const expected = new URL(`docs/imagenes/${code}/${name}`, root);
      // Both the inline image and its full-size link must use this page's language.
      const screenshots = links.filter(url => url.pathname.endsWith('/' + name));
      assert.deepEqual(screenshots.map(url => url.href), [expected.href, expected.href]);
    }
    for (const url of links) {
      if (url.hash) assert.ok(text.includes('<a name="' + url.hash.slice(1) + '"></a>'), url.href);
      else if (url.protocol === 'file:') assert.ok(existsSync(url), url.href);
    }
    const downloads = urls => urls.filter(url => url.pathname.includes('/releases/download/')).map(url => url.href);
    assert.deepEqual(downloads(links), downloads(targets(english, page('en'))));
    const commands = doc => doc.match(/```powershell[\s\S]*?```/g);
    assert.deepEqual(commands(text), commands(english));
    for (const token of ['AuraVR.Server.exe', 'AURAVR-waist', 'left_elbow', 'right_elbow',
      'left_knee', 'right_knee', 'left_foot', 'right_foot', 'GPL-3.0-only']) {
      assert.ok(text.includes(token), token);
    }
  });
}
