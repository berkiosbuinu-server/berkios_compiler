import { generateDartProcedural } from './dart-procedural.mjs';

/** Analyseur/compilateur du sous-ensemble procédural BERKIOS (source issue notamment de VBA).
 * Produit un IR typé, sans exécuter le programme. Les instructions inconnues sont des erreurs bloquantes.
 */
const TYPE_MAP = { String:'text', Long:'integer', Integer:'integer', Double:'decimal', Single:'decimal', Boolean:'boolean', Date:'date', Currency:'decimal', Variant:'dynamic', Object:'object' };
function expr(raw, line, diagnostics) {
  const s = String(raw ?? '').trim();
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return { type: Number.isInteger(Number(s)) ? 'integer' : 'decimal', kind:'literal', value:Number(s), line };
  if (/^(vrai|faux)$/i.test(s)) return { type:'boolean', kind:'literal', value:/^vrai$/i.test(s), line };
  if (/^(vide|rien|null)$/i.test(s)) return { type:'null', kind:'literal', value:null, line };
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return { type:'text', kind:'literal', value:s.slice(1,-1).replace(/""/g,'"'), line };
  const bin = s.match(/^(.+?)\s*(==|!=|<=|>=|=|<|>|\+|-|\*|\/| et | ou )\s*(.+)$/i);
  if (bin) return { type: ['==','!=','=','<','>','<=','>=',' et ',' ou '].includes(bin[2].toLowerCase()) ? 'boolean' : 'dynamic', kind:'binary', operator:bin[2].trim().toLowerCase(), left:expr(bin[1],line,diagnostics), right:expr(bin[3],line,diagnostics), line };
  if (/^[A-Za-z_][\w.]*$/.test(s)) return { type:'dynamic', kind:'reference', name:s, line };
  const fn = s.match(/^([A-Za-z_]\w*)\((.*)\)$/);
  if (fn) return { type:'dynamic', kind:'call', name:fn[1], args:fn[2].trim() ? fn[2].split(',').map(a=>expr(a,line,diagnostics)) : [], line };
  diagnostics.push({severity:'error',code:'BK_PROC_EXPR',line,col:1,message:`Expression procédurale non prise en charge : ${s}`});
  return {type:'invalid',kind:'invalid',source:s,line};
}
export function compileProcedural(source, options = {}) {
  const diagnostics=[]; const lines=String(source).replace(/\r\n?/g,'\n').split('\n');
  const functions=[]; let fn=null; const stack=[];
  const push = node => (stack.length ? stack[stack.length-1].body : fn.body).push(node);
  const err=(line,code,message)=>diagnostics.push({severity:'error',code,line,col:1,message});
  for(let i=0;i<lines.length;i++) {
    const original=lines[i], s=original.trim(), line=i+1;
    if(!s || s.startsWith('#') || /^langue\s+/i.test(s) || s.startsWith('//')) continue;
    let m;
    if((m=s.match(/^fonction\s+([A-Za-z_]\w*)\s*\((.*?)\)(?:\s+#.*)?$/i))) {
      if(fn) err(line,'BK_PROC_NESTED_FUNCTION','Déclaration de fonction imbriquée interdite.');
      fn={name:m[1],params:m[2].split(',').map(x=>x.trim()).filter(Boolean),body:[],line}; functions.push(fn); stack.length=0; continue;
    }
    if(/^fin fonction$/i.test(s)) { if(!fn) err(line,'BK_PROC_END_FUNCTION','fin fonction sans fonction ouverte.'); else if(stack.length) err(line,'BK_PROC_UNCLOSED_BLOCK','Bloc conditionnel ou boucle non fermé avant fin fonction.'); fn=null; stack.length=0; continue; }
    if(!fn) { err(line,'BK_PROC_OUTSIDE_FUNCTION','Instruction en dehors d’une fonction.'); continue; }
    if((m=s.match(/^si\s+(.+)$/i))) { const n={kind:'if',condition:expr(m[1],line,diagnostics),then:[],else:[],line}; push({kind:'block-ref',node:n,branch:'then',line}); stack.push({node:n,body:n.then,kind:'if',line}); continue; }
    if(/^sinon$/i.test(s)) { const top=stack[stack.length-1]; if(!top||top.kind!=='if') err(line,'BK_PROC_ELSE','sinon sans si correspondant.'); else top.body=top.node.else; continue; }
    if((m=s.match(/^sinon_si\s+(.+)$/i))) { const top=stack[stack.length-1]; if(!top||top.kind!=='if') err(line,'BK_PROC_ELSE_IF','sinon_si sans si correspondant.'); else { const nested={kind:'if',condition:expr(m[1],line,diagnostics),then:[],else:[],line}; top.body=top.node.else; top.body.push(nested); stack.push({node:nested,body:nested.then,kind:'if',line}); } continue; }
    if(/^fin si$/i.test(s)) { const top=stack.pop(); if(!top||top.kind!=='if') err(line,'BK_PROC_END_IF','fin si sans si correspondant.'); continue; }
    if((m=s.match(/^pour\s+([A-Za-z_]\w*)\s+de\s+(.+?)\s+à\s+(.+?)(?:\s+pas\s+(.+))?$/i))) { const n={kind:'for',variable:m[1],start:expr(m[2],line,diagnostics),end:expr(m[3],line,diagnostics),step:expr(m[4]||'1',line,diagnostics),body:[],line}; push({kind:'block-ref',node:n,branch:'body',line}); stack.push({node:n,body:n.body,kind:'for',line}); continue; }
    if(/^fin pour$/i.test(s)) { const top=stack.pop(); if(!top||top.kind!=='for') err(line,'BK_PROC_END_FOR','fin pour sans pour correspondant.'); continue; }
    if((m=s.match(/^pendant-que\s+(.+)$/i))) { const n={kind:'while',condition:expr(m[1],line,diagnostics),body:[],line}; push({kind:'block-ref',node:n,branch:'body',line}); stack.push({node:n,body:n.body,kind:'while',line}); continue; }
    if(/^fin pendant-que$/i.test(s)) { const top=stack.pop(); if(!top||top.kind!=='while') err(line,'BK_PROC_END_WHILE','fin pendant-que sans boucle ouverte.'); continue; }
    if(/^repeter$/i.test(s)) { const n={kind:'repeat',body:[],until:null,line}; push({kind:'block-ref',node:n,branch:'body',line}); stack.push({node:n,body:n.body,kind:'repeat',line}); continue; }
    if((m=s.match(/^jusqua\s+(.+)$/i))) { const top=stack.pop(); if(!top||top.kind!=='repeat') err(line,'BK_PROC_UNTIL','jusqua sans repeter correspondant.'); else top.node.until=expr(m[1],line,diagnostics); continue; }
    if((m=s.match(/^soit\s+([A-Za-z_]\w*)\s*=\s*(.*?)\s*(?:#\s*type_source:\s*(\w+))?$/i))) { push({kind:'declare',name:m[1],type:TYPE_MAP[m[3]]||'dynamic',value:expr(m[2],line,diagnostics),line}); continue; }
    if((m=s.match(/^définir\s+([A-Za-z_]\w*)\s*=\s*(.+)$/i)) || (m=s.match(/^definir\s+([A-Za-z_]\w*)\s*=\s*(.+)$/i))) { push({kind:'assign',name:m[1],value:expr(m[2],line,diagnostics),line}); continue; }
    if((m=s.match(/^cellule\s+"([A-Z]{1,3}[1-9]\d*)"\s*=\s*(.+)$/i))) { push({kind:'excel.writeCell',address:m[1].toUpperCase(),value:expr(m[2],line,diagnostics),line}); continue; }
    if((m=s.match(/^cellule_ligne_colonne\s+(\d+)\s*,\s*(\d+)\s*=\s*(.+)$/i))) { push({kind:'excel.writeCellByIndex',row:Number(m[1]),column:Number(m[2]),value:expr(m[3],line,diagnostics),line}); continue; }
    if((m=s.match(/^afficher\s+(.+)$/i))) { push({kind:'ui.message',value:expr(m[1],line,diagnostics),line}); continue; }
    if((m=s.match(/^demander_saisie\((.*)\)$/i))) { push({kind:'ui.input',value:expr(m[1],line,diagnostics),line}); continue; }
    if((m=s.match(/^attendre\((.*)\)$/i))) { push({kind:'runtime.wait',value:expr(m[1],line,diagnostics),line}); continue; }
    if((m=s.match(/^journaliser\s+(.+)$/i))) { push({kind:'log',value:expr(m[1],line,diagnostics),line}); continue; }
    if((m=s.match(/^lire_cellule\s+"([A-Z]{1,3}[1-9]\d*)"$/i))) { push({kind:'excel.readCell',address:m[1].toUpperCase(),line}); continue; }
    if(/^quitter_procedure$/i.test(s)) { push({kind:'return',line}); continue; }
    err(line,'BK_PROC_UNSUPPORTED',`Instruction procédurale non prise en charge : ${s}`);
  }
  if(fn) err(fn.line,'BK_PROC_UNCLOSED_FUNCTION',`La fonction ${fn.name} n’est pas fermée par « fin fonction ».`);
  // Remove parser-only block references while retaining nested AST structure.
  function normalize(nodes){ return nodes.map(n=>{if(n.kind==='block-ref') return {...n.node,[n.branch]:normalize(n.node[n.branch]||[]),...(n.node.body?{body:normalize(n.node.body)}:{})}; if(n.then)n.then=normalize(n.then);if(n.else)n.else=normalize(n.else);if(n.body)n.body=normalize(n.body);return n;}); }
  const program={formatVersion:'0.1',kind:'berkios-procedural',name:options.sourceName||'programme',functions:functions.map(f=>({...f,body:normalize(f.body)})),sourceLanguage:options.sourceLanguage||'berkios',targetLanguage:'berkios-ir'};
  const ok = diagnostics.every(d=>d.severity!=='error');
  let dartFlutter = { generated: false, reason: 'La génération est bloquée par les diagnostics procéduraux.' };
  if (ok) { try { dartFlutter = generateDartProcedural(program, { className: options.className }); } catch (error) { diagnostics.push({severity:'error',code:'BK_DART_GENERATION',line:1,col:1,message:String(error?.message || error)}); } }
  return {ok:diagnostics.every(d=>d.severity!=='error'),program,diagnostics,ast:program,backend:{dartFlutter}};
}
