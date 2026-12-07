import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { run } from "../src/cli.mjs";

const temp = () => mkdtempSync(join(tmpdir(), "berkios-cli-project-"));
const io = () => { const out = [], err = []; return { out, err, target: { out: (v) => out.push(String(v)), err: (v) => err.push(String(v)) } }; };

test("create génère un projet complet et check le valide", () => {
  const root = temp();
  try {
    const target = join(root, "mon-projet");
    const output = io();
    assert.equal(run(["create", target, "--language", "fr"], output.target), 0, output.err.join("\n"));
    for (const file of ["main.bk", "berkios.project.json", "README.md", ".gitignore"]) assert.ok(existsSync(join(target, file)), `${file} manquant`);
    const manifest = JSON.parse(readFileSync(join(target, "berkios.project.json"), "utf8"));
    assert.deepEqual(manifest, { name: "mon-projet", version: "1.0.0", entry: "main.bk", language: "fr", targets: ["json"] });
    const checked = io();
    assert.equal(run(["check", target], checked.target), 0, checked.err.join("\n"));
    assert.match(checked.out.join("\n"), /valid|valide/);
    const duplicate = io();
    assert.equal(run(["create", target], duplicate.target), 1);
    assert.match(duplicate.err.join("\n"), /already exists|existe déjà/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("create --type command produit un projet exécutable", () => {
  const root = temp();
  try {
    const target = join(root, "outil");
    const created = io();
    assert.equal(run(["create", target, "--language", "fr", "--type", "command"], created.target), 0, created.err.join("\n"));
    const checked = io();
    assert.equal(run(["check", target], checked.target), 0, checked.err.join("\n"));
    const bin = fileURLToPath(new URL("../bin/berkios.mjs", import.meta.url));
    const executed = spawnSync(process.execPath, [bin, "run", "--", "Ada"], { cwd: target, encoding: "utf8" });
    assert.equal(executed.status, 0, executed.stderr);
    assert.match(executed.stdout, /Bonjour Ada/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("build sans argument utilise le dossier courant", () => {
  const root = temp();
  try {
    const target = join(root, "mon-build");
    const created = io();
    assert.equal(run(["create", target, "--language", "fr"], created.target), 0, created.err.join("\n"));
    const buildInProject = spawnSync(process.execPath, [fileURLToPath(new URL("../bin/berkios.mjs", import.meta.url)), "build"], { cwd: target, encoding: "utf8" });
    assert.equal(buildInProject.status, 0, buildInProject.stderr);
    assert.ok(existsSync(join(target, "dist", "mon-build", "build-manifest.json")));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("l'exécutable du package affiche sa version sans dépendance au Bridge", () => {
  const bin = fileURLToPath(new URL("../bin/berkios.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [bin, "--version"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "0.8.8");
});


test("check accepte les sources BERKIOS Core .bks", () => {
  const source = fileURLToPath(new URL("../examples/core/industrial.bks", import.meta.url));
  const checked = io();
  assert.equal(run(["check", source], checked.target), 0, checked.err.join("\n"));
  assert.match(checked.out.join("\n"), /vérification réussie/);
});
