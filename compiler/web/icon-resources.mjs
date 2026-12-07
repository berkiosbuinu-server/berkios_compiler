// Chargement local des bibliothèques d'icônes embarquées dans un paquet BERKIOS.
// Aucun accès réseau : les fichiers Base64 deviennent des Blob URLs dans le runtime.
const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const SAFE_PATH = /^[A-Za-z0-9._/-]+$/;

function decodeBase64(value) {
  if (typeof value !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error('Contenu Base64 de ressource d’icône invalide.');
  }
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function safeAssetPath(value) {
  const p = String(value ?? '');
  if (!p || p.startsWith('/') || p.includes('\\') || !SAFE_PATH.test(p) || p.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`Chemin de ressource d’icône invalide : ${p}`);
  }
  return p;
}

/**
 * Construit un résolveur d’icônes à partir de resources.schemaVersion=1.
 * Le résultat doit être utilisé puis destroy() appelé à la fermeture du runtime.
 */
export function createIconResourceRuntime(resources, doc = globalThis.document, urlApi = globalThis.URL) {
  const urls = new Map();
  const iconMap = new Map();
  const fontFaces = [];
  const styleNode = doc?.createElement?.('style') ?? null;
  if (resources == null) return { resolve: () => null, destroy() {} };
  if (resources.schemaVersion !== 1 || !Array.isArray(resources.iconLibraries)) throw new Error('Ressources d’icônes embarquées invalides.');

  try {
    for (const library of resources.iconLibraries) {
      if (!library || !SAFE_ID.test(String(library.id)) || !Array.isArray(library.assets)) throw new Error('Bibliothèque d’icônes invalide.');
      const assets = new Map();
      for (const asset of library.assets) {
        const path = safeAssetPath(asset?.path);
        const mime = typeof asset.mimeType === 'string' ? asset.mimeType : 'application/octet-stream';
        const bytes = decodeBase64(asset.base64);
        const objectUrl = urlApi.createObjectURL(new Blob([bytes], { type: mime }));
        urls.set(`${library.id}/${path}`, objectUrl);
        assets.set(path, { url: objectUrl, mime });
      }
      const manifestEntry = assets.get('icons.json') ?? [...assets.entries()].find(([p]) => p.endsWith('/icons.json'))?.[1];
      let icons = [];
      if (manifestEntry) {
        // Manifestes embarqués sont lus depuis le paquet, pas depuis une URL externe.
        const manifestPath = [...assets.entries()].find(([, v]) => v === manifestEntry)?.[0];
        const asset = library.assets.find((a) => a.path === manifestPath);
        const decoded = new TextDecoder().decode(decodeBase64(asset.base64));
        const parsed = JSON.parse(decoded);
        icons = Array.isArray(parsed) ? parsed : Array.isArray(parsed.icons) ? parsed.icons : [];
      }
      const fontAsset = typeof library.asset === 'string' ? assets.get(safeAssetPath(library.asset)) : null;
      if (library.format === 'font' && library.fontFamily && fontAsset) {
        fontFaces.push(`@font-face{font-family:${JSON.stringify(String(library.fontFamily))};src:url(${JSON.stringify(fontAsset.url)});font-display:block}`);
      }
      for (const icon of icons) {
        if (!icon || typeof icon.name !== 'string') continue;
        const key = `bg:library:${library.id}/${icon.name}`;
        if (typeof icon.asset === 'string' && assets.has(icon.asset)) {
          iconMap.set(key, { type: 'image', url: assets.get(icon.asset).url, label: String(icon.label ?? icon.name) });
        } else if (library.format === 'font' && library.fontFamily && Number.isInteger(icon.unicodeCodepoint) && icon.unicodeCodepoint >= 0 && icon.unicodeCodepoint <= 0x10ffff && fontAsset) {
          iconMap.set(key, { type: 'font', family: String(library.fontFamily), codepoint: icon.unicodeCodepoint, label: String(icon.label ?? icon.name) });
        }
      }
    }
    if (styleNode && fontFaces.length) {
      styleNode.textContent = fontFaces.join('\n');
      (doc.head ?? doc.documentElement).append(styleNode);
    }
  } catch (error) {
    for (const value of urls.values()) urlApi.revokeObjectURL(value);
    styleNode?.remove();
    throw error;
  }

  return {
    resolve(reference) { return iconMap.get(String(reference ?? '')) ?? null; },
    destroy() { for (const value of urls.values()) urlApi.revokeObjectURL(value); urls.clear(); iconMap.clear(); styleNode?.remove(); },
  };
}
