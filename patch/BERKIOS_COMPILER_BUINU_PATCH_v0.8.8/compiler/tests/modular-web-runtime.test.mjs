import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectModuleRuntime } from '../web/berkios-web.mjs';

const project = {
  name: 'Demo',
  interfaces: [
    { id: 'page_home', name: 'Accueil', kind: 'page', canvas: { width: 800, height: 600 }, widgets: [] },
    { id: 'page_settings', name: 'Paramètres', kind: 'page', canvas: { width: 800, height: 600 }, widgets: [] },
  ],
};

test('module screens are connected to real declarative project interfaces', async () => {
  const rendered = [];
  const runtime = createProjectModuleRuntime(project, [{
    id: 'navigation',
    screens: [{ name: 'accueil', interfaceId: 'page_home' }, { name: 'parametres', interfaceId: 'page_settings' }],
  }], { renderer: (screen) => rendered.push(screen.interfaceId) });
  await runtime.startAll();
  await runtime.openScreen('accueil', { from: 'test' });
  await runtime.openScreen('parametres');
  assert.deepEqual(rendered, ['page_home', 'page_settings']);
  assert.equal(runtime.currentScreen.name, 'parametres');
});

test('module setup can share state and services with screen lifecycle', async () => {
  let greeting = '';
  const runtime = createProjectModuleRuntime(project, [
    { id: 'session', setup: ({ state, services }) => {
      state.set('user', 'Amina');
      services.provide('session', { currentUser: () => state.get('user') });
    } },
    { id: 'home', dependencies: ['session'], screens: [{ name: 'accueil', interfaceId: 'page_home', onEnter: ({ runtime: app }) => {
      greeting = `Bienvenue ${app.getService('session').currentUser()}`;
    } }] },
  ]);
  await runtime.startAll();
  await runtime.openScreen('accueil');
  assert.equal(greeting, 'Bienvenue Amina');
});

test('unknown interface references are rejected during module startup', async () => {
  const runtime = createProjectModuleRuntime(project, [{
    id: 'broken', screens: [{ name: 'introuvable', interfaceId: 'missing' }],
  }]);
  await assert.rejects(runtime.startAll(), /Interface BERKIOS inconnue/);
});

test('invalid module and screen definitions are rejected', async () => {
  assert.throws(() => createProjectModuleRuntime(project, {}, {}), /tableau/);
  const runtime = createProjectModuleRuntime(project, [{ id: 'broken', screens: [{ interfaceId: 'page_home' }] }]);
  assert.rejects(runtime.startAll(), /Écran invalide/);
});


test('les fonctions Core des modules sont appelables depuis le runtime UI', async () => {
  const { parseCore } = await import('../src/core-language.mjs');
  const program = parseCore(`module "Session"\nfonction utilisateur(nom: Texte) -> Texte\n  retourner "Bonjour " + nom\n`);
  const runtime = createProjectModuleRuntime(project, [{ id: 'session' }], { coreModules: [{ id: 'session', program }] });
  await runtime.startAll();
  assert.equal(runtime.getService('core:session').call('utilisateur', ['Amina']), 'Bonjour Amina');
  assert.deepEqual(runtime.getService('core:session').functions, ['utilisateur']);
  assert.throws(() => runtime.getService('core:session').call('absente'), /Fonction Core inconnue/);
});
