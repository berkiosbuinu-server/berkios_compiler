# BERKIOS GRAPHIC v0.7.215 — Liaison réelle des fonctions Core importées

## Nouveautés

- BERKIOS Core accepte un alias après un import local : `import "maths.bks" as Maths` (anglais), `importer "maths.bks" comme Maths` (français), `importar "maths.bks" como Maths` (espagnol) ou `agiza "maths.bks" kama Maths` (swahili).
- Les fonctions d’un module importé peuvent être appelées avec une notation qualifiée : `Maths.doubler(21)`.
- Le vérificateur sémantique valide l’existence de la fonction, le nombre d’arguments et les types des arguments avant exécution.
- L’interpréteur résout et exécute réellement ces appels qualifiés, y compris les appels imbriqués et récursifs, sous les limites de profondeur existantes.
- Les alias de modules en double sont refusés.
- Deux tests couvrent l’appel qualifié exécuté (résultat `42`) et le refus d’un symbole inexistant.

## Vérification

- Tests compiler : 136 réussis, 0 échec.
- `node --check src/core-language.mjs` réussi.

## Limites connues

- Les types importés ne sont pas encore référencés par alias dans les signatures ou expressions.
- Les fonctions importées restent aussi fusionnées dans l’espace global ; deux modules contenant des fonctions de même nom entrent donc encore en conflit.
- Le contrat `exports` des manifestes de bibliothèques `.bk` n’est pas encore un système d’export/visibilité commun avec les modules Core `.bks`.
