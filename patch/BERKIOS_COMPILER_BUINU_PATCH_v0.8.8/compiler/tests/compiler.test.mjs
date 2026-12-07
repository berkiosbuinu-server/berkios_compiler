import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compile, translate, parse, stripLoc, availableLanguages, getLexicon } from "../src/index.mjs";
import { CTX, PROPS_BY_KIND, widgetContext } from "../src/parser.mjs";
import { run } from "../src/cli.mjs";

const NOW = "2026-01-01T00:00:00.000Z";
const example = (name) => readFileSync(new URL(`../examples/${name}`, import.meta.url), "utf8");
const build = (src, extra = {}) => compile(src, { now: NOW, ...extra });
const codes = (r) => r.diagnostics.map((d) => d.code);
const neutral = (p) => { const c = JSON.parse(JSON.stringify(p)); c["x-berkios"].sourceLanguage = "*"; return c; };

/* ───────── Lexiques ───────── */

test("les lexiques espagnol et swahili sont disponibles et compilent une application minimale", () => {
  const es = build('idioma español\n\naplicación "Prueba"\n\ninterfaz Inicio\n  botón aceptar "Aceptar"\n');
  const sw = build('lugha kiswahili\n\nprogramu "Jaribio"\n\nkiolesura Mwanzo\n  kitufe kubali "Kubali"\n');
  assert.ok(es.ok, JSON.stringify(es.diagnostics));
  assert.ok(sw.ok, JSON.stringify(sw.diagnostics));
  assert.equal(es.language, "es");
  assert.equal(sw.language, "sw");
  assert.deepEqual(neutral(es.project).widgets.map((w) => w.type), ["button"]);
  assert.deepEqual(neutral(sw.project).widgets.map((w) => w.type), ["button"]);
});

test("chaque langue définit exactement les mêmes mots-clés et les mêmes messages", () => {
  const [ref, ...others] = availableLanguages().map((c) => getLexicon(c).raw);
  for (const raw of others) {
    assert.deepEqual(Object.keys(raw.words).sort(), Object.keys(ref.words).sort(), `mots-clés de ${raw.code}`);
    assert.deepEqual(Object.keys(raw.messages).sort(), Object.keys(ref.messages).sort(), `messages de ${raw.code}`);
  }
});

test("la configuration de fenêtre native est compilée et transmise au projet", () => {
  const r = build(`langue français

application "Fenêtre test"
  version 2.1
  fenêtre
    titre "Fenêtre personnalisée"
    largeur 900
    hauteur 650
    redimensionnable non
    maximisée oui

interface Accueil
  titre "Accueil"
`);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.deepEqual(r.project.window, { title: "Fenêtre personnalisée", width: 900, height: 650, minWidth: 320, minHeight: 280, maxWidth: null, maxHeight: null, resizable: false, maximized: true, frameless: false, fullscreen: false, positionX: null, positionY: null, fixedSize: false });
  const advanced = build(`langue français

application "Avancée"
  fenêtre
    largeur 1200
    hauteur 800
    largeur minimale 600
    hauteur minimale 400
    largeur maximale 1600
    hauteur maximale 1200
    sans bordure oui
    plein écran non
    position x 100
    position y 80
    taille fixe non

interface Accueil
`);
  assert.ok(advanced.ok, JSON.stringify(advanced.diagnostics));
  assert.equal(advanced.project.window.minWidth, 600);
  assert.equal(advanced.project.window.maxHeight, 1200);
  assert.equal(advanced.project.window.frameless, true);
  assert.equal(advanced.project.window.positionX, 100);
  const defaults = build('langue français\n\napplication "Par défaut"\n\ninterface Accueil\n');
  assert.ok(defaults.ok, JSON.stringify(defaults.diagnostics));
  assert.deepEqual(defaults.project.window, { title: null, width: 1024, height: 720, minWidth: 320, minHeight: 280, maxWidth: null, maxHeight: null, resizable: true, maximized: false, frameless: false, fullscreen: false, positionX: null, positionY: null, fixedSize: false });
});

test("aucune ambiguïté : dans un même contexte, deux mots-clés ne partagent jamais la même forme", () => {
  const contexts = { ...CTX };
  for (const kind of Object.keys(PROPS_BY_KIND)) contexts[`widget:${kind}`] = widgetContext(kind);
  for (const code of availableLanguages()) {
    const lex = getLexicon(code);
    for (const [name, ids] of Object.entries(contexts)) {
      const seen = new Map();
      for (const p of lex.phrases(ids)) {
        const k = p.seq.join(" ");
        if (seen.has(k) && seen.get(k) !== p.id) assert.fail(`${code}/${name} : « ${p.raw} » est ambigu entre ${seen.get(k)} et ${p.id}`);
        seen.set(k, p.id);
      }
    }
  }
});

/* ───────── Le cœur du langage : une sémantique, plusieurs vocabulaires ───────── */

test("le même programme en français et en anglais donne exactement le même projet", () => {
  const fr = build(example("stock.fr.bk")), en = build(example("stock.en.bk"));
  assert.ok(fr.ok && en.ok, JSON.stringify([...fr.diagnostics, ...en.diagnostics]));
  assert.equal(fr.language, "fr");
  assert.equal(en.language, "en");
  assert.deepEqual(neutral(fr.project), neutral(en.project));
});

test("traduire fr → en → fr est sans perte", () => {
  const original = example("stock.fr.bk");
  const en = translate(original, "en");
  assert.ok(en.ok);
  const back = translate(en.text, "fr");
  assert.ok(back.ok);
  assert.deepEqual(stripLoc(parse(back.text).ast), stripLoc(parse(original).ast));
  assert.deepEqual(neutral(build(back.text).project), neutral(build(original).project));
});

test("la sortie est déterministe", () => {
  assert.equal(JSON.stringify(build(example("stock.fr.bk")).project), JSON.stringify(build(example("stock.fr.bk")).project));
});

/* ───────── Une seule langue par fichier ───────── */

test("un mot-clé d'une autre langue est refusé avec un message explicite (fichier français)", () => {
  const r = build('langue français\n\napplication "A"\n\ninterface Accueil\n  button ok "Ok"\n');
  assert.ok(!r.ok);
  const d = r.diagnostics.find((x) => x.code === "E_MIXED_LANGUAGE");
  assert.ok(d, JSON.stringify(r.diagnostics));
  assert.match(d.message, /une seule langue/);
  assert.equal(d.line, 6);
});

test("un mot-clé d'une autre langue est refusé avec un message explicite (fichier anglais)", () => {
  const r = build('language english\n\napplication "A"\n\ninterface Home\n  bouton ok "Ok"\n');
  const d = r.diagnostics.find((x) => x.code === "E_MIXED_LANGUAGE");
  assert.ok(d);
  assert.match(d.message, /one language/);
});

test("sans déclaration de langue : la langue par défaut est utilisée, sinon erreur", () => {
  const src = 'application "A"\n\ninterface Accueil\n  bouton ok "Ok"\n';
  assert.ok(build(src, { language: "fr" }).ok);
  const none = build(src);
  assert.ok(!none.ok);
  assert.deepEqual(codes(none), ["E_NO_LANGUAGE"]);
});

test("une langue inconnue dans la déclaration est signalée", () => {
  assert.ok(codes(build('langue klingon\n\napplication "A"\n')).includes("E_LANGUAGE_VALUE"));
});

test("accents et majuscules sont facultatifs dans les mots-clés", () => {
  const r = build('LANGUE Francais\n\nApplication "A"\n\nMODELE Produit\n  nom : TEXTE\n\nInterface Accueil\n  Etiquette t "Bonjour"\n');
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
});

/* ───────── Erreurs lisibles ───────── */

test("référence inconnue : erreur avec suggestion", () => {
  const r = build(example("stock.fr.bk").replace("source : Produit", "source : Produits"));
  const d = r.diagnostics.find((x) => x.code === "E_UNKNOWN_REF");
  assert.ok(d);
  assert.match(d.message, /Vouliez-vous dire « Produit »/);
});

test("mot-clé mal écrit : suggestion", () => {
  const r = build('langue français\n\napplication "A"\n\ninterface Accueil\n  boutton ok "Ok"\n');
  const d = r.diagnostics.find((x) => x.code === "E_UNKNOWN_KEYWORD");
  assert.ok(d);
  assert.match(d.message, /bouton/);
});

test("plusieurs erreurs de syntaxe sont rapportées en une seule passe, triées par ligne", () => {
  const r = build('langue français\n\napplication "A"\n\ninterface Accueil\n  boutton a "A"\n  bouton b "B"\n  étiquette c "C"\n    couleur rouge\n');
  assert.ok(!r.ok);
  assert.deepEqual(r.diagnostics.map((d) => d.line), [6, 9]);
});

test("plusieurs erreurs de sens sont rapportées en une seule passe, et seulement quand la syntaxe est correcte", () => {
  const semantic = 'langue français\n\napplication "A"\n\ninterface Accueil\n  bouton b "B"\n    quand on clique : ouvrir Nulle part\n  bouton b "B2"\n';
  const r = build(semantic);
  assert.deepEqual(codes(r).sort(), ["E_DUP", "E_UNKNOWN_REF"]);
  // avec une erreur de syntaxe en plus, seule la syntaxe est signalée (pas d'erreurs en cascade)
  assert.deepEqual(codes(build(semantic + "  boutton z\n")), ["E_UNKNOWN_KEYWORD"]);
});

test("tabulation et indentation incorrecte sont refusées", () => {
  assert.ok(codes(build('langue français\n\napplication "A"\n\tversion 1.0\n')).includes("E_TAB"));
  assert.ok(codes(build('langue français\n\napplication "A"\n   version 1.0\n')).includes("E_INDENT"));
  assert.ok(codes(build('langue français\n\napplication "A"\n      version 1.0\n')).includes("E_INDENT"));
});

test("les règles sont explicitement « pas encore pris en charge »", () => {
  const r = build('langue français\n\napplication "A"\n\nrègle Alerte\n  quand la quantité est inférieure à 5\n\ninterface X\n');
  assert.ok(codes(r).includes("E_NOT_YET"));
});

test("les commentaires, guillemets français et apostrophes sont acceptés", () => {
  const r = build('langue français\n// commentaire\napplication « Mon appli »\n\ninterface Accueil // fin de ligne\n  étiquette t "L’été"\n');
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.equal(r.project.name, "Mon appli");
  assert.equal(r.project.widgets[0].text, "L’été");
});

/* ───────── Excel ───────── */

test("application Excel : mode, cibles et liaisons de cellules", () => {
  for (const [file, lang] of [["ventes-excel.fr.bk", "fr"], ["sales-excel.en.bk", "en"]]) {
    const r = build(example(file));
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    assert.equal(r.language, lang);
    assert.equal(r.project.mode, "excel");
    assert.ok(r.project.targets.includes("excel"));
    const bound = r.project.widgets.filter((w) => w.excelBinding);
    assert.ok(bound.length >= 3);
    assert.equal(bound[0].excelBinding.address, "B2");
    assert.ok(r.project.widgets.some((w) => w.buttonAction?.type === "excel-read"));
  }
});

test("les actions Excel sont refusées hors application Excel ou sans cellule liée", () => {
  const notExcel = build('langue français\n\napplication "A"\n\ninterface X\n  bouton b "B"\n    quand on clique : lire excel\n');
  assert.ok(codes(notExcel).includes("E_EXCEL_ONLY"));
  const noCell = build('langue français\n\napplication "A"\n  type excel\n\ninterface X\n  bouton b "B"\n    quand on clique : lire excel\n');
  assert.ok(codes(noCell).includes("E_EXCEL_CELL"));
  assert.ok(codes(build('langue français\n\napplication "A"\n  type excel\n\ninterface X\n  champ c "C"\n    cellule ZZZZ9\n')).includes("E_BAD_CELL"));
});

/* ───────── Sortie : conformité au Studio et au Bridge ───────── */

test("le projet généré est accepté par le Studio (parseProject) sans perte de structure", async (t) => {
  const studio = new URL("../../studio/src/model/project.ts", import.meta.url);
  if (!existsSync(studio)) return t.skip("dossier studio absent");
  const { parseProject } = await import(studio.href);
  for (const file of ["stock.fr.bk", "ventes-excel.fr.bk", "sales-excel.en.bk"]) {
    const r = build(example(file));
    const parsed = parseProject(JSON.parse(JSON.stringify(r.project)));
    assert.ok(parsed.ok, `${file}: ${parsed.error}`);
    assert.equal(parsed.project.interfaces.length, r.project.interfaces.length);
    assert.equal(parsed.project.widgets.length, r.project.widgets.length);
    assert.equal(parsed.project.mode, r.project.mode);
    for (const [i, iface] of r.project.interfaces.entries()) {
      assert.equal(parsed.project.interfaces[i].id, iface.id);
      assert.deepEqual(parsed.project.interfaces[i].widgets.map((w) => w.id), iface.widgets.map((w) => w.id));
      assert.deepEqual(parsed.project.interfaces[i].widgets.map((w) => w.buttonAction?.type), iface.widgets.map((w) => w.buttonAction?.type));
    }
  }
});

test("le projet généré est accepté par le Bridge et produit un projet Flutter", async (t) => {
  const gen = new URL("../../bridge/generator.mjs", import.meta.url);
  if (!existsSync(gen)) return t.skip("dossier bridge absent");
  const { analyzeProject, generateFlutterProject } = await import(gen.href);
  const project = build(example("stock.fr.bk")).project;
  const analysis = analyzeProject(project);
  assert.ok(analysis.ok, JSON.stringify(analysis.errors));
  const dir = mkdtempSync(join(tmpdir(), "bk-flutter-"));
  try {
    await generateFlutterProject(project, dir);
    assert.ok(existsSync(join(dir, "pubspec.yaml")));
    const dart = readFileSync(join(dir, "lib", "main.dart"), "utf8");
    // le générateur lit toutes les interfaces : les noms et textes écrits dans le .bk doivent s'y retrouver
    for (const text of ["Formulaire produit", "Ajouter un produit", "Produits en stock", "Nom du produit", "Enregistrer"]) {
      assert.ok(dart.includes(text), `« ${text} » absent du main.dart généré`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("mise en page automatique : rien ne se chevauche et tout reste dans l'interface", () => {
  const r = build(example("stock.fr.bk"));
  for (const iface of r.project.interfaces) {
    const free = iface.widgets.filter((w) => w.type !== "panel");
    for (const w of iface.widgets) {
      assert.ok(w.x >= 0 && w.y >= 0 && w.x + w.width <= iface.canvas.width && w.y + w.height <= iface.canvas.height, `${w.name} hors interface`);
    }
    for (let a = 0; a < free.length; a++) for (let b = a + 1; b < free.length; b++) {
      const p = free[a], q = free[b];
      const overlap = p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
      assert.ok(!overlap, `${p.name} chevauche ${q.name}`);
    }
  }
});

test("édition Free : le tableau est refusé", () => {
  assert.ok(codes(build(example("stock.fr.bk").replace("édition pro", "édition free"))).includes("E_EDITION"));
});

/* ───────── Ligne de commande ───────── */

function cli(args, home) {
  process.env.BERKIOS_HOME = home;
  const out = [], err = [];
  const code = run(args, { out: (s) => out.push(s), err: (s) => err.push(s) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

test("CLI : --lg configure, refuse de changer sans -m, -m bascule", () => {
  const home = mkdtempSync(join(tmpdir(), "bk-home-"));
  try {
    assert.equal(cli(["--lg", "--fr"], home).code, 0);
    assert.match(cli(["--lg"], home).out, /français/);
    const refused = cli(["--lg", "--en"], home);
    assert.equal(refused.code, 1);
    assert.match(refused.err, /-m --lg --en/);
    assert.equal(cli(["-m", "--lg", "--en"], home).code, 0);
    assert.match(cli(["--lg"], home).out, /English/);
    assert.equal(cli(["--lg", "--xx"], home).code, 1);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("CLI : « nouveau » crée un fichier valide dans la langue configurée, jamais mélangé", () => {
  const home = mkdtempSync(join(tmpdir(), "bk-home-"));
  const work = mkdtempSync(join(tmpdir(), "bk-work-"));
  try {
    for (const lang of ["fr", "en"]) {
      cli(["-m", "--lg", `--${lang}`], home);
      cli(["--lg", `--${lang}`], home);
      const file = join(work, `main.${lang}.bk`);
      assert.equal(cli(["new", file], home).code, 0, lang);
      assert.equal(cli(["validate", file], home).code, 0, lang);
      const text = readFileSync(file, "utf8");
      assert.match(text, lang === "fr" ? /^langue français/ : /^language english/);
      assert.equal(cli(["compile", file, "-o", join(work, `${lang}.json`)], home).code, 0);
    }
  } finally { rmSync(home, { recursive: true, force: true }); rmSync(work, { recursive: true, force: true }); }
});

test("CLI : les commandes existent en français et en anglais", () => {
  const home = mkdtempSync(join(tmpdir(), "bk-home-"));
  const f = fileURLToPath(new URL("../examples/stock.fr.bk", import.meta.url));
  try {
    cli(["--lg", "--fr"], home);
    assert.equal(cli(["valider", f], home).code, 0);
    assert.equal(cli(["validate", f], home).code, 0);
    const t = cli(["traduire", f, "--vers", "en"], home);
    assert.equal(t.code, 0);
    assert.match(t.out, /^language english/);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

/* ───────── Régression v0.5.65 : le CLI affichait des noms vides dans les erreurs ───────── */

import { writeFileSync } from "node:fs";

test("berkios valider affiche le nom fautif dans le message d'erreur", () => {
  const dir = mkdtempSync(join(tmpdir(), "bk-diag-"));
  try {
    const file = join(dir, "erreur.bk");
    writeFileSync(file, 'langue français\n\napplication "T"\n  type interface\n\ninterface A\n  bouton b "Ok"\n    quand on clique : ouvrir Inconnue\n', "utf8");
    const out = [], err = [];
    const code = run(["valider", file], { out: (s) => out.push(s), err: (s) => err.push(s) });
    assert.notEqual(code, 0);
    const text = err.join("\n");
    assert.match(text, /interface introuvable : « Inconnue »/);
    assert.doesNotMatch(text, /«\s+»/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("les diagnostics publiés conservent leurs paramètres", () => {
  const r = compile('langue français\n\napplication "T"\n  type interface\n\ninterface A\n  bouton b "Ok"\n    quand on clique : ouvrir Inconnue\n');
  assert.equal(r.ok, false);
  assert.equal(r.diagnostics[0].params.name, "Inconnue");
});

/* ───────── Messages typés : afficher le message information / succès / … / confirmation / saisie ───────── */

const MESSAGES_FR = `langue français

application "Messages"

interface Accueil
  champ nom "Nom"
  bouton bta "A"
    quand on clique : afficher le message "Bonjour"
  bouton btb "B"
    quand on clique : afficher le message modal "Bienvenue" titre "Salut"
  bouton btc "C"
    quand on clique : afficher le message avertissement modal "Stock bas" bouton "Compris"
  bouton btd "D"
    quand on clique : afficher le message confirmation "Supprimer ?" boutons "Supprimer" "Garder" danger
      oui : afficher le message succès "Fait"
      non : fermer
  bouton bte "E"
    quand on clique : afficher le message saisie "Votre nom ?" dans nom
`;
const actionsOf = (r) => Object.fromEntries(r.project.widgets.filter((w) => w.type === "button").map((w) => [w.text, w.buttonAction]));

test("afficher le message : type, affichage modal, titre, boutons, danger et cible de saisie", () => {
  const r = build(MESSAGES_FR);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const a = actionsOf(r);
  assert.deepEqual(a.A, { type: "message", message: "Bonjour" }, "la syntaxe historique est inchangée");
  assert.deepEqual(a.B, { type: "message", message: "Bienvenue", messageDisplay: "modal", messageTitle: "Salut" });
  assert.deepEqual(a.C, { type: "message", message: "Stock bas", messageKind: "warning", messageDisplay: "modal", okLabel: "Compris" });
  assert.deepEqual(a.D, {
    type: "message", message: "Supprimer ?", messageKind: "confirm", okLabel: "Supprimer", cancelLabel: "Garder", danger: true,
    onYes: { type: "message", message: "Fait", messageKind: "success" }, onNo: { type: "close-interface" },
  });
  assert.equal(a.E.messageKind, "ask");
  assert.equal(a.E.responseTargetWidgetId, r.project.widgets.find((w) => w.type === "input").id);
});

test("les messages typés donnent le même projet dans les quatre langues (traduction aller-retour)", () => {
  const fr = build(MESSAGES_FR);
  for (const lang of ["en", "es", "sw"]) {
    const t = translate(MESSAGES_FR, lang);
    assert.ok(t.ok, `${lang} : ${JSON.stringify(t.diagnostics)}`);
    const back = build(t.text);
    assert.ok(back.ok, `${lang} : ${JSON.stringify(back.diagnostics)}`);
    assert.deepEqual(neutral(back.project).widgets.map((w) => w.buttonAction), neutral(fr.project).widgets.map((w) => w.buttonAction), lang);
  }
  const en = translate(MESSAGES_FR, "en").text;
  assert.match(en, /show message confirmation "Supprimer \?" buttons "Supprimer" "Garder" danger\n\s+yes : show message success "Fait"\n\s+no : close/);
});

test("messages typés : erreurs claires (type en double, bandeau + confirmation, oui/non sans question, dans sans saisie, question imbriquée)", () => {
  const wrap = (body) => `langue français\n\napplication "M"\n\ninterface I\n  bouton a "A"\n${body}\n`;
  const code = (body) => codes(build(wrap(body)));
  assert.ok(code('    quand on clique : afficher le message erreur succès "x"').includes("E_MESSAGE_TWICE"));
  assert.ok(code('    quand on clique : afficher le message confirmation bandeau "x"').includes("E_MESSAGE_BANNER"));
  assert.ok(code('    quand on clique : afficher le message erreur "x"\n      oui : fermer').includes("E_MESSAGE_BRANCH"));
  assert.ok(code('    quand on clique : afficher le message confirmation "x" dans nom').includes("E_MESSAGE_INTO"));
  assert.ok(code('    quand on clique : afficher le message confirmation "x"\n      oui : afficher le message confirmation "y"').includes("E_MESSAGE_NESTED"));
  assert.ok(code('    quand on clique : afficher le message confirmation "x"\n      oui : fermer\n      oui : fermer').includes("E_PROP_TWICE"));
  assert.ok(code('    quand on clique : fermer\n      oui : fermer').includes("E_NO_CHILDREN_ALLOWED"));
  assert.ok(build(wrap('    quand on clique : afficher le message confirmation')).diagnostics.some((d) => d.code === "E_EXPECT_STRING"));
});

test("messages typés : la forme sur deux lignes (quand on clique : puis l'action indentée) accepte aussi oui / non", () => {
  const r = build(`langue français\n\napplication "M"\n\ninterface I\n  bouton a "A"\n    quand on clique :\n      afficher le message confirmation "Sûr ?"\n        oui : fermer\n`);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.deepEqual(r.project.widgets[0].buttonAction.onYes, { type: "close-interface" });
});

test("les exemples messages.fr.bk et messages.en.bk compilent sans avertissement et donnent le même projet", () => {
  const fr = build(example("messages.fr.bk")), en = build(example("messages.en.bk"));
  assert.ok(fr.ok && en.ok);
  assert.deepEqual(fr.diagnostics, []);
  assert.deepEqual(en.diagnostics, []);
  assert.deepEqual(neutral(fr.project), neutral(en.project));
});


test("les actions BERKIOS peuvent créer, fermer, redimensionner et déplacer des fenêtres natives", () => {
  const src = `langue français

application "Fenêtres natives"
  type interface

interface Accueil
  bouton creer "Créer"
    quand on clique : créer une fenêtre native "Outils" 900 sur 650
  bouton fermer "Fermer"
    quand on clique : fermer la fenêtre native
  bouton taille "Taille"
    quand on clique : redimensionner la fenêtre native 800 sur 600
  bouton deplacer "Déplacer"
    quand on clique : déplacer la fenêtre native 120 sur 80
`;
  const result = build(src);
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  const widgets = neutral(result.project).widgets;
  assert.deepEqual(widgets.map((w) => w.buttonAction), [
    {type:"data-command",command:"fenetre-native-creer",args:["Outils",900,650]},
    {type:"data-command",command:"fenetre-native-fermer",args:[]},
    {type:"data-command",command:"fenetre-native-redimensionner",args:[800,600]},
    {type:"data-command",command:"fenetre-native-deplacer",args:[120,80]},
  ]);
});
