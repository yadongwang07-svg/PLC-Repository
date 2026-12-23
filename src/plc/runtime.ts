// PLC 运行时：过程映像、扫描循环、组织块、定时器计数器、诊断缓冲区
import { Program, CBlock, TagDef, parseAddr } from './compiler';
import { AxisTO, Servo, MC } from './motion'; import { sinaPos, Drive } from './drive';
import { same, wrapV } from './types';
import type { Project } from './model';
export class PlcStop extends Error { }
const dv = (b: Uint8Array): DataView => (b as any)._d || ((b as any)._d = new DataView(b.buffer));
export const X: any = {
  sb: (a: Uint8Array, by: number, bi: number, v: boolean) => { if (v) a[by] |= 1 << bi; else a[by] &= ~(1 << bi); },
  gi8: (a: any, b: number) => dv(a).getInt8(b), gu8: (a: any, b: number) => a[b], gc8: (a: any, b: number) => String.fromCharCode(a[b]), gi16: (a: any, b: number) => dv(a).getInt16(b), gu16: (a: any, b: number) => dv(a).getUint16(b), gi32: (a: any, b: number) => dv(a).getInt32(b), gu32: (a: any, b: number) => dv(a).getUint32(b), gr32: (a: any, b: number) => dv(a).getFloat32(b), gr64: (a: any, b: number) => dv(a).getFloat64(b),
  si8: (a: any, b: number, v: number) => dv(a).setInt8(b, v), su8: (a: any, b: number, v: number) => { a[b] = v; }, sc8: (a: any, b: number, v: string) => { a[b] = v.charCodeAt(0) || 0; }, si16: (a: any, b: number, v: number) => dv(a).setInt16(b, v), su16: (a: any, b: number, v: number) => dv(a).setUint16(b, v), si32: (a: any, b: number, v: number) => dv(a).setInt32(b, v), su32: (a: any, b: number, v: number) => dv(a).setUint32(b, v), sr32: (a: any, b: number, v: number) => dv(a).setFloat32(b, v), sr64: (a: any, b: number, v: number) => dv(a).setFloat64(b, v),
  ix: (C: Cpu, i: number, lo: number, hi: number) => { if (i >= lo && i <= hi) return i - lo; C.progErr(`数组下标越界：下标 ${i}，允许范围 ${lo}..${hi}`); return hi - lo + 1; },
  dv: (C: Cpu, a: number, b: number) => { if (!b) { C.eno = false; C.progErr('整数除法：除数为 0'); return 0; } return Math.trunc(a / b); }, md: (C: Cpu, a: number, b: number) => { if (!b) { C.eno = false; C.progErr('取余：除数为 0'); return 0; } return a % b; }, dr: (C: Cpu, a: number, b: number) => { if (!b) C.eno = false; return a / b; },
  rnd: (v: number) => { const f = Math.floor(v), d = v - f; return d < 0.5 ? f : d > 0.5 ? f + 1 : f % 2 ? f + 1 : f; }, sqrt: (C: Cpu, v: number) => { if (v < 0) { C.eno = false; return NaN; } return Math.sqrt(v); }, ln: (C: Cpu, v: number) => { if (v <= 0) C.eno = false; return Math.log(v); }, frac: (v: number) => v - Math.trunc(v), sqr: (v: number) => v * v,
  norm: (C: Cpu, a: number, v: number, b: number) => { if (b <= a) { C.eno = false; return 0; } return (v - a) / (b - a); }, scale: (a: number, v: number, b: number) => v * (b - a) + a,
  shl: (v: number, n: number, b: number) => n >= b ? 0 : v << n, shr: (v: number, n: number, b: number) => n >= b ? (v < 0 ? -1 : 0) : v < 0 ? v >> n : v >>> n, rol: (v: number, n: number, b: number) => { n %= b; const m = b === 32 ? 0xffffffff : 2 ** b - 1; v = (v & m) >>> 0; return n ? ((v << n) | (v >>> (b - n))) & m : v; }, ror: (v: number, n: number, b: number) => X.rol(v, (b - n % b) % b, b),
  swap: (v: number, b: number) => b === 16 ? ((v & 255) << 8) | (v >>> 8 & 255) : (((v & 255) << 24) | ((v & 0xff00) << 8) | (v >>> 8 & 0xff00) | (v >>> 24)) >>> 0,
  str: (v: any, t: string) => t === 'BOOL' ? (v ? 'TRUE' : 'FALSE') : t === 'CHAR' || t === 'WCHAR' ? v : t.endsWith('REAL') ? (v >= 0 ? ' ' : '') + v.toExponential(6) : /^U|WORD|BYTE/.test(t) ? String(v) : (v >= 0 ? '+' : '') + v, num: (C: Cpu, s: string, t: string) => { const n = Number(s.trim()); if (isNaN(n)) { C.eno = false; return 0; } return wrapV(t, t.endsWith('REAL') ? n : Math.trunc(n)); },
  right: (s: string, n: number) => n > 0 ? s.slice(-n) : '', del: (s: string, l: number, p: number) => s.slice(0, p - 1) + s.slice(p - 1 + l), ins: (a: string, b: string, p: number) => a.slice(0, p) + b + a.slice(p), rep: (a: string, b: string, l: number, p: number) => a.slice(0, p - 1) + b + a.slice(p - 1 + l), fromBcd: (v: number) => (v & 15) + (v >> 4 & 15) * 10 + (v >> 8 & 15) * 100, toBcd: (v: number) => { v = Math.abs(v); return (v % 10) | (Math.trunc(v / 10) % 10) << 4 | (Math.trunc(v / 100) % 10) << 8; },
  cp: (d: any, s: any) => { if (d === s || d._ax) return; if (Array.isArray(d)) { const n = Math.min(d.length, s.length) - 1; if (n > 0 && typeof d[0] === 'object') for (let i = 0; i < n; i++) X.cp(d[i], s[i]); else for (let i = 0; i < n; i++) d[i] = s[i]; } else { const sk = Object.keys(s), dk = Object.keys(d); for (let i = 0; i < dk.length; i++) { const v = s[sk[i]]; if (typeof v === 'object' && v) X.cp(d[dk[i]], v); else d[dk[i]] = v; } } },
  blk: (C: Cpu, s: any[], i: number, n: number, d: any[], j: number) => { if (i + n > s.length - 1 || j + n > d.length - 1) { C.eno = false; C.progErr('MOVE_BLK 超出数组范围'); return 0; } for (let k = 0; k < n; k++) if (typeof s[i + k] === 'object') X.cp(d[j + k], s[i + k]); else d[j + k] = s[i + k]; return 0; }, fill: (C: Cpu, v: any, n: number, d: any[], j: number) => { if (j + n > d.length - 1) { C.eno = false; C.progErr('FILL_BLK 超出数组范围'); return 0; } for (let k = 0; k < n; k++) d[j + k] = v; return 0; }, bf: (a: Uint8Array, b: number, n: number, v: boolean) => { for (let i = 0; i < n; i++) X.sb(a, (b + i) >> 3, (b + i) & 7, v); },
  wd: (C: Cpu) => { if (++C.loops > 1e6) throw new PlcStop('超出最大循环时间（看门狗）：循环语句可能是死循环'); }, runtime: (C: Cpu, g: () => number, s: (v: number) => void) => { const o = g(); s(C.t / 1000); return o ? C.t / 1000 - o : 0; },
};
/** 系统 FB */
const T = (i: any, k: string, v: any) => { if (i[k] === undefined) Object.defineProperty(i, k, { value: v, writable: true, enumerable: false }); };
const up = (i: any, n: string) => { const k = '_' + n; T(i, k, false); const e = i[n] && !i[k]; i[k] = i[n]; return e; };
export const SYSF: Record<string, (i: any, C: Cpu) => void> = {
  TON(i, C) { T(i, '_s', 0); T(i, '_r', false); if (!i.IN) { i._r = false; i.ET = 0; i.Q = false; } else { if (!i._r) { i._r = true; i._s = C.t; } i.ET = Math.min(i.PT, C.t - i._s); i.Q = i.ET >= i.PT; } },
  TOF(i, C) { T(i, '_s', 0); T(i, '_r', false); if (i.IN) { i._r = false; i.ET = 0; i.Q = true; } else if (i.Q) { if (!i._r) { i._r = true; i._s = C.t; } i.ET = Math.min(i.PT, C.t - i._s); if (i.ET >= i.PT) i.Q = false; } },
  TP(i, C) { T(i, '_s', 0); T(i, '_r', false); if (!i._r && up(i, 'IN') && i.PT > 0) { i._r = true; i._s = C.t; i.Q = true; } i._IN = i.IN; if (i._r) { i.ET = Math.min(i.PT, C.t - i._s); if (i.ET >= i.PT) { i.Q = false; if (!i.IN) { i._r = false; i.ET = 0; } } } },
  TONR(i, C) { T(i, '_l', -1); if (i.R) { i.ET = 0; i.Q = false; i._l = C.t; return; } if (i.IN) { if (i._l >= 0) i.ET = Math.min(i.PT, i.ET + (C.t - i._l)); i._l = C.t; } else i._l = -1; i.Q = i.ET >= i.PT && i.PT > 0; },
  RT(i) { i.ET = 0; i.Q = false; i._r = false; },
  CTU(i) { if (i.R) { i.CV = 0; up(i, 'CU'); } else if (up(i, 'CU')) i.CV++; i.QU = i.CV >= i.PV; }, CTD(i) { if (i.LD) { i.CV = i.PV; up(i, 'CD'); } else if (up(i, 'CD')) i.CV--; i.QD = i.CV <= 0; },
  CTUD(i) { const u = up(i, 'CU'), d = up(i, 'CD'); if (i.R) i.CV = 0; else if (i.LD) i.CV = i.PV; else { if (u && !d) i.CV++; if (d && !u) i.CV--; } i.QU = i.CV >= i.PV; i.QD = i.CV <= 0; },
  R_TRIG(i) { i.Q = i.CLK && !i.Stat_Bit; i.Stat_Bit = i.CLK; }, F_TRIG(i) { i.Q = !i.CLK && i.Stat_Bit; i.Stat_Bit = i.CLK; },
  CTRL_HSC(i, C) { const h = C.hsc[i.HSC - 257]; if (!h || !h.used) { i.STATUS = 0x80a1; return; } if (i.CV) h.off = h.raw() - i.NEW_CV; if (i.RV) h.rv = i.NEW_RV; if (i.DIR && i.NEW_DIR) h.dir = i.NEW_DIR < 0 ? -1 : 1; i.STATUS = 0; i.BUSY = false; },
  PID_COMPACT(i, C) {
    T(i, '_i', 0); T(i, '_pv', 0); T(i, '_t', -1); T(i, '_d', 0); T(i, '_r', true); if (i.Reset) { i._i = 0; i._d = 0; i.Output = 0; i.State = 0; i.Error = false; i._r = true; } else { if (i._r) { i.State = i.Mode; i._t = -1; } i._r = false; if (i.ModeActivate) i.State = i.Mode; }
    const pv = i.ScaledInput = i.Input; const dt = i._t < 0 ? 0 : (C.t - i._t) / 1000; i._t = C.t; if (!isFinite(pv)) { i.Error = true; i.State = 0; } const man = i.ManualEnable || i.State === 4; const lo = i.OutputLowerLimit, hi = i.OutputUpperLimit;
    if (man) { i.Output = Math.min(hi, Math.max(lo, i.ManualValue)); i._i = i.Output; } else if (i.State === 3) { const e = i.Setpoint - pv; if (dt > 0) { const d = -(pv - i._pv) / dt; i._d += (d - i._d) * Math.min(1, dt * 4); const p = i.Gain * e; const u = p + i._i + i.Gain * i.Td * i._d; if (i.Ti > 0 && !((u > hi && e > 0) || (u < lo && e < 0))) i._i += i.Gain * e * dt / i.Ti; i._i = Math.min(hi, Math.max(lo, i._i)); } i.Output = Math.fround(Math.min(hi, Math.max(lo, i.Gain * e + i._i + i.Gain * i.Td * i._d)) + i.Disturbance); } else i.Output = 0;
    i._pv = pv; i.Output_PER = Math.round(Math.max(0, Math.min(1, (i.Output - lo) / (hi - lo))) * 27648); const cyc = C.t % 1000 / 1000; i.Output_PWM = cyc < (i.Output - lo) / (hi - lo);
  },
  SINA_POS: sinaPos, ...MC,
};
export interface Hsc { raw: () => number; off: number; dir: number; rv: number; used: boolean; last: number; hwint: boolean; name: string }
export interface Diag { t: number; at: string; text: string; sev: 'info' | 'warn' | 'error' }
export class Cpu {
  I = new Uint8Array(4096); Q = new Uint8Array(4096); M = new Uint8Array(8192); db: any = {}; sys = SYSF; eno = true; loops = 0; t = 0; mode: 'STOP' | 'RUN' = 'STOP'; prog?: Program; diag: Diag[] = []; error = false; axes: AxisTO[] = []; hsc: Hsc[] = []; first = false; scans = 0; cycMs = 0; cycMax = 0; force = new Map<string, any>(); private cyc: { b: CBlock; next: number }[] = []; private lastErr = ''; cfg?: Project; onDiag?: (d: Diag) => void; clockBase = Date.now(); obs: CBlock[] = [];
  log(text: string, sev: Diag['sev'] = 'info') { const d = { t: this.t, at: new Date().toLocaleTimeString('zh-CN', { hour12: false }), text, sev }; this.diag.unshift(d); if (this.diag.length > 200) this.diag.pop(); this.onDiag?.(d); }
  progErr(m: string) { this.error = true; if (this.lastErr !== m) { this.lastErr = m; this.log('编程错误：' + m, 'error'); } }
  /** 下载程序。keep=保持实际值（结构未变的 DB） */
  load(p: Project, prog: Program, keep = false) {
    const old = this.prog, odb = this.db; const run = this.mode === 'RUN' && keep; prog.make(this, X); this.prog = prog; this.cfg = p; this.db = {};
    for (const d of prog.dbs) { const o = old?.dbs.find(x => x.name === d.name); this.db[d.name] = keep && o && odb[d.name] && !d.axis && same(o.ty, d.ty) ? odb[d.name] : d.mk(); }
    this.axes.forEach(a => { if (a.sv) a.sv.enabled = false; }); this.axes = p.axes.map(c => { const a = new AxisTO(c, this.servos.get(c.servo)); a.bind(this.db[c.name]); return a; });
    this.hsc = Array.from({ length: 6 }, (_, i) => { const c = p.hsc.find(h => h.ch === i + 1); const enc = c && this.encoders.get(c.encoder); return { raw: enc || (() => 0), off: enc ? enc() - (c!.init || 0) : 0, dir: 1, rv: c?.rv || 0, used: !!c, last: 0, hwint: !!c?.hwint, name: c?.name || '' }; });
    this.obs = [...prog.blocks.values()].filter(b => b.kind === 'OB'); this.error = false; this.lastErr = ''; this.cyc = []; this.log('程序已下载到 CPU'); if (!run) this.mode = 'STOP'; else this.arm();
  }
  servos = new Map<string, Servo>(); encoders = new Map<string, () => number>(); drives: Drive[] = [];
  private arm() { this.cyc = this.obs.filter(b => b.event === 'cyclic').map(b => ({ b, next: this.t + (b.interval || 100) })); }
  mk(n: string) { return this.prog!.blocks.get(n)!.mkI(); }
  call(n: string, inst: any) { const b = this.prog!.blocks.get(n)!; if (++this.depth > 40) { this.depth = 0; throw new PlcStop('块调用嵌套过深（可能递归调用）：' + n); } b.run(inst, b.mkT()); this.depth--; } depth = 0;
  run() { if (!this.prog || this.mode === 'RUN') return; this.M.fill(0); this.Q.fill(0); for (const d of this.prog.dbs) if (!d.axis) { const nv = d.mk(), o = this.db[d.name]; for (const r of d.retain) if (o && r in o) nv[r] = o[r]; const k = Object.keys(nv); for (const x of k) o[x] = nv[x]; for (const h of Object.getOwnPropertyNames(o)) if (h[0] === '_') delete o[h]; } this.mode = 'RUN'; this.first = true; this.error = false; this.lastErr = ''; this.arm(); this.log('CPU 启动：STOP → RUN（暖启动）'); this.guard(() => { for (const b of this.obs) if (b.event === 'startup') b.run(b.mkI(), b.mkT()); }); }
  stop(why = '手动停止') { if (this.mode === 'STOP') return; this.mode = 'STOP'; this.Q.fill(0); for (const a of this.axes) { a.pwr = false; if (a.sv) a.sv.enabled = false; } this.log('CPU 进入 STOP：' + why, why === '手动停止' ? 'info' : 'error'); }
  private guard(f: () => void) { this.loops = 0; this.depth = 0; try { f(); } catch (e: any) { this.error = true; this.stop(e instanceof PlcStop ? e.message : '程序执行异常：' + (e?.message || e)); } }
  /** 一个扫描周期：输入映像 → OB → 输出映像 */
  scan(dt: number) {
    this.t += dt * 1000; for (const a of this.axes) a.step(dt);
    for (let i = 0; i < 6; i++) { const h = this.hsc[i]; if (h?.used) { const v = Math.trunc((h.raw() - h.off) * h.dir); dv(this.I).setInt32(1000 + i * 4, v); if (this.mode === 'RUN' && h.hwint && (h.last - h.rv) * (v - h.rv) <= 0 && h.last !== v && h.last !== h.rv) this.guard(() => { for (const b of this.obs) if (b.event === 'hwint') b.run(b.mkI(), b.mkT()); }); h.last = v; } }
    if (this.force.size) this.applyForce('I'); if (this.mode !== 'RUN') { this.Q.fill(0); if (this.force.size) this.applyForce('Q'); return; }
    const c = this.cfg!.cpu; if (c.clkByte !== undefined) { const f = [10, 5, 2.5, 2, 1.25, 1, 0.625, 0.5]; let b = 0; for (let i = 0; i < 8; i++) if ((this.t / 1000 * f[i]) % 1 < 0.5) b |= 1 << i; this.M[c.clkByte] = b; } if (c.sysByte !== undefined) this.M[c.sysByte] = (this.first ? 1 : 0) | 4;
    const t0 = performance.now(); this.guard(() => { for (const b of this.obs) if (b.event === 'cycle') b.run(b.mkI(), b.mkT()); for (const k of this.cyc) while (this.t >= k.next) { k.next += k.b.interval || 100; k.b.run(k.b.mkI(), k.b.mkT()); } }); const e = performance.now() - t0; this.cycMs += (e - this.cycMs) * 0.02; if (e > this.cycMax) this.cycMax = e; this.first = false; this.scans++; if (this.force.size) this.applyForce('Q');
  }
  applyForce(ar: 'I' | 'Q') { for (const [a, v] of this.force) { const p = parseAddr(a); if (p?.area === ar) this.poke(a, v); } }
  poke(addr: string, v: any) { const a = parseAddr(addr); if (!a) return; const m = this[a.area]; if (a.sz === 'X') X.sb(m, a.by, a.bi, !!v); else if (a.sz === 'B') m[a.by] = v; else if (a.sz === 'W') dv(m).setUint16(a.by, v & 65535); else dv(m).setInt32(a.by, v); }
  peek(addr: string): any { const a = parseAddr(addr); if (!a) return; const m = this[a.area]; return a.sz === 'X' ? !!(m[a.by] >> a.bi & 1) : a.sz === 'B' ? m[a.by] : a.sz === 'W' ? dv(m).getInt16(a.by) : dv(m).getInt32(a.by); }
  tagGet(t: TagDef): any { const n = (t.ty as any).n; const m = this[t.area]; switch (n) { case 'BOOL': return !!(m[t.by] >> t.bi & 1); case 'REAL': return dv(m).getFloat32(t.by); case 'LREAL': return dv(m).getFloat64(t.by); case 'DINT': case 'TIME': return dv(m).getInt32(t.by); case 'UDINT': case 'DWORD': return dv(m).getUint32(t.by); case 'INT': return dv(m).getInt16(t.by); case 'UINT': case 'WORD': return dv(m).getUint16(t.by); case 'SINT': return dv(m).getInt8(t.by); default: return m[t.by]; } }
  tagSet(t: TagDef, v: any) { const n = (t.ty as any).n, m = this[t.area]; if (n === 'BOOL') X.sb(m, t.by, t.bi, !!v); else if (n === 'REAL') dv(m).setFloat32(t.by, v); else if (n === 'LREAL') dv(m).setFloat64(t.by, v); else { const b: any = { SINT: 1, USINT: 1, BYTE: 1, INT: 2, UINT: 2, WORD: 2 }; if (b[n] === 1) m[t.by] = v; else if (b[n] === 2) dv(m).setUint16(t.by, v & 65535); else dv(m).setInt32(t.by, v | 0); } }
}
