// 画质自动调节：跑不动时先悄悄降一点渲染分辨率，还不行就降一档画质；如果降了也没用（瓶颈不在显卡），就退回原样
export type Lv = 'low' | 'mid' | 'high' | 'ultra'; const LV: Lv[] = ['low', 'mid', 'high', 'ultra'];
export class AutoQ {
  /** 渲染分辨率倍数 */ scale = 1; /** 用户开关 */ on = true; /** 试过没用，本场景不再调 */ off = false; private skip = 4; private t = 0; private n = 0; private stall = 0; private good = 0; private cap = 1; private up = false; private log: { fps: number; q: Lv; scale: number }[] = []; private bad = 0;
  constructor(public q: () => Lv, public set: (q: Lv, scale: number, why: 'scale' | 'level' | 'undo') => void) { }
  /** 换场景、用户手动改画质以后重新开始量 */
  reset(skip = 4) { this.scale = 1; this.off = false; this.skip = skip; this.t = this.n = this.stall = this.good = this.bad = 0; this.cap = 1; this.up = false; this.log = []; }
  private go(q: Lv, s: number, why: 'scale' | 'level' | 'undo') { this.scale = s; this.t = this.n = this.good = 0; this.skip = 1.5; this.set(q, s, why); }
  /** dt：两帧间隔（秒）；sim：每帧花在仿真上的时间（毫秒） */
  tick(dt: number, sim: number) {
    if (!this.on || this.off || !(dt > 0)) return; if (dt > .5) { this.t = this.n = 0; if (++this.stall >= 5 && this.q() !== 'low') { this.stall = 0; this.log = []; this.go('low', 1, 'level'); } return; } this.stall = 0;
    if (this.skip > 0) { this.skip -= dt; return; } this.t += dt; this.n++; if (this.t < 2.5) return; const fps = this.n / this.t, q = this.q(), i = LV.indexOf(q); this.t = this.n = 0;
    if (fps < 42 && sim < 600 / fps) {
      this.good = 0; if (this.up) { this.up = false; this.cap = Math.max(.6, this.scale * .85); } const l = this.log.at(-1); if (l) { this.bad = fps < l.fps * 1.08 ? this.bad + 1 : 0; if (this.bad >= 3) { const a = this.log[this.log.length - 3]; this.off = true; this.go(a.q, a.scale, 'undo'); return; } }
      const lim = q === 'low' ? .6 : .72; if (this.scale > lim + .01 && (fps > 22 || i === 0)) { this.log.push({ fps, q, scale: this.scale }); this.go(q, Math.max(lim, this.scale * .85), 'scale'); } else if (i > 0) { this.log.push({ fps, q, scale: this.scale }); this.go(LV[i - 1], 1, 'level'); }
    } else if (fps > 55) { this.good += 2.5; if (this.good > 7) this.up = false; if (this.good >= 15 && this.scale < this.cap - .01) { this.up = true; this.log = []; this.bad = 0; this.go(q, Math.min(this.cap, this.scale / .85), 'scale'); } } else this.good = 0;
  }
}
