// SCL 词法与语法分析
import { PlcError, parseLit, Lit } from './types';
export type Tok = { t: 'id' | 'loc' | 'glob' | 'abs' | 'lit' | 'op' | 'eof'; s: string; p: number; e: number; lit?: Lit; h?: string };
const ID = /[\p{L}_][\p{L}\p{N}_]*/uy;
const NUM = /(?:(?:[A-Za-z_][A-Za-z_0-9]*)#)?(?:(?:2|8|16)#[0-9A-Fa-f_]+|\d[\d_]*(?:\.\d+(?!\.))?(?:[eE][+-]?\d+)?)/y;
const TYPED = /(?:T|TIME|LT|LTIME|S5T|S5TIME)#-?[0-9][0-9a-z_.]*|(?:D|DATE)#\d+-\d+-\d+|(?:TOD|TIME_OF_DAY)#[\d:.]+|DTL#[\d\-:.]+|BOOL#(?:TRUE|FALSE|0|1)|(?:[A-Z_]+)#[+-]?(?:(?:2|8|16)#[0-9A-F_]+|\d[\d_]*(?:\.\d+)?(?:E[+-]?\d+)?)/iy;
const STR = /(?:W?STRING#|W?CHAR#)?'(?:[^'$]|\$[\s\S])*'/iy;
const ABS = /%(?:DB\d+\.)?(?:DB[XBWD]|[IQMAE][XBWD]?|[IQMAE]|[XBWD])\d+(?:\.\d+)?(?::P)?/iy;
const OPS = /:=|=>|<=|>=|<>|\*\*|\.\.|\+=|-=|\*=|\/=|[-+*/=<>()[\],;:.&?]/y;
export function lex(src: string, base = 0): Tok[] {
  const out: Tok[] = []; let i = 0; const n = src.length;
  const at = (re: RegExp) => { re.lastIndex = i; return re.exec(src)?.[0]; };
  while (i < n) {
    const c = src[i]; if (c <= ' ' || c === '\u00a0' || c === '\ufeff') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '(' && src[i + 1] === '*') { let d = 0; const p0 = i; for (; i < n; i++) { if (src[i] === '(' && src[i + 1] === '*') { d++; i++; } else if (src[i] === '*' && src[i + 1] === ')') { i++; if (!--d) break; } } if (d) throw new PlcError('注释未结束', base + p0); i++; continue; }
    if (c === '(' && src[i + 1] === '/' && src[i + 2] === '*') { const cl = '*/)'; const e = src.indexOf(cl, i + 2); if (e < 0) throw new PlcError('注释未结束', base + i); i = e + cl.length; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) throw new PlcError('注释未结束', base + i); i = e + 2; continue; }
    let s: string | undefined; const p = base + i;
    if (c === '#') { i++; let nm: string; if (src[i] === '"') { const e = src.indexOf('"', i + 1); if (e < 0) throw new PlcError('引号未闭合', p); nm = src.slice(i + 1, e); i = e + 1; } else { const m = at(ID); if (!m) throw new PlcError('# 后缺少变量名', p); nm = m; i += m.length; } out.push({ t: 'loc', s: nm, p, e: base + i }); continue; }
    if (c === '"') { const e = src.indexOf('"', i + 1); if (e < 0 || src.slice(i, e).includes('\n')) throw new PlcError('引号未闭合', p); out.push({ t: 'glob', s: src.slice(i + 1, e), p, e: base + e + 1 }); i = e + 1; continue; }
    if (c === '%') { s = at(ABS); if (!s) throw new PlcError('无效的绝对地址', p); i += s.length; out.push({ t: 'abs', s: s.toUpperCase(), p, e: base + i }); continue; }
    s = at(STR) || at(TYPED); if (s) { const l = parseLit(s); if (!l) throw new PlcError('无效的常量 ' + s, p); i += s.length; out.push({ t: 'lit', s, p, e: base + i, lit: l }); continue; }
    if (c >= '0' && c <= '9') { s = at(NUM)!; const l = s && parseLit(s); if (!l) throw new PlcError('无效的数字 ' + s, p); i += s.length; out.push({ t: 'lit', s, p, e: base + i, lit: l }); continue; }
    s = at(ID); if (s) { i += s.length; const u = s.toUpperCase(); if ((u === 'REGION' || u === 'END_REGION') && out[out.length - 1]?.s !== '.') { while (i < n && src[i] !== '\n') i++; continue; } if ((u === 'TRUE' || u === 'FALSE') && out[out.length - 1]?.s !== '.') out.push({ t: 'lit', s, p, e: base + i, lit: parseLit(u)! }); else out.push({ t: 'id', s, p, e: base + i }); continue; }
    if (c === ':' && /^:P(?![\p{L}\p{N}_])/iu.test(src.slice(i, i + 3)) && out.length && ['glob', 'id'].includes(out[out.length - 1].t) && out[out.length - 1].e === base + i) { i += 2; continue; } // 外设直接访问：仿真中 IO 每周期刷新，等同于过程映像
    s = at(OPS); if (s) { i += s.length; out.push({ t: 'op', s, p, e: base + i }); continue; }
    if (c === '{') { const e = src.indexOf('}', i); if (e > 0) { i = e + 1; continue; } }
    throw new PlcError(`无效字符 “${c}”`, p);
  }
  out.push({ t: 'eof', s: '', p: base + n, e: base + n }); return out;
}
export type Pth = { m: string } | { i: Ex[] } | { sl: string; n: number };
export type Ex = { p: number; e?: number } & (
  { t: 'lit'; l: Lit; s: string } | { t: 'var'; sc: 'loc' | 'glob' | 'abs' | 'bare'; n: string; path: Pth[] } | { t: 'un'; op: string; a: Ex } | { t: 'bin'; op: string; a: Ex; b: Ex } | { t: 'call'; f: Ex & { t: 'var' }; args: Arg[] });
export interface Arg { n?: string; d: ':=' | '=>'; v: Ex; p: number }
export type St = { p: number; pe?: number } & (
  { t: 'as'; l: Ex; op: string; r: Ex } | { t: 'call'; c: Ex } | { t: 'if'; c: { e: Ex; b: St[] }[]; el?: St[] } | { t: 'case'; e: Ex; c: { l: [Ex, Ex?][]; b: St[] }[]; el?: St[] } |
  { t: 'for'; v: Ex; a: Ex; b: Ex; by?: Ex; s: St[] } | { t: 'while'; e: Ex; s: St[] } | { t: 'repeat'; s: St[]; e: Ex } | { t: 'exit' } | { t: 'cont' } | { t: 'ret' } | { t: 'nop' });
export class Parser {
  i = 0; constructor(public T: Tok[]) { }
  get k() { return this.T[this.i]; }
  U(o = 0) { const t = this.T[this.i + o]; return t && t.t === 'id' ? t.s.toUpperCase() : ''; }
  isOp(s: string, o = 0) { const t = this.T[this.i + o]; return !!t && t.t === 'op' && t.s === s; }
  op(s: string) { if (!this.isOp(s)) this.fail(`此处缺少 “${s}”`); return this.T[this.i++]; }
  kw(s: string) { if (this.U() !== s) this.fail(`此处缺少关键字 ${s}`); return this.T[this.i++]; }
  fail(m: string): never { const t = this.k; const pv = this.T[this.i - 1]; throw new PlcError(m + (t.t === 'eof' ? '（程序意外结束）' : `，但遇到 “${t.s}”`), m.startsWith('此处缺少 “;”') && pv ? pv.e - 1 : t.p); }
  expr(): Ex { return this.lv(0); }
  static LV: string[][] = [['OR'], ['XOR'], ['AND', '&'], ['=', '<>'], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', 'MOD', 'DIV'], ['**']];
  lv(n: number): Ex {
    if (n === Parser.LV.length) return this.un();
    let a = this.lv(n + 1);
    for (; ;) { const t = this.k, s = t.t === 'op' ? t.s : t.t === 'id' ? t.s.toUpperCase() : ''; if (!s || !Parser.LV[n].includes(s)) return a; this.i++; const b = this.lv(n + 1); a = { t: 'bin', op: s === '&' ? 'AND' : s === 'DIV' ? '/' : s, a, b, p: t.p }; }
  }
  un(): Ex {
    const t = this.k; if (this.isOp('-') || this.isOp('+')) { this.i++; const a = this.un(); if (a.t === 'lit' && typeof a.l.v === 'number') return t.s === '-' ? { ...a, l: { ty: a.l.ty, v: -a.l.v }, s: '-' + a.s, p: t.p } : a; return { t: 'un', op: t.s, a, p: t.p }; }
    if (this.U() === 'NOT') { this.i++; return { t: 'un', op: 'NOT', a: this.un(), p: t.p }; }
    if (this.isOp('(')) { this.i++; const e = this.expr(); this.op(')'); return e; }
    if (t.t === 'lit') { this.i++; return { t: 'lit', l: t.lit!, s: t.s, p: t.p, e: t.e }; }
    return this.vr();
  }
  vr(): Ex {
    const t = this.k; if (!['id', 'loc', 'glob', 'abs'].includes(t.t)) this.fail('此处应为表达式或变量');
    this.i++; const v: any = { t: 'var', sc: t.t === 'id' ? 'bare' : t.t, n: t.s, path: [] as Pth[], p: t.p, e: t.e };
    for (; ;) {
      if (this.isOp('.')) { this.i++; const q = this.k; if (q.t === 'id' || q.t === 'glob' || (q.t === 'lit' && /^[A-Za-z_]/.test(q.s))) { this.i++; v.path.push({ m: q.s }); } else if (q.t === 'abs') { this.i++; const m = /^%([XBWD]|DB[XBWD])(\d+)(?:\.(\d+))?$/.exec(q.s); if (!m) this.fail('无效的片段访问'); if (m![1].startsWith('DB')) v.path.push({ sl: m![1], n: +m![2] * 8 + (+m![3] || 0) }); else v.path.push({ sl: m![1], n: +m![2] }); } else this.fail('“.” 后缺少成员名'); v.e = q.e; }
      else if (this.isOp('[')) { this.i++; const ix = [this.expr()]; while (this.isOp(',')) { this.i++; ix.push(this.expr()); } v.e = this.op(']').e; v.path.push({ i: ix }); }
      else if (this.isOp('(')) { this.i++; const args: Arg[] = []; while (!this.isOp(')')) { const s = this.k; let n: string | undefined, d: any = ':='; if ((s.t === 'id' || s.t === 'glob' || s.t === 'loc') && (this.isOp(':=', 1) || this.isOp('=>', 1))) { n = s.s; this.i++; d = this.T[this.i++].s; } args.push({ n, d, v: this.expr(), p: s.p }); if (this.isOp(',')) this.i++; else break; } const e = this.op(')').e; return { t: 'call', f: v, args, p: t.p, e }; }
      else return v;
    }
  }
  static END = new Set(['END_IF', 'ELSE', 'ELSIF', 'END_CASE', 'END_FOR', 'END_WHILE', 'END_REPEAT', 'UNTIL', 'END_REGION', 'END_FUNCTION', 'END_FUNCTION_BLOCK', 'END_ORGANIZATION_BLOCK']);
  body(inCase = false): St[] {
    const out: St[] = [];
    while (this.k.t !== 'eof') {
      if (this.isOp(';')) { this.i++; continue; }
      const u = this.U(); if (Parser.END.has(u)) { if (u === 'END_REGION') { this.i++; continue; } break; }
      if (inCase && this.isLabel()) break;
      if (u === 'REGION') { this.i++; continue; }
      out.push(this.stmt());
    }
    return out;
  }
  isLabel(): boolean { let j = this.i, d = 0; const t = this.T[j]; if (!(t.t === 'lit' || t.t === 'glob' || t.t === 'loc' || t.t === 'id' || (t.t === 'op' && t.s === '-'))) return false; for (; ; j++) { const q = this.T[j]; if (q.t === 'eof') return false; if (q.t === 'op') { if (q.s === ':') return !d; if (![',', '..', '-'].includes(q.s)) return false; } else if (!['lit', 'glob', 'loc', 'id'].includes(q.t)) return false; } }
  semi() { if (this.isOp(';')) this.i++; else this.fail('此处缺少 “;”'); }
  stmt(): St {
    const t = this.k, u = this.U(), p = t.p;
    switch (u) {
      case 'IF': { this.i++; const c: any[] = []; let el; let e = this.expr(); this.kw('THEN'); c.push({ e, b: this.body() }); for (; ;) { if (this.U() === 'ELSIF') { this.i++; e = this.expr(); this.kw('THEN'); c.push({ e, b: this.body() }); } else if (this.U() === 'ELSE') { this.i++; el = this.body(); } else break; } this.kw('END_IF'); this.semi(); return { t: 'if', c, el, p }; }
      case 'CASE': { this.i++; const e = this.expr(); this.kw('OF'); const c: any[] = []; let el; while (this.k.t !== 'eof' && this.U() !== 'END_CASE') { if (this.isOp(';')) { this.i++; continue; } if (this.U() === 'ELSE') { this.i++; if (this.isOp(':')) this.i++; el = this.body(); continue; } if (!this.isLabel()) this.fail('CASE 中缺少选择标号（例如 “10:”）'); const l: any[] = []; for (; ;) { const a = this.un(); if (this.isOp('..')) { this.i++; l.push([a, this.un()]); } else l.push([a]); if (this.isOp(',')) this.i++; else break; } this.op(':'); c.push({ l, b: this.body(true) }); } this.kw('END_CASE'); this.semi(); return { t: 'case', e, c, el, p }; }
      case 'FOR': { this.i++; const v = this.vr(); this.op(':='); const a = this.expr(); this.kw('TO'); const b = this.expr(); let by; if (this.U() === 'BY') { this.i++; by = this.expr(); } this.kw('DO'); const s = this.body(); this.kw('END_FOR'); this.semi(); return { t: 'for', v, a, b, by, s, p }; }
      case 'WHILE': { this.i++; const e = this.expr(); this.kw('DO'); const s = this.body(); this.kw('END_WHILE'); this.semi(); return { t: 'while', e, s, p }; }
      case 'REPEAT': { this.i++; const s = this.body(); this.kw('UNTIL'); const e = this.expr(); if (this.isOp(';')) this.i++; this.kw('END_REPEAT'); this.semi(); return { t: 'repeat', s, e, p }; }
      case 'EXIT': this.i++; this.semi(); return { t: 'exit', p }; case 'CONTINUE': this.i++; this.semi(); return { t: 'cont', p }; case 'RETURN': this.i++; this.semi(); return { t: 'ret', p };
      case 'GOTO': this.fail('不支持 GOTO，请改用结构化语句');
    }
    if (t.t === 'id' && this.isOp(':', 1)) this.fail('不支持跳转标签，请改用结构化语句');
    const l = this.vr(); if (l.t === 'call') { this.semi(); return { t: 'call', c: l, p, pe: l.e }; }
    const o = this.k; if (o.t === 'op' && [':=', '+=', '-=', '*=', '/='].includes(o.s)) { this.i++; const r = this.expr(); this.semi(); return { t: 'as', l, op: o.s, r, p }; }
    this.fail(o.s === '=' ? '赋值请使用 “:=”（“=” 是比较运算）' : '此处缺少 “:=”');
  }
}
export function parseBody(src: string): St[] { const p = new Parser(lex(src)); const b = p.body(); if (p.k.t !== 'eof') p.fail('语句结构不匹配'); return b; }
export function parseExpr(src: string): Ex { const p = new Parser(lex(src)); const e = p.expr(); if (p.k.t !== 'eof') p.fail('表达式后有多余内容'); return e; }
