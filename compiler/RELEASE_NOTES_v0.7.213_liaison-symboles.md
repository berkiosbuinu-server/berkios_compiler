# BERKIOS CODE — v0.7.213 : contrats d’exports et table de liaison

- Les manifestes `berkios.library.json` peuvent déclarer `"exports": ["nomFonction", "TypePublic"]`.
- Les noms d’exports sont validés (identifiants Unicode), et les doublons dans un même module sont refusés.
- Les exports déclarés sont intégrés aux modules embarqués dans l’artefact compilé.
- Le build produit une table `linkage` déterministe, listant les exports par module et les symboles publics.
- Deux modules importés ne peuvent pas publier le même symbole non qualifié : le build signale le conflit.
- Les anciennes bibliothèques sans `exports` restent compatibles et publient une liste vide.
- Portée : cette version crée le contrat d’API et la table de liaison statique. La vérification que chaque symbole déclaré correspond à une fonction/type réellement défini, et l’appel de ces symboles par le runtime, restent à implémenter.
- Vérification : `npm test`.
