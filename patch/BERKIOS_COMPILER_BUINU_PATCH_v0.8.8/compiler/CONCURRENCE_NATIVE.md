# Concurrence native dans un fichier `.bk`

BERKIOS CODE peut exécuter un bloc restreint `concurrence native` dans un fichier `.bk` de type commande. Il est lancé avec `node compiler/bin/berkios.mjs lancer fichier.bk`. Les fichiers `.bk` ordinaires gardent leur parcours habituel.

```text
langue français
application "Calculs asynchrones"
type commande

concurrence native
  soit calcul = async-executer("somme", [[10, 20, 30]])
  soit resultat = await-resultat(calcul.taskId, 5000)
  afficher resultat.value
```

Les lignes indentées acceptées sont `soit nom = commande(args...)` pour une commande figurant dans la liste blanche de concurrence, et `afficher expression` pour afficher un littéral ou une référence comme `resultat.value`. Les arguments sont des littéraux JSON (chaînes entre guillemets doubles, nombres, booléens, listes, objets) ou des références de variables. Les références sont résolues sans `eval`.

Ce bloc constitue un sous-langage explicite de concurrence, pas encore une prise en charge générale de toutes les instructions asynchrones dans n'importe quelle section `.bk`. Les commandes réseau et système gardent les contraintes et permissions de leurs adaptateurs.
