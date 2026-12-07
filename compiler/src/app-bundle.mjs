/**
 * Paquet d'application pour les runtimes qui n'embarquent pas l'analyseur Core (Flutter / Dart).
 *
 * Le compilateur (JS) analyse et vérifie les modules et CetteApplication ; il en tire un paquet JSON (arbre syntaxique
 * simplifié) que `bridge/runtime/berkios_app_host.dart` exécute. Le Dart n'a donc ni analyseur ni vérificateur :
 * toute erreur de syntaxe ou de type est refusée ici, à la génération.
 *
 * Sous-ensemble pris en charge côté Dart : fonctions, variables, si / pour / tant que / essayer, listes, dictionnaires,
 * opérateurs, appels de fonctions (y compris `alias.fonction()` d'un module importé), commandes système.
 * Non pris en charge : classes, interfaces, génériques de types, accès aux champs d'objets typés.
 * Une construction non prise en charge est signalée avec sa ligne ; elle n'est jamais ignorée en silence.
 */
import { parseCore, checkCore, exportedFunctionNames, isSystemCommandFunction } from './core-language.mjs';
import { APPLICATION_HOOK_NAMES, resolveStartOrder } from './app-modules.mjs';

export const APP_BUNDLE_FORMAT = 'berkios-app-bundle/1';
const STATEMENTS = new Set(['let', 'assign', 'memberAssign', 'expr', 'print', 'return', 'if', 'while', 'for', 'try', 'raise']);
const EXPRESSIONS = new Set(['num', 'str', 'bool', 'name', 'list', 'map', 'unary', 'binary', 'index', 'member', 'call']);
/** Fonctions intégrées du Core (noms français, anglais, espagnol, swahili) : mêmes noms que l'interpréteur JS. */
export const CORE_BUILTINS = Object.freeze({
  len: ['len', 'longueur', 'longitud', 'urefu'], abs: ['abs'], sum: ['sum', 'somme', 'suma', 'jumlisha'],
  add: ['additionner', 'addition', 'ajouter', 'addieren', 'sumar', 'ongeza'], sub: ['soustraire', 'restar', 'toa'],
  mul: ['multiplier', 'multiplicar', 'kuzidisha', 'multiply'], div: ['diviser', 'dividir', 'gawanya', 'divide'],
  mod: ['modulo', 'reste', 'resta'], min: ['min'], max: ['max'],
});
const BUILTIN_NAMES = new Set(Object.values(CORE_BUILTINS).flat());
const COMMAND_WRAPPERS = new Set(['commande', 'commande_systeme', 'system_command']);

/** Convertit un résultat d'analyse en arbre JSON minimal (sans lignes, types ni métadonnées). */
function simplify(node) {
  if (Array.isArray(node)) return node.map(simplify);
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'line' || key === 'type' || key === 'typeParams' || key === 'returnType' || key === 'col') continue;
    out[key] = simplify(value);
  }
  return out;
}

/** Cherche ce que le runtime Dart ne sait pas exécuter. Rend [{ line, message }]. */
export function dartUnsupported(program, label = program.module) {
  const issues = []; const used = new Set();
  const names = new Set((program.functions ?? []).map((f) => f.name));
  const aliases = new Set(Object.keys(program.importBindings ?? {}).map((a) => a.toLocaleLowerCase()));
  const add = (line, message) => issues.push({ line: line ?? null, message: `${label} : ${message}` });
  if ((program.types ?? []).length) add(null, 'les classes ne sont pas prises en charge par le runtime Flutter.');
  if ((program.interfaces ?? []).length) add(null, 'les interfaces ne sont pas prises en charge par le runtime Flutter.');
  const expr = (e, line) => {
    if (!e || typeof e !== 'object') return;
    if (!EXPRESSIONS.has(e.k)) { add(line, `expression « ${e.k} » non prise en charge par le runtime Flutter.`); return; }
    switch (e.k) {
      case 'list': e.items.forEach((x) => expr(x, line)); break;
      case 'map': e.entries.forEach((x) => { expr(x.key, line); expr(x.value, line); }); break;
      case 'unary': expr(e.e, line); break;
      case 'binary': expr(e.left, line); expr(e.right, line); break;
      case 'index': expr(e.object, line); expr(e.index, line); break;
      case 'member': expr(e.object, line); break;
      case 'call': {
        e.args.forEach((x) => expr(x, line));
        if (e.callee.k === 'member') {
          const ns = e.callee.object?.k === 'name' ? e.callee.object.n.toLocaleLowerCase() : '';
          if (!aliases.has(ns)) add(line, `appel de méthode « .${e.callee.name}() » non pris en charge (seules les fonctions importées « alias.fonction() » le sont).`);
        } else {
          const name = e.callee.n;
          if (BUILTIN_NAMES.has(name) || names.has(name)) break;
          if (COMMAND_WRAPPERS.has(name)) { if (e.args[0]?.k === 'str') used.add(String(e.args[0].v)); else add(line, `« ${name} » exige un nom de commande littéral pour le runtime Flutter.`); }
          else if (isSystemCommandFunction(name)) used.add(name.replace(/_/g, '-'));
          else add(line, `fonction « ${name} » inconnue.`);
        }
        break;
      }
      default: break;
    }
  };
  const block = (stmts) => { for (const s of stmts ?? []) stmt(s); };
  const stmt = (s) => {
    if (!STATEMENTS.has(s.k)) { add(s.line, `instruction « ${s.k} » non prise en charge par le runtime Flutter.`); return; }
    for (const key of ['e', 'cond', 'iter', 'object']) if (s[key]) expr(s[key], s.line);
    for (const key of ['then', 'else', 'body', 'catch']) if (Array.isArray(s[key])) block(s[key]);
  };
  for (const fn of program.functions ?? []) block(fn.body);
  return { issues, commands: [...used].sort() };
}

function describe(program, id) {
  const { issues, commands } = dartUnsupported(program, id);
  return { issues, commands };
}

function programJson(program) {
  const aliases = {};
  for (const [alias, binding] of Object.entries(program.importBindings ?? {})) aliases[alias.toLocaleLowerCase()] = [...(binding.functions ?? [])];
  return { functions: program.functions.map((f) => ({ name: f.name, params: f.params.map((p) => p.name), imported: !!f.imported, body: simplify(f.body) })), aliases };
}

/** Analyse et vérifie les sources (même résolution d'imports que le Studio) : { coreModules, application } pour l'hôte JS. */
export function parseAppSources({ appModules = [], application = null } = {}) {
  const resolveImport = (specifier) => {
    const id = String(specifier).split('/').pop().replace(/\.bk$/, '');
    const found = appModules.find((m) => m.id === id);
    return found ? { filename: `modules/${found.id}.bk`, source: found.source } : null;
  };
  const parse = (source, filename) => { const program = parseCore(source, { filename, resolveImport }); checkCore(program); return program; };
  return {
    coreModules: appModules.map((m) => ({ id: m.id, program: parse(m.source, `modules/${m.id}.bk`), dependencies: [...(m.dependencies ?? [])], target: m.target ?? 'les-deux', events: { ...(m.events ?? {}) }, tasks: (m.tasks ?? []).map((t) => ({ function: t.function, everyMs: t.everyMs })) })),
    application: application ? { program: parse(application.source, 'CetteApplication.bk') } : null,
  };
}

/**
 * Construit le paquet à partir des modules du Studio (`appModules` : { id, source, dependencies, target, events, tasks })
 * et de CetteApplication (`application` : { source }). Lève une erreur claire à la première anomalie.
 */
export function buildAppBundle(input = {}) {
  const { coreModules, application } = parseAppSources(input);
  const problems = []; const commands = new Set();
  const modules = coreModules.map((m) => {
    const found = describe(m.program, m.id); problems.push(...found.issues); found.commands.forEach((c) => commands.add(c));
    return { id: m.id, target: m.target, dependencies: m.dependencies, events: m.events, tasks: m.tasks, exports: exportedFunctionNames(m.program, { own: true }), program: programJson(m.program) };
  });
  resolveStartOrder(modules);
  let app = null;
  if (application) {
    const found = describe(application.program, 'CetteApplication'); problems.push(...found.issues); found.commands.forEach((c) => commands.add(c));
    app = { program: programJson(application.program) };
  }
  if (problems.length) {
    const error = new Error(`Le runtime Flutter ne peut pas exécuter ces modules :\n- ${problems.map((p) => `${p.message}${p.line ? ` (ligne ${p.line})` : ''}`).join('\n- ')}`);
    error.code = 'E_DART_UNSUPPORTED'; error.problems = problems; throw error;
  }
  return { format: APP_BUNDLE_FORMAT, hookNames: APPLICATION_HOOK_NAMES, modules, application: app, commands: [...commands].sort() };
}
