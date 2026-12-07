/** Générateur Dart déterministe pour l'IR procédural BERKIOS validé. */
const ident = (s) => { const v = String(s || 'fonction').replace(/[^A-Za-z0-9_$]/g, '_'); return /^[0-9]/.test(v) ? `v_${v}` : v; };
const dartString = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
function emitExpr(e) {
  if (!e) return 'null';
  switch (e.kind) {
    case 'literal': return e.value === null ? 'null' : typeof e.value === 'string' ? dartString(e.value) : String(e.value);
    case 'reference': return e.name.includes('.') ? `${ident(e.name.split('.')[0])}[${dartString(e.name.split('.').slice(1).join('.'))}]` : ident(e.name);
    case 'binary': {
      const op = ({ '=': '==', 'et': '&&', 'ou': '||' })[e.operator] || e.operator;
      return `(${emitExpr(e.left)} ${op} ${emitExpr(e.right)})`;
    }
    case 'call': return `${ident(e.name)}(${e.args.map(emitExpr).join(', ')})`;
    default: return 'null /* expression invalide bloquée en amont */';
  }
}
function emitNodes(nodes, depth = 2) {
  const pad = '  '.repeat(depth); const out = [];
  for (const n of nodes || []) {
    switch (n.kind) {
      case 'declare': out.push(`${pad}dynamic ${ident(n.name)} = ${emitExpr(n.value)};`); break;
      case 'assign': out.push(`${pad}${ident(n.name)} = ${emitExpr(n.value)};`); break;
      case 'excel.writeCell': out.push(`${pad}cells[${dartString(n.address)}] = ${emitExpr(n.value)};`); break;
      case 'excel.writeCellByIndex': out.push(`${pad}cells[${dartString(`${n.row},${n.column}`)}] = ${emitExpr(n.value)};`); break;
      case 'excel.readCell': out.push(`${pad}readCell(${dartString(n.address)});`); break;
      case 'ui.message': out.push(`${pad}showMessage(${emitExpr(n.value)});`); break;
      case 'ui.input': out.push(`${pad}requestInput(${emitExpr(n.value)});`); break;
      case 'runtime.wait': out.push(`${pad}await waitSeconds(${emitExpr(n.value)});`); break;
      case 'log': out.push(`${pad}logValue(${emitExpr(n.value)});`); break;
      case 'return': out.push(`${pad}return;`); break;
      case 'if':
        out.push(`${pad}if (${emitExpr(n.condition)}) {`, ...emitNodes(n.then, depth + 1));
        if (n.else?.length) out.push(`${pad}} else {`, ...emitNodes(n.else, depth + 1));
        out.push(`${pad}}`); break;
      case 'for': out.push(`${pad}for (dynamic ${ident(n.variable)} = ${emitExpr(n.start)}; ${ident(n.variable)} <= ${emitExpr(n.end)}; ${ident(n.variable)} += ${emitExpr(n.step)}) {`, ...emitNodes(n.body, depth + 1), `${pad}}`); break;
      case 'while': out.push(`${pad}while (${emitExpr(n.condition)}) {`, ...emitNodes(n.body, depth + 1), `${pad}}`); break;
      case 'repeat': out.push(`${pad}do {`, ...emitNodes(n.body, depth + 1), `${pad}} while (!(${emitExpr(n.until)}));`); break;
      default: out.push(`${pad}// Instruction ignorée : ${String(n.kind).replace(/[\r\n]/g, '')}`);
    }
  }
  return out;
}
export function generateDartProcedural(program, options = {}) {
  if (program?.kind !== 'berkios-procedural' || !Array.isArray(program.functions)) throw new TypeError('IR procédural BERKIOS invalide.');
  const className = ident(options.className || program.name || 'BerkiosApp');
  const out = [
    '// Généré par BERKIOS CODE — ne pas modifier manuellement.',
    '// Couche d’exécution minimale; les adaptateurs Flutter/Excel natifs restent à fournir.',
    "import 'dart:async';", '', `class ${className} {`,
    '  final Map<String, dynamic> cells = <String, dynamic>{};',
    '  dynamic readCell(String address) => cells[address];',
    '  void showMessage(dynamic value) => print(value);',
    '  dynamic requestInput(dynamic prompt) { print(prompt); return null; }',
    '  void logValue(dynamic value) => print(value);',
    '  Future<void> waitSeconds(dynamic seconds) async { await Future<void>.delayed(Duration(milliseconds: ((num.tryParse("$seconds") ?? 0) * 1000).round())); }', ''
  ];
  for (const fn of program.functions) {
    const params = (fn.params || []).map((p) => `dynamic ${ident(p)}`).join(', ');
    const hasWait = JSON.stringify(fn.body).includes('runtime.wait');
    out.push(`  ${hasWait ? 'Future<void>' : 'void'} ${ident(fn.name)}(${params})${hasWait ? ' async' : ''} {`, ...emitNodes(fn.body, 2), '  }', '');
  }
  out.push('}', '');
  return { language: 'dart', source: out.join('\n'), fileName: `${className}.dart`, generated: true, requiresRuntimeAdapters: true };
}
