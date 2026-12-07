import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNativeConcurrencyBk, runNativeConcurrencyBk } from '../src/concurrency-native.mjs';
const source = `langue français\napplication "Test concurrence"\ntype commande\n\nconcurrence native\n  soit calcul = async-executer("somme", [[10, 20, 30]])\n  soit resultat = await-resultat(calcul.taskId, 5000)\n  afficher resultat.value\n`;
test('parse le bloc natif .bk et résout les références de variables', () => {
  const { program, prints } = parseNativeConcurrencyBk(source);
  assert.equal(program.steps.length, 2);
  assert.equal(program.steps[0].command, 'async-executer');
  assert.equal(program.steps[1].args[0], '${calcul.taskId}');
  assert.equal(prints[0].expr, '\u0000REF:resultat.value');
});
test('exécute async-executer puis await-resultat dans un .bk', async () => {
  const result = await runNativeConcurrencyBk(source);
  assert.equal(result.variables.resultat.status, 'fulfilled');
  assert.equal(result.variables.resultat.value, 60);
  assert.equal(result.output[0].value, 60);
});
test('refuse une commande hors liste blanche', () => {
  assert.throws(() => parseNativeConcurrencyBk('concurrence native\n  soit x = exec("whoami")'), /commande inconnue/);
});
