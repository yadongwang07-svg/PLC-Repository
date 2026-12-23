// 运动控制工艺对象：梯形 + 加加速度限制的速度规划，驱动虚拟伺服
import type { AxisCfg } from './model';
/** 伺服硬件（由 3D 场景里的设备创建）。单位 mm 或 ° */
export class Servo {
  pos = 0; vel = 0; enabled = false; ready = true; fault = false; cmd = 0; torque = 0; home = 0; clamp?: (p: number) => number; load = 1; follow = 0; /** 推荐加速度（防止货物滑移） */ acc?: number; /** 位置由设备模型求解（有外力、碰撞） */ ext = false;
  constructor(public name: string, public min: number, public max: number, public vmax: number, start = 0) { this.pos = this.cmd = start; }
  get atHome() { return this.pos <= this.home + 1; } get hwMin() { return this.pos <= this.min + 0.01; } get hwMax() { return this.pos >= this.max - 0.01; }
  step(dt: number) {
    if (this.ext) return; let v: number; if (this.enabled) { const e = this.cmd - this.pos; v = Math.max(-this.vmax * 1.3, Math.min(this.vmax * 1.3, e * Math.min(60, 1 / dt))); } else { v = this.vel * Math.max(0, 1 - 6 * dt); this.cmd = this.pos; }
    let np = this.pos + v * dt; if (this.clamp) np = this.clamp(np); if (np < this.min) np = this.min; if (np > this.max) np = this.max; const nv = (np - this.pos) / dt; this.torque += (Math.min(1, Math.abs(nv - this.vel) / dt / 6000 * this.load + Math.abs(nv) / this.vmax * 0.25) - this.torque) * 0.2; this.vel = nv; this.pos = np; this.follow = this.cmd - np;
  }
}
type Cmd = { k: 'pos' | 'vel' | 'halt' | 'home'; tgt: number; v: number; fb: any; phase?: number; mode?: number };
export class AxisTO {
  p = 0; v = 0; a = 0; cmd: Cmd | null = null; homed = false; off = 0; err = 0; pwr = false; pwrFb: any = null; stopped = false; restMode = 0; db: any;
  constructor(public cfg: AxisCfg, public sv: Servo | undefined) { }
  bind(db: any) { this.db = db; Object.defineProperty(db, '_ax', { value: this, enumerable: false }); const c = db.Config, g = this.cfg; Object.assign(c, { MaxVelocity: g.vmax, Acceleration: g.acc, Deceleration: g.dec, Jerk: g.jerk ?? g.acc * 5, HomingVelocity: g.homeVel ?? g.vmax * 0.2, SwLimitActive: g.swMin !== undefined, SwLimitMin: g.swMin ?? 0, SwLimitMax: g.swMax ?? 0, HomePosition: g.homePos ?? 0 }); if (this.sv) { this.p = this.sv.pos; } }
  get pos() { return this.p - this.off; }
  fault(code: number) { if (!this.err) { this.err = code; const f = this.cmd?.fb; if (f) { f.Error = true; f.Busy = false; f.ErrorID = code; } this.cmd = null; } }
  start(c: Cmd) { const o = this.cmd; if (o && o.fb && o.fb !== c.fb) { o.fb.Busy = false; o.fb.CommandAborted = true; if ('InVelocity' in o.fb) o.fb.InVelocity = false; } this.cmd = c; c.fb.Busy = true; c.fb.CommandAborted = c.fb.Error = false; c.fb.ErrorID = 0; if ('Done' in c.fb) c.fb.Done = false; }
  finish(ok = true) { const f = this.cmd?.fb; this.cmd = null; if (f) { f.Busy = false; if (ok && 'Done' in f) f.Done = true; } }
  step(dt: number) {
    const s = this.sv, c = this.db.Config; if (!s) { this.err = 0x8001; this.pub(); return; }
    if (s.fault) this.fault(0x8003); s.enabled = this.pwr && !s.fault;
    if (!this.pwr) { if (this.cmd) { const f = this.cmd.fb; f.Busy = false; f.CommandAborted = true; this.cmd = null; } this.v = 0; this.p = s.pos; this.pub(); return; }
    const A = Math.max(1, c.Acceleration), D = Math.max(1, c.Deceleration); let tv = 0; const k = this.cmd;
    if (k) {
      const vm = Math.min(Math.abs(k.v) || c.MaxVelocity, c.MaxVelocity);
      if (k.k === 'pos') { const d = k.tgt + this.off - this.p; const vs = Math.sqrt(2 * D * Math.abs(d)); tv = Math.sign(d) * Math.min(vm, Math.max(0, vs - D * dt * 0.5)); if (Math.abs(d) < Math.max(0.0005, vm * dt * 0.02) && Math.abs(this.v) <= D * dt * 1.5) { this.p = k.tgt + this.off; this.v = 0; if (Math.abs(s.pos - this.p) < 0.5) this.finish(); s.cmd = this.p; this.pub(); return; } if (Math.abs(this.v) * dt > Math.abs(d) && Math.abs(this.v) < 2 * D * dt + 5) { this.p = k.tgt + this.off; this.v = 0; s.cmd = this.p; this.pub(); return; } }
      else if (k.k === 'vel') { tv = Math.sign(k.v) * vm; }
      else if (k.k === 'halt') { tv = 0; if (Math.abs(this.v) < 1e-6) this.finish(); }
      else if (k.k === 'home') { const hv = c.HomingVelocity; if (k.phase === 0) { tv = s.atHome ? hv * 0.3 : -hv; if (s.atHome) { k.phase = 1; } } if (k.phase === 1) { tv = hv * 0.3; if (!s.atHome) { this.off = this.p - k.tgt; this.homed = true; k.phase = 2; } } if (k.phase === 2) { tv = 0; if (Math.abs(this.v) < 1e-6) this.finish(); } }
    }
    if (c.SwLimitActive && this.homed && k?.k !== 'home') { const lo = c.SwLimitMin + this.off, hi = c.SwLimitMax + this.off; const room = tv > 0 ? hi - this.p : this.p - lo; const vl = room <= 0 ? 0 : Math.sqrt(2 * D * room); if (tv !== 0 && Math.abs(tv) > vl) { tv = Math.sign(tv) * vl; if (room <= 0.05) { this.fault(0x8005); tv = 0; } } }
    const up = Math.abs(tv) > Math.abs(this.v) && tv * this.v >= 0; const lim = (up ? A : D) * dt; const dv = Math.max(-lim, Math.min(lim, tv - this.v)); this.a = dv / dt; this.v += dv; this.p += this.v * dt;
    if (k?.k === 'vel' && 'InVelocity' in k.fb) k.fb.InVelocity = Math.abs(this.v - tv) < Math.max(0.01, vmTol(tv));
    if (s.clamp || k?.k !== 'pos') { const lag = this.p - s.pos; const mx = Math.max(20, Math.abs(this.v) * 0.05); if (Math.abs(lag) > mx) this.p = s.pos + Math.sign(lag) * mx; }
    s.cmd = this.p; if ((s.hwMax && this.v > 0) || (s.hwMin && this.v < 0 && k?.k !== 'home')) { this.v = 0; this.p = s.pos; this.fault(0x8006); } this.pub();
  }
  pub() { const d = this.db, s = this.sv, b = d.StatusBits, k = this.cmd; d.Position = this.pos; d.Velocity = this.v; d.ActualPosition = (s?.pos ?? 0) - this.off; d.ActualVelocity = s?.vel ?? 0; b.Activated = true; b.Enable = this.pwr; b.HomingDone = this.homed; b.Error = !!this.err; b.StandStill = Math.abs(this.v) < 1e-6; b.Done = !k && !this.err; b.PositioningCommand = k?.k === 'pos'; b.SpeedCommand = k?.k === 'vel'; b.HomingCommand = k?.k === 'home'; const ac = this.a * Math.sign(this.v); b.Accelerating = ac > 1; b.Decelerating = ac < -1; b.ConstantVelocity = Math.abs(ac) <= 1 && Math.abs(this.v) > 0; b.HWLimitMinActive = !!s?.hwMin; b.HWLimitMaxActive = !!s?.hwMax; d.ErrorBits.SWLimit = this.err === 0x8005; d.ErrorBits.HWLimit = this.err === 0x8006; d.ErrorBits.DriveFault = this.err === 0x8003; d.StatusPositioning.TargetPosition = k?.k === 'pos' ? k.tgt : this.pos; d.StatusPositioning.Distance = k?.k === 'pos' ? k.tgt - this.pos : 0; }
}
const vmTol = (v: number) => Math.abs(v) * 0.01;
const edge = (i: any, n = 'Execute') => { const e = i[n] && !i._o; if (i._o === undefined) Object.defineProperty(i, '_o', { value: false, writable: true, enumerable: false }); i._o = i[n]; return e; };
const clr = (i: any) => { if (!i.Execute && !i.Busy) { if ('Done' in i) i.Done = false; i.CommandAborted = i.Error = false; i.ErrorID = 0; } };
const bad = (i: any, c: number) => { i.Error = true; i.Busy = false; i.ErrorID = c; };
const ax = (i: any): AxisTO | undefined => i.Axis?._ax;
const ok = (i: any, needHome = false) => { const a = ax(i); if (!a) { bad(i, 0x8002); return; } if (!a.pwr) { bad(i, 0x8208); return; } if (a.err) { bad(i, 0x8204); return; } if (needHome && !a.homed) { bad(i, 0x8210); a.db.ErrorBits.NotHomed = true; return; } if (a.stopped) { bad(i, 0x8204); return; } return a; };
export const MC: Record<string, (i: any) => void> = {
  MC_POWER(i) { const a = ax(i); if (!a) return bad(i, 0x8002); a.pwr = i.Enable && !!a.sv && !a.sv.fault; i.Status = a.pwr; i.Busy = i.Enable; i.Error = !!a.err; i.ErrorID = a.err; },
  MC_RESET(i) { const a = ax(i); if (edge(i)) { if (a) { a.err = 0; if (a.sv) a.sv.fault = false; } i.Done = true; } if (!i.Execute) i.Done = false; },
  MC_HOME(i) { if (edge(i)) { const a = ok(i); if (a) { if (i.Mode === 0) { a.off = a.p - i.Position; a.homed = true; i.Done = true; i.Error = false; } else if (i.Mode === 1) { a.off -= i.Position; a.homed = true; i.Done = true; } else a.start({ k: 'home', tgt: i.Position, v: 0, fb: i, phase: 0 }); } } clr(i); },
  MC_HALT(i) { if (edge(i)) { const a = ok(i); if (a) a.start({ k: 'halt', tgt: 0, v: 0, fb: i }); } clr(i); },
  MC_STOP(i) { const a = ax(i); if (edge(i)) { const b = ok(i); if (b) b.start({ k: 'halt', tgt: 0, v: 0, fb: i }); } if (a) a.stopped = i.Execute && !i.Error; clr(i); },
  MC_MOVEABSOLUTE(i) { if (edge(i)) { const a = ok(i, true); if (a) { const c = a.db.Config; if (c.SwLimitActive && (i.Position < c.SwLimitMin - 1e-6 || i.Position > c.SwLimitMax + 1e-6)) bad(i, 0x8205); else a.start({ k: 'pos', tgt: i.Position, v: i.Velocity, fb: i }); } } clr(i); },
  MC_MOVERELATIVE(i) { if (edge(i)) { const a = ok(i); if (a) a.start({ k: 'pos', tgt: a.pos + i.Distance, v: i.Velocity, fb: i }); } clr(i); },
  MC_MOVEVELOCITY(i) { if (edge(i)) { const a = ok(i); if (a) a.start({ k: 'vel', tgt: 0, v: i.Direction === 2 ? -Math.abs(i.Velocity) : i.Velocity, fb: i }); } if (!i.Execute && !i.Busy) { i.CommandAborted = i.Error = i.InVelocity = false; } },
  MC_MOVEJOG(i) { const a = ax(i); if (!a) return bad(i, 0x8002); const d = i.JogForward === i.JogBackward ? 0 : i.JogForward ? 1 : -1; if (i._d === undefined) Object.defineProperty(i, '_d', { value: 0, writable: true, enumerable: false }); if (d !== i._d) { if (d) { if (ok(i)) a.start({ k: 'vel', tgt: 0, v: d * Math.abs(i.Velocity), fb: i }); } else if (a.cmd?.fb === i) { a.start({ k: 'halt', tgt: 0, v: 0, fb: {} }); i.Busy = i.InVelocity = false; } else i.Error = false; i._d = d; } },
};
