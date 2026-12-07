import { existsSync, readFileSync, writeFileSync, mkdirSync, cpSync, statSync, realpathSync, readdirSync } from "node:fs";
import { basename, extname, resolve, join, dirname, relative } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { compile, formatDiagnostic } from "./compile.mjs";
import { translate, printAst } from "./printer.mjs";
import { runCli } from "./runtime.mjs";
import { exportScript } from "./export.mjs";
import { availableLanguages, getLexicon } from "./lexicon.mjs";
import { readConfig, writeConfig } from "./config.mjs";
import { parseCore, checkCore, runCore } from "./core-language.mjs";
import { getSystemInfo } from "./system-info-node.mjs";

const VERSION = "0.8.8"

// BUINU : bibliothèque standard livrée avec BERKIOS CODE.
const BUINU_STDLIB_DIR = fileURLToPath(new URL("../stdlib/buinu/", import.meta.url));
function resolveCoreModule(specifier, from, entryPath) {
  const normalized = String(specifier).replaceAll("\\", "/");
  const buinuMatch = /^buinu\/(.+?)(?:\.bks)?$/i.exec(normalized);
  if (buinuMatch) {
    const relativeName = `${buinuMatch[1]}.bks`;
    const candidate = resolve(BUINU_STDLIB_DIR, relativeName);
    const root = resolve(BUINU_STDLIB_DIR);
    if (!candidate.startsWith(root + "/") || !existsSync(candidate)) return null;
    return { filename: `buinu:${relativeName}`, source: readFileSync(candidate, "utf8") };
  }
  const candidate = resolve(dirname(from || entryPath), specifier);
  if (!existsSync(candidate)) return null;
  return { filename: candidate, source: readFileSync(candidate, "utf8") };
}

/* Messages de l'outil lui-même (distincts des messages du compilateur, qui suivent la langue du fichier). */
const UI = {
  fr: {
    help: `BERKIOS — compilateur BERKIOS CODE (.bk) v${VERSION}

Langue de programmation :
  berkios --lg --fr           choisit le français (première configuration)
  berkios -m --lg --en        change de langue (ici : anglais)
  berkios --lg                affiche la langue actuelle

Commandes :
  berkios create <nom> [--type interface|commande] [--language fr|en|es|sw] crée un projet complet
  berkios nouveau <fichier.bk> [--type commande]   crée un fichier de départ dans votre langue
  berkios installer <nom_bibliothèque>              installe une bibliothèque locale (ex. temps)
  berkios systeme commandes [--lang fr|en|es|sw]     liste les commandes système disponibles
  berkios systeme info <identifiant>                 affiche le contrat d’une commande système
  berkios check [projet|fichier.bk|fichier.bks]    vérifie le projet ou le fichier sans rien écrire
  berkios valider <fichier.bk>                     vérifie le fichier sans rien écrire
  berkios compiler <fichier.bk> [-o sortie.json]   produit le projet BERKIOS (.berkios.json)
  berkios construire <dossier|fichier.bk> [-o dossier] construit le projet dans dist/ par défaut
  berkios traduire <fichier.bk> --vers <fr|en> [-o sortie.bk]
  berkios apercu <fichier.bk> [--port N] [--sans-ouvrir]   affiche l'application dans le navigateur (rechargement automatique)

Applications en ligne de commande (type commande) :
  berkios lancer <fichier.bk> [commande] [arguments]   exécute l'application directement
  berkios concurrence <programme.berkios>               exécute un programme de concurrence asynchrone
  berkios exporter <fichier.bk> [-o app.mjs]           crée un script Node.js autonome
  berkios core <fichier.bks> [--project projet.berkios.json]  vérifie avec la langue du projet

Règle : un fichier = une seule langue. Les commentaires ne sont pas conservés par « traduire ».`,
    langSet: "Langue de programmation : {lang}.", langNone: "Aucune langue configurée. Exemple : berkios --lg --fr",
    langCurrent: "Langue de programmation actuelle : {lang}.", langSame: "La langue de programmation est déjà {lang}.",
    langLocked: "La langue est déjà configurée ({lang}). Pour la changer : berkios -m --lg --{code}",
    langUnknown: "Langue « {code} » non disponible. Langues disponibles : {available}.",
    needLang: "Aucune langue configurée. Exécutez d’abord : berkios --lg --fr  (ou --en)",
    noFile: "Fichier introuvable : {file}", exists: "Le fichier existe déjà : {file}", usage: "Usage : berkios {cmd} <fichier.bk>",
    unknownCmd: "Commande inconnue : {cmd}. Voir : berkios --aide",
    created: "Fichier créé : {file}", ok: "OK — {file} est valide ({w} avertissement(s)).",
    written: "Écrit : {file}", failed: "Échec : {n} erreur(s).", needTarget: "Indiquez la langue cible : --vers fr  ou  --vers en",
    notCli: "Ce fichier n’est pas une application de type commande (voir : berkios nouveau x.bk --type commande).", notCliOnly: "Cette commande ne s’applique qu’aux applications de type commande.", badType: "Type inconnu : « {type} ». Choix : interface, commande.",
    tplCliApp: "Mon outil", tplCmd: "saluer", tplCmdDesc: "Dit bonjour", tplArg: "nom", tplOpt: "répétitions", tplHello: "Bonjour ",
    tplApp: "Ma première application", tplHome: "Accueil", tplTitle: "Bonjour", tplBtn: "Cliquer ici", tplMsg: "Bravo !", tplName: "titre", tplBtnName: "valider",
  },
  en: {
    help: `BERKIOS — BERKIOS CODE (.bk) compiler v${VERSION}

Programming language:
  berkios --lg --en           choose English (first-time setup)
  berkios -m --lg --fr        switch language (here: French)
  berkios --lg                show the current language

Commands:
  berkios create <name> [--type interface|command] [--language fr|en|es|sw] create a project
  berkios new <file.bk> [--type command]           create a starter file in your language
  berkios install <library_name>                    install a local library (e.g. time)
  berkios system commands [--lang fr|en|es|sw]       list available system commands
  berkios system info <command_id>                   show a system command contract
  berkios check [project|file.bk|file.bks]         check a project or source file without writing
  berkios validate <file.bk>                       check the file without writing anything
  berkios compile <file.bk> [-o output.json]       produce the BERKIOS project (.berkios.json)
  berkios build <directory|file.bk> [-o directory] build the project into dist/ by default
  berkios translate <file.bk> --to <fr|en> [-o output.bk]
  berkios preview <file.bk> [--port N] [--no-open]  show the application in the browser (auto-reload)

Command-line applications (type command):
  berkios run <file.bk> [command] [arguments]      run the application directly
  Advanced block: « concurrence native » in .bk for async/await and tasks
  berkios concurrency <program.berkios>            run an asynchronous concurrency program
  berkios export <file.bk> [-o app.mjs]            create a standalone Node.js script
  berkios core <file.bks>                           check and run BERKIOS Core

Rule: one file = one language. Comments are not kept by « translate ».`,
    langSet: "Programming language: {lang}.", langNone: "No language configured. Example: berkios --lg --en",
    langCurrent: "Current programming language: {lang}.", langSame: "The programming language is already {lang}.",
    langLocked: "The language is already configured ({lang}). To change it: berkios -m --lg --{code}",
    langUnknown: "Language « {code} » is not available. Available languages: {available}.",
    needLang: "No language configured. Run first: berkios --lg --en  (or --fr)",
    noFile: "File not found: {file}", exists: "File already exists: {file}", usage: "Usage: berkios {cmd} <file.bk>",
    unknownCmd: "Unknown command: {cmd}. See: berkios --help",
    created: "File created: {file}", ok: "OK — {file} is valid ({w} warning(s)).",
    written: "Written: {file}", failed: "Failed: {n} error(s).", needTarget: "Give the target language: --to fr  or  --to en",
    notCli: "This file is not an application of type command (see: berkios new x.bk --type command).", notCliOnly: "This command only applies to applications of type command.", badType: "Unknown type: « {type} ». Choices: interface, command.",
    tplCliApp: "My tool", tplCmd: "greet", tplCmdDesc: "Says hello", tplArg: "name", tplOpt: "count", tplHello: "Hello ",
    tplApp: "My first application", tplHome: "Home", tplTitle: "Hello", tplBtn: "Click here", tplMsg: "Well done!", tplName: "title", tplBtnName: "confirm",
  },
};
const COMMANDS = { create: ["create", "créer", "creer"], new: ["nouveau", "new"], check: ["check", "vérifier", "verifier"], validate: ["valider", "validate"], compile: ["compiler", "compile"], build: ["construire", "build"], translate: ["traduire", "translate"], run: ["lancer", "run"], export: ["exporter", "export"], core: ["core", "exécuter-code", "execute-code"] };
const fmt = (s, p = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(p[k] ?? ""));

function starterSource(kind, language, t) {
  const lex = getLexicon(language);
  if (!lex) throw new Error(`Langue inconnue : ${language}`);
  const labels = UI[language] ?? t;
  const isCommand = ["commande", "command"].includes(kind);
  const ast = isCommand ? {
    language: lex.code,
    applications: [{ name: labels.tplCliApp, version: "1.0", appType: "TYPE_COMMAND", author: "", description: "", platforms: null, edition: "pro" }],
    models: [], interfaces: [],
    commands: [{
      name: labels.tplCmd, description: labels.tplCmdDesc,
      params: [{ kind: "argument", name: labels.tplArg, type: "T_TEXT", required: true }, { kind: "option", name: labels.tplOpt, type: "T_INT", default: 1 }],
      action: [{ k: "repeat", n: { k: "ref", name: labels.tplOpt }, body: [{ k: "print", e: { k: "cat", parts: [{ k: "str", v: labels.tplHello }, { k: "ref", name: labels.tplArg }] } }] }],
    }],
  } : {
    language: lex.code,
    applications: [{ name: labels.tplApp, version: "1.0", appType: "TYPE_INTERFACE", author: "", description: "", platforms: null, edition: "pro" }],
    models: [], commands: [],
    interfaces: [{ name: labels.tplHome, items: [
      { kind: "label", name: labels.tplName, text: labels.tplTitle, children: [], textSize: 26, bold: true },
      { kind: "button", name: labels.tplBtnName, text: labels.tplBtn, children: [], onClick: { type: "A_MESSAGE", message: labels.tplMsg } },
    ] }],
  };
  return printAst(ast, lex);
}

function uiLanguage(config) {
  if (config.language && UI[config.language]) return config.language;
  return /^fr/i.test(process.env.LC_ALL || process.env.LANG || "") ? "fr" : "en";
}

function option(args, names) {
  const i = args.findIndex((a) => names.includes(a));
  return i >= 0 ? args[i + 1] : undefined;
}

/** Résout uniquement les dépendances locales déclarées explicitement dans les manifestes.
 * Chaque dépendance est { "nom": { "path": "./libs/nom", "version": "1.2.0" } }.
 * Le manifeste d'une bibliothèque est berkios.library.json (ou berkios.project.json).
 * Aucun téléchargement ni script tiers n'est exécuté pendant la résolution.
 */
function resolveLocalDependencies(projectRoot, manifest) {
  const lock = { lockfileVersion: 1, dependencies: {} };
  const visiting = new Set();
  const rootReal = realpathSync(projectRoot);
  const inside = (base, target) => target === base || target.startsWith(base + (process.platform === "win32" ? "\\" : "/"));
  const digest = (value) => createHash("sha256").update(value).digest("hex");

  function visit(dependencies, ownerDir, chain = []) {
    if (dependencies == null) return;
    if (typeof dependencies !== "object" || Array.isArray(dependencies)) throw new Error('Le champ « dependencies » doit être un objet associant chaque bibliothèque à { path, version }.');
    for (const [name, spec] of Object.entries(dependencies).sort(([a], [b]) => a.localeCompare(b))) {
      if (!/^[a-zA-Z0-9._-]+$/.test(name)) throw new Error(`Nom de dépendance invalide : ${name}`);
      if (!spec || typeof spec !== "object" || Array.isArray(spec) || typeof spec.path !== "string" || !spec.path.trim()) {
        throw new Error(`Dépendance « ${name} » : indiquez un chemin local avec { "path": "...", "version": "..." }.`);
      }
      const candidate = resolve(ownerDir, spec.path);
      if (!existsSync(candidate) || !statSync(candidate).isDirectory()) throw new Error(`Dépendance « ${name} » introuvable : ${candidate}`);
      const realDir = realpathSync(candidate);
      // Les dépendances doivent rester dans le projet ; aucun chemin absolu/externe n'est accepté.
      if (!inside(rootReal, realDir)) throw new Error(`Dépendance « ${name} » hors du dossier projet refusée : ${spec.path}`);
      const manifestFile = [join(realDir, "berkios.library.json"), join(realDir, "berkios.project.json")].find(existsSync);
      if (!manifestFile) throw new Error(`Manifeste introuvable pour la dépendance « ${name} » : attendu berkios.library.json.`);
      let depManifest;
      try { depManifest = JSON.parse(readFileSync(manifestFile, "utf8")); }
      catch (error) { throw new Error(`Manifeste invalide pour « ${name} » : ${error.message}`); }
      if (!depManifest || typeof depManifest !== "object" || Array.isArray(depManifest)) throw new Error(`Manifeste invalide pour « ${name} » : un objet JSON est attendu.`);
      const actualName = typeof depManifest.name === "string" ? depManifest.name : name;
      const actualVersion = typeof depManifest.version === "string" ? depManifest.version : "0.0.0";
      if (actualName !== name) throw new Error(`Dépendance « ${name} » : le manifeste déclare le nom « ${actualName} ».`);
      if (spec.version && spec.version !== "*" && spec.version !== actualVersion) throw new Error(`Conflit de version pour « ${name} » : demandé ${spec.version}, disponible ${actualVersion}. Seules les versions exactes sont prises en charge.`);
      const key = `${name}@${actualVersion}`;
      if (visiting.has(key)) throw new Error(`Cycle de dépendances détecté : ${[...chain, key].join(" -> ")}`);
      const entry = { name, version: actualVersion, path: relative(rootReal, realDir).replaceAll("\\", "/"), manifest: manifestFile.endsWith("berkios.library.json") ? "berkios.library.json" : "berkios.project.json", integrity: `sha256-${digest(readFileSync(manifestFile))}` };
      const previous = lock.dependencies[name];
      if (previous && (previous.version !== entry.version || previous.integrity !== entry.integrity)) throw new Error(`Versions ou contenus incompatibles détectés pour la dépendance « ${name} ».`);
      lock.dependencies[name] = entry;
      if (!previous) {
        visiting.add(key);
        visit(depManifest.dependencies, realDir, [...chain, key]);
        visiting.delete(key);
      }
    }
  }
  visit(manifest.dependencies, rootReal);
  return lock;
}

/** Résout et compile les modules explicitement importés depuis les dépendances locales.
 * Directives prises en charge dans les fichiers .bk : `importer alpha`, `import alpha`,
 * `importer "alpha"` ou `import "alpha"`. Les directives sont retirées avant compilation.
 * Chaque module doit avoir une entrée .bk compilable indiquée par `entry` dans son manifeste,
 * ou un fichier index.bk/main.bk conventionnel. Les modules compilés sont embarqués dans l'artefact.
 */
function resolveImportedModules(projectRoot, rootSource, lock, language) {
  const importsFrom = (source) => {
    const names = [];
    const lines = source.split(/\r?\n/);
    const importLine = /^\s*(?:importer|import)\s+(?:"([^"]+)"|'([^']+)'|([a-zA-Z0-9._-]+))\s*(?:#.*)?$/i;
    for (const line of lines) {
      const match = line.match(importLine);
      if (match) names.push(match[1] || match[2] || match[3]);
    }
    return [...new Set(names)];
  };
  const stripImports = (source) => source.split(/\r?\n/).filter((line) => !/^\s*(?:importer|import)\s+(?:"[^"]+"|'[^']+'|[a-zA-Z0-9._-]+)\s*(?:#.*)?$/i.test(line)).join("\n");
  const dependencies = lock.dependencies || {};
  const modules = [];
  const symbols = new Map();
  const done = new Set();
  const visiting = new Set();

  function visit(name, chain = []) {
    if (!dependencies[name]) throw new Error(`Import « ${name} » non résolu : ajoutez cette bibliothèque à « dependencies » dans berkios.project.json.`);
    if (done.has(name)) return;
    if (visiting.has(name)) throw new Error(`Cycle d’imports détecté : ${[...chain, name].join(" -> ")}`);
    visiting.add(name);
    const dependency = dependencies[name];
    const dir = resolve(projectRoot, dependency.path);
    const manifestPath = join(dir, dependency.manifest);
    const libManifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const candidates = [libManifest.entry, "src/index.bk", "index.bk", "main.bk", "src/main.bk"].filter(Boolean);
    const entry = candidates.map((candidate) => resolve(dir, candidate)).find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
    if (!entry) throw new Error(`Entrée .bk introuvable pour « ${name} » : renseignez "entry" dans ${manifestPath}.`);
    const realEntry = realpathSync(entry);
    const realDir = realpathSync(dir);
    if (realEntry !== realDir && !realEntry.startsWith(realDir + (process.platform === "win32" ? "\\" : "/"))) throw new Error(`L’entrée du module « ${name} » sort du dossier de la bibliothèque.`);
    const source = readFileSync(realEntry, "utf8");
    const declaredExports = libManifest.exports ?? [];
    if (!Array.isArray(declaredExports) || declaredExports.some((symbol) => typeof symbol !== "string" || !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(symbol))) {
      throw new Error(`Exports invalides pour « ${name} » : « exports » doit être une liste de noms de symboles valides.`);
    }
    const exports = [...new Set(declaredExports)];
    if (exports.length !== declaredExports.length) throw new Error(`Exports dupliqués dans le module « ${name} ».`);
    for (const symbol of exports) {
      const previous = symbols.get(symbol);
      if (previous && previous !== name) throw new Error(`Conflit de symbole exporté « ${symbol} » entre « ${previous} » et « ${name} ». Renommez le symbole ou séparez les imports.`);
      symbols.set(symbol, name);
    }
    for (const child of importsFrom(source)) visit(child, [...chain, name]);
    const compiled = compile(stripImports(source), { language: libManifest.language || language, messagesLanguage: language });
    if (!compiled.ok) {
      const details = compiled.diagnostics.filter((d) => d.severity === "error").map((d) => `${d.code} ligne ${d.line}: ${d.message}`).join("; ");
      throw new Error(`Échec de compilation du module « ${name} » (${relative(projectRoot, realEntry)}): ${details}`);
    }
    // Les exports doivent correspondre à des symboles réellement déclarés dans le module.
    // Le langage .bk expose ici les commandes, modèles, interfaces et applications compilés.
    const ast = compiled.ast ?? {};
    const declarations = [
      ...(ast.commands ?? []).map((item) => [item.name, "command"]),
      ...(ast.models ?? []).map((item) => [item.name, "model"]),
      ...(ast.interfaces ?? []).map((item) => [item.name, "interface"]),
      ...(ast.applications ?? []).map((item) => [item.name, "application"]),
    ];
    const declaredKinds = new Map(declarations.filter(([symbol]) => typeof symbol === "string").map(([symbol, kind]) => [symbol, kind]));
    for (const symbol of exports) {
      if (!declaredKinds.has(symbol)) {
        throw new Error(`Export « ${symbol} » introuvable dans le module « ${name} » : déclarez ce symbole dans le fichier d’entrée ou retirez-le de « exports ».`);
      }
    }
    const exportKinds = Object.fromEntries(exports.map((symbol) => [symbol, declaredKinds.get(symbol)]));
    modules.push({ name, version: dependency.version, entry: relative(projectRoot, realEntry).replaceAll("\\", "/"), exports, exportKinds, artifact: compiled.cli ?? compiled.project });
    visiting.delete(name);
    done.add(name);
  }

  const sourceNames = importsFrom(rootSource);
  for (const name of sourceNames) visit(name);
  const linkage = {
    schemaVersion: 1,
    modules: modules.map(({ name, version, exports, exportKinds }) => ({ name, version, exports, exportKinds })),
    symbols: [...symbols.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, module]) => ({ name, module, kind: modules.find((item) => item.name === module)?.exportKinds?.[name] ?? "unknown" })),
  };
  return { modules, source: stripImports(rootSource), imports: sourceNames, linkage };
}

function checkSource(entryPath, manifest, projectRoot, config, io, t, fail, say) {
  const ext = extname(entryPath).toLowerCase();
  const language = manifest?.language ?? config.language;
  if (language && !getLexicon(language)) return fail("langUnknown", { code: language, available: availableLanguages().join(", ") });
  if (ext === ".bks") {
    try {
      const program = parseCore(readFileSync(entryPath, "utf8"), {
        language: manifest?.codeLanguage,
        filename: entryPath,
        resolveImport: (specifier, from) => resolveCoreModule(specifier, from, entryPath),
      });
      const result = checkCore(program);
      io.out(`BERKIOS Core : ${program.module} — ${result.functions} fonction(s), ${result.types} type(s) : vérification réussie.`);
      return 0;
    } catch (error) {
      io.err(`${entryPath}:${error.line ?? 1}:${error.col ?? 1} ${error.code ?? "E_CORE_CHECK"} : ${error.message}`);
      return 1;
    }
  }
  if (ext !== ".bk") { io.err(`Type de fichier non pris en charge : ${entryPath}. Extensions attendues : .bk ou .bks.`); return 1; }
  let source = readFileSync(entryPath, "utf8");
  if (manifest && projectRoot) {
    try {
      const lock = resolveLocalDependencies(projectRoot, manifest);
      source = resolveImportedModules(projectRoot, source, lock, language).source;
    } catch (error) { io.err(`Résolution des dépendances/imports impossible : ${error.message}`); return 1; }
  }
  const result = compile(source, { language, messagesLanguage: language });
  for (const diagnostic of result.diagnostics) (diagnostic.severity === "error" ? io.err : io.out)(formatDiagnostic(diagnostic, result.lexicon, entryPath));
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length;
  if (!result.ok) return fail("failed", { n: errors });
  say("ok", { file: entryPath, w: result.diagnostics.filter((diagnostic) => diagnostic.severity !== "error").length });
  return 0;
}

/** Point d'entrée testable : renvoie le code de sortie. */
export function run(argv, io = { out: (s) => console.log(s), err: (s) => console.error(s) }) {
  const config = readConfig();
  const t = UI[uiLanguage(config)];
  const say = (key, p) => io.out(fmt(t[key], p));
  const fail = (key, p) => { io.err(fmt(t[key], p)); return 1; };
  const args = [...argv];

  // Catalogue système embarqué dans le paquet compilateur : lecture seule, sans exécution locale.
  if (["systeme", "system"].includes(args[0])) {
    const action = args[1] || "commandes";
    const lang = option(args.slice(2), ["--lang", "--lg-lang"]) || config.language || "fr";
    const labels = { fr: "fr", en: "en", es: "es", sw: "sw" };
    if (!labels[lang]) { io.err(`Langue inconnue : ${lang}. Choix : fr, en, es, sw.`); return 1; }
    let catalog;
    try { catalog = JSON.parse(readFileSync(new URL("./system-command-registry.json", import.meta.url), "utf8")); }
    catch (error) { io.err(`Catalogue système illisible : ${error.message}`); return 1; }
    const commands = catalog.commands || [];
    if (["commandes", "commands", "liste", "list"].includes(action)) {
      const domain = option(args.slice(2), ["--domaine", "--domain"]);
      const selected = commands.filter(c => !domain || c.domain === domain);
      io.out(`BERKIOS CODE — ${selected.length} commande(s) système (registre ${catalog.schemaVersion || "?"})`);
      for (const c of selected) io.out(`${c.id}\t${c.labels?.[lang] || c.name}\t${c.status}\t${c.permission}`);
      return 0;
    }
    if (["info", "detail", "details"].includes(action)) {
      const id = args[2];
      const command = commands.find(c => c.id === id || c.name === id || c.labels?.[lang]?.toLocaleLowerCase() === String(id || "").toLocaleLowerCase());
      if (!command) { io.err(`Commande système introuvable : ${id || "<identifiant>"}. Utilisez « berkios systeme commandes ».`); return 1; }
      io.out(JSON.stringify(command, null, 2));
      return 0;
    }
    io.err("Usage : berkios systeme commandes [--lang fr|en|es|sw] | berkios systeme info <identifiant>");
    return 1;
  }

  // Gestion des bibliothèques BERKIOS CODE installables localement.
  if (["installer", "install"].includes(args[0])) {
    const name = String(args[1] || "").toLowerCase();
    const libraries = {
      temps: { file: "temps.bklib", source: `# Bibliothèque BERKIOS CODE : temps (v1.0.0)
# Fonctions documentées : date_aujourdhui, heure_actuelle, attendre
# API prévue pour les expressions BERKIOS CODE.
` },
      time: { file: "temps.bklib", source: `# BERKIOS CODE time library (v1.0.0)
# Documented API: today, current_time, wait
` },
    };
    const lib = libraries[name];
    if (!lib) return fail("unknownCmd", { cmd: `installer ${name || "<bibliothèque>"}. Bibliothèques intégrées : temps, time` });
    const dest = join(process.env.BERKIOS_HOME || join(homedir(), ".berkios"), "libraries");
    mkdirSync(dest, { recursive: true });
    const out = join(dest, lib.file);
    writeFileSync(out, lib.source, "utf8");
    io.out(`Bibliothèque « ${name} » installée : ${out}`);
    io.out("Note : le gestionnaire installe le manifeste de bibliothèque. Les fonctions seront utilisables dans le code compilé lorsqu’elles seront prises en charge par la version du compilateur.");
    return 0;
  }
  const isRun = COMMANDS.run.includes(args[0]);
  if (!args.length || (!isRun && args.some((a) => ["--aide", "--help", "-h", "aide", "help"].includes(a)))) { io.out(t.help); return 0; }
  if (!isRun && args.includes("--version")) { io.out(VERSION); return 0; }

  /* ── langue de programmation : --lg --fr  /  -m --lg --en ── */
  if (!isRun && args.includes("--lg")) {
    const modify = args.includes("-m");
    const lgAt = args.indexOf("--lg");
    const code = (args.find((a) => /^--[a-z]{2}$/.test(a) && a !== "--lg") ?? (args[lgAt + 1] && !args[lgAt + 1].startsWith("-") ? `--${args[lgAt + 1]}` : ""))?.slice(2);
    if (!code) {
      if (!config.language) { say("langNone"); return 0; }
      say("langCurrent", { lang: getLexicon(config.language)?.msg("LANG_OF") ?? config.language }); return 0;
    }
    const lex = getLexicon(code);
    if (!lex) return fail("langUnknown", { code, available: availableLanguages().join(", ") });
    if (config.language === code) { say("langSame", { lang: lex.msg("LANG_OF") }); return 0; }
    if (config.language && !modify) return fail("langLocked", { lang: getLexicon(config.language)?.msg("LANG_OF") ?? config.language, code });
    writeConfig({ ...config, language: code });
    io.out(fmt(UI[code]?.langSet ?? t.langSet, { lang: lex.msg("LANG_OF") }));
    return 0;
  }

  const [cmdWord, ...rest] = args;
  const cmd = Object.keys(COMMANDS).find((k) => COMMANDS[k].includes(cmdWord));
  if (!cmd) return fail("unknownCmd", { cmd: cmdWord });
  const positional = rest.find((a, i) => !a.startsWith("-") && !["-o", "--vers", "--to", "--type", "--language", "--lang"].includes(rest[i - 1]));
  if (cmd === "create") {
    if (!positional) return fail("usage", { cmd: cmdWord });
    const projectRoot = resolve(positional);
    if (existsSync(projectRoot)) return fail("exists", { file: projectRoot });
    const projectName = basename(projectRoot);
    if (!projectName || projectName === "." || projectName === "..") return fail("usage", { cmd: cmdWord });
    const language = option(rest, ["--language", "--lang"]) ?? config.language ?? uiLanguage(config);
    if (!getLexicon(language)) return fail("langUnknown", { code: language, available: availableLanguages().join(", ") });
    const kind = option(rest, ["--type"]) ?? "interface";
    if (!["interface", "commande", "command"].includes(kind)) return fail("badType", { type: kind });
    try {
      mkdirSync(projectRoot, { recursive: true });
      const source = starterSource(kind, language, t);
      writeFileSync(join(projectRoot, "main.bk"), source, { flag: "wx" });
      writeFileSync(join(projectRoot, "berkios.project.json"), JSON.stringify({ name: projectName, version: "1.0.0", entry: "main.bk", language, targets: ["json"] }, null, 2) + "\n", { flag: "wx" });
      writeFileSync(join(projectRoot, ".gitignore"), "dist/\nberkios.lock.json\nnode_modules/\n", { flag: "wx" });
      writeFileSync(join(projectRoot, "README.md"), `# ${projectName}\n\nProjet BERKIOS CODE.\n\n\`\`\`bash\nberkios check\nberkios build\nberkios run\n\`\`\`\n`, { flag: "wx" });
      io.out(`Projet BERKIOS créé : ${projectRoot}`);
      io.out("Fichiers : berkios.project.json, main.bk, README.md, .gitignore");
      io.out("Prochaines étapes : cd " + positional + " ; berkios check ; berkios build ; berkios run");
      return 0;
    } catch (error) {
      io.err(`Création du projet impossible : ${error.message}`);
      return 1;
    }
  }
  const file = positional ?? ((cmd === "build" || cmd === "check") ? "." : undefined);
  if (!file || (cmd === "run" && file.startsWith("-"))) return fail("usage", { cmd: cmdWord });
  const path = resolve(file);

  if (cmd === "core") {
    if (!existsSync(path)) return fail("noFile", { file });
    try {
      const projectPath = option(rest, ["--project"]);
      let coreLanguage;
      if (projectPath) {
        const resolvedProjectPath = resolve(projectPath);
        if (!existsSync(resolvedProjectPath)) return fail("noFile", { file: projectPath });
        let projectConfig;
        try { projectConfig = JSON.parse(readFileSync(resolvedProjectPath, "utf8")); }
        catch { io.err(`Configuration de projet JSON invalide : ${projectPath}`); return 1; }
        coreLanguage = projectConfig?.codeLanguage;
        if (!coreLanguage) { io.err(`Le projet ${projectPath} ne définit pas « codeLanguage ». Choisissez fr, en, es ou sw dans les propriétés du projet.`); return 1; }
      }
      const program = parseCore(readFileSync(path, "utf8"), {
        language: coreLanguage,
        filename: path,
        resolveImport: (specifier, from) => resolveCoreModule(specifier, from, path),
      });
      const checked = checkCore(program);
      io.out(`BERKIOS Core : ${program.module} — ${checked.functions} fonction(s), ${checked.types} type(s) : vérification réussie.`);
      const code = runCore(program, { out: (value) => io.out(value), systemInfo: getSystemInfo });
      return Number.isInteger(code) ? code : 0;
    } catch (e) {
      io.err(`${file}:${e.line ?? 1}:${e.col ?? 1} ${e.code ?? "E_CORE_RUNTIME"} : ${e.message}`);
      return 1;
    }
  }

  if (cmd === "new") {
    if (!config.language) return fail("needLang");
    if (existsSync(path)) return fail("exists", { file });
    const kind = option(rest, ["--type"]) ?? "interface";
    if (!["interface", "commande", "command"].includes(kind)) return fail("badType", { type: kind });
    writeFileSync(path, starterSource(kind, config.language, t), { flag: "wx" });
    say("created", { file });
    return 0;
  }

  if (!existsSync(path)) return fail("noFile", { file });

  if (cmd === "check") {
    let projectRoot = statSync(path).isDirectory() ? path : dirname(path);
    let manifest = null;
    let manifestPath = join(projectRoot, "berkios.project.json");
    if (statSync(path).isDirectory() || basename(path) === "berkios.project.json") {
      if (basename(path) === "berkios.project.json") manifestPath = path;
      if (existsSync(manifestPath)) {
        try { manifest = JSON.parse(readFileSync(manifestPath, "utf8")); }
        catch (error) { io.err(`Manifeste de projet JSON invalide (${manifestPath}) : ${error.message}`); return 1; }
        if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) { io.err("Le manifeste doit être un objet JSON."); return 1; }
      }
      const entry = typeof manifest?.entry === "string" && manifest.entry.trim() ? manifest.entry : (existsSync(join(projectRoot, "main.bk")) ? "main.bk" : "main.bks");
      const rootReal = realpathSync(projectRoot);
      if (manifest?.targets !== undefined && (!Array.isArray(manifest.targets) || manifest.targets.some((target) => target !== "json"))) {
        io.err('Cible non prise en charge. Pour cette version, « targets » accepte uniquement ["json"].'); return 1;
      }
      if (manifest?.resources !== undefined && !Array.isArray(manifest.resources)) { io.err('Le champ « resources » doit être une liste de chemins.'); return 1; }
      for (const resource of manifest?.resources ?? []) {
        if (typeof resource !== "string" || !resource.trim()) { io.err("Chaque ressource doit être un chemin relatif non vide."); return 1; }
        const resourcePath = resolve(projectRoot, resource);
        if (resourcePath !== rootReal && !resourcePath.startsWith(rootReal + (process.platform === "win32" ? "\\" : "/"))) { io.err(`Ressource hors du dossier projet refusée : ${resource}`); return 1; }
        if (!existsSync(resourcePath)) return fail("noFile", { file: resourcePath });
        const resourceReal = realpathSync(resourcePath);
        if (resourceReal !== rootReal && !resourceReal.startsWith(rootReal + (process.platform === "win32" ? "\\" : "/"))) { io.err(`La ressource résout en dehors du dossier du projet : ${resource}`); return 1; }
      }
      const entryPath = resolve(projectRoot, entry);
      if (entryPath !== rootReal && !entryPath.startsWith(rootReal + (process.platform === "win32" ? "\\" : "/"))) { io.err("Le chemin du fichier d’entrée doit rester dans le dossier du projet."); return 1; }
      if (!existsSync(entryPath) || !statSync(entryPath).isFile()) return fail("noFile", { file: entryPath });
      if (!realpathSync(entryPath).startsWith(rootReal + (process.platform === "win32" ? "\\" : "/"))) { io.err("Le fichier d’entrée résout en dehors du dossier du projet."); return 1; }
      return checkSource(entryPath, manifest, projectRoot, config, io, t, fail, say);
    }
    if (!statSync(path).isFile()) return fail("noFile", { file });
    return checkSource(path, manifest, projectRoot, config, io, t, fail, say);
  }

  // Build piloté par manifeste : berkios construire <dossier-projet|berkios.project.json>.
  // Les builds fichier-à-fichier restent compatibles avec le comportement historique ci-dessous.
  if (cmd === "build" && (statSync(path).isDirectory() || basename(path) === "berkios.project.json")) {
    const projectRoot = statSync(path).isDirectory() ? path : dirname(path);
    const manifestPath = statSync(path).isDirectory() ? join(path, "berkios.project.json") : path;
    if (!existsSync(manifestPath)) return fail("noFile", { file: manifestPath });
    let manifest;
    try { manifest = JSON.parse(readFileSync(manifestPath, "utf8")); }
    catch (error) { io.err(`Manifeste de projet JSON invalide (${manifestPath}) : ${error.message}`); return 1; }
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) { io.err("Le manifeste doit être un objet JSON."); return 1; }
    const name = typeof manifest.name === "string" && manifest.name.trim() ? manifest.name.trim() : basename(projectRoot);
    const entry = typeof manifest.entry === "string" && manifest.entry.trim() ? manifest.entry : "main.bk";
    const targets = manifest.targets ?? ["json"];
    if (!Array.isArray(targets) || targets.some((target) => target !== "json")) {
      io.err('Cible non prise en charge. Pour cette version, « targets » accepte uniquement ["json"].'); return 1;
    }
    const rootReal = realpathSync(projectRoot);
    const entryPath = resolve(projectRoot, entry);
    if (entryPath !== rootReal && !entryPath.startsWith(rootReal + (process.platform === "win32" ? "\\" : "/"))) {
      io.err("Le chemin du fichier d’entrée doit rester dans le dossier du projet."); return 1;
    }
    if (!existsSync(entryPath) || !statSync(entryPath).isFile()) return fail("noFile", { file: entryPath });
    const entryReal = realpathSync(entryPath);
    if (entryReal !== rootReal && !entryReal.startsWith(rootReal + (process.platform === "win32" ? "\\" : "/"))) {
      io.err("Le fichier d’entrée résout en dehors du dossier du projet."); return 1;
    }
    if (manifest.resources !== undefined && !Array.isArray(manifest.resources)) { io.err('Le champ « resources » doit être une liste de chemins.'); return 1; }
    let dependencyLock;
    try { dependencyLock = resolveLocalDependencies(projectRoot, manifest); }
    catch (error) { io.err(`Résolution des dépendances impossible : ${error.message}`); return 1; }
    const projectLanguage = manifest.language || config.language;
    if (projectLanguage && !getLexicon(projectLanguage)) return fail("langUnknown", { code: projectLanguage, available: availableLanguages().join(", ") });
    const originalProjectSource = readFileSync(entryPath, "utf8");
    let imported;
    try { imported = resolveImportedModules(projectRoot, originalProjectSource, dependencyLock, projectLanguage); }
    catch (error) { io.err(`Résolution des imports impossible : ${error.message}`); return 1; }
    const projectSource = imported.source;
    const built = compile(projectSource, { language: projectLanguage, messagesLanguage: projectLanguage });
    for (const d of built.diagnostics) (d.severity === "error" ? io.err : io.out)(formatDiagnostic(d, built.lexicon, entryPath));
    if (!built.ok) return fail("failed", { n: built.diagnostics.filter((d) => d.severity === "error").length });
    const outDir = resolve(option(rest, ["-o"]) ?? join("dist", name));
    mkdirSync(outDir, { recursive: true });
    const artifactName = built.cli ? `${name}.berkios-cli.json` : `${name}.berkios.json`;
    const artifact = structuredClone(built.cli ?? built.project);
    if (imported.modules.length) artifact.modules = imported.modules;
    if (imported.modules.some((module) => module.exports.length)) artifact.linkage = imported.linkage;
    writeFileSync(join(outDir, artifactName), JSON.stringify(artifact, null, 2) + "\n", "utf8");
    const copiedResources = [];
    for (const resource of manifest.resources ?? []) {
      if (typeof resource !== "string" || !resource.trim()) { io.err("Chaque ressource doit être un chemin relatif non vide."); return 1; }
      const sourceResource = resolve(projectRoot, resource);
      const insideRoot = sourceResource === rootReal || sourceResource.startsWith(rootReal + (process.platform === "win32" ? "\\" : "/"));
      if (!insideRoot) { io.err(`Ressource hors du dossier projet refusée : ${resource}`); return 1; }
      if (!existsSync(sourceResource)) return fail("noFile", { file: sourceResource });
      const resourceReal = realpathSync(sourceResource);
      if (resourceReal !== rootReal && !resourceReal.startsWith(rootReal + (process.platform === "win32" ? "\\" : "/"))) {
        io.err(`La ressource résout en dehors du dossier du projet : ${resource}`); return 1;
      }
      const resourceDest = join(outDir, "resources", resource);
      mkdirSync(dirname(resourceDest), { recursive: true });
      cpSync(sourceResource, resourceDest, { recursive: true, errorOnExist: false, force: true });
      copiedResources.push(resource.replaceAll("\\", "/"));
    }
    const lockPath = join(projectRoot, "berkios.lock.json");
    writeFileSync(lockPath, JSON.stringify(dependencyLock, null, 2) + "\n", "utf8");
    mkdirSync(join(outDir, "dependencies"), { recursive: true });
    for (const dependency of Object.values(dependencyLock.dependencies)) {
      const sourceDir = realpathSync(resolve(projectRoot, dependency.path));
      const dependencyDest = join(outDir, "dependencies", `${dependency.name}-${dependency.version}`);
      cpSync(sourceDir, dependencyDest, { recursive: true, force: true, filter: (source) => !source.split(/[\\/]/).some((part) => part === ".git" || part === "node_modules") });
    }
    cpSync(lockPath, join(outDir, "berkios.lock.json"));
    const buildInfo = { schemaVersion: 1, name, version: manifest.version ?? "0.0.0", language: built.language ?? projectLanguage ?? null, entry, artifact: artifactName, resources: copiedResources, imports: imported.imports, modules: imported.modules.map(({ name: moduleName, version, entry: moduleEntry, exports, exportKinds }) => ({ name: moduleName, version, entry: moduleEntry, exports, exportKinds })), linkage: imported.linkage, dependencies: Object.values(dependencyLock.dependencies).map(({ name: dependencyName, version, integrity }) => ({ name: dependencyName, version, integrity })), lockfile: "berkios.lock.json", targets: ["json"] };
    writeFileSync(join(outDir, "build-manifest.json"), JSON.stringify(buildInfo, null, 2) + "\n", "utf8");
    say("written", { file: outDir });
    return 0;
  }

  const source = readFileSync(path, "utf8");
  const options = { language: config.language, messagesLanguage: config.language };

  if (cmd === "translate") {
    const target = option(rest, ["--vers", "--to"]);
    if (!target) return fail("needTarget");
    if (!getLexicon(target)) return fail("langUnknown", { code: target, available: availableLanguages().join(", ") });
    const r = translate(source, target, options);
    if (!r.ok) {
      for (const d of r.diagnostics) io.err(`${file}:${d.line}:${d.col} ${d.severity} : ${d.message}`);
      return 1;
    }
    const out = option(rest, ["-o"]);
    if (out) { writeFileSync(resolve(out), r.text, "utf8"); say("written", { file: out }); } else io.out(r.text.trimEnd());
    return 0;
  }

  const r = compile(source, options);
  if (cmd === "run" && r.ok && !r.cli) return fail("notCli");
  if (cmd === "export" && r.ok && !r.cli) return fail("notCliOnly");
  for (const d of r.diagnostics) (d.severity === "error" ? io.err : io.out)(formatDiagnostic(d, r.lexicon, file));
  const errors = r.diagnostics.filter((d) => d.severity === "error").length;
  if (!r.ok) return fail("failed", { n: errors });
  if (cmd === "validate") { say("ok", { file, w: r.diagnostics.length }); return 0; }
  if (cmd === "run") return runCli(r.cli, rest.slice(1), io);
  const base = basename(file, extname(file));
  if (cmd === "export") {
    const out = option(rest, ["-o"]) ?? `${base}.mjs`;
    writeFileSync(resolve(out), exportScript(r.cli), "utf8");
    say("written", { file: out });
    return 0;
  }
  const defaultOut = cmd === "build"
    ? join("dist", r.cli ? `${base}.berkios-cli.json` : `${base}.berkios.json`)
    : (r.cli ? `${base}.berkios-cli.json` : `${base}.berkios.json`);
  const out = option(rest, ["-o"]) ?? defaultOut;
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(resolve(out), JSON.stringify(r.cli ?? r.project, null, 2) + "\n", "utf8");
  say("written", { file: out });
  return 0;
}
