import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCore, checkCore, runCoreFunction } from '../src/core-language.mjs';
import { createApplicationHost, resolveStartOrder } from '../src/app-modules.mjs';
import { loadProjectModules } from '../src/project-modules.mjs';

const program = (source, options = {}) => { const p = parseCore(source, options); checkCore(p); return p; };
const noTimers = { setInterval: () => ({}), clearInterval: () => {} };
const manualTimers = () => {
  const jobs = [];
  return { setInterval: (fn, ms) => { const job = { fn, ms }; jobs.push(job); return job; }, clearInterval: (job) => { jobs.splice(jobs.indexOf(job), 1); }, jobs, tick: () => jobs.slice().forEach((job) => job.fn()) };
};
/** Module qui consigne son passage dans l'état « ordre ». */
const tracer = (nom, extra = '') => program(`module "${nom}"\n\nfonction initialiser() -> Vide\n  soit cur = etat_observer("ordre")\n  etat_notifier("ordre", cur.value + "${nom}:init ")\n\nfonction demarrer() -> Vide\n  soit cur = etat_observer("ordre")\n  etat_notifier("ordre", cur.value + "${nom}:start ")\n\nfonction arreter() -> Vide\n  soit cur = etat_observer("ordre")\n  etat_notifier("ordre", cur.value + "${nom}:stop ")\n${extra}`);

/* ───── Langage Core : correctifs et visibilité ───── */

test('Core : une affectation dans un bloc si/pour/essayer est conservée à la sortie du bloc', () => {
  const p = program(`module "Portee"
fonction total() -> Entier
  soit somme = 0
  pour v dans [1, 2, 3]
    somme = somme + v
  retourner somme

fonction choisir(n: Entier) -> Texte
  soit r = "petit"
  si n > 5
    r = "grand"
  retourner r

fonction local() -> Entier
  soit x = 1
  si vrai
    soit x = 99
  retourner x

fonction retourDansEssayer() -> Texte
  essayer
    retourner "ok"
  capturer e
    retourner "erreur"
  retourner "fin"
`);
  assert.equal(runCoreFunction(p, 'total'), 6);
  assert.equal(runCoreFunction(p, 'choisir', [9]), 'grand');
  assert.equal(runCoreFunction(p, 'choisir', [1]), 'petit');
  assert.equal(runCoreFunction(p, 'local'), 1, 'un soit déclaré dans le bloc reste local au bloc');
  assert.equal(runCoreFunction(p, 'retourDansEssayer'), 'ok', 'retourner dans essayer ne doit pas être pris pour une erreur');
});

test('Core : publique/privée sur les fonctions de premier niveau', () => {
  const p = program('module "M"\npublique fonction a() -> Entier\n  retourner 1\nprivée fonction b() -> Entier\n  retourner 2\nfonction c() -> Entier\n  retourner 3\n');
  assert.deepEqual(p.functions.map((f) => [f.name, f.visibility ?? null]), [['a', 'public'], ['b', 'private'], ['c', null]]);
});

test('Core : un import n\'expose que l\'API publique et jamais le cycle de vie', () => {
  const sources = {
    'dep.bk': 'module "Dep"\nfonction initialiser() -> Vide\n  etat_notifier("x", 1)\npublique fonction utile() -> Entier\n  retourner aide() + 1\nfonction aide() -> Entier\n  retourner 41\n',
    'sansmarque.bk': 'module "Sans"\nfonction demarrer() -> Vide\n  etat_notifier("y", 1)\nfonction f() -> Entier\n  retourner 5\n',
  };
  const resolveImport = (spec) => ({ filename: spec, source: sources[spec.replace('./', '')] });
  const p = program('module "Main"\nimporter "./dep.bk" comme Dep\nimporter "./sansmarque.bk" comme Sans\nfonction initialiser() -> Vide\n  etat_notifier("main", 1)\nfonction total() -> Entier\n  retourner Dep.utile() + Sans.f()\n', { resolveImport });
  assert.deepEqual(p.importBindings.Dep.functions, ['utile']);
  assert.deepEqual(p.importBindings.Sans.functions, ['f']);
  assert.equal(runCoreFunction(p, 'total'), 47);
  assert.equal(p.functions.filter((f) => f.name === 'initialiser').length, 1, 'le initialiser de l\'importé n\'est pas fusionné');
  assert.throws(() => program('module "Main"\nimporter "./dep.bk" comme Dep\nfonction t() -> Entier\n  retourner Dep.aide()\n', { resolveImport }), /no exported function 'aide'|aide/);
});

/* ───── Ordre de démarrage ───── */

test('resolveStartOrder : dépendances d\'abord, cycles et inconnus refusés', () => {
  assert.deepEqual(resolveStartOrder([{ id: 'c', dependencies: ['b'] }, { id: 'b', dependencies: ['a'] }, { id: 'a' }]), ['a', 'b', 'c']);
  assert.throws(() => resolveStartOrder([{ id: 'a', dependencies: ['b'] }, { id: 'b', dependencies: ['a'] }]), /circulaire.*a → b → a/);
  assert.throws(() => resolveStartOrder([{ id: 'a', dependencies: ['x'] }]), /module inconnu « x »/);
});

/* ───── Hôte ───── */

test('hôte : CetteApplication, puis modules selon leurs dépendances, puis quandPret ; arrêt dans l\'ordre inverse', async () => {
  const application = { program: program('module "CetteApplication"\nfonction configurerTheme() -> Vide\n  etat_notifier("ordre", "theme ")\nfonction auDemarrage() -> Vide\n  soit cur = etat_observer("ordre")\n  etat_notifier("ordre", cur.value + "app:start ")\nfonction quandPret() -> Vide\n  soit cur = etat_observer("ordre")\n  etat_notifier("ordre", cur.value + "app:ready ")\nfonction avantFermeture() -> Vide\n  soit cur = etat_observer("ordre")\n  etat_notifier("ordre", cur.value + "app:close ")\n') };
  const host = createApplicationHost({ application, timers: noTimers, modules: [
    { id: 'b', program: tracer('B'), dependencies: ['a'] },
    { id: 'a', program: tracer('A') },
  ] });
  assert.deepEqual(host.order, ['a', 'b']);
  await host.start();
  assert.equal(host.getState('ordre'), 'theme app:start A:init A:start B:init B:start app:ready ');
  await host.stop();
  assert.equal(host.getState('ordre'), 'theme app:start A:init A:start B:init B:start app:ready app:close B:stop A:stop ');
  assert.equal(host.status, 'stopped');
});

test('hôte : modules et CetteApplication restent optionnels', async () => {
  const host = createApplicationHost({ timers: noTimers });
  await host.start();
  assert.equal(host.status, 'started');
  await host.stop();
  const seul = createApplicationHost({ timers: noTimers, modules: [{ id: 'm', program: program('module "M"\npublique fonction f() -> Entier\n  retourner 1\n') }] });
  await seul.start();
  assert.equal(seul.call('m', 'f'), 1);
});

test('hôte : seules les fonctions publiques sont appelables de l\'extérieur', async () => {
  const host = createApplicationHost({ timers: noTimers, modules: [{ id: 'm', program: program('module "M"\npublique fonction ouverte() -> Entier\n  retourner interne()\nfonction interne() -> Entier\n  retourner 7\n') }] });
  await host.start();
  assert.equal(host.call('m', 'ouverte'), 7);
  assert.throws(() => host.call('m', 'interne'), /n'est pas publique/);
  assert.throws(() => host.call('m', 'absente'), /pas de fonction/);
  assert.throws(() => host.call('inconnu', 'f'), /Module inconnu/);
  assert.deepEqual(host.exports('m'), ['ouverte']);
});

test('hôte : les modules d\'une autre cible sont ignorés ; une dépendance vers eux est refusée', async () => {
  const mods = [{ id: 'srv', program: tracer('S'), target: 'serveur' }, { id: 'cli', program: tracer('C'), target: 'client' }, { id: 'commun', program: tracer('K'), target: 'les-deux' }];
  const client = createApplicationHost({ timers: noTimers, modules: mods, target: 'client' });
  assert.deepEqual(client.order.sort(), ['cli', 'commun']);
  assert.deepEqual(client.skipped, ['srv']);
  assert.throws(() => createApplicationHost({ timers: noTimers, target: 'client', modules: [{ id: 'srv', program: tracer('S'), target: 'serveur' }, { id: 'cli', program: tracer('C'), target: 'client', dependencies: ['srv'] }] }), /pas disponible pour la cible « client »/);
  assert.throws(() => createApplicationHost({ timers: noTimers, modules: [{ id: 'x', program: tracer('X'), target: 'mars' }] }), /Cible inconnue/);
});

test('hôte : les événements appellent la fonction déclarée, et CetteApplication.surChangementReseau est automatique', async () => {
  const ecoute = program('module "E"\nfonction surMessage(info: Dictionnaire<Texte, Any>) -> Vide\n  etat_notifier("recu", info["texte"])\npublique fonction parler(t: Texte) -> Vide\n  evenement_emettre("message", {"texte": t})\n  evenement_emettre("reseau:change", {"etat": "en-ligne"})\n');
  const application = { program: program('module "CetteApplication"\nfonction surChangementReseau(info: Dictionnaire<Texte, Any>) -> Vide\n  etat_notifier("bandeau", info["etat"])\n') };
  const host = createApplicationHost({ timers: noTimers, application, modules: [{ id: 'e', program: ecoute, events: { message: 'surMessage' } }] });
  await host.start();
  host.call('e', 'parler', ['bonjour']);
  assert.equal(host.getState('recu'), 'bonjour');
  assert.equal(host.getState('bandeau'), 'en-ligne');
  const faux = createApplicationHost({ timers: noTimers, modules: [{ id: 'e', program: ecoute, events: { x: 'nexistepas' } }] });
  await assert.rejects(faux.start(), /n'a pas de fonction « nexistepas »/);
});

test('hôte : une erreur de module est journalisée, transmise à surErreur, et n\'arrête pas les autres', async () => {
  const casse = program('module "Casse"\npublique fonction boum() -> Entier\n  lever "panne"\n  retourner 1\nfonction surMessage(info: Dictionnaire<Texte, Any>) -> Vide\n  lever "écouteur cassé"\n');
  const sain = program('module "Sain"\nfonction surMessage(info: Dictionnaire<Texte, Any>) -> Vide\n  etat_notifier("sain", "oui")\npublique fonction emettre() -> Vide\n  evenement_emettre("message", {"a": 1})\n');
  const application = { program: program('module "CetteApplication"\nfonction surErreur(erreur: Dictionnaire<Texte, Any>) -> Vide\n  etat_notifier("derniere", erreur["message"])\n') };
  const host = createApplicationHost({ timers: noTimers, application, modules: [
    { id: 'casse', program: casse, events: { message: 'surMessage' } },
    { id: 'sain', program: sain, events: { message: 'surMessage' } },
  ] });
  await host.start();
  host.call('sain', 'emettre');
  assert.equal(host.getState('sain'), 'oui', 'le second écouteur est exécuté malgré l\'erreur du premier');
  assert.equal(host.getState('derniere'), 'écouteur cassé');
  assert.ok(host.journal.some((e) => e.type === 'error' && e.module === 'casse'));
  assert.throws(() => host.call('casse', 'boum'), /panne/);
});

test('hôte : tâches périodiques, erreurs isolées, arrêt des minuteries', async () => {
  const timers = manualTimers();
  const tache = program('module "T"\nfonction battre() -> Vide\n  soit n = etat_observer("battements")\n  si n.exists == faux\n    etat_notifier("battements", 1)\n  sinon\n    etat_notifier("battements", n.value + 1)\n    si n.value >= 2\n      lever "trop de battements"\n');
  const host = createApplicationHost({ timers, modules: [{ id: 't', program: tache, tasks: [{ function: 'battre', everyMs: 1000 }] }] });
  await host.start();
  assert.equal(timers.jobs.length, 1);
  timers.tick(); timers.tick(); timers.tick(); timers.tick();
  assert.equal(host.getState('battements'), 4);
  assert.equal(host.journal.filter((e) => e.type === 'error').length, 2, 'les erreurs de tâche sont journalisées sans arrêter la tâche');
  await host.stop();
  assert.equal(timers.jobs.length, 0);
  timers.tick();
  assert.equal(host.getState('battements'), 4, 'plus aucune exécution après l\'arrêt');
  await assert.rejects(createApplicationHost({ timers, modules: [{ id: 't', program: tache, tasks: [{ function: 'battre', everyMs: 10 }] }] }).start(), /au moins 100 ms/);
});

test('hôte : un échec au démarrage arrête proprement les modules déjà démarrés', async () => {
  const mauvais = program('module "Mauvais"\nfonction initialiser() -> Vide\n  lever "initialisation impossible"\n');
  const host = createApplicationHost({ timers: noTimers, modules: [{ id: 'a', program: tracer('A') }, { id: 'b', program: mauvais, dependencies: ['a'] }] });
  await assert.rejects(host.start(), /initialisation impossible/);
  assert.equal(host.status, 'failed');
  assert.match(host.getState('ordre'), /A:stop/);
});

test('hôte : une boucle d\'événements est coupée', async () => {
  const boucle = program('module "B"\nfonction surPing(info: Dictionnaire<Texte, Any>) -> Vide\n  evenement_emettre("ping", {"n": 1})\npublique fonction lancer() -> Vide\n  evenement_emettre("ping", {"n": 0})\n');
  const host = createApplicationHost({ timers: noTimers, modules: [{ id: 'b', program: boucle, events: { ping: 'surPing' } }] });
  await host.start();
  host.call('b', 'lancer');
  assert.ok(host.journal.some((e) => /Boucle d'événements/.test(e.message)));
});

/* ───── Chargeur de manifeste ───── */

function projet(t, fichiers, manifest) {
  const root = mkdtempSync(join(tmpdir(), 'berkios-app-modules-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [nom, contenu] of Object.entries(fichiers)) { mkdirSync(join(root, nom, '..'), { recursive: true }); writeFileSync(join(root, nom), contenu); }
  writeFileSync(join(root, 'berkios.project.json'), JSON.stringify(manifest));
  return { root, file: join(root, 'berkios.project.json') };
}
const MOD = 'module "M"\nfonction surX(i: Dictionnaire<Texte, Any>) -> Vide\n  etat_notifier("x", 1)\nfonction tache() -> Vide\n  etat_notifier("t", 1)\n';

test('chargeur : modules avec cycle de vie, CetteApplication, dépendances et cibles', (t) => {
  const { file } = projet(t, { 'm/a.bk': MOD, 'm/b.bk': MOD, 'CetteApplication.bk': 'module "CetteApplication"\nfonction auDemarrage() -> Vide\n  etat_notifier("ok", 1)\n' }, {
    application: { entry: 'CetteApplication.bk' },
    modules: [{ id: 'b', entry: 'm/b.bk', dependencies: ['a'], target: 'client', events: { x: 'surX' }, tasks: [{ function: 'tache', everyMs: 500 }] }, { id: 'a', entry: 'm/a.bk' }],
  });
  const loaded = loadProjectModules(JSON.parse(JSON.stringify({ application: { entry: 'CetteApplication.bk' }, modules: [{ id: 'b', entry: 'm/b.bk', dependencies: ['a'], target: 'client', events: { x: 'surX' }, tasks: [{ function: 'tache', everyMs: 500 }] }, { id: 'a', entry: 'm/a.bk' }] })), file, { interfaces: [] });
  assert.equal(loaded.application.module, 'CetteApplication');
  const b = loaded.coreModules.find((m) => m.id === 'b');
  assert.deepEqual([b.target, b.dependencies, Object.keys(b.events)], ['client', ['a'], ['x']]);
  assert.equal(loaded.coreModules.find((m) => m.id === 'a').target, 'les-deux');
  assert.ok(loaded.watchFiles.some((f) => f.endsWith('CetteApplication.bk')));
});

test('chargeur : un projet sans module ni CetteApplication reste valide (les deux sont optionnels)', (t) => {
  const { file } = projet(t, {}, {});
  assert.deepEqual(loadProjectModules({}, file, { interfaces: [] }).coreModules, []);
  assert.equal(loadProjectModules({ modules: [] }, file, { interfaces: [] }).application, null);
});

test('chargeur : erreurs claires (cible, événement, tâche, dépendance, cycle, CetteApplication hors projet)', (t) => {
  const { file } = projet(t, { 'm/a.bk': MOD, 'm/b.bk': MOD }, {});
  const charger = (manifest) => loadProjectModules(manifest, file, { interfaces: [] });
  const a = { id: 'a', entry: 'm/a.bk' };
  assert.throws(() => charger({ modules: [{ ...a, target: 'mars' }] }), /Cible inconnue/);
  assert.throws(() => charger({ modules: [{ ...a, events: { x: 'nexistepas' } }] }), /fonction Core introuvable/);
  assert.throws(() => charger({ modules: [{ ...a, tasks: [{ function: 'tache', everyMs: 5 }] }] }), /au moins 100 ms/);
  assert.throws(() => charger({ modules: [{ ...a, dependencies: ['fantome'] }] }), /module inconnu « fantome »/);
  assert.throws(() => charger({ modules: [{ ...a, dependencies: ['b'] }, { id: 'b', entry: 'm/b.bk', dependencies: ['a'] }] }), /circulaire/);
  assert.throws(() => charger({ application: { entry: '../dehors.bk' } }), /introuvable ou hors projet/);
  assert.throws(() => charger({ application: {} }), /doit définir un entry/);
});
