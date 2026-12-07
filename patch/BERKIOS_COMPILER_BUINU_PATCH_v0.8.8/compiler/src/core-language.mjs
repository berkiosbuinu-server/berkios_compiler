import { executeBrowserSystemCommand } from "../web/system-commands.mjs";
import commandRegistry from "./system-command-registry.json" with { type: "json" };

/** BERKIOS Core: typed, indentation-based language for application/domain logic.
 * Independent from the declarative .bk UI DSL. No eval/Function is used.
 */
const KEYWORDS = new Map([
  ['module','module'], ['modulo','module'], ['moduli','module'], ['type','type'], ['tipo','type'], ['aina','type'], ['class','class'], ['classe','class'], ['clase','class'], ['darasa','class'], ['interface','interface'], ['interfaz','interface'], ['kiolesura','interface'], ['implements','implements'], ['implemente','implements'], ['implementa','implements'], ['inatekeleza','implements'], ['fn','fn'], ['function','fn'], ['fonction','fn'], ['funcion','fn'], ['kazi','fn'],
  ['return','return'], ['retornar','return'], ['retourner','return'], ['rudisha','return'], ['let','let'], ['sea','let'], ['soit','let'], ['acha','let'], ['if','if'], ['si','if'], ['ikiwa','if'],
  ['else','else'], ['sino','else'], ['sinon','else'], ['vinginevyo','else'], ['while','while'], ['tant','while'], ['mientras','while'], ['wakati','while'], ['for','for'], ['para','for'], ['pour','for'], ['kwa','for'], ['in','in'], ['dans','in'], ['en','in'], ['ndani','in'],
  ['try','try'], ['intentar','try'], ['essayer','try'], ['jaribu','try'], ['catch','catch'], ['capturar','catch'], ['capturer','catch'], ['kamata','catch'], ['print','print'], ['mostrar','print'], ['onyesha','print'], ['afficher','print'],
  ['true','true'], ['verdadero','true'], ['vrai','true'], ['kweli','true'], ['false','false'], ['falso','false'], ['faux','false'], ['si kweli','true'], ['and','and'], ['y','and'], ['et','and'], ['na','and'],
  ['or','or'], ['o','or'], ['ou','or'], ['au','or'], ['not','not'], ['no','not'], ['non','not'],
]);
const TYPES = new Set(['Int','Integer','Float','Decimal','Bool','Boolean','Text','String','Void','Any','List','Map','Byte','UInt','Float32','Float64','Duration','Set']);
const LOCAL_TYPES = new Map([['Entier','Int'],['Entero','Int'],['Nambari','Int'],['Nombre','Float'],['Número','Float'],['Numero','Float'],['Desimali','Decimal'],['Décimal','Decimal'],['Decimal','Decimal'],['Booleen','Bool'],['Booléen','Bool'],['Booleano','Bool'],['Kweli','Bool'],['Texte','Text'],['Texto','Text'],['Maandishi','Text'],['Chaine','String'],['Chaîne','String'],['Cadena','String'],['Kamba','String'],['Vide','Void'],['Vacío','Void'],['Vacio','Void'],['Tupu','Void'],['Liste','List'],['Lista','List'],['Orodha','List'],['Dictionnaire','Map'],['Diccionario','Map'],['Ramani','Map'],['Ensemble','Set'],['Conjunto','Set'],['Entiers','List'],['Nombres','List'],['NombresDécimaux','List'],['Lógico','Bool'],['Logique','Bool'],['Caractère','Text'],['Caractere','Text'],['Caracter','Text'],['Herufi','Text']]);

/** Points d'entrée du cycle de vie d'un module d'application : appelés par l'hôte, jamais importés. */
export const LIFECYCLE_FUNCTIONS = new Set(['initialiser','demarrer','démarrer','arreter','arrêter','initialize','start','stop']);
/** API publique d'un module : fonctions marquées « publique » ; sans aucune marque, toutes (hors cycle de vie et fonctions « privée »). */
export function exportedFunctionNames(program, { own = false } = {}) {
  // own : seulement les fonctions écrites dans ce fichier (l'hôte n'expose pas ce qu'un module a importé).
  const fns = (program.functions ?? []).filter(f => !LIFECYCLE_FUNCTIONS.has(f.name) && !(own && f.imported));
  const marked = fns.filter(f => f.visibility === 'public');
  return (marked.length ? marked : fns.filter(f => f.visibility !== 'private')).map(f => f.name);
}
function fail(message, line=1, col=1, code='E_CORE_SYNTAX') { const e = new Error(message); e.code=code; e.line=line; e.col=col; throw e; }
function normalizeType(s) { return LOCAL_TYPES.get(s) ?? s; }
function splitTop(s, delimiter=',') { const out=[]; let start=0, depth=0, quote=null, esc=false; for(let i=0;i<s.length;i++){const c=s[i]; if(quote){if(esc)esc=false;else if(c==='\\')esc=true;else if(c===quote)quote=null;continue;} if(c==='"'||c==="'"){quote=c;continue;} if('([{<'.includes(c))depth++; else if(')]}>'.includes(c))depth--; else if(c===delimiter&&depth===0){out.push(s.slice(start,i).trim());start=i+1;}} out.push(s.slice(start).trim()); return out.filter(Boolean); }
function tokenizeExpr(source, line) {
  const out=[]; let i=0;
  while(i<source.length){const c=source[i]; if(/\s/.test(c)){i++;continue;} if(source.startsWith('//',i)||c==='#')break;
    if(c==='"'||c==="'"){const q=c; let v=''; i++; let closed=false; while(i<source.length){if(source[i]==='\\'){const n=source[i+1]; v+=({n:'\n',t:'\t','"':'"',"'":"'",'\\':'\\'})[n]??n;i+=2;continue;} if(source[i]===q){i++;closed=true;break;}v+=source[i++];} if(!closed)fail('Unterminated string literal',line,i+1);out.push({t:'str',v});continue;}
    const num=/^(?:\d+\.\d+|\d+)/.exec(source.slice(i)); if(num){out.push({t:'num',v:Number(num[0])});i+=num[0].length;continue;}
    const id=/^[\p{L}_][\p{L}\p{N}_]*/u.exec(source.slice(i)); if(id){const raw=id[0];const kw=KEYWORDS.get(raw.toLowerCase());out.push({t:kw??'id',v:raw});i+=raw.length;continue;}
    const op=['==','!=','<=','>=','->','&&','||','+=','-=','*=','/='].find(x=>source.startsWith(x,i)); if(op){out.push({t:'op',v:op});i+=op.length;continue;}
    if('+-*/%=<>!()[]{}.,:'.includes(c)){out.push({t:'op',v:c});i++;continue;}
    fail(`Unexpected character '${c}'`,line,i+1);
  } out.push({t:'eof',v:''});return out;
}
class ExprParser {
  constructor(source,line){this.t=tokenizeExpr(source,line);this.i=0;this.line=line;}
  peek(v){return this.t[this.i].v===v;} take(){return this.t[this.i++];} expect(v){if(!this.peek(v))fail(`Expected '${v}', got '${this.t[this.i].v}'`,this.line);return this.take();}
  parse(){const e=this.expr(0);if(this.t[this.i].t!=='eof')fail(`Unexpected token '${this.t[this.i].v}'`,this.line);return e;}
  expr(min){let t=this.take(), left;
    if(t.t==='num'||t.t==='str')left={k:t.t,v:t.v};
    else if(t.t==='true'||t.t==='false')left={k:'bool',v:t.t==='true'};
    else if(t.t==='id')left={k:'name',n:t.v};
    else if(t.v==='-'||t.v==='!'||t.t==='not')left={k:'unary',op:t.v==='!'||t.t==='not'?'not':t.v,e:this.expr(7)};
    else if(t.v==='('){left=this.expr(0);this.expect(')');}
    else if(t.v==='['){const items=[];if(!this.peek(']')){do{items.push(this.expr(0));if(!this.peek(','))break;this.take();}while(!this.peek(']'));}this.expect(']');left={k:'list',items};}
    else if(t.v==='{'){const entries=[];if(!this.peek('}')){do{const key=this.expr(0);this.expect(':');const value=this.expr(0);entries.push({key,value});if(!this.peek(','))break;this.take();}while(!this.peek('}'));}this.expect('}');left={k:'map',entries};}
    else fail(`Expected expression, got '${t.v}'`,this.line);
    while(true){const n=this.t[this.i]; if(n.v==='('&&9>=min){this.take();const args=[];if(!this.peek(')')){do{args.push(this.expr(0));if(!this.peek(','))break;this.take();}while(!this.peek(')'));}this.expect(')');left={k:'call',callee:left,args};continue;}
      if(n.v==='['&&9>=min){this.take();const index=this.expr(0);this.expect(']');left={k:'index',object:left,index};continue;}
      if(n.v==='.'&&9>=min){this.take();const p=this.take();if(!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(p.v))fail('Expected property name',this.line);left={k:'member',object:left,name:p.v};continue;}
      const op=n.t==='and'||n.t==='or'?n.t:n.v; const prec=({'or':1,'||':1,'and':2,'&&':2,'==':3,'!=':3,'<':4,'<=':4,'>':4,'>=':4,'+':5,'-':5,'*':6,'/':6,'%':6})[op];if(prec===undefined||prec<min)break;this.take();const right=this.expr(prec+1);left={k:'binary',op,left,right};
    }return left;
  }
}
function parseType(s,line){s=s.trim(); if(!s)fail('Missing type',line); const m=/^([\p{L}_][\p{L}\p{N}_]*)(?:\s*<(.+)>)?$/u.exec(s);if(!m)fail(`Invalid type '${s}'`,line);const name=normalizeType(m[1]);return {name,args:m[2]?splitTop(m[2]).map(x=>parseType(x,line)):[]};}
function parseSignature(s,line){const m=/^([\p{L}_][\p{L}\p{N}_]*)(?:\s*<(.+?)>)?\s*\((.*)\)\s*(?:->|:)?\s*(.*?)\s*$/u.exec(s);if(!m)fail('Expected: fn name<T>(param: Type) -> ReturnType',line);const typeParams=m[2]?splitTop(m[2]).map(x=>x.trim()):[];if(typeParams.some(x=>! /^[\p{L}_][\p{L}\p{N}_]*$/u.test(x))||new Set(typeParams).size!==typeParams.length)fail(`Invalid generic parameters for function '${m[1]}'`,line,1,'E_CORE_TYPE');const params=splitTop(m[3]).map(p=>{const x=/^([\p{L}_][\p{L}\p{N}_]*)\s*:\s*(.+)$/u.exec(p);if(!x)fail(`Invalid parameter '${p}'`,line);return {name:x[1],type:parseType(x[2],line)};});return {name:m[1],typeParams,params,returnType:parseType(m[4]||'Void',line)};}
const MEMBER_MODIFIERS = [
  ['visibility','public',/^(?:public|publique|publico|público|umma)\s+/u],
  ['visibility','private',/^(?:private|privé|prive|privée|privee|privado|binafsi)\s+/u],
  ['visibility','protected',/^(?:protected|protégé|protege|protégée|protegee|protegido|ulinzi)\s+/u],
  ['static',true,/^(?:static|statique|estatico|estático|tuli)\s+/u],
  ['abstract',true,/^(?:abstract|abstrait|abstraite|abstracto|abstracta|dhahania)\s+/u],
];
/** Retire les modificateurs de membre (visibilité, static, abstract) placés avant un champ, une méthode, un constructeur ou une propriété. */
function parseMembersModifiers(text,line){const out={text,visibility:null,static:false,abstract:false};
  for(let again=true;again;){again=false;for(const [key,value,re] of MEMBER_MODIFIERS){const mm=re.exec(out.text);if(mm&&out.text.slice(mm[0].length).trim()&&!/^[:=]/.test(out.text.slice(mm[0].length).trim())){if(key==='visibility'&&out[key]&&out[key]!==value)fail('Conflicting visibility modifiers',line,1,'E_CORE_ACCESS');out[key]=value;out.text=out.text.slice(mm[0].length).trim();again=true;}}}
  return out;}
function buildTree(source){const roots=[],stack=[];let prev=0;source.replace(/^\uFEFF/,'').split(/\r?\n/).forEach((raw,idx)=>{const line=idx+1;if(!raw.trim()||/^\s*(\/\/|#)/.test(raw))return;const lead=/^[ \t]*/.exec(raw)[0];if(lead.includes('\t'))fail('Tabs are not allowed; use two spaces',line,1,'E_CORE_INDENT');if(lead.length%2)fail('Indentation must use multiples of two spaces',line,1,'E_CORE_INDENT');const level=lead.length/2;if(level>prev+1)fail('Indentation skips a level',line,1,'E_CORE_INDENT');const node={line,level,text:raw.slice(lead.length).trim(),children:[]};while(stack.length&&stack.at(-1).level>=level)stack.pop();(stack.length?stack.at(-1).node.children:roots).push(node);stack.push({level,node});prev=level;});return roots;}
function parseStatements(nodes){const out=[];for(let i=0;i<nodes.length;i++){const n=nodes[i],s=n.text;let m;
  if((m=/^(?:let|soit|sea|acha)\s+([\p{L}_][\p{L}\p{N}_]*)(?:\s*:\s*(.+?))?\s*=\s*(.+)$/u.exec(s)))out.push({k:'let',name:m[1],type:m[2]?parseType(m[2],n.line):null,e:new ExprParser(m[3],n.line).parse(),line:n.line});
  else if((m=/^([\p{L}_][\p{L}\p{N}_]*)\s*=\s*(.+)$/u.exec(s)))out.push({k:'assign',name:m[1],e:new ExprParser(m[2],n.line).parse(),line:n.line});
  else if((m=/^(?:return|retourner|retornar|rudisha)(?:\s+(.+))?$/u.exec(s)))out.push({k:'return',e:m[1]?new ExprParser(m[1],n.line).parse():null,line:n.line});
  else if((m=/^(?:print|afficher|mostrar|onyesha)\s+(.+)$/u.exec(s)))out.push({k:'print',e:new ExprParser(m[1],n.line).parse(),line:n.line});
  else if((m=/^(?:if|si|ikiwa)\s+(.+)\s*:?$/u.exec(s))){let els=null;if(nodes[i+1]&&/^(?:else|sinon|sino|vinginevyo)\s*:?$/.test(nodes[i+1].text)){els=nodes[i+1];i++;}out.push({k:'if',cond:new ExprParser(m[1],n.line).parse(),then:parseStatements(n.children),else:els?parseStatements(els.children):null,line:n.line});}
  else if((m=/^(?:while|tant\s+que|mientras|wakati)\s+(.+)\s*:?$/u.exec(s)))out.push({k:'while',cond:new ExprParser(m[1],n.line).parse(),body:parseStatements(n.children),line:n.line});
  else if((m=/^(?:for|pour|para|kwa)\s+([\p{L}_][\p{L}\p{N}_]*)\s+(?:in|dans|en|ndani)\s+(.+)\s*:?$/u.exec(s)))out.push({k:'for',name:m[1],iter:new ExprParser(m[2],n.line).parse(),body:parseStatements(n.children),line:n.line});
  else if(/^(?:try|essayer|intentar|jaribu)\s*:?$/.test(s)){const catchNode=nodes[i+1]&&/^(?:catch|capturer|capturar|kamata)(?:\s+([\p{L}_][\p{L}\p{N}_]*))?\s*:?$/u.test(nodes[i+1].text)?nodes[++i]:null;const cm=catchNode&&/^(?:catch|capturer|capturar|kamata)(?:\s+([\p{L}_][\p{L}\p{N}_]*))?/u.exec(catchNode.text);out.push({k:'try',body:parseStatements(n.children),errorName:cm?.[1]??'error',catch:catchNode?parseStatements(catchNode.children):[],line:n.line});}
  else if((m=/^(?:raise|lever|lanzar|inua)\s+(.+)$/u.exec(s)))out.push({k:'raise',e:new ExprParser(m[1],n.line).parse(),line:n.line});
  else if((m=/^([\p{L}_][\p{L}\p{N}_]*)\.([\p{L}_][\p{L}\p{N}_]*)\s*=\s*(.+)$/u.exec(s)))out.push({k:'memberAssign',object:new ExprParser(m[1],n.line).parse(),name:m[2],e:new ExprParser(m[3],n.line).parse(),line:n.line});
  else { try { out.push({k:'expr',e:new ExprParser(s,n.line).parse(),line:n.line}); } catch (e) { if (e.code) throw e; fail(`Unknown statement '${s}'`,n.line,1,'E_CORE_SYNTAX'); } }
 }return out;}
const CORE_LANGUAGE_KEYWORDS = {
  en: new Set(['import','fn','function','let','return','print','if','else','while','for','in','try','catch','raise','type']),
  fr: new Set(['importer','fonction','soit','retourner','afficher','sinon','tant que','pour','dans','essayer','capturer','lever','type']),
  es: new Set(['importar','funcion','función','sea','retornar','mostrar','sino','mientras','para','intentar','capturar','lanzar','tipo']),
  sw: new Set(['agiza','kazi','acha','rudisha','onyesha','vinginevyo','wakati','kwa','ndani','jaribu','kamata','inua','aina']),
};
const CORE_KEYWORD_LANGUAGE = new Map();
for (const [lang, words] of Object.entries(CORE_LANGUAGE_KEYWORDS)) for (const word of words) {
  if (!CORE_KEYWORD_LANGUAGE.has(word)) CORE_KEYWORD_LANGUAGE.set(word, new Set());
  CORE_KEYWORD_LANGUAGE.get(word).add(lang);
}
function enforceCoreLanguage(source, language) {
  if (language == null || language === '') return;
  const lang = String(language).toLowerCase().replace(/^\s+|\s+$/g, '');
  if (!Object.hasOwn(CORE_LANGUAGE_KEYWORDS, lang)) fail(`Unsupported BERKIOS Core language '${language}'. Use en, fr, es, or sw.`, 1, 1, 'E_CORE_LANGUAGE');
  const shared = new Set(['import','importer','importar','agiza','module','modulo','moduli','type','tipo','aina','fn','function','fonction','funcion','kazi','let','sea','soit','acha','return','retornar','retourner','rudisha','print','mostrar','afficher','onyesha','if','si','ikiwa','else','sino','sinon','while','tant','mientras','wakati','for','para','pour','kwa','in','dans','en','ndani','try','intentar','essayer','jaribu','catch','capturar','capturer','kamata','raise','lever','lanzar','inua']);
  const lines = String(source).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim() || /^\s*(?:\/\/|#)/.test(raw)) continue;
    const trimmed = raw.trim();
    // Check only syntactic positions, never identifiers or user-facing strings.
    const first = /^([\p{L}_][\p{L}\p{N}_]*)/u.exec(trimmed)?.[1]?.toLowerCase();
    if (!first || !shared.has(first)) continue;
    const owners = CORE_KEYWORD_LANGUAGE.get(first);
    if (owners && owners.size && !owners.has(lang)) {
      fail(`Keyword '${first}' does not belong to project language '${lang}'.`, i + 1, raw.indexOf(first) + 1, 'E_CORE_LANGUAGE_MISMATCH');
    }
  }
}
export function parseCore(source, options = {}){enforceCoreLanguage(source, options.language);const moduleCache=options._moduleCache??new Map();const roots=buildTree(source),program={module:'main',sourceId:options.filename??null,types:[],interfaces:[],functions:[],importBindings:{},language:options.language ?? null};const mergedModuleIds=new Set();for(const n of roots){let m;if((m=/^(?:module|modulo|moduli)\s+["']?(.+?)["']?$/.exec(n.text))){program.module=m[1];continue;}
  if((m=/^(?:import|importer|importar|agiza)\s+["']([^"']+)["'](?:\s+(?:as|comme|como|kama)\s+([\p{L}_][\p{L}\p{N}_]*))?\s*$/u.exec(n.text))){if(!options.resolveImport)fail(`Import '${m[1]}' requires a module resolver`,n.line,1,'E_CORE_IMPORT_RESOLVER');const stack=options._importStack??[];const resolved=options.resolveImport(m[1],options.filename??null);if(!resolved||typeof resolved.source!=='string')fail(`Cannot resolve import '${m[1]}'`,n.line,1,'E_CORE_IMPORT_NOT_FOUND');const id=resolved.filename??m[1];if(stack.includes(id))fail(`Circular import detected: ${[...stack,id].join(' -> ')}`,n.line,1,'E_CORE_IMPORT_CYCLE');let imported=moduleCache.get(id);if(!imported){imported=parseCore(resolved.source,{...options,_moduleCache:moduleCache,filename:id,_importStack:[...stack,options.filename??'<entry>' ]});moduleCache.set(id,imported);}const alias=m[2]??null;program.imports??=[];program.imports.push({path:m[1],module:imported.module,alias,line:n.line});if(alias){const key=alias.toLocaleLowerCase();if(Object.keys(program.importBindings).some(x=>x.toLocaleLowerCase()===key))fail(`Duplicate import alias '${alias}'`,n.line,1,'E_CORE_IMPORT_ALIAS');program.importBindings[alias]={module:imported.module,functions:exportedFunctionNames(imported),types:imported.types.map(t=>t.name)};}for(const [nestedAlias,binding] of Object.entries(imported.importBindings??{})){if(!program.importBindings[nestedAlias])program.importBindings[nestedAlias]=binding;}if(!mergedModuleIds.has(id)){program.types.push(...imported.types);program.interfaces.push(...(imported.interfaces??[]));program.functions.push(...imported.functions.filter(f=>!LIFECYCLE_FUNCTIONS.has(f.name)).map(f=>({...f,imported:true})));mergedModuleIds.add(id);}continue;}
  if((m=/^(?:interface|interfaz|kiolesura)\s+([\p{L}_][\p{L}\p{N}_]*)\s*:?$/u.exec(n.text))){const fields=[],methods=[];for(const c of n.children){const fm=/^(?:fn|function|fonction|funcion|función|kazi)\s+(.+)$/u.exec(c.text);if(fm){methods.push({...parseSignature(fm[1],c.line),line:c.line,...(c.children.length?{body:parseStatements(c.children),default:true,owner:m[1],visibility:'public'}:{})});continue;}const x=/^([\p{L}_][\p{L}\p{N}_]*)\s*:\s*(.+)$/u.exec(c.text);if(!x)fail(`Invalid interface member '${c.text}'; expected name: Type or fn signature`,c.line,1,'E_CORE_INTERFACE');fields.push({name:x[1],type:parseType(x[2],c.line)});}const names=new Set();for(const f of fields){if(names.has(f.name))fail(`Duplicate interface member '${f.name}'`,n.line,1,'E_CORE_DUP');names.add(f.name);}for(const method of methods){if(names.has(method.name))fail(`Duplicate interface member '${method.name}'`,method.line,1,'E_CORE_DUP');names.add(method.name);}program.interfaces.push({name:m[1],fields,methods,line:n.line});continue;}
  if((m=/^(?:(?<abs1>abstract|abstrait|abstraite|abstracta|abstracto|dhahania)\s+)?(?<kw>type|tipo|aina|class|classe|clase|darasa)\s+(?:(?<abs2>abstract|abstrait|abstraite|abstracta|abstracto|dhahania)\s+(?=[\p{L}_]))?(?<name>[\p{L}_][\p{L}\p{N}_]*)(?:\s*<(?<tp>.+?)>)?(?:\s+(?:extends|etend|hereda|urithi)\s+(?<parent>[\p{L}_][\p{L}\p{N}_]*))?(?:\s+(?:implements|implemente|implementa|inatekeleza)\s+(?<impl>[\p{L}_][\p{L}\p{N}_]*(?:\s*,\s*[\p{L}_][\p{L}\p{N}_]*)*))?\s*:?$/u.exec(n.text))){
    const g=m.groups,isClass=/^(?:class|classe|clase|darasa)$/u.test(g.kw),isAbstract=!!(g.abs1||g.abs2);
    if(isAbstract&&!isClass)fail('Only classes can be abstract',n.line,1,'E_CORE_ABSTRACT');
    const fields=[],statics=[],methods=[],staticMethods=[],props=[];let ctor=null;
    for(const c of n.children){
      const mods=parseMembersModifiers(c.text,c.line);const text=mods.text;
      const ctorM=/^(?:constructor|constructeur|constructor|mjenzi)\s*\(.*\)\s*:?$/u.exec(text);
      const propM=/^(?:property|propriété|propriete|propiedad|mali)\s+([\p{L}_][\p{L}\p{N}_]*)\s*:\s*(.+)$/u.exec(text);
      const fm=/^(?:fn|function|fonction|funcion|función|kazi)\s+(.+)$/u.exec(text);
      if(ctorM||propM||fm||mods.static||mods.abstract||mods.visibility){if(!isClass)fail('Class members (methods, constructors, properties, modifiers) are only allowed in classes',c.line,1,'E_CORE_METHOD');}
      if(ctorM){if(ctor)fail(`Duplicate constructor in '${g.name}'`,c.line,1,'E_CORE_DUP');if(mods.static||mods.abstract)fail('A constructor cannot be static or abstract',c.line,1,'E_CORE_CTOR');
        const sig=parseSignature(text.replace(/:\s*$/,''),c.line);ctor={params:sig.params,body:parseStatements(c.children),visibility:mods.visibility??'public',owner:g.name,line:c.line};continue;}
      if(propM){if(mods.abstract)fail('A property cannot be abstract',c.line,1,'E_CORE_PROPERTY');
        let getter=null,setter=null;
        for(const a of c.children){let am;
          if(/^(?:get|lire|obtener|pata)\s*:?$/u.test(a.text)){if(getter)fail('Duplicate getter',a.line,1,'E_CORE_PROPERTY');getter=parseStatements(a.children);}
          else if((am=/^(?:set|ecrire|écrire|definir|définir|establecer|weka)\s*\(\s*([\p{L}_][\p{L}\p{N}_]*)\s*\)\s*:?$/u.exec(a.text))){if(setter)fail('Duplicate setter',a.line,1,'E_CORE_PROPERTY');setter={param:am[1],body:parseStatements(a.children)};}
          else fail(`Invalid property accessor '${a.text}'; expected get or set(value)`,a.line,1,'E_CORE_PROPERTY');}
        if(!getter&&!setter)fail(`Property '${propM[1]}' needs a get and/or set accessor`,c.line,1,'E_CORE_PROPERTY');
        props.push({name:propM[1],type:parseType(propM[2],c.line),getter,setter,visibility:mods.visibility??'public',owner:g.name,line:c.line,...(mods.static?{static:true}:{})});continue;}
      if(fm){const sig=parseSignature(fm[1],c.line);
        if(mods.abstract){if(c.children.length)fail(`Abstract method '${sig.name}' cannot have a body`,c.line,1,'E_CORE_ABSTRACT');if(mods.static)fail('A method cannot be both static and abstract',c.line,1,'E_CORE_ABSTRACT');
          methods.push({...sig,body:null,abstract:true,visibility:mods.visibility??'public',owner:g.name,line:c.line});continue;}
        const method={...sig,body:parseStatements(c.children),visibility:mods.visibility??'public',owner:g.name,line:c.line};
        if(mods.static){method.static=true;staticMethods.push(method);}else methods.push(method);continue;}
      if(mods.abstract)fail('Only methods can be abstract',c.line,1,'E_CORE_ABSTRACT');
      const x=/^([\p{L}_][\p{L}\p{N}_]*)\s*:\s*([^=]+?)\s*(?:=\s*(.+))?$/u.exec(text);
      if(!x)fail(`Invalid field or method '${c.text}'`,c.line,1,'E_CORE_TYPE');
      const field={name:x[1],type:parseType(x[2],c.line),visibility:mods.visibility??'public',owner:g.name,line:c.line};
      if(x[3])field.default=new ExprParser(x[3],c.line).parse();
      if(mods.static){field.static=true;if(!field.default)fail(`Static field '${field.name}' needs an initial value`,c.line,1,'E_CORE_STATIC');statics.push(field);}else fields.push(field);
    }
    const typeParams=g.tp?splitTop(g.tp).map(x=>x.trim()):[];
    if(typeParams.some(x=>! /^[\p{L}_][\p{L}\p{N}_]*$/u.test(x))||new Set(typeParams).size!==typeParams.length)fail(`Invalid generic parameters for type '${g.name}'`,n.line,1,'E_CORE_TYPE');
    const methodNames=new Set();
    for(const method of [...methods,...staticMethods]){if(methodNames.has(method.name))fail(`Duplicate method '${method.name}'`,method.line,1,'E_CORE_DUP');methodNames.add(method.name);}
    const dataNames=new Set();
    for(const member of [...fields,...statics,...props]){if(dataNames.has(member.name)||methodNames.has(member.name))fail(`Duplicate member '${member.name}' in '${g.name}'`,member.line??n.line,1,'E_CORE_DUP');dataNames.add(member.name);}
    program.types.push({name:g.name,typeParams,fields,statics,methods,staticMethods,props,ctor,abstract:isAbstract,kind:isClass?'class':'type',parent:g.parent??null,implements:g.impl?splitTop(g.impl).map(x=>x.trim()):[],line:n.line});
    continue;
  }
  if((m=/^(?:(public|publique|publico|pública|umma|private|privee|privée|prive|privé|privado|privada|binafsi)\s+)?(?:fn|function|fonction|funcion|función|kazi)\s+(.+)$/u.exec(n.text))){const sig=parseSignature(m[2],n.line);const stmts=parseStatements(n.children);const visibility=m[1]?(/^(?:public|publique|publico|pública|umma)$/u.test(m[1])?'public':'private'):null;program.functions.push({...sig,body:stmts,line:n.line,...(visibility?{visibility}:{})});continue;}
  fail(`Unknown top-level declaration '${n.text}'`,n.line,1,'E_CORE_SYNTAX');}
  const names=new Set();for(const f of program.functions){if(names.has(f.name))fail(`Duplicate function '${f.name}'`,f.line,1,'E_CORE_DUP');names.add(f.name);}const typeNames=new Set();for(const t of program.types){if(typeNames.has(t.name))fail(`Duplicate type '${t.name}'`,t.line,1,'E_CORE_DUP');typeNames.add(t.name);const fs=new Set();for(const f of t.fields){if(fs.has(f.name))fail(`Duplicate field '${f.name}'`,t.line,1,'E_CORE_DUP');fs.add(f.name);}}
  return program;}
function typeName(t){return t?`${t.name}${t.args?.length?`<${t.args.map(typeName).join(', ')}>`:''}`:'Any';}
function findField(decl,name,types,seen=new Set()){if(!decl||seen.has(decl.name))return null;seen.add(decl.name);const own=decl.fields.find(f=>f.name===name);if(own)return own;return decl.parent?findField(types.get(decl.parent),name,types,seen):null;}
function findMethod(decl,name,types,seen=new Set()){if(!decl||seen.has(decl.name))return null;seen.add(decl.name);const own=(decl.methods??[]).find(m=>m.name===name);if(own)return own;return decl.parent?findMethod(types.get(decl.parent),name,types,seen):null;}
function allFields(decl,types,seen=new Set()){if(!decl||seen.has(decl.name))return [];seen.add(decl.name);return [...(decl.parent?allFields(types.get(decl.parent),types,seen):[]),...decl.fields];}
let ACTIVE_TYPES=null,ACTIVE_IFACES=null;
const NAME_ARGS=/^([\p{L}_][\p{L}\p{N}_]*)(?:<(.+)>)?$/u;
function ancestors(name,types){const out=[],seen=new Set();let cur=types.get(name);while(cur&&cur.parent&&!seen.has(cur.parent)){seen.add(cur.parent);out.push(cur.parent);cur=types.get(cur.parent);}return out;}
function implementsIface(name,iface,types){for(const n of [name,...ancestors(name,types)]){if((types.get(n)?.implements??[]).includes(iface))return true;}return false;}
/** Paramètres du constructeur : constructeur déclaré, sinon ceux du parent puis les champs sans valeur par défaut. */
function ctorParamList(decl,types,seen=new Set()){if(!decl||seen.has(decl.name))return [];seen.add(decl.name);if(decl.ctor)return decl.ctor.params;return [...(decl.parent?ctorParamList(types.get(decl.parent),types,seen):[]),...decl.fields.filter(f=>!f.default)];}
function findProp(decl,name,types,seen=new Set()){if(!decl||seen.has(decl.name))return null;seen.add(decl.name);const own=(decl.props??[]).find(x=>x.name===name&&!x.static);if(own)return own;return decl.parent?findProp(types.get(decl.parent),name,types,seen):null;}
/** Propriété statique (« static property total: Int »), recherchée dans la classe puis ses parents. */
function findStaticProp(decl,name,types,seen=new Set()){if(!decl||seen.has(decl.name))return null;seen.add(decl.name);const own=(decl.props??[]).find(x=>x.name===name&&x.static);if(own)return own;return decl.parent?findStaticProp(types.get(decl.parent),name,types,seen):null;}
/** Méthode par défaut d'une interface implémentée par la classe (ou l'un de ses parents) : la classe et ses parents ont priorité. */
function findDefaultMethod(decl,name,types,interfaces,seen=new Set()){if(!decl||seen.has(decl.name))return null;seen.add(decl.name);for(const iname of (decl.implements??[])){const m=(interfaces?.get(iname)?.methods??[]).find(x=>x.name===name&&x.body);if(m)return m;}return decl.parent?findDefaultMethod(types.get(decl.parent),name,types,interfaces,seen):null;}
function findStaticField(decl,name,types,seen=new Set()){if(!decl||seen.has(decl.name))return null;seen.add(decl.name);const own=(decl.statics??[]).find(x=>x.name===name);if(own)return own;return decl.parent?findStaticField(types.get(decl.parent),name,types,seen):null;}
function findStaticMethod(decl,name,types,seen=new Set()){if(!decl||seen.has(decl.name))return null;seen.add(decl.name);const own=(decl.staticMethods??[]).find(x=>x.name===name);if(own)return own;return decl.parent?findStaticMethod(types.get(decl.parent),name,types,seen):null;}
/** Contrôle de visibilité : private = même classe, protected = classe ou sous-classe. */
function checkAccess(member,env,types,line,what){const v=member.visibility;if(!v||v==='public')return;const ctx=env.get('%class')??null;const owner=member.owner;
  if(v==='private'&&ctx!==owner)fail(`${what} '${member.name??owner}' is private to '${owner}'`,line,1,'E_CORE_ACCESS');
  if(v==='protected'&&!(ctx&&(ctx===owner||ancestors(ctx,types).includes(owner))))fail(`${what} '${member.name??owner}' is protected in '${owner}'`,line,1,'E_CORE_ACCESS');}
/** Type commun d'éléments de liste : le type lui-même, sinon l'ancêtre ou l'interface commune, sinon Any. */
function commonType(ts){if(!ts.length)return 'Any';if(ts.every(t=>t===ts[0]))return ts[0];
  const first=NAME_ARGS.exec(ts[0]);if(ACTIVE_TYPES&&first&&ACTIVE_TYPES.has(first[1])){const cands=[ts[0],...ancestors(first[1],ACTIVE_TYPES)];
    for(const n of [first[1],...ancestors(first[1],ACTIVE_TYPES)])for(const i of (ACTIVE_TYPES.get(n)?.implements??[]))cands.push(i);
    for(const c of cands)if(ts.every(t=>compatible(t,c)))return c;}
  return ts.every(t=>compatible(t,ts[0]))?ts[0]:'Any';}
function compatible(actual,wanted){if(actual===wanted||actual==='Any'||wanted==='Any')return true;const ga=/^([\p{L}_][\p{L}\p{N}_]*)<(.+)>$/u.exec(actual),gw=/^([\p{L}_][\p{L}\p{N}_]*)<(.+)>$/u.exec(wanted);if(ga&&gw&&ga[1]===gw[1]){const aa=splitTop(ga[2]),ww=splitTop(gw[2]);return aa.length===ww.length&&aa.every((x,i)=>compatible(x,ww[i]));}if(['Int','Float','Decimal'].includes(actual)&&['Int','Float','Decimal'].includes(wanted))return true;const a=/^(List|Map)<(.+)>$/.exec(actual),w=/^(List|Map)<(.+)>$/.exec(wanted);if(a&&w&&a[1]===w[1]){const aa=splitTop(a[2]),ww=splitTop(w[2]);return aa.length===ww.length&&aa.every((x,i)=>compatible(x,ww[i]));}
  if(ACTIVE_TYPES){const ba=NAME_ARGS.exec(actual),bw=NAME_ARGS.exec(wanted);
    if(ba&&bw&&ba[1]!==bw[1]&&ACTIVE_TYPES.has(ba[1])){
      if(ACTIVE_IFACES?.has(bw[1]))return implementsIface(ba[1],bw[1],ACTIVE_TYPES);
      if(ancestors(ba[1],ACTIVE_TYPES).includes(bw[1])){if(!bw[2]||!ba[2])return true;const aa=splitTop(ba[2]),ww=splitTop(bw[2]);return aa.every((x,i)=>compatible(x,ww[i]??'Any'));}}}
  return false;}
const SYSTEM_COMMANDS = new Map((commandRegistry.commands ?? []).map((command) => [command.id, command]));
const SYSTEM_COMMAND_NAMES = new Set([...SYSTEM_COMMANDS.keys()].map((id) => id.replace(/-/g, "_")));
function normalizeCommandArgument(value) {
  if (value instanceof Map) return Object.fromEntries([...value.entries()].map(([k, v]) => [String(k), normalizeCommandArgument(v)]));
  if (Array.isArray(value)) return value.map(normalizeCommandArgument);
  if (value && typeof value === "object" && !(value instanceof Date)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalizeCommandArgument(v)]));
  return value;
}
export function isSystemCommandFunction(name) {
  return name === "commande" || name === "commande_systeme" || name === "system_command" || SYSTEM_COMMAND_NAMES.has(name);
}
function infer(e,env,functions,line){switch(e.k){case'num':return Number.isInteger(e.v)?'Int':'Float';case'str':return'Text';case'bool':return'Bool';case'list':{const ts=e.items.map(x=>infer(x,env,functions,line));return`List<${commonType(ts)}>`;}case'map':return`Map<${e.entries[0]?infer(e.entries[0].key,env,functions,line):'Any'}, ${e.entries[0]?infer(e.entries[0].value,env,functions,line):'Any'}>`;case'name':if(!env.has(e.n))fail(`Unknown variable '${e.n}'`,line,1,'E_CORE_NAME');return env.get(e.n);case'unary':return e.op==='-'?infer(e.e,env,functions,line):'Bool';case'binary':{const a=infer(e.left,env,functions,line),b=infer(e.right,env,functions,line);if(['==','!=','<','<=','>','>=','and','or','&&','||'].includes(e.op))return'Bool';if(e.op==='+'&&(a==='Text'||b==='Text'))return'Text';if(!['Int','Float','Decimal','Any'].includes(a)||!['Int','Float','Decimal','Any'].includes(b))fail(`Operator '${e.op}' is not defined for ${a} and ${b}`,line,1,'E_CORE_TYPE');return a==='Float'||b==='Float'?'Float':'Int';}case'index':{const t=infer(e.object,env,functions,line);infer(e.index,env,functions,line);return t.startsWith('List<')?t.slice(5,-1):'Any';}case'member':{
  if(e.object.k==='name'&&!env.has(e.object.n)&&functions.types?.has(e.object.n)){const sd=functions.types.get(e.object.n);const sf=findStaticField(sd,e.name,functions.types);if(!sf){const sp=findStaticProp(sd,e.name,functions.types);if(sp){if(!sp.getter)fail(`Property '${e.name}' is write-only`,line,1,'E_CORE_PROPERTY');checkAccess(sp,env,functions.types,line,'Property');return typeName(sp.type);}fail(`Class '${sd.name}' has no static field '${e.name}'`,line,1,'E_CORE_STATIC');}checkAccess(sf,env,functions.types,line,'Static field');return typeName(sf.type);}
  const ot=infer(e.object,env,functions,line);const m=/^([\p{L}_][\p{L}\p{N}_]*)(?:<(.+)>)?$/u.exec(ot);const decl=m&&functions.types?.get(m[1]);if(decl){const subst=new Map((decl.typeParams??[]).map((x,i)=>[x,splitTop(m[2]??'')[i]??'Any']));const field=findField(decl,e.name,functions.types);if(!field){const prop=findProp(decl,e.name,functions.types);if(prop){if(!prop.getter)fail(`Property '${e.name}' is write-only`,line,1,'E_CORE_PROPERTY');checkAccess(prop,env,functions.types,line,'Property');return typeName(prop.type);}}if(!field)fail(`Type '${decl.name}' has no field '${e.name}'`,line,1,'E_CORE_TYPE');checkAccess(field,env,functions.types,line,'Field');const tn=t=>subst.has(t.name)&&!t.args.length?subst.get(t.name):`${t.name}${t.args?.length?`<${t.args.map(tn).join(', ')}>`:''}`;return tn(field.type);}const iface=m&&functions.interfaces?.get(m[1]);if(iface){const f=iface.fields.find(x=>x.name===e.name);if(!f)fail(`Interface '${iface.name}' has no field '${e.name}'`,line,1,'E_CORE_TYPE');return typeName(f.type);}return'Any';}case'call':{if(e.callee.k==='member'){const namespace=e.callee.object?.k==='name'?e.callee.object.n.toLocaleLowerCase():'';const importedFns=functions.modules?.get(namespace);if(importedFns){const fn=importedFns.get(e.callee.name);if(!fn)fail(`Module '${e.callee.object.n}' has no exported function '${e.callee.name}'`,line,1,'E_CORE_MODULE_SYMBOL');if(e.args.length!==fn.params.length)fail(`Function '${namespace}.${fn.name}' expects ${fn.params.length} argument(s), got ${e.args.length}`,line,1,'E_CORE_CALL');e.args.forEach((a,i)=>{const actual=infer(a,env,functions,line),want=typeName(fn.params[i].type);if(!compatible(actual,want))fail(`Argument '${fn.params[i].name}' expects ${want}, got ${actual}`,line,1,'E_CORE_TYPE');});return typeName(fn.returnType);}if(['systeme','system','sistema','mfumo'].includes(namespace)){const method=e.callee.name.toLocaleLowerCase();if(e.args.length!==0)fail(`System information method '${e.callee.name}' expects no arguments`,line,1,'E_CORE_CALL');const known=['nom','name','nombre','jina','version','versión','versioni','architecture','architecturecpu','arquitectura','usanifu','utilisateur','user','usuario','mtumiaji','processeurs','processors','procesadores','wasindikaji','memoire','mémoire','memory','memoria','kumbukumbu','uptime','dureefonctionnement','tiempoactivo','muda','dateheure','datetime','fechahora','tarehesaa','temporaire','temporary','temporal','yamuda'];if(!known.includes(method))fail(`Unknown system information method '${e.callee.name}'`,line,1,'E_CORE_METHOD');return ['memoire','mémoire','memory','memoria','kumbukumbu'].includes(method)?'Map<Text, Int>':'Text';}if(e.callee.object?.k==='name'&&!env.has(e.callee.object.n)&&functions.types?.has(e.callee.object.n)){const sd=functions.types.get(e.callee.object.n);const sm=findStaticMethod(sd,e.callee.name,functions.types);
if(!sm)fail(`Class '${sd.name}' has no static method '${e.callee.name}'`,line,1,'E_CORE_STATIC');checkAccess(sm,env,functions.types,line,'Static method');
if(e.args.length!==sm.params.length)fail(`Method '${sm.name}' expects ${sm.params.length} argument(s), got ${e.args.length}`,line,1,'E_CORE_CALL');
e.args.forEach((a,i)=>{const actual=infer(a,env,functions,line),want=typeName(sm.params[i].type);if(!compatible(actual,want))fail(`Argument '${sm.params[i].name}' expects ${want}, got ${actual}`,line,1,'E_CORE_TYPE');});
return typeName(sm.returnType);}
const receiverType=infer(e.callee.object,env,functions,line);const tm=/^([\p{L}_][\p{L}\p{N}_]*)(?:<(.+)>)?$/u.exec(receiverType);const decl=tm&&functions.types?.get(tm[1]);const ifaceDecl=!decl&&tm&&functions.interfaces?.get(tm[1]);const method=decl?(findMethod(decl,e.callee.name,functions.types)??findDefaultMethod(decl,e.callee.name,functions.types,functions.interfaces)):ifaceDecl?(ifaceDecl.methods??[]).find(x=>x.name===e.callee.name):null;if(!method)fail(`Type '${tm?.[1]??receiverType}' has no method '${e.callee.name}'`,line,1,'E_CORE_METHOD');checkAccess(method,env,functions.types,line,'Method');if(method.abstract&&e.callee.object?.k==='name'&&e.callee.object.n==='super')fail(`Cannot call abstract method '${method.name}' through super`,line,1,'E_CORE_ABSTRACT');if(e.args.length!==method.params.length)fail(`Method '${method.name}' expects ${method.params.length} argument(s), got ${e.args.length}`,line,1,'E_CORE_CALL');e.args.forEach((a,i)=>{const actual=infer(a,env,functions,line),want=typeName(method.params[i].type);if(!compatible(actual,want))fail(`Argument '${method.params[i].name}' expects ${want}, got ${actual}`,line,1,'E_CORE_TYPE');});return typeName(method.returnType);}if(e.callee.k!=='name')fail('Only named functions and instance methods can be called',line,1,'E_CORE_CALL');if(e.callee.n==='super'&&!functions.has('super')){if(!env.get('%ctor'))fail("super(...) is only allowed as the first statement of a constructor",line,1,'E_CORE_CTOR');
const sp=functions.types.get(env.get('super'));const plist=ctorParamList(sp,functions.types);
if(e.args.length!==plist.length)fail(`super(...) expects ${plist.length} argument(s), got ${e.args.length}`,line,1,'E_CORE_CALL');
e.args.forEach((a,i)=>{const actual=infer(a,env,functions,line),want=typeName(plist[i].type);if(!compatible(actual,want))fail(`super argument '${plist[i].name}' expects ${want}, got ${actual}`,line,1,'E_CORE_TYPE');});return'Void';}
const fn=functions.get(e.callee.n);
if(!fn){const decl=functions.types?.get(e.callee.n);if(decl){if(decl.abstract)fail(`Cannot instantiate abstract class '${decl.name}'`,line,1,'E_CORE_ABSTRACT');
if(decl.ctor)checkAccess({...decl.ctor,name:'constructor'},env,functions.types,line,'Constructor');
const ctorFields=ctorParamList(decl,functions.types);if(e.args.length!==ctorFields.length)fail(`Constructor '${decl.name}' expects ${ctorFields.length} argument(s), got ${e.args.length}`,line,1,'E_CORE_CALL');const subst=new Map();ctorFields.forEach((field,i)=>{const actual=infer(e.args[i],env,functions,line);if(decl.typeParams?.includes(field.type.name)&&!field.type.args.length){const prior=subst.get(field.type.name);if(prior&&!compatible(actual,prior))fail(`Generic parameter '${field.type.name}' has incompatible values ${prior} and ${actual}`,line,1,'E_CORE_TYPE');subst.set(field.type.name,actual);}});const substitute=t=>subst.has(t.name)&&!t.args.length?subst.get(t.name):`${t.name}${t.args?.length?`<${t.args.map(substitute).join(', ')}>`:''}`;ctorFields.forEach((field,i)=>{const want=substitute(field.type),actual=infer(e.args[i],env,functions,line);if(!compatible(actual,want))fail(`Field '${field.name}' expects ${want}, got ${actual}`,line,1,'E_CORE_TYPE');});const typeArgs=(decl.typeParams??[]).map(x=>subst.get(x)??'Any');return `${decl.name}${typeArgs.length?`<${typeArgs.join(', ')}>`:''}`;}if(['len','longueur','longitud','urefu','abs','min','max','sum','somme','suma','jumlisha','additionner','addition','ajouter','addieren','sumar','ongeza','soustraire','restar','toa','multiplier','multiplicar','kuzidisha','multiply','diviser','dividir','gawanya','divide','modulo','reste','resta'].includes(e.callee.n))return ['len','longueur','longitud','urefu'].includes(e.callee.n)?'Int':['sum','somme','suma','jumlisha'].includes(e.callee.n)?'Float':'Float';if(isSystemCommandFunction(e.callee.n)){if(['commande','commande_systeme','system_command'].includes(e.callee.n)){if(e.args.length<1)fail(`Function '${e.callee.n}' expects a command identifier`,line,1,'E_CORE_CALL');if(e.args[0]?.k==='str'&&!SYSTEM_COMMANDS.has(e.args[0].v))fail(`Unknown system command '${e.args[0].v}'`,line,1,'E_CORE_CALL');}else if(!SYSTEM_COMMANDS.has(e.callee.n.replace(/_/g,'-')))fail(`Unknown system command '${e.callee.n}'`,line,1,'E_CORE_CALL');return 'Any';}fail(`Unknown function '${e.callee.n}'`,line,1,'E_CORE_CALL');}if(e.args.length!==fn.params.length)fail(`Function '${fn.name}' expects ${fn.params.length} argument(s), got ${e.args.length}`,line,1,'E_CORE_CALL');const genericSubst=new Map();const unify=(declared,actual)=>{if((fn.typeParams??[]).includes(declared.name)&&!declared.args.length){const prior=genericSubst.get(declared.name);if(prior&&!compatible(actual,prior))fail(`Generic parameter '${declared.name}' expects consistent types, got ${prior} and ${actual}`,line,1,'E_CORE_TYPE');genericSubst.set(declared.name,actual);return;}if(declared.args.length){const am=/^([\p{L}_][\p{L}\p{N}_]*)<(.+)>$/u.exec(actual);if(am&&am[1]===declared.name){const actualArgs=splitTop(am[2]);declared.args.forEach((arg,i)=>unify(arg,actualArgs[i]??'Any'));}}};e.args.forEach((a,i)=>{const at=infer(a,env,functions,line),want=typeName(fn.params[i].type);unify(fn.params[i].type,at);const substituted=(t)=>genericSubst.has(t.name)&&!t.args.length?genericSubst.get(t.name):`${t.name}${t.args?.length?`<${t.args.map(substituted).join(', ')}>`:''}`;const expected=substituted(fn.params[i].type);if(!compatible(at,expected)&&!expected.endsWith('<Any>'))fail(`Argument '${fn.params[i].name}' expects ${expected}, got ${at}`,line,1,'E_CORE_TYPE');});const ret=(t)=>genericSubst.has(t.name)&&!t.args.length?genericSubst.get(t.name):`${t.name}${t.args?.length?`<${t.args.map(ret).join(', ')}>`:''}`;return ret(fn.returnType);}default:return'Any';}}
function checkBlock(stmts,env,functions,returnType){for(const s of stmts){switch(s.k){case'let':{const t=infer(s.e,env,functions,s.line),want=s.type?typeName(s.type):t;if(s.type&&!compatible(t,want))fail(`Variable '${s.name}' expects ${want}, got ${t}`,s.line,1,'E_CORE_TYPE');env.set(s.name,want);break;}case'assign':if(!env.has(s.name))fail(`Cannot assign undeclared variable '${s.name}'`,s.line,1,'E_CORE_NAME');{const t=infer(s.e,env,functions,s.line),want=env.get(s.name);if(!compatible(t,want))fail(`Assignment expects ${want}, got ${t}`,s.line,1,'E_CORE_TYPE');}break;case'print':infer(s.e,env,functions,s.line);break;case'expr':infer(s.e,env,functions,s.line);break;case'memberAssign':{
  if(s.object.k==='name'&&!env.has(s.object.n)&&functions.types?.has(s.object.n)){const sd=functions.types.get(s.object.n),sf=findStaticField(sd,s.name,functions.types);if(!sf){const sp=findStaticProp(sd,s.name,functions.types);if(!sp)fail(`Class '${sd.name}' has no static field '${s.name}'`,s.line,1,'E_CORE_STATIC');if(!sp.setter)fail(`Property '${s.name}' is read-only`,s.line,1,'E_CORE_PROPERTY');checkAccess(sp,env,functions.types,s.line,'Property');const ap=infer(s.e,env,functions,s.line);if(!compatible(ap,typeName(sp.type)))fail(`Property '${s.name}' expects ${typeName(sp.type)}, got ${ap}`,s.line,1,'E_CORE_TYPE');break;}checkAccess(sf,env,functions.types,s.line,'Static field');
    const actual=infer(s.e,env,functions,s.line);if(!compatible(actual,typeName(sf.type)))fail(`Static field '${s.name}' expects ${typeName(sf.type)}, got ${actual}`,s.line,1,'E_CORE_TYPE');break;}
  const ot=infer(s.object,env,functions,s.line),tm=/^([\p{L}_][\p{L}\p{N}_]*)(?:<(.+)>)?$/u.exec(ot),decl=tm&&functions.types?.get(tm[1]),field=decl&&findField(decl,s.name,functions.types);
if(!field&&decl){const prop=findProp(decl,s.name,functions.types);if(prop){if(!prop.setter)fail(`Property '${s.name}' is read-only`,s.line,1,'E_CORE_PROPERTY');checkAccess(prop,env,functions.types,s.line,'Property');const a2=infer(s.e,env,functions,s.line);if(!compatible(a2,typeName(prop.type)))fail(`Property '${s.name}' expects ${typeName(prop.type)}, got ${a2}`,s.line,1,'E_CORE_TYPE');break;}}
if(!field)fail(`Type '${tm?.[1]??ot}' has no field '${s.name}'`,s.line,1,'E_CORE_TYPE');checkAccess(field,env,functions.types,s.line,'Field');const actual=infer(s.e,env,functions,s.line);if(!compatible(actual,typeName(field.type)))fail(`Field '${s.name}' expects ${typeName(field.type)}, got ${actual}`,s.line,1,'E_CORE_TYPE');break;}case'return':{const t=s.e?infer(s.e,env,functions,s.line):'Void';if(returnType&&!compatible(t,returnType))fail(`Return expects ${returnType}, got ${t}`,s.line,1,'E_CORE_TYPE');break;}case'if':if(infer(s.cond,env,functions,s.line)!=='Bool')fail('if condition must be Bool',s.line,1,'E_CORE_TYPE');checkBlock(s.then,new Map(env),functions,returnType);if(s.else)checkBlock(s.else,new Map(env),functions,returnType);break;case'while':if(infer(s.cond,env,functions,s.line)!=='Bool')fail('while condition must be Bool',s.line,1,'E_CORE_TYPE');checkBlock(s.body,new Map(env),functions,returnType);break;case'for':{const t=infer(s.iter,env,functions,s.line);const item=t.startsWith('List<')?t.slice(5,-1):'Any';const local=new Map(env);local.set(s.name,item);checkBlock(s.body,local,functions,returnType);break;}case'try':checkBlock(s.body,new Map(env),functions,returnType);{const local=new Map(env);local.set(s.errorName,'Text');checkBlock(s.catch,local,functions,returnType);}break;case'raise':infer(s.e,env,functions,s.line);break;}}}
export function checkCore(program){try{return checkCoreImpl(program);}finally{ACTIVE_TYPES=null;ACTIVE_IFACES=null;}}
function checkCoreImpl(program){
  const fns=new Map(program.functions.map(f=>[f.name,f]));
  fns.types=new Map(program.types.map(t=>[t.name,t]));
  fns.modules=new Map(Object.entries(program.importBindings??{}).map(([alias,binding])=>[alias.toLocaleLowerCase(),new Map((binding.functions??[]).map(name=>[name,fns.get(name)]).filter(([,fn])=>fn))]));
  const interfaces=new Map((program.interfaces??[]).map(i=>[i.name,i]));
  fns.interfaces=interfaces;
  ACTIVE_TYPES=fns.types;ACTIVE_IFACES=new Set(interfaces.keys());
  const declared=new Set([...program.types.map(t=>t.name),...interfaces.keys()]);
  for(const t of program.types){if(t.parent){if(t.kind!=='class')fail(`Only classes can extend another type ('${t.name}')`,t.line,1,'E_CORE_INHERITANCE');
    const parent=fns.types.get(t.parent);if(!parent||parent.kind!=='class')fail(`Class '${t.name}' extends unknown class '${t.parent}'`,t.line,1,'E_CORE_INHERITANCE');
    if((t.typeParams??[]).length!==(parent.typeParams??[]).length)fail(`Class '${t.name}' must use the same number of generic parameters as parent '${t.parent}'`,t.line,1,'E_CORE_INHERITANCE');}}
  for(const t of program.types){const seen=new Set([t.name]);let cur=t;
    while(cur.parent){if(seen.has(cur.parent))fail(`Inheritance cycle detected at '${cur.parent}'`,t.line,1,'E_CORE_INHERITANCE');seen.add(cur.parent);cur=fns.types.get(cur.parent);if(!cur)break;}
    if(t.parent){const parent=fns.types.get(t.parent);
      for(const field of t.fields){if(findField(parent,field.name,fns.types))fail(`Field '${field.name}' in '${t.name}' conflicts with inherited field`,t.line,1,'E_CORE_INHERITANCE');}
      for(const method of (t.methods??[])){const inherited=findMethod(parent,method.name,fns.types);
        if(inherited){if(method.params.length!==inherited.params.length||method.params.some((p,k)=>typeName(p.type)!==typeName(inherited.params[k].type))||typeName(method.returnType)!==typeName(inherited.returnType))fail(`Override '${t.name}.${method.name}' must match the inherited signature`,method.line,1,'E_CORE_OVERRIDE');}}}}
  const checkType=(t,line,allowedParams=new Set())=>{if(allowedParams.has(t.name)&&!t.args.length)return;
    if(!TYPES.has(t.name)&&!declared.has(t.name))fail(`Unknown type '${t.name}'`,line,1,'E_CORE_TYPE');
    const decl=program.types.find(x=>x.name===t.name);const expected=t.name==='List'?1:t.name==='Map'?2:decl?.typeParams?.length??0;
    if(t.args.length!==expected)fail(`Type '${t.name}' expects ${expected} type argument(s), got ${t.args.length}`,line,1,'E_CORE_TYPE');
    for(const a of t.args)checkType(a,line,allowedParams);};
  for(const i of (program.interfaces??[])){for(const field of i.fields)checkType(field.type,i.line);
    for(const method of (i.methods??[])){for(const p of method.params)checkType(p.type,method.line);checkType(method.returnType,method.line);
      if(method.body){const denv=new Map([['%class',i.name],['self',i.name],['this',i.name],...method.params.map(p=>[p.name,typeName(p.type)])]);checkBlock(method.body,denv,fns,typeName(method.returnType));if(method.returnType.name!=='Void'&&!method.body.some(st=>st.k==='return'))fail(`Method '${method.name}' must return ${typeName(method.returnType)}`,method.line,1,'E_CORE_RETURN');}}}
  /** Corps d'une méthode/constructeur/accesseur : environnement typé (self, super, classe courante) puis vérification. */
  const classEnv=(t,extra=[],withSelf=true)=>new Map([['%class',t.name],...(withSelf?[['self',t.name],['this',t.name]]:[]),...(t.parent&&withSelf?[['super',t.parent]]:[]),...extra]);
  for(const t of program.types){const params=new Set(t.typeParams??[]);
    for(const field of [...t.fields,...(t.statics??[])])checkType(field.type,field.line??t.line,params);
    for(const prop of (t.props??[]))checkType(prop.type,prop.line,params);
    // Valeurs par défaut des champs (instance et statiques) : évaluées sans self.
    for(const field of [...t.fields,...(t.statics??[])])if(field.default){const actual=infer(field.default,classEnv(t,[],false),fns,field.line??t.line);if(!compatible(actual,typeName(field.type)))fail(`Field '${field.name}' default expects ${typeName(field.type)}, got ${actual}`,field.line??t.line,1,'E_CORE_TYPE');}
    // Classes abstraites : une classe concrète doit implémenter toutes les méthodes abstraites héritées.
    for(const m of (t.methods??[]))if(m.abstract&&!t.abstract)fail(`Abstract method '${m.name}' is only allowed in an abstract class ('${t.name}')`,m.line,1,'E_CORE_ABSTRACT');
    if(t.kind==='class'&&!t.abstract){const chain=[t,...ancestors(t.name,fns.types).map(n=>fns.types.get(n)).filter(Boolean)];
      for(const holder of chain)for(const am of (holder.methods??[]).filter(x=>x.abstract)){const impl=findMethod(t,am.name,fns.types);if(!impl||impl.abstract)fail(`Class '${t.name}' must implement abstract method '${am.name}' of '${holder.name}'`,t.line,1,'E_CORE_ABSTRACT');}}
    // Constructeur
    if(t.ctor){for(const p of t.ctor.params)checkType(p.type,t.ctor.line,params);
      const first=t.ctor.body[0];const isSuper=st=>st&&st.k==='expr'&&st.e.k==='call'&&st.e.callee.k==='name'&&st.e.callee.n==='super';
      if(t.ctor.body.slice(1).some(isSuper))fail("super(...) must be the first statement of the constructor",t.ctor.line,1,'E_CORE_CTOR');
      if(t.parent&&!isSuper(first)&&ctorParamList(fns.types.get(t.parent),fns.types).length>0)fail(`Constructor of '${t.name}' must call super(...) because '${t.parent}' requires arguments`,t.ctor.line,1,'E_CORE_CTOR');
      if(!t.parent&&t.ctor.body.some(isSuper))fail(`Class '${t.name}' has no parent: super(...) is not allowed`,t.ctor.line,1,'E_CORE_CTOR');
      checkBlock(t.ctor.body,classEnv(t,[['%ctor',true],...t.ctor.params.map(p=>[p.name,typeName(p.type)])]),fns,'Void');}
    // Méthodes d'instance, statiques et abstraites
    for(const method of [...(t.methods??[]),...(t.staticMethods??[])]){for(const p of method.params)checkType(p.type,method.line,params);checkType(method.returnType,method.line,params);
      if(method.abstract)continue;
      const env=classEnv(t,method.params.map(p=>[p.name,typeName(p.type)]),!method.static);
      checkBlock(method.body,env,fns,typeName(method.returnType));
      if(method.returnType.name!=='Void'&&!method.body.some(st=>st.k==='return'))fail(`Method '${method.name}' must return ${typeName(method.returnType)}`,method.line,1,'E_CORE_RETURN');}
    // Propriétés : getter renvoie le type de la propriété, setter reçoit une valeur de ce type
    for(const prop of (t.props??[])){
      if(prop.getter){checkBlock(prop.getter,classEnv(t,[],!prop.static),fns,typeName(prop.type));if(!prop.getter.some(st=>st.k==='return'))fail(`Getter of property '${prop.name}' must return ${typeName(prop.type)}`,prop.line,1,'E_CORE_PROPERTY');}
      if(prop.setter)checkBlock(prop.setter.body,classEnv(t,[[prop.setter.param,typeName(prop.type)]],!prop.static),fns,'Void');}
    if(t.kind==='class'){for(const interfaceName of (t.implements??[])){const iface=interfaces.get(interfaceName);
      if(!iface)fail(`Class '${t.name}' implements unknown interface '${interfaceName}'`,t.line,1,'E_CORE_INTERFACE');
      for(const required of iface.fields){const actual=findField(t,required.name,fns.types);
        if(!actual)fail(`Class '${t.name}' does not implement '${interfaceName}.${required.name}'`,t.line,1,'E_CORE_INTERFACE');
        if(typeName(actual.type)!==typeName(required.type))fail(`Class '${t.name}' member '${required.name}' expects ${typeName(required.type)}, got ${typeName(actual.type)}`,t.line,1,'E_CORE_INTERFACE');}
      for(const required of (iface.methods??[])){const actual=findMethod(t,required.name,fns.types);
        if(!actual&&required.body)continue;
        if(!actual)fail(`Class '${t.name}' does not implement method '${interfaceName}.${required.name}'`,t.line,1,'E_CORE_INTERFACE');
        if(actual.params.length!==required.params.length)fail(`Class '${t.name}' method '${required.name}' expects ${required.params.length} parameter(s) from interface '${interfaceName}', got ${actual.params.length}`,actual.line,1,'E_CORE_INTERFACE');
        for(let k=0;k<required.params.length;k++){const want=typeName(required.params[k].type),got=typeName(actual.params[k].type);if(want!==got)fail(`Class '${t.name}' method '${required.name}' parameter '${required.params[k].name}' expects ${want}, got ${got}`,actual.line,1,'E_CORE_INTERFACE');}
        if(typeName(actual.returnType)!==typeName(required.returnType))fail(`Class '${t.name}' method '${required.name}' must return ${typeName(required.returnType)}, got ${typeName(actual.returnType)}`,actual.line,1,'E_CORE_INTERFACE');}}}}
  for(const f of program.functions){const genericParams=new Set(f.typeParams??[]);
    for(const p of f.params)checkType(p.type,f.line,genericParams);checkType(f.returnType,f.line,genericParams);
    const env=new Map(f.params.map(p=>[p.name,typeName(p.type)]));checkBlock(f.body,env,fns,typeName(f.returnType));
    if(f.returnType.name!=='Void'&&!f.body.some(st=>st.k==='return'))fail(`Function '${f.name}' must return ${typeName(f.returnType)}`,f.line,1,'E_CORE_RETURN');}
  return {ok:true,functions:program.functions.length,types:program.types.length};
}
/** Signal d'interruption (exécution asynchrone par rejeu) : jamais intercepté par `essayer`. */
export const SUSPEND=Symbol.for('berkios.suspend');
class ReturnSignal{constructor(value){this.value=value;}}
const INSTANCE_TYPE = Symbol('berkios.instance.type');
export function runCore(program,{out=(s)=>console.log(s),maxSteps=1_000_000,maxDepth=256,systemInfo=null,systemCommand=executeBrowserSystemCommand,entryFunction=null,args=[],returnValue=false,onStep=null}={}){checkCore(program);const fns=new Map(program.functions.map(f=>[f.name,f]));fns.types=new Map(program.types.map(t=>[t.name,t]));fns.modules=new Map(Object.entries(program.importBindings??{}).map(([alias,binding])=>[alias.toLocaleLowerCase(),new Map((binding.functions??[]).map(name=>[name,fns.get(name)]).filter(([,fn])=>fn))]));const typeDecls=fns.types;const interfaceDecls=new Map((program.interfaces??[]).map(i=>[i.name,i]));let steps=0,depth=0;
const statics=new Map(program.types.map(t=>[t.name,new Map()]));
/** Exécute un corps (méthode, constructeur, accesseur) et renvoie sa valeur de retour. */
const runBody=(body,local)=>{if(depth>=maxDepth)throw new Error(`Maximum call depth exceeded (${maxDepth})`);depth++;try{exec(body,local);return null;}catch(signal){if(signal instanceof ReturnSignal)return signal.value;throw signal;}finally{depth--;}};
const isClassRef=(node,env)=>node?.k==='name'&&!env.has(node.n)&&typeDecls.has(node.n);
const staticOwner=(td,name,kind,seen=new Set())=>{if(!td||seen.has(td.name))return null;seen.add(td.name);if((td[kind]??[]).some(x=>x.name===name))return td;return td.parent?staticOwner(typeDecls.get(td.parent),name,kind,seen):null;};
const chainOf=(td)=>{const list=[];for(let cur=td;cur;cur=cur.parent?typeDecls.get(cur.parent):null)list.unshift(cur);return list;};
/** Construit l'objet : valeurs par défaut de la chaîne d'héritage, puis constructeur (explicite ou implicite). */
const construct=(td,inst,args)=>{
  if(td.ctor){const body=td.ctor.body;const first=body[0];const hasSuper=first&&first.k==='expr'&&first.e.k==='call'&&first.e.callee.k==='name'&&first.e.callee.n==='super';
    if(td.parent&&!hasSuper)construct(typeDecls.get(td.parent),inst,[]);
    const local=new Map([['self',inst],['this',inst],['super',inst],['%owner',td.name],...td.ctor.params.map((p,i)=>[p.name,args[i]])]);
    runBody(body,local);return;}
  const pcount=td.parent?ctorParamList(typeDecls.get(td.parent),typeDecls).length:0;
  if(td.parent)construct(typeDecls.get(td.parent),inst,args.slice(0,pcount));
  td.fields.filter(f=>!f.default).forEach((f,i)=>{inst[f.name]=args[pcount+i];});
};
const instantiate=(td,args)=>{
  if(td.abstract)throw new Error(`Cannot instantiate abstract class '${td.name}'`);
  const expected=ctorParamList(td,typeDecls).length;
  if(args.length!==expected)throw new Error(`Constructor '${td.name}' expects ${expected} argument(s), got ${args.length}`);
  const inst={};Object.defineProperty(inst,INSTANCE_TYPE,{value:td.name});
  for(const c of chainOf(td))for(const f of c.fields)inst[f.name]=f.default?evalE(f.default,new Map()):null;
  construct(td,inst,args);return inst;
};
const readProperty=(o,prop)=>{if(!prop.getter)throw new Error(`Property '${prop.name}' is write-only`);return runBody(prop.getter,new Map([['self',o],['this',o],['%owner',prop.owner]]));};
const writeProperty=(o,prop,value)=>{if(!prop.setter)throw new Error(`Property '${prop.name}' is read-only`);runBody(prop.setter.body,new Map([['self',o],['this',o],['%owner',prop.owner],[prop.setter.param,value]]));};const evalE=(e,env)=>{switch(e.k){case'num':case'str':case'bool':return e.v;case'name':if(!env.has(e.n))throw new Error(`Unknown variable '${e.n}'`);return env.get(e.n);case'list':return e.items.map(x=>evalE(x,env));case'map':return new Map(e.entries.map(x=>[evalE(x.key,env),evalE(x.value,env)]));case'unary':{const v=evalE(e.e,env);return e.op==='-'?-v:!v;}case'binary':{const a=evalE(e.left,env);if(e.op==='and'||e.op==='&&')return a&&evalE(e.right,env);if(e.op==='or'||e.op==='||')return a||evalE(e.right,env);const b=evalE(e.right,env);switch(e.op){case'+':return a+b;case'-':return a-b;case'*':return a*b;case'/':if(b===0)throw new Error('Division by zero');return a/b;case'%':if(b===0)throw new Error('Modulo by zero');return a%b;case'==':return a===b;case'!=':return a!==b;case'<':return a<b;case'<=':return a<=b;case'>':return a>b;default:return a>=b;}}case'index':{const o=evalE(e.object,env),i=evalE(e.index,env);if(o instanceof Map){if(!o.has(i))throw new Error(`Index/key not found: ${i}`);return o.get(i);}if(o==null||!(i in o))throw new Error(`Index/key not found: ${i}`);return o[i];}case'member':{
  if(isClassRef(e.object,env)){const owner=staticOwner(typeDecls.get(e.object.n),e.name,'statics');if(!owner){const sp=findStaticProp(typeDecls.get(e.object.n),e.name,typeDecls);if(sp){if(!sp.getter)throw new Error(`Property '${sp.name}' is write-only`);return runBody(sp.getter,new Map([['%owner',sp.owner]]));}throw new Error(`Class '${e.object.n}' has no static field '${e.name}'`);}return statics.get(owner.name).get(e.name);}
  const o=evalE(e.object,env);if(e.name==='message'&&o instanceof Error)return o.message;
  if(o!=null&&typeof o==='object'&&o[INSTANCE_TYPE]){const prop=findProp(typeDecls.get(o[INSTANCE_TYPE]),e.name,typeDecls);if(prop)return readProperty(o,prop);}if(o==null||!(e.name in Object(o)))throw new Error(`Property not found: ${e.name}`);return o[e.name];}case'call':{if(e.callee.k==='member'){const args=e.args.map(a=>evalE(a,env));const namespace=e.callee.object?.k==='name'?e.callee.object.n.toLocaleLowerCase():'';const importedFns=fns.modules?.get(namespace);if(importedFns){const fn=importedFns.get(e.callee.name);if(!fn)throw new Error(`Module '${e.callee.object.n}' has no exported function '${e.callee.name}'`);if(depth>=maxDepth)throw new Error(`Maximum call depth exceeded (${maxDepth})`);const local=new Map(fn.params.map((p,i)=>[p.name,args[i]]));depth++;try{exec(fn.body,local);return null;}catch(signal){if(signal instanceof ReturnSignal)return signal.value;throw signal;}finally{depth--;}}if(['systeme','system','sistema','mfumo'].includes(namespace)){if(args.length!==0)throw new Error(`System information method '${e.callee.name}' expects no arguments`);if(typeof systemInfo!=='function')throw new Error('System information APIs are unavailable in this runtime');return systemInfo(e.callee.name);}if(isClassRef(e.callee.object,env)){const owner=staticOwner(typeDecls.get(e.callee.object.n),e.callee.name,'staticMethods');const sm=owner&&owner.staticMethods.find(x=>x.name===e.callee.name);if(!sm)throw new Error(`Class '${e.callee.object.n}' has no static method '${e.callee.name}'`);
return runBody(sm.body,new Map([['%owner',sm.owner],...sm.params.map((p,i)=>[p.name,args[i]])]));}
const receiver=evalE(e.callee.object,env);if(receiver==null)throw new Error('Cannot call a method on null');
const isSuperCall=e.callee.object?.k==='name'&&e.callee.object.n==='super'&&env.has('%owner');
const td=isSuperCall?typeDecls.get(typeDecls.get(env.get('%owner')).parent):typeDecls.get(receiver[INSTANCE_TYPE]);const method=td&&(findMethod(td,e.callee.name,typeDecls)??findDefaultMethod(td,e.callee.name,typeDecls,interfaceDecls));if(!method)throw new Error(`Method not found: ${e.callee.name}`);
return runBody(method.body,new Map([['self',receiver],['this',receiver],['super',receiver],['%owner',method.owner],...method.params.map((p,i)=>[p.name,args[i]])]));}const name=e.callee.n,args=e.args.map(a=>evalE(a,env));if(name==='super'&&!fns.has('super')&&env.has('%owner')){const owner=typeDecls.get(env.get('%owner'));construct(typeDecls.get(owner.parent),env.get('self'),args);return null;}
const td=typeDecls.get(name);if(td)return instantiate(td,args);if(['len','longueur','longitud','urefu'].includes(name))return args[0]?.length??args[0]?.size??0;if(name==='abs')return Math.abs(args[0]);if(['sum','somme','suma','jumlisha'].includes(name))return (args[0]??[]).reduce((a,b)=>a+b,0);if(['additionner','addition','ajouter','addieren','sumar','ongeza'].includes(name))return args.reduce((a,b)=>a+b,0);if(['soustraire','restar','toa'].includes(name))return args[0]-args[1];if(['multiplier','multiplicar','kuzidisha','multiply'].includes(name))return args.reduce((a,b)=>a*b,1);if(['diviser','dividir','gawanya','divide'].includes(name)){if(args[1]===0)throw new Error('Division by zero');return args[0]/args[1];}if(['modulo','reste','resta'].includes(name)){if(args[1]===0)throw new Error('Modulo by zero');return args[0]%args[1];}if(name==='min')return Math.min(...args);if(name==='max')return Math.max(...args);const fn=fns.get(name);if(!fn&&isSystemCommandFunction(name)){let command,argsForCommand;if(['commande','commande_systeme','system_command'].includes(name)){command=String(args[0]??'');argsForCommand=args.slice(1);}else{command=name.replace(/_/g,'-');argsForCommand=args;}if(!SYSTEM_COMMANDS.has(command))throw new Error(`Unknown system command '${command}'`);if(typeof systemCommand!=='function')throw new Error('System command APIs are unavailable in this runtime');return systemCommand(command,argsForCommand.map(normalizeCommandArgument),null);}if(!fn)throw new Error(`Unknown function '${name}'`);if(depth>=maxDepth)throw new Error(`Maximum call depth exceeded (${maxDepth})`);const local=new Map(fn.params.map((p,i)=>[p.name,args[i]]));depth++;try{exec(fn.body,local);return null;}catch(s){if(s instanceof ReturnSignal)return s.value;throw s;}finally{depth--;}}}};
 /** Bloc imbriqué : les `soit` restent locaux au bloc, mais l'affectation d'une variable déjà déclarée à l'extérieur est conservée à la sortie (même en cas de retour ou d'erreur). */
const assignedIn=new WeakMap(),declaredIn=new WeakMap();const mark=(m,w,k)=>{let set=w.get(m);if(!set){set=new Set();w.set(m,set);}set.add(k);};
const scoped=(stmts,env,extra=null)=>{const child=new Map(env);if(extra)for(const [k,v] of extra)child.set(k,v);try{exec(stmts,child);}finally{const assigned=assignedIn.get(child),declared=declaredIn.get(child);if(assigned)for(const k of assigned){if(declared?.has(k)||(extra&&extra.has(k))||!env.has(k))continue;env.set(k,child.get(k));mark(env,assignedIn,k);}}};
 const exec=(stmts,env)=>{for(const s of stmts){if(++steps>maxSteps)throw new Error(`Execution limit exceeded (${maxSteps})`);if(onStep)onStep(s,env,depth,steps);switch(s.k){case'let':env.set(s.name,evalE(s.e,env));mark(env,declaredIn,s.name);break;case'assign':if(!env.has(s.name))throw new Error(`Unknown variable '${s.name}'`);env.set(s.name,evalE(s.e,env));mark(env,assignedIn,s.name);break;case'memberAssign':{
  if(isClassRef(s.object,env)){const owner=staticOwner(typeDecls.get(s.object.n),s.name,'statics');if(!owner){const sp=findStaticProp(typeDecls.get(s.object.n),s.name,typeDecls);if(sp){if(!sp.setter)throw new Error(`Property '${sp.name}' is read-only`);runBody(sp.setter.body,new Map([['%owner',sp.owner],[sp.setter.param,evalE(s.e,env)]]));break;}throw new Error(`Class '${s.object.n}' has no static field '${s.name}'`);}statics.get(owner.name).set(s.name,evalE(s.e,env));break;}
  const target=evalE(s.object,env);
  if(target!=null&&typeof target==='object'&&target[INSTANCE_TYPE]){const prop=findProp(typeDecls.get(target[INSTANCE_TYPE]),s.name,typeDecls);if(prop){writeProperty(target,prop,evalE(s.e,env));break;}}
  if(target==null||!(s.name in target))throw new Error(`Property not found: ${s.name}`);target[s.name]=evalE(s.e,env);break;}case'expr':evalE(s.e,env);break;case'print':out(String(evalE(s.e,env)));break;case'return':throw new ReturnSignal(s.e?evalE(s.e,env):null);case'if':scoped(evalE(s.cond,env)?s.then:(s.else??[]),env);break;case'while':while(evalE(s.cond,env)){if(++steps>maxSteps)throw new Error(`Execution limit exceeded (${maxSteps})`);if(onStep)onStep(s,env,depth,steps);exec(s.body,env);}break;case'for':{const vals=evalE(s.iter,env);if(!Array.isArray(vals))throw new Error('for expects a List');for(const v of vals){scoped(s.body,env,new Map([[s.name,v]]));}break;}case'try':try{scoped(s.body,env);}catch(e){if(e instanceof ReturnSignal||e?.[SUSPEND])throw e;scoped(s.catch,env,new Map([[s.errorName,e instanceof Error?e.message:String(e)]]));}break;case'raise':throw new Error(String(evalE(s.e,env)));}}};for(const td of program.types)for(const f of (td.statics??[]))statics.get(td.name).set(f.name,evalE(f.default,new Map()));
const main=entryFunction?fns.get(entryFunction):(fns.get('main') ?? fns.get('principal') ?? fns.get('principale') ?? fns.get('kuu'));if(!main)throw new Error(entryFunction?`Unknown entry function '${entryFunction}'`:"Missing entry function 'main'");if(args.length!==main.params.length)throw new Error(`Function '${main.name}' expects ${main.params.length} argument(s), got ${args.length}`);try{const local=new Map(main.params.map((p,i)=>[p.name,args[i]]));exec(main.body,local);return returnValue?null:0;}catch(s){if(s instanceof ReturnSignal)return returnValue?s.value:Number(s.value??0);throw s;}}

/** Exécute une fonction Core exportée et renvoie sa valeur de retour. */
export function runCoreFunction(program, functionName, args = [], options = {}) {
  if (!Array.isArray(args)) throw new TypeError('Core function arguments must be an array');
  return runCore(program, { ...options, entryFunction: functionName, args, returnValue: true, out: options.out ?? (() => {}) });
}
