# BERKIOS GRAPHIC v0.7.216 — Cache des modules importés

## Améliorations

- Ajout d'un cache de modules pendant l'analyse d'un programme BERKIOS Core (`.bks`), indexé par l'identifiant de fichier résolu.
- Un module importé plusieurs fois via différents alias n'est analysé et fusionné qu'une seule fois dans les déclarations du programme.
- Chaque alias garde sa propre liaison vers les fonctions du module, permettant d'utiliser les deux noms d'espace dans le même programme.
- La détection des cycles d'import reste active.
- Ajout d'un test de régression vérifiant deux alias du même fichier et l'exécution réelle des appels.

## Vérification

- Suite de tests du compilateur : 137 réussis, 0 échec.
- Archive de distribution : `node_modules` et `.git` exclus ; manifestes et fichiers de verrouillage conservés.

## Limites connues

Cette version ne résout pas encore les fonctions ou types homonymes provenant de modules distincts. La qualification des types importés et la liaison complète des graphes de modules restent des étapes séparées.
