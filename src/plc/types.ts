// 数据类型系统：与博途 S7-1200/1500 的基本数据类型保持一致
export interface Member { name: string; type: string; start?: string; comment?: string; retain?: boolean; m?: Member[] }
export type Type = Prim | Arr | StructT | StrT | FbT | LitT;
export interface Prim { k: 'p'; n: string }
export interface Arr { k: 'a'; lo: number; hi: number; el: Type }
export interface StructT { k: 's'; name?: string; m: TM[] }
export interface StrT { k: 'str'; len: number; w?: boolean }
export interface FbT { k: 'fb'; name: string; m: TM[]; sys?: boolean }
export interface LitT { k: 'lit'; n: 'int' | 'real' | 'null'; v?: number }
export interface TM { name: string; ty: Type; start?: string; comment?: string; sec?: string; retain?: boolean }

export const P = (n: string): Prim => ({ k: 'p', n });
export const BOOL = P('BOOL'), INT = P('INT'), DINT = P('DINT'), REAL = P('REAL'), TIME = P('TIME'), WORD = P('WORD'), LREAL = P('LREAL'), UINT = P('UINT');

export interface PInfo { bits: number; cls: 'bool' | 'bits' | 'int' | 'real' | 'time' | 'date' | 'char' | 'hw'; signed?: boolean; min?: number; max?: number }
const I = (bits: number, signed: boolean): PInfo => ({ bits, cls: 'int', signed, min: signed ? -(2 ** (bits - 1)) : 0, max: signed ? 2 ** (bits - 1) - 1 : 2 ** bits - 1 });
export const PRIMS: Record<string, PInfo> = {
  BOOL: { bits: 1, cls: 'bool' }, BYTE: { bits: 8, cls: 'bits' }, WORD: { bits: 16, cls: 'bits' }, DWORD: { bits: 32, cls: 'bits' }, LWORD: { bits: 64, cls: 'bits' },
  SINT: I(8, true), INT: I(16, true), DINT: I(32, true), LINT: I(64, true), USINT: I(8, false), UINT: I(16, false), UDINT: I(32, false), ULINT: I(64, false),
  REAL: { bits: 32, cls: 'real' }, LREAL: { bits: 64, cls: 'real' }, TIME: { bits: 32, cls: 'time', signed: true }, LTIME: { bits: 64, cls: 'time', signed: true }, S5TIME: { bits: 16, cls: 'time' },
  DATE: { bits: 16, cls: 'date' }, TIME_OF_DAY: { bits: 32, cls: 'date' }, CHAR: { bits: 8, cls: 'char' }, WCHAR: { bits: 16, cls: 'char' }, VOID: { bits: 0, cls: 'hw' },
};
const ALIAS: Record<string, string> = {
  TOD: 'TIME_OF_DAY', HW_ANY: 'UINT', HW_IO: 'UINT', HW_HSC: 'UINT', HW_DEVICE: 'UINT', HW_PWM: 'UINT', HW_PTO: 'UINT', HW_SUBMODULE: 'UINT', HW_IOSYSTEM: 'UINT', HW_DPSLAVE: 'UINT', HW_INTERFACE: 'UINT',
  OB_ANY: 'INT', OB_CYCLIC: 'INT', OB_ATT: 'INT', OB_PCYCLE: 'INT', OB_STARTUP: 'INT', EVENT_ANY: 'DWORD', EVENT_ATT: 'DWORD', EVENT_HWINT: 'DWORD', PORT: 'UINT', CONN_ANY: 'WORD', CONN_OUC: 'WORD', DB_ANY: 'UINT', RTM: 'UINT', BLOCK_FB: 'UINT', BLOCK_FC: 'UINT', TIMER: 'UINT', COUNTER: 'UINT',
};
/** 显示用的博途大小写写法 */
export const PRETTY: Record<string, string> = { BOOL: 'Bool', BYTE: 'Byte', WORD: 'Word', DWORD: 'DWord', LWORD: 'LWord', SINT: 'SInt', INT: 'Int', DINT: 'DInt', LINT: 'LInt', USINT: 'USInt', UINT: 'UInt', UDINT: 'UDInt', ULINT: 'ULInt', REAL: 'Real', LREAL: 'LReal', TIME: 'Time', LTIME: 'LTime', S5TIME: 'S5Time', DATE: 'Date', TIME_OF_DAY: 'Time_Of_Day', CHAR: 'Char', WCHAR: 'WChar', VOID: 'Void' };

// ---- 系统数据类型（定时器、计数器、运动控制等背景数据结构）----
const tm = (s: string): TM[] => s.trim().split(/\s*;\s*/).filter(Boolean).map(x => { const [n, t, sec] = x.split(':'); return { name: n.trim(), ty: P(t.trim().toUpperCase()), sec: sec?.trim() }; });
const TIMER_M = tm('PT:Time:in;ET:Time:out;IN:Bool:in;Q:Bool:out');
const CTR = (t: string) => tm(`CU:Bool:in;CD:Bool:in;R:Bool:in;LD:Bool:in;QU:Bool:out;QD:Bool:out;PV:${t}:in;CV:${t}:out`);
const MCB = 'Done:Bool:out;Busy:Bool:out;CommandAborted:Bool:out;Error:Bool:out;ErrorID:Word:out;ErrorInfo:Word:out';
export const SYS: Record<string, TM[]> = {
  IEC_TIMER: TIMER_M, TON_TIME: TIMER_M, TOF_TIME: TIMER_M, TP_TIME: TIMER_M, TONR_TIME: [...TIMER_M, ...tm('R:Bool:in')], TON: TIMER_M, TOF: TIMER_M, TP: TIMER_M, TONR: [...TIMER_M, ...tm('R:Bool:in')],
  R_TRIG: tm('CLK:Bool:in;Q:Bool:out;Stat_Bit:Bool'), F_TRIG: tm('CLK:Bool:in;Q:Bool:out;Stat_Bit:Bool'),
  CTRL_HSC: tm('HSC:UInt:in;DIR:Bool:in;CV:Bool:in;RV:Bool:in;PERIOD:Bool:in;NEW_DIR:Int:in;NEW_CV:DInt:in;NEW_RV:DInt:in;NEW_PERIOD:Int:in;BUSY:Bool:out;STATUS:Word:out'),
  PID_COMPACT: tm('Setpoint:Real:in;Input:Real:in;Input_PER:Word:in;Disturbance:Real:in;ManualEnable:Bool:in;ManualValue:Real:in;ErrorAck:Bool:in;Reset:Bool:in;ModeActivate:Bool:in;Mode:Int:in;ScaledInput:Real:out;Output:Real:out;Output_PER:Word:out;Output_PWM:Bool:out;SetpointLimit_H:Bool:out;SetpointLimit_L:Bool:out;InputWarning_H:Bool:out;InputWarning_L:Bool:out;State:Int:out;Error:Bool:out;ErrorBits:DWord:out;Gain:Real;Ti:Real;Td:Real;OutputUpperLimit:Real;OutputLowerLimit:Real;CycleTime:Real'),
  SINA_POS: tm('ModePos:Int:in;EnableAxis:Bool:in;CancelTraversing:Bool:in;IntermediateStop:Bool:in;Positive:Bool:in;Negative:Bool:in;Jog1:Bool:in;Jog2:Bool:in;FlyRef:Bool:in;AckError:Bool:in;ExecuteMode:Bool:in;Position:DInt:in;Velocity:DInt:in;OverV:Int:in;OverAcc:Int:in;OverDec:Int:in;ConfigEPos:DWord:in;HWIDSTW:UInt:in;HWIDZSW:UInt:in;AxisEnabled:Bool:out;AxisPosOk:Bool:out;AxisRef:Bool:out;AxisWarn:Bool:out;AxisError:Bool:out;Lockout:Bool:out;ActVelocity:DInt:out;ActPosition:DInt:out;ActMode:Int:out;EPosZSW1:Word:out;EPosZSW2:Word:out;ActWarn:Word:out;ActFault:Word:out;Error:Bool:out;Status:Int:out;DiagID:Word:out'),
  MC_POWER: tm('Axis:TO:inout;Enable:Bool:in;StartMode:Int:in;StopMode:Int:in;Status:Bool:out;Busy:Bool:out;Error:Bool:out;ErrorID:Word:out;ErrorInfo:Word:out'),
  MC_RESET: tm('Axis:TO:inout;Execute:Bool:in;Restart:Bool:in;Done:Bool:out;Busy:Bool:out;Error:Bool:out;ErrorID:Word:out;ErrorInfo:Word:out'),
  MC_HOME: tm('Axis:TO:inout;Execute:Bool:in;Position:LReal:in;Mode:Int:in;' + MCB + ';ReferenceMarkPosition:LReal:out'),
  MC_HALT: tm('Axis:TO:inout;Execute:Bool:in;' + MCB),
  MC_STOP: tm('Axis:TO:inout;Execute:Bool:in;Mode:Int:in;' + MCB),
  MC_MOVEABSOLUTE: tm('Axis:TO:inout;Execute:Bool:in;Position:LReal:in;Velocity:LReal:in;Direction:Int:in;' + MCB),
  MC_MOVERELATIVE: tm('Axis:TO:inout;Execute:Bool:in;Distance:LReal:in;Velocity:LReal:in;' + MCB),
  MC_MOVEVELOCITY: tm('Axis:TO:inout;Execute:Bool:in;Velocity:LReal:in;Direction:Int:in;Current:Bool:in;PositionControlled:Bool:in;InVelocity:Bool:out;Busy:Bool:out;CommandAborted:Bool:out;Error:Bool:out;ErrorID:Word:out;ErrorInfo:Word:out'),
  MC_MOVEJOG: tm('Axis:TO:inout;JogForward:Bool:in;JogBackward:Bool:in;Velocity:LReal:in;PositionControlled:Bool:in;InVelocity:Bool:out;Busy:Bool:out;CommandAborted:Bool:out;Error:Bool:out;ErrorID:Word:out;ErrorInfo:Word:out'),
};
for (const t of ['INT', 'DINT', 'UINT', 'SINT', 'USINT', 'UDINT']) for (const c of ['CTU', 'CTD', 'CTUD']) SYS[`${c}_${t}`] = CTR(t);
Object.assign(SYS, { IEC_COUNTER: CTR('INT'), IEC_DCOUNTER: CTR('DINT'), IEC_SCOUNTER: CTR('SINT'), IEC_UCOUNTER: CTR('UINT'), IEC_UDCOUNTER: CTR('UDINT'), IEC_USCOUNTER: CTR('USINT'), CTU: CTR('INT'), CTD: CTR('INT'), CTUD: CTR('INT') });
export const TO_M: TM[] = tm('Position:LReal;Velocity:LReal;ActualPosition:LReal;ActualVelocity:LReal');
TO_M.push(
  { name: 'StatusBits', ty: { k: 's', m: tm('Activated:Bool;Enable:Bool;HomingDone:Bool;Done:Bool;Error:Bool;StandStill:Bool;PositioningCommand:Bool;SpeedCommand:Bool;HomingCommand:Bool;Accelerating:Bool;ConstantVelocity:Bool;Decelerating:Bool;SWLimitMinActive:Bool;SWLimitMaxActive:Bool;HWLimitMinActive:Bool;HWLimitMaxActive:Bool') } },
  { name: 'ErrorBits', ty: { k: 's', m: tm('SystemFault:Bool;ConfigFault:Bool;DriveFault:Bool;SWLimit:Bool;HWLimit:Bool;NotHomed:Bool') } },
  { name: 'StatusPositioning', ty: { k: 's', m: tm('Distance:LReal;TargetPosition:LReal') } },
  { name: 'Config', ty: { k: 's', m: tm('MaxVelocity:LReal;Acceleration:LReal;Deceleration:LReal;Jerk:LReal;HomingVelocity:LReal;SwLimitActive:Bool;SwLimitMin:LReal;SwLimitMax:LReal;HomePosition:LReal') } });
export const TO_T: FbT = { k: 'fb', name: 'TO_PositioningAxis', m: TO_M, sys: true };
for (const k in SYS) for (const m of SYS[k]) if ((m.ty as Prim).n === 'TO') m.ty = TO_T;
export const DTL_T: StructT = { k: 's', name: 'DTL', m: tm('YEAR:UInt;MONTH:USInt;DAY:USInt;WEEKDAY:USInt;HOUR:USInt;MINUTE:USInt;SECOND:USInt;NANOSECOND:UDInt') };
/** 系统 FB 的博途显示名 */
export const SYSNAME: Record<string, string> = { PID_COMPACT: 'PID_Compact', SINA_POS: 'SINA_POS', MC_POWER: 'MC_Power', MC_RESET: 'MC_Reset', MC_HOME: 'MC_Home', MC_HALT: 'MC_Halt', MC_STOP: 'MC_Stop', MC_MOVEABSOLUTE: 'MC_MoveAbsolute', MC_MOVERELATIVE: 'MC_MoveRelative', MC_MOVEVELOCITY: 'MC_MoveVelocity', MC_MOVEJOG: 'MC_MoveJog' };

export interface TypeEnv { fb(name: string): TM[] | undefined; udt(name: string): Member[] | undefined; konst(name: string): number | undefined; canon(name: string): string }

export class PlcError extends Error { constructor(msg: string, public pos = 0) { super(msg); } }

export function parseType(s0: string, env?: TypeEnv, sub?: Member[], depth = 0): Type {
  const s = s0.trim(); if (depth > 24) throw new PlcError('数据类型嵌套过深或循环引用: ' + s);
  let m = /^array\s*\[(.+?)\]\s*of\s+(.+)$/is.exec(s);
  if (m) {
    const dims = m[1].split(',').map(d => { const q = d.split('..'); if (q.length !== 2) throw new PlcError('数组界限格式错误: ' + d); return q.map(x => bound(x, env)); });
    let el = parseType(m[2], env, sub, depth + 1);
    for (const [lo, hi] of dims.reverse()) { if (hi < lo) throw new PlcError(`数组上限小于下限: ${s}`); if (hi - lo > 200000) throw new PlcError('数组过大'); el = { k: 'a', lo, hi, el }; }
    return el;
  }
  m = /^(w?)string\s*(?:\[(\w+)\])?$/i.exec(s); if (m) return { k: 'str', len: m[2] ? bound(m[2], env) : 254, w: !!m[1] };
  const u = s.toUpperCase();
  if (u === 'STRUCT') return { k: 's', m: (sub || []).map(x => mem(x, env, depth)) };
  if (u === 'DTL') return DTL_T;
  if (PRIMS[u]) return P(u); if (ALIAS[u]) return P(ALIAS[u]);
  if (u === 'TO_POSITIONINGAXIS' || u === 'TO_SPEEDAXIS' || u === 'TO_AXIS_PTO') return TO_T;
  if (u === 'VARIANT') throw new PlcError('暂不支持 Variant 数据类型');
  if (SYS[u]) return { k: 'fb', name: u, m: SYS[u], sys: true };
  const nm = s.replace(/^"|"$/g, '');
  const ud = env?.udt(nm); if (ud) return { k: 's', name: env!.canon(nm), m: ud.map(x => mem(x, env, depth)) };
  const fb = env?.fb(nm); if (fb) return { k: 'fb', name: env!.canon(nm), m: fb }; const lib = nm.toUpperCase(); if (SYS[lib]) return { k: 'fb', name: lib, m: SYS[lib], sys: true };
  throw new PlcError(`未知的数据类型 “${s}”`);
}
const mem = (x: Member, env: TypeEnv | undefined, d: number): TM => ({ name: x.name, ty: parseType(x.type, env, x.m, d + 1), start: x.start, comment: x.comment, retain: x.retain });
function bound(x: string, env?: TypeEnv): number { x = x.trim(); if (/^-?\d+$/.test(x)) return +x; const v = env?.konst(x.replace(/^#/, '').replace(/^"|"$/g, '')); if (v === undefined) throw new PlcError('无法解析数组界限: ' + x); return v; }

export function tname(t: Type): string {
  switch (t.k) {
    case 'p': return PRETTY[t.n] || t.n; case 'a': return `Array[${t.lo}..${t.hi}] of ${tname(t.el)}`; case 's': return t.name ? (t.name === 'DTL' ? 'DTL' : `"${t.name}"`) : 'Struct';
    case 'str': return (t.w ? 'WString' : 'String') + (t.len !== 254 ? `[${t.len}]` : ''); case 'fb': return t.sys ? (SYSNAME[t.name] || t.name) : `"${t.name}"`; case 'lit': return t.n === 'int' ? 'Int' : 'Real';
  }
}
export function same(a: Type, b: Type): boolean {
  if (a.k !== b.k) return false;
  if (a.k === 'p') return a.n === (b as Prim).n; if (a.k === 'str') return true;
  if (a.k === 'a') { const c = b as Arr; return a.hi - a.lo === c.hi - c.lo && same(a.el, c.el); }
  if (a.k === 'fb') { const n = (b as FbT).name; return a.name === n || (!!a.sys && !!(b as FbT).sys && a.m === (b as FbT).m); }
  if (a.k === 's') { const c = b as StructT; if (a.name && c.name) return a.name === c.name; return a.m.length === c.m.length && a.m.every((x, i) => same(x.ty, c.m[i].ty)); }
  return false;
}

// ---- 常量解析 ----
const SHORT: Record<string, string> = { B: 'BYTE', W: 'WORD', DW: 'DWORD', LW: 'LWORD', L: 'DINT', C: 'WORD' };
const TU: Record<string, number> = { d: 864e5, h: 36e5, m: 6e4, s: 1e3, ms: 1, us: 1e-3, ns: 1e-6 };
export function parseTime(s: string): number | undefined {
  let t = s.replace(/^(t|time|lt|ltime|s5t|s5time)#/i, '').replace(/_/g, '').toLowerCase(), neg = false;
  if (t[0] === '-') { neg = true; t = t.slice(1); }
  let v = 0, ok = false; const re = /(\d+(?:\.\d+)?)(ms|us|ns|d|h|m|s)/y; let m; re.lastIndex = 0; let last = 0;
  while ((m = re.exec(t))) { v += +m[1] * TU[m[2]]; ok = true; last = re.lastIndex; }
  return ok && last === t.length ? (neg ? -v : v) : undefined;
}
export function fmtTime(ms: number): string {
  if (!ms) return 'T#0ms'; let s = ms < 0 ? '-' : ''; ms = Math.abs(Math.round(ms)); const p: string[] = [];
  for (const [u, k] of [['d', 864e5], ['h', 36e5], ['m', 6e4], ['s', 1e3], ['ms', 1]] as [string, number][]) { const n = Math.floor(ms / k); if (n) { p.push(n + u); ms -= n * k; } }
  return 'T#' + s + p.join('_');
}
export interface Lit { ty: Type; v: any }
export function parseLit(s0: string): Lit | undefined {
  const s = s0.trim(), u = s.toUpperCase(); let m;
  if (u === 'TRUE' || u === 'BOOL#TRUE' || u === 'BOOL#1') return { ty: BOOL, v: true }; if (u === 'FALSE' || u === 'BOOL#FALSE' || u === 'BOOL#0') return { ty: BOOL, v: false };
  if (/^[+-]?\d[\d_]*$/.test(s)) return { ty: { k: 'lit', n: 'int' }, v: +s.replace(/_/g, '') };
  if (/^[+-]?\d[\d_]*(\.\d+)?(e[+-]?\d+)?$/i.test(s)) return { ty: { k: 'lit', n: 'real' }, v: +s.replace(/_/g, '') };
  if ((m = /^(2|8|16)#([0-9a-f_]+)$/i.exec(s))) { const v = parseInt(m[2].replace(/_/g, ''), +m[1]); return isNaN(v) ? undefined : { ty: { k: 'lit', n: 'int' }, v }; }
  if (/^(t|time|s5t|s5time)#/i.test(s)) { const v = parseTime(s); return v === undefined ? undefined : { ty: TIME, v: Math.trunc(v) }; }
  if (/^(lt|ltime)#/i.test(s)) { const v = parseTime(s); return v === undefined ? undefined : { ty: P('LTIME'), v }; }
  if ((m = /^(d|date)#(\d+)-(\d+)-(\d+)$/i.exec(s))) return { ty: P('DATE'), v: Math.round((Date.UTC(+m[2], +m[3] - 1, +m[4]) - Date.UTC(1990, 0, 1)) / 864e5) };
  if ((m = /^(tod|time_of_day)#(\d+):(\d+)(?::(\d+)(?:\.(\d+))?)?$/i.exec(s))) return { ty: P('TIME_OF_DAY'), v: +m[2] * 36e5 + +m[3] * 6e4 + (+m[4] || 0) * 1e3 + (m[5] ? Math.round(+('0.' + m[5]) * 1000) : 0) };
  if ((m = /^dtl#(\d+)-(\d+)-(\d+)(?:-(\d+):(\d+):(\d+)(?:\.(\d+))?)?$/i.exec(s))) { const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return { ty: DTL_T, v: { YEAR: +m[1], MONTH: +m[2], DAY: +m[3], WEEKDAY: d.getUTCDay() + 1, HOUR: +m[4] || 0, MINUTE: +m[5] || 0, SECOND: +m[6] || 0, NANOSECOND: +(m[7] || 0) } }; }
  if ((m = /^(?:w?string#|w?char#)?'((?:[^'$]|\$.)*)'$/is.exec(s))) { const v = m[1].replace(/\$(.)/g, (_, c) => ({ N: '\n', n: '\n', L: '\n', l: '\n', R: '\r', r: '\r', T: '\t', t: '\t' } as any)[c] || c); return { ty: /^w?char#/i.test(s) ? P('CHAR') : { k: 'str', len: 254 }, v }; }
  if ((m = /^([a-z_]+)#(.+)$/i.exec(s)) && (PRIMS[m[1].toUpperCase()] || SHORT[m[1].toUpperCase()])) { const t = SHORT[m[1].toUpperCase()] || m[1].toUpperCase(), i = parseLit(m[2]); if (!i || typeof i.v !== 'number') return; return { ty: P(t), v: wrapV(t, i.v) }; }
  return undefined;
}
export function wrapV(t: string, v: number): any {
  switch (t) {
    case 'BOOL': return !!v; case 'SINT': return v << 24 >> 24; case 'INT': return v << 16 >> 16; case 'DINT': case 'TIME': return v | 0; case 'USINT': case 'BYTE': return v & 255; case 'UINT': case 'WORD': case 'DATE': return v & 65535;
    case 'UDINT': case 'DWORD': case 'TIME_OF_DAY': return v >>> 0; case 'REAL': return Math.fround(v); case 'LREAL': case 'LTIME': return v; default: return Math.trunc(v);
  }
}
/** 生成一个类型的默认值（start 为起始值文本） */
export function defVal(t: Type, start?: string, konst?: (n: string) => any): any {
  switch (t.k) {
    case 'p': {
      if (start !== undefined && start !== '') { const l = parseLit(start); if (l) { if (typeof l.v === 'number') return t.n === 'BOOL' ? !!l.v : t.n === 'REAL' ? Math.fround(l.v) : l.v; return l.v; } const c = konst?.(start); if (c !== undefined) return c; }
      return t.n === 'BOOL' ? false : t.n === 'CHAR' || t.n === 'WCHAR' ? '' : 0;
    }
    case 'str': { const l = start ? parseLit(start) : undefined; return typeof l?.v === 'string' ? l.v : ''; }
    case 'a': {
      const n = t.hi - t.lo + 1, out = new Array(n + 1); let vals: string[] | undefined;
      if (start && /^\[.*\]$/s.test(start.trim())) vals = expandArr(start.trim().slice(1, -1));
      for (let i = 0; i <= n; i++) out[i] = defVal(t.el, vals ? vals[i] : (vals === undefined && start && !start.trim().startsWith('[') ? start : undefined), konst); // 末位是越界访问的缓冲单元
      return out;
    }
    case 's': case 'fb': {
      const o: any = {}; for (const m of t.m) o[m.name] = defVal(m.ty, m.start, konst);
      if (t.k === 'fb' && t.name === 'PID_COMPACT') Object.assign(o, { Gain: 1, Ti: 20, Td: 0, OutputUpperLimit: 100, CycleTime: 0.1, Mode: 3 });
      if (t.k === 'fb' && t.name === 'MC_POWER') Object.assign(o, { StartMode: 1 });
      if (t.k === 'fb' && t.name === 'SINA_POS') Object.assign(o, { CancelTraversing: true, IntermediateStop: true, OverV: 100, OverAcc: 100, OverDec: 100, ConfigEPos: 3 });
      return o;
    }
    case 'lit': return 0;
  }
}
function expandArr(s: string): string[] { const out: string[] = []; let d = 0, cur = ''; const push = () => { const c = cur.trim(); const m = /^(\d+)\((.*)\)$/s.exec(c); if (m) for (let i = 0; i < +m[1]; i++) out.push(m[2]); else out.push(c); cur = ''; }; for (const ch of s) { if (ch === '[' || ch === '(') d++; if (ch === ']' || ch === ')') d--; if (ch === ',' && !d) push(); else cur += ch; } if (cur.trim()) push(); return out; }

export function fmtVal(v: any, t?: Type): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'; if (typeof v === 'string') return `'${v}'`;
  if (typeof v === 'number') {
    if (t?.k === 'p') { if (t.n === 'TIME' || t.n === 'LTIME') return fmtTime(v); const p = PRIMS[t.n]; if (p?.cls === 'bits') return '16#' + v.toString(16).toUpperCase().padStart(p.bits / 4, '0'); if (p?.cls === 'real') return fmtReal(v); }
    return Number.isInteger(v) ? String(v) : fmtReal(v);
  }
  return '...';
}
export function fmtReal(v: number): string { if (!isFinite(v)) return String(v); if (Number.isInteger(v) && Math.abs(v) < 1e9) return v.toFixed(1); const a = Math.abs(v); return a !== 0 && (a < 1e-3 || a >= 1e9) ? v.toExponential(4) : String(+v.toPrecision(7)); }

// ---- 标准访问 DB 的绝对地址偏移 ----
export interface OffRow { bit: number; path: string; ty: Type }
export function layout(ms: TM[]): { rows: OffRow[]; size: number } {
  const rows: OffRow[] = []; let p = 0; // 以位为单位
  const al = (n: number) => { p = Math.ceil(p / n) * n; };
  const put = (ty: Type, path: string) => {
    if (ty.k === 'p') { const b = PRIMS[ty.n].bits; if (b === 1) { rows.push({ bit: p, path, ty }); p += 1; } else { al(b === 8 ? 8 : 16); rows.push({ bit: p, path, ty }); p += b; } }
    else if (ty.k === 'str') { al(16); rows.push({ bit: p, path, ty }); p += (ty.len + 2) * (ty.w ? 16 : 8); al(16); }
    else if (ty.k === 'a') { al(16); const n = Math.min(ty.hi - ty.lo + 1, 4096); for (let i = 0; i < n; i++) put(ty.el, `${path}[${ty.lo + i}]`); al(16); }
    else if (ty.k !== 'lit') { al(16); rows.push({ bit: p, path, ty }); for (const m of ty.m) put(m.ty, path + '.' + m.name); al(16); }
  };
  for (const m of ms) put(m.ty, m.name); al(16); return { rows, size: p / 8 };
}
