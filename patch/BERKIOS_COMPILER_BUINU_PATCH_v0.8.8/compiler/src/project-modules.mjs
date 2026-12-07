/** Chargement et validation des modules Core d'un projet BERKIOS. */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { parseCore, checkCore } from './core-language.mjs';
import { compile } from './compile.mjs';
import { resolveStartOrder, TARGETS } from './app-modules.mjs';

const inside = (root, file) => file === root || file.startsWith(root + sep);

export function loadProjectModules(manifest, manifestFile, project) {
  if (!manifest || (!Array.isArray(manifest.modules) && !manifest.application)) return { modules: [], initialScreen: null, coreModules: [], application: null, watchFiles: [] };
  if (manifest.modules !== undefined && !Array.isArray(manifest.modules)) throw new TypeError('Les modules du projet doivent être un tableau.');
  const root = realpathSync(dirname(resolve(manifestFile)));
  const interfaces = new Set((project.interfaces ?? []).map((item) => item.id));
  const interfaceNames = new Set((project.interfaces ?? []).map((item) => item.name));
  const screenFiles = new Set();
  const componentFiles = new Set();
  const components = new Map();
  const modules = [];
  const coreModules = [];
  const watchFiles = [resolve(manifestFile)];
  const ids = new Set();
  const componentDefinitions = manifest.components ?? [];
  if (!Array.isArray(componentDefinitions)) throw new TypeError('Les composants du projet doivent être un tableau.');
  for (const definition of componentDefinitions) {
    if (!definition || typeof definition.id !== 'string' || !definition.id.trim()) throw new Error('Définition de composant invalide : id obligatoire.');
    if (components.has(definition.id)) throw new Error(`Composant dupliqué : ${definition.id}`);
    if (typeof definition.file !== 'string' || !definition.file.trim()) throw new Error(`Le composant ${definition.id} doit définir un fichier .bk.`);
    const componentPath = resolve(root, definition.file);
    if (!inside(root, componentPath) || !existsSync(componentPath) || !realpathSync(componentPath).startsWith(root + sep)) throw new Error(`Fichier de composant introuvable ou hors projet : ${definition.file}`);
    const canonical = realpathSync(componentPath);
    if (componentFiles.has(canonical)) throw new Error(`Fichier de composant déclaré plusieurs fois : ${definition.file}`);
    componentFiles.add(canonical); watchFiles.push(canonical);
    const compiled = compile(readFileSync(canonical, 'utf8'));
    const errors = compiled.diagnostics.filter((item) => item.severity === 'error');
    if (!compiled.ok || !compiled.project || compiled.project.interfaces?.length !== 1) {
      const detail = errors.map((item) => `${item.code} ligne ${item.line}: ${item.message}`).join('\\n');
      throw new Error(`Compilation du composant ${definition.id} impossible : un composant doit contenir exactement une interface${detail ? `\\n${detail}` : ''}`);
    }
    const props = definition.props ?? {};
    if (!props || typeof props !== 'object' || Array.isArray(props) || Object.values(props).some((v) => typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean')) throw new TypeError(`Les propriétés par défaut du composant ${definition.id} doivent être des valeurs simples.`);
    components.set(definition.id, { id: definition.id, file: definition.file, props, template: compiled.project.interfaces[0] });
  }
  const expandComponent = (placement, screenName) => {
    const definition = components.get(placement.component);
    if (!definition) throw new Error(`Composant inconnu dans l'écran ${screenName} : ${placement.component}`);
    const prefix = placement.id ?? `${placement.component}_${screenName}`;
    if (typeof prefix !== 'string' || !/^[\p{L}_][\p{L}\p{N}_-]*$/u.test(prefix)) throw new Error(`Préfixe d'instance invalide pour le composant ${placement.component}.`);
    const instanceProps = placement.props ?? {};
    if (!instanceProps || typeof instanceProps !== 'object' || Array.isArray(instanceProps)) throw new TypeError(`Les props de ${placement.component} doivent être un objet.`);
    const values = { ...definition.props, ...instanceProps };
    const clone = structuredClone(definition.template);
    const ids = new Map(clone.widgets.map((widget) => [widget.id, `${prefix}_${widget.id}`]));
    const replace = (value) => {
      if (typeof value === 'string') return value.replace(/\{\{([\p{L}_][\p{L}\p{N}_]*)\}\}/gu, (match, key) => Object.hasOwn(values, key) ? String(values[key]) : match);
      if (Array.isArray(value)) return value.map(replace);
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replace(item)]));
      return value;
    };
    const widgets = clone.widgets.map((widget) => {
      const item = replace(widget);
      item.id = ids.get(widget.id);
      for (const key of ['targetWidgetId', 'responseTargetWidgetId']) if (item.buttonAction?.[key] && ids.has(item.buttonAction[key])) item.buttonAction[key] = ids.get(item.buttonAction[key]);
      item.x += Number(placement.x ?? 0); item.y += Number(placement.y ?? 0);
      return item;
    });
    return widgets;
  };
  for (const definition of manifest.modules ?? []) {
    if (!definition || typeof definition !== 'object' || typeof definition.id !== 'string' || !definition.id.trim()) {
      throw new Error('Définition de module invalide : chaque module doit avoir un id.');
    }
    if (ids.has(definition.id)) throw new Error(`Module dupliqué : ${definition.id}`);
    ids.add(definition.id);
    if (typeof definition.entry !== 'string' || !definition.entry.trim()) throw new Error(`Le module ${definition.id} doit définir un fichier entry .bk.`);
    const entry = resolve(root, definition.entry);
    if (!inside(root, entry) || !existsSync(entry) || !realpathSync(entry).startsWith(root + sep)) throw new Error(`Fichier du module introuvable ou hors projet : ${definition.entry}`);
    watchFiles.push(realpathSync(entry));
    const resolveImport = (specifier, importer) => {
      const base = importer ? dirname(importer) : root;
      const candidate = resolve(base, specifier);
      if (!inside(root, candidate) || !existsSync(candidate) || !realpathSync(candidate).startsWith(root + sep)) return null;
      const resolved = realpathSync(candidate);
      if (!watchFiles.includes(resolved)) watchFiles.push(resolved);
      return { filename: resolved, source: readFileSync(resolved, 'utf8') };
    };
    const program = parseCore(readFileSync(entry, 'utf8'), { filename: realpathSync(entry), resolveImport });
    const checked = checkCore(program);
    const dependencies = definition.dependencies ?? [];
    if (!Array.isArray(dependencies) || dependencies.some((value) => typeof value !== 'string' || !value.trim())) throw new TypeError(`Les dépendances du module ${definition.id} doivent être une liste d'identifiants.`);
    const lifecycle = readModuleLifecycle(definition, program);
    coreModules.push({ id: definition.id, entry: definition.entry, module: program.module, functions: checked.functions, types: checked.types, program, dependencies, ...lifecycle });
    const screens = definition.screens ?? [];
    if (!Array.isArray(screens)) throw new TypeError(`Les écrans du module ${definition.id} doivent être un tableau.`);
    for (const screen of screens) {
      if (!screen?.name) throw new Error(`Écran invalide dans le module ${definition.id} : nom obligatoire.`);
      if (screen.file !== undefined) {
        if (typeof screen.file !== 'string' || !screen.file.trim()) throw new Error(`Fichier d'écran invalide dans le module ${definition.id}.`);
        const screenPath = resolve(root, screen.file);
        if (!inside(root, screenPath) || !existsSync(screenPath) || !realpathSync(screenPath).startsWith(root + sep)) throw new Error(`Fichier d'écran introuvable ou hors projet : ${screen.file}`);
        const canonical = realpathSync(screenPath);
        if (screenFiles.has(canonical)) throw new Error(`Fichier d'écran déclaré plusieurs fois : ${screen.file}`);
        screenFiles.add(canonical);
        watchFiles.push(canonical);
        const screenSource = readFileSync(canonical, 'utf8');
        const compiledScreen = compile(screenSource);
        const errors = compiledScreen.diagnostics.filter((item) => item.severity === 'error');
        if (errors.some((item) => item.code === 'E_NO_INTERFACE')) throw new Error(`Le fichier ${screen.file} ne déclare aucune interface BERKIOS.`);
        if (!compiledScreen.ok || !compiledScreen.project) {
          const detail = errors.map((item) => `${item.code} ligne ${item.line}: ${item.message}`).join('\n');
          throw new Error(`Compilation de l'écran ${screen.name} (${screen.file}) impossible${detail ? ` :\n${detail}` : '.'}`);
        }
        const declared = compiledScreen.project.interfaces ?? [];
        if (!declared.length) throw new Error(`Le fichier ${screen.file} ne déclare aucune interface BERKIOS.`);
        for (const ui of declared) {
          if (interfaces.has(ui.id) || interfaceNames.has(ui.name)) throw new Error(`Interface d'écran dupliquée : ${ui.name} (${ui.id})`);
          interfaces.add(ui.id); interfaceNames.add(ui.name); project.interfaces.push(ui);
        }
        if (!screen.interfaceId) {
          if (declared.length !== 1) throw new Error(`L'écran ${screen.name} doit préciser interfaceId car ${screen.file} déclare plusieurs interfaces.`);
          screen.interfaceId = declared[0].id;
        }
      }
      if (!screen.interfaceId) throw new Error(`L'écran ${screen.name} du module ${definition.id} doit définir interfaceId ou file.`);
      if (screen.components !== undefined) {
        if (!Array.isArray(screen.components)) throw new TypeError(`Les composants de l'écran ${screen.name} doivent être un tableau.`);
        const target = project.interfaces.find((ui) => ui.id === screen.interfaceId);
        const usedWidgetIds = new Set(target.widgets.map((widget) => widget.id));
        for (const placement of screen.components) {
          const added = expandComponent(placement, screen.name);
          for (const widget of added) {
            if (usedWidgetIds.has(widget.id)) throw new Error(`Identifiant de widget dupliqué après insertion du composant : ${widget.id}`);
            usedWidgetIds.add(widget.id);
            target.widgets.push(widget);
          }
        }
      }
      if (!interfaces.has(screen.interfaceId)) throw new Error(`Interface BERKIOS inconnue : ${screen.interfaceId}`);
    }
    modules.push({ id: definition.id, dependencies, screens });
  }
  for (const core of coreModules) for (const dep of core.dependencies) if (!ids.has(dep)) throw new Error(`Le module ${core.id} dépend du module inconnu « ${dep} ».`);
  resolveStartOrder(coreModules); // refuse les cycles de dépendances
  const application = loadApplicationFile(manifest.application, { root, inside, watchFiles });
  const initialScreen = manifest.initialScreen ?? null;
  if (initialScreen && !modules.some((m) => m.screens.some((s) => s.name === initialScreen))) throw new Error(`Écran initial inconnu : ${initialScreen}`);
  const componentCatalog = [...components.values()].map(({ id, file, props, template }) => ({ id, file, props, interfaceName: template.name, widgetCount: template.widgets.length }));
  return { modules, initialScreen, coreModules, application, components: componentCatalog, watchFiles };
}

/** Champs optionnels d'un module : cible, événements écoutés, tâches périodiques (validés contre ses fonctions Core). */
function readModuleLifecycle(definition, program) {
  const names = new Set(program.functions.map((fn) => fn.name));
  const target = definition.target ?? 'les-deux';
  if (!TARGETS.includes(target)) throw new Error(`Cible inconnue pour le module ${definition.id} : ${target}. Attendu : ${TARGETS.join(', ')}.`);
  const events = definition.events ?? {};
  if (!events || typeof events !== 'object' || Array.isArray(events)) throw new TypeError(`Les événements du module ${definition.id} doivent être un objet { événement: fonction }.`);
  for (const [event, fn] of Object.entries(events)) {
    if (!event.trim() || typeof fn !== 'string' || !names.has(fn)) throw new Error(`Module ${definition.id} : l'événement « ${event} » pointe vers une fonction Core introuvable (${String(fn)}).`);
  }
  const tasks = definition.tasks ?? [];
  if (!Array.isArray(tasks)) throw new TypeError(`Les tâches du module ${definition.id} doivent être un tableau.`);
  for (const task of tasks) {
    if (!task || typeof task.function !== 'string' || !names.has(task.function)) throw new Error(`Module ${definition.id} : tâche vers une fonction Core introuvable (${String(task?.function)}).`);
    if (!Number.isFinite(Number(task.everyMs)) || Number(task.everyMs) < 100) throw new Error(`Module ${definition.id} : l'intervalle de la tâche ${task.function} doit être d'au moins 100 ms.`);
  }
  return { target, events, tasks };
}

/** CetteApplication : fichier Core optionnel, unique, déclaré par `application` (chaîne ou { entry }) dans le manifeste. */
function loadApplicationFile(declaration, { root, inside, watchFiles }) {
  if (declaration === undefined || declaration === null) return null;
  const entry = typeof declaration === 'string' ? declaration : declaration.entry;
  if (typeof entry !== 'string' || !entry.trim()) throw new Error('Le fichier CetteApplication doit définir un entry .bk.');
  const path = resolve(root, entry);
  if (!inside(root, path) || !existsSync(path) || !realpathSync(path).startsWith(root + sep)) throw new Error(`Fichier CetteApplication introuvable ou hors projet : ${entry}`);
  const canonical = realpathSync(path);
  watchFiles.push(canonical);
  const resolveImport = (specifier, importer) => {
    const candidate = resolve(importer ? dirname(importer) : root, specifier);
    if (!inside(root, candidate) || !existsSync(candidate) || !realpathSync(candidate).startsWith(root + sep)) return null;
    const resolved = realpathSync(candidate);
    if (!watchFiles.includes(resolved)) watchFiles.push(resolved);
    return { filename: resolved, source: readFileSync(resolved, 'utf8') };
  };
  const program = parseCore(readFileSync(canonical, 'utf8'), { filename: canonical, resolveImport });
  const checked = checkCore(program);
  return { entry, module: program.module, functions: checked.functions, program };
}
