import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCore, runCore } from '../src/core-language.mjs';

test('BERKIOS Core calls application commands directly by underscore alias', () => {
  const output = [];
  const source = `module "Commandes natives"\nfn main() -> Int\n  let texte = texte_majuscules("berkios graphique")\n  print texte\n  let total = nombre_somme(12, 8, 5)\n  print total\n  return 0\n`;
  assert.equal(runCore(parseCore(source), { out: (value) => output.push(value) }), 0);
  assert.deepEqual(output, ['BERKIOS GRAPHIQUE', '25']);
});

test('BERKIOS Core can invoke a command by its registry identifier', () => {
  const output = [];
  const source = `module "Commandes natives"\nfn main() -> Int\n  let value = commande("texte-sans-accents", "école déjà")\n  print value\n  return 0\n`;
  assert.equal(runCore(parseCore(source), { out: (value) => output.push(value) }), 0);
  assert.deepEqual(output, ['ecole deja']);
});

test('BERKIOS Core passes record-like maps to data commands as plain objects', () => {
  const output = [];
  const source = `module "Commandes natives"\nfn main() -> Int\n  let result = donnees_filtrer([{ "nom": "Awa", "actif": true }, { "nom": "Jean", "actif": false }], "actif", true)\n  print longueur(result)\n  return 0\n`;
  assert.equal(runCore(parseCore(source), { out: (value) => output.push(value) }), 0);
  assert.deepEqual(output, ['1']);
});

test('BERKIOS Core allows a host to handle interface commands', () => {
  let received;
  const source = `module "Commandes natives"\nfn main() -> Int\n  interface_naviguer("Accueil")\n  return 0\n`;
  assert.equal(runCore(parseCore(source), { out: () => {}, systemCommand: (command, args) => { received = { command, args }; return true; } }), 0);
  assert.deepEqual(received, { command: 'interface-naviguer', args: ['Accueil'] });
});
