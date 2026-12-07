import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { run } from '../src/cli.mjs';

const catalog = JSON.parse(readFileSync(new URL('../src/system-command-registry.json', import.meta.url), 'utf8'));
function invoke(args) {
  const out = []; const err = [];
  const code = run(args, { out: value => out.push(String(value)), err: value => err.push(String(value)) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('registre compilateur : commandes uniques et quatre langues', () => {
  assert.equal(catalog.schemaVersion, '1.0.0');
  assert.ok(catalog.commands.length >= 30);
  const ids = catalog.commands.map(command => command.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const command of catalog.commands) {
    for (const language of ['fr', 'en', 'es', 'sw']) assert.ok(command.labels[language], `${command.id}: ${language}`);
    assert.ok(command.permission);
    assert.ok(Array.isArray(command.platforms));
    assert.ok(['implemented', 'planned', 'deprecated'].includes(command.status));
  }
});

test('CLI affiche le catalogue en français et en anglais', () => {
  const fr = invoke(['systeme', 'commandes', '--lang', 'fr']);
  const en = invoke(['system', 'commands', '--lang', 'en']);
  assert.equal(fr.code, 0, fr.err);
  assert.equal(en.code, 0, en.err);
  assert.match(fr.out, /\d+ commande\(s\) système/);
  assert.match(fr.out, /Vérifie si un chemin existe/);
  assert.match(en.out, /Check whether a path exists/);
});

test('CLI expose le contrat et refuse les commandes inconnues', () => {
  const info = invoke(['systeme', 'info', 'systeme-nom']);
  assert.equal(info.code, 0, info.err);
  assert.match(info.out, /"permission": "system.info"/);
  const missing = invoke(['systeme', 'info', 'commande-inconnue']);
  assert.equal(missing.code, 1);
  assert.match(missing.err, /Commande système introuvable/);
});
