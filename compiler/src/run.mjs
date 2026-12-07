// `berkios run` / `berkios lancer` : point d'entrée unique pour lancer une application BERKIOS.
//   Cibles : auto (hôte Rust natif, puis navigateur), desktop/windows (hôte Rust natif), web (navigateur).
//   berkios run                  → projet du dossier courant (berkios.project.json, sinon main.bk / main.bks)
//   berkios run <dossier>        → projet situé dans ce dossier
//   berkios run main.bk          → application BERKIOS CODE (interface → hôte d'aperçu, commande → exécution CLI)
//   berkios run main.bks         → programme BERKIOS Core
//   berkios run x.berkios        → programme de concurrence déclaratif
// Les anciennes commandes (apercu, lancer, core, concurrence) restent inchangées.
import { existsSync, readFileSync, statSync, realpathSync } from "node:fs";
import { resolve, join, dirname, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { readConfig } from "./config.mjs";

const T = {
  fr: {
    noProject: "Aucun projet à lancer dans {dir}. Attendu : berkios.project.json, main.bk ou main.bks. Pour créer un fichier : berkios nouveau main.bk",
    noFile: "Fichier introuvable : {file}",
    badExt: "Type de fichier non pris en charge : « {file} ». Attendu : .bk, .bks ou .berkios.",
    badManifest: "Manifeste de projet invalide ({file}) : {reason}",
    outside: "Le fichier d’entrée doit rester dans le dossier du projet : {entry}",
    badTarget: "Cible inconnue : « {target} ». Cibles : auto, desktop, web, windows.",
    unavailable: "La cible « {target} » n’est pas disponible pour « berkios run ». Cibles disponibles : desktop/windows (fenêtre native Rust), web (navigateur). Pour Android, utilisez « berkios construire » puis le Studio ou le Bridge.",
    hostMissing: "Hôte natif introuvable (berkios-host). Compilez-le avec build-host.bat (Rust requis), ou indiquez son chemin avec la variable BERKIOS_HOST. Pour utiliser le navigateur : berkios run --target web",
    hostHint: "Hôte natif Rust indisponible. Ouverture de l’aperçu dans le navigateur.",
    hostOpening: "Ouverture de la fenêtre : {name} ({url}). Fermez la fenêtre pour arrêter.",
    hostFailed: "Impossible de lancer l’hôte natif : {reason}",
    hostExited: "L’hôte natif s’est arrêté avec le code {code}.",
    targetNeedsInterface: "L’option --target ne s’applique qu’aux applications avec interface.",
    needValue: "L’option {flag} attend une valeur.",
    interimHost: "Hôte d’exécution : navigateur (aperçu). Pour une fenêtre native Rust : exécutez build-host.bat puis berkios run.",
  },
  en: {
    noProject: "No project to run in {dir}. Expected: berkios.project.json, main.bk or main.bks. To create a file: berkios new main.bk",
    noFile: "File not found: {file}",
    badExt: "Unsupported file type: “{file}”. Expected: .bk, .bks or .berkios.",
    badManifest: "Invalid project manifest ({file}): {reason}",
    outside: "The entry file must stay inside the project folder: {entry}",
    badTarget: "Unknown target: “{target}”. Targets: auto, desktop, web, windows.",
    unavailable: "Target “{target}” is not available for “berkios run”. Available targets: desktop/windows (native Rust window), web (browser). For Android, use “berkios build” then the Studio or the Bridge.",
    hostMissing: "Native host (berkios-host) not found. Build it with build-host.bat (Rust required), or set its path in the BERKIOS_HOST variable. To use the browser: berkios run --target web",
    hostHint: "Native Rust host unavailable. Opening the preview in the browser.",
    hostOpening: "Opening window: {name} ({url}). Close the window to stop.",
    hostFailed: "Could not start the native host: {reason}",
    hostExited: "The native host exited with code {code}.",
    targetNeedsInterface: "The --target option only applies to applications with an interface.",
    needValue: "Option {flag} needs a value.",
    interimHost: "Runtime host: browser (preview). To use a native Rust window, run build-host.bat and then berkios run.",
  },
};
const fmt = (s, p = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(p[k] ?? ""));
function uiLang() {
  const lang = readConfig().language;
  if (lang && T[lang]) return lang;
  return /^fr/i.test(process.env.LC_ALL || process.env.LANG || "") ? "fr" : "en";
}
const inside = (root, target) => target === root || target.startsWith(root + sep);

/**
 * Analyse les arguments de `berkios run` et trouve ce qu'il faut lancer. Fonction pure (hors lecture de fichiers).
 * Les options de `run` (--target, --port, --no-open) se placent AVANT le fichier ; tout ce qui suit le fichier
 * est transmis tel quel au programme. En mode projet (sans fichier), les arguments du programme suivent « -- ».
 * @returns {{ok:true, mode:"bk"|"bks"|"concurrency", file:string, root:string, manifestPath:string|null, manifest:object|null, programArgs:string[], port?:string, open:boolean, target:string}
 *         |{ok:false, key:string, params:object}}
 */
export function resolveRunTarget(args, cwd = process.cwd()) {
  let target = "auto", port, open = true, i = 0, positional;
  for (; i < args.length; i++) {
    const a = args[i];
    if (a === "--") { i++; break; }
    if (a === "--target" || a === "--cible") { if (args[i + 1] === undefined) return { ok: false, key: "needValue", params: { flag: a } }; target = String(args[++i]).toLowerCase(); continue; }
    if (a === "--port" || a === "-p") { if (args[i + 1] === undefined) return { ok: false, key: "needValue", params: { flag: a } }; port = args[++i]; continue; }
    if (a === "--no-open" || a === "--sans-ouvrir") { open = false; continue; }
    if (a.startsWith("-")) break; // option inconnue : appartient au programme
    positional = a; i++; break;
  }
  const programArgs = args.slice(i);
  if (!["auto", "desktop", "web", "windows", "android", "linux", "macos"].includes(target)) return { ok: false, key: "badTarget", params: { target } };
  if (!["auto", "desktop", "web", "windows"].includes(target)) return { ok: false, key: "unavailable", params: { target } };

  let root, file, manifestPath = null, manifest = null;
  const base = positional ? resolve(cwd, positional) : resolve(cwd);
  if (positional && !existsSync(base)) return { ok: false, key: "noFile", params: { file: positional } };

  if (positional && statSync(base).isFile()) {
    file = base; root = dirname(base);
  } else {
    root = base; // dossier de projet
    const mp = join(root, "berkios.project.json");
    if (existsSync(mp)) {
      manifestPath = mp;
      try { manifest = JSON.parse(readFileSync(mp, "utf8")); } catch (e) { return { ok: false, key: "badManifest", params: { file: mp, reason: e.message } }; }
      if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) return { ok: false, key: "badManifest", params: { file: mp, reason: "objet JSON attendu" } };
      const entry = typeof manifest.entry === "string" && manifest.entry.trim() ? manifest.entry : "main.bk";
      file = resolve(root, entry);
      if (!inside(resolve(root), file)) return { ok: false, key: "outside", params: { entry } };
      if (!existsSync(file) || !statSync(file).isFile()) return { ok: false, key: "noFile", params: { file: entry } };
      if (!inside(realpathSync(root), realpathSync(file))) return { ok: false, key: "outside", params: { entry } };
    } else {
      file = ["main.bk", "main.bks"].map((n) => join(root, n)).find((p) => existsSync(p) && statSync(p).isFile());
      if (!file) return { ok: false, key: "noProject", params: { dir: root } };
    }
  }
  const ext = extname(file).toLowerCase();
  const mode = ext === ".bk" ? "bk" : ext === ".bks" ? "bks" : ext === ".berkios" ? "concurrency" : null;
  if (!mode) return { ok: false, key: "badExt", params: { file } };
  return { ok: true, mode, file, root, manifestPath, manifest, programArgs, port, open, target };
}

const COMPILER_ROOT = fileURLToPath(new URL("../", import.meta.url));
const exeName = () => (process.platform === "win32" ? "berkios-host.exe" : "berkios-host");

/** Cherche l'hôte natif : BERKIOS_HOST, BERKIOS_NATIVE_HOST, host/target/release, bridge/engines/native/bin. */
export function findNativeHost(env = process.env, compilerRoot = COMPILER_ROOT) {
  const candidates = [
    env.BERKIOS_HOST, env.BERKIOS_NATIVE_HOST,
    join(compilerRoot, "..", "host", "target", "release", exeName()),
    join(compilerRoot, "..", "host", "berkios-host", "target", "release", exeName()),
    join(compilerRoot, "..", "bridge", "engines", "native", "bin", exeName()),
  ].filter(Boolean);
  return candidates.find((p) => { try { return statSync(p).isFile(); } catch { return false; } }) ?? null;
}

/** Ouvre l'application dans une fenêtre native : serveur d'aperçu local + hôte Rust en mode --dev-url. */
async function runNative({ file, port, host, io, t, spawnHost }) {
  const { compileForPreview, startPreview } = await import("./preview.mjs");
  const first = compileForPreview(file);
  for (const w of first.warnings) io.err(w);
  if (!first.ok) { for (const e of first.errors) io.err(e); io.err(`Échec : ${first.errors.length} erreur(s).`); return 1; }
  let server;
  try { server = await startPreview({ file, port: port === undefined ? 0 : Number(port), open: false, onReload: () => io.out(`Rechargé (${new Date().toLocaleTimeString()}).`) }); }
  catch (e) { io.err(String(e?.message ?? e)); return 1; }
  const canvas = first.project?.canvas ?? {};
  const windowConfig = first.project?.window ?? {};
  const appName = first.project?.name || "Application BERKIOS";
  const name = windowConfig.title || `${appName}${first.project?.appVersion ? ` v${first.project.appVersion}` : ""}`;
  const hostArgs = ["--dev-url", server.url, "--title", name,
    "--width", String(windowConfig.width ?? canvas.width ?? 1024), "--height", String(windowConfig.height ?? canvas.height ?? 720),
    "--min-width", String(windowConfig.minWidth ?? 320), "--min-height", String(windowConfig.minHeight ?? 280),
    "--max-width", String(windowConfig.maxWidth ?? 0), "--max-height", String(windowConfig.maxHeight ?? 0),
    "--resizable", String(windowConfig.resizable !== false), "--maximized", String(windowConfig.maximized === true),
    "--frameless", String(windowConfig.frameless === true), "--fullscreen", String(windowConfig.fullscreen === true),
    "--fixed-size", String(windowConfig.fixedSize === true)];
  if (windowConfig.positionX !== null && windowConfig.positionX !== undefined) hostArgs.push("--position-x", String(windowConfig.positionX));
  if (windowConfig.positionY !== null && windowConfig.positionY !== undefined) hostArgs.push("--position-y", String(windowConfig.positionY));
  io.out(fmt(t.hostOpening, { name, url: server.url }));
  return await new Promise((done) => {
    let child, finished = false;
    const finish = async (code) => { if (finished) return; finished = true; await server.close(); done(code); };
    try { child = spawnHost(host, hostArgs); }
    catch (e) { io.err(fmt(t.hostFailed, { reason: String(e?.message ?? e) })); return void finish(1); }
    child.once("error", (e) => { io.err(fmt(t.hostFailed, { reason: String(e?.message ?? e) })); finish(1); });
    child.once("exit", (code) => { if (code) io.err(fmt(t.hostExited, { code })); finish(code ? 1 : 0); });
    process.once("SIGINT", () => { try { child.kill(); } catch { /* déjà arrêté */ } finish(0); });
  });
}

/** Exécute `berkios run`. Renvoie le code de sortie. */
export async function runCommand(args, io = { out: (s) => console.log(s), err: (s) => console.error(s) }, cwd = process.cwd(), deps = {}) {
  const findHost = deps.findHost ?? findNativeHost;
  const spawnHost = deps.spawnHost ?? ((host, hostArgs) => spawn(host, hostArgs, { stdio: "ignore", windowsHide: false }));
  const executeNative = deps.runNative ?? runNative;
  const t = T[uiLang()];
  if (["--help", "-h", "--aide", "aide", "help"].includes(args[0])) { const { run } = await import("./cli.mjs"); return run(["--help"], io); }
  const r = resolveRunTarget(args, cwd);
  if (!r.ok) { io.err(fmt(t[r.key], r.params)); return r.key === "badTarget" || r.key === "unavailable" || r.key === "needValue" ? 2 : 1; }

  if (r.mode === "bks") {
    const { run } = await import("./cli.mjs");
    const projectArgs = r.manifestPath && r.manifest?.codeLanguage ? ["--project", r.manifestPath] : [];
    return run(["core", r.file, ...projectArgs], io);
  }
  if (r.mode === "concurrency") {
    const { runConcurrencyProgram } = await import("../../bridge/concurrency-program-runtime.mjs");
    try { io.out(JSON.stringify(await runConcurrencyProgram(JSON.parse(readFileSync(r.file, "utf8")), { root: r.root }), null, 2)); return 0; }
    catch (e) { io.err(JSON.stringify({ error: e?.code || "program_failed", message: String(e?.message || e) }, null, 2)); return 1; }
  }
  // .bk : le résultat de la compilation décide entre interface et commande.
  const source = readFileSync(r.file, "utf8");
  if (/^\s*concurrence\s+native\s*$/im.test(source)) {
    const { runNativeConcurrencyBk } = await import("./concurrency-native.mjs");
    try {
      const result = await runNativeConcurrencyBk(source, { root: r.root });
      io.out(JSON.stringify(result, null, 2));
      for (const item of result.output || []) io.out(typeof item.value === "string" ? item.value : JSON.stringify(item.value));
      return 0;
    } catch (e) { io.err(JSON.stringify({ error: e?.code || "program_failed", message: String(e?.message || e) }, null, 2)); return 1; }
  }
  const { compileForPreview, previewCommand } = await import("./preview.mjs");
  const probe = compileForPreview(r.file);
  if (probe.isCli) {
    const { run } = await import("./cli.mjs");
    return run(["lancer", r.file, ...r.programArgs], io);
  }
  const host = r.target === "web" ? null : findHost();
  // Les cibles desktop et windows utilisent exclusivement l'hôte de fenêtre Rust.
  // En mode auto, on conserve l'aperçu navigateur si le binaire Rust n'est pas installé.
  if (r.target === "desktop" || r.target === "windows") {
    if (!host) { io.err(t.hostMissing); return 1; }
    return executeNative({ file: r.file, port: r.port, host, io, t, spawnHost });
  }
  if (host && r.target === "auto") return executeNative({ file: r.file, port: r.port, host, io, t, spawnHost });
  if (r.target === "auto") io.out(t.hostHint);
  const previewArgs = [r.file, ...(r.port !== undefined ? ["--port", r.port] : []), ...(r.open ? [] : ["--no-open"])];
  const code = await previewCommand(previewArgs, io);
  if (code === 0) io.out(t.interimHost);
  return code;
}
