// 仿真世界：Rapier 刚体物理 + 信号(IO) + 物料 + 平滑插值
import * as THREE from 'three'; import RAPIER from '@dimforge/rapier3d-compat'; import { Servo } from '../plc/motion'; import type { Cpu } from '../plc/runtime'; import type { Drive } from '../plc/drive';
export const DT = 0.01; export const G = { FIX: 1, ITEM: 2, MACH: 4, MAN: 8, NPC: 16 };
export const grp = (m: number, f: number) => ((m << 16) | f) >>> 0;
const GF = grp(G.FIX, G.ITEM | G.MAN), GM = grp(G.MACH, G.ITEM | G.MAN), GI = grp(G.ITEM, 0xffff), GN = grp(G.NPC, G.ITEM | G.MAN);
let ready = false; export async function initPhysics() { if (!ready) { await RAPIER.init(); ready = true; } } export { RAPIER };
export type SK = 'DI' | 'DO' | 'AI' | 'AO';
export interface Sig { /** 出厂地址 */ a0?: string; name: string; k: SK; addr: string; type: string; v: any; cm: string; at: THREE.Object3D; off: THREE.Vector3; force?: any; /** 常闭触点：动作时断开=0 */ nc?: boolean }
/** 设备图纸给定的地址表：信号名 → 地址、说明、是否常闭 */
export interface IoDef { a: string; cm?: string; nc?: boolean; type?: string }
export interface Shape { box?: [number, number, number]; cyl?: [number, number]; p?: [number, number, number]; q?: THREE.Quaternion; ax?: 'x' | 'y' | 'z'; f?: number; r?: number }
/** 可操作的东西。p = 准星点到的位置（触摸屏用） */
export type UV = { x: number; y: number } | undefined;
export interface Act { obj: THREE.Object3D; label: (p?: UV) => string; down: (p?: UV) => void; up?: () => void; hint?: string; hold?: boolean }
/** 让触点动作/复位：常闭触点动作时为 0 */
export const act = (s: Sig, on: boolean) => { s.v = on !== !!s.nc; };
/** 触点是否处于动作状态 */
export const acted = (s: Sig) => !!s.v !== !!s.nc;
export class Item { body: RAPIER.RigidBody; dead = false; data: any = {}; follow: { o: THREE.Object3D; m: THREE.Matrix4 } | null = null; age = 0; constructor(public w: World, public kind: string, public mesh: THREE.Object3D, body: RAPIER.RigidBody, public size: [number, number, number], public mass: number) { this.body = body; } get pos() { return this.body.translation(); } }
export class World {
  phys: RAPIER.World; scene = new THREE.Group(); t = 0; sigs: Sig[] = []; items = new Set<Item>(); devs: { step(dt: number): void }[] = []; late: (() => void)[] = []; servos = new Map<string, Servo>(); encs = new Map<string, () => number>(); acts: Act[] = []; stat: Record<string, any> = {}; ev: { t: number; k: string; d?: any }[] = [];
  private mov: { o: THREE.Object3D; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Quaternion; q1: THREE.Quaternion }[] = []; private kins: { b: RAPIER.RigidBody; o: THREE.Object3D }[] = []; private c = { DI: 0, DO: 0, AI: 64, AO: 64 }; convs: Conv[] = []; by = new Map<number, Item>(); spots: { x: number; z: number; r: number; job: string }[] = []; ext = { x0: -10, x1: 10, z0: -10, z1: 10, h: 9 }; sound: ((k: string, p: THREE.Vector3 | { x: number; y: number; z: number }, v?: number) => void) | null = null; screens: (() => void)[] = []; player: any = null; ready = false; names = new Set<string>(); private sd = 12345; rnd() { return (this.sd = (this.sd * 16807) % 2147483647) / 2147483647; }
  constructor() { this.phys = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); this.phys.timestep = DT; this.phys.integrationParameters.numSolverIterations = 6; }
  // ---- 信号 ----
  sig(k: SK, name: string, cm: string, at: THREE.Object3D, off: [number, number, number] = [0, .12, 0], type?: string): Sig { let n = name, i = 2; while (this.names.has(n)) n = `${name}_${i++}`; this.names.add(n); const m = this.iomap[n]; let addr: string; if (m) { addr = m.a; cm = m.cm || cm; type = m.type || type; } else if (k === 'DI' || k === 'DO') { const b = this.c[k]++; addr = `%${k === 'DI' ? 'I' : 'Q'}${b >> 3}.${b & 7}`; } else { addr = `%${k === 'AI' ? 'I' : 'Q'}W${this.c[k]}`; this.c[k] += 2; } const s: Sig = { name: n, k, addr, type: type || (k[0] === 'D' ? 'Bool' : 'Int'), v: k[0] === 'D' ? !!m?.nc : 0, cm, at, off: new THREE.Vector3(...off), nc: m?.nc }; this.sigs.push(s); return s; }
  private iomap: Record<string, IoDef> = {}; /** 使用固定地址表；表里没有的信号排到很后面的空闲区 */ fixIo(m: Record<string, IoDef>) { this.iomap = m; this.c = { DI: 3200, DO: 3200, AI: 900, AO: 900 }; }
  /** 图纸规定的高速计数通道：编码器名 → 通道号 */ encCh: Record<string, number> = {}; /** 过程数据字、预留点等没有实物的变量 */ extra: { name: string; type: string; addr: string; comment?: string }[] = [];
  /** 当前连接的 CPU（现场触摸屏读写程序变量用） */ cpu: Cpu | null = null; /** 厂房：尺寸、环境探头位置 */ hall?: { x0: number; x1: number; z0: number; z1: number; H: number; px: number; pz: number }; /** 地坑：地坪开口 */ pits: { x0: number; x1: number; z0: number; z1: number; d: number }[] = []; /** 现场触摸屏，按名称查找 */ touch = new Map<string, { tap(btn: string, on?: boolean): void }>(); /** 持续的声音：电机、风机、锯片、火焰……f=基频 Hz，v=响度 0..1（可随转速变化） */ hums: { p: THREE.Vector3; k: 'motor' | 'fan' | 'saw' | 'fire' | 'pump' | 'cut'; f: number; v: () => number; n?: () => number }[] = [];
  di(n: string, cm: string, at: THREE.Object3D, off?: any) { return this.sig('DI', n, cm, at, off); } do(n: string, cm: string, at: THREE.Object3D, off?: any) { return this.sig('DO', n, cm, at, off); } ai(n: string, cm: string, at: THREE.Object3D, off?: any) { return this.sig('AI', n, cm, at, off); } ao(n: string, cm: string, at: THREE.Object3D, off?: any) { return this.sig('AO', n, cm, at, off); }
  servo(name: string, min: number, max: number, v: number, start = 0) { const s = new Servo(name, min, max, v, start); this.servos.set(name, s); return s; }
  attach(cpu: Cpu) { this.cpu = cpu; cpu.servos = this.servos; cpu.encoders = this.encs; cpu.drives = this.drives; }
  /** 总线驱动器（报文 111 / 3+750），PLC 通过过程数据字控制 */ drives: Drive[] = [];
  /** 按映射给现场信号重新编址；未映射的点若与别人撞地址，移到空闲区 */
  readdr(m: Record<string, string>) { const use = new Set<string>(), left: Sig[] = []; for (const s of this.sigs) { s.a0 ??= s.addr; const a = m[s.name]; if (a && !use.has(a)) { s.addr = a; use.add(a); } else left.push(s); } let n = 200; for (const s of left) { let a = s.a0!; if (use.has(a)) { const q = a[1]; do { a = s.k[0] === 'D' ? `%${q}${n}.0` : `%${q}W${n}`; n += 2; } while (use.has(a)); } s.addr = a; use.add(a); } }
  toCpu(c: Cpu) { for (const s of this.sigs) if (s.k === 'DI') c.poke(s.addr, s.v); else if (s.k === 'AI') c.poke(s.addr, Math.round(s.v)); }
  fromCpu(c: Cpu) { for (const s of this.sigs) if (s.k === 'DO' || s.k === 'AO') s.v = c.peek(s.addr); }
  // ---- 刚体 ----
  private col(sh: Shape, g: number, fr: number): RAPIER.ColliderDesc { const d = sh.box ? RAPIER.ColliderDesc.cuboid(sh.box[0] / 2, sh.box[1] / 2, sh.box[2] / 2) : RAPIER.ColliderDesc.cylinder(sh.cyl![1] / 2, sh.cyl![0]); if (sh.p) d.setTranslation(...sh.p); if (sh.q) d.setRotation(sh.q); else if (sh.cyl && sh.ax && sh.ax !== 'y') d.setRotation(new THREE.Quaternion().setFromEuler(sh.ax === 'x' ? new THREE.Euler(0, 0, Math.PI / 2) : new THREE.Euler(Math.PI / 2, 0, 0))); if ((sh.f ?? fr) < .3) d.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min); return d.setFriction(sh.f ?? fr).setRestitution(sh.r ?? .02).setCollisionGroups(g); }
  fix(x: number, y: number, z: number, shapes: Shape[], ry = 0) { const b = this.phys.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z).setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry))); for (const s of shapes) this.phys.createCollider(this.col(s, GF, .6), b); return b; }
  /** 随 Object3D 运动的机械部件（运动学刚体） */
  kin(o: THREE.Object3D, shapes: Shape[], fr = .8) { o.updateWorldMatrix(true, false); const p = new THREE.Vector3(), q = new THREE.Quaternion(); o.matrixWorld.decompose(p, q, new THREE.Vector3()); const b = this.phys.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z).setRotation(q)); for (const s of shapes) this.phys.createCollider(this.col(s, GM, fr), b); this.kins.push({ b, o }); this.track(o); return b; }
  npcBody(o: THREE.Object3D) { const b = this.phys.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(o.position.x, .7, o.position.z)); this.phys.createCollider(RAPIER.ColliderDesc.capsule(.4, .3).setCollisionGroups(GN), b); return b; }
  item(kind: string, mesh: THREE.Object3D, size: [number, number, number], mass: number, shapes: Shape[], pos: [number, number, number], q = new THREE.Quaternion(), fr = .55): Item { const b = this.phys.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(...pos).setRotation(q).setLinearDamping(.05).setAngularDamping(.25).setCcdEnabled(mass < 5)); let vol = 0; const V = (s: Shape) => s.box ? s.box[0] * s.box[1] * s.box[2] : Math.PI * s.cyl![0] ** 2 * s.cyl![1]; for (const s of shapes) vol += V(s); for (const s of shapes) this.phys.createCollider(this.col(s, GI, fr).setDensity(mass / vol), b); mesh.position.set(...pos); mesh.quaternion.copy(q); this.scene.add(mesh); const it = new Item(this, kind, mesh, b, size, mass); this.items.add(it); this.by.set(b.handle, it); this.track(mesh); return it; }
  kill(it: Item) { if (it.dead) return; it.dead = true; this.items.delete(it); this.by.delete(it.body.handle); this.phys.removeRigidBody(it.body); this.scene.remove(it.mesh); const i = this.mov.findIndex(m => m.o === it.mesh); if (i >= 0) { this.mov[i] = this.mov[this.mov.length - 1]; this.mov.pop(); } }
  /** 抓取：物料跟随某个部件；释放时继承速度 */
  grab(it: Item, o: THREE.Object3D) { if (it.follow) return; o.updateWorldMatrix(true, false); it.mesh.updateMatrixWorld(); const p = it.body.translation(), r = it.body.rotation(); const m = new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion(r.x, r.y, r.z, r.w), new THREE.Vector3(1, 1, 1)); it.follow = { o, m: o.matrixWorld.clone().invert().multiply(m) }; it.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); }
  drop(it: Item, vel = true) { if (!it.follow) return; it.follow = null; const v = it.body.linvel(); it.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true); it.body.setLinvel(vel ? v : { x: 0, y: 0, z: 0 }, true); it.body.setAngvel({ x: 0, y: 0, z: 0 }, true); }
  /** 冻结（入库后不再参与物理运算） */
  freeze(it: Item) { it.follow = null; it.body.setBodyType(RAPIER.RigidBodyType.Fixed, false); it.data.frozen = true; } thaw(it: Item) { if (!it.data.frozen) return; it.data.frozen = false; it.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true); }
  track(o: THREE.Object3D) { if (this.mov.some(m => m.o === o)) return; this.mov.push({ o, p0: o.position.clone(), p1: o.position.clone(), q0: o.quaternion.clone(), q1: o.quaternion.clone() }); }
  // ---- 查询 ----
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  /** 光电射线：命中物料或人返回距离，否则 -1 */
  beam(a: THREE.Vector3, d: THREE.Vector3, len: number, man = true): { d: number; it?: Item } { const r = this.ray; r.origin.x = a.x; r.origin.y = a.y; r.origin.z = a.z; r.dir.x = d.x; r.dir.y = d.y; r.dir.z = d.z; const h = this.phys.castRay(r, len, true, undefined, grp(0xffff, G.ITEM | (man ? G.MAN | G.NPC : 0))); if (!h) return { d: -1 }; const b = h.collider.parent(); return { d: (h as any).timeOfImpact ?? (h as any).toi, it: b ? this.by.get(b.handle) : undefined }; }
  near(x: number, y: number, z: number, r: number, kind?: string): Item | undefined { let best: Item | undefined, bd = r * r; for (const i of this.items) { if (kind && i.kind !== kind) continue; const p = i.body.translation(), d = (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; } } return best; }
  inBox(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, kind?: string): Item[] { const o: Item[] = []; for (const i of this.items) { if (kind && i.kind !== kind) continue; const p = i.body.translation(); if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 && p.z >= z0 && p.z <= z1) o.push(i); } return o; }
  event(k: string, d?: any) { this.ev.push({ t: this.t, k, d }); if (this.ev.length > 500) this.ev.shift(); this.stat[k] = (this.stat[k] || 0) + 1; }
  // ---- 主循环 ----
  private v = new THREE.Vector3(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private m = new THREE.Matrix4();
  step(cpu?: Cpu) {
    if (cpu) { this.toCpu(cpu); for (const d of this.drives) d.put(cpu); cpu.scan(DT); this.fromCpu(cpu); for (const d of this.drives) d.get(cpu); } this.t += DT; for (const d of this.drives) { d.step(DT); d.sv.step(DT); } for (const s of this.servos.values()) s.step(DT); for (const d of this.devs) d.step(DT);
    for (const k of this.kins) { k.o.updateWorldMatrix(true, false); k.o.matrixWorld.decompose(this.v, this.q, this.s); k.b.setNextKinematicTranslation(this.v); k.b.setNextKinematicRotation(this.q); }
    for (const i of this.items) if (i.follow) { i.follow.o.updateWorldMatrix(true, false); this.m.multiplyMatrices(i.follow.o.matrixWorld, i.follow.m).decompose(this.v, this.q, this.s); i.body.setNextKinematicTranslation(this.v); i.body.setNextKinematicRotation(this.q); }
    for (const c of this.convs) c.pre(); this.phys.step(); for (const c of this.convs) c.post();
    for (const i of this.items) { i.age += DT; if (i.data.frozen) continue; const p = i.body.translation(), r = i.body.rotation(); i.mesh.position.set(p.x, p.y, p.z); i.mesh.quaternion.set(r.x, r.y, r.z, r.w); if (p.y < -3) this.kill(i); }
    for (const f of this.late) f(); for (const m of this.mov) { m.p0.copy(m.p1); m.q0.copy(m.q1); m.p1.copy(m.o.position); m.q1.copy(m.o.quaternion); }
  }
  interp(a: number) { for (const m of this.mov) { if (m.p0.distanceToSquared(m.p1) > 1) continue; m.o.position.lerpVectors(m.p0, m.p1, a); m.o.quaternion.slerpQuaternions(m.q0, m.q1, a); } } restore() { for (const m of this.mov) { m.o.position.copy(m.p1); m.o.quaternion.copy(m.q1); } }
  spot(x: number, z: number, r: number, job = 'look') { this.spots.push({ x, z, r, job }); } grow(x0: number, x1: number, z0: number, z1: number, h = 0) { const e = this.ext; e.x0 = Math.min(e.x0, x0); e.x1 = Math.max(e.x1, x1); e.z0 = Math.min(e.z0, z0); e.z1 = Math.max(e.z1, z1); e.h = Math.max(e.h, h); }
  dispose() { this.phys.free(); this.scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && !(m as any).keep) m.geometry?.dispose(); }); }
}
/** 输送面：速度型运动学刚体，每步结束归位 → 真实摩擦输送 */
export class Conv {
  b: RAPIER.RigidBody; v = 0; tv = 0; acc = 1.2; dist = 0; dir: THREE.Vector3; p: THREE.Vector3; onMove: ((d: number) => void)[] = []; private was = false; /** 载体速度：输送面装在移动小车上时使用 */ car?: THREE.Vector3;
  constructor(public w: World, public x: number, public y: number, public z: number, public yaw: number, public len: number, public wid: number, o: { vee?: number; fr?: number; thick?: number; strips?: [number, number][]; car?: THREE.Vector3 } = {}) {
    this.car = o.car;
    const th = o.thick ?? .1; const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw); this.dir = new THREE.Vector3(1, 0, 0).applyQuaternion(q); this.p = new THREE.Vector3(x, y, z); this.b = w.phys.createRigidBody(RAPIER.RigidBodyDesc.kinematicVelocityBased().setTranslation(x, y, z).setRotation(q)); const fr = o.fr ?? .9;
    if (o.vee) for (const s of [1, -1]) { const a = o.vee, h = wid / 2; w.phys.createCollider(RAPIER.ColliderDesc.cuboid(len / 2, th / 2, h / 2 / Math.cos(a)).setTranslation(0, h / 2 * Math.tan(a) - th / 2 * Math.cos(a), s * h / 2 + s * th / 2 * Math.sin(a)).setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -s * a)).setFriction(fr).setCollisionGroups(GM), this.b); }
    else for (const [zc, sw] of o.strips || [[0, wid]] as [number, number][]) {
      // 两端像真的链轮/滚筒那样往下弯一点：托盘脚、箱子跨过两台输送机之间的缝时会顺着坡滑上去，不会被棱边卡住
      const L = len / 2, B = Math.min(.03, len / 8), D = Math.min(.008, th / 3), P: number[] = []; for (const a of [-1, 1]) for (const e of [-1, 1]) P.push(a * (L - B), 0, zc + e * sw / 2, a * L, -D, zc + e * sw / 2, a * L, -th, zc + e * sw / 2);
      w.phys.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(P))!.setFriction(fr).setCollisionGroups(GM), this.b);
    } w.convs.push(this);
  }
  pre() { const d = this.acc * DT; this.v += Math.max(-d, Math.min(d, this.tv - this.v)); const cv = this.car, go = this.v !== 0 || (!!cv && cv.lengthSq() > 0); if (go && !this.was) this.wake(); this.was = go; this.b.setLinvel({ x: this.dir.x * this.v + (cv?.x || 0), y: 0, z: this.dir.z * this.v + (cv?.z || 0) }, go); const s = this.v * DT; this.dist += s; if (go) for (const f of this.onMove) f(s); }
  post() { if (this.car) { this.p.addScaledVector(this.car, DT); this.x = this.p.x; this.z = this.p.z; } this.b.setTranslation(this.p, false); }
  wake() { const r = this.len / 2 + 2; for (const i of this.w.items) { const p = i.body.translation(); if (Math.abs(p.x - this.x) < r && Math.abs(p.z - this.z) < r) i.body.wakeUp(); } }
}
