import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCore } from '../src/core-language.mjs';
import { createApplicationHost } from '../src/app-modules.mjs';

const source = `module "Reseau"

publique fonction verifier(url: Texte) -> Texte
  etat_notifier("avant", vrai)
  soit a = reseau_connecte()
  soit etat = "connecte=" + a.value
  essayer
    soit b = reseau_url_accessible(url)
    etat = etat + ",joignable=" + b.value
  capturer erreur
    etat = etat + ",erreur=" + erreur
  retourner etat

fonction interne() -> Entier
  retourner 1
`;

const make = (commands) => createApplicationHost({ modules: [{ id: 'reseau', program: parseCore(source), dependencies: [], target: 'les-deux', events: {}, tasks: [] }], commands });

test('callAsync attend les commandes asynchrones sans rejouer leurs effets', async () => {
  const calls = [];
  const host = make(async (command, args) => {
    calls.push(command);
    await new Promise((r) => setTimeout(r, 5));
    if (command === 'reseau-url-accessible' && args[0] === 'http://panne') throw new Error('hors ligne');
    return { value: true };
  });
  await host.start();
  assert.equal(await host.callAsync('reseau', 'verifier', ['http://ok']), 'connecte=true,joignable=true');
  assert.equal(await host.callAsync('reseau', 'verifier', ['http://panne']), 'connecte=true,erreur=hors ligne');
  assert.deepEqual(calls, ['reseau-connecte', 'reseau-url-accessible', 'reseau-connecte', 'reseau-url-accessible']); // jamais rejoué
  assert.equal(host.getState('avant'), true);
});

test('callAsync fonctionne aussi avec une plateforme synchrone et refuse le non public', async () => {
  const host = make(() => ({ value: false }));
  await host.start();
  assert.equal(await host.callAsync('reseau', 'verifier', ['u']), 'connecte=false,joignable=false');
  await assert.rejects(() => host.callAsync('reseau', 'interne'), /pas publique/);
  await assert.rejects(() => host.callAsync('reseau', 'absente'), /pas de fonction/);
});
