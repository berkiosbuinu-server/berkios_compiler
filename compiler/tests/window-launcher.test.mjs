import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const runSource = readFileSync(path.resolve(here, "../src/run.mjs"), "utf8");
const hostMain = path.resolve(here, "../../host/berkios-host/src/main.rs");
const hostDev = path.resolve(here, "../../host/berkios-host/src/dev.rs");

test("le lanceur de bureau utilise le host natif Rust et non Electron", () => {
  assert.equal(existsSync(hostMain), true);
  assert.equal(existsSync(hostDev), true);
  assert.match(runSource, /executeNative\(\{ file: r\.file, port: r\.port, host, io, t, spawnHost \}\)/);
  assert.doesNotMatch(runSource, /findElectron|launchWindow|Electron/);
});

test("l'hôte Rust affiche une WebView système en mode développement", () => {
  const source = readFileSync(hostMain, "utf8");
  const devSource = readFileSync(hostDev, "utf8");
  assert.match(source, /WebViewBuilder/);
  assert.match(devSource, /--dev-url/);
  assert.match(source, /WindowBuilder/);
});

test("le mode développement Rust refuse les URL distantes", () => {
  const source = readFileSync(hostDev, "utf8");
  assert.match(source, /is_local_url/);
  assert.match(source, /127\.0\.0\.1/);
  assert.match(source, /localhost/);
});

test("l'hôte Rust expose un pont IPC limité aux commandes de fenêtres", () => {
  const source = readFileSync(hostMain, "utf8");
  for (const action of ["create", "close", "resize", "move"]) assert.match(source, new RegExp(`\\"${action}\\"`));
  assert.match(source, /with_ipc_handler/);
  assert.match(source, /starts_with\(&allowed_origin\)/);
  assert.match(source, /message\.len\(\) <= 16_384/);
  assert.match(source, /fenetre-native-creer|native_api_script/);
});
