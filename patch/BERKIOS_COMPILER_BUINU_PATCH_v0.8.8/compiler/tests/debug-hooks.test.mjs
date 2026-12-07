// Crochets de débogage utilisés par BERKIOS Editor : onStep (Core et CLI) et numéros de ligne de l'IR des commandes.
import test from "node:test";
import assert from "node:assert/strict";
import { compile, runCli, parseCore, checkCore, runCore } from "../src/index.mjs";

const BK = `langue français

application "Outil"
  type commande

commande saluer
  description "Dit bonjour"
  argument nom : texte, obligatoire
  option répétitions : nombre entier, par défaut 2
  action
    répéter répétitions fois
      afficher "Bonjour " et nom
    définir x comme 3
    afficher x
`;

test("IR commande : les numéros de ligne n'apparaissent que sur demande (debug)", () => {
  const plain = compile(BK).cli, debug = compile(BK, { debug: true }).cli;
  assert.equal(JSON.stringify(plain).includes('"line"'), false);
  const lines = (stmts) => stmts.flatMap((s) => [s.line, ...(s.body ? lines(s.body) : [])]);
  assert.deepEqual(lines(debug.commands[0].action), [11, 12, 13, 14]);
});

test("runCli : onStep est appelé avant chaque instruction, y compris à chaque tour de « répéter »", () => {
  const cli = compile(BK, { debug: true }).cli;
  const seen = [], out = [];
  const code = runCli(cli, ["Alice"], { out: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`), onStep: (st, scope) => seen.push([st.line, st.k, scope.vars instanceof Map]) });
  assert.equal(code, 0);
  assert.deepEqual(out, ["Bonjour Alice", "Bonjour Alice", "3"]);
  assert.deepEqual(seen.map(([l]) => l), [11, 11, 12, 11, 12, 13, 14]);
  assert.ok(seen.every(([, , isMap]) => isMap));
});

test("runCli : sans onStep le comportement est inchangé", () => {
  const out = [];
  assert.equal(runCli(compile(BK).cli, ["Bob", "--répétitions=1"], { out: (s) => out.push(s), err: () => {} }), 0);
  assert.deepEqual(out, ["Bonjour Bob", "3"]);
});

const CORE = `fonction carre(n: Int) -> Int
  soit r: Int = n * n
  retourner r

fonction principal() -> Int
  soit total: Int = 0
  pour i dans [1, 2]
    total = total + carre(i)
  tant que total < 6
    total = total + 1
  afficher total
  retourner 0
`;

test("runCore : onStep reçoit instruction, environnement, profondeur et compteur", () => {
  const program = parseCore(CORE, { language: "fr" });
  checkCore(program);
  const steps = [], out = [];
  const code = runCore(program, { out: (s) => out.push(s), onStep: (s, env, depth, n) => steps.push({ line: s.line, k: s.k, depth, n, vars: [...env.keys()].filter((k) => !k.startsWith("%")) }) });
  assert.equal(code, 0);
  assert.deepEqual(out, ["6"]);
  assert.ok(steps.every((s, i) => s.n >= 1 && (i === 0 || s.n >= steps[i - 1].n)));
  const inCarre = steps.filter((s) => s.line === 2);
  assert.equal(inCarre.length, 2);
  assert.ok(inCarre.every((s) => s.depth === 1 && s.vars.includes("n")));
  assert.equal(steps.find((s) => s.line === 6).depth, 0);
  // l'en-tête du « tant que » est signalé à chaque tour
  assert.ok(steps.filter((s) => s.line === 9 && s.k === "while").length >= 1);
});

test("runCore : onStep ne change ni la sortie ni la limite d'exécution", () => {
  const p = parseCore("fonction principal() -> Int\n  tant que vrai\n    soit x: Int = 1\n  retourner 0\n", { language: "fr" });
  checkCore(p);
  let n = 0;
  assert.throws(() => runCore(p, { out: () => {}, maxSteps: 200, onStep: () => { n++; } }), /Execution limit exceeded/);
  assert.ok(n > 50 && n <= 200);
});
