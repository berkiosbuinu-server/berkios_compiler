import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const REGISTRY_FORMAT = 'berkios-package/1';
const ID = /^[a-z][a-z0-9._-]{1,79}$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const hash = value => createHash('sha256').update(value).digest('hex');

/** Validate a data-only BERKIOS component/library manifest. */
export function validatePackageManifest(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['Le manifeste doit être un objet JSON.'] };
  if (raw.format !== REGISTRY_FORMAT) errors.push(`format attendu : ${REGISTRY_FORMAT}`);
  if (!ID.test(String(raw.id ?? ''))) errors.push('id invalide');
  if (!VERSION.test(String(raw.version ?? ''))) errors.push('version invalide');
  if (!['library', 'component', 'tooling'].includes(raw.kind)) errors.push('kind doit être library, component ou tooling');
  if (typeof raw.title !== 'string' || !raw.title.trim()) errors.push('title obligatoire');
  const dependencies = {};
  if (raw.dependencies !== undefined && (!raw.dependencies || typeof raw.dependencies !== 'object' || Array.isArray(raw.dependencies))) errors.push('dependencies invalide');
  for (const [id, range] of Object.entries(raw.dependencies || {})) {
    if (!ID.test(id) || typeof range !== 'string' || !range.trim() || /[\r\n]/.test(range)) errors.push(`dépendance invalide : ${id}`);
    else dependencies[id] = range.trim();
  }
  const targets = Array.isArray(raw.targets) ? [...new Set(raw.targets.filter(t => typeof t === 'string' && /^[a-z][a-z0-9_-]*$/.test(t)))] : [];
  if (!targets.length) errors.push('au moins une cible valide est obligatoire');
  const components = Array.isArray(raw.components) ? raw.components.map(c => {
    if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !ID.test(c.id)) { errors.push('identifiant de composant invalide'); return null; }
    const properties = Array.isArray(c.properties) ? c.properties.filter(p => p && typeof p.name === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(p.name) && typeof p.type === 'string').map(p => ({ name:p.name, type:p.type, required:Boolean(p.required), default:p.default })) : [];
    const events = Array.isArray(c.events) ? c.events.filter(e => typeof e === 'string' && /^[A-Za-z][A-Za-z0-9_]*$/.test(e)) : [];
    return { id:c.id, title:String(c.title || c.id), properties, events };
  }).filter(Boolean) : [];
  if (raw.components !== undefined && !Array.isArray(raw.components)) errors.push('components doit être un tableau');
  if (errors.length) return { ok:false, errors };
  return { ok:true, errors:[], manifest:{ format:REGISTRY_FORMAT, id:raw.id, version:raw.version, kind:raw.kind, title:raw.title.trim(), targets, dependencies, components } };
}

/** Load local manifest folders only. Manifests are data; this never imports package code. */
export async function loadPackageRegistry({ roots = [] } = {}) {
  const entries = [];
  for (const root of [...new Set(roots.map(p => path.resolve(p)))]) {
    let dirs;
    try { dirs = await readdir(root, { withFileTypes:true }); }
    catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    for (const dir of dirs.filter(x => x.isDirectory())) {
      const file = path.join(root, dir.name, 'berkios-package.json');
      let text;
      try { text = await readFile(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
      let raw;
      try { raw = JSON.parse(text); } catch (e) { throw new Error(`JSON invalide (${file}): ${e.message}`, { cause:e }); }
      const checked = validatePackageManifest(raw);
      if (!checked.ok) throw new Error(`Manifeste invalide (${file}): ${checked.errors.join('; ')}`);
      if (dir.name !== checked.manifest.id) throw new Error(`Le dossier ${dir.name} doit correspondre à l'identifiant ${checked.manifest.id}`);
      entries.push({ ...checked.manifest, manifestSha256:hash(text), manifestPath:file });
    }
  }
  const ids = new Set();
  for (const entry of entries) { if (ids.has(entry.id)) throw new Error(`Identifiant de paquet dupliqué : ${entry.id}`); ids.add(entry.id); }
  return entries.sort((a,b)=>a.id.localeCompare(b.id));
}

/** Resolve transitive dependencies and produce a reproducible lock object. */
export function resolvePackageDependencies(registry, requestedIds, { target } = {}) {
  const byId = new Map(registry.map(p=>[p.id,p]));
  const resolved = new Map();
  const visiting = new Set();
  const visit = id => {
    if (resolved.has(id)) return;
    if (visiting.has(id)) throw new Error(`Cycle de dépendances détecté : ${[...visiting,id].join(' -> ')}`);
    const item = byId.get(id);
    if (!item) throw new Error(`Paquet BERKIOS introuvable : ${id}`);
    if (target && !item.targets.includes(target)) throw new Error(`Le paquet ${id}@${item.version} ne prend pas en charge la cible ${target}`);
    visiting.add(id);
    for (const depId of Object.keys(item.dependencies).sort()) {
      const dep = byId.get(depId);
      if (!dep) throw new Error(`Dépendance ${depId} requise par ${id} introuvable`);
      const range = item.dependencies[depId];
      if (range.startsWith('^') && dep.version.split('.')[0] !== range.slice(1).split('.')[0]) throw new Error(`Version incompatible : ${id} demande ${depId}@${range}, disponible ${dep.version}`);
      if (range.startsWith('~') && dep.version.split('.').slice(0,2).join('.') !== range.slice(1).split('.').slice(0,2).join('.')) throw new Error(`Version incompatible : ${id} demande ${depId}@${range}, disponible ${dep.version}`);
      if (/^\d+\.\d+\.\d+$/.test(range) && dep.version !== range) throw new Error(`Version incompatible : ${id} demande ${depId}@${range}, disponible ${dep.version}`);
      visit(depId);
    }
    visiting.delete(id); resolved.set(id,item);
  };
  for (const id of [...new Set(requestedIds)].sort()) visit(id);
  const packages = [...resolved.values()].sort((a,b)=>a.id.localeCompare(b.id)).map(p=>({id:p.id,version:p.version,kind:p.kind,manifestSha256:p.manifestSha256 || null}));
  return { lockFormat:'berkios-lock/1', target:target || null, packages };
}
