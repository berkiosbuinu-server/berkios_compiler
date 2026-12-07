# BERKIOS v0.7.218 — Runtime Host natif (fenêtre Windows réelle pour `berkios run`)

Nécessite le patch v0.7.217 (`berkios run` unifié). Ce patch le remplace pour `run.mjs` et `run.test.mjs`.

## Ce qui change
- `berkios run` ouvre une vraie fenêtre native (WebView2) pour une application avec interface, sans navigateur ni Studio.
- Cibles : `auto` (défaut : fenêtre native si l'hôte est trouvé, sinon navigateur avec un message), `windows` (fenêtre native obligatoire, erreur claire si l'hôte est absent), `web` (navigateur).
- Titre et taille de la fenêtre viennent du projet compilé (nom, canevas). Le rechargement à chaud fonctionne dans la fenêtre : enregistrez le `.bk`, la fenêtre se met à jour.
- Fermer la fenêtre arrête le serveur local et la commande.
- L'hôte est cherché dans : `BERKIOS_HOST`, `BERKIOS_NATIVE_HOST`, `host/target/release/`, `bridge/engines/native/bin/`.

## Hôte Rust (`host/berkios-host`)
- Nouveau mode `berkios-host --dev-url http://127.0.0.1:PORT/ [--title T] [--width W] [--height H]` (module `dev.rs`).
- Seules les adresses `http://127.0.0.1:<port>/` et `http://localhost:<port>/` sont acceptées. La navigation reste dans cette origine ; les autres liens http(s) s'ouvrent dans le navigateur du système.
- Sans `--dev-url`, le comportement est inchangé (lecture du paquet BKSP attaché à l'exécutable).

## État de vérification — à lire
- Vérifié ici (Linux, hors ligne) : toute la suite du compilateur (149 réussis, 0 échec), dont 12 tests de `berkios run` avec un faux hôte (adresse reçue, serveur qui répond, arrêt propre, code d'erreur, source invalide), et un essai en ligne de commande avec un faux hôte via `BERKIOS_HOST`.
- NON compilé, NON exécuté : `dev.rs` et `main.rs` (Rust/wry/tao inaccessibles ici) et le rendu réel sous WebView2. Les 6 tests Rust de `dev.rs` sont écrits mais pas lancés.

## À faire sous Windows
```
build-host.bat
cd mon-projet
berkios nouveau main.bk
berkios run
```
Si `build-host.bat` échoue, envoyez la sortie complète : je corrige.

## Limites connues
- Fenêtre native : Windows (WebView2). Android reste via Flutter.
- La fenêtre affiche le même rendu que l'aperçu navigateur (lecteur web). Les accès natifs (fichiers, SQLite, impression) ne sont pas encore reliés : étape suivante.
- Le dossier de données du navigateur intégré est `%LOCALAPPDATA%\BERKIOS Apps\<nom>`.
