/**
 * Hôte d'application BERKIOS : modules de code (cycle de vie) + fichier CetteApplication.
 *
 * - Un module est un fichier Core (.bk) qui gère un aspect de l'application. Il peut définir
 *   `initialiser`, `demarrer`, `arreter` (appelés par l'hôte) et exposer des fonctions `publique`.
 * - CetteApplication est un fichier Core optionnel, unique, dont les procédures nommées
 *   (configurerTheme, auDemarrage, quandPret, avantFermeture, surErreur, surChangementReseau, apresConnexion)
 *   sont appelées par l'hôte quand elles existent.
 * - Les modules démarrent selon leurs dépendances (ModuleRuntime). Les événements et l'état partagé passent par
 *   les commandes système `evenement-emettre`, `etat-notifier` et `etat-observer`.
 *
 * Ce fichier n'importe aucun module Node : il fonctionne dans le navigateur comme dans Node.
 * Le Core est synchrone : l'asynchronisme (tâches périodiques, réactions aux événements) est porté par l'hôte.
 */
import { runCoreFunction, exportedFunctionNames, SUSPEND } from './core-language.mjs';
import { executeBrowserSystemCommand } from '../web/system-commands.mjs';
import { ModuleRuntime } from './module-runtime.mjs';

/** Noms reconnus (français / anglais) → nom canonique. */
const LIFECYCLE_ALIASES = {
  initialiser: ['initialiser', 'initialize'],
  demarrer: ['demarrer', 'démarrer', 'start'],
  arreter: ['arreter', 'arrêter', 'stop'],
};
const APPLICATION_HOOK_ALIASES = {
  configurerTheme: ['configurerTheme', 'configureTheme'],
  auDemarrage: ['auDemarrage', 'onStart'],
  quandPret: ['quandPret', 'quandPrêt', 'onReady'],
  avantFermeture: ['avantFermeture', 'onClose'],
  surErreur: ['surErreur', 'onError'],
  surChangementReseau: ['surChangementReseau', 'onNetworkChange'],
  apresConnexion: ['apresConnexion', 'afterLogin', 'onLogin'],
};
/** Événement système qui déclenche chaque hook automatique de CetteApplication. */
const APPLICATION_HOOK_EVENTS = { surChangementReseau: 'reseau:change', apresConnexion: 'session:connexion', surErreur: 'app:erreur' };
/** Procédures reconnues de CetteApplication → noms acceptés (français / anglais). */
export const APPLICATION_HOOK_NAMES = APPLICATION_HOOK_ALIASES;
export const TARGETS = ['client', 'serveur', 'les-deux'];
const MAX_EVENT_DEPTH = 16;

const memoryStorage = () => { const map = new Map(); return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => void map.set(k, String(v)), removeItem: (k) => void map.delete(k) }; };

function findFunction(program, names) {
  return (program?.functions ?? []).find((fn) => names.includes(fn.name)) ?? null;
}

/**
 * Ordre de démarrage : dépendances d'abord. Lève une erreur claire pour une dépendance inconnue ou un cycle.
 * @param {{id:string, dependencies?:string[]}[]} modules
 */
export function resolveStartOrder(modules) {
  const byId = new Map(modules.map((m) => [m.id, m]));
  const order = []; const state = new Map();
  const visit = (id, chain) => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'visiting') throw new Error(`Dépendance circulaire entre modules : ${[...chain, id].join(' → ')}`);
    const module = byId.get(id);
    state.set(id, 'visiting');
    for (const dep of module.dependencies ?? []) {
      if (!byId.has(dep)) throw new Error(`Le module ${id} dépend du module inconnu « ${dep} ».`);
      visit(dep, [...chain, id]);
    }
    state.set(id, 'done'); order.push(id);
  };
  for (const module of modules) visit(module.id, []);
  return order;
}

/**
 * @typedef {object} ModuleDefinition
 * @property {string} id
 * @property {object} program          programme Core analysé (parseCore)
 * @property {string[]} [dependencies]
 * @property {'client'|'serveur'|'les-deux'} [target]
 * @property {Record<string,string>} [events]   événement → fonction du module appelée avec la charge utile
 * @property {{function:string, everyMs:number}[]} [tasks]  tâches périodiques (jamais simultanées avec elles-mêmes)
 */

/**
 * @param {object} options
 * @param {ModuleDefinition[]} [options.modules]
 * @param {{program:object}|null} [options.application]  CetteApplication (optionnel)
 * @param {'client'|'serveur'} [options.target]          cible de cet hôte : les modules d'une autre cible sont ignorés
 * @param {(command:string,args:any[],ctx:{moduleId:string})=>any} [options.commands]  commandes système (hors événements/état)
 * @param {{setInterval:Function, clearInterval:Function}} [options.timers]
 * @param {(entry:object)=>void} [options.log]
 */
export function createApplicationHost({ modules = [], application = null, target = 'client', commands = null, timers = globalThis, log = () => {}, maxSteps = 1_000_000 } = {}) {
  if (!['client', 'serveur'].includes(target)) throw new TypeError(`Cible d'hôte invalide : ${target}`);
  const storage = memoryStorage();
  const fallback = commands ?? ((command, args) => executeBrowserSystemCommand(command, args, storage));
  const runtime = new ModuleRuntime({ onError: (error, info) => reportError({ module: null, function: info?.event ?? null, error }) });

  const active = modules.filter((m) => (m.target ?? 'les-deux') === 'les-deux' || m.target === target);
  const skipped = modules.filter((m) => !active.includes(m)).map((m) => m.id);
  for (const m of modules) if (m.target !== undefined && !TARGETS.includes(m.target)) throw new Error(`Cible inconnue pour le module ${m.id} : ${m.target}`);
  const activeIds = new Set(active.map((m) => m.id));
  for (const m of active) for (const dep of m.dependencies ?? []) {
    if (skipped.includes(dep)) throw new Error(`Le module ${m.id} dépend de ${dep}, qui n'est pas disponible pour la cible « ${target} ».`);
  }
  const order = resolveStartOrder(active);
  const byId = new Map(active.map((m) => [m.id, m]));
  const exportsOf = new Map(active.map((m) => [m.id, new Set(exportedFunctionNames(m.program, { own: true }))]));
  const appHook = (name) => (application ? findFunction(application.program, APPLICATION_HOOK_ALIASES[name]) : null);

  let status = 'created';
  let eventDepth = 0;
  const intervals = [];
  const running = new Set();
  const journal = [];

  const record = (entry) => { journal.push({ at: Date.now(), ...entry }); if (journal.length > 500) journal.shift(); log(entry); };

  /** Appelle une fonction Core d'un programme ; les commandes passent par l'hôte. */
  function invoke(ownerId, program, fn, args, session = null) {
    const wanted = fn.params.length;
    const values = args.slice(0, wanted); while (values.length < wanted) values.push(null);
    return runCoreFunction(program, fn.name, values, { maxSteps, systemCommand: (command, commandArgs) => dispatch(ownerId, command, commandArgs, session) });
  }

  function reportError({ module, function: fnName, error }) {
    const message = error instanceof Error ? error.message : String(error);
    record({ type: 'error', module, function: fnName, message });
    const hook = appHook('surErreur');
    if (hook && !reportError.active) {
      reportError.active = true;
      try { invoke('CetteApplication', application.program, hook, [{ module, fonction: fnName, message }]); }
      catch (nested) { record({ type: 'error', module: 'CetteApplication', function: hook.name, message: nested instanceof Error ? nested.message : String(nested) }); }
      finally { reportError.active = false; }
    }
  }

  /**
   * Exécution asynchrone par rejeu. Le Core est synchrone : quand une commande de la plateforme renvoie une promesse,
   * l'exécution est interrompue (SUSPEND), la promesse est attendue, puis la fonction est rejouée depuis le début en
   * resservant les résultats déjà obtenus (journal de session, dans l'ordre des commandes). Les effets (état, événements,
   * plateforme) ne sont donc exécutés qu'une fois ; la fonction doit être déterministe hors commandes.
   */
  function dispatch(ownerId, command, args, session = null) {
    if (!session) return dispatchNow(ownerId, command, args);
    if (session.cursor < session.entries.length) {
      const entry = session.entries[session.cursor++];
      if ('error' in entry) throw entry.error;
      return entry.value;
    }
    let value;
    try { value = dispatchNow(ownerId, command, args); }
    catch (error) { session.entries.push({ error }); session.cursor++; throw error; }
    if (value && typeof value.then === 'function') { const signal = new Error('suspendu'); signal[SUSPEND] = true; signal.promise = value; throw signal; }
    session.entries.push({ value }); session.cursor++;
    return value;
  }

  function dispatchNow(ownerId, command, args) {
    switch (command) {
      case 'evenement-emettre': {
        const name = String(args[0] ?? '');
        if (!name) throw new Error('Le nom de l\'événement est obligatoire.');
        if (eventDepth >= MAX_EVENT_DEPTH) throw new Error(`Boucle d'événements détectée (profondeur ${MAX_EVENT_DEPTH}) sur « ${name} ».`);
        eventDepth++;
        try { runtime.emit(name, args[1] ?? null); } finally { eventDepth--; }
        return { emitted: true, event: name };
      }
      case 'etat-notifier': { const key = String(args[0] ?? ''); if (!key) throw new Error('La clé d\'état est obligatoire.'); runtime.setState(key, args[1] ?? null); return { key, value: args[1] ?? null }; }
      // Le Core n'a pas de valeur nulle : une clé absente donne value = "" et exists = faux.
      case 'etat-observer': { const key = String(args[0] ?? ''); const exists = runtime.getState(key, undefined) !== undefined; return { key, exists, value: exists ? runtime.getState(key) : '' }; }
      default: return fallback(command, args, { moduleId: ownerId });
    }
  }

  /** Appelle une fonction d'un module. `publicOnly` : refuse les fonctions non exposées (appels venant d'une interface ou d'un autre module). */
  function call(moduleId, functionName, args = [], { publicOnly = true } = {}) {
    const module = byId.get(moduleId);
    if (!module) throw new Error(`Module inconnu ou inactif : ${moduleId}`);
    if (status !== 'started' && status !== 'starting') throw new Error('L\'application n\'est pas démarrée.');
    const fn = findFunction(module.program, [functionName]);
    if (!fn) throw new Error(`Le module ${moduleId} n'a pas de fonction « ${functionName} ».`);
    if (publicOnly && !exportsOf.get(moduleId).has(functionName)) throw new Error(`La fonction « ${functionName} » du module ${moduleId} n'est pas publique.`);
    return invoke(moduleId, module.program, fn, args);
  }

  /** Comme `call`, mais les commandes de la plateforme peuvent être asynchrones (Bridge réel). */
  async function callAsync(moduleId, functionName, args = [], { publicOnly = true, maxSuspensions = 1000 } = {}) {
    const module = byId.get(moduleId);
    if (!module) throw new Error(`Module inconnu ou inactif : ${moduleId}`);
    if (status !== 'started' && status !== 'starting') throw new Error('L\'application n\'est pas démarrée.');
    const fn = findFunction(module.program, [functionName]);
    if (!fn) throw new Error(`Le module ${moduleId} n'a pas de fonction « ${functionName} ».`);
    if (publicOnly && !exportsOf.get(moduleId).has(functionName)) throw new Error(`La fonction « ${functionName} » du module ${moduleId} n'est pas publique.`);
    const session = { entries: [], cursor: 0 };
    for (let n = 0; n <= maxSuspensions; n++) {
      session.cursor = 0;
      try { return invoke(moduleId, module.program, fn, args, session); }
      catch (error) {
        if (!error?.[SUSPEND]) throw error;
        try { session.entries.push({ value: await error.promise }); }
        catch (failure) { session.entries.push({ error: failure }); }
      }
    }
    throw new Error(`Trop d'attentes asynchrones dans ${moduleId}.${functionName} (limite ${maxSuspensions}).`);
  }

  const lifecycle = (module, kind) => {
    const fn = findFunction(module.program, LIFECYCLE_ALIASES[kind]);
    return fn ? invoke(module.id, module.program, fn, []) : undefined;
  };

  // Enregistrement dans le ModuleRuntime : l'ordre et les dépendances sont gérés par lui.
  for (const module of active) {
    runtime.register({
      id: module.id,
      dependencies: module.dependencies ?? [],
      setup: () => {
        lifecycle(module, 'initialiser');
        for (const [eventName, functionName] of Object.entries(module.events ?? {})) {
          const fn = findFunction(module.program, [functionName]);
          if (!fn) throw new Error(`Le module ${module.id} écoute « ${eventName} » mais n'a pas de fonction « ${functionName} ».`);
          runtime.on(eventName, (payload) => {
            try { invoke(module.id, module.program, fn, [payload]); }
            catch (error) { reportError({ module: module.id, function: functionName, error }); }
          });
        }
        lifecycle(module, 'demarrer');
        record({ type: 'module-started', module: module.id });
      },
      dispose: () => { lifecycle(module, 'arreter'); record({ type: 'module-stopped', module: module.id }); },
    });
  }

  /** Les hooks automatiques de CetteApplication réagissent aux événements système correspondants. */
  function bindApplicationEvents() {
    for (const [hookName, eventName] of Object.entries(APPLICATION_HOOK_EVENTS)) {
      if (hookName === 'surErreur') continue; // appelé directement par reportError
      const hook = appHook(hookName);
      if (!hook) continue;
      runtime.on(eventName, (payload) => {
        try { invoke('CetteApplication', application.program, hook, [payload]); }
        catch (error) { reportError({ module: 'CetteApplication', function: hook.name, error }); }
      });
    }
  }

  function startTasks() {
    for (const module of active) for (const task of module.tasks ?? []) {
      const fn = findFunction(module.program, [task.function]);
      if (!fn) throw new Error(`Tâche du module ${module.id} : fonction « ${task.function} » introuvable.`);
      const everyMs = Number(task.everyMs);
      if (!Number.isFinite(everyMs) || everyMs < 100) throw new Error(`Tâche ${module.id}.${task.function} : l'intervalle doit être d'au moins 100 ms.`);
      const key = `${module.id}.${task.function}`;
      const handle = timers.setInterval(() => {
        if (status !== 'started' || running.has(key)) return; // jamais deux exécutions simultanées de la même tâche
        running.add(key);
        try { invoke(module.id, module.program, fn, []); }
        catch (error) { reportError({ module: module.id, function: task.function, error }); }
        finally { running.delete(key); }
      }, everyMs);
      handle?.unref?.();
      intervals.push(handle);
    }
  }

  const callApplicationHook = (name, args = []) => {
    const hook = appHook(name);
    if (hook) invoke('CetteApplication', application.program, hook, args);
  };

  return {
    /** Ordre de démarrage résolu (dépendances d'abord). */
    order, skipped, runtime, journal,
    get status() { return status; },
    exports: (moduleId) => [...(exportsOf.get(moduleId) ?? [])],
    call, callAsync,
    /** Démarre : configurerTheme → auDemarrage → modules (ordre des dépendances) → quandPret → tâches. */
    async start() {
      if (status !== 'created') throw new Error(`Démarrage impossible depuis l'état « ${status} ».`);
      status = 'starting';
      try {
        bindApplicationEvents();
        callApplicationHook('configurerTheme');
        callApplicationHook('auDemarrage');
        for (const id of order) await runtime.start(id);
        status = 'started';
        callApplicationHook('quandPret');
        startTasks();
        runtime.emit('app:demarree', { modules: order });
      } catch (error) {
        status = 'failed';
        reportError({ module: null, function: 'start', error });
        for (const id of [...order].reverse()) { try { await runtime.stop(id); } catch { /* arrêt au mieux */ } }
        throw error;
      }
      return this;
    },
    /** Arrête : avantFermeture → tâches → modules dans l'ordre inverse. */
    async stop() {
      if (status !== 'started') return false;
      status = 'stopping';
      for (const handle of intervals.splice(0)) timers.clearInterval(handle);
      try { callApplicationHook('avantFermeture'); } catch (error) { reportError({ module: 'CetteApplication', function: 'avantFermeture', error }); }
      for (const id of [...order].reverse()) {
        try { await runtime.stop(id); } catch (error) { reportError({ module: id, function: 'arreter', error }); }
      }
      status = 'stopped';
      return true;
    },
    /** Émet un événement depuis le code hôte (ex. changement réseau détecté par la plateforme). */
    emit: (name, payload) => dispatch('hote', 'evenement-emettre', [name, payload]),
    getState: (key, fallbackValue = null) => runtime.getState(key, fallbackValue),
  };
}
