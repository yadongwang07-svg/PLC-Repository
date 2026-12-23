// 程序化 PBR 材质与几何构建器（无外部素材，全部由代码生成）
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
export const DOM = typeof document !== 'undefined' && !!document.createElement;
type Cv = HTMLCanvasElement;
export const canvas = (w: number, h: number): [Cv, CanvasRenderingContext2D] => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!]; };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** 可平铺的分形噪声 0..1 */
function noise(n: number, oct: number, base = 4): Float32Array {
  const o = new Float32Array(n * n); let amp = 1, sum = 0, f = base;
  for (let k = 0; k < oct; k++) { const g = new Float32Array(f * f).map(rnd); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n * f, v = y / n * f, i = u | 0, j = v | 0; let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); const i2 = (i + 1) % f, j2 = (j + 1) % f; o[y * n + x] += amp * ((g[j * f + i] * (1 - a) + g[j * f + i2] * a) * (1 - b) + (g[j2 * f + i] * (1 - a) + g[j2 * f + i2] * a) * b); } sum += amp; amp *= 0.5; f *= 2; if (f > n) break; }
  return o.map(v => v / sum);
}
const tex = (c: Cv, srgb: boolean, rep = true) => { const t = new THREE.CanvasTexture(c); if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
function fromField(n: number, f: (i: number) => [number, number, number]): Cv { const [c, g] = canvas(n, n); const d = g.createImageData(n, n); for (let i = 0; i < n * n; i++) { const [r, gg, b] = f(i); d.data[i * 4] = r; d.data[i * 4 + 1] = gg; d.data[i * 4 + 2] = b; d.data[i * 4 + 3] = 255; } g.putImageData(d, 0, 0); return c; }
function normalOf(h: Float32Array, n: number, k: number): Cv { return fromField(n, i => { const x = i % n, y = (i / n) | 0; const dx = (h[y * n + (x + 1) % n] - h[y * n + (x + n - 1) % n]) * k, dy = (h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]) * k; const l = Math.hypot(dx, dy, 1); return [(-dx / l * .5 + .5) * 255, (dy / l * .5 + .5) * 255, (1 / l * .5 + .5) * 255]; }); }
const T: Record<string, THREE.Texture | null> = {};
const lazy = (k: string, f: () => THREE.Texture) => { if (!DOM) return null; return T[k] ??= f(); };
export const tx = {
  orange: () => lazy('orange', () => tex(normalOf(noise(256, 3, 32), 256, 1.2), false)),
  wear: () => lazy('wear', () => { const a = noise(256, 5, 4); return tex(fromField(256, i => { const v = 150 + a[i] * 105; return [v, v, v]; }), false); }),
  brushed: () => lazy('brushed', () => { const n = 256, [c, g] = canvas(n, n); g.fillStyle = '#b8b8b8'; g.fillRect(0, 0, n, n); for (let i = 0; i < 2600; i++) { g.strokeStyle = `rgba(${rnd() > .5 ? '255,255,255' : '70,70,70'},${rnd() * .16})`; g.beginPath(); const y = rnd() * n, x = rnd() * n; g.moveTo(x, y); g.lineTo(x + 30 + rnd() * 120, y); g.stroke(); } return tex(c, false); }),
  floorC: () => lazy('floorC', () => { const n = 1024, a = noise(n, 6, 4), b = noise(n, 4, 64); return tex(fromField(n, i => { const v = (a[i] - .5) * 26 + (b[i] - .5) * 16; return [142 + v, 148 + v, 150 + v]; }), true); }),
  floorR: () => lazy('floorR', () => { const n = 1024, a = noise(n, 5, 6), [c, g] = [fromField(n, i => { const v = 96 + a[i] * 90; return [v, v, v]; }), 0 as any]; const q = c.getContext('2d')!; for (let i = 0; i < 90; i++) { q.strokeStyle = `rgba(210,210,210,${rnd() * .25})`; q.lineWidth = .6 + rnd(); q.beginPath(); const x = rnd() * n, y = rnd() * n, r = 40 + rnd() * 200, s = rnd() * 6; q.arc(x, y, r, s, s + .5); q.stroke(); } void g; return tex(c, false); }),
  floorN: () => lazy('floorN', () => tex(normalOf(noise(512, 4, 48), 512, .7), false)),
  corr: () => lazy('corr', () => { const n = 256, h = new Float32Array(n * n); for (let i = 0; i < n * n; i++) { const x = (i % n) / n * 5 % 1; h[i] = Math.min(1, Math.max(0, (Math.abs(x - .5) - .18) * 9)); } return tex(normalOf(h, n, 3.2), false); }),
  belt: () => lazy('belt', () => { const n = 256, a = noise(n, 4, 32), [c, g] = [fromField(n, i => { const v = 34 + a[i] * 16; return [v, v, v + 2]; }), 0]; const q = c.getContext('2d')!; q.strokeStyle = 'rgba(255,255,255,.05)'; for (let i = 0; i < n; i += 8) { q.beginPath(); q.moveTo(i, 0); q.lineTo(i, n); q.stroke(); } q.fillStyle = 'rgba(200,200,190,.22)'; q.fillRect(0, 0, 5, n); void g; return tex(c, true); }),
  roller: () => lazy('roller', () => { const n = 128, [c, g] = canvas(n, n); g.fillStyle = '#c9cdd0'; g.fillRect(0, 0, n, n); for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${rnd() > .5 ? '255,255,255' : '80,84,88'},${rnd() * .25})`; g.fillRect(0, rnd() * n, n, 1 + rnd()); } g.fillStyle = 'rgba(60,64,68,.55)'; g.fillRect(n * .1, 20, n * .8, 5); return tex(c, true); }),
  hazard: () => lazy('hazard', () => { const n = 128, [c, g] = canvas(n, n); g.fillStyle = '#f2b705'; g.fillRect(0, 0, n, n); g.fillStyle = '#1b1b1b'; for (let i = -1; i < 3; i++) { g.beginPath(); g.moveTo(i * 64, n); g.lineTo(i * 64 + 32, n); g.lineTo(i * 64 + 96 + 64, 0); g.lineTo(i * 64 + 128, 0); g.fill(); } return tex(c, true); }),
  mesh: () => lazy('mesh', () => { const n = 128, [c, g] = canvas(n, n); g.clearRect(0, 0, n, n); g.fillStyle = '#fff'; for (const p of [0, 64]) { g.fillRect(p, 0, 7, n); g.fillRect(0, p, n, 5); } const t = tex(c, false); return t; }),
  carton: () => lazy('carton', () => { const n = 256, a = noise(n, 5, 4), b = noise(n, 3, 64); const c = fromField(n, i => { const v = (a[i] - .5) * 24 + (b[i] - .5) * 18; return [186 + v, 145 + v, 98 + v]; }); const g = c.getContext('2d')!; g.fillStyle = 'rgba(214,186,140,.75)'; g.fillRect(0, 116, n, 24); g.fillStyle = 'rgba(60,40,20,.6)'; g.font = 'bold 20px sans-serif'; g.fillText('↑↑ ', 18, 60); g.strokeStyle = 'rgba(60,40,20,.55)'; g.strokeRect(160, 30, 70, 44); for (let i = 0; i < 16; i++) g.fillRect(166 + i * 3.7, 36, 1 + rnd() * 2, 30); return tex(c, true); }),
  wood: () => lazy('wood', () => { const n = 256, a = noise(n, 5, 4); return tex(fromField(n, i => { const x = i % n, y = (i / n) | 0; const g = Math.sin((y + a[i] * 46) * .5) * 9 + (a[(x >> 3) + y * n] - .5) * 40; return [184 + g, 146 + g, 98 + g]; }), true); }),
  alu: () => lazy('alu', () => { const n = 256, [c, g] = canvas(n, n); g.fillStyle = '#d4d7da'; g.fillRect(0, 0, n, n); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${rnd() > .5 ? '255,255,255' : '120,125,130'},${rnd() * .22})`; g.fillRect(0, rnd() * n, n, rnd() * 1.6); } return tex(c, true); }),
  skin: () => lazy('skin', () => { const n = 256, a = noise(n, 6, 6); return tex(fromField(n, i => { const v = 70 + a[i] * 78; return [v, v - 2, v - 6]; }), true); }),
};
export interface MO { rough?: number; metal?: number; map?: THREE.Texture | null; norm?: THREE.Texture | null; ns?: number; rmap?: THREE.Texture | null; em?: number; ei?: number; op?: number; side?: THREE.Side; cc?: number; env?: number }
const MC = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: number, o: MO = {}, key?: string): THREE.MeshStandardMaterial {
  const k = key ?? `${color}|${o.rough}|${o.metal}|${o.map?.id}|${o.norm?.id}|${o.em}|${o.ei}|${o.op}|${o.side}|${o.cc}`; let m = MC.get(k); if (m) return m;
  const p: any = { color, roughness: o.rough ?? .5, metalness: o.metal ?? 0 }; if (o.map) p.map = o.map; if (o.norm) { p.normalMap = o.norm; p.normalScale = new THREE.Vector2(o.ns ?? .4, o.ns ?? .4); } if (o.rmap) p.roughnessMap = o.rmap; if (o.em !== undefined) { p.emissive = o.em; p.emissiveIntensity = o.ei ?? 1; } if (o.op !== undefined) { p.transparent = true; p.opacity = o.op; p.depthWrite = o.op > .6; } if (o.side !== undefined) p.side = o.side;
  m = o.cc ? new THREE.MeshPhysicalMaterial({ ...p, clearcoat: o.cc, clearcoatRoughness: .25 }) : new THREE.MeshStandardMaterial(p); MC.set(k, m); return m;
}
export const paint = (c: number, r = .42) => mat(c, { rough: r, metal: .15, norm: tx.orange(), ns: .22, rmap: tx.wear() });
export const M = {
  steel: () => mat(0xaeb4b9, { rough: .38, metal: .9, rmap: tx.wear() }), dark: () => mat(0x2b2f34, { rough: .5, metal: .55, rmap: tx.wear() }), galv: () => mat(0xb9c1c6, { rough: .5, metal: .75, rmap: tx.wear() }), chrome: () => mat(0xe6eaee, { rough: .12, metal: 1 }), brushed: () => mat(0xc8ccd0, { rough: .42, metal: .85, map: tx.brushed() }),
  alu: () => mat(0xffffff, { rough: .32, metal: .85, map: tx.alu() }), rubber: () => mat(0x18191b, { rough: .85 }), black: () => mat(0x141618, { rough: .55 }), white: () => mat(0xe9ecee, { rough: .45 }), glass: () => mat(0xbfe0ee, { rough: .06, metal: .1, op: .22, side: THREE.DoubleSide }), poly: () => mat(0xdfeefc, { rough: .12, op: .28, side: THREE.DoubleSide }),
  yellow: () => paint(0xf0b310), orange: () => paint(0xe8661c), blue: () => paint(0x1f5fae), navy: () => paint(0x21384f), green: () => paint(0x2c8a57), red: () => paint(0xc2271f), grey: () => paint(0x8f989f), light: () => paint(0xd9dee1), teal: () => paint(0x1d8f8a), beige: () => paint(0xd8d3c4),
  hazard: () => mat(0xffffff, { rough: .5, map: tx.hazard() }), carton: () => mat(0xffffff, { rough: .85, map: tx.carton() }), wood: () => mat(0xffffff, { rough: .8, map: tx.wood() }),
  fence: () => { const m = mat(0xf0b310, { rough: .5, metal: .3, side: THREE.DoubleSide }, 'fence'); if (DOM && !m.alphaMap) { m.alphaMap = tx.mesh(); m.alphaTest = .4; } return m; },
  fire: () => mat(0xff7a1a, { rough: .9, em: 0xff5a10, ei: 2.4 }), brick: () => mat(0x8c5a42, { rough: .95 }),
};
// ---------- 几何构建 ----------
const boxCache = new Map<string, THREE.BufferGeometry>();
/** 倒角立方体：边缘有高光，UV 以米为单位 */
export function chamfer(w: number, h: number, d: number, b?: number): THREE.BufferGeometry {
  const mn = Math.min(w, h, d); b = b ?? Math.min(.012, mn * .18); const key = `${w.toFixed(4)},${h.toFixed(4)},${d.toFixed(4)},${b.toFixed(4)}`; const c = boxCache.get(key); if (c) return c;
  const X = w / 2, Y = h / 2, Z = d / 2; const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const V = (p: number[], n: number[], u: number[]) => { pos.push(...p); nor.push(...n); uv.push(...u); return pos.length / 3 - 1; };
  const face = (ax: number, s: number) => { const u = (ax + 1) % 3, v = (ax + 2) % 3, H = [X, Y, Z]; const ids: number[] = []; for (const [a, c2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = [0, 0, 0]; p[ax] = H[ax] * s; p[u] = a * (H[u] - b!); p[v] = c2 * (H[v] - b!); const n = [0, 0, 0]; n[ax] = s; const uu = ax === 1 ? [p[2], p[0]] : ax === 0 ? [p[2], p[1]] : [p[0], p[1]]; ids.push(V(p, n, uu)); } if (s > 0) idx.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]); else idx.push(ids[0], ids[2], ids[1], ids[0], ids[3], ids[2]); };
  for (const a of [0, 1, 2]) for (const s of [1, -1]) face(a, s);
  if (b > 1e-4) {
    const H = [X, Y, Z], r2 = Math.SQRT1_2; for (const ax of [0, 1, 2]) { const u = (ax + 1) % 3, v = (ax + 2) % 3; for (const su of [1, -1]) for (const sv of [1, -1]) { const id: number[] = []; for (const e of [-1, 1]) for (const k of [0, 1]) { const p = [0, 0, 0]; p[ax] = e * (H[ax] - b); p[u] = su * (H[u] - (k ? b : 0)); p[v] = sv * (H[v] - (k ? 0 : b)); const n = [0, 0, 0]; n[u] = su * (k ? .38 : .92); n[v] = sv * (k ? .92 : .38); id.push(V(p, n, [p[ax], k * b])); } const f = su * sv > 0; if (f) idx.push(id[0], id[2], id[1], id[1], id[2], id[3]); else idx.push(id[0], id[1], id[2], id[1], id[3], id[2]); } }
    for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) { const n = [sx * .577, sy * .577, sz * .577]; const a = V([sx * X, sy * (Y - b), sz * (Z - b)], n, [0, 0]), c1 = V([sx * (X - b), sy * Y, sz * (Z - b)], n, [0, 0]), e = V([sx * (X - b), sy * (Y - b), sz * Z], n, [0, 0]); if (sx * sy * sz > 0) idx.push(a, c1, e); else idx.push(a, e, c1); } void r2;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); if (boxCache.size < 4000) boxCache.set(key, g); return g;
}
export type Ax = 'x' | 'y' | 'z';
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();
/** 把许多零件按材质合并成少量网格，减少绘制调用 */
export class Mk {
  parts = new Map<THREE.Material, THREE.BufferGeometry[]>(); stack: THREE.Matrix4[] = []; m = new THREE.Matrix4();
  at(x: number, y: number, z: number, ry = 0, f?: () => void) { const o = this.m.clone(); this.m.multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z)); if (f) { f(); this.m = o; } return this; }
  put(mt: THREE.Material, g: THREE.BufferGeometry, x: number, y: number, z: number, r?: [number, number, number]) { tmpQ.setFromEuler(tmpE.set(...(r || [0, 0, 0]))); tmpM.compose(new THREE.Vector3(x, y, z), tmpQ, new THREE.Vector3(1, 1, 1)).premultiply(this.m); const c = g.clone().applyMatrix4(tmpM); if (c.index === null) { c.setIndex([...Array(c.attributes.position.count).keys()]); } for (const k in c.attributes) if (!['position', 'normal', 'uv'].includes(k)) c.deleteAttribute(k); let a = this.parts.get(mt); if (!a) this.parts.set(mt, a = []); a.push(c); return this; }
  box(mt: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, r?: [number, number, number], b?: number) { return this.put(mt, chamfer(w, h, d, b), x, y, z, r); }
  cyl(mt: THREE.Material, r: number, l: number, x: number, y: number, z: number, ax: Ax = 'y', r2 = r, seg = 20, open = false) { const g = new THREE.CylinderGeometry(ax === 'y' ? r2 : r2, r, l, seg, 1, open); return this.put(mt, g, x, y, z, ax === 'x' ? [0, 0, -Math.PI / 2] : ax === 'z' ? [Math.PI / 2, 0, 0] : undefined); }
  ring(mt: THREE.Material, ri: number, ro: number, l: number, x: number, y: number, z: number, ax: Ax = 'x', seg = 28) { const s = new THREE.Shape(); s.absarc(0, 0, ro, 0, Math.PI * 2, false); const h = new THREE.Path(); h.absarc(0, 0, ri, 0, Math.PI * 2, true); s.holes.push(h); const g = new THREE.ExtrudeGeometry(s, { depth: l, bevelEnabled: true, bevelSize: .006, bevelThickness: .006, bevelSegments: 1, curveSegments: seg / 2 }); g.translate(0, 0, -l / 2); return this.put(mt, g, x, y, z, ax === 'x' ? [0, Math.PI / 2, 0] : ax === 'y' ? [Math.PI / 2, 0, 0] : undefined); }
  sph(mt: THREE.Material, r: number, x: number, y: number, z: number, s: [number, number, number] = [1, 1, 1], seg = 20) { const g = new THREE.SphereGeometry(r, seg, Math.ceil(seg * .7)); g.scale(...s); return this.put(mt, g, x, y, z); }
  tube(mt: THREE.Material, pts: number[][], r: number, seg = 10) { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...(p as [number, number, number]))), false, 'catmullrom', .08); return this.put(mt, new THREE.TubeGeometry(c, pts.length * 8, r, seg), 0, 0, 0); }
  /** 工字钢 */
  ibeam(mt: THREE.Material, l: number, s: number, x: number, y: number, z: number, ax: Ax) { const t = s * .09; const f = (w: number, h: number, dx: number, dy: number) => ax === 'y' ? this.box(mt, w, l, h, x + dx, y, z + dy) : ax === 'x' ? this.box(mt, l, h, w, x, y + dy, z + dx) : this.box(mt, w, h, l, x + dx, y + dy, z); f(s, t, 0, s / 2); f(s, t, 0, -s / 2); f(t, s, 0, 0); return this; }
  bolts(n: number, r: number, x: number, y: number, z: number, ax: Ax, br = .014) { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r; this.cyl(M.steel(), br, .02, x + (ax === 'x' ? 0 : c), y + (ax === 'y' ? 0 : s), z + (ax === 'z' ? 0 : ax === 'x' ? c : s), ax, br, 6); } return this; }
  build(o: { shadow?: boolean; recv?: boolean } = {}): THREE.Group { const g = new THREE.Group(); for (const [mt, gs] of this.parts) { const q = gs.length === 1 ? gs[0] : mergeGeometries(gs, false)!; const me = new THREE.Mesh(q, mt); const tr = (mt as any).transparent; me.castShadow = o.shadow !== false && !tr; me.receiveShadow = o.recv !== false; g.add(me); } this.parts.clear(); return g; }
}
/** 文字标牌材质 */
export function label(text: string, o: { bg?: string; fg?: string; w?: number; h?: number; size?: number; bold?: boolean; border?: string } = {}): THREE.MeshStandardMaterial {
  if (!DOM) return mat(0xffffff); const k = 'lb' + text + JSON.stringify(o); let m = MC.get(k); if (m) return m; const w = o.w || 256, h = o.h || 64, [c, g] = canvas(w, h); g.fillStyle = o.bg || '#f4f5f2'; g.fillRect(0, 0, w, h); if (o.border) { g.strokeStyle = o.border; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6); } g.fillStyle = o.fg || '#15181b'; const ls = text.split('\n'); let s = o.size || h / ls.length * .62; g.textAlign = 'center'; g.textBaseline = 'middle'; const ft = () => g.font = `${o.bold === false ? '' : 'bold '}${s}px "Microsoft YaHei","PingFang SC","Noto Sans CJK SC","WenQuanYi Zen Hei",sans-serif`; ft(); const mw = Math.max(...ls.map(l => g.measureText(l).width)); if (mw > w * .92) { s *= w * .92 / mw; ft(); } ls.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (ls.length - 1) / 2) * s * 1.2)); m = new THREE.MeshStandardMaterial({ map: tex(c, true, false), roughness: .55 }); MC.set(k, m); return m;
}
export const plate = (text: string, w: number, h: number, o: any = {}) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), label(text, { w: Math.round(w / h * 96), h: 96, ...o })); m.receiveShadow = true; return m; };
