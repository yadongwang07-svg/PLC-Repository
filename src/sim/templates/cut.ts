// 高速计数器 + 伺服定长切割：送料辊会打滑，只有测量轮（HSC）知道真实长度
import * as THREE from 'three'; import { N, Tpl } from './base'; import { World, Item, Sig } from '../world'; import { Conveyor, PhotoEye, Panel, Stack, Hmi, Cylinder, cabinet, fence, anchor } from '../parts'; import { Bin, chute } from '../items'; import { stdPanel } from './basic'; import { Mk, M, mat, paint, plate } from '../gfx'; import type { Servo } from '../../plc/motion';
const H = .9, B = .05, KERF = 3;
export class Cutter {
  sv: Servo; mat = 0; tip = -120; private last = 0; private slip = .01; private seg = 0; blade = 0; private wet = false; jam = false; len = 0; stock: THREE.Mesh; marks: THREE.Mesh[] = []; roll: THREE.Group[] = []; wheel = new THREE.Group(); head = new THREE.Group(); disc = new THREE.Group(); mot: Sig; spd: Sig; dn: Cylinder; cl: Cylinder; hist: number[] = []; tl = 0; ct = 0; sum = 0;
  constructor(public w: World, public goal: number) {
    const sc = w.scene as any, or = paint(0xe8661c), gy = paint(0xd9dee1), nv = paint(0x21384f), s = this.sv = w.servo('送料', -1e6, 1e8, 900); s.acc = 2500; w.encs.set('测量轮编码器', () => this.mat * 10); const al = mat(0xdfe4e8, { rough: .34, metal: .5 }, 'barAl'); this.stock = new THREE.Mesh(new THREE.BoxGeometry(1, B, B), al); this.stock.castShadow = this.stock.receiveShadow = true; sc.add(this.stock); w.track(this.stock); const mg = new THREE.PlaneGeometry(.05, .012); for (let i = 0; i < 26; i++) { const m = new THREE.Mesh(mg, M.dark()); m.rotation.x = -Math.PI / 2; m.position.set(0, H + B + .001, 0); sc.add(m); this.marks.push(m); }
    const b = new Mk(); b.box(gy, 4.6, .1, .34, -2.6, H - .16, 0); for (const x of [-4.6, -3, -1.2]) for (const z of [.13, -.13]) b.box(gy, .08, H - .2, .06, x, (H - .2) / 2, z).box(M.dark(), .14, .02, .12, x, .01, z); for (let i = 0; i < 12; i++) b.cyl(M.steel(), .03, .26, -4.6 + i * .36, H - .03, 0, 'z', .03, 14); b.box(nv, .9, 1.1, .8, -4.9, H + .05, 0).box(M.black(), .02, .12, .12, -4.44, H + B / 2, 0); const p0 = plate('矫直机出口', .6, .11, { bg: '#0b7a75', fg: '#fff' }); p0.position.set(-4.9, H + .4, .405); sc.add(p0);
    b.box(or, .5, .1, .5, -2.9, H - .16, 0); for (const z of [.17, -.17]) b.box(or, .46, .62, .04, -2.9, H + .1, z); b.box(or, .5, .06, .42, -2.9, H + .43, 0).cyl(M.alu(), .04, .22, -2.9, H + .56, 0).box(M.black(), .14, .14, .24, -2.9, H - .12, .34).box(M.dark(), .11, .11, .1, -2.9, H - .12, .5); const pr = plate('送料辊（伺服）', .42, .08, { bg: '#e8661c', fg: '#fff' }); pr.position.set(-2.9, H + .33, .193); sc.add(pr);
    b.box(gy, .06, .5, .06, -1.75, H + .1, -.22).box(gy, .06, .05, .3, -1.75, H + .33, -.1).box(M.black(), .09, .09, .1, -1.75, H + B + .06, -.13); const pw = plate('测量轮 → HSC1', .44, .08, { bg: '#1c3a5e', fg: '#fff' }); pw.position.set(-1.75, H + .42, .06); sc.add(pw);
    b.box(nv, .9, H - .06, .7, 0, (H - .06) / 2, 0).box(M.steel(), .9, .03, .7, -.0, H - .045, 0).box(nv, .16, 1.1, .16, -.02, H + .5, -.38).box(M.steel(), .05, .9, .04, .0, H + .5, -.28).box(M.dark(), .3, .12, .1, -.3, H + .3, -.28); sc.add(b.build()); const ps = plate('⚠ 当心锯片', .4, .09, { bg: '#f2b705', fg: '#111' }); ps.position.set(0, .6, .352); sc.add(ps);
    for (const [y, r] of [[H - .062, .06], [H + B + .062, .06]]) { const g = new THREE.Group(), k = new Mk(); k.cyl(M.rubber(), r, .12, 0, 0, 0, 'z', r, 24).cyl(M.steel(), .02, .36, 0, 0, 0, 'z').box(M.yellow(), .02, .05, .122, 0, .02, 0); g.add(k.build()); g.position.set(-2.9, y, 0); sc.add(g); w.track(g); this.roll.push(g); } const wk = new Mk(); wk.cyl(M.alu(), .05, .02, 0, 0, 0, 'z', .05, 24).ring(M.rubber(), .046, .052, .022, 0, 0, 0, 'z').box(M.red(), .012, .035, .024, 0, .022, 0); this.wheel.add(wk.build()); this.wheel.position.set(-1.75, H + B + .052, 0); sc.add(this.wheel); w.track(this.wheel);
    const hk = new Mk(); hk.box(nv, .2, .26, .14, 0, .16, -.24).cyl(M.blue(), .075, .26, -.2, .16, -.2, 'x', .075, 20).box(or, .05, .2, .42, 0, .13, 0).box(or, .05, .06, .5, 0, .21, 0); this.head.add(hk.build()); const dk = new Mk(); dk.cyl(M.brushed(), .17, .003, 0, 0, 0, 'x', .17, 40).cyl(M.dark(), .045, .02, 0, 0, 0, 'x').box(M.red(), .0035, .02, .06, 0, .1, 0); for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; dk.box(M.steel(), .004, .014, .014, 0, Math.cos(a) * .172, Math.sin(a) * .172, [-a, 0, 0]); } this.disc.add(dk.build()); this.head.add(this.disc); sc.add(this.head); w.track(this.head); w.track(this.disc);
    const cg = new THREE.Group(), ck = new Mk(); ck.box(M.rubber(), .1, .02, .07, 0, 0, 0).box(M.steel(), .1, .025, .08, 0, .022, 0).cyl(M.chrome(), .012, .16, 0, .11, 0); cg.add(ck.build()); sc.add(cg); w.track(cg); const c2 = new Mk(); c2.cyl(M.alu(), .032, .16, -.22, H + .33, 0).box(M.dark(), .08, .03, .3, -.22, H + .42, -.13).box(M.dark(), .06, .45, .05, -.22, H + .2, -.26); sc.add(c2.build());
    const at = anchor(sc, 0, H + .75, 0), ac = anchor(sc, -.22, H + .5, 0); this.mot = w.do('锯片电机', '接触器：锯片旋转', at); this.spd = w.di('锯片达速', '锯片转速已到=1，未达速禁止下锯', at, [0, .26, 0]); this.dn = new Cylinder(w, { ext: w.do('锯切下降', '电磁阀：锯头下降切断', at, [0, .4, 0]), s0: w.di('锯头上限位', '锯头在最高位=1', at, [0, .54, 0]), s1: w.di('锯头下限位', '锯头已切到底=1', at, [0, .68, 0]), t: .7, tr: .4, at, on: p => { const y = H + .31 - p * .2; this.head.position.y = this.disc.position.y = 0; this.head.position.set(0, y, 0); } }); this.cl = new Cylinder(w, { ext: w.do('压料气缸', '电磁阀：压紧型材', ac), s1: w.di('压紧到位', '型材已压紧=1，切割前提条件', ac, [-.35, .2, 0]), s0: w.di('压料松开', '压料块已抬起=1，送料前提条件', ac, [-.35, .34, 0]), t: .25, at: ac, on: p => { cg.position.set(-.22, H + B + .01 + (1 - p) * .07, 0); } });
    w.fix(0, 0, 0, [{ box: [.9, H - .04, .7], p: [0, (H - .04) / 2, 0] }, { box: [4.6, H - .1, .34], p: [-2.6, (H - .1) / 2, 0] }, { box: [.9, 1.6, .8], p: [-4.9, .8, 0] }]); w.devs.push(this); this.pose();
  }
  private pose() { const a = -4.5, e = this.tip / 1000; this.stock.scale.x = Math.max(.01, e - a); this.stock.position.set((a + e) / 2, H + B / 2, 0); const o = (this.mat / 1000) % .25; this.marks.forEach((m, i) => { m.position.x = a + i * .25 + o; m.visible = m.position.x < e - .03; }); const r = this.sv.pos / 1000 / .06; this.roll[0].rotation.z = -r; this.roll[1].rotation.z = r; this.wheel.rotation.z = this.mat / 1000 / .052; }
  step(dt: number) {
    const w = this.w; this.blade += Math.max(-dt * .5, Math.min(dt * 1.1, (this.mot.v ? 1 : 0) - this.blade)); this.spd.v = this.blade > .95; this.disc.rotation.x += this.blade * 1.3; const d = this.sv.pos - this.last; this.last = this.sv.pos; const p = this.dn.p;
    if (Math.abs(d) > 0) { this.seg -= Math.abs(d); if (this.seg <= 0) { this.seg = 80 + w.rnd() * 160; this.slip = .004 + w.rnd() * .028; } let m = d * (1 - this.slip); if (this.cl.p > .9) m = 0; if (p > .35) { if (Math.abs(d) > .02 && !this.jam) { this.jam = true; w.event('crash', '锯切时送料，锯片卡死'); this.sv.fault = true; } m = 0; } this.mat += m; this.tip += m; }
    // 已切下的工件如果没有走开，会被新料顶着走
    const e = this.tip / 1000; for (const i of w.items) if (i.kind === 'bar') { const q = i.body.translation(), L = i.size[0]; if (Math.abs(q.z) < .06 && q.y > H - .02 && q.x - L / 2 < e && q.x > 0) { i.body.setTranslation({ x: e + L / 2, y: q.y, z: q.z }, true); i.body.setLinvel({ x: Math.max(0, d / dt / 1000), y: 0, z: 0 }, true); } }
    if (p > .62 && !this.wet) { this.wet = true; if (this.blade < .9) { w.event('crash', '锯片未达速下锯'); this.sv.fault = true; } else if (this.tip > 5) { let L = this.tip; if (this.cl.p < .95) { L += (w.rnd() - .5) * 12; w.event('noclamp', '未压紧切割'); } this.cut(L); this.tip = -KERF; } } if (p < .3) { this.wet = false; this.jam = this.jam && this.sv.fault; } this.pose();
  }
  private cut(L: number) { const w = this.w, l = L / 1000, me = new THREE.Mesh(new THREE.BoxGeometry(l, B, B), mat(0xdfe4e8, { rough: .34, metal: .5 }, 'barAl')); me.castShadow = me.receiveShadow = true; const g = new THREE.Group(), k = new Mk(); g.add(me); for (const s of [1, -1]) k.box(M.black(), .001, B - .01, B - .01, s * (l / 2 + .0006), 0, 0, undefined, 0); g.add(k.build()); const it = w.item('bar', g, [l, B, B], l * 2.2, [{ box: [l, B, B] }], [l / 2 + .002, H + B / 2 + .001, 0], undefined, .4); it.data.len = L; const er = L - this.goal; w.sound?.('clank', { x: 0, y: H, z: 0 }, .3); if (L < 250) { w.event('scrap'); it.data.q = 'scrap'; } else { this.len = L; this.hist.push(er); if (this.hist.length > 50) this.hist.shift(); const ok = Math.abs(er) <= 1; it.data.q = ok ? 'ok' : 'ng'; w.event(ok ? 'lenOK' : 'lenNG', er); if (this.tl) this.ct = w.t - this.tl; this.tl = w.t; } }
}
export const cutoff: Tpl = {
  id: 'cut', name: '高速计数与伺服定长切割', cat: '运动控制', lvl: 3, desc: '伺服辊送铝型材，测量轮接高速计数器，锯切公差 ±1 毫米。送料辊会打滑，只信伺服位置必定切短。', opts: [{ k: 'len', name: '目标长度', t: 'sel', def: 800, vals: [[500, '500 毫米'], [800, '800 毫米'], [1200, '1200 毫米']] }, { k: 'npc', name: '工人数量', t: 'num', def: 3, min: 0, max: 6 }],
  build(w, o) {
    const c = new Cutter(w, +o.len); w.stat.cut = c; new Conveyor(w, 2.05, 0, { len: 3.1, kind: 'roller', tag: '出料辊道', cm: '接触器：出料辊道电机', name: 'CV-01', wid: .3, h: H, speed: .8 }); new PhotoEye(w, '出料光电', '出料辊道上有工件=1', [1.55, H + .02, .24], [1.55, H + .02, -.24], { man: false }); new PhotoEye(w, '锯口光电', '型材已伸过锯口=1', [.3, H + .1, .06], [.3, H - .005, .06], { man: false }); chute(w, 3.62, 0, H - .02, .5, .75, .34, [1, 0]); new Bin(w, 5.3, 0, 1.75, .8, .3, 'boxed', { color: M.green(), max: 12 });
    new Panel(w, -1.2, 1.5, 0, '定长切割操作台', stdPanel); new Stack(w, -.38, H - .04, -.28, '灯塔', { buzz: true }); cabinet(w, -3.4, -1.6, 0, 3); new Hmi(w, -2.3, 1.5, 0, '定长切割监控', () => { const h = c.hist, a = h.length ? h.reduce((x, y) => x + Math.abs(y), 0) / h.length : 0; return [['目标长度', c.goal + ' mm'], ['上一根', c.len ? c.len.toFixed(2) + ' mm' : '-', !c.len ? undefined : Math.abs(c.len - c.goal) <= 1 ? '#2e7d32' : '#c62828'], ['平均误差', h.length ? a.toFixed(2) + ' mm' : '-'], ['伺服走过', (c.sv.pos / 1000).toFixed(3) + ' m'], ['实际送出', (c.mat / 1000).toFixed(3) + ' m'], ['累计打滑', (c.sv.pos - c.mat).toFixed(1) + ' mm', '#b26a00'], ['合格 / 超差', `${w.stat.lenOK || 0} / ${w.stat.lenNG || 0}`], ['节拍', c.ct ? c.ct.toFixed(1) + ' s' : '-']]; }, { w: .78, h: .5 });
    fence(w, [[-4.4, -.9], [3.6, -.9]]); w.spot(-2.3, 2.25, Math.PI); w.spot(2, 1, Math.PI); w.spot(5.3, 1.2, Math.PI); w.spot(-4, 1.1, Math.PI); w.grow(-6.5, 7.2, -2.8, 3, 4.5); return { lane: 3.4, start: [-1.6, 3, .1], npc: o.npc };
  },
  tips: ['伺服电机自己觉得走了 800，其实材料只走了 788，因为辊子会打滑。', '锯片有 3 毫米厚，切掉的铝屑也要算进长度里。', '高速计数器不怕扫描周期慢，它是硬件在数。'],
  tasks: () => [
    { id: 'feed', title: '伺服送料并用 HSC 读到实际长度', pro: '对 Axis_送料 使能并回零（MC_Home Mode 0 直接设定），速度模式送料；读取 HSC1（%ID1000，10 脉冲/mm）得到实际位移 ≥ 100 mm。', plain: '让辊子转起来，把铝材往前送，同时用小测量轮这把“滚动的尺子”看真正走了多远。', check: c => Math.min(1, c.w.stat.cut.mat / 100) },
    { id: 'trim', title: '齐头：切掉料头', pro: '首次启动先送出约 100 mm，执行 压紧 → 达速 → 下锯 → 抬锯 → 松开，建立以锯口为基准的长度零点。', plain: '第一刀先把不整齐的头切掉，这样后面才知道从哪里开始量。', check: c => c.w.stat.crash ? 0 : Math.min(1, c.w.stat.scrap || 0) },
    { id: 'one', title: '切出第一根合格品（±1 mm）', pro: 'HSC 预设值（RV）触发硬件中断提前减速，停稳后按“目标 − 实测”差值用 MC_MoveRelative 二次定位；目标需加锯路 3 mm 补偿。', plain: '快到了先减速，停下来量一量，还差多少再补多少。别忘了锯片自己会“吃掉”3 毫米。', check: c => Math.min(1, c.w.stat.lenOK || 0) },
    { id: 'batch', title: '连续 8 根全部合格，零卡锯', pro: '连续 8 根长度误差 ≤ ±1 mm，压料未松开时禁止送料，锯头未到上限位时禁止送料。', plain: '锯子还没抬起来，绝对不能推材料，否则锯片会卡死。', check: c => c.w.stat.crash || c.w.stat.lenNG || c.w.stat.noclamp ? 0 : Math.min(1, (c.w.stat.lenOK || 0) / 8) },
    { id: 'pace', title: '节拍不超过 9 秒', pro: '通过提高快进速度、缩短减速段，使单根循环时间 ≤ 9 s 且长度合格。', plain: '切得准，还要切得快。', check: c => c.w.stat.cut.ct && c.w.stat.cut.ct <= 9 && !c.w.stat.lenNG ? 1 : 0 }],
  know: [['高速计数器 HSC', 'CTRL_HSC 可写当前值（CV）和参考值（RV），CV=RV 时触发硬件中断 OB40', '像里程表：可以清零，也可以设“到 800 就响铃”'], ['全闭环补偿', '以负载侧编码器（测量轮）为准修正电机侧位置误差', '不看自己迈了几步，而是看路边的里程碑'], ['锯路补偿', '指令长度 = 目标长度 + 锯片厚度', '切蛋糕时刀上会沾走一点，要多留一点'], ['硬件中断', '事件一发生就立刻打断主程序执行 OB40，不等扫描周期', '门铃一响马上去开门，而不是等做完家务']],
  ref(r, o) {
    r.p.hsc.forEach(h => { h.hwint = true; }); r.db('切割数据', `目标长度:Real := ${(+o.len).toFixed(1)} // mm\n锯路:Real := 3.0 // mm，锯片厚度\n料头长度:Real := 100.0 // mm\n提前减速:Real := 70.0 // mm\n快进速度:Real := 700.0 // mm/s\n允许误差:Real := 0.3 // mm\n运行:Bool\n故障:Bool\n减速请求:Bool // 由硬件中断置位\n合格计数:DInt`);
    r.p.blocks.push({ id: 'hw40', kind: 'OB', num: 40, name: '长度到达中断', event: 'hwint', lang: 'SCL', iface: { input: [], output: [], inout: [], static: [], temp: [], constant: [] }, comment: '高速计数器当前值 = 参考值时立即执行', code: '// HSC1 计到“目标 − 提前量”，立即请求减速，不受扫描周期影响\n"切割数据".减速请求 := TRUE;' } as any);
    r.fb('FB_定长切割', `in 运行:Bool\nin 复位:Bool\nin 计数值:DInt // HSC1，10 脉冲 = 1 mm\nio 轴:TO_PositioningAxis\nout 步:Int\nout 故障:Bool\nout 实测长度:Real\nst 电源:MC_Power\nst 复位轴:MC_Reset\nst 回零:MC_Home\nst 快进:MC_MoveVelocity\nst 停止:MC_Halt\nst 微调:MC_MoveRelative\nst 计数控制:CTRL_HSC\nst 上步:Int := -1\nst 新步:Bool\nst 已齐头:Bool\nst 指令长度:Real\nst 差值:Real\nst 清零:Bool\nst 稳定:TON_TIME\nst 切割超时:TON_TIME`, `// 定长切割：清零 → 快进 → 中断减速 → 二次定位 → 压紧 → 下锯 → 抬锯
#电源(Axis := #轴, Enable := TRUE);
#实测长度 := DINT_TO_REAL(#计数值) / 10.0;
IF #轴.StatusBits.Error OR #切割超时.Q THEN #故障 := TRUE; #步 := 0; END_IF;
IF #复位 THEN #故障 := FALSE; #已齐头 := FALSE; END_IF;
#新步 := #步 <> #上步; #上步 := #步;
#清零 := FALSE;

CASE #步 OF
    0:  // 上电，直接设定零点（相对轴不需要找原点）
        IF #电源.Status AND #回零.Done AND NOT #故障 THEN #步 := 10; END_IF;
    10: // 等启动：锯头在上、压料松开、锯片达速、出料辊道已空
        IF #运行 AND "锯头上限位" AND "压料松开" AND "锯片达速" AND NOT "出料光电" AND NOT "锯口光电" THEN #步 := 20; END_IF;
    20: // 计数器清零，并写入减速点
        IF #已齐头 THEN #指令长度 := "切割数据".目标长度 + "切割数据".锯路;
        ELSE #指令长度 := "切割数据".料头长度 + 120.0; END_IF;
        #清零 := TRUE; "切割数据".减速请求 := FALSE;
        IF NOT #新步 AND #计数值 = 0 THEN #步 := 30; END_IF;
    30: // 快进，直到硬件中断发来减速请求
        IF "切割数据".减速请求 THEN #步 := 40; END_IF;
    40: // 平稳停车
        IF #停止.Done AND NOT #新步 THEN #步 := 50; END_IF;
    50: // 停稳 60 ms 后测量，还差多少补多少
        #差值 := #指令长度 - #实测长度;
        IF #稳定.Q THEN
            IF ABS(#差值) <= "切割数据".允许误差 THEN #步 := 60; ELSE #步 := 55; END_IF;
        END_IF;
    55: // 二次定位
        IF #微调.Done AND NOT #新步 THEN #步 := 50; END_IF;
    60: // 压紧
        IF "压紧到位" THEN #步 := 70; END_IF;
    70: // 下锯
        IF "锯头下限位" THEN #步 := 80; END_IF;
    80: // 抬锯，到上限位后才松开压料
        IF "锯头上限位" THEN
            IF #已齐头 THEN "切割数据".合格计数 := "切割数据".合格计数 + 1; END_IF;
            #已齐头 := TRUE; #步 := 10;
        END_IF;
END_CASE;

#计数控制(HSC := 257, CV := #清零, RV := #清零, NEW_CV := 0, NEW_RV := REAL_TO_DINT((#指令长度 - "切割数据".提前减速) * 10.0));
#复位轴(Axis := #轴, Execute := #复位);
#回零(Axis := #轴, Execute := #步 = 0 AND #电源.Status AND NOT #新步, Position := 0.0, Mode := 0);
#快进(Axis := #轴, Execute := #步 = 30, Velocity := "切割数据".快进速度);
#停止(Axis := #轴, Execute := #步 = 40);
#微调(Axis := #轴, Execute := #步 = 55, Distance := #差值, Velocity := 200.0);
#稳定(IN := #步 = 50 AND NOT #新步, PT := T#60ms);
#切割超时(IN := #步 = 60 OR #步 = 70 OR #步 = 80, PT := T#5s);
"压料气缸" := #步 = 60 OR #步 = 70 OR (#步 = 80 AND NOT "锯头上限位");
"锯切下降" := #步 = 70 AND "压紧到位" AND "锯片达速";`, '定长切割主顺序。大白话：先大步走，听到铃声就停，量一量再小步补齐，最后压住、下刀');
    r.idb('切割_DB', 'FB_定长切割'); r.main([N('启停（自锁）', '( "启动按钮" | "切割数据"."运行" ) "停止按钮" "急停按钮" "自动模式" /"切割数据"."故障" { ="运行指示灯" } { ="灯塔_绿灯" } ="切割数据"."运行"'), N('锯片电机', '"切割数据"."运行" ="锯片电机"', '锯片要先转到额定转速才能下锯，由“锯片达速”确认。'), N('定长切割（HSC1 + 伺服）', '"FB_定长切割"@"切割_DB"[ 运行:="切割数据"."运行", 复位:="复位按钮", 计数值:="HSC1_当前值", 轴:="Axis_送料", 故障=>"切割数据"."故障" ]'), N('出料辊道：切断后把工件送走', '"切割数据"."运行" "锯头上限位" [ "切割_DB".步 <= 20 :Int ] ="出料辊道"'), N('故障报警', '( "切割数据"."故障" | /"急停按钮" ) { ="故障指示灯" } { "Clock_1Hz" ="灯塔_蜂鸣器" } ="灯塔_红灯"')]);
  }
};
