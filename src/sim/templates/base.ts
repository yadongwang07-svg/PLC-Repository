// 工程模板框架：场景 + IO + 任务 + 参考程序
import { World } from '../world'; import { Project, Block, Net, newProject, iface, bid, freeNum, emptyIface, newNet, Tag, N } from '../../plc/model'; import type { Cpu } from '../../plc/runtime'; import { Npc } from '../worker'; import { buildHall } from '../hall'; import { Player } from '../player'; import type { Member } from '../../plc/types';
export interface Ctx { w: World; cpu: Cpu; q: (n: string) => any; st: any }
export interface Task { id: string; title: string; pro: string; plain: string; check: (c: Ctx) => number }
export interface Opt { k: string; name: string; t: 'bool' | 'sel' | 'num'; def: any; vals?: [any, string][]; min?: number; max?: number; hint?: string }
export interface Built { lane: number; start: [number, number, number]; npc?: number }
export interface Tpl { id: string; name: string; cat: string; lvl: number; desc: string; opts: Opt[]; build(w: World, o: any): Built; tasks(o: any): Task[]; ref(r: Ref, o: any): void; tips?: string[]; know?: [string, string, string][] }
export const defs = (t: Tpl, o: any = {}) => { const r: any = {}; for (const x of t.opts) r[x.k] = o[x.k] ?? x.def; return r; };
/** 参考程序构建器 */
export class Ref {
  constructor(public p: Project, public w: World) { } private put(b: Partial<Block>): Block { const x = { id: bid(), num: b.num ?? freeNum(this.p, b.kind!), ...b } as Block; this.p.blocks.push(x); return x; }
  main(nets: Net[]) { this.p.blocks.find(b => b.kind === 'OB' && b.event === 'cycle')!.nets = nets; } startup(code: string, comment = '') { this.put({ kind: 'OB', num: 100, name: 'Startup', event: 'startup', lang: 'SCL', code, iface: emptyIface(), comment }); }
  cyclic(name: string, ms: number, code: string, comment = '') { this.put({ kind: 'OB', num: freeNumOb(this.p), name, event: 'cyclic', interval: ms, lang: 'SCL', code, iface: emptyIface(), comment }); }
  fb(name: string, i: string, body: string | Net[], comment = '') { this.put({ kind: 'FB', name, iface: iface(i), lang: typeof body === 'string' ? 'SCL' : 'LAD', code: typeof body === 'string' ? body : undefined, nets: typeof body === 'string' ? undefined : body, comment }); } fc(name: string, i: string, body: string | Net[], comment = '') { this.put({ kind: 'FC', name, iface: iface(i), lang: typeof body === 'string' ? 'SCL' : 'LAD', code: typeof body === 'string' ? body : undefined, nets: typeof body === 'string' ? undefined : body, comment }); }
  db(name: string, m: string, comment = '') { const f = iface(m.trim().split('\n').map(l => l.trim() && 'st ' + l.trim()).join('\n')); this.put({ kind: 'DB', name, members: f.static, comment }); } idb(name: string, of: string, init?: Record<string, string>) { this.put({ kind: 'DB', name, of, init, folder: '系统块' }); } udt(name: string, m: string) { const f = iface(m.trim().split('\n').map(l => l.trim() && 'st ' + l.trim()).join('\n')); this.put({ kind: 'UDT', num: 0, name, members: f.static as Member[] }); }
  axis(name: string, servo: string, o: Partial<Project['axes'][0]> = {}) { const s = this.w.servos.get(servo); if (!s) throw new Error('无伺服 ' + servo); const a = this.p.axes.find(a => a.name === name); if (a) Object.assign(a, o); else this.p.axes.push({ name, servo, vmax: s.vmax, acc: s.acc ?? s.vmax * 1.5, dec: s.acc ?? s.vmax * 1.5, homePos: s.home, swMin: s.min + 5, swMax: s.max - 5, ...o }); }
  hsc(ch: number, encoder: string, o: any = {}) { const n = `HSC_${ch}`; if (!this.p.hsc.some(h => h.ch === ch)) this.p.hsc.push({ ch, name: n, encoder, ...o }); }
}
const freeNumOb = (p: Project) => { let i = 30; while (p.blocks.some(b => b.kind === 'OB' && b.num === i)) i++; return i; };
export function makeScene(t: Tpl, o: any): { w: World; pl: Player; built: Built } { const w = new World(); w.stat.tips = t.tips || []; w.stat.haz = []; const b = t.build(w, defs(t, o)); buildHall(w, b.lane); for (let i = 0; i < (b.npc ?? 3); i++) new Npc(w, i, b.lane, w.ext.x0 + 2 + i * 3.5); const pl = new Player(w, b.start[0], b.start[1], b.start[2]); return { w, pl, built: b }; }
export function ioTags(w: World): Tag[] { return w.sigs.map(s => ({ name: s.name, type: s.type, addr: s.addr, comment: s.cm })); }
/** 根据模板新建工程：自动生成 IO 变量表、轴、高速计数器；可选带参考程序 */
export function makeProject(t: Tpl, opt: any, name: string, w: World, ref: boolean): Project {
  const o = defs(t, opt), p = newProject(name, t.id, o); p.tables = [{ name: 'IO变量表', tags: ioTags(w) }, { name: '默认变量表', tags: [] }]; p.tables[1].tags.push({ name: 'FirstScan', type: 'Bool', addr: '%M1.0', comment: '首次扫描（系统存储器）' }, { name: 'AlwaysTRUE', type: 'Bool', addr: '%M1.2', comment: '始终为 1' }, { name: 'Clock_1Hz', type: 'Bool', addr: '%M0.5', comment: '1Hz 时钟脉冲' }, { name: 'Clock_2Hz', type: 'Bool', addr: '%M0.3', comment: '2Hz 时钟脉冲' });
  const r = new Ref(p, w); let k = 1; for (const e of w.encs.keys()) { r.hsc(k, e); p.tables[1].tags.push({ name: `HSC${k}_当前值`, type: 'DInt', addr: `%ID${1000 + (k - 1) * 4}`, comment: `高速计数器 ${k} 当前值（${e}）` }); k++; } for (const s of w.servos.keys()) r.axis('Axis_' + s, s); if (ref) t.ref(r, o); else p.blocks[0].nets = [newNet('在这里开始编写你的程序')]; return p;
}
export { N };
