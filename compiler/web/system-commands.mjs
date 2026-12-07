// Sous-ensemble des commandes système exécutable sans serveur dans le navigateur.
// SQL et accès matériel restent explicitement réservés aux hôtes qui les prennent en charge.
const fail = (message, code = 'invalid_argument') => Object.assign(new Error(message), { code });
const rows = (value) => { if (!Array.isArray(value)) throw fail('Le tableau doit être une liste.'); return value.map((r) => { if (!r || typeof r !== 'object' || Array.isArray(r)) throw fail('Chaque ligne doit être un objet.'); return { ...r }; }); };
const keyOf = (v) => JSON.stringify(v);
export function executeBrowserSystemCommand(command, args = [], storage = globalThis.localStorage) {
  const [table, a, b, c] = args;
  switch (command) {
    case 'tableau-creer': return rows(args[0] ?? []);
    case 'tableau-ligne': return [...rows(args[0] ?? []), { ...(args[1] ?? {}) }];
    case 'tableau-colonne': {
      const rs = rows(args[0] ?? []), name = args[1], values = args[2] ?? null;
      if (typeof name !== 'string' || !name.trim()) throw fail('Le nom de colonne est obligatoire.');
      if (values !== null && (!Array.isArray(values) || values.length !== rs.length)) throw fail('Le nombre de valeurs doit correspondre au nombre de lignes.');
      return rs.map((r, i) => ({ ...r, [name]: values === null ? null : values[i] }));
    }
    case 'tableau-trier-par-colonne': {
      const direction = String(args[2] ?? 'asc').toLowerCase(); if (!['asc','desc'].includes(direction)) throw fail('Le sens doit être asc ou desc.');
      const sign = direction === 'desc' ? -1 : 1;
      return rows(table).sort((x,y) => { const p=x[a], q=y[a]; if(p==null)return q==null?0:1; if(q==null)return -1; if(typeof p==='number'&&typeof q==='number')return (p-q)*sign; return String(p).localeCompare(String(q),undefined,{numeric:true,sensitivity:'base'})*sign; });
    }
    case 'tableau-filtrer': {
      const ops = { egal:(x,y)=>x===y, different:(x,y)=>x!==y, contient:(x,y)=>String(x??'').toLocaleLowerCase().includes(String(y??'').toLocaleLowerCase()), superieur:(x,y)=>x>y, inferieur:(x,y)=>x<y, superieur_ou_egal:(x,y)=>x>=y, inferieur_ou_egal:(x,y)=>x<=y };
      if (!ops[b]) throw fail(`Opérateur de filtre inconnu : ${b}`); return rows(table).filter(r=>ops[b](r[a],c));
    }
    case 'tableau-agreger': {
      const grouped = new Map(); for(const r of rows(table)){const k=keyOf(r[a]); if(!grouped.has(k))grouped.set(k,{[a]:r[a],__rows:[]}); grouped.get(k).__rows.push(r);}
      return [...grouped.values()].map(g=>{const out={[a]:g[a]}; for(const [name,spec] of Object.entries(b??{})){const vals=g.__rows.map(r=>r[spec.column]).filter(v=>v!=null); const op=spec.operation??'count'; if(op==='count')out[name]=spec.column?vals.length:g.__rows.length; else {if(!['sum','avg','min','max'].includes(op)||vals.some(v=>typeof v!=='number'||!Number.isFinite(v)))throw fail(`Agrégation numérique invalide : ${op}`);out[name]=op==='sum'?vals.reduce((x,y)=>x+y,0):op==='avg'?(vals.length?vals.reduce((x,y)=>x+y,0)/vals.length:null):op==='min'?(vals.length?Math.min(...vals):null):(vals.length?Math.max(...vals):null);} } return out;});
    }
    case 'tableau-pivoter': {
      const cfg=args[1]??{}; if(!cfg.index||!cfg.column||!cfg.value)throw fail('Le pivot exige index, column et value.'); const groups=new Map();
      for(const r of rows(table)){const k=keyOf(r[cfg.index]);if(!groups.has(k))groups.set(k,{[cfg.index]:r[cfg.index],cells:new Map()});const g=groups.get(k),col=String(r[cfg.column]);if(!g.cells.has(col))g.cells.set(col,[]);g.cells.get(col).push(r[cfg.value]);}
      return [...groups.values()].map(g=>{const out={[cfg.index]:g[cfg.index]};for(const [col,vs] of g.cells){const op=cfg.operation??'sum';if(op==='count')out[col]=vs.length;else if(['sum','avg'].includes(op)&&vs.every(v=>typeof v==='number'))out[col]=op==='sum'?vs.reduce((x,y)=>x+y,0):(vs.length?vs.reduce((x,y)=>x+y,0)/vs.length:null);else throw fail(`Opération de pivot invalide : ${op}`);}return out;});
    }
    case 'stocker': { if(!storage)throw fail('Stockage local indisponible.','storage_unavailable'); storage.setItem(`berkios:cmd:${args[0]}`,JSON.stringify(args[1])); return {stored:true,key:args[0]}; }
    case 'charger': { if(!storage)throw fail('Stockage local indisponible.','storage_unavailable'); const v=storage.getItem(`berkios:cmd:${args[0]}`); return {key:args[0],value:v===null?null:JSON.parse(v)}; }
    case 'oublier': { if(!storage)throw fail('Stockage local indisponible.','storage_unavailable'); const k=`berkios:cmd:${args[0]}`,existed=storage.getItem(k)!==null; storage.removeItem(k); return {deleted:true,existed,key:args[0]}; }
    // 100 commandes applicatives BERKIOS — traitement local sûr et déterministe quand possible.
    case 'texte-nettoyer-espaces': return String(args[0] ?? '').trim().replace(/\s+/g, ' ');
    case 'texte-majuscules': return String(args[0] ?? '').toLocaleUpperCase();
    case 'texte-minuscules': return String(args[0] ?? '').toLocaleLowerCase();
    case 'texte-capitaliser': { const s=String(args[0]??'').trim(); return s ? s[0].toLocaleUpperCase()+s.slice(1) : s; }
    case 'texte-remplacer': return String(args[0]??'').split(String(args[1]??'')).join(String(args[2]??''));
    case 'texte-contient': return String(args[0]??'').toLocaleLowerCase().includes(String(args[1]??'').toLocaleLowerCase());
    case 'texte-commence-par': return String(args[0]??'').startsWith(String(args[1]??''));
    case 'texte-termine-par': return String(args[0]??'').endsWith(String(args[1]??''));
    case 'texte-decouper': return String(args[0]??'').split(String(args[1]??','));
    case 'texte-joindre': if(!Array.isArray(args[0])) throw fail('La première valeur doit être une liste.'); return args[0].join(String(args[1]??','));
    case 'texte-extraire': return String(args[0]??'').slice(Number(args[1]??0), args[2]===undefined?undefined:Number(args[2]));
    case 'texte-longueur': return [...String(args[0]??'')].length;
    case 'texte-inverser': return [...String(args[0]??'')].reverse().join('');
    case 'texte-sans-accents': return String(args[0]??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    case 'texte-vers-nombre': { const n=Number(String(args[0]??'').trim().replace(',','.')); if(!Number.isFinite(n)) throw fail('Le texte ne représente pas un nombre valide.'); return n; }
    case 'nombre-arrondir': { const n=Number(args[0]),d=Math.max(0,Math.min(12,Number(args[1]??0))); if(!Number.isFinite(n)) throw fail('Nombre invalide.'); return Math.round((n+Number.EPSILON)*10**d)/10**d; }
    case 'nombre-absolu': return Math.abs(Number(args[0]));
    case 'nombre-plafond': return Math.ceil(Number(args[0]));
    case 'nombre-plancher': return Math.floor(Number(args[0]));
    case 'nombre-minimum': if(!args.length||args.some(v=>!Number.isFinite(Number(v)))) throw fail('Fournissez des nombres valides.'); return Math.min(...args.map(Number));
    case 'nombre-maximum': if(!args.length||args.some(v=>!Number.isFinite(Number(v)))) throw fail('Fournissez des nombres valides.'); return Math.max(...args.map(Number));
    case 'nombre-moyenne': if(!args.length||args.some(v=>!Number.isFinite(Number(v)))) throw fail('Fournissez des nombres valides.'); return args.reduce((s,v)=>s+Number(v),0)/args.length;
    case 'nombre-somme': if(args.some(v=>!Number.isFinite(Number(v)))) throw fail('Fournissez des nombres valides.'); return args.reduce((s,v)=>s+Number(v),0);
    case 'nombre-pourcentage': return Number(args[0])*Number(args[1])/100;
    case 'nombre-regle-trois': { const [a,b,c]=args.map(Number); if(!Number.isFinite(a+b+c)||a===0) throw fail('Valeurs invalides pour la règle de trois.'); return b*c/a; }
    case 'nombre-est-valide': return args[0]!==null&&args[0]!==''&&Number.isFinite(Number(args[0]));
    case 'nombre-formater': { const n=Number(args[0]),d=Math.max(0,Math.min(12,Number(args[1]??2))); if(!Number.isFinite(n)) throw fail('Nombre invalide.'); return n.toFixed(d); }
    case 'nombre-limiter': { const [n,min,max]=args.map(Number); if(![n,min,max].every(Number.isFinite)||min>max) throw fail('Limites numériques invalides.'); return Math.min(max,Math.max(min,n)); }
    case 'nombre-puissance': return Number(args[0])**Number(args[1]);
    case 'nombre-racine': if(Number(args[0])<0) throw fail('La racine carrée exige un nombre positif ou nul.'); return Math.sqrt(Number(args[0]));
    case 'date-aujourdhui': return new Date().toISOString().slice(0,10);
    case 'date-maintenant': return new Date().toISOString();
    case 'date-ajouter-jours': { const d=new Date(args[0]); if(Number.isNaN(d.getTime())) throw fail('Date invalide.'); d.setUTCDate(d.getUTCDate()+Number(args[1])); return d.toISOString().slice(0,10); }
    case 'date-difference-jours': { const a=new Date(args[0]),b=new Date(args[1]); if(Number.isNaN(a.getTime())||Number.isNaN(b.getTime())) throw fail('Date invalide.'); return Math.round((Date.UTC(b.getUTCFullYear(),b.getUTCMonth(),b.getUTCDate())-Date.UTC(a.getUTCFullYear(),a.getUTCMonth(),a.getUTCDate()))/86400000); }
    case 'date-est-valide': return args[0]!==undefined&&!Number.isNaN(new Date(args[0]).getTime());
    case 'date-annee': {const d=new Date(args[0]); if(Number.isNaN(d.getTime()))throw fail('Date invalide.'); return d.getUTCFullYear();}
    case 'date-mois': {const d=new Date(args[0]); if(Number.isNaN(d.getTime()))throw fail('Date invalide.'); return d.getUTCMonth()+1;}
    case 'date-jour': {const d=new Date(args[0]); if(Number.isNaN(d.getTime()))throw fail('Date invalide.'); return d.getUTCDate();}
    case 'date-debut-mois': {const d=new Date(args[0]); if(Number.isNaN(d.getTime()))throw fail('Date invalide.'); return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)).toISOString().slice(0,10);}
    case 'date-fin-mois': {const d=new Date(args[0]); if(Number.isNaN(d.getTime()))throw fail('Date invalide.'); return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).toISOString().slice(0,10);}
    case 'valider-obligatoire': return !(args[0]===null||args[0]===undefined||(typeof args[0]==='string'&&!args[0].trim()));
    case 'valider-email': return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(args[0]??''));
    case 'valider-telephone': return /^\+?[0-9][0-9\s().-]{5,19}$/.test(String(args[0]??'').trim());
    case 'valider-longueur-min': return [...String(args[0]??'')].length>=Number(args[1]);
    case 'valider-longueur-max': return [...String(args[0]??'')].length<=Number(args[1]);
    case 'valider-entre-nombres': return Number.isFinite(Number(args[0]))&&Number(args[0])>=Number(args[1])&&Number(args[0])<=Number(args[2]);
    case 'valider-date-plage': {const d=new Date(args[0]).getTime(),a=new Date(args[1]).getTime(),b=new Date(args[2]).getTime();return Number.isFinite(d)&&Number.isFinite(a)&&Number.isFinite(b)&&d>=a&&d<=b;}
    case 'valider-choix': return Array.isArray(args[1])&&args[1].includes(args[0]);
    case 'valider-identifiant': case 'valider-matricule': return /^[\p{L}\p{N}_-]{1,64}$/u.test(String(args[0]??''));
    case 'valider-montant-positif': return Number.isFinite(Number(args[0]))&&Number(args[0])>=0;
    case 'valider-objet': return !!args[0]&&typeof args[0]==='object'&&!Array.isArray(args[0]);
    case 'donnees-filtrer': return rows(args[0]).filter(r=>r[args[1]]===args[2]);
    case 'donnees-trier': {const sign=String(args[2]??'asc').toLowerCase()==='desc'?-1:1;return rows(args[0]).sort((x,y)=>{const a=x[args[1]],b=y[args[1]];return (typeof a==='number'&&typeof b==='number'?a-b:String(a??'').localeCompare(String(b??''),undefined,{numeric:true,sensitivity:'base'}))*sign;});}
    case 'donnees-rechercher': return rows(args[0]).find(r=>r[args[1]]===args[2])??null;
    case 'donnees-rechercher-index': return rows(args[0]).findIndex(r=>r[args[1]]===args[2]);
    case 'donnees-ajouter': return [...rows(args[0]),{...(args[1]??{})}];
    case 'donnees-modifier': {const rs=rows(args[0]),idField=String(args[1]??'id'),id=args[2],patch=args[3]??{};return rs.map(r=>r[idField]===id?{...r,...patch}:r);}
    case 'donnees-supprimer': {const rs=rows(args[0]),idField=String(args[1]??'id'),id=args[2];return rs.filter(r=>r[idField]!==id);}
    case 'donnees-compter': return Array.isArray(args[0])?args[0].length:0;
    case 'donnees-est-vide': return !Array.isArray(args[0])||args[0].length===0;
    case 'donnees-dedoublonner': return [...new Map((Array.isArray(args[0])?args[0]:[]).map(v=>[keyOf(v),v])).values()];
    case 'donnees-grouper': {const out={};for(const r of rows(args[0])){const k=String(r[args[1]]??'');(out[k]??=[]).push(r);}return out;}
    case 'donnees-projeter': if(!Array.isArray(args[1]))throw fail('La liste des champs est obligatoire.');return rows(args[0]).map(r=>Object.fromEntries(args[1].map(k=>[k,r[k]??null])));
    case 'donnees-fusionner': return {...(args[0]??{}),...(args[1]??{})};
    case 'donnees-copier': return JSON.parse(JSON.stringify(args[0]??null));
    case 'formulaire-creer': return {values:{...(args[0]??{})},errors:{},valid:false};
    case 'formulaire-champ': return (args[0]?.values??args[0]??{})[args[1]]??null;
    case 'formulaire-definir-champ': {const f=args[0]??{};return {...f,values:{...(f.values??{}),[args[1]]:args[2]},errors:{...(f.errors??{})}};}
    case 'formulaire-valider': {const values=args[0]?.values??args[0]??{},rules=args[1]??{},errors={};for(const [field,rs] of Object.entries(rules)){const v=values[field];for(const rule of (Array.isArray(rs)?rs:[rs])){const type=typeof rule==='string'?rule:rule.type;let ok=true;if(type==='required')ok=!(v==null||String(v).trim()==='');else if(type==='email')ok=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v??''));else if(type==='min')ok=Number(v)>=Number(rule.value);else if(type==='max')ok=Number(v)<=Number(rule.value);else if(type==='minlength')ok=String(v??'').length>=Number(rule.value);if(!ok){errors[field]=rule.message??`Champ « ${field} » invalide (${type}).`;break;}}}return {values:{...values},errors,valid:Object.keys(errors).length===0};}
    case 'formulaire-reinitialiser': return {values:{...(args[0]??{})},errors:{},valid:false};
    case 'formulaire-erreurs': return Object.entries(args[0]?.errors??args[0]??{}).map(([field,message])=>({field,message:String(message)}));
    case 'fenetre-native-creer': return {type:'native.window.create',title:String(args[0]??'Fenêtre BERKIOS'),width:Number(args[1]??800),height:Number(args[2]??600),url:args[3]===undefined?null:String(args[3])};
    case 'fenetre-native-fermer': return {type:'native.window.close'};
    case 'fenetre-native-redimensionner': return {type:'native.window.resize',width:Number(args[0]),height:Number(args[1])};
    case 'fenetre-native-deplacer': return {type:'native.window.move',x:Number(args[0]),y:Number(args[1])};
    case 'interface-ouvrir': return {type:'ui.open',interface:String(args[0]??''),params:args[1]??{}};
    case 'interface-fermer': return {type:'ui.close',interface:args[0]??null};
    case 'interface-naviguer': return {type:'ui.navigate',interface:String(args[0]??''),params:args[1]??{},replace:Boolean(args[2]??false)};
    case 'interface-active': return {type:'ui.active',interface:args[0]??null};
    case 'notification-afficher': return {type:'ui.notify',message:String(args[0]??''),level:String(args[1]??'info')};
    case 'dialogue-confirmer': return {type:'ui.confirm',message:String(args[0]??''),title:String(args[1]??'Confirmation')};
    case 'chargement-demarrer': return {type:'ui.loading',active:true,label:String(args[0]??'Chargement…')};
    case 'chargement-arreter': return {type:'ui.loading',active:false};
    case 'evenement-emettre': return {type:'app.event',name:String(args[0]??''),payload:args[1]??null};
    case 'action-journaliser': return {type:'app.log',level:String(args[0]??'info'),message:String(args[1]??''),details:args[2]??null,at:new Date().toISOString()};
    case 'rapport-compter-par': case 'rapport-somme-par': case 'rapport-moyenne-par': case 'rapport-minimum-par': case 'rapport-maximum-par': {const op=command==='rapport-compter-par'?'count':command==='rapport-somme-par'?'sum':command==='rapport-moyenne-par'?'avg':command==='rapport-minimum-par'?'min':'max';const groups=new Map();for(const r of rows(args[0])){const k=keyOf(r[args[1]]);if(!groups.has(k))groups.set(k,{key:r[args[1]],vals:[]});groups.get(k).vals.push(r[args[2]]);}return [...groups.values()].map(g=>({[args[1]]:g.key,valeur:op==='count'?g.vals.length:op==='sum'?g.vals.reduce((s,v)=>s+Number(v||0),0):op==='avg'?(g.vals.length?g.vals.reduce((s,v)=>s+Number(v||0),0)/g.vals.length:0):op==='min'?Math.min(...g.vals.map(Number)):Math.max(...g.vals.map(Number))}));}
    case 'rapport-resume': {const rs=rows(args[0]),field=args[1];const vs=rs.map(r=>Number(r[field])).filter(Number.isFinite);return {nombre:rs.length,somme:vs.reduce((a,b)=>a+b,0),moyenne:vs.length?vs.reduce((a,b)=>a+b,0)/vs.length:null,minimum:vs.length?Math.min(...vs):null,maximum:vs.length?Math.max(...vs):null};}
    case 'rapport-paginer': {const rs=rows(args[0]),page=Math.max(1,Math.floor(Number(args[1]??1))),size=Math.max(1,Math.min(500,Math.floor(Number(args[2]??20))));return {data:rs.slice((page-1)*size,page*size),page,pageSize:size,total:rs.length,totalPages:Math.ceil(rs.length/size)};}
    case 'rapport-exporter-json': return JSON.stringify(args[0]??null,null,Number(args[1]??2));
    case 'rapport-exporter-csv': {const rs=rows(args[0]);if(!rs.length)return '';const keys=[...new Set(rs.flatMap(r=>Object.keys(r)))];const cell=v=>{const s=v==null?'':typeof v==='object'?JSON.stringify(v):String(v);return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};return [keys.map(cell).join(','),...rs.map(r=>keys.map(k=>cell(r[k])).join(','))].join('\r\n');}
    case 'rapport-historique-ajouter': return [...(Array.isArray(args[0])?args[0]:[]),{...(args[1]??{}),horodatage:(args[1]??{}).horodatage??new Date().toISOString()}];
    case 'utilitaire-identifiant': return globalThis.crypto?.randomUUID?.()??`bk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,12)}`;
    case 'utilitaire-attendre': {const ms=Math.max(0,Math.min(60000,Number(args[0]??0)));return {type:'app.wait',milliseconds:ms};}
    case 'utilitaire-condition': return Boolean(args[0]);
    case 'utilitaire-coalesce': return args.find(v=>v!==null&&v!==undefined&&v!=='')??null;
    case 'utilitaire-type': return args[0]===null?'null':Array.isArray(args[0])?'array':typeof args[0];
    case 'utilitaire-json-valide': try{JSON.parse(String(args[0]));return true;}catch{return false;}
    case 'utilitaire-json-lire': try{return JSON.parse(String(args[0]));}catch{throw fail('JSON invalide.');}
    case 'utilitaire-json-ecrire': return JSON.stringify(args[0]??null);
    case 'application-version': return 'BERKIOS-APP-COMMANDS/1.0.0';
    default: throw fail(`La commande « ${command} » n’est pas prise en charge directement dans le navigateur. Utilisez BERKIOS Bridge pour SQL et les fonctions matérielles.`, 'command_unavailable');
  }
}
