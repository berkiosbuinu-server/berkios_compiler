import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run as runCli } from "../src/cli.mjs";

test("BUINU standard library modules resolve from CLI and execute", () => {
  const dir = mkdtempSync(join(tmpdir(), "berkios-buinu-"));
  try {
    const entry = join(dir, "main.bks");
    writeFileSync(entry, `module "BUINU test"\nimport "buinu/math" as Math\nimport "buinu/collections" as Collections\nfn main() -> Int\n  print Math.absolu(-12)\n  print Math.borner(150, 0, 100)\n  print Collections.moyenne([10, 20, 30])\n  return 0\n`, "utf8");
    const out = [], err = [];
    assert.equal(runCli(["core", entry], { out: x => out.push(x), err: x => err.push(x) }), 0, err.join("\n"));
    assert.deepEqual(out.slice(1), ["12", "100", "20"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
