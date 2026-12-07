import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { validatePackageManifest, loadPackageRegistry, resolvePackageDependencies } from '../src/registry.mjs';
const pkg = (id, extra={}) => ({format:'berkios-package/1',id,version:'1.2.0',kind:'library',title:id,targets:['web','desktop'],dependencies:{},...extra});
test('validates a component/library manifest',()=>{ assert.equal(validatePackageManifest(pkg('core.utils')).ok,true); assert.equal(validatePackageManifest({...pkg('bad'),version:'latest'}).ok,false); });
test('loads manifests and computes a stable transitive lock',async t=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'berkios-reg-')); t.after(()=>rm(root,{recursive:true,force:true}));
 for (const p of [pkg('base.lib'),pkg('ui.lib',{kind:'component',dependencies:{'base.lib':'^1.0.0'},components:[{id:'ui.button',title:'Button',properties:[{name:'label',type:'string'}],events:['click']}]})]) { const dir=path.join(root,p.id); await mkdir(dir); await writeFile(path.join(dir,'berkios-package.json'),JSON.stringify(p)); }
 const registry=await loadPackageRegistry({roots:[root]}); const lock=resolvePackageDependencies(registry,['ui.lib'],{target:'web'});
 assert.deepEqual(lock.packages.map(p=>p.id),['base.lib','ui.lib']); assert.equal(lock.lockFormat,'berkios-lock/1');
});
test('rejects missing dependencies and unsupported targets',()=>{
 const p={...pkg('ui.lib',{dependencies:{'missing.lib':'^1.0.0'}})}; assert.throws(()=>resolvePackageDependencies([p],['ui.lib']),/introuvable/);
 assert.throws(()=>resolvePackageDependencies([pkg('web.lib',{targets:['web']})],['web.lib'],{target:'desktop'}),/ne prend pas en charge/);
});
test('rejects dependency cycles',()=>{ const a=pkg('alpha.lib',{dependencies:{'bravo.lib':'^1.0.0'}}); const b=pkg('bravo.lib',{dependencies:{'alpha.lib':'^1.0.0'}}); assert.throws(()=>resolvePackageDependencies([a,b],['alpha.lib']),/Cycle/); });
