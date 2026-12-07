import test from 'node:test';
import assert from 'node:assert/strict';
import { createIconResourceRuntime } from '../web/icon-resources.mjs';

const b64 = (s) => Buffer.from(s).toString('base64');
function fakeDocument() {
  const make = () => ({ textContent: '', removed: false, remove() { this.removed = true; }, append() {} });
  const head = { children: [], append(node) { this.children.push(node); } };
  return { head, documentElement: head, createElement: () => make() };
}
function fakeUrl() {
  let id = 0; const revoked = [];
  return { createObjectURL: () => `blob:test-${++id}`, revokeObjectURL: (url) => revoked.push(url), revoked };
}

test('résout une icône SVG embarquée sans accès réseau et libère les URLs', () => {
  const doc = fakeDocument(); const url = fakeUrl();
  const runtime = createIconResourceRuntime({ schemaVersion: 1, iconLibraries: [{ id: 'custom-icons', name: 'Custom', version: '1', license: 'MIT', format: 'svg', assets: [
    { path: 'icons.json', mimeType: 'application/json', base64: b64(JSON.stringify({ icons: [{ name: 'home', label: 'Accueil', asset: 'icons/home.svg' }] })) },
    { path: 'icons/home.svg', mimeType: 'image/svg+xml', base64: b64('<svg/>') },
  ] }] }, doc, url);
  assert.deepEqual(runtime.resolve('bg:library:custom-icons/home'), { type: 'image', url: 'blob:test-2', label: 'Accueil' });
  assert.equal(runtime.resolve('bg:library:custom-icons/missing'), null);
  runtime.destroy();
  assert.deepEqual(url.revoked.sort(), ['blob:test-1', 'blob:test-2']);
});

test('enregistre la police et résout le codepoint déclaré', () => {
  const doc = fakeDocument(); const url = fakeUrl();
  const runtime = createIconResourceRuntime({ schemaVersion: 1, iconLibraries: [{ id: 'font-icons', name: 'Font', version: '1', license: 'OFL', format: 'font', fontFamily: 'BerkiosTest', asset: 'fonts/icons.woff2', assets: [
    { path: 'icons.json', mimeType: 'application/json', base64: b64(JSON.stringify({ icons: [{ name: 'star', unicodeCodepoint: 0xe001 }] })) },
    { path: 'fonts/icons.woff2', mimeType: 'font/woff2', base64: b64('font') },
  ] }] }, doc, url);
  assert.deepEqual(runtime.resolve('bg:library:font-icons/star'), { type: 'font', family: 'BerkiosTest', codepoint: 0xe001, label: 'star' });
  assert.match(doc.head.children[0].textContent, /@font-face/);
  runtime.destroy();
});

test('refuse les chemins qui tentent de sortir du dossier de ressources', () => {
  assert.throws(() => createIconResourceRuntime({ schemaVersion: 1, iconLibraries: [{ id: 'bad', assets: [{ path: '../escape.svg', mimeType: 'image/svg+xml', base64: b64('<svg/>') }] }] }, fakeDocument(), fakeUrl()), /Chemin de ressource/);
});
