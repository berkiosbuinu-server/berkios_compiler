import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demarrerApplication } from '../../examples/application/offline-first/demo.mjs';
import { brancherRendu } from '../../examples/application/offline-first/rapports-rendu.mjs';

const HEURE = 3600e3;
const ecrire = (host, n, version = n) => host.call('sync_manager', 'enregistrerEcriture', ['clients', 'upsert', { id: n, nom: `Client ${n}` }, version]);

test('exemple offline-first : ordre de démarrage, état initial hors ligne', async () => {
  const { host } = await demarrerApplication();
  assert.deepEqual(host.order, ['gestionnaire_chemins', 'connection_manager', 'abonnement_manager', 'sync_manager', 'rapports']);
  assert.equal(host.getState('reseau.etat'), 'hors-ligne');
  assert.equal(host.getState('abonnement.statut'), 'gratuit');
  assert.equal(host.getState('theme.nom'), 'clair', 'CetteApplication.configurerTheme');
  assert.equal(host.getState('chemins.base'), 'AppData/MonApplication/donnees/application.sqlite');
  assert.equal(host.getState('interface.initiale'), 'abonnement-expire', 'CetteApplication.quandPret voit l\'état des modules');
  await host.stop();
});

test('exemple offline-first : écritures locales hors ligne, puis synchronisation au retour du réseau', async () => {
  const { host, platform, clock } = await demarrerApplication();
  for (const n of [1, 2, 3]) ecrire(host, n);
  assert.equal(host.getState('sync.enAttente'), 3);
  assert.equal(platform.world.recus.length, 0);
  clock.advance(20_000); // toujours hors ligne : rien ne part
  assert.equal(platform.world.recus.length, 0);
  assert.equal(host.getState('sync.enAttente'), 3);

  platform.world.internet = true;
  clock.advance(5000); // la tâche de surveillance détecte le réseau
  assert.equal(host.getState('reseau.etat'), 'en-ligne');
  assert.equal(host.getState('abonnement.statut'), 'actif');
  assert.equal(host.getState('interface.bandeauReseau'), 'en-ligne', 'CetteApplication.surChangementReseau');
  assert.equal(host.getState('sync.enAttente'), 0);
  assert.equal(platform.world.recus.length, 3);
  assert.equal(platform.world.baux, 1);
  await host.stop();
});

test('exemple offline-first : serveur injoignable (internet seul) ne synchronise pas, puis reprise', async () => {
  const { host, platform, clock } = await demarrerApplication();
  platform.world.internet = true; platform.world.serveur = false;
  clock.advance(5000);
  assert.equal(host.getState('reseau.etat'), 'serveur-injoignable');
  ecrire(host, 1);
  clock.advance(30_000);
  assert.equal(platform.world.recus.length, 0);
  platform.world.serveur = true;
  clock.advance(5000);
  assert.equal(host.getState('reseau.etat'), 'en-ligne');
  assert.equal(platform.world.recus.length, 1);
  await host.stop();
});

test('exemple offline-first : conflit de version → statut conflit, événement publié, pas de renvoi', async () => {
  const { host, platform, clock } = await demarrerApplication();
  const conflits = []; host.runtime.on('sync:conflit', (c) => conflits.push(c));
  platform.world.serveurVersions.set('clients', 10);
  ecrire(host, 1, 3); // version locale 3 < version serveur 10
  platform.world.internet = true;
  clock.advance(5000);
  assert.equal(conflits.length, 1);
  assert.deepEqual(platform.tables.get('file_sync').rows.map((r) => r.statut), ['conflit']);
  assert.equal(host.getState('sync.enAttente'), 0);
  clock.advance(60_000);
  assert.equal(conflits.length, 1, 'une écriture en conflit n\'est pas renvoyée en boucle');
  await host.stop();
});

test('exemple offline-first : bail signé 24 h, grâce, passage à gratuit, renouvellement', async () => {
  const { host, platform, clock } = await demarrerApplication();
  platform.world.internet = true; clock.advance(5000);
  assert.equal(host.getState('abonnement.statut'), 'actif');
  platform.world.internet = false;
  clock.advance(23 * HEURE);
  assert.equal(host.getState('abonnement.statut'), 'actif', 'le bail déjà signé reste valable hors ligne');
  clock.advance(2 * HEURE);
  assert.equal(host.getState('abonnement.statut'), 'grace');
  assert.equal(host.getState('abonnement.autorise'), true);
  clock.advance(48 * HEURE);
  assert.equal(host.getState('abonnement.statut'), 'gratuit');
  assert.equal(host.getState('abonnement.autorise'), false);
  ecrire(host, 1);
  platform.world.internet = true; clock.advance(5000);
  assert.equal(host.getState('abonnement.statut'), 'actif', 'retour en ligne : nouveau bail');
  assert.equal(platform.world.recus.length, 1);
  await host.stop();
});

test('exemple offline-first : un bail falsifié est refusé', async () => {
  const { host, platform, clock } = await demarrerApplication();
  platform.world.internet = true; clock.advance(5000);
  assert.equal(host.getState('abonnement.statut'), 'actif');
  platform.world.internet = false; clock.advance(5000);
  platform.tables.get('licence').rows[0].charge = '{"statut":"actif","pirate":true}';
  host.call('abonnement_manager', 'evaluer');
  assert.equal(host.getState('abonnement.statut'), 'gratuit');
  await host.stop();
});

test('exemple offline-first : rapports PDF/CSV via le moteur de rendu, chemin confiné, excel signalé en échec', async (t) => {
  const { host, platform } = await demarrerApplication();
  const dossier = mkdtempSync(join(tmpdir(), 'berkios-rapports-test-')); t.after(() => rmSync(dossier, { recursive: true, force: true }));
  brancherRendu(host, { dossier });
  const prets = []; const echecs = [];
  host.runtime.on('rapport:pret', (r) => prets.push(r)); host.runtime.on('rapport:echec', (r) => echecs.push(r));
  platform.commands('sql-inserer', ['ventes', { produit: 'Stylo', montant: 12.5 }]);
  const pdf = host.call('rapports', 'rapportVentes', ['pdf']);
  host.call('rapports', 'rapportVentes', ['csv']);
  host.call('rapports', 'rapportVentes', ['excel']);
  assert.equal(pdf, 'AppData/MonApplication/exports/ventes.pdf');
  assert.equal(readFileSync(join(dossier, pdf)).subarray(0, 5).toString(), '%PDF-');
  assert.match(readFileSync(join(dossier, 'AppData/MonApplication/exports/ventes.csv'), 'utf8'), /produit;montant;id\nStylo;12.5;1/);
  assert.deepEqual(prets.map((r) => r.format), ['pdf', 'csv']);
  assert.match(echecs[0].message, /excel/);
  assert.throws(() => host.call('rapports', 'cheminExport', ['x']), /pas de fonction|n'est pas publique/, 'les fonctions importées ne sont pas exposées par le module importeur');
  assert.equal(existsSync(join(dossier, '..', 'ventes.pdf')), false);
  await host.stop();
});

test('exemple offline-first : côté serveur, seuls les modules « serveur » ou « les-deux » démarrent', async () => {
  const { host } = await demarrerApplication({ target: 'serveur' });
  assert.deepEqual(host.order, ['gestionnaire_chemins']);
  assert.deepEqual(host.skipped.sort(), ['abonnement_manager', 'connection_manager', 'rapports', 'sync_manager']);
  await host.stop();
});
