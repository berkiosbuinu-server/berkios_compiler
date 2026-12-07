import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/compile.mjs';

test('le compilateur procédural construit un IR pour variables, conditions et écritures Excel', () => {
  const source = `fonction Calculer() # type_source: sub\nsoit total = vide # type_source: Double\ndefinir total = 4\nsi total > 0\n  cellule "A1" = total\nsinon\n  afficher "vide"\nfin si\nfin fonction`;
  const result = compile(source, { mode: 'vba-translated', language: 'fr', sourceName: 'Module1.bas' });
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  assert.equal(result.procedural.kind, 'berkios-procedural');
  assert.equal(result.procedural.functions[0].name, 'Calculer');
  assert.ok(result.procedural.functions[0].body.some(n => n.kind === 'if'));
  assert.equal(result.dartFlutter.generated, true);
  assert.match(result.dartFlutter.source, /class Module1_bas/);
  assert.match(result.dartFlutter.source, /cells\['A1'\]/);
});

test('une instruction non prise en charge échoue explicitement', () => {
  const result = compile('fonction Test()\nmacro_inconnue()\nfin fonction', { mode: 'procedural', language: 'fr' });
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(d => d.code === 'BK_PROC_UNSUPPORTED'));
});

test('le mode procédural ne change pas le compilateur déclaratif historique', () => {
  const result = compile('langue français\napplication "Demo"\n  version 1.0\n  auteur "Test"\n  type interface\n  édition pro\ninterface Accueil\n  titre "Accueil"\n  étiquette titre "Bonjour"');
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  assert.ok(result.project);
});
