# BUINU — bibliothèque standard BERKIOS

BUINU est la bibliothèque standard de BERKIOS Core (`.bks`). Elle est distribuée avec `berkios-code` et peut être importée sans installation supplémentaire.

## Importer un module

```bks
module "Exemple BUINU"
import "buinu/math" as Math

fonction principale() -> Entier
  afficher Math.absolu(-12)
  afficher Math.borner(150, 0, 100)
  retourner 0
```

Les chemins acceptés sont `buinu/math` ou `buinu/math.bks`. Les imports BUINU sont disponibles dans les commandes `berkios core` et `berkios check` pour les fichiers `.bks`.

## Modules initiaux

- `math` : opérations numériques usuelles et bornage.
- `text` : tests et transformations textuelles simples.
- `collections` : agrégations et utilitaires de listes numériques.
- `validation` : contrôles simples de valeurs.

Cette première édition reste volontairement pure : pas d'accès fichier, réseau, système, horloge ou état global.
