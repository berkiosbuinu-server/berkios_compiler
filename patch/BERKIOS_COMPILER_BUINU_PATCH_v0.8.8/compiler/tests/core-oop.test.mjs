// BERKIOS Core : programmation orientée objet (constructeur, super, abstract, visibilité, static, propriétés, polymorphisme typé).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCore, checkCore, runCore } from "../src/core-language.mjs";

const run = (source) => { const out = []; runCore(parseCore(source), { out: (s) => out.push(s) }); return out; };
const check = (source) => checkCore(parseCore(source));

test("exemple français : classe abstraite, constructeur, super, static, propriété, polymorphisme", () => {
  const source = readFileSync(new URL("../examples/core/objet/formes-fr.bks", import.meta.url), "utf8");
  assert.deepEqual(run(source), ["Rectangle d'aire 6", "Carré : Rectangle d'aire 16", "2", "50"]);
});

test("constructeur personnalisé, valeurs par défaut des champs et super(...)", () => {
  const out = run(`
class Animal
  nom: Text
  pattes: Int = 4
  constructor(nom: Text)
    self.nom = nom

class Oiseau extends Animal
  vole: Bool = true
  constructor(nom: Text)
    super(nom)
    self.pattes = 2

fn main() -> Int
  let a = Animal("Rex")
  let oiseau = Oiseau("Coco")
  print a.nom + a.pattes
  print oiseau.nom + oiseau.pattes + oiseau.vole
  return 0
`);
  assert.deepEqual(out, ["Rex4", "Coco2true"]);
});

test("constructeur implicite : paramètres du parent puis champs sans valeur par défaut", () => {
  const out = run(`
class A
  x: Int
class B extends A
  y: Int
  z: Int = 9
fn main() -> Int
  let b = B(1, 2)
  print b.x + b.y + b.z
  return 0
`);
  assert.deepEqual(out, ["12"]);
  assert.throws(() => check(`
class A
  x: Int
fn main() -> Int
  let a = A()
  return 0
`), { code: "E_CORE_CALL" });
});

test("une classe fille d'un parent à constructeur doit appeler super(...)", () => {
  assert.throws(() => check(`
class A
  constructor(x: Int)
    self.x = x
  x: Int
class B extends A
  constructor()
    self.y = 1
  y: Int
`), { code: "E_CORE_CTOR" });
  assert.throws(() => check(`
class A
  x: Int
  fn f() -> Int
    super(1)
    return 1
`), { code: "E_CORE_CTOR" });
});

test("classes abstraites : instanciation interdite, méthodes à implémenter", () => {
  const base = `
abstract class Forme
  abstract fn aire() -> Int
class Carre extends Forme
  cote: Int
  fn aire() -> Int
    return self.cote * self.cote
`;
  assert.deepEqual(run(base + "fn main() -> Int\n  let f: Forme = Carre(3)\n  print f.aire()\n  return 0\n"), ["9"]);
  assert.throws(() => check(base + "fn main() -> Int\n  let f = Forme()\n  return 0\n"), { code: "E_CORE_ABSTRACT" });
  assert.throws(() => check("abstract class F\n  abstract fn a() -> Int\nclass G extends F\n  x: Int\n"), { code: "E_CORE_ABSTRACT" });
  assert.throws(() => check("class F\n  abstract fn a() -> Int\n"), { code: "E_CORE_ABSTRACT" });
  assert.throws(() => check("abstract class F\n  abstract fn a() -> Int\n    return 1\n"), { code: "E_CORE_ABSTRACT" });
});

test("super.methode() appelle l'implémentation du parent", () => {
  const out = run(`
class A
  fn dire() -> Text
    return "A"
class B extends A
  fn dire() -> Text
    return super.dire() + "B"
class C extends B
  fn dire() -> Text
    return super.dire() + "C"
fn main() -> Int
  print C().dire()
  return 0
`);
  assert.deepEqual(out, ["ABC"]);
});

test("visibilité : private (même classe), protected (sous-classes), public", () => {
  const src = (body) => `
class A
  private secret: Int = 1
  protected moyen: Int = 2
  public ouvert: Int = 3
  private fn cache() -> Int
    return self.secret
  fn lire() -> Int
    return self.cache() + self.secret
class B extends A
  fn lireMoyen() -> Int
    return self.moyen
fn main() -> Int
${body}
  return 0
`;
  assert.deepEqual(run(src("  let b = B()\n  print b.lireMoyen() + b.ouvert + b.lire()")), ["7"]);
  assert.throws(() => check(src("  let a = A()\n  print a.secret")), { code: "E_CORE_ACCESS" });
  assert.throws(() => check(src("  let a = A()\n  print a.moyen")), { code: "E_CORE_ACCESS" });
  assert.throws(() => check(src("  let a = A()\n  print a.cache()")), { code: "E_CORE_ACCESS" });
  assert.throws(() => check(src("  let a = A()\n  a.secret = 5")), { code: "E_CORE_ACCESS" });
  assert.throws(() => check("class A\n  private x: Int = 1\nclass B extends A\n  fn f() -> Int\n    return self.x\n"), { code: "E_CORE_ACCESS" });
});

test("constructeur privé : instanciation possible seulement depuis la classe (singleton)", () => {
  const src = `
class Config
  private static instance: Int = 0
  valeur: Int = 7
  private constructor()
    self.valeur = 8
  static fn creer() -> Config
    return Config()
fn main() -> Int
  print Config.creer().valeur
  return 0
`;
  assert.deepEqual(run(src), ["8"]);
  assert.throws(() => check(src.replace("Config.creer().valeur", "Config().valeur")), { code: "E_CORE_ACCESS" });
});

test("membres statiques : champs, méthodes, héritage et affectation", () => {
  const out = run(`
class Compteur
  static total: Int = 10
  static fn incrementer() -> Int
    Compteur.total = Compteur.total + 1
    return Compteur.total
class Sous extends Compteur
  x: Int
fn main() -> Int
  print Compteur.incrementer()
  print Sous.incrementer()
  print Sous.total
  Compteur.total = 0
  print Compteur.total
  return 0
`);
  assert.deepEqual(out, ["11", "12", "12", "0"]);
  assert.throws(() => check("class A\n  static x: Int\n"), { code: "E_CORE_STATIC" });
  assert.throws(() => check("class A\n  static x: Int = 1\nfn main() -> Int\n  print A.y\n  return 0\n"), { code: "E_CORE_STATIC" });
  assert.throws(() => check("class A\n  static fn f() -> Int\n    return self.x\n  x: Int\n"), { code: "E_CORE_NAME" });
});

test("propriétés get/set avec validation, lecture seule, écriture seule", () => {
  const src = `
class Personne
  private _age: Int = 0
  property age: Int
    get
      return self._age
    set(v)
      if v < 0
        raise "age invalide"
      self._age = v
  property lecture: Int
    get
      return self._age + 1
fn main() -> Int
  let p = Personne()
  p.age = 30
  print p.age
  print p.lecture
  try
    p.age = -1
  catch e
    print e
  return 0
`;
  assert.deepEqual(run(src), ["30", "31", "age invalide"]);
  assert.throws(() => check(src.replace("  try\n    p.age = -1", "  try\n    p.lecture = 1")), { code: "E_CORE_PROPERTY" });
  assert.throws(() => check("class A\n  property x: Int\n"), { code: "E_CORE_PROPERTY" });
  assert.throws(() => check("class A\n  property x: Int\n    get\n      return \"a\"\n"), { code: "E_CORE_TYPE" });
});

test("polymorphisme typé : variables, paramètres, retours et listes de la classe de base ou d'une interface", () => {
  const out = run(`
interface Nommable
  fn nom() -> Text
class Animal implements Nommable
  fn nom() -> Text
    return "animal"
class Chien extends Animal
  fn nom() -> Text
    return "chien"
class Chat extends Animal
  fn nom() -> Text
    return "chat"
fn presenter(a: Animal) -> Text
  return a.nom()
fn creer() -> Animal
  return Chat()
fn main() -> Int
  let liste: List<Animal> = [Chien(), Chat()]
  for a in liste
    print presenter(a)
  let n: Nommable = Chien()
  print n.nom()
  print creer().nom()
  let mixte = [Chien(), Chat()]
  print len(mixte)
  return 0
`);
  assert.deepEqual(out, ["chien", "chat", "chien", "chat", "2"]);
  assert.throws(() => check("class A\n  x: Int\nclass B\n  y: Int\nfn f(a: A) -> Int\n  return 1\nfn main() -> Int\n  print f(B(1))\n  return 0\n"), { code: "E_CORE_TYPE" });
});

test("les programmes existants sans POO restent inchangés", () => {
  assert.deepEqual(run(readFileSync(new URL("../examples/core/heritage/animaux-fr.bks", import.meta.url), "utf8")), ["Rex", "Wouf !", "Minou", "Miaou !"]);
});

test("interface : méthode par défaut (corps), redéfinition par la classe, appel d'une signature depuis le défaut (v0.7.304)", () => {
  const src = `
interface Salueur
  fn nom() -> Text
  fn saluer() -> Text
    return "Bonjour " + self.nom()
  fn crier() -> Text
    return self.saluer() + " !"
class Awa implements Salueur
  fn nom() -> Text
    return "Awa"
class Koffi implements Salueur
  fn nom() -> Text
    return "Koffi"
  fn saluer() -> Text
    return "Salut " + self.nom()
fn main() -> Int
  let a = Awa()
  let k = Koffi()
  print a.saluer()
  print k.saluer()
  print a.crier()
  print k.crier()
  return 0
`;
  assert.deepEqual(run(src), ["Bonjour Awa", "Salut Koffi", "Bonjour Awa !", "Salut Koffi !"]);
  // la signature sans corps reste obligatoire ; un défaut mal typé est refusé
  assert.throws(() => check(src.replace('class Awa implements Salueur\n  fn nom() -> Text\n    return "Awa"', "class Awa implements Salueur\n  x: Int = 1")), { code: "E_CORE_INTERFACE" });
  assert.throws(() => check(src.replace('return "Bonjour " + self.nom()', "return 3")), { code: "E_CORE_TYPE" });
  assert.throws(() => check("interface I\n  fn f() -> Text\n    print 1\nclass A implements I\n  x: Int = 1\n"), { code: "E_CORE_RETURN" });
});

test("interface : la méthode de la classe mère l'emporte sur le défaut ; via une variable typée par l'interface", () => {
  const out = run(`
interface Qui
  fn qui() -> Text
    return "defaut"
class Base
  fn qui() -> Text
    return "base"
class A extends Base implements Qui
  x: Int = 1
class B implements Qui
  y: Int = 1
fn main() -> Int
  let a = A()
  let b = B()
  print a.qui()
  print b.qui()
  let q: Qui = b
  print q.qui()
  return 0
`);
  assert.deepEqual(out, ["base", "defaut", "defaut"]);
});

test("propriété statique : lecture, écriture avec validation, héritage, accès privé interne (v0.7.304)", () => {
  const src = `
class Compteur
  private static _n: Int = 0
  static property total: Int
    get
      return Compteur._n
    set(v)
      if v < 0
        raise "negatif"
      Compteur._n = v
  static property lecture: Int
    get
      return Compteur._n + 1
class Sous extends Compteur
  x: Int = 1
fn main() -> Int
  Compteur.total = 5
  print Compteur.total
  print Sous.total
  print Compteur.lecture
  try
    Compteur.total = -1
  catch e
    print e
  return 0
`;
  assert.deepEqual(run(src), ["5", "5", "6", "negatif"]);
  assert.throws(() => check(src.replace("print Compteur.lecture", "Compteur.lecture = 1")), { code: "E_CORE_PROPERTY" });
  assert.throws(() => check(src.replace("Compteur.total = 5", "Compteur.total = \"a\"")), { code: "E_CORE_TYPE" });
  assert.throws(() => check(src.replace("print Compteur.total", "print Compteur._n")), { code: "E_CORE_ACCESS" });
  assert.throws(() => check("class A\n  abstract property x: Int\n    get\n      return 1\n"), { code: "E_CORE_PROPERTY" });
});

test("exemple français : interfaces à méthodes par défaut et propriété statique", () => {
  const source = readFileSync(new URL("../examples/core/objet/interfaces-defaut-fr.bks", import.meta.url), "utf8");
  assert.deepEqual(run(source), ["Bonjour Awa !", "Salut Koffi !", "3"]);
});
