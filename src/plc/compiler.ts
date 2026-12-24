// 编译器：SCL 与 LAD → JavaScript（带在线监控埋点）
import { Type, TM, Prim, PRIMS, P, BOOL, INT, DINT, REAL, LREAL, TIME, UINT, PlcError, parseType, parseLit, tname, same, defVal, layout, TypeEnv, FbT, StructT, Arr, SYS, TO_T, DTL_T, SYSNAME, Lit } from './types';
import { Ex, St, Arg, parseBody, parseExpr, Pth } from './scl';
import { Project, Block, Elem, allTags, Iface, walk } from './model';
import { INSTR, Instr, isCmp } from './instr';

export interface Msg { sev: 'error' | 'warn' | 'info'; block: string; net?: number; el?: number; pin?: string; line?: number; col?: number; pos?: number; text: string }
export interface VMon { key: string; line?: number; txt: string; ty: Type }
export interface CBlock { name: string; kind: string; num: number; run: (I: any, T: any) => void; f: Uint8Array; z: Uint8Array; v: any[]; flow: Map<number, number>; vk: Map<string, number>; vals: VMon[]; mkI: () => any; mkT: () => any; ifc: TM[]; sel: any; mon: boolean; n: number; js: string; event?: string; interval?: number }
export interface DbDef { name: string; num: number; ty: Type; mk: () => any; retain: Set<string>; of?: string; std?: boolean; axis?: string }
export interface TagDef { name: string; ty: Type; area: 'I' | 'Q' | 'M'; by: number; bi: number; addr: string }
export interface Program { blocks: Map<string, CBlock>; dbs: DbDef[]; env: Env; make: (C: any, X: any) => void; tags: Map<string, TagDef> }

export function parseAddr(a: string): { area: 'I' | 'Q' | 'M'; by: number; bi: number; sz: string } | undefined {
  const m = /^%?([IQMAE])([XBWD]?)(\d+)(?:\.([0-7]))?(?::P)?$/i.exec(a.trim()); if (!m) return;
  const ar = ({ E: 'I', A: 'Q' } as any)[m[1].toUpperCase()] || m[1].toUpperCase(); const sz = m[2].toUpperCase() || 'X'; if (sz === 'X' && m[4] === undefined) return; if (sz !== 'X' && m[4] !== undefined) return;
  return { area: ar, by: +m[3], bi: +(m[4] || 0), sz };
}
const J = JSON.stringify;
const isP = (t: Type, n?: string): t is Prim => t.k === 'p' && (!n || t.n === n);
const cls = (t: Type) => t.k === 'p' ? PRIMS[t.n].cls : t.k === 'lit' ? (t.n === 'int' ? 'int' : 'real') : t.k;
const RANK: Record<string, number> = { USINT: 1, SINT: 1, UINT: 2, INT: 2, UDINT: 3, DINT: 3, ULINT: 4, LINT: 4, REAL: 5, LREAL: 6 };
export interface Val { js: string; ty: Type; lit?: any; set?: (v: string) => string; txt?: string; mem?: TagDef; arr?: { js: string; i: string; ty: Arr } }

/** 整个工程的符号环境 */
export class Env implements TypeEnv {
  tags = new Map<string, TagDef>(); consts = new Map<string, Lit>(); dbs = new Map<string, DbDef>(); fbs = new Map<string, Block>(); fcs = new Map<string, Block>(); obs = new Map<string, Block>(); udts = new Map<string, Block>(); ifc = new Map<string, TM[]>(); private busy = new Set<string>();
  constructor(public p: Project, public msgs: Msg[]) {
    for (const t of p.tables) for (const c of t.consts || []) { const l = parseLit(c.value); if (l) this.consts.set(c.name.toLowerCase(), { ty: PRIMS[c.type.toUpperCase()] ? P(c.type.toUpperCase()) : l.ty, v: l.v }); else msgs.push({ sev: 'error', block: t.name, text: `用户常量 “${c.name}” 的值无效: ${c.value}` }); }
    for (const h of p.hsc) this.consts.set(`local~${h.name}`.toLowerCase(), { ty: UINT, v: 256 + h.ch });
    for (const b of p.blocks) { const k = b.name.toLowerCase(); ({ FB: this.fbs, FC: this.fcs, OB: this.obs, UDT: this.udts } as any)[b.kind]?.set(k, b); }
    for (const t of allTags(p)) {
      const a = parseAddr(t.addr); const k = t.name.toLowerCase(); if (!t.name) continue; if (!a) { msgs.push({ sev: 'error', block: 'PLC 变量', text: `变量 “${t.name}” 的地址无效: ${t.addr || '(空)'}` }); continue; }
      try { const ty = parseType(t.type, this); const bits = ty.k === 'p' ? PRIMS[ty.n].bits : 0, need = { X: 1, B: 8, W: 16, D: 32 }[a.sz]!; if (!bits || (bits !== need && !(bits === 64 && a.sz === 'D'))) throw new PlcError(`数据类型 ${t.type} 与地址 ${t.addr} 的长度不匹配`); if (this.tags.has(k)) throw new PlcError('变量名重复'); this.tags.set(k, { name: t.name, ty, area: a.area, by: a.by, bi: a.bi, addr: t.addr }); } catch (e: any) { msgs.push({ sev: 'error', block: 'PLC 变量', text: `变量 “${t.name}”: ${e.message}` }); }
    }
    for (const a of p.axes) this.dbs.set(a.name.toLowerCase(), { name: a.name, num: 0, ty: TO_T, mk: () => defVal(TO_T), retain: new Set(), axis: a.servo });
    for (const b of p.blocks) if (b.kind === 'DB') {
      try {
        const k = b.name.toLowerCase(); if (this.dbs.has(k) || this.tags.has(k)) throw new PlcError('名称重复，与其它块或变量冲突');
        let ty: Type; if (b.of) ty = parseType(this.fbs.has(b.of.toLowerCase()) || this.udts.has(b.of.toLowerCase()) ? `"${b.of}"` : b.of, this); else ty = { k: 's', m: (b.members || []).map(m => ({ name: m.name, ty: parseType(m.type, this, m.m), start: m.start, comment: m.comment, retain: m.retain })) };
        const init = b.init, kf = (n: string) => this.konstV(n), fi = b.of ? this.fbs.get(b.of.toLowerCase())?.iface : undefined, rm = fi ? [...fi.input, ...fi.output, ...fi.static] : b.members || [];   // 背景数据块的“保持”由 FB 接口决定
        this.dbs.set(k, { name: b.name, num: b.num, ty, of: b.of, std: b.std, retain: new Set(rm.filter(m => m.retain).map(m => m.name)), mk: () => { const v = defVal(ty, undefined, kf); if (init) for (const path in init) { const seg = path.split(/[.[\]]+/).filter(Boolean); let o = v, t: Type = ty; seg.forEach((s, i) => { let key: any = s; if (t.k === 'a') { key = +s - t.lo; t = t.el; } else { const m = (t as StructT).m?.find(x => x.name.toLowerCase() === s.toLowerCase()); if (!m) { o = {}; return; } key = m.name; t = m.ty; } if (i === seg.length - 1) o[key] = defVal(t, init[path], kf); else o = o[key] ?? {}; }); } return v; } });
      } catch (e: any) { msgs.push({ sev: 'error', block: b.name, text: e.message }); }
    }
  }
  konstV(n: string) { return this.consts.get(n.replace(/^"|"$/g, '').toLowerCase())?.v; }
  konst(n: string) { const v = this.konstV(n); return typeof v === 'number' ? v : undefined; }
  canon(n: string) { const k = n.toLowerCase(); return (this.fbs.get(k) || this.udts.get(k))?.name || n; }
  udt(n: string) { return this.udts.get(n.toLowerCase())?.members; }
  fb(n: string) { const b = this.fbs.get(n.toLowerCase()); return b && this.iface(b); }
  iface(b: Block): TM[] {
    const k = b.kind + b.name.toLowerCase(); let r = this.ifc.get(k); if (r) return r; if (this.busy.has(k)) throw new PlcError(`块 “${b.name}” 递归嵌套自身`); this.busy.add(k);
    try {
      const f = b.iface!; r = []; const seen = new Set<string>(); const put = (ms: any[], sec: string) => { for (const m of ms) { const l = m.name.toLowerCase(); if (seen.has(l)) throw new PlcError(`接口变量 “${m.name}” 重复声明`); seen.add(l); r!.push({ name: m.name, ty: parseType(m.type, this, m.m), start: m.start, comment: m.comment, sec, retain: m.retain }); } };
      const cenv: any = Object.create(this); cenv.konst = (n: string) => { const c = f.constant.find(x => x.name.toLowerCase() === n.toLowerCase()); const l = c?.start ? parseLit(c.start) : undefined; return typeof l?.v === 'number' ? l.v : this.konst(n); };
      const self = this; const put2 = (ms: any[], sec: string) => { for (const m of ms) { const l = m.name.toLowerCase(); if (seen.has(l)) throw new PlcError(`接口变量 “${m.name}” 重复声明`); seen.add(l); r!.push({ name: m.name, ty: parseType(m.type, cenv, m.m), start: m.start, comment: m.comment, sec, retain: m.retain }); } }; void put; void self;
      put2(f.input, 'in'); put2(f.output, 'out'); put2(f.inout, 'inout'); if (b.kind === 'FB') put2(f.static, 'stat');
      if (b.kind === 'FC' && f.ret && f.ret.toUpperCase() !== 'VOID') r.push({ name: 'Ret_Val', ty: parseType(f.ret, cenv), sec: 'out' });
      this.ifc.set(k, r); return r;
    } finally { this.busy.delete(k); }
  }
}
export const wrapJs = (t: Type, js: string): string => {
  if (t.k !== 'p') return js;
  switch (t.n) { case 'SINT': return `(${js}<<24>>24)`; case 'INT': return `(${js}<<16>>16)`; case 'DINT': case 'TIME': return `(${js}|0)`; case 'USINT': case 'BYTE': return `(${js}&255)`; case 'UINT': case 'WORD': case 'DATE': return `(${js}&65535)`; case 'UDINT': case 'DWORD': case 'TIME_OF_DAY': return `(${js}>>>0)`; case 'REAL': return `Math.fround(${js})`; case 'LREAL': case 'LTIME': return js; case 'BOOL': return `!!(${js})`; default: return `Math.trunc(${js})`; }
};
/** 隐式转换规则（与博途未启用 IEC 检查时一致） */
export function implicit(a: Type, b: Type): boolean {
  if (same(a, b)) return true; if (a.k === 'str' && b.k === 'str') return true; if (a.k !== 'p' || b.k !== 'p') return (a.k === 'p' && PRIMS[a.n].cls === 'char' && b.k === 'str') || (a.k === 'str' && b.k === 'p' && PRIMS[b.n].cls === 'char');
  const x = PRIMS[a.n], y = PRIMS[b.n]; if (x.cls === 'bool' || y.cls === 'bool') return false;
  if (x.cls === 'int' && y.cls === 'int') return y.bits > x.bits || (y.bits === x.bits); if (x.cls === 'int' && y.cls === 'real') return b.n === 'LREAL' || x.bits <= 32; if (x.cls === 'real' && y.cls === 'real') return y.bits >= x.bits;
  if (x.cls === 'bits' && y.cls === 'bits') return y.bits >= x.bits; if ((x.cls === 'bits' && y.cls === 'int') || (x.cls === 'int' && y.cls === 'bits')) return y.bits >= x.bits; if (x.cls === 'time' && y.cls === 'time') return y.bits >= x.bits;
  if ((x.cls === 'time' && y.cls === 'int') || (x.cls === 'int' && y.cls === 'time')) return y.bits >= 32; if (x.cls === 'bits' && y.cls === 'time' || x.cls === 'time' && y.cls === 'bits') return y.bits >= x.bits; return false;
}
export function convJs(a: Type, b: Type, js: string): string {
  if (a.k !== 'p' || b.k !== 'p' || a.n === b.n) return js; const x = PRIMS[a.n], y = PRIMS[b.n];
  if (y.cls === 'real') return b.n === 'REAL' && a.n !== 'REAL' ? `Math.fround(${js})` : js; if (x.cls === 'real') return wrapJs(b, `X.rnd(${js})`); if (y.cls === 'int' && x.cls === 'int' && !y.signed === !x.signed && y.bits >= x.bits) return js; return wrapJs(b, js);
}
function convAny(a: Type, b: Type, js: string, pos: number): string {
  if (a.k === 'lit') a = a.n === 'int' ? DINT : LREAL; if (b.k === 'str') { if (a.k === 'str') return js; if (a.k === 'p') return `X.str(${js},${J(a.n)})`; } if (a.k === 'str' && b.k === 'p') return `X.num(C,${js},${J(b.n)})`;
  if (a.k === 'p' && b.k === 'p') { if (a.n === 'BOOL') return b.n === 'BOOL' ? js : `(${js}?1:0)`; if (b.n === 'BOOL') return `((${js}&1)===1)`; if (PRIMS[a.n].cls === 'char' && PRIMS[b.n].cls !== 'char') return `(${js}.charCodeAt(0)||0)`; if (PRIMS[b.n].cls === 'char') return PRIMS[a.n].cls === 'char' ? js : `String.fromCharCode(${js})`; return convJs(a, b, js); }
  throw new PlcError(`无法把 ${tname(a)} 转换为 ${tname(b)}`, pos);
}
const MATH1: Record<string, string> = { SQRT: 'X.sqrt(C,#)', LN: 'X.ln(C,#)', EXP: 'Math.exp(#)', SIN: 'Math.sin(#)', COS: 'Math.cos(#)', TAN: 'Math.tan(#)', ASIN: 'Math.asin(#)', ACOS: 'Math.acos(#)', ATAN: 'Math.atan(#)', FRAC: 'X.frac(#)', SQR: 'X.sqr(#)' };
const BUILT = new Set(['ABS', 'NEG', 'MIN', 'MAX', 'LIMIT', 'SEL', 'MUX', 'NORM_X', 'SCALE_X', 'ROUND', 'TRUNC', 'CEIL', 'FLOOR', 'SHL', 'SHR', 'ROL', 'ROR', 'SWAP', 'CONCAT', 'LEN', 'LEFT', 'RIGHT', 'MID', 'FIND', 'DELETE', 'INSERT', 'REPLACE', 'ADD', 'SUB', 'MUL', 'DIV', 'MOD', 'AND', 'OR', 'XOR', 'INV', 'CONVERT', 'MOVE', 'UPPER_BOUND', 'LOWER_BOUND', 'RD_LOC_T', 'RD_SYS_T', 'MOVE_BLK', 'FILL_BLK', 'T_DIFF', 'T_ADD', 'T_SUB', 'RUNTIME', 'IN_RANGE', 'OUT_RANGE', 'INC', 'DEC', 'BLKMOV', 'RESET_TIMER', 'PRESET_TIMER', ...Object.keys(MATH1)]);
/** 带类型后缀的写法（MIN_DINT、LIMIT_REAL …）归一到通用函数名 */
const baseFn = (n: string) => { if (isBuiltin(n)) return n.toUpperCase(); const m = /^(\w+)_([A-Z]+)$/.exec(n.toUpperCase()); return m && PRIMS[m[2]] && BUILT.has(m[1]) ? m[1] : undefined; };
export const isBuiltin = (n: string) => { const u = n.toUpperCase(); return BUILT.has(u) || /^[A-Z_0-9]+_TO_[A-Z_0-9]+$/.test(u); };
export const BUILTINS = [...BUILT];
type Args = { get: (n: string, i: number) => Ex | undefined; pos: number; list: Arg[]; ty?: Type };

/** 单个块的代码生成器 */
export class Gen {
  out: string[] = []; loc = new Map<string, { js: string; ty: Type; name: string; lit?: any; sec: string }>(); uid = 0; recs: Val[] | null = null; vals: VMon[] = []; vk = new Map<string, number>(); flow = new Map<number, number>(); fn = 0; tmp: TM[] = []; ifc: TM[] = []; wr = new Map<string, number>();
  constructor(public env: Env, public b: Block, public msgs: Msg[]) {
    this.ifc = b.kind === 'OB' ? [] : env.iface(b);
    const put = (n: string, v: any) => this.loc.set(n.toLowerCase(), v);
    const f = b.iface!; const cenv: any = Object.create(env); cenv.konst = (n: string) => { const l = this.loc.get(n.toLowerCase()); return typeof l?.lit === 'number' ? l.lit : env.konst(n); };
    for (const c of f.constant) { const ty = parseType(c.type, env); const l = c.start ? parseLit(c.start) : undefined; const v = l ? l.v : env.konstV(c.start || ''); if (v === undefined) throw new PlcError(`常量 “${c.name}” 缺少有效值`); put(c.name, { js: '', ty, name: c.name, lit: v, sec: 'const' }); }
    for (const m of this.ifc) put(m.name, { js: `I[${J(m.name)}]`, ty: m.ty, name: m.name, sec: m.sec });
    if (b.kind === 'OB') for (const m of f.input) put(m.name, { js: `I[${J(m.name)}]`, ty: parseType(m.type, env), name: m.name, sec: 'in' });
    if (this.loc.has('ret_val') && b.kind === 'FC') { const r = this.loc.get('ret_val')!; if (!this.loc.has(b.name.toLowerCase())) this.loc.set(b.name.toLowerCase(), r); }
    for (const m of f.temp) { if (this.loc.has(m.name.toLowerCase())) throw new PlcError(`接口变量 “${m.name}” 重复声明`); const ty = parseType(m.type, cenv, m.m); this.tmp.push({ name: m.name, ty }); put(m.name, { js: `T[${J(m.name)}]`, ty, name: m.name, sec: 'temp' }); }
  }
  fail(m: string, pos = 0): never { throw new PlcError(m, pos); }
  id(p = 't') { return `${p}${++this.uid}`; }
  // ---- 变量访问 ----
  vr(e: Ex & { t: 'var' }): Val {
    let v: Val, txt: string, path = e.path; const n = e.n, k = n.toLowerCase();
    const l = (e.sc === 'loc' || e.sc === 'bare') ? this.loc.get(k) : undefined;
    if (l) { if (l.lit !== undefined) return { js: J(l.lit), ty: l.ty, lit: l.lit }; const js = l.js; v = { js, ty: l.ty, set: l.sec === 'in' && this.b.kind !== 'OB' && false ? undefined : x => `${js}=${x}` }; txt = '#' + l.name; }
    else if (e.sc === 'bare' && k === 'eno' && !path.length) return { js: 'C.eno', ty: BOOL, set: x => `C.eno=${x}` };
    else if (e.sc === 'loc') this.fail(`变量 “#${n}” 未在块接口中定义`, e.p);
    else if (e.sc === 'abs' || (e.sc === 'bare' && parseAddr(n))) { const r = this.abs(n, e.p); v = r; txt = n; }
    else {
      const t = this.env.tags.get(k), c = this.env.consts.get(k), d = this.env.dbs.get(k);
      if (t) { v = this.tag(t); txt = `"${t.name}"`; } else if (c) return { js: J(c.v), ty: c.ty, lit: c.v }; else if (d) { v = { js: `D[${J(d.name)}]`, ty: d.ty }; txt = `"${d.name}"`; if (!path.length) v.set = undefined; if (path.length && 'sl' in path[0] && path[0].sl.startsWith('DB')) { v = this.dbAbs(d, path[0].sl, path[0].n, e.p); path = path.slice(1); } }
      else if (e.sc === 'glob' && this.b.kind === 'FC' && k === this.b.name.toLowerCase() && this.loc.has('ret_val')) { const r = this.loc.get('ret_val')!; v = { js: r.js, ty: r.ty, set: x => `${r.js}=${x}` }; txt = r.name; }
      else if (this.b.kind === 'FC' && k === this.b.name.toLowerCase()) this.fail(`函数 “${n}” 没有返回值（Return 为 Void）`, e.p);
      else this.fail(e.sc === 'bare' ? `未定义的标识符 “${n}”（局部变量请加 #，全局变量请加双引号）` : `变量 “${n}” 未定义`, e.p);
    }
    for (const s of path) { const r = this.step(v!, s, e.p); v = r.v; txt += r.t; }
    v!.txt = txt!; if (this.recs && v!.ty.k !== 's' && v!.ty.k !== 'a' && v!.ty.k !== 'fb') this.recs.push(v!); return v!;
  }
  step(v: Val, s: Pth, pos: number): { v: Val; t: string } {
    const t = v.ty;
    if ('m' in s) {
      if (t.k !== 's' && t.k !== 'fb') { const x = /^%?X(\d+)$/i.exec(s.m); if (x && t.k === 'p') return this.step(v, { sl: 'X', n: +x[1] }, pos); this.fail(`${tname(t)} 类型没有成员 “${s.m}”`, pos); }
      let nm = s.m.toLowerCase(); if (t.k === 'fb' && t.sys && /COUNTER|^CTU|^CTD/.test(t.name) && nm === 'q') nm = t.name.startsWith('CTD_') ? 'qd' : 'qu';
      const m = (t as StructT).m.find(x => x.name.toLowerCase() === nm); if (!m) this.fail(`${tname(t)} 中不存在成员 “${s.m}”`, pos); const js = `${v.js}[${J(m!.name)}]`; return { v: { js, ty: m!.ty, set: x => `${js}=${x}` }, t: '.' + m!.name };
    }
    if ('i' in s) {
      let cur = v, tx: string[] = [];
      for (const ix of s.i) { const a = cur.ty; if (a.k === 'str') { const i = this.as(ix, INT); return { v: { js: `(${cur.js}[${i}-1]||'')`, ty: P('CHAR') }, t: '[]' }; } if (a.k !== 'a') this.fail('该变量不是数组，不能使用下标', pos); const rs = this.recs; const iv = this.ex(ix); this.recs = rs; if (!['int', 'bits'].includes(cls(iv.ty))) this.fail('数组下标必须是整数', ix.p); let idx: string; if (iv.lit !== undefined) { if (iv.lit < (a as Arr).lo || iv.lit > (a as Arr).hi) this.fail(`数组下标 ${iv.lit} 超出范围 ${(a as Arr).lo}..${(a as Arr).hi}`, ix.p); idx = String(iv.lit - (a as Arr).lo); } else idx = `X.ix(C,${iv.js},${(a as Arr).lo},${(a as Arr).hi})`; const js = `${cur.js}[${idx}]`; cur = { js, ty: (a as Arr).el, set: x => `${js}=${x}`, arr: { js: cur.js, i: idx, ty: a as Arr } }; tx.push(iv.txt || (iv.lit !== undefined ? String(iv.lit) : '…')); }
      return { v: cur, t: `[${tx.join(',')}]` };
    }
    if (t.k !== 'p') this.fail('片段访问只能用于整数或位序列', pos); const w = { X: 1, B: 8, W: 16, D: 32 }[s.sl]; if (!w) this.fail('无效的片段访问', pos); const tot = PRIMS[(t as Prim).n].bits; if ((s.n + 1) * w! > tot) this.fail(`片段 %${s.sl}${s.n} 超出 ${tname(t)} 的范围`, pos);
    const sh = s.n * w!; const rt = w === 1 ? BOOL : P(({ 8: 'BYTE', 16: 'WORD', 32: 'DWORD' } as any)[w!]);
    return { v: { js: w === 1 ? `((${v.js}>>>${sh}&1)===1)` : `((${v.js}>>>${sh}&${2 ** w! - 1})>>>0)`, ty: rt, set: x => v.set!(wrapJs(t, w === 1 ? `(${x}?(${v.js}|${2 ** sh}):(${v.js}&~${2 ** sh}))` : `((${v.js}&~${(2 ** w! - 1) * 2 ** sh})|((${x})<<${sh}))`)) }, t: `.%${s.sl}${s.n}` };
  }
  tag(t: TagDef): Val {
    const A = `C.${t.area}`; const n = (t.ty as Prim).n; if (n === 'BOOL') return { js: `((${A}[${t.by}]>>${t.bi}&1)===1)`, ty: t.ty, set: v => `X.sb(${A},${t.by},${t.bi},${v})`, mem: t };
    const S: any = { SINT: 'i8', USINT: 'u8', BYTE: 'u8', CHAR: 'c8', INT: 'i16', UINT: 'u16', WORD: 'u16', DATE: 'u16', DINT: 'i32', TIME: 'i32', UDINT: 'u32', DWORD: 'u32', TIME_OF_DAY: 'u32', REAL: 'r32', LREAL: 'r64' }; const q = S[n]; if (!q) this.fail(`变量 “${t.name}” 的类型 ${tname(t.ty)} 不支持绝对寻址`); return { js: `X.g${q}(${A},${t.by})`, ty: t.ty, set: v => `X.s${q}(${A},${t.by},${v})`, mem: t };
  }
  abs(n: string, pos: number): Val {
    let m = /^%?DB(\d+)\.DB([XBWD])(\d+)(?:\.(\d))?$/i.exec(n); if (m) { const d = [...this.env.dbs.values()].find(x => x.num === +m![1] && !x.axis); if (!d) this.fail(`DB${m[1]} 不存在`, pos); return this.dbAbs(d!, 'DB' + m[2].toUpperCase(), +m[3] * 8 + (+m[4] || 0), pos); }
    const a = parseAddr(n); if (!a) this.fail(`无效的绝对地址 ${n}`, pos); return this.tag({ name: n, ty: P(({ X: 'BOOL', B: 'BYTE', W: 'WORD', D: 'DWORD' } as any)[a!.sz]), area: a!.area, by: a!.by, bi: a!.bi, addr: n });
  }
  dbAbs(d: DbDef, sl: string, bit: number, pos: number): Val {
    const { rows } = layout((d.ty as StructT).m); const w = { DBX: 1, DBB: 8, DBW: 16, DBD: 32 }[sl]!; const r = rows.find(x => x.bit === bit && x.ty.k === 'p' && PRIMS[x.ty.n].bits === w); const nm = `"${d.name}".${sl}${Math.floor(bit / 8)}${w === 1 ? '.' + bit % 8 : ''}`;
    if (!r) { if (w === 1) { const q = rows.find(x => x.ty.k === 'p' && PRIMS[x.ty.n].bits > 1 && bit >= x.bit && bit < x.bit + PRIMS[x.ty.n].bits); if (q) { const off = bit - q.bit, tot = PRIMS[(q.ty as Prim).n].bits; const by = tot / 8 - 1 - (off >> 3); return this.step(this.vr(this.pth(d.name, q.path)), { sl: 'X', n: by * 8 + (off & 7) }, pos).v; } } this.fail(`绝对地址 ${nm} 没有与任何变量对齐，请改用符号寻址`, pos); }
    const v = this.vr(this.pth(d.name, r!.path)); return v;
  }
  pth(db: string, path: string): any { return parseExpr(`"${db}".` + path.split('.').map(s => { const q = /^([^[]+)(\[.*)?$/.exec(s)!; return `"${q[1]}"${q[2] || ''}`; }).join('.')); }
  // ---- 类型转换 ----
  co(v: Val, t: Type, pos: number, what = ''): string {
    const a = v.ty; if (t.k === 'lit') return v.js;
    if (a.k === 'lit' && t.k === 'p') { const p = PRIMS[t.n]; if (p.cls === 'real') return J(t.n === 'REAL' ? Math.fround(v.lit) : v.lit); if (a.n === 'real') this.fail(`${what}实数常量不能赋给 ${tname(t)}，请使用整数或先取整`, pos); if (p.cls === 'bool') { if (v.lit === 0 || v.lit === 1) return v.lit ? 'true' : 'false'; this.fail(`${what}数字常量不能赋给 Bool，请使用 TRUE/FALSE`, pos); } if (p.cls === 'int' && (v.lit < p.min! || v.lit > p.max!)) { if (!(v.lit >= 0 && v.lit < 2 ** p.bits)) this.fail(`${what}常量 ${v.lit} 超出 ${tname(t)} 的范围 ${p.min}..${p.max}`, pos); return J(v.lit - 2 ** p.bits); } if (p.cls === 'bits' && (v.lit < -(2 ** (p.bits - 1)) || v.lit >= 2 ** p.bits)) this.fail(`${what}常量 ${v.lit} 超出 ${tname(t)} 的范围`, pos); if (p.cls === 'time' || p.cls === 'date' || p.cls === 'hw') { if (p.cls === 'time' && v.lit !== 0) this.fail(`${what}时间参数请写成 T#5s 这种格式`, pos); } if (p.cls === 'char') this.fail(`${what}数字不能赋给字符类型`, pos); return p.cls === 'bits' && v.lit < 0 ? J(v.lit + 2 ** p.bits) : J(v.lit); }
    if (same(a, t)) return v.js; if (v.lit !== undefined && a.k === 'p' && t.k === 'p' && PRIMS[a.n].cls === 'int' && PRIMS[t.n].cls === 'int' && v.lit >= PRIMS[t.n].min! && v.lit <= PRIMS[t.n].max!) return v.js;
    if (a.k === 'fb' && t.k === 'fb' && a.sys && t.sys && a.m === t.m) return v.js;
    if (!implicit(a, t)) this.fail(`${what}数据类型不匹配：${tname(a)} 不能隐式转换为 ${tname(t)}${a.k === 'p' && t.k === 'p' ? `，请使用 ${a.n}_TO_${t.n}` : ''}`, pos);
    return convJs(a, t, v.js);
  }
  as(e: Ex, t: Type, what = ''): string { return this.co(this.ex(e, t), t, e.p, what); }
  bool(e: Ex, what = '条件'): string { const v = this.ex(e, BOOL); if (!isP(v.ty, 'BOOL')) { if (v.ty.k === 'lit' && (v.lit === 0 || v.lit === 1)) return v.lit ? 'true' : 'false'; this.fail(`${what}必须是 Bool 类型，实际为 ${tname(v.ty)}`, e.p); } return v.js; }
  common(a: Val, b: Val, pos: number, op: string): Type {
    const x = a.ty, y = b.ty; if (x.k === 'lit' && y.k === 'lit') return x.n === 'real' || y.n === 'real' ? { k: 'lit', n: 'real' } : x; if (x.k === 'lit' || y.k === 'lit') { const t = x.k === 'lit' ? y : x, l = x.k === 'lit' ? x : y as any; if (t.k !== 'p') this.fail(`“${op}” 两侧类型不匹配：${tname(x)} 与 ${tname(y)}`, pos); if (l.n === 'real' && PRIMS[(t as Prim).n].cls === 'int') return REAL; return t; }
    if (same(x, y)) return x; if (x.k !== 'p' || y.k !== 'p') this.fail(`“${op}” 两侧类型不匹配：${tname(x)} 与 ${tname(y)}`, pos); const p = PRIMS[(x as Prim).n], q = PRIMS[(y as Prim).n], xn = (x as Prim).n, yn = (y as Prim).n;
    if (RANK[xn] && RANK[yn]) { const hi = RANK[xn] >= RANK[yn] ? x : y; if (p.cls === 'int' && q.cls === 'int' && p.bits === q.bits) return p.bits >= 32 ? DINT : P(p.bits === 8 ? 'INT' : 'DINT'); return hi; }
    if (p.cls === 'bits' && q.cls === 'bits') return p.bits >= q.bits ? x : y; if (p.cls === 'bits' && q.cls === 'int') return q.bits >= p.bits ? y : x; if (p.cls === 'int' && q.cls === 'bits') return p.bits >= q.bits ? x : y; if (p.cls === 'time' && q.cls === 'int') return x; if (p.cls === 'int' && q.cls === 'time') return y; if (p.cls === 'time' && q.cls === 'time') return p.bits >= q.bits ? x : y;
    this.fail(`“${op}” 两侧类型不匹配：${tname(x)} 与 ${tname(y)}`, pos);
  }
  // ---- 表达式 ----
  ex(e: Ex, want?: Type): Val {
    switch (e.t) {
      case 'lit': return { js: J(e.l.v), ty: e.l.ty, lit: e.l.v };
      case 'var': return this.vr(e);
      case 'un': { const a = this.ex(e.a, want); if (e.op === 'NOT') { if (isP(a.ty, 'BOOL')) return { js: `!${a.js}`, ty: BOOL }; if (cls(a.ty) === 'bits' || cls(a.ty) === 'int') return { js: wrapJs(a.ty.k === 'lit' ? DINT : a.ty, `(~${a.js})`), ty: a.ty.k === 'lit' ? DINT : a.ty }; this.fail('NOT 只能用于 Bool 或位序列', e.p); } if (!['int', 'real', 'time'].includes(cls(a.ty))) this.fail(`“${e.op}” 不能用于 ${tname(a.ty)}`, e.p); if (a.lit !== undefined) return { js: J(e.op === '-' ? -a.lit : a.lit), ty: a.ty, lit: e.op === '-' ? -a.lit : a.lit }; return e.op === '-' ? { js: wrapJs(a.ty, `(-${a.js})`), ty: a.ty } : a; }
      case 'bin': { const cmp = isCmp(e.op) || e.op === '='; const w = cmp ? undefined : want; return this.bin(e.op, this.ex(e.a, w), this.ex(e.b, w), e.p, e.a.p, e.b.p); }
      case 'call': return this.callEx(e, want);
    }
  }
  bin(op: string, a: Val, b: Val, pos: number, pa = pos, pb = pos): Val {
    if (op === '==') op = '=';
    if (['AND', 'OR', 'XOR'].includes(op)) { if (isP(a.ty, 'BOOL') && isP(b.ty, 'BOOL')) return { js: op === 'AND' ? `(${a.js}&&${b.js})` : op === 'OR' ? `(${a.js}||${b.js})` : `(${a.js}!==${b.js})`, ty: BOOL }; const t = this.common(a, b, pos, op); if (!['bits', 'int'].includes(cls(t))) this.fail(`${op} 不能用于 ${tname(t)}（两侧必须都是 Bool 或都是位序列）`, pos); const tt = t.k === 'lit' ? DINT : t; return { js: wrapJs(tt, `(${this.co(a, tt, pa)}${{ AND: '&', OR: '|', XOR: '^' }[op]}${this.co(b, tt, pb)})`), ty: tt }; }
    if (['=', '<>', '<', '>', '<=', '>='].includes(op)) { const jo = ({ '=': '===', '<>': '!==' } as any)[op] || op; const ca = cls(a.ty), cb = cls(b.ty); if ((ca === 'str' || ca === 'char') && (cb === 'str' || cb === 'char')) return { js: `(${a.js}${jo}${b.js})`, ty: BOOL }; if (isP(a.ty, 'BOOL') || isP(b.ty, 'BOOL')) { if (jo.length !== 3) this.fail('Bool 只能比较 = 或 <>', pos); return { js: `(${this.co(a, BOOL, pa)}${jo}${this.co(b, BOOL, pb)})`, ty: BOOL }; } const t = this.common(a, b, pos, op); if (t.k !== 'p' && t.k !== 'lit') this.fail(`不能直接比较 ${tname(t)}`, pos); return { js: `(${this.co(a, t, pa)}${jo}${this.co(b, t, pb)})`, ty: BOOL }; }
    if (cls(a.ty) === 'str' && cls(b.ty) === 'str' && op === '+') return { js: `(${a.js}+${b.js})`, ty: a.ty };
    if (op === '**') { const t = isP(a.ty, 'LREAL') || isP(b.ty, 'LREAL') ? LREAL : REAL; return { js: wrapJs(t, `Math.pow(${this.co(a, t, pa)},${this.co(b, t, pb)})`), ty: t }; }
    if (cls(a.ty) === 'time' && ['*', '/'].includes(op) && ['int'].includes(cls(b.ty))) return { js: wrapJs(a.ty, op === '*' ? `(${a.js}*${b.js})` : `X.dv(C,${a.js},${b.js})`), ty: a.ty };
    const t = this.common(a, b, pos, op); const c = cls(t); if (!['int', 'real', 'time', 'bits'].includes(c)) this.fail(`“${op}” 不能用于 ${tname(t)}`, pos);
    if (t.k === 'lit') { const x = a.lit, y = b.lit; if ((op === '/' || op === 'MOD') && !y) this.fail('除数为 0', pos); const r = op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : op === '/' ? (t.n === 'int' ? Math.trunc(x / y) : x / y) : x % y; return { js: J(r), ty: t, lit: r }; }
    const x = this.co(a, t, pa), y = this.co(b, t, pb);
    if (op === '/') return c === 'real' ? { js: wrapJs(t, `X.dr(C,${x},${y})`), ty: t } : { js: wrapJs(t, `X.dv(C,${x},${y})`), ty: t }; if (op === 'MOD') { if (c === 'real') this.fail('MOD 只能用于整数', pos); return { js: `X.md(C,${x},${y})`, ty: t }; }
    if (op === '*' && PRIMS[(t as Prim).n].bits === 32 && c !== 'real') return { js: wrapJs(t, `Math.imul(${x},${y})`), ty: t }; return { js: wrapJs(t, `(${x}${op}${y})`), ty: t };
  }
  // ---- 函数调用 ----
  callEx(e: Ex & { t: 'call' }, want?: Type): Val {
    const f = e.f, args = e.args;
    const bf = f.sc === 'bare' && !f.path.length ? baseFn(f.n) : undefined; if (bf) return this.builtin(bf, { pos: e.p, list: args, get: (n, i) => { const nm = args.find(a => a.n?.toUpperCase() === n); if (nm) return nm.v; const a = args[i]; return a && a.n === undefined ? a.v : undefined; } }, want);
    const fc = (f.sc === 'glob' || f.sc === 'bare') && !f.path.length ? this.env.fcs.get(f.n.toLowerCase()) : undefined;
    if (fc) { const c = this.fcCall(fc, args, e.p); if (!c.ret) this.fail(`函数 “${fc.name}” 没有返回值，不能用在表达式中`, e.p); return { js: `(()=>{${c.pre}return ${c.ret!.js};})()`, ty: c.ret!.ty }; }
    this.fail(`“${f.n}” 不是可用的函数`, f.p);
  }
  argFor(args: Arg[], ifc: TM[], pos: number, nm: string): Map<string, Arg> {
    const m = new Map<string, Arg>(); const ins = ifc.filter(x => x.sec === 'in' || x.sec === 'inout'); args.forEach((a, i) => { let t: TM | undefined; if (a.n) { t = ifc.find(x => x.name.toLowerCase() === a.n!.toLowerCase() && x.sec && x.sec !== 'stat'); if (!t) this.fail(`“${nm}” 没有参数 “${a.n}”`, a.p); } else { t = ins[i]; if (!t) this.fail(`“${nm}” 的参数过多`, a.p); } if (t!.sec === 'out' && a.d !== '=>') this.fail(`输出参数 “${t!.name}” 应使用 “=>”`, a.p); if (t!.sec !== 'out' && a.d === '=>') this.fail(`输入参数 “${t!.name}” 应使用 “:=”`, a.p); if (m.has(t!.name)) this.fail(`参数 “${t!.name}” 重复`, a.p); m.set(t!.name, a); }); void pos; return m;
  }
  setTo(e: Ex, from: Val, what: string): string { if (e.t !== 'var') this.fail(`${what}必须是变量`, e.p); const l = this.vr(e as any); if (!l.set) this.fail(`${what}不可写入`, e.p); this.note(l, e.p); if (['s', 'a', 'fb'].includes(l.ty.k)) { if (!same(from.ty, l.ty)) this.fail(`${what}数据类型不匹配：${tname(from.ty)} → ${tname(l.ty)}`, e.p); return `X.cp(${l.js},${from.js});`; } return l.set!(this.co(from, l.ty, e.p, what)) + ';'; }
  note(l: Val, _p: number) { if (l.lit !== undefined) this.fail('常量不能被赋值', _p); }
  fcCall(b: Block, args: Arg[], pos: number): { pre: string; ret?: Val } {
    const ifc = this.env.iface(b), m = this.argFor(args, ifc, pos, b.name), L = this.id('L'); let pre = `const ${L}=C.mk(${J(b.name)});`, post = '';
    for (const t of ifc) { const a = m.get(t.name); if (!a) { if (t.sec === 'in' || t.sec === 'inout') this.fail(`调用 “${b.name}” 缺少参数 “${t.name}”`, pos); continue; } const slot = `${L}[${J(t.name)}]`; if (t.sec === 'in') { const v = this.ex(a.v, t.ty); pre += ['s', 'a', 'fb'].includes(t.ty.k) ? (same(v.ty, t.ty) ? `${slot}=${v.js};` : this.fail(`参数 “${t.name}” 数据类型不匹配：${tname(v.ty)} → ${tname(t.ty)}`, a.p)) : `${slot}=${this.co(v, t.ty, a.p, `参数 “${t.name}” `)};`; } else if (t.sec === 'inout') { const r = this.io(a, t, slot); pre += r[0]; post += r[1]; } else post += this.setTo(a.v, { js: slot, ty: t.ty }, `输出参数 “${t.name}” `); }
    const rt = ifc.find(x => x.name === 'Ret_Val'); return { pre: pre + `C.call(${J(b.name)},${L});` + post, ret: rt ? { js: `${L}["Ret_Val"]`, ty: rt.ty } : undefined };
  }
  io(a: Arg, t: TM, slot: string): [string, string] { if (a.v.t !== 'var') this.fail(`InOut 参数 “${t.name}” 必须连接变量，不能是常量或表达式`, a.p); const v = this.vr(a.v as any); if (['s', 'a', 'fb'].includes(t.ty.k)) { if (!same(v.ty, t.ty)) this.fail(`参数 “${t.name}” 数据类型不匹配：${tname(v.ty)} → ${tname(t.ty)}`, a.p); return [`${slot}=${v.js};`, '']; } if (!v.set) this.fail(`InOut 参数 “${t.name}” 不可写`, a.p); if (!same(v.ty, t.ty)) this.fail(`InOut 参数 “${t.name}” 类型必须一致：${tname(v.ty)} → ${tname(t.ty)}`, a.p); return [`${slot}=${v.js};`, v.set!(slot) + ';']; }
  /** FB / 系统 FB 调用。inst 为背景数据 */
  fbCall(inst: Val, method: string | undefined, args: Arg[], pos: number): string {
    const ty = inst.ty as FbT; let ifc = ty.m, run: string; const J1 = this.id('J');
    if (ty.sys) { const M = method?.toUpperCase(); let fn = M || ty.name; if (/^(TON|TOF|TP|TONR|CTU|CTD|CTUD)_/.test(fn)) fn = fn.split('_')[0]; if (/^IEC_/.test(fn)) this.fail(`请用 .TON / .TOF / .TP / .CTU 等方法调用 ${tname(ty)}，例如 "DB".TON(IN:=…, PT:=…)`, pos); const T: any = { TON: 1, TOF: 1, TP: 1, TONR: 1 }, Ct: any = { CTU: 1, CTD: 1, CTUD: 1 }; const isT = ty.m.some(x => x.name === 'ET'), isC = ty.m.some(x => x.name === 'CV') && ty.m.some(x => x.name === 'QU'); if (M && !(isT && T[M]) && !(isC && Ct[M])) this.fail(`${tname(ty)} 不支持 .${method}()`, pos); if (Ct[fn]) { const q = fn === 'CTD' ? 'QD' : 'QU'; args = args.map(a => a.n?.toUpperCase() === 'Q' ? { ...a, n: q } : a); } if (fn === 'TONR' && !ifc.some(x => x.name === 'R')) ifc = [...ifc, { name: 'R', ty: BOOL, sec: 'in' }]; run = `C.sys.${fn}(${J1},C);`; }
    else { if (method) this.fail(`“${ty.name}” 没有方法 ${method}`, pos); run = `C.call(${J(ty.name)},${J1});`; }
    const m = this.argFor(args, ifc, pos, tname(ty)); let pre = `{const ${J1}=${inst.js};`, post = '';
    for (const t of ifc) { const a = m.get(t.name); if (!a) { if (t.sec === 'inout') this.fail(`调用 ${tname(ty)} 缺少 InOut 参数 “${t.name}”`, pos); continue; } const slot = `${J1}[${J(t.name)}]`; if (t.sec === 'in') { const v = this.ex(a.v, t.ty); if (['s', 'a', 'fb'].includes(t.ty.k)) { if (!same(v.ty, t.ty)) this.fail(`参数 “${t.name}” 数据类型不匹配：${tname(v.ty)} → ${tname(t.ty)}`, a.p); pre += `X.cp(${slot},${v.js});`; } else pre += `${slot}=${this.co(v, t.ty, a.p, `参数 “${t.name}” `)};`; } else if (t.sec === 'inout') { const r = this.io(a, t, slot); pre += r[0]; post += r[1]; } else post += this.setTo(a.v, { js: slot, ty: t.ty }, `输出参数 “${t.name}” `); }
    return pre + run + post + '}';
  }
  builtin(n: string, A: Args, want?: Type): Val {
    const need = (k: string, i: number): Ex => { const a = A.get(k, i); if (!a) this.fail(`${n} 缺少参数 ${k}`, A.pos); return a!; }; const V = (k: string, i: number, w?: Type) => this.ex(need(k, i), w); const F = A.ty;
    const num = (v: Val, k: string) => { if (!['int', 'real', 'time', 'bits'].includes(cls(v.ty))) this.fail(`${n} 的参数 ${k} 必须是数值，实际为 ${tname(v.ty)}`, A.pos); return v; };
    const many = (pref: string, from = 1): Val[] => { const r: Val[] = []; for (let i = 0; ; i++) { const a = A.get(pref + (i + from), i); if (!a) break; r.push(num(this.ex(a, F), pref + (i + from))); } if (r.length < 2) this.fail(`${n} 至少需要 2 个输入`, A.pos); return r; };
    const ct = (vs: Val[]): Type => F || vs.map(v => v.ty).reduce((a, _, i) => i ? this.common({ js: '', ty: a, lit: a.k === 'lit' ? 0 : undefined }, vs[i], A.pos, n) : a, vs[0].ty); const fin = (t: Type): Type => t.k === 'lit' ? (want && want.k === 'p' && ['int', 'real'].includes(cls(want)) ? want : t.n === 'int' ? DINT : REAL) : t; const rt = (v: Val): Type => F || (v.ty.k === 'p' && v.ty.n === 'LREAL' ? LREAL : REAL);
    if (MATH1[n]) { const v = num(V('IN', 0), 'IN'), t = rt(v); return { js: wrapJs(t, MATH1[n].replace('#', this.co(v, t, A.pos))), ty: t }; }
    const cv = /^(.+)_TO_(.+)$/.exec(n); if (cv) { if (cv[1] === 'BCD16' || cv[2] === 'BCD16') { const v = V('IN', 0); return cv[1] === 'BCD16' ? { js: `X.fromBcd(${v.js})`, ty: INT } : { js: `X.toBcd(${v.js})`, ty: P('WORD') }; } let src: Type | undefined, dst: Type; try { dst = parseType(cv[2]); src = parseType(cv[1]); } catch { return this.fail(`未知的转换函数 ${n}`, A.pos); } const v = V('IN', 0); if (v.ty.k === 'lit' || !same(v.ty, src)) { const s = this.co(v, src!, A.pos, `${n}: `); return { js: convAny(src!, dst, s, A.pos), ty: dst }; } return { js: convAny(src!, dst, v.js, A.pos), ty: dst }; }
    switch (n) {
      case 'ADD': case 'SUB': case 'MUL': case 'DIV': case 'MOD': case 'AND': case 'OR': case 'XOR': { const op = ({ ADD: '+', SUB: '-', MUL: '*', DIV: '/' } as any)[n] || n; const vs = many('IN').map(v => F ? { js: this.co(v, F, A.pos), ty: F } : v); return vs.reduce((a, b) => this.bin(op, a, b, A.pos)); }
      case 'ABS': case 'NEG': { const v = num(V('IN', 0, F), 'IN'), t = F || fin(v.ty); return { js: wrapJs(t, n === 'ABS' ? `Math.abs(${this.co(v, t, A.pos)})` : `(-${this.co(v, t, A.pos)})`), ty: t }; }
      case 'INV': { const v = V('IN', 0); const t = v.ty.k === 'lit' ? DINT : v.ty; return { js: wrapJs(t, `(~${v.js})`), ty: t }; }
      case 'MIN': case 'MAX': { const vs = many('IN'), t = fin(ct(vs)); return { js: `Math.${n.toLowerCase()}(${vs.map(v => this.co(v, t, A.pos)).join(',')})`, ty: t }; }
      case 'LIMIT': { const vs = [V('MN', 0, F), V('IN', 1, F), V('MX', 2, F)].map(v => num(v, '')), t = fin(ct(vs)); const [a, b, c] = vs.map(v => this.co(v, t, A.pos)); return { js: `Math.min(${c},Math.max(${a},${b}))`, ty: t }; }
      case 'IN_RANGE': case 'OUT_RANGE': { const vs = [V('MIN', 0), V('VAL', 1), V('MAX', 2)], t = ct(vs); const [a, b, c] = vs.map(v => this.co(v, t, A.pos)); return { js: n[0] === 'I' ? `(${a}<=${b}&&${b}<=${c})` : `(${b}<${a}||${b}>${c})`, ty: BOOL }; }
      case 'SEL': { const g = this.bool(need('G', 0), 'G '), vs = [V('IN0', 1, want), V('IN1', 2, want)]; if (cls(vs[0].ty) === 'str' || isP(vs[0].ty, 'BOOL')) return { js: `(${g}?${vs[1].js}:${vs[0].js})`, ty: vs[0].ty }; const t = fin(ct(vs)); return { js: `(${g}?${this.co(vs[1], t, A.pos)}:${this.co(vs[0], t, A.pos)})`, ty: t }; }
      case 'MUX': { const k = this.as(need('K', 0), DINT), vs: Val[] = []; for (let i = 0; ; i++) { const a = A.get('IN' + i, i + 1); if (!a) break; vs.push(this.ex(a, want)); } const el = A.get('ELSE', 99) || A.get('INELSE', 99); if (!vs.length) this.fail('MUX 缺少输入', A.pos); const all = el ? [...vs, this.ex(el, want)] : vs, t = fin(ct(all)); return { js: `([${vs.map(v => this.co(v, t, A.pos)).join(',')}][${k}]??${this.co(all[all.length - 1], t, A.pos)})`, ty: t }; }
      case 'NORM_X': { const vs = [V('MIN', 0), V('VALUE', 1), V('MAX', 2)], t = F || (() => { const c = ct(vs); return c.k === 'lit' ? REAL : c; })(); const r = want && isP(want, 'LREAL') ? LREAL : REAL; const [a, b, c] = vs.map(v => this.co(v, t, A.pos)); return { js: wrapJs(r, `X.norm(C,${a},${b},${c})`), ty: r }; }
      case 'SCALE_X': { const a = V('MIN', 0, want), b = V('VALUE', 1, REAL), c = V('MAX', 2, want); const t = F || (want && want.k === 'p' && ['int', 'real', 'bits', 'time'].includes(cls(want)) ? want : fin(ct([a, c]))); const s = `X.scale(${this.co(a, t, A.pos)},${this.co(b, LREAL, A.pos)},${this.co(c, t, A.pos)})`; return { js: cls(t) === 'real' ? wrapJs(t, s) : wrapJs(t, `X.rnd(${s})`), ty: t }; }
      case 'ROUND': case 'TRUNC': case 'CEIL': case 'FLOOR': { const v = num(V('IN', 0), 'IN'); const t = want && want.k === 'p' && ['int', 'real', 'bits'].includes(cls(want)) ? want : DINT; return { js: wrapJs(t, `${{ ROUND: 'X.rnd', TRUNC: 'Math.trunc', CEIL: 'Math.ceil', FLOOR: 'Math.floor' }[n]}(${v.js})`), ty: t }; }
      case 'CONVERT': { const v = V('IN', 0, want); const t = want || fin(v.ty); if (v.ty.k === 'lit') return { js: this.co(v, t, A.pos), ty: t }; return { js: convAny(v.ty, t, v.js, A.pos), ty: t }; }
      case 'MOVE': return V('IN', 0, want);
      case 'SHL': case 'SHR': case 'ROL': case 'ROR': { const v = V('IN', 0, F || want), N = this.as(need('N', 1), DINT), t = F || (v.ty.k === 'lit' ? (want && want.k === 'p' ? want : P('WORD')) : v.ty); if (!['bits', 'int'].includes(cls(t))) this.fail(`${n} 只能用于位序列或整数`, A.pos); return { js: wrapJs(t, `X.${n.toLowerCase()}(${this.co(v, t, A.pos)},${N},${PRIMS[(t as Prim).n].bits})`), ty: t }; }
      case 'SWAP': { const v = V('IN', 0), t = v.ty.k === 'p' ? v.ty : P('WORD'); return { js: `X.swap(${v.js},${PRIMS[t.n].bits})`, ty: t }; }
      case 'CONCAT': { const vs: Val[] = []; for (let i = 0; ; i++) { const a = A.get('IN' + (i + 1), i); if (!a) break; vs.push(this.ex(a)); } return { js: `[${vs.map(v => v.js).join(',')}].join('')`, ty: { k: 'str', len: 254 } }; }
      case 'LEN': return { js: `${V('IN', 0).js}.length`, ty: INT }; case 'LEFT': return { js: `${V('IN', 0).js}.slice(0,${this.as(need('L', 1), DINT)})`, ty: { k: 'str', len: 254 } }; case 'RIGHT': return { js: `X.right(${V('IN', 0).js},${this.as(need('L', 1), DINT)})`, ty: { k: 'str', len: 254 } };
      case 'MID': return { js: `${V('IN', 0).js}.substr(${this.as(need('P', 2), DINT)}-1,${this.as(need('L', 1), DINT)})`, ty: { k: 'str', len: 254 } }; case 'FIND': return { js: `(${V('IN1', 0).js}.indexOf(${V('IN2', 1).js})+1)`, ty: INT };
      case 'DELETE': return { js: `X.del(${V('IN', 0).js},${this.as(need('L', 1), DINT)},${this.as(need('P', 2), DINT)})`, ty: { k: 'str', len: 254 } }; case 'INSERT': return { js: `X.ins(${V('IN1', 0).js},${V('IN2', 1).js},${this.as(need('P', 2), DINT)})`, ty: { k: 'str', len: 254 } }; case 'REPLACE': return { js: `X.rep(${V('IN1', 0).js},${V('IN2', 1).js},${this.as(need('L', 2), DINT)},${this.as(need('P', 3), DINT)})`, ty: { k: 'str', len: 254 } };
      case 'UPPER_BOUND': case 'LOWER_BOUND': { const v = V('ARR', 0); if (v.ty.k !== 'a') this.fail(`${n} 的 ARR 必须是数组`, A.pos); const r = n[0] === 'U' ? (v.ty as Arr).hi : (v.ty as Arr).lo; return { js: String(r), ty: DINT, lit: r }; }
      case 'T_ADD': case 'T_SUB': case 'T_DIFF': return this.bin(n === 'T_ADD' ? '+' : '-', V('IN1', 0), V('IN2', 1), A.pos);
      case 'RUNTIME': { const m = need('MEM', 0); const v = this.vr(m as any); return { js: `X.runtime(C,()=>${v.js},v=>{${v.set!('v')}})`, ty: LREAL }; }
      case 'RD_LOC_T': case 'RD_SYS_T': { const o = need('OUT', 0); return { js: `(${this.setTo(o, { js: 'C.dtl()', ty: DTL_T }, 'OUT ').replace(/;$/, '')},0)`, ty: INT }; }
      case 'MOVE_BLK': case 'FILL_BLK': case 'BLKMOV': { const s = V('IN', 0), d = V('OUT', 2), c = this.as(need('COUNT', 1), DINT); if (!d.arr || (n !== 'FILL_BLK' && !s.arr)) this.fail(`${n} 的 IN/OUT 必须是数组元素，例如 #arr[0]`, A.pos); return n === 'FILL_BLK' ? { js: `X.fill(C,${this.co(s, d.ty, A.pos)},${c},${d.arr!.js},${d.arr!.i})`, ty: INT } : { js: `X.blk(C,${s.arr!.js},${s.arr!.i},${c},${d.arr!.js},${d.arr!.i})`, ty: INT }; }
      case 'INC': case 'DEC': { const e = need('IN_OUT', 0), v = this.vr(e as any); return { js: `(${v.set!(this.bin(n === 'INC' ? '+' : '-', v, { js: '1', ty: { k: 'lit', n: 'int' }, lit: 1 }, A.pos).js)},0)`, ty: INT }; }
      case 'RESET_TIMER': return { js: `C.sys.RT(${V('TIMER', 0).js},C)`, ty: INT }; case 'PRESET_TIMER': return { js: `(${V('TIMER', 1).js}.PT=${this.as(need('PT', 0), TIME)},0)`, ty: INT };
    }
    this.fail(`暂不支持的指令 ${n}`, A.pos);
  }
  // ---- SCL 语句 ----
  lines: number[] = []; line(p: number) { let a = 0, b = this.lines.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.lines[m] <= p) a = m; else b = m - 1; } return a + 1; }
  rec(p: number, f: () => string, after = true): string { const o = this.recs; this.recs = []; let code: string; let r: Val[]; try { code = f(); } finally { r = this.recs; this.recs = o; } return after ? code + this.recJs(p, r) : this.recJs(p, r) + code; }
  recJs(p: number, r: Val[]): string { const ln = this.line(p); let s = ''; const seen = new Set<string>(); for (const v of r) { if (!v.txt || seen.has(v.txt)) continue; seen.add(v.txt); const k = this.vals.length; this.vals.push({ key: `L${ln}`, line: ln, txt: v.txt, ty: v.ty }); s += `V[${k}]=${v.js};`; } return s ? `if(on){${s}}` : ''; }
  stmts(b: St[]): string { let s = ''; for (const x of b) { try { s += this.stmt(x) + '\n'; } catch (e: any) { if (!(e instanceof PlcError)) throw e; this.err(e); } } return s; }
  err(e: PlcError, extra: Partial<Msg> = {}) { const ln = this.lines.length ? this.line(e.pos) : undefined; this.msgs.push({ sev: 'error', block: this.b.name, text: e.message, line: ln, col: ln ? e.pos - this.lines[ln - 1] + 1 : undefined, pos: e.pos, ...extra }); }
  stmt(x: St): string {
    switch (x.t) {
      case 'as': return this.rec(x.p, () => { if (x.l.t !== 'var') this.fail('赋值左侧必须是变量', x.p); const l = this.vr(x.l as any); if (l.lit !== undefined) this.fail('常量不能被赋值', x.p); if (!l.set) this.fail('不能给整个数据块赋值', x.p); let r = this.ex(x.r, l.ty); if (x.op !== ':=') r = this.bin(x.op[0], l, r, x.p); if (['s', 'a', 'fb'].includes(l.ty.k)) { if (!same(l.ty, r.ty)) this.fail(`数据类型不匹配：${tname(r.ty)} 不能赋给 ${tname(l.ty)}`, x.r.p); return `X.cp(${l.js},${r.js});`; } let js = this.co(r, l.ty, x.r.p); if (l.ty.k === 'str' && l.ty.len !== 254) js = `${js}.slice(0,${l.ty.len})`; return l.set!(js) + ';'; });
      case 'call': return this.rec(x.p, () => this.callSt(x.c as any));
      case 'if': { const go = (i: number): string => { if (i === x.c.length) return x.el ? this.stmts(x.el) : ''; const c = x.c[i]; const cc = this.rec(c.e.p, () => `const c${i}=${this.bool(c.e)};`); return `{${cc}if(c${i}){${this.stmts(c.b)}}else{${go(i + 1)}}}`; }; return go(0); }
      case 'case': { const c = this.id('c'); let r = this.rec(x.e.p, () => { const v = this.ex(x.e); if (!['int', 'bits'].includes(cls(v.ty))) this.fail('CASE 的选择表达式必须是整数', x.e.p); return `const ${c}=${v.js};`; }); let first = true; for (const k of x.c) { const cond = k.l.map(([a, b]) => { const va = this.ex(a), vb = b && this.ex(b); if (va.lit === undefined || (vb && vb.lit === undefined)) this.fail('CASE 标号必须是常量', a.p); return vb ? `(${c}>=${va.js}&&${c}<=${vb.js})` : `${c}===${va.js}`; }).join('||'); r += `${first ? '' : 'else '}if(${cond}){${this.stmts(k.b)}}`; first = false; } if (x.el) r += first ? `{${this.stmts(x.el)}}` : `else{${this.stmts(x.el)}}`; return `{${r}}`; }
      case 'for': { const v = this.vr(x.v as any); if (cls(v.ty) !== 'int') this.fail('FOR 循环变量必须是整数', x.v.p); const e = this.id('e'), s = this.id('s'); const step = x.by ? this.as(x.by, v.ty) : '1'; return this.rec(x.p, () => `{${v.set!(this.as(x.a, v.ty))};const ${e}=${this.as(x.b, v.ty)},${s}=${step};`) + `for(;${s}>=0?${v.js}<=${e}:${v.js}>=${e};${v.set!(`${v.js}+${s}`)}){X.wd(C);${this.stmts(x.s)}}}`; }
      case 'while': return `while(${this.bool(x.e)}){X.wd(C);${this.stmts(x.s)}}`; case 'repeat': return `do{X.wd(C);${this.stmts(x.s)}}while(!(${this.bool(x.e)}));`;
      case 'exit': return 'break;'; case 'cont': return 'continue;'; case 'ret': return 'return;'; default: return '';
    }
  }
  callSt(c: Ex & { t: 'call' }): string {
    const en = c.args.find(a => a.n?.toUpperCase() === 'EN' && a.d === ':='), eno = c.args.find(a => a.n?.toUpperCase() === 'ENO' && a.d === '=>'); if (!en && !eno) return this.callS(c); const js = `C.eno=true;` + this.callS({ ...c, args: c.args.filter(a => a !== en && a !== eno) }); const o = eno && this.ex(eno.v); if (o && !o.set) this.fail('ENO 必须连接 Bool 变量', eno!.p); const out = o ? o.set!('C.eno') + ';' : ''; return en ? `if(${this.bool(en.v, 'EN ')}){${js}}else{C.eno=false;}${out}` : js + out;
  }
  private callS(c: Ex & { t: 'call' }): string {
    const f = c.f, k = f.n.toLowerCase();
    if (f.sc !== 'loc' && !f.path.length) { const fc = this.env.fcs.get(k); if (fc) return `{${this.fcCall(fc, c.args, c.p).pre}}`; if (this.env.fbs.has(k) && !this.env.dbs.has(k)) this.fail(`调用函数块 “${f.n}” 需要背景数据块：请用背景 DB 名称调用，或声明为多重实例`, f.p); if (f.sc === 'bare' && baseFn(f.n)) return this.callEx(c).js + ';'; }
    const path = [...f.path]; let method: string | undefined; const last = path[path.length - 1]; if (last && 'm' in last && /^(TON|TOF|TP|TONR|CTU|CTD|CTUD)$/i.test(last.m)) { path.pop(); method = last.m; }
    const inst = this.vr({ ...f, path } as any); if (inst.ty.k !== 'fb') this.fail(`${inst.txt || f.n} 不是函数块实例，不能调用`, f.p); return this.fbCall(inst, method, c.args, c.p);
  }
  scl(code: string): string { this.lines = [0]; for (let i = 0; i < code.length; i++) if (code[i] === '\n') this.lines.push(i + 1); return this.stmts(parseBody(code)); }
  // ---- 梯形图 ----
  net = 0; fl(id: number) { let k = this.flow.get(id); if (k === undefined) { k = this.fn; this.fn += 2; this.flow.set(id, k); } return k; }
  mon(id: number, key: string, v: Val): string { if (['s', 'a', 'fb'].includes(v.ty.k) || v.lit !== undefined) return ''; const k = this.vals.length; this.vals.push({ key: `${id}:${key}`, txt: v.txt || '', ty: v.ty }); this.vk.set(`${id}:${key}`, k); return `if(on)V[${k}]=${v.js};`; }
  opd(s: string | undefined, what: string): Ex { if (!s || !s.trim() || /^<?\?+/.test(s)) this.fail(`${what}未指定操作数`); const e = parseExpr(s!); if (e.t !== 'var' && e.t !== 'lit') this.fail(`${what}必须是变量或常量`); return e; }
  static lbl = new Map<string, number>();
  lad(nets: Block['nets'], labels = new Map<string, number>()): string {
    nets!.forEach((n, i) => walk(n.s, e => { if (e.t === 'O' && e.op === 'LABEL' && e.a) labels.set(e.a.toLowerCase(), i); })); const jmp = nets!.some(n => { let j = false; walk(n.s, e => { if (e.op === 'JMP' || e.op === 'JMPN') j = true; }); return j; });
    const parts = nets!.map((n, i) => { this.net = i; this.lab = labels; return `/*N${i + 1}*/${n.s.length ? this.ser(n.s, 'true').code : ''}`; }); if (!jmp) return parts.join('\n'); return `let pc=0;NW:for(;;){X.wd(C);switch(pc){${parts.map((c, i) => `case ${i}:{${c}}`).join('\n')}}break;}`;
  }
  lab = new Map<string, number>();
  ser(s: Elem[], pin: string): { code: string; out: string } {
    let code = '', p = pin; const groups: [Elem, string][][] = []; let lastTap = -2;
    s.forEach((e, i) => { if (e.t === 'T') { if (lastTap === i - 1) groups[groups.length - 1].push([e, p]); else groups.push([[e, p]]); lastTap = i; return; } try { const r = this.elem(e, p, i === s.length - 1); code += r.code; p = r.out; } catch (x: any) { if (!(x instanceof PlcError)) throw x; this.msgs.push({ sev: 'error', block: this.b.name, net: this.net, el: e.id, text: x.message }); } });
    for (const [e, q] of groups.reverse().flat()) { const k = this.fl(e.id); if (!e.s!.length) this.msgs.push({ sev: 'error', block: this.b.name, net: this.net, el: e.id, text: '打开的分支没有连接任何指令，请放入线圈/功能框，或关闭该分支' }); else { const l = e.s![e.s!.length - 1]; if (l.t === 'C') this.msgs.push({ sev: 'error', block: this.b.name, net: this.net, el: l.id, text: '分支不完整：未以线圈或功能框结束，也没有闭合到主路径' }); } code += `F[${k}]=${q}?1:0;` + this.ser(e.s!, q).code; }
    return { code, out: p };
  }
  elem(e: Elem, p: string, _last: boolean): { code: string; out: string } {
    const k = this.fl(e.id), o = this.id('p'); const fin = (c: string, v: string) => ({ code: `F[${k}]=${p}?1:0;${c}const ${o}=${v};F[${k + 1}]=${o}?1:0;\n`, out: o });
    if (e.t === 'P') { let c = ''; const os: string[] = []; for (const b of e.br!) { const r = this.ser(b, p); c += r.code; os.push(r.out); } return fin(c, os.map(x => `${x}`).join('||')); }
    if (e.t === 'C') {
      if (e.op === 'NOT') return fin('', `!${p}`); const a = this.ex(this.opd(e.a, '触点'), BOOL);
      if (isCmp(e.op)) { const b = this.ex(this.opd(e.b, '比较触点')); let r: Val; const m = this.mon(e.id, 'a', a) + this.mon(e.id, 'b', b); if (e.ty) { const t = parseType(e.ty); r = this.bin(e.op!, { js: this.co(a, t, 0), ty: t }, { js: this.co(b, t, 0), ty: t }, 0); } else r = this.bin(e.op!, a, b, 0); return fin(m, `${p}&&${r.js}`); }
      if (!isP(a.ty, 'BOOL')) this.fail(`触点操作数必须是 Bool，“${e.a}” 为 ${tname(a.ty)}`); const m = this.mon(e.id, 'a', a);
      if (e.op === 'P' || e.op === 'N') { const b = this.ex(this.opd(e.b, '边沿存储位')); if (!isP(b.ty, 'BOOL') || !b.set) this.fail('边沿存储位必须是可写的 Bool（M 位、DB 位或 Static）'); const v = this.id('v'), q = this.id('q'); return fin(`${m}const ${v}=${a.js},${q}=${e.op === 'P' ? `${v}&&!${b.js}` : `!${v}&&${b.js}`};${b.set!(v)};${this.mon(e.id, 'b', b)}`, `${p}&&${q}`); }
      return fin(m, `${p}&&${e.op === 'NC' ? '!' : ''}${a.js}`);
    }
    if (e.t === 'O') {
      if (e.op === 'LABEL') return fin('', p); if (e.op === 'RET') return { code: `F[${k}]=${p}?1:0;if(${p})return;const ${o}=${p};\n`, out: o };
      if (e.op === 'JMP' || e.op === 'JMPN') { const t = this.lab.get((e.a || '').toLowerCase()); if (t === undefined) this.fail(`跳转标签 “${e.a || ''}” 不存在`); return { code: `F[${k}]=${p}?1:0;if(${e.op === 'JMP' ? '' : '!'}${p}){pc=${t};continue NW;}const ${o}=${p};\n`, out: o }; }
      const a = this.ex(this.opd(e.a, '线圈')); if (e.op === 'RT') { if (a.ty.k !== 'fb') this.fail('RT 需要指定定时器数据'); return fin(`if(${p})C.sys.RT(${a.js},C);`, p); }
      if (!isP(a.ty, 'BOOL')) this.fail(`线圈操作数必须是 Bool，“${e.a}” 为 ${tname(a.ty)}`); if (!a.set) this.fail('线圈操作数不可写入'); if (a.mem?.area === 'I') this.msgs.push({ sev: 'warn', block: this.b.name, net: this.net, el: e.id, text: `线圈写入了输入地址 ${e.a}，下个周期会被过程映像覆盖` });
      const m = this.mon(e.id, 'a', a); switch (e.op) {
        case '=': case '/=': { const t = a.txt!; if (this.wr.has(t)) this.msgs.push({ sev: 'warn', block: this.b.name, net: this.net, el: e.id, text: `双线圈：${t} 已在程序段 ${this.wr.get(t)! + 1} 中赋值，后面的会覆盖前面的` }); else this.wr.set(t, this.net); return fin(`${a.set!(e.op === '=' ? p : `!${p}`)};${m}`, p); }
        case 'S': return fin(`if(${p})${a.set!('true')};${m}`, p); case 'R': return fin(`if(${p})${a.set!('false')};${m}`, p);
        case 'P': case 'N': { const b = this.ex(this.opd(e.b, '边沿存储位')); if (!b.set || !isP(b.ty, 'BOOL')) this.fail('边沿存储位必须是可写的 Bool'); return fin(`${a.set!(e.op === 'P' ? `${p}&&!${b.js}` : `!${p}&&${b.js}`)};${b.set!(p)};${m}`, p); }
        case 'SET_BF': case 'RESET_BF': { const n = this.as(this.opd(e.b, '位数'), DINT); const v = e.op === 'SET_BF'; if (a.mem) return fin(`if(${p})X.bf(C.${a.mem.area},${a.mem.by * 8 + a.mem.bi},${n},${v});${m}`, p); if (a.arr) return fin(`if(${p})X.fill(C,${v},${n},${a.arr.js},${a.arr.i});${m}`, p); this.fail('SET_BF/RESET_BF 需要 I/Q/M 位地址或 Bool 数组元素'); }
      } this.fail('未知线圈类型 ' + e.op);
    }
    return this.box(e, p, k, o, fin);
  }
  box(e: Elem, p: string, _k: number, _o: string, fin: (c: string, v: string) => { code: string; out: string }): { code: string; out: string } {
    const pins = e.pins || {}, U = (e.name || '').toUpperCase(), ins: Instr | undefined = INSTR[U]; let pre = ''; if (!e.name) this.fail('空功能框：请双击输入指令名称');
    const pv = (n: string, ty: Type | undefined): Ex | undefined => { const q = pins[n]; if (!q) return; if (q.s) { const r = this.ser(q.s, 'true'); pre += r.code; return this.raw(r.out); } if (!q.o || /^<?\?+/.test(q.o)) return; const x = this.opd(q.o, `引脚 ${n} `); if (q.neg) return { t: 'un', op: 'NOT', a: x, p: 0 }; void ty; return x; };
    const user = this.env.fbs.get(U.toLowerCase()) || this.env.fcs.get(U.toLowerCase());
    const mk = (ifc: { name: string; sec?: string; ty: Type }[], main: string | undefined, req: (n: string) => boolean): { args: Arg[]; m: string } => { const args: Arg[] = []; let m = ''; for (const t of ifc) { if (!t.sec || t.sec === 'stat') continue; if (t.name === main) { args.push({ n: t.name, d: ':=', v: this.raw(p), p: 0 }); continue; } const x = pv(t.name, t.ty); if (!x) { if (req(t.name)) this.fail(`参数 “${t.name}” 未互连`); continue; } args.push({ n: t.name, d: t.sec === 'out' ? '=>' : ':=', v: x, p: 0 }); if (x.t === 'var' && !(x as any).raw) m += this.mon(e.id, t.name, this.vr(x as any)); } return { args, m }; };
    if (user && !ins) {
      const ifc = this.env.iface(user); let body: string, m: string;
      if (user.kind === 'FC') { const r = mk(ifc, undefined, n => ifc.find(x => x.name === n)!.sec !== 'out'); m = r.m; body = `{${this.fcCall(user, r.args, 0).pre}}`; } else { if (!e.inst) this.fail(`调用 “${user.name}” 需要指定背景数据块`); const iv = this.ex(this.opd(e.inst, '背景数据')); if (iv.ty.k !== 'fb' || iv.ty.name.toLowerCase() !== user.name.toLowerCase()) this.fail(`背景 ${e.inst} 不是 “${user.name}” 的实例`); const r = mk(ifc, undefined, n => ifc.find(x => x.name === n)!.sec === 'inout'); m = r.m; body = this.fbCall(iv, undefined, r.args, 0); }
      return fin(`${pre}C.eno=true;if(${p}){${body}}${m}`, `${p}&&C.eno`);
    }
    if (!ins) this.fail(`未知的指令或块 “${e.name}”`); const name = ins!.n.toUpperCase();
    if (ins!.inst) {
      if (!e.inst) this.fail(`${ins!.n} 需要指定背景数据块（定时器/计数器数据）`); const iv = this.ex(this.opd(e.inst, '背景数据')); if (iv.ty.k !== 'fb') this.fail(`${e.inst} 不是有效的背景数据`); const main = ins!.en ? undefined : ins!.pins.find(x => x.main && x.d === 'i')!.n; const mo = ins!.pins.find(x => x.main && x.d === 'o')?.n; const ty = iv.ty as FbT; const isTC = /^(TON|TOF|TP|TONR|CTU|CTD|CTUD)$/.test(name);
      const alias = (n: string) => name === 'CTU' && n === 'Q' ? 'QU' : name === 'CTD' && n === 'Q' ? 'QD' : n; const ifc = ins!.pins.map(x => { const t = ty.m.find(y => y.name === alias(x.n)) || (x.n === 'R' ? { name: 'R', ty: BOOL } as TM : undefined); if (!t) this.fail(`${e.inst} 的类型 ${tname(ty)} 与指令 ${ins!.n} 不匹配`); return { name: x.n, sec: x.n === 'Axis' ? 'inout' : x.d === 'o' ? 'out' : 'in', ty: t!.ty }; });
      const r = mk(ifc, main, n => { const q = ins!.pins.find(x => x.n === n)!; return q.d === 'i' && !q.opt && !['R', 'LD', 'CD'].includes(n); }); const args = r.args.filter(a => a.n !== mo || true).map(a => ({ ...a, n: alias(a.n!) })); const call = this.fbCall(iv, isTC ? name : undefined, args, 0); if (ins!.en) return fin(`${pre}C.eno=true;if(${p}){${call}}${r.m}`, `${p}&&C.eno`);
      return fin(`${pre}${call}${r.m}`, `${iv.js}[${J(alias(mo!))}]`);
    }
    const bval = (n: string) => { const x = pv(n, BOOL); if (!x) return 'false'; const v = this.ex(x); if (!isP(v.ty, 'BOOL')) this.fail(`引脚 ${n} 必须是 Bool`); if (x.t === 'var' && !(x as any).raw) pre += this.mon(e.id, n, v); return v.js; };
    if (['SR', 'RS', 'P_TRIG', 'N_TRIG'].includes(name)) { const m = this.ex(this.opd(pins.BIT?.o, '存储位')); if (!m.set || !isP(m.ty, 'BOOL')) this.fail('存储位必须是可写的 Bool'); const mm = this.mon(e.id, 'BIT', m); if (name === 'SR') { const r = bval('R1'); return fin(`${pre}if(${r})${m.set!('false')};else if(${p})${m.set!('true')};${mm}`, m.js); } if (name === 'RS') { const s = bval('S1'); return fin(`${pre}if(${s})${m.set!('true')};else if(${p})${m.set!('false')};${mm}`, m.js); } const q = this.id('q'); return fin(`const ${q}=${name[0] === 'P' ? `${p}&&!${m.js}` : `!${p}&&${m.js}`};${m.set!(p)};${mm}`, q); }
    // 函数型指令：复用 SCL 内建函数
    const F = e.ty && e.ty.toUpperCase() !== 'VARIANT' ? parseType(e.ty) : undefined; let mo = ''; const cache = new Map<string, Ex | undefined>(); const get = (n: string) => { if (!cache.has(n)) { const x = pv(n, undefined); if (x?.t === 'var' && !(x as any).raw) mo += this.mon(e.id, n, this.vr(x as any)); cache.set(n, x); } return cache.get(n); };
    if (name === 'IN_RANGE' || name === 'OUT_RANGE') { const v = this.builtin(name, { pos: 0, list: [], get, ty: F }); return fin(pre + mo, `${p}&&${v.js}`); }
    const op = ins!.pins.find(x => x.d === 'o' && x.n !== 'RET_VAL'); const oe = op ? this.opd(pins[op.n]?.o, `输出 ${op.n} `) : undefined; const ov = oe ? this.vr(oe as any) : undefined; if (ov && (oe!.t !== 'var' || !ov.set)) this.fail(`输出 ${op!.n} 必须是可写变量`); const want = ov?.ty; let body: string;
    if (name === 'CALCULATE') { const src = pins.EXPR?.o; if (!src) this.fail('CALCULATE 未定义表达式'); const sub = (x: Ex): Ex => x.t === 'var' && x.sc === 'bare' && /^IN\d+$/i.test(x.n) ? (get(x.n.toUpperCase()) || this.fail(`引脚 ${x.n} 未互连`)) : x.t === 'bin' ? { ...x, a: sub(x.a), b: sub(x.b) } : x.t === 'un' ? { ...x, a: sub(x.a) } : x.t === 'call' ? { ...x, args: x.args.map(a => ({ ...a, v: sub(a.v) })) } : x; body = this.setTo(oe!, this.ex(sub(parseExpr(src!)), want), 'OUT '); }
    else if (['MOVE_BLK', 'FILL_BLK', 'RD_LOC_T', 'RD_SYS_T', 'INC', 'DEC'].includes(name)) body = this.builtin(name, { pos: 0, list: [], get, ty: F }, want).js + ';';
    else body = this.setTo(oe!, this.builtin(name, { pos: 0, list: [], get, ty: F }, want), `输出 ${op!.n} `);
    if (ov && !['MOVE_BLK', 'FILL_BLK'].includes(name)) mo += this.mon(e.id, op!.n, ov); return fin(`${pre}C.eno=true;if(${p}){${body}}${mo}`, `${p}&&C.eno`);
  }
  raw(js: string): Ex { return { t: 'raw', js, p: 0 } as any; }
}
const _ex = Gen.prototype.ex; Gen.prototype.ex = function (e: any, w?: Type) { return e.t === 'raw' ? { js: e.js, ty: BOOL } : _ex.call(this, e, w); };

export function compileBlock(env: Env, b: Block, msgs: Msg[]): { js: string; g: Gen } | undefined {
  try { const g = new Gen(env, b, msgs); const n0 = msgs.length; let body = ''; try { body = b.lang === 'SCL' ? g.scl(b.code || '') : g.lad(b.nets || []); } catch (e: any) { if (!(e instanceof PlcError)) throw e; g.err(e); } if (msgs.slice(n0).some(m => m.sev === 'error')) return; return { js: `return function(I,T){B.n++;const D=C.db,on=B.mon&&(B.sel===null||B.sel===I),F=on?B.f:B.z,V=B.v;if(on)V.fill(undefined);\n${body}}`, g }; } catch (e: any) { if (!(e instanceof PlcError)) throw e; msgs.push({ sev: 'error', block: b.name, text: e.message }); }
}
export function compile(p: Project): { msgs: Msg[]; prog?: Program } {
  const msgs: Msg[] = [], env = new Env(p, msgs); const nums = new Map<string, string>(); const names = new Map<string, string>();
  for (const b of p.blocks) { if (b.kind !== 'UDT') { const k = b.kind + b.num; if (nums.has(k)) msgs.push({ sev: 'error', block: b.name, text: `块编号 ${k} 与 “${nums.get(k)}” 冲突` }); nums.set(k, b.name); } const l = b.name.toLowerCase(); if (names.has(l)) msgs.push({ sev: 'error', block: b.name, text: '块名称重复' }); names.set(l, b.name); }
  if (!p.blocks.some(b => b.kind === 'OB' && b.event === 'cycle')) msgs.push({ sev: 'error', block: '程序块', text: '缺少循环组织块 Main [OB1]' });
  const outs: { b: Block; js: string; g: Gen }[] = []; for (const b of p.blocks) if (b.kind === 'OB' || b.kind === 'FB' || b.kind === 'FC') { const r = compileBlock(env, b, msgs); if (r) outs.push({ b, ...r }); }
  if (msgs.some(m => m.sev === 'error')) return { msgs };
  const blocks = new Map<string, CBlock>(); const kf = (n: string) => env.konstV(n);
  const make = (C: any, X: any) => { for (const { b, js, g } of outs) { const ifc = g.ifc; const nv = g.vals.length; const B: CBlock = { name: b.name, kind: b.kind, num: b.num, run: null as any, f: new Uint8Array(g.fn + 2), z: new Uint8Array(g.fn + 2), v: new Array(nv), flow: g.flow, vk: g.vk, vals: g.vals, ifc, sel: null, mon: false, n: 0, js, event: b.event, interval: b.interval, mkI: () => defVal({ k: 's', m: ifc }, undefined, kf), mkT: () => defVal({ k: 's', m: g.tmp }, undefined, kf) }; B.run = new Function('C', 'B', 'X', js)(C, B, X); blocks.set(b.name, B); } };
  return { msgs, prog: { blocks, dbs: [...env.dbs.values()], env, make, tags: env.tags } };
}
export { SYS, SYSNAME };
