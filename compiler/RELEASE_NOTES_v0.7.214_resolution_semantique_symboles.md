# BERKIOS GRAPHIC v0.7.214 — Résolution sémantique des symboles

## Changements
- Les exports déclarés dans `berkios.library.json` sont désormais vérifiés contre les déclarations réellement compilées du module `.bk`.
- Les catégories exportables sont identifiées explicitement : `command`, `model`, `interface` et `application`.
- La table de liaison et le manifeste de build conservent le type de chaque symbole exporté (`exportKinds` / `kind`).
- Un export inexistant fait échouer le build avec un message qui indique le symbole et le module concernés.
- Les conflits de noms entre modules restent bloqués avant la génération de l'artefact.

## Compatibilité et limites
- Les modules `.bk` restent compilés comme artefacts BERKIOS CODE ; les exports ne sont pas transformés en appels de fonctions du runtime BERKIOS Core.
- Le langage procédural `.bks` conserve son propre chemin d'importation et d'exécution. L'interopérabilité d'appels entre `.bk` et `.bks` demeure un chantier distinct.

## Validation
- Suite automatisée `npm test` exécutée dans le dossier `compiler`.
