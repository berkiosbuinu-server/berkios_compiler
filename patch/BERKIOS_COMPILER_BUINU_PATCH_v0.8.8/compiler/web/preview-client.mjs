// Page d'aperçu de `berkios apercu` : charge le projet compilé et se recharge quand le fichier .bk change.
import { mountApp, mountModularApp } from "./berkios-web.mjs";

const app = document.getElementById("app");
const errors = document.getElementById("errors");
let mounted = null;
let currentKey = "";

async function load() {
  let data;
  try { data = await (await fetch("/project.json", { cache: "no-store" })).json(); }
  catch { errors.hidden = false; errors.textContent = "Connexion au serveur d'aperçu perdue. / Preview server connection lost."; return; }
  const appTitle = data.project?.name || "BERKIOS";
  const appVersion = data.project?.appVersion ? ` v${data.project.appVersion}` : "";
  document.title = `${appTitle}${appVersion}`;
  if (!data.ok) {
    errors.hidden = false;
    errors.textContent = (data.errors ?? []).join("\n") || "Erreur.";
    return;
  }
  errors.hidden = true;
  mounted?.destroy();
  const options = { toolbar: false, storageKey: `preview:${data.file}`, onTitle: () => { document.title = `${appTitle}${appVersion}`; } };
  mounted = data.modules?.length
    ? await mountModularApp(app, data.project, data.modules, { ...options, initialScreen: data.initialScreen, coreModules: data.coreModules })
    : mountApp(app, data.project, options);
}

await load();
const events = new EventSource("/events");
events.onmessage = (e) => { if (e.data !== currentKey) { const first = currentKey === ""; currentKey = e.data; if (!first) load(); } };
