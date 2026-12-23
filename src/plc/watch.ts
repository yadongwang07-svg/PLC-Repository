// 监控/修改表达式：按符号路径读写在线数据
import { Cpu } from './runtime'; import { Type, StructT, Arr, defVal, parseLit, P, PRIMS, wrapV } from './types'; import { parseExpr, Ex } from './scl'; import { parseAddr } from './compiler';
export interface Ref { ty: Type; get: () => any; set: (v: any) => void }
const cache = new WeakMap<object, Map<string, Ref | string>>();
export function resolve(C: Cpu, text: string): Ref | string {
  if (!C.prog) return 'CPU 中没有程序'; let m = cache.get(C.prog); if (!m) cache.set(C.prog, m = new Map()); let r = m.get(text); if (r === undefined) { try { r = res(C, parseExpr(/^[IQM][XBWD]?\d/i.test(text.trim()) ? '%' + text.trim() : text)); } catch (e: any) { r = String(e.message); } m.set(text, r); } return r;
}
function res(C: Cpu, e: Ex): Ref | string {
  if (e.t !== 'var') return '请输入变量'; const env = C.prog!.env, k = e.n.toLowerCase();
  if (e.sc === 'abs') { const a = parseAddr(e.n); if (!a) return '无效地址'; const ty = P(({ X: 'BOOL', B: 'BYTE', W: 'INT', D: 'DINT' } as any)[a.sz]); return { ty, get: () => C.peek(e.n), set: v => C.poke(e.n, v) }; }
  const t = env.tags.get(k); if (t && !e.path.length) return { ty: t.ty, get: () => C.tagGet(t), set: v => C.tagSet(t, v) };
  const d = env.dbs.get(k); if (!d) return `“${e.n}” 不存在`; let ty: Type = d.ty; const keys: (string | number)[] = [];
  for (const s of e.path) { if ('m' in s) { if (ty.k !== 's' && ty.k !== 'fb') return '无效的成员'; const m = (ty as StructT).m.find(x => x.name.toLowerCase() === s.m.toLowerCase()); if (!m) return `成员 ${s.m} 不存在`; keys.push(m.name); ty = m.ty; } else if ('i' in s) for (const i of s.i) { if (ty.k !== 'a' || i.t !== 'lit') return '下标必须是常量'; const a = ty as Arr; if (i.l.v < a.lo || i.l.v > a.hi) return '下标越界'; keys.push(i.l.v - a.lo); ty = a.el; } else return '不支持片段监控'; }
  const at = (n: number) => { let o = C.db[d.name]; for (let i = 0; i < n; i++) o = o?.[keys[i]]; return o; }; if (!keys.length) return { ty, get: () => C.db[d.name], set: () => { } }; return { ty, get: () => at(keys.length), set: v => { const o = at(keys.length - 1); if (o) o[keys[keys.length - 1]] = v; } };
}
export function parseInput(s: string, ty: Type): any { s = s.trim(); if (ty.k === 'p' && ty.n === 'BOOL') return /^(1|true)$/i.test(s) ? true : /^(0|false)$/i.test(s) ? false : undefined; if (ty.k === 'str') return s.replace(/^'|'$/g, ''); const l = parseLit(s); if (!l) return; if (ty.k === 'p' && typeof l.v === 'number') return PRIMS[ty.n].cls === 'real' ? wrapV(ty.n, l.v) : wrapV(ty.n, Math.trunc(l.v)); return defVal(ty, s); }
