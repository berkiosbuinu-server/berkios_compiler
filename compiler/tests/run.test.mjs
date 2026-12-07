import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { resolveRunTarget, runCommand, findNativeHost } from "../src/run.mjs";

const example = (name) => readFileSync(new URL(`../examples/${name}`, import.meta.url), "utf8");
const tmp = () => mkdtempSync(join(tmpdir(), "berkios-run-"));
const io = () => { const out = [], err = []; return { out, err, io: { out: (s) => out.push(s), err: (s) => err.push(s) } }; };

test("run sans argument : lit berkios.project.json et son entrée", () => {
  const d = tmp();
  try {
    writeFileSync(join(d, "berkios.project.json"), JSON.stringify({ name: "x", entry: "app.bk" }));
    writeFileSync(join(d, "app.bk"), "x");
    const r = resolveRunTarget([], d);
    assert.ok(r.ok); assert.equal(r.mode, "bk"); assert.ok(r.file.endsWith("app.bk")); assert.ok(r.manifest);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("run sans manifeste : main.bk puis main.bks", () => {
  const d = tmp();
  try {
    writeFileSync(join(d, "main.bks"), "x");
    assert.equal(resolveRunTarget([], d).mode, "bks");
    writeFileSync(join(d, "main.bk"), "x");
    assert.equal(resolveRunTarget([], d).mode, "bk");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("run : dossier vide, fichier absent, extension inconnue, entrée hors projet", () => {
  const d = tmp();
  try {
    assert.equal(resolveRunTarget([], d).key, "noProject");
    assert.equal(resolveRunTarget(["absent.bk"], d).key, "noFile");
    writeFileSync(join(d, "a.txt"), "x");
    assert.equal(resolveRunTarget(["a.txt"], d).key, "badExt");
    writeFileSync(join(d, "berkios.project.json"), JSON.stringify({ entry: "../evil.bk" }));
    assert.equal(resolveRunTarget([], d).key, "outside");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("run : les options avant le fichier sont lues, ce qui suit va au programme", () => {
  const d = tmp();
  try {
    writeFileSync(join(d, "main.bk"), "x");
    const r = resolveRunTarget(["--port", "4000", "--no-open", "main.bk", "saluer", "--nom", "Ada"], d);
    assert.ok(r.ok); assert.equal(r.port, "4000"); assert.equal(r.open, false);
    assert.deepEqual(r.programArgs, ["saluer", "--nom", "Ada"]);
    const p = resolveRunTarget(["--", "saluer"], d);
    assert.deepEqual(p.programArgs, ["saluer"]);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("run --target : auto/desktop/web/windows acceptés, plateformes non implémentées refusées", () => {
  const d = tmp();
  try {
    writeFileSync(join(d, "main.bk"), "x");
    assert.equal(resolveRunTarget([], d).target, "auto");
    assert.ok(resolveRunTarget(["--target", "web"], d).ok);
    assert.ok(resolveRunTarget(["--target", "windows"], d).ok);
    assert.ok(resolveRunTarget(["--target", "desktop"], d).ok);
    assert.equal(resolveRunTarget(["--target", "android"], d).key, "unavailable");
    assert.equal(resolveRunTarget(["--target", "macos"], d).key, "unavailable");
    assert.equal(resolveRunTarget(["--target", "foo"], d).key, "badTarget");
    assert.equal(resolveRunTarget(["--target"], d).key, "needValue");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

/** Faux hôte natif : vérifie que le serveur d'aperçu répond à l'adresse reçue, puis « ferme la fenêtre ». */
function fakeHost(log, exitCode = 0) {
  return (host, args) => {
    const child = new EventEmitter();
    child.kill = () => {};
    log.push({ host, args });
    const url = args[args.indexOf("--dev-url") + 1];
    fetch(new URL("project.json", url)).then((r) => r.json()).then((j) => { log.push({ served: j }); child.emit("exit", exitCode); })
      .catch((e) => { log.push({ fetchError: String(e) }); child.emit("exit", 9); });
    return child;
  };
}

test("run (interface) ouvre l'hôte natif avec l'adresse locale, le titre et la taille, puis arrête le serveur", async () => {
  const d = tmp();
  try {
    writeFileSync(join(d, "main.bk"), example("stock.fr.bk"));
    const o = io(), log = [];
    const code = await runCommand([], o.io, d, { findHost: () => "/fake/berkios-host", spawnHost: fakeHost(log) });
    assert.equal(code, 0, o.err.join("\n"));
    const spawned = log[0];
    assert.equal(spawned.host, "/fake/berkios-host");
    assert.match(spawned.args[spawned.args.indexOf("--dev-url") + 1], /^http:\/\/127\.0\.0\.1:\d+\/$/);
    assert.ok(spawned.args.includes("--title") && spawned.args.includes("--width") && spawned.args.includes("--height"));
    assert.equal(log[1].served?.ok, true, JSON.stringify(log[1]));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("run --target windows sans hôte : erreur claire, rien n'est simulé", async () => {
  const d = tmp();
  try {
    writeFileSync(join(d, "main.bk"), example("stock.fr.bk"));
    const o = io();
    const code = await runCommand(["--target", "windows"], o.io, d, { findHost: () => null });
    assert.equal(code, 1);
    assert.match(o.err.join("\n"), /build-host\.bat/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("run : un hôte qui s'arrête en erreur fait échouer la commande", async () => {
  const d = tmp();
  try {
    writeFileSync(join(d, "main.bk"), example("stock.fr.bk"));
    const o = io();
    const code = await runCommand([], o.io, d, { findHost: () => "/fake/host", spawnHost: fakeHost([], 3) });
    assert.equal(code, 1);
    assert.match(o.err.join("\n"), /code 3|code 3\./);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("run : une source avec erreur n'ouvre aucune fenêtre", async () => {
  const d = tmp();
  try {
    writeFileSync(join(d, "main.bk"), "langue français\n\nceci n'est pas valide\n");
    const o = io(), log = [];
    const code = await runCommand([], o.io, d, { findHost: () => "/fake/host", spawnHost: fakeHost(log) });
    assert.equal(code, 1);
    assert.equal(log.length, 0);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("findNativeHost : BERKIOS_HOST puis dossiers par défaut", () => {
  const d = tmp();
  try {
    const exe = join(d, "h.exe"); writeFileSync(exe, "x");
    assert.equal(findNativeHost({ BERKIOS_HOST: exe }, d), exe);
    assert.equal(findNativeHost({}, d), null);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("run exécute une application commande (.bk) dans un projet", async () => {
  const d = tmp();
  try {
    writeFileSync(join(d, "main.bk"), example("outils.fr.bk"));
    const o = io();
    const code = await runCommand(["--", "saluer", "Ada"], o.io, d);
    assert.equal(code, 0, o.err.join("\n"));
    assert.match(o.out.join("\n"), /Ada/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("run exécute un programme Core (.bks) sans passer par « core »", async () => {
  const d = tmp();
  try {
    writeFileSync(join(d, "main.bks"), readFileSync(new URL("../examples/core/industrial.bks", import.meta.url), "utf8"));
    const o = io();
    const code = await runCommand([], o.io, d);
    assert.equal(code, 0, o.err.join("\n"));
    assert.match(o.out.join("\n"), /vérification réussie/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});


test("run --target desktop délègue exclusivement à l'hôte de fenêtre Rust", async () => {
  const d = tmp();
  try {
    writeFileSync(join(d, "main.bk"), example("stock.fr.bk"));
    const o = io(); let request;
    const code = await runCommand(["--target", "desktop"], o.io, d, {
      findHost: () => "/fake/berkios-host",
      runNative: async (opts) => { request = opts; return 0; },
    });
    assert.equal(code, 0, o.err.join("\n"));
    assert.ok(request.file.endsWith("main.bk"));
    assert.equal(request.host, "/fake/berkios-host");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("run --target desktop échoue clairement si l'hôte Rust n'est pas compilé", async () => {
  const d = tmp();
  try {
    writeFileSync(join(d, "main.bk"), example("stock.fr.bk"));
    const o = io();
    const code = await runCommand(["--target", "desktop"], o.io, d, { findHost: () => null });
    assert.equal(code, 1);
    assert.match(o.err.join("\n"), /berkios-host/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
