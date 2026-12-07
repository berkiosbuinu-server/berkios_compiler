# BERKIOS CODE — v0.7.212 : imports de modules locaux

- Ajout des directives de build `importer nom` et `import nom`, y compris les formes entre guillemets.
- Résolution des imports uniquement à partir des dépendances déclarées dans `berkios.project.json`.
- Compilation des modules importés selon l’entrée du manifeste (`entry`) ou les noms de fichiers conventionnels.
- Embarquement des artefacts de modules dans le champ `modules` du JSON compilé et inscription des imports dans `build-manifest.json`.
- Refus des imports non déclarés, des cycles d’imports et des chemins d’entrée qui sortent du dossier de la bibliothèque.
- Aucune installation réseau ni exécution de scripts de dépendances.
- Limite connue : les symboles exportés ne sont pas encore fusionnés avec l’analyse sémantique du programme principal; le lien des API au runtime reste à implémenter.
- Vérification : `npm test` — 133 tests réussis, 0 échec.
