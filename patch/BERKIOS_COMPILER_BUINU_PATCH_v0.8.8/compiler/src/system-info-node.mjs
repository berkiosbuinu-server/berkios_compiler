/** Adaptateur d'informations système pour le runtime BERKIOS Core sous Node.js. */
import os from 'node:os';

const methods = new Map([
  ['nom', () => os.type()], ['name', () => os.type()], ['nombre', () => os.type()], ['jina', () => os.type()],
  ['version', () => os.release()], ['versión', () => os.release()], ['versioni', () => os.release()],
  ['architecture', () => os.arch()], ['architecturecpu', () => os.arch()], ['arquitectura', () => os.arch()], ['usanifu', () => os.arch()],
  ["utilisateur", () => os.userInfo().username], ['user', () => os.userInfo().username], ['usuario', () => os.userInfo().username], ['mtumiaji', () => os.userInfo().username],
  ['processeurs', () => os.cpus().length], ['processors', () => os.cpus().length], ['procesadores', () => os.cpus().length], ['wasindikaji', () => os.cpus().length],
  ['memoire', () => ({ total: os.totalmem(), libre: os.freemem(), free: os.freemem() })], ['mémoire', () => ({ total: os.totalmem(), libre: os.freemem(), free: os.freemem() })], ['memory', () => ({ total: os.totalmem(), libre: os.freemem(), free: os.freemem() })], ['memoria', () => ({ total: os.totalmem(), libre: os.freemem(), free: os.freemem() })], ['kumbukumbu', () => ({ total: os.totalmem(), libre: os.freemem(), free: os.freemem() })],
  ['uptime', () => os.uptime()], ['dureefonctionnement', () => os.uptime()], ['tiempoactivo', () => os.uptime()], ['muda', () => os.uptime()],
  ['dateheure', () => new Date().toISOString()], ['datetime', () => new Date().toISOString()], ['fechahora', () => new Date().toISOString()], ['tarehesaa', () => new Date().toISOString()],
  ['temporaire', () => os.tmpdir()], ['temporary', () => os.tmpdir()], ['temporal', () => os.tmpdir()], ['yamuda', () => os.tmpdir()],
]);

export function getSystemInfo(method) {
  const key = String(method).toLocaleLowerCase();
  const read = methods.get(key);
  if (!read) throw new Error(`Unknown system information method '${method}'`);
  return read();
}
