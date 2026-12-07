# Ressources d’icônes Web / Electron

Le module `icon-resources.mjs` consomme le contrat `resources.schemaVersion = 1` des paquets BERKIOS. Il crée des URLs Blob à partir des ressources Base64 embarquées ; aucun téléchargement n’est déclenché. Il expose `resolve(reference)` et `destroy()`.

## Utilisation

```js
import { mountApp } from "berkios-code/web";

// `envelope` est le paquet BERKIOS 1.1 validé par le lecteur de paquets.
const mounted = mountApp(document.querySelector("#app"), envelope.project, {
  resources: envelope.resources,
  toolbar: false,
});

// À la fermeture de la vue ou de la fenêtre :
mounted.destroy();
```

Les références d’icônes suivent la forme `bg:library:<id>/<nom>`. Les manifestes `icons.json` peuvent déclarer `asset` pour une image/SVG, ou `unicodeCodepoint` avec `format: "font"`, `fontFamily` et `asset` pour une police. Les chemins de ressources sont strictement relatifs. Les Blob URLs et styles de police sont supprimés par `destroy()`.

Le rendu Web prend en charge les icônes des widgets `label` et `button`. Les autres types de widgets peuvent réutiliser le même `iconRuntime.resolve()` dans leurs adaptateurs.

## Electron

Une application Electron qui affiche la même page Web peut importer le même runtime : transmettre `envelope.resources` à `mountApp` dans le processus de rendu est suffisant. Les ressources restent locales à l’application ; elles ne nécessitent ni CDN ni serveur d’icônes. Il faut garder l’accès Node désactivé dans le renderer et fournir le paquet déjà lu/validé par la couche hôte.

Cette intégration est un adaptateur du moteur Web ; elle ne remplace pas encore un générateur Electron autonome distinct du runtime Web.
