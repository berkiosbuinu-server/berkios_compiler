import test from 'node:test';
import assert from 'node:assert/strict';
import { ModuleRuntime } from '../src/module-runtime.mjs';

test('modules start dependencies before dependants and only once', async () => {
  const order = [], runtime = new ModuleRuntime();
  runtime.register({ id: 'services', setup: () => order.push('services') });
  runtime.register({ id: 'screen', dependencies: ['services'], setup: () => order.push('screen') });
  await runtime.start('screen'); await runtime.startAll();
  assert.deepEqual(order, ['services', 'screen']);
});

test('shared state and event bus communicate between modules', async () => {
  const runtime = new ModuleRuntime(); let observed;
  runtime.register({ id: 'writer', setup: ({ state, events }) => { state.set('user', 'Amina'); events.emit('login', { user: state.get('user') }); } });
  runtime.register({ id: 'reader', setup: ({ events }) => events.on('login', (payload) => { observed = payload.user; }) });
  await runtime.start('reader');
  runtime.emit('login', { user: runtime.getState('user', 'Amina') });
  assert.equal(observed, 'Amina');
});

test('services are registered and consumed across modules', async () => {
  const runtime = new ModuleRuntime(); let greeting;
  runtime.register({ id: 'session', setup: ({ services }) => services.provide('session', { currentUser: () => 'Amina' }) });
  runtime.register({ id: 'home', dependencies: ['session'], setup: ({ services }) => { greeting = `Bonjour ${services.get('session').currentUser()}`; } });
  await runtime.start('home'); assert.equal(greeting, 'Bonjour Amina');
});

test('screens call lifecycle hooks and renderer adapter', async () => {
  const calls = [], runtime = new ModuleRuntime({ renderer: (screen, context) => calls.push(`render:${screen.name}:${context.params.id}`) });
  runtime.register({ id: 'ui', setup: ({ screens }) => screens.register('accueil', { onEnter: ({ params }) => calls.push(`enter:${params.id}`) }) });
  await runtime.start('ui'); await runtime.openScreen('accueil', { id: 7 });
  assert.deepEqual(calls, ['render:accueil:7', 'enter:7']);
  assert.equal(runtime.currentScreen.name, 'accueil');
});

test('module dependency cycles and duplicate registrations are rejected', async () => {
  const runtime = new ModuleRuntime();
  runtime.register({ id: 'a', dependencies: ['b'] }); runtime.register({ id: 'b', dependencies: ['a'] });
  await assert.rejects(runtime.start('a'), /Circular module dependency/);
  assert.throws(() => runtime.register({ id: 'a' }), /already registered/);
});

test('stopping a module releases its services and screens', async () => {
  const runtime = new ModuleRuntime();
  runtime.register({ id: 'feature', setup: ({ services, screens }) => { services.provide('feature.api', {}); screens.register('feature.home', {}); } });
  await runtime.start('feature'); assert.equal(await runtime.stop('feature'), true);
  assert.throws(() => runtime.getService('feature.api'), /Unknown service/);
  await assert.rejects(runtime.openScreen('feature.home'), /Unknown screen/);
});
