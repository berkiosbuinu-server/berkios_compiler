import test from 'node:test';
import assert from 'node:assert/strict';
import { executeBrowserSystemCommand } from '../web/system-commands.mjs';

function storageMock() { const m = new Map(); return { setItem:(k,v)=>m.set(k,String(v)), getItem:(k)=>m.get(k)??null, removeItem:(k)=>m.delete(k) }; }

test('commandes de tableau côté navigateur', () => {
  const base = [{categorie:'A', montant:3},{categorie:'B', montant:5},{categorie:'A', montant:7}];
  assert.equal(executeBrowserSystemCommand('tableau-creer',[base]).length,3);
  assert.equal(executeBrowserSystemCommand('tableau-ligne',[base,{categorie:'C',montant:1}]).length,4);
  assert.deepEqual(executeBrowserSystemCommand('tableau-colonne',[base,'actif',[true,false,true]]).map(r=>r.actif),[true,false,true]);
  assert.deepEqual(executeBrowserSystemCommand('tableau-trier-par-colonne',[base,'montant','desc']).map(r=>r.montant),[7,5,3]);
  assert.equal(executeBrowserSystemCommand('tableau-filtrer',[base,'categorie','egal','A']).length,2);
  assert.deepEqual(executeBrowserSystemCommand('tableau-agreger',[base,'categorie',{total:{column:'montant',operation:'sum'}}]),[{categorie:'A',total:10},{categorie:'B',total:5}]);
  assert.deepEqual(executeBrowserSystemCommand('tableau-pivoter',[[{mois:'Jan',type:'A',v:2},{mois:'Jan',type:'B',v:4}],{index:'mois',column:'type',value:'v',operation:'sum'}]),[{mois:'Jan',A:2,B:4}]);
});

test('stocker, charger et oublier conservent les valeurs JSON dans le stockage web', () => {
  const storage=storageMock();
  assert.equal(executeBrowserSystemCommand('stocker',['test',{n:3}],storage).stored,true);
  assert.deepEqual(executeBrowserSystemCommand('charger',['test'],storage),{key:'test',value:{n:3}});
  assert.equal(executeBrowserSystemCommand('oublier',['test'],storage).existed,true);
  assert.deepEqual(executeBrowserSystemCommand('charger',['test'],storage),{key:'test',value:null});
});

test('SQL et fonctions appareil ne prétendent pas fonctionner sans hôte', () => {
  assert.throws(()=>executeBrowserSystemCommand('sql-lire',['clients']),{code:'command_unavailable'});
  assert.throws(()=>executeBrowserSystemCommand('photo-prendre',[]),{code:'command_unavailable'});
});


test('commandes de gestion des fenêtres natives produisent des actions validées', () => {
  assert.deepEqual(executeBrowserSystemCommand('fenetre-native-creer',['Outils',900,650]), {type:'native.window.create',title:'Outils',width:900,height:650,url:null});
  assert.deepEqual(executeBrowserSystemCommand('fenetre-native-fermer',[]), {type:'native.window.close'});
  assert.deepEqual(executeBrowserSystemCommand('fenetre-native-redimensionner',[640,480]), {type:'native.window.resize',width:640,height:480});
  assert.deepEqual(executeBrowserSystemCommand('fenetre-native-deplacer',[120,80]), {type:'native.window.move',x:120,y:80});
});
