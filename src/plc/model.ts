// 工程数据模型 + 梯形图模型 + 梯形图文本 DSL
import type { Member } from './types';
export type { Member };
export interface Tag { name: string; type: string; addr: string; comment?: string; retain?: boolean }
export interface TagTable { name: string; tags: Tag[]; consts?: { name: string; type: string; value: string; comment?: string }[] }
export interface Iface { input: Member[]; output: Member[]; inout: Member[]; static: Member[]; temp: Member[]; constant: Member[]; ret?: string }
export type BK = 'OB' | 'FC' | 'FB' | 'DB' | 'UDT';
export interface Block {
  id: string; kind: BK; num: number; name: string; lang?: 'LAD' | 'SCL'; comment?: string; iface?: Iface; nets?: Net[]; code?: string;
  event?: 'cycle' | 'startup' | 'cyclic' | 'hwint'; interval?: number;
  of?: string; members?: Member[]; std?: boolean; init?: Record<string, string>; sys?: boolean; folder?: string;
}
export interface Net { id: number; title: string; comment?: string; s: Elem[] }
export interface Pin { o?: string; s?: Elem[]; neg?: boolean }
/** C=触点 O=线圈 B=功能框 P=并联分支(闭合) T=打开的分支(分接) */
export interface Elem { id: number; t: 'C' | 'O' | 'B' | 'P' | 'T'; op?: string; a?: string; b?: string; ty?: string; br?: Elem[][]; s?: Elem[]; name?: string; inst?: string; pins?: Record<string, Pin>; n?: number }
export interface AxisCfg { name: string; servo: string; vmax: number; acc: number; dec: number; jerk?: number; swMin?: number; swMax?: number; homeVel?: number; homePos?: number; unit?: string }
export interface HscCfg { ch: number; name: string; encoder: string; init?: number; rv?: number; hwint?: boolean }
export interface WatchTable { name: string; rows: { expr: string; fmt?: string; mod?: string }[] }
export interface Project {
  fmt: 'plantforge'; ver: 1; name: string; author?: string; created?: string; cpu: { model: string; cycle: number; sysByte?: number; clkByte?: number };
  tables: TagTable[]; blocks: Block[]; watch: WatchTable[]; axes: AxisCfg[]; hsc: HscCfg[]; scene: { tpl: string; opt: Record<string, any>; /** 现场信号 → 重新分配的地址 */ io?: Record<string, string> }; done?: string[];
}
let uid = 1; export const newId = () => ++uid; export const bumpId = (n: number) => { if (n >= uid) uid = n + 1; };
export const bid = () => 'b' + Math.random().toString(36).slice(2, 9);
export const emptyIface = (): Iface => ({ input: [], output: [], inout: [], static: [], temp: [], constant: [] });
export const newNet = (title = '', s: Elem[] = [], comment = ''): Net => ({ id: newId(), title, comment, s });
export function newProject(name: string, tpl = 'motor', opt: any = {}): Project {
  return { fmt: 'plantforge', ver: 1, name, created: new Date().toISOString(), cpu: { model: 'CPU 1215C DC/DC/DC', cycle: 10, sysByte: 1, clkByte: 0 }, tables: [{ name: '默认变量表', tags: [] }], blocks: [{ id: bid(), kind: 'OB', num: 1, name: 'Main', lang: 'LAD', event: 'cycle', iface: emptyIface(), nets: [newNet()] }], watch: [{ name: '监控表_1', rows: [] }], axes: [], hsc: [], scene: { tpl, opt } };
}
export function walk(s: Elem[], f: (e: Elem) => void) { for (const e of s) { f(e); e.br?.forEach(b => walk(b, f)); if (e.s) walk(e.s, f); if (e.pins) for (const k in e.pins) if (e.pins[k].s) walk(e.pins[k].s!, f); } }
export function reId(s: Elem[]) { walk(s, e => { e.id = newId(); }); return s; }
export function fixIds(p: Project) { for (const b of p.blocks) for (const n of b.nets || []) { bumpId(n.id); walk(n.s, e => bumpId(e.id)); } }
export const allTags = (p: Project) => p.tables.flatMap(t => t.tags);
export const findBlock = (p: Project, n: string) => { const l = n.toLowerCase(); return p.blocks.find(b => b.name.toLowerCase() === l); };
export function freeNum(p: Project, kind: BK): number { const used = new Set(p.blocks.filter(b => b.kind === kind).map(b => b.num)); let i = kind === 'OB' ? 123 : 1; while (used.has(i)) i++; return i; }
export function freeName(p: Project, base: string): string { if (!findBlock(p, base) && !allTags(p).some(t => t.name.toLowerCase() === base.toLowerCase())) return base; let i = 1; while (findBlock(p, `${base}_${i}`)) i++; return `${base}_${i}`; }

// ---------- 接口文本 DSL： "in 启动:Bool // 注释" ----------
export function iface(src: string): Iface {
  const f = emptyIface(); const map: any = { in: 'input', out: 'output', io: 'inout', st: 'static', tmp: 'temp', con: 'constant' };
  for (let l of src.split('\n')) { l = l.trim(); if (!l) continue; const m = /^(in|out|io|st|tmp|con|ret)\s+(.+?)(?:\s*\/\/\s*(.*))?$/.exec(l); if (!m) throw new Error('iface: ' + l); if (m[1] === 'ret') { f.ret = m[2]; continue; } const q = /^([^:]+):\s*(.+?)(?:\s*:=\s*(.+))?$/.exec(m[2])!; if (!q) throw new Error('iface: ' + l); for (const nm of q[1].split(',')) (f as any)[map[m[1]]].push({ name: nm.trim().replace(/!$/, ''), type: q[2].trim(), start: q[3]?.trim(), comment: m[3], ...(nm.trim().endsWith('!') ? { retain: true } : {}) }); }   // 名字后面带 ! = 掉电保持
  return f;
}
// ---------- 梯形图文本 DSL ----------
// 触点  A  /A(常闭)  P:A,M(上升沿)  N:A,M ; 比较 [a >= b :Int] ; 并联 ( x | y ) ; 打开分支 { ... }
// 线圈  =A  =/A(取反) =S:A =R:A ; 取反 NOT ; 框 TON["T1" IN PT:=T#1s, R:=( ... ), ET=>x] ; 名称 "FB"@"DB"[...]
export function lad(src: string): Elem[] {
  let i = 0; const ws = () => { while (i < src.length && /\s/.test(src[i])) i++; };
  const err = (m: string): never => { throw new Error(`LAD DSL: ${m} @ ${src.slice(Math.max(0, i - 20), i)}▶${src.slice(i, i + 20)}`); };
  const operand = (stop: RegExp): string => { ws(); const st = i; let d = 0; while (i < src.length) { const c = src[i]; if (c === '"') { i = src.indexOf('"', i + 1) + 1; if (!i) err('引号'); continue; } if (c === "'") { i = src.indexOf("'", i + 1) + 1; continue; } if (c === '[') d++; if (c === ']') { if (!d) break; d--; } if (!d && stop.test(c)) break; i++; } if (i === st) err('缺少操作数'); return src.slice(st, i); };
  const S = /[\s(){}|,=]/;
  const E = (o: Partial<Elem>): Elem => ({ id: newId(), ...o } as Elem);
  const series = (): Elem[] => {
    const out: Elem[] = [];
    for (; ;) {
      ws(); const c = src[i]; if (c === undefined || c === ')' || c === '|' || c === '}' || c === ']') return out;
      if (c === '(') { i++; const br = [series()]; while (src[i] === '|') { i++; br.push(series()); } if (src[i++] !== ')') err('缺少 )'); out.push(E({ t: 'P', br })); }
      else if (c === '{') { i++; const s = series(); if (src[i++] !== '}') err('缺少 }'); out.push(E({ t: 'T', s })); }
      else if (c === '=') { i++; let op = '='; if (src[i] === '/') { op = '/='; i++; } else { const m = /^(S|R|P|N|SET_BF|RESET_BF|RT):/.exec(src.slice(i)); if (m) { op = m[1]; i += m[0].length; } } const a = operand(S); let b; if (src[i] === ',') { i++; b = operand(S); } out.push(E({ t: 'O', op, a, b })); }
      else if (c === '/') { i++; out.push(E({ t: 'C', op: 'NC', a: operand(S) })); }
      else if (c === '[') { i++; const a = operand(/\s/); ws(); const m = /^(==|<>|>=|<=|>|<)/.exec(src.slice(i)); if (!m) err('比较符'); i += m![0].length; const b = operand(/[\s]/); ws(); let ty: string | undefined; if (src[i] === ':') { i++; ty = operand(/\s/); ws(); } if (src[i++] !== ']') err(']'); out.push(E({ t: 'C', op: m![0], a, b, ty })); }
      else {
        const m = /^(P|N):/.exec(src.slice(i)); if (m) { i += 2; const a = operand(S); if (src[i++] !== ',') err('边沿存储位'); out.push(E({ t: 'C', op: m[1], a, b: operand(S) })); continue; }
        if (/^NOT(\s|$|[)|])/.test(src.slice(i))) { i += 3; out.push(E({ t: 'C', op: 'NOT' })); continue; }
        const bx = /^((?:[A-Z][A-Za-z_0-9]*)|"[^"]+")(?::([A-Za-z]+))?(?:@((?:#[\p{L}\p{N}_]+|"[^"]+")(?:\.[\p{L}\p{N}_]+)*))?\[\s/u.exec(src.slice(i));
        if (bx) {
          i += bx[0].length; const pins: Record<string, Pin> = {}; const e = E({ t: 'B', name: bx[1].replace(/"/g, ''), ty: bx[2], inst: bx[3], pins });
          for (; ;) { ws(); if (src[i] === ']') { i++; break; } if (src[i] === ',') { i++; continue; } const pm = /^([\p{L}_][\p{L}\p{N}_]*)\s*(:=|=>)\s*/u.exec(src.slice(i)); if (!pm) err('引脚'); i += pm![0].length; if (src[i] === '(' && pm![2] === ':=') { i++; let s = series(); if (src[i] === '|') { const br = [s]; while (src[i] === '|') { i++; br.push(series()); } s = [E({ t: 'P', br })]; } if (src[i++] !== ')') err(')'); pins[pm![1]] = { s }; } else pins[pm![1]] = { o: operand(/[\s,]/) }; }
          const ex = Object.keys(pins).map(k => /^IN(\d+)$/.exec(k)).filter(Boolean).map(x => +x![1]); if (ex.length && Math.max(...ex) > 2) e.n = Math.max(...ex); out.push(e); continue;
        }
        out.push(E({ t: 'C', op: 'NO', a: operand(S) }));
      }
    }
  };
  const r = series(); if (i < src.length) err('多余内容'); return r;
}
/** 梯形图 → DSL 文本（用于复制、比较与调试） */
export function ladText(s: Elem[]): string {
  return s.map(e => {
    switch (e.t) {
      case 'P': return '( ' + e.br!.map(ladText).join(' | ') + ' )'; case 'T': return '{ ' + ladText(e.s!) + ' }';
      case 'O': return '=' + (e.op === '=' ? '' : e.op === '/=' ? '/' : e.op + ':') + (e.a || '?') + (e.b ? ',' + e.b : '');
      case 'C': return e.op === 'NO' ? (e.a || '?') : e.op === 'NC' ? '/' + (e.a || '?') : e.op === 'NOT' ? 'NOT' : e.op === 'P' || e.op === 'N' ? `${e.op}:${e.a || '?'},${e.b || '?'}` : `[${e.a || '?'} ${e.op} ${e.b || '?'}${e.ty ? ' :' + e.ty : ''} ]`;
      case 'B': return `${/^[A-Z][A-Za-z_0-9]*$/.test(e.name!) ? e.name : `"${e.name}"`}${e.ty ? ':' + e.ty : ''}${e.inst ? '@' + e.inst : ''}[ ${Object.entries(e.pins || {}).filter(([, p]) => p.o || p.s).map(([k, p]) => `${k}:=${p.s ? '( ' + ladText(p.s) + ' )' : p.o}`).join(', ')} ]`;
    }
  }).join(' ');
}
export const N = (title: string, src: string, comment = ''): Net => newNet(title, lad(src), comment);
