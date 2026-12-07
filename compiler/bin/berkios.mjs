#!/usr/bin/env node
import { run } from "../src/cli.mjs";
import { readFile } from "node:fs/promises";
import path from "node:path";

// Les programmes déclaratifs de concurrence sont exécutés par le runtime asynchrone du Bridge.
// `berkios lancer fichier.berkios` et `berkios concurrence fichier.berkios` sont des alias.
const command = process.argv[2];
const concurrenceAliases = ["concurrence", "concurrency"];
const launchAliases = ["lancer", "run"];
const candidate = process.argv[3];
const isConcurrencyFile = typeof candidate === "string" && candidate.toLowerCase().endsWith(".berkios");
let nativeBkSource = null;
if (launchAliases.includes(command) && typeof candidate === "string" && candidate.toLowerCase().endsWith(".bk")) {
  try { const source = await readFile(path.resolve(candidate), "utf8"); if (/^\s*concurrence\s+native\s*$/im.test(source)) nativeBkSource = source; } catch { /* le CLI habituel affichera son diagnostic de fichier */ }
}
if (concurrenceAliases.includes(command) || (launchAliases.includes(command) && (isConcurrencyFile || nativeBkSource !== null))) {
  const file = concurrenceAliases.includes(command) ? process.argv[3] : candidate;
  if (!file || file.startsWith("-")) {
    console.error("Usage : berkios concurrence <programme.berkios>  (ou : berkios lancer <programme.berkios>)");
    process.exitCode = 2;
  } else {
    try {
      const absoluteFile = path.resolve(file);
      if (nativeBkSource !== null) {
        const { runNativeConcurrencyBk } = await import("../src/concurrency-native.mjs");
        const result = await runNativeConcurrencyBk(nativeBkSource, { root: path.dirname(absoluteFile) });
        console.log(JSON.stringify(result, null, 2));
        for (const item of result.output || []) console.log(typeof item.value === "string" ? item.value : JSON.stringify(item.value));
      } else {
        const program = JSON.parse(await readFile(absoluteFile, "utf8"));
        const { runConcurrencyProgram } = await import("../../bridge/concurrency-program-runtime.mjs");
        const result = await runConcurrencyProgram(program, { root: path.dirname(absoluteFile) });
        console.log(JSON.stringify(result, null, 2));
      }
    } catch (error) {
      console.error(JSON.stringify({ error: error?.code || "program_failed", message: String(error?.message || error) }, null, 2));
      process.exitCode = 1;
    }
  }
// `apercu` démarre un serveur local (asynchrone) : il est géré à part de la CLI synchrone.
} else if (launchAliases.includes(command)) {
  // `berkios run` / `berkios lancer` : projet, .bk (interface ou commande), .bks (Core), .berkios.
  const { runCommand } = await import("../src/run.mjs");
  process.exitCode = await runCommand(process.argv.slice(3));
} else if (["apercu", "aperçu", "preview"].includes(command)) {
  const { previewCommand } = await import("../src/preview.mjs");
  process.exitCode = await previewCommand(process.argv.slice(3));
} else {
  process.exitCode = run(process.argv.slice(2));
}
