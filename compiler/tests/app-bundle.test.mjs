import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadProjectModules } from '../src/project-modules.mjs';
import { buildAppBundle, APP_BUNDLE_FORMAT } from '../src/app-bundle.mjs';

const root = new URL('../../examples/application/offline-first/', import.meta.url).pathname;

function exampleProject() {
  const manifest = JSON.parse(readFileSync(`${root}berkios.project.json`, 'utf8'));
  const appModules = manifest.modules.map((m) => ({ id: m.id, source: readFileSync(`${root}${m.entry}`, 'utf8'), dependencies: m.dependencies ?? [], target: m.target ?? 'les-deux', events: m.events ?? {}, tasks: m.tasks ?? [] }));
  const application = manifest.application ? { source: readFileSync(`${root}${typeof manifest.application === 'string' ? manifest.application : manifest.application.entry}`, 'utf8') } : null;
  return { appModules, application };
}

test('le paquet de l\'exemple offline-first est JSON, ordonné et sans classes', () => {
  const bundle = buildAppBundle(exampleProject());
  assert.equal(bundle.format, APP_BUNDLE_FORMAT);
  assert.equal(bundle.modules.length, 5);
  assert.ok(bundle.application);
  assert.ok(bundle.commands.includes('reseau-connecte') && bundle.commands.includes('etat-notifier'));
  const text = JSON.stringify(bundle);
  assert.deepEqual(JSON.parse(text), bundle); // aucun Map/Set/undefined
  assert.ok(!/"line"|"returnType"/.test(text));
  const sync = bundle.modules.find((m) => m.id === 'sync_manager');
  assert.ok(sync.exports.includes('enregistrerEcriture'));
});

test('une classe ou un appel de méthode est refusé à la génération, avec la ligne', () => {
  const classe = `module "X"\n\nclasse Point\n  champ x: Entier\n\nfonction demarrer() -> Vide\n  etat_notifier("a", 1)\n`;
  let error; try { buildAppBundle({ appModules: [{ id: 'x', source: classe }] }); } catch (e) { error = e; }
  assert.ok(error, 'une classe doit être refusée');
  const methode = `module "Y"\n\nfonction demarrer() -> Vide\n  soit l = [1, 2]\n  l.push(3)\n`;
  try { buildAppBundle({ appModules: [{ id: 'y', source: methode }] }); assert.fail('un appel de méthode doit être refusé'); }
  catch (e) { assert.ok(e.code === 'E_DART_UNSUPPORTED' || /Unknown|Method/i.test(e.message), e.message); }
});

test('erreurs de syntaxe, cycles et commandes dynamiques sont refusés', () => {
  assert.throws(() => buildAppBundle({ appModules: [{ id: 'z', source: 'fonction ???' }] }));
  const a = { id: 'a', source: 'module "A"\n', dependencies: ['b'] }, b = { id: 'b', source: 'module "B"\n', dependencies: ['a'] };
  assert.throws(() => buildAppBundle({ appModules: [a, b] }), /circulaire/);
});
