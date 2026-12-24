// 总线驱动器：PROFINET 报文控制的伺服（SINAMICS V90 PN 类）
//   · 报文 111：驱动器内部的基本定位器 EPOS，配合功能块 SINA_POS 使用
//   · 报文 3 + 附加报文 750：转速控制 + 转矩上下限
// PLC 只看得到 I/Q 区里的过程数据字(PZD)，与真实设备一致：程序写控制字、设定值，驱动器回状态字、实际值
import { Servo } from './motion';
import type { Cpu } from './runtime';
export interface Drive { name: string; tel: string; sv: Servo; hw: { name: string; id: number; iw: number; qw: number; ni: number; nq: number }[]; /** 主电源是否接通 */ power: () => boolean; put(c: Cpu): void; get(c: Cpu): void; step(dt: number): void; info(): string; fault: number; warn: number }
const u16 = (a: Uint8Array, b: number) => a[b] << 8 | a[b + 1], s16 = (v: number) => v << 16 >> 16, s32 = (h: number, l: number) => (h << 16 | l) | 0, w16 = (a: Uint8Array, b: number, v: number) => { a[b] = v >> 8 & 255; a[b + 1] = v & 255; };
const bit = (w: number, n: number) => !!(w >> n & 1);
/** 故障、报警代码说明（SINAMICS 编号） */
export const DRV_TXT: Record<number, string> = { 7220: 'PLC 控制请求丢失（CPU 停机或 STW1.10=0）', 7451: '位置监控：停不到目标位置', 7452: '位置跟随误差过大（被顶住或撞到东西）', 7458: '回零时没有找到参考点挡块', 7481: '已越过软件限位（负向）', 7482: '已越过软件限位（正向）', 7490: '运动中被撤掉使能', 30003: '直流母线欠压（伺服主电源没有接通）', 7456: '设定速度被限制', 7461: '还没有回零，不能绝对定位', 7462: '程序段编号无效', 7477: '目标位置小于软件负限位', 7478: '目标位置大于软件正限位', 7486: '中间停止 = 0，禁止运行', 7487: '拒绝任务 = 0，禁止运行', 30005: '功率单元过载（长时间顶死）' };
/** PROFIdrive 状态机：S1 接通禁止 → S2 准备接通 → S3 准备运行 → S4 运行 */
class State {
  st: 1 | 2 | 3 | 4 = 1; stop: '' | 'off1' | 'off3' = '';
  /** still=电机已停稳。返回 true 表示正在带电运行 */
  run(s: number, pwr: boolean, fault: boolean, still: boolean) {
    const on = bit(s, 0), o2 = bit(s, 1), o3 = bit(s, 2), en = bit(s, 3); if (fault || !pwr || !o2) { this.st = 1; this.stop = ''; return false; }
    switch (this.st) {
      case 1: if (!on && o3) this.st = 2; break; case 2: if (!o3) this.st = 1; else if (on) this.st = 3; break; case 3: if (!o3) this.st = 1; else if (!on) this.st = 2; else if (en) this.st = 4; break;
      case 4: if (!o3) this.stop = 'off3'; else if (!on) this.stop ||= 'off1'; else if (this.stop === 'off1') this.stop = ''; if (!en && !this.stop) this.st = 3; if (this.stop && still) { this.st = this.stop === 'off3' ? 1 : 2; this.stop = ''; }
    } return this.st === 4;
  }
  zsw(fault: boolean, warn: boolean) { const s = this.st; return (s >= 2 ? 1 : 0) | (s >= 3 ? 2 : 0) | (s === 4 ? 4 : 0) | (fault ? 8 : 0) | 16 | (this.stop === 'off3' ? 0 : 32) | (s === 1 ? 64 : 0) | (warn ? 128 : 0) | 512; }
}
export interface EposCfg { iw: number; qw: number; id: number; /** 每毫米的长度单位数 */ lu?: number; acc: number; dec: number; /** 参考点坐标 mm */ ref: number; /** 回零方向 */ refDir?: 1 | -1; refV?: number; swMin?: number; swMax?: number; /** 允许跟随误差 mm */ lag?: number; jogV?: number; /** 100% 转速对应的线速度 mm/s */ vn?: number; blocks?: { pos: number; v: number }[] }
/** 报文 111 + EPOS 基本定位器。sv 的位置是机械位置，pos 是回零后的坐标 */
export class Epos implements Drive {
  tel = '西门子报文 111'; hw: Drive['hw']; fault = 0; warn = 0; ref = false; off = 0; p: number; v = 0; power: () => boolean = () => true; q = new Uint16Array(12); private s0 = 0; private p0 = 0; private sm = new State(); private task: { k: 'pos' | 'setup' | 'jog' | 'ref'; tgt: number; v: number; ph: number; dir: number; dist: number; blk?: boolean } | null = null; private ok = true; private ack = false; private done = 0; lu: number; vn: number; lag: number; private stall = 0; private block = 0; private ad = 0;
  constructor(public name: string, public sv: Servo, public c: EposCfg) { this.lu = c.lu ?? 1000; this.vn = c.vn ?? sv.vmax; this.lag = c.lag ?? 12; this.p = sv.pos; this.hw = [{ name: `${name}~报文111`, id: c.id, iw: c.iw, qw: c.qw, ni: 12, nq: 12 }]; }
  get pos() { return this.p - this.off; } get act() { return this.sv.pos - this.off; } get enabled() { return this.sm.st === 4; } get state() { return this.sm.st; } get busy() { return !!this.task; }
  trip(n: number) { if (!this.fault) { this.fault = n; this.task = null; } }
  info() { return this.fault ? `F${String(this.fault).padStart(5, '0')} ${DRV_TXT[this.fault] || ''}` : this.warn ? `A${String(this.warn).padStart(5, '0')} ${DRV_TXT[this.warn] || ''}` : ['', '接通禁止', '准备接通', '准备运行', this.task ? { pos: '定位中', setup: '调试运行', jog: '点动', ref: '回零中' }[this.task.k] : '运行（静止）'][this.sm.st]; }
  get(c: Cpu) { for (let k = 0; k < 12; k++) this.q[k] = u16(c.Q, this.c.qw + k * 2); }
  step(dt: number) {
    const c = this.c, q = this.q, sv = this.sv, lu = this.lu, s1 = q[0], p1 = q[1], p2 = q[2], lead = bit(s1, 10), up = (n: number) => bit(s1, n) && !bit(this.s0, n); this.warn = 0;
    if (this.sm.st === 4 && !this.power()) this.trip(30003); if (this.sm.st === 4 && !lead) this.trip(7220);
    if (this.fault && up(7)) { if (!(this.fault === 30003 && !this.power())) this.fault = 0; }
    const was = this.sm.st === 4, run = this.sm.run(lead ? s1 : s1 & ~1, this.power(), !!this.fault, Math.abs(this.v) < 1e-6); if (run && !was) { this.p = sv.pos; this.v = 0; this.task = null; } sv.enabled = run;
    if (!run) { this.v = 0; this.p = sv.pos; this.task = null; this.s0 = s1; this.p0 = p2; this.ack = false; return; }
    const ov = Math.min(1.99, q[4] / 0x4000), oa = Math.max(.01, Math.min(1, q[9] / 0x4000)), od = Math.max(.01, Math.min(1, q[10] / 0x4000)), A = c.acc * oa; let D = c.dec * od, tv = 0; const vmax = sv.vmax;
    if (bit(p2, 1) && !bit(this.p0, 1) && !this.task) { this.off = this.p - c.ref; this.ref = true; }                                    // 直接设置参考点
    const jog = bit(s1, 8) !== bit(s1, 9) ? (bit(s1, 8) ? -1 : 1) : 0, mdi = bit(p1, 15), hold = !bit(s1, 5), rej = !bit(s1, 4) || (!mdi && this.task?.k === 'pos' && !this.task.blk); let T = this.task;
    const start = (t: any) => { this.task = T = t; this.ok = false; this.ack = true; this.stall = 0; };
    if (jog) { const v = Math.min(vmax, (c.jogV ?? vmax * .1)) * ov; if (!T || T.k !== 'jog') { if (!T || T.k === 'setup') start({ k: 'jog', tgt: bit(p2, 5) ? this.p + jog * 10 : 0, v, ph: bit(p2, 5) ? 1 : 0, dir: jog, dist: 0 }); } else { T.v = v; T.dir = jog; } } else if (T?.k === 'jog' && !T.ph) T.dir = 0;
    if (bit(s1, 11) && !bit(this.s0, 11) && !T) start({ k: 'ref', tgt: 0, v: c.refV ?? vmax * .15, ph: 0, dir: c.refDir ?? 1, dist: 0 }); else if (!bit(s1, 11) && T?.k === 'ref' && T.ph < 3) T.ph = 9;
    if (mdi) {
      const vv = Math.abs(s32(q[7], q[8])) * 1000 / lu / 60 * ov, cont = bit(p1, 12); let v = vv; if (v > vmax) { v = vmax; this.warn = 7456; }
      if (bit(p1, 14)) { const d = bit(p1, 9) === bit(p1, 10) ? 0 : bit(p1, 9) ? 1 : -1; if ((up(6) || cont) && d && (!T || T.k !== 'setup')) { if (!T || T.k === 'pos') start({ k: 'setup', tgt: 0, v, ph: 0, dir: d, dist: 0 }); } if (T?.k === 'setup') { if (up(6) || cont) T.v = v; T.dir = bit(s1, 6) || cont ? d : 0; } }
      else if (up(6) || (cont && bit(p1, 8) && T?.k === 'pos')) {
        const x = s32(q[5], q[6]) / lu, abs = bit(p1, 8), base = abs ? 0 : T?.k === 'pos' ? T.tgt - this.off : this.pos, t = abs ? x : base + x; if (abs && !this.ref) this.warn = this.done = 7461;
        else if (bit(p2, 14) && this.ref && c.swMin !== undefined && t < c.swMin - 1e-6) this.done = 7477; else if (bit(p2, 14) && this.ref && c.swMax !== undefined && t > c.swMax + 1e-6) this.done = 7478; else if (v <= 0) this.done = 7456; else if (!T || T.k === 'pos' || T.k === 'setup') { this.done = 0; start({ k: 'pos', tgt: t + this.off, v, ph: 0, dir: 0, dist: 0 }); }
      }
    } else if (T?.k === 'setup') T.dir = 0; else if (up(6) && !jog && !bit(s1, 11)) { const n = p1 & 63, b = c.blocks?.[n]; this.block = n; if (!b) this.done = 7462; else if (!this.ref) this.done = 7461; else { this.done = 0; start({ k: 'pos', tgt: b.pos + this.off, v: b.v * ov, ph: 0, dir: 0, dist: 0, blk: true }); } }
    if (!bit(s1, 6)) this.ack = false; if (this.done) this.warn = this.done; if (!bit(s1, 6)) this.done = 0; if (T && rej) this.warn = 7487; else if (T && hold) this.warn = 7486;
    // ---- 速度规划 ----
    const cam = bit(p2, 2); T = this.task;
    if (this.sm.stop) { if (this.sm.stop === 'off3') D = c.dec * 2; tv = 0; }
    else if (T) {
      if (rej) { D = c.dec; if (Math.abs(this.v) < 1e-6) { this.task = null; } } else if (hold) tv = 0;
      else if (T.k === 'pos' || (T.k === 'jog' && T.ph)) { const d = T.tgt - this.p, vs = Math.sqrt(2 * D * Math.abs(d)); tv = Math.sign(d) * Math.min(T.v, Math.max(0, vs - D * dt * .5)); if ((Math.abs(d) < Math.max(5e-4, T.v * dt * .02) && Math.abs(this.v) <= D * dt * 1.5) || (Math.abs(this.v) * dt > Math.abs(d) && Math.abs(this.v) < 2 * D * dt + 5)) { this.p = T.tgt; this.v = 0; tv = 0; if (Math.abs(sv.pos - this.p) < .3) { if (T.k === 'pos' || !jog) { this.task = null; this.ok = true; } } else if ((this.stall += dt) > 1) { this.trip(7451); return; } } }
      else if (T.k === 'jog' || T.k === 'setup') { tv = T.dir * T.v; if (!T.dir && Math.abs(this.v) < 1e-6) { this.task = null; this.ok = true; } }
      else if (T.k === 'ref') { // 找挡块 → 反向慢速退出挡块 → 挡块边沿就是参考点
        if (T.ph === 0) { tv = T.dir * T.v; T.dist += Math.abs(sv.vel) * dt; if (cam) T.ph = 1; else if (T.dist > (sv.max - sv.min) * 1.1 || this.stall > .4) { this.trip(7458); return; } }
        if (T.ph === 1) { tv = 0; if (Math.abs(this.v) < 1e-6) T.ph = 2; } if (T.ph === 2) { tv = -T.dir * Math.min(T.v, 20); if (!cam) { this.off = this.p - c.ref; this.ref = true; T.ph = 3; } } if (T.ph === 3 || T.ph === 9) { tv = 0; if (Math.abs(this.v) < 1e-6) { this.ok = T.ph === 3; this.task = null; } }
      }
      if (bit(p2, 14) && this.ref && T.k !== 'ref' && tv) { const lo = (c.swMin ?? -1e9) + this.off, hi = (c.swMax ?? 1e9) + this.off, room = tv > 0 ? hi - this.p : this.p - lo; if (room < -1) { this.trip(tv > 0 ? 7482 : 7481); } else tv = Math.sign(tv) * Math.min(Math.abs(tv), Math.sqrt(2 * D * Math.max(0, room))); }
    }
    const e = this.p - sv.pos, tol = this.lag + Math.abs(this.v) / 45, inc = Math.abs(tv) > Math.abs(this.v) && tv * this.v >= 0, L = (inc ? A : D) * dt, v0 = Math.abs(this.v); this.v += Math.max(-L, Math.min(L, tv - this.v)); this.ad = Math.sign(Math.round((Math.abs(this.v) - v0) * 1e3)); this.s0 = s1; this.p0 = p2;
    if (T?.k === 'ref' && Math.abs(e) > tol * .7) { this.stall += dt; this.p = sv.pos + Math.sign(e) * tol * .7; } else if (Math.abs(e) > tol) this.trip(7452); this.p += this.v * dt; sv.cmd = this.p;
  }
  put(c: Cpu) {
    const a = this.c.iw, I = c.I, sv = this.sv, f = !!this.fault, T = this.task, run = this.sm.st === 4, still = Math.abs(sv.vel) < .5; let z = this.sm.zsw(f, !!this.warn); const pz1 = (this.block & 63) | (T?.k === 'jog' ? 1 << 10 : 0) | (T?.k === 'ref' ? 1 << 11 : 0) | (T?.k === 'setup' ? 1 << 14 : 0) | (T?.k === 'pos' ? 1 << 15 : 0), lo = this.c.swMin, hi = this.c.swMax, ps = this.act;
    if (Math.abs(sv.follow) < this.lag) z |= 1 << 8; if (run && this.ok && !T) z |= 1 << 10; if (this.ref) z |= 1 << 11; if (this.ack) z |= 1 << 12; if (still) z |= 1 << 13; if (this.ad > 0) z |= 1 << 14; if (this.ad < 0) z |= 1 << 15;
    const pz2 = (this.warn === 7456 ? 2 : 0) | (T ? 0 : 4) | (sv.vel > .5 ? 16 : 0) | (sv.vel < -.5 ? 32 : 0) | (this.ref && lo !== undefined && ps <= lo + .01 ? 64 : 0) | (this.ref && hi !== undefined && ps >= hi - .01 ? 128 : 0) | (T ? 1 << 15 : 0), xa = Math.round(ps * this.lu) | 0, nb = Math.round(sv.vel / this.vn * 0x40000000) | 0;
    const w = [z, pz1, pz2, (run ? 1 << 10 | 1 << 5 : 0), (still ? 4 : 0) | (run ? 1 << 11 | 1 << 13 : 0) | (f ? 0 : 1 << 12) | 0xc0, xa >>> 16, xa & 65535, nb >>> 16, nb & 65535, this.fault, this.warn, 0]; for (let k = 0; k < 12; k++) w16(I, a + k * 2, w[k]);
  }
}
export interface SpdCfg { iw: number; qw: number; id: number; /** 附加报文 750 */ tiw: number; tqw: number; tid: number; /** 100% 转速(p2000)对应的线速度 mm/s */ vn: number; /** 100% 转矩(p2003)对应的推力 N */ fn: number; mass: number; ramp: number; /** 每毫米编码器增量 */ inc?: number }
/** 报文 3（转速设定）+ 附加报文 750（转矩上下限）。负载力由设备模型给出 */
export class SpeedDrive implements Drive {
  tel = '标准报文 3 + 附加报文 750'; hw: Drive['hw']; fault = 0; warn = 0; power: () => boolean = () => true; q = new Uint16Array(5); m = new Int16Array(3); private s0 = 0; private sm = new State(); private rfg = 0; torque = 0; private hot = 0; /** 外力 N（与运动方向相反为正） */ load: (v: number) => number = () => 0;
  constructor(public name: string, public sv: Servo, public c: SpdCfg) { sv.ext = true; this.hw = [{ name: `${name}~报文3`, id: c.id, iw: c.iw, qw: c.qw, ni: 9, nq: 5 }, { name: `${name}~报文750`, id: c.tid, iw: c.tiw, qw: c.tqw, ni: 1, nq: 3 }]; }
  get enabled() { return this.sm.st === 4; } get state() { return this.sm.st; }
  info() { return this.fault ? `F${String(this.fault).padStart(5, '0')} ${DRV_TXT[this.fault] || ''}` : ['', '接通禁止', '准备接通', '准备运行', '运行'][this.sm.st]; }
  get(c: Cpu) { for (let k = 0; k < 5; k++) this.q[k] = u16(c.Q, this.c.qw + k * 2); for (let k = 0; k < 3; k++) this.m[k] = s16(u16(c.Q, this.c.tqw + k * 2)); }
  step(dt: number) {
    const c = this.c, q = this.q, sv = this.sv, s1 = q[0], lead = bit(s1, 10); if (!this.power() && this.sm.st === 4 && !this.fault) this.fault = 30003; if (this.sm.st === 4 && !lead && !this.fault) this.fault = 7220; if (this.fault && bit(s1, 7) && !bit(this.s0, 7) && !(this.fault === 30003 && !this.power())) { this.fault = 0; this.hot = 0; } this.s0 = s1;
    const run = this.sm.run(lead ? s1 : s1 & ~1, this.power(), !!this.fault, Math.abs(sv.vel) < 1); sv.enabled = run; let F = 0;
    if (run) { const set = this.sm.stop || !bit(s1, 4) || !bit(s1, 6) ? 0 : s32(q[1], q[2]) / 0x40000000 * c.vn, tv = Math.max(-sv.vmax, Math.min(sv.vmax, set)); if (bit(s1, 5) || this.sm.stop) { const L = (this.sm.stop === 'off3' ? 3 : 1) * c.vn / c.ramp * dt; this.rfg += Math.max(-L, Math.min(L, tv - this.rfg)); } const hi = this.m[1] / 0x4000 * c.fn, lo = this.m[2] / 0x4000 * c.fn, want = (this.rfg - sv.vel) / 1000 * c.mass / Math.max(dt, .02) + this.load(sv.vel) * Math.sign(this.rfg || sv.vel) + this.m[0] / 0x4000 * c.fn; F = Math.max(lo, Math.min(hi, want)); if (hi < lo) F = hi; } else this.rfg = sv.vel;
    // 推力 - 切削/摩擦阻力 → 速度
    const R = this.load(sv.vel); let v = sv.vel / 1000 + F / c.mass * dt; const dr = R / c.mass * dt; v = Math.abs(v) <= dr ? 0 : v - Math.sign(v) * dr; if (!run) v *= Math.max(0, 1 - 4 * dt); let np = sv.pos + v * 1000 * dt; if (sv.clamp) np = sv.clamp(np); if (np < sv.min) np = sv.min; if (np > sv.max) np = sv.max; sv.vel = (np - sv.pos) / dt; sv.pos = np; sv.cmd = np; this.torque += (F / c.fn - this.torque) * Math.min(1, dt * 20); sv.torque = Math.abs(this.torque);
    if (Math.abs(this.torque) > 1.5 && Math.abs(sv.vel) < 1) { this.hot += dt; if (this.hot > 3 && !this.fault) this.fault = 30005; } else this.hot = Math.max(0, this.hot - dt);
  }
  put(c: Cpu) { const I = c.I, a = this.c.iw, sv = this.sv, still = Math.abs(sv.vel - this.rfg) < this.c.vn * .02, z = this.sm.zsw(!!this.fault, !!this.warn) | (still ? 1 << 8 | 1 << 10 : 0) | 1 << 11 | 1 << 13, n = Math.round(sv.vel / this.c.vn * 0x40000000) | 0, x = Math.round(sv.pos * (this.c.inc ?? 1000)) | 0, w = [z, n >>> 16, n & 65535, this.enabled ? 1 << 10 : 0, 0, x >>> 16, x & 65535, 0, 0]; for (let k = 0; k < 9; k++) w16(I, a + k * 2, w[k]); w16(I, this.c.tiw, Math.round(Math.max(-1.99, Math.min(1.99, this.torque)) * 0x4000) & 65535); }
}
/** SINA_POS(FB284)：把好懂的引脚翻译成报文 111 的控制字，再把状态字翻译回来 */
export function sinaPos(i: any, C: Cpu) {
  const d = C.drives.find(x => x instanceof Epos && x.hw[0].id === i.HWIDSTW) as Epos | undefined, r = C.drives.find(x => x instanceof Epos && x.hw[0].id === i.HWIDZSW) as Epos | undefined;
  if (!r || !d) { i.Error = true; i.Status = s16(r ? 0x8601 : 0x8600); i.DiagID = 0x8090; i.AxisEnabled = i.AxisPosOk = i.AxisRef = i.AxisWarn = i.AxisError = false; i.Lockout = true; return; }
  const m = i.ModePos, cf = i.ConfigEPos >>> 0, cb = (n: number) => !!(cf >>> n & 1), ex = !!i.ExecuteMode, bad = m < 1 || m > 8, b = (v: boolean, n: number) => v ? 1 << n : 0, pct = (v: number, hi: number) => Math.round(Math.max(0, Math.min(hi, v)) / 100 * 0x4000);
  const s1 = b(i.EnableAxis, 0) | b(cb(0), 1) | b(cb(1), 2) | 8 | b(i.CancelTraversing, 4) | b(i.IntermediateStop, 5) | b(ex && !bad && [1, 2, 3, 6].includes(m), 6) | b(i.AckError, 7) | b(i.Jog1 && (m === 7 || m === 8), 8) | b(i.Jog2 && (m === 7 || m === 8), 9) | 1 << 10 | b(ex && m === 4, 11) | b(cb(7), 13);
  const p1 = (m === 6 ? i.Position & 63 : 0) | b(m === 2, 8) | b(i.Positive, 9) | b(i.Negative, 10) | b(cb(8), 12) | b(m === 3, 14) | b(m >= 1 && m <= 3, 15), p2 = b(ex && m === 5, 1) | b(cb(6), 2) | b(m === 8, 5) | b(!!i.FlyRef, 8) | b(cb(2), 14) | b(cb(3), 15), tp = i.Position | 0, tv = i.Velocity | 0;
  const w = [s1, p1, p2, 0, pct(i.OverV, 199), tp >>> 16, tp & 65535, tv >>> 16, tv & 65535, pct(i.OverAcc, 100), pct(i.OverDec, 100), 0], qa = d.c.qw; for (let k = 0; k < 12; k++) w16(C.Q, qa + k * 2, w[k]);
  const g = (k: number) => u16(C.I, r.c.iw + k * 2), z = g(0), z1 = g(1); i.AxisEnabled = bit(z, 2); i.AxisPosOk = bit(z, 10); i.AxisRef = bit(z, 11); i.AxisWarn = bit(z, 7); i.AxisError = bit(z, 3); i.Lockout = bit(z, 6); i.ActPosition = s32(g(5), g(6)); i.ActVelocity = Math.round(s32(g(7), g(8)) / 0x40000000 * r.vn * 60 * r.lu / 1000) | 0; i.EPosZSW1 = z1; i.EPosZSW2 = g(2); i.ActFault = g(9); i.ActWarn = g(10);
  i.ActMode = bit(z1, 15) ? (m === 1 ? 1 : 2) : bit(z1, 14) ? 3 : bit(z1, 11) ? 4 : bit(z1, 13) ? 6 : bit(z1, 10) ? (m === 8 ? 8 : 7) : 0; i.Error = i.AxisError || bad; i.Status = s16(bad ? 0x8202 : i.AxisError ? 0x8401 : i.EnableAxis && i.Lockout ? 0x8402 : 0x7002); i.DiagID = 0;
}
