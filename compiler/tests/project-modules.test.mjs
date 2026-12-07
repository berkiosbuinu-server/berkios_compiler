import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadProjectModules } from '../src/project-modules.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'berkios-project-modules-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'src', 'services'), { recursive: true });
  writeFileSync(join(root, 'berkios.project.json'), '{}');
  writeFileSync(join(root, 'src', 'services', 'session.bk'), 'module "Session"\nfonction utilisateur() -> Texte\n  retourner "Amina"\n');
  writeFileSync(join(root, 'src', 'main.bk'), 'module "Accueil"\nimporter "./services/session.bk" comme Session\nfonction bienvenue() -> Texte\n  retourner "Bonjour " + Session.utilisateur()\n');
  return root;
}

test('charge les modules Core déclarés et valide leurs écrans', (t) => {
  const root = fixture(t);
  const result = loadProjectModules({ initialScreen: 'accueil', modules: [{ id: 'accueil', entry: 'src/main.bk', screens: [{ name: 'accueil', interfaceId: 'page_home' }] }] }, join(root, 'berkios.project.json'), { interfaces: [{ id: 'page_home' }] });
  assert.equal(result.modules.length, 1);
  assert.equal(result.modules[0].screens[0].name, 'accueil');
  assert.equal(result.coreModules[0].id, 'accueil');
  assert.equal(result.coreModules[0].functions, 2);
  assert.equal(typeof result.coreModules[0].program.functions[0].body[0].e, 'object');
});

test('refuse les modules hors du dossier projet', (t) => {
  const root = fixture(t);
  assert.throws(() => loadProjectModules({ modules: [{ id: 'bad', entry: '../outside.bk' }] }, join(root, 'berkios.project.json'), { interfaces: [] }), /introuvable ou hors projet/);
});

test('refuse les références d’écran inexistantes', (t) => {
  const root = fixture(t);
  assert.throws(() => loadProjectModules({ modules: [{ id: 'bad', entry: 'src/main.bk', screens: [{ name: 'oops', interfaceId: 'missing' }] }] }, join(root, 'berkios.project.json'), { interfaces: [{ id: 'page_home' }] }), /Interface BERKIOS inconnue/);
});

test('compileForPreview charge le manifeste modulaire et suit les fichiers Core importés', async (t) => {
  const root = fixture(t);
  writeFileSync(join(root, 'main.bk'), 'langue français\n\napplication "Demo"\n\ninterface Accueil\n\n');
  writeFileSync(join(root, 'berkios.project.json'), JSON.stringify({ initialScreen: 'accueil', modules: [{ id: 'navigation', entry: 'src/main.bk', screens: [{ name: 'accueil', interfaceId: 'i_accueil' }] }] }));
  const { compileForPreview } = await import('../src/preview.mjs');
  const result = compileForPreview(join(root, 'main.bk'));
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(result.initialScreen, 'accueil');
  assert.deepEqual(result.modules.map((m) => m.id), ['navigation']);
  assert.ok(result.watchFiles.some((f) => f.endsWith('session.bk')));
});

test('compile les interfaces déclarées dans des fichiers écran séparés', (t) => {
  const root = fixture(t);
  mkdirSync(join(root, 'src', 'screens'), { recursive: true });
  writeFileSync(join(root, 'src', 'screens', 'accueil.bk'), 'langue français\napplication "Écran accueil"\n  type interface\ninterface Accueil\n  titre "Bienvenue"\n  étiquette message "Bonjour"\n');
  const project = { interfaces: [] };
  const result = loadProjectModules({ initialScreen: 'accueil', modules: [{ id: 'navigation', entry: 'src/main.bk', screens: [{ name: 'accueil', file: 'src/screens/accueil.bk' }] }] }, join(root, 'berkios.project.json'), project);
  assert.equal(project.interfaces.length, 1);
  assert.equal(project.interfaces[0].id, 'i_accueil');
  assert.equal(project.interfaces[0].widgets[0].text, 'Bonjour');
  assert.equal(result.modules[0].screens[0].interfaceId, 'i_accueil');
  assert.ok(result.watchFiles.some((file) => file.endsWith('accueil.bk')));
});

test('refuse les fichiers écran sans interface déclarée', (t) => {
  const root = fixture(t);
  mkdirSync(join(root, 'src', 'screens'), { recursive: true });
  writeFileSync(join(root, 'src', 'screens', 'vide.bk'), 'langue français\napplication "Écran vide"\n  type interface\n');
  assert.throws(() => loadProjectModules({ modules: [{ id: 'navigation', entry: 'src/main.bk', screens: [{ name: 'vide', file: 'src/screens/vide.bk' }] }] }, join(root, 'berkios.project.json'), { interfaces: [] }), /ne déclare aucune interface/);
});

test('refuse les fichiers écran situés hors du projet', (t) => {
  const root = fixture(t);
  assert.throws(() => loadProjectModules({ modules: [{ id: 'navigation', entry: 'src/main.bk', screens: [{ name: 'escape', file: '../outside.bk' }] }] }, join(root, 'berkios.project.json'), { interfaces: [] }), /introuvable ou hors projet/);
});

test('compile et instancie un composant déclaratif avec props et identifiants isolés', (t) => {
  const root = fixture(t);
  mkdirSync(join(root, 'src', 'screens'), { recursive: true });
  mkdirSync(join(root, 'src', 'components'), { recursive: true });
  writeFileSync(join(root, 'src', 'screens', 'accueil.bk'), 'langue français\napplication "Écran accueil"\n  type interface\ninterface Accueil\n  titre "Accueil"\n  étiquette intro "Écran"\n');
  writeFileSync(join(root, 'src', 'components', 'carte.bk'), 'langue français\napplication "Composant carte"\n  type interface\ninterface Carte\n  étiquette titre_carte "{{titre}}"\n  étiquette message "{{message}}"\n');
  const project = { interfaces: [] };
  const manifest = {
    components: [{ id: 'carte', file: 'src/components/carte.bk', props: { titre: 'Défaut', message: 'Texte' } }],
    modules: [{ id: 'navigation', entry: 'src/main.bk', screens: [{ name: 'accueil', file: 'src/screens/accueil.bk', components: [{ component: 'carte', id: 'carte_principale', props: { titre: 'Personnalisé', message: 'Bonjour' }, x: 25, y: 40 }] }] }],
  };
  const result = loadProjectModules(manifest, join(root, 'berkios.project.json'), project);
  const widgets = project.interfaces[0].widgets;
  assert.ok(widgets.some((widget) => widget.id.startsWith('carte_principale_') && widget.text === 'Bonjour'));
  assert.ok(widgets.some((widget) => widget.id.startsWith('carte_principale_') && widget.text === 'Personnalisé'));
  assert.equal(result.components[0].id, 'carte');
  assert.ok(result.watchFiles.some((file) => file.endsWith('carte.bk')));
});

test('refuse un fichier composant situé hors du projet', (t) => {
  const root = fixture(t);
  assert.throws(() => loadProjectModules({ components: [{ id: 'bad', file: '../outside.bk' }], modules: [{ id: 'm', entry: 'src/main.bk', screens: [{ name: 'accueil', interfaceId: 'page_home' }] }] }, join(root, 'berkios.project.json'), { interfaces: [{ id: 'page_home', widgets: [] }] }), /introuvable ou hors projet/);
});
