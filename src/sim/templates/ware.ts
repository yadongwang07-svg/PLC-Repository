// 立体仓库：小/中/大/超大型
import { N, Tpl, Ref } from './base'; import { Panel, Stack, Hmi, cabinet, fence, anchor } from '../parts'; import { Feeder } from '../items'; import { stdPanel } from './basic'; import { Aisle, ChainConv, Rgv, Sink, Spot, tunnel, pallet, cover, RZ, LH, YS, CW, Y0 } from '../ware'; import * as THREE from 'three';
export interface WS { n: number; cols: number; levs: number; vx: number; vy: number; vz: number; k: number }
export const SIZES: Record<string, WS> = { S: { n: 1, cols: 8, levs: 4, vx: 1800, vy: 600, vz: 700, k: 6 }, M: { n: 1, cols: 14, levs: 7, vx: 2400, vy: 900, vz: 900, k: 9 }, L: { n: 2, cols: 18, levs: 9, vx: 3000, vy: 1100, vz: 1000, k: 11 }, XL: { n: 4, cols: 28, levs: 14, vx: 4000, vy: 1500, vz: 1200, k: 15 } }; export const PITCH = 3.8;
const nPre = (s: WS) => (s.cols - s.k + 1) * s.levs * 2;
export const wareOf = (o: any): WS => SIZES[o.size] || SIZES.S;
export const warehouse: Tpl = {
  id: 'ware', name: '自动化立体仓库', cat: '仓储物流', lvl: 4, desc: '堆垛机三轴伺服存取托盘，货叉、横梁、托盘全部真实碰撞与摩擦。从 64 货位的小库到 3136 货位、21 米高的超大型库。', opts: [{ k: 'size', name: '仓库规模', t: 'sel', def: 'S', vals: Object.entries(SIZES).map(([k, s]) => [k, `${{ S: '小型', M: '中型', L: '大型', XL: '超大型' }[k]}：${s.n} 巷道 × ${s.cols} 列 × ${s.levs} 层 = ${s.n * 2 * s.cols * s.levs} 货位`]) }, { k: 'pre', name: '历史库存', t: 'bool', def: true, hint: '后半段货架预先放满货物' }, { k: 'npc', name: '工人数量', t: 'num', def: 3, min: 0, max: 8 }],
  build(w, o) {
    const s = wareOf(o), A: Aisle[] = []; const rg = s.n > 1; const cl = rg ? 3.6 : 4.3; for (let k = 0; k < s.n; k++) { const z = k * PITCH, P = `${k + 1}巷`; A.push(new Aisle(w, k + 1, 0, z, s.cols, s.levs, { ...s, pre: o.pre ? s.k : 0 })); const cx = .55 - cl / 2, zi = z - RZ, zo = z + RZ; new ChainConv(w, cx, zi, cl, 1, { tag: P + '入库输送机', cm: `${k + 1} 号巷道入库链条机`, name: `IN-${k + 1}`, side: -1 }); new ChainConv(w, cx, zo, cl, -1, { tag: P + '出库输送机', cm: `${k + 1} 号巷道出库链条机`, name: `OUT-${k + 1}` }); const sp = (n: string, c: string, x: number, zz: number, d: number) => new Spot(w, n, c, () => [x, YS + .3, zz], anchor(w.scene as any, x, YS + .3, zz + d * .62)); sp(P + '入库到位', '托盘停在取货位=1', .43, zi, -1); sp(P + '入库口有货', '入库链条机进口端有托盘=1', .55 - cl + .35, zi, -1); sp(P + '出库站有货', '堆垛机放货位有托盘=1', .3, zo, 1); sp(P + '出库口有货', '出库链条机出口端有托盘=1', .55 - cl + .07, zo, 1); }
    const xl = .55 - cl; if (!rg) { tunnel(w, xl + .55, -RZ, '入 库 口', 1); tunnel(w, xl + .45, RZ, '出 库 口', 1); new Feeder(w, xl + .6, YS, -RZ, 5, () => pallet(w, xl + .6, YS + .004, -RZ, Math.floor(w.rnd() * 4)), 1.15, undefined, false); new Sink(w, xl + .15, RZ, 'shipped', .25); w.grow(xl - 2, 2, -3, 3); }
    else { const xr = xl - .65, zl = (s.n - 1) * PITCH + RZ, L = 3.8, mx = xr - .65 - L / 2; new Rgv(w, xr, -RZ, zl + RZ); new ChainConv(w, mx, -RZ, L, 1, { tag: '进货主输送机', cm: '进货链条机', name: 'IN-0', side: -1 }); new ChainConv(w, mx, zl, L, -1, { tag: '出货主输送机', cm: '出货链条机', name: 'OUT-0' }); const e = xr - .65, a0 = e - L; new Spot(w, '进货到位', '进货链条机末端有托盘=1', () => [e - .12, YS + .3, -RZ], anchor(w.scene as any, e - .12, YS + .3, -RZ - .62)); new Spot(w, '出货口有货', '出货链条机进口端有托盘=1', () => [e - .4, YS + .3, zl], anchor(w.scene as any, e - .4, YS + .3, zl + .62)); tunnel(w, a0 + .55, -RZ, '进 货 口', 1); tunnel(w, a0 + .45, zl, '出 货 口', 1); new Feeder(w, a0 + .6, YS, -RZ, 5, () => pallet(w, a0 + .6, YS + .004, -RZ, Math.floor(w.rnd() * 4)), 1.8, undefined, false); new Sink(w, a0 + .3, zl, 'shipped', .25); w.grow(a0 - 2.5, 2, -3, zl + 1.5); }
    const zf = (s.n - 1) * PITCH + RZ + 1.35, lane = zf + 2.6; fence(w, [[1.9, zf - .15], [s.cols * CW + 1.4, zf - .15]]); new Panel(w, -2.2, zf + .45, 0, '立库操作台', stdPanel.map(x => x.n === '自动模式' ? { t: 'sel', n: '入库模式', pos: ['出库', '入库'], def: 1, cm: '旋钮：入库=1，出库=0' } : x)); new Stack(w, -1.2, zf + .1, 1.7, '灯塔', { buzz: true }); cabinet(w, .9, zf + .5, 0, 3); const cap = s.n * 2 * s.cols * s.levs; new Hmi(w, -3.4, zf + .5, 0, '立库监控 WMS', () => [['货位总数', String(cap)], ['当前库存', String(A.reduce((q, a) => q + a.cells.size, 0))], ['累计入库', String(w.stat.stored || 0)], ['累计出库', String(w.stat.shipped || 0)], ['1巷行走', Math.round(A[0].X.pos) + ' mm'], ['1巷起升', Math.round(A[0].Y.pos) + ' mm'], ['1巷货叉', Math.round(A[0].Z.pos) + ' mm'], ['碰撞报警', String(w.stat.crash || 0), w.stat.crash ? '#c62828' : '#2e7d32']], { w: .8, h: .5 }); w.stat.aisles = A; w.spot(-2.2, zf + 1.2, Math.PI); w.spot(1.4, zf + 1.3, Math.PI); w.spot(4.5, zf + 1, Math.PI); w.grow(-4, 3, -3, lane + .5); return { lane, start: [-2.9, zf + 1.8, .15], npc: o.npc };
  },
  tips: ['货叉没收回到中位之前，千万别让堆垛机行走，会撞上货架立柱。', '起升多抬 120 毫米，托盘才会离开横梁，这叫“微升”。', '先入先出（FIFO）就是谁先进来谁先出去，牛奶都是这么卖的。'],
  tasks: o => { const n = wareOf(o).n, A = Array.from({ length: n }, (_, i) => i + 1); return [
    { id: 'home', title: '伺服使能并全部回原点', pro: `对全部轴（行走 X、起升 Y、货叉 Z${n > 1 ? '、RGV' : ''}）调用 MC_Power 与 MC_Home。顺序：货叉必须先回中位，再允许行走与起升。`, plain: '先给电机上电抱紧，再让它们各自找到“0 刻度”。记住先收手（货叉），再走路。', check: c => { const ax = [...A.flatMap(k => ['行走', '起升', '货叉'].map(x => `${k}巷${x}`)), ...(n > 1 ? ['RGV行走'] : [])]; return ax.filter(a => c.cpu.db['Axis_' + a]?.StatusBits.HomingDone).length / ax.length; } },
    { id: 'in1', title: '托盘自动进站停准', pro: '“入库输送机”运行，“入库到位”置位时停车，托盘中心与取货位偏差应小于 60 mm。', plain: '托盘自己走到堆垛机跟前并停好，别冲过头。', check: c => { for (const k of A) if (c.q(`${k}巷入库到位`) && !c.q(`${k}巷入库输送机`)) { for (const i of c.w.items) { const p = i.body.translation(); if (Math.abs(p.z - ((k - 1) * PITCH - RZ)) < .1 && Math.abs(p.x) < .06 && Math.abs(i.body.linvel().x) < .01) return 1; } } return 0; } },
    { id: 'st1', title: '完成第一次自动入库', pro: '取货：低位伸叉 → 微升 120 mm → 收叉；放货：高位伸叉 → 下降 120 mm → 收叉。', plain: '像用铲子端盘子：伸到盘子底下，抬起来，收回来，走到架子前，伸进去，放下，再收手。', check: c => Math.min(1, c.w.stat.stored || 0) },
    { id: 'st4', title: '连续入库 4 托，零碰撞', pro: '维护库位表，按行程时间最短分配空货位，禁止双重入库；货叉未在中位时联锁禁止 X/Y 运动。', plain: '记住哪个格子有货，优先放最近的空格，不能往有货的格子里硬塞。', check: c => c.w.stat.crash ? 0 : Math.min(1, (c.w.stat.stored || 0) / 4) },
    { id: 'out', title: '切换出库，按先入先出发货 2 托', pro: '“入库模式”=0 时，按入库序号最小优先（FIFO）取货送至出库站并输送离开。', plain: '旋钮转到“出库”，最早放进来的货最先送出去。', check: c => Math.min(1, (c.w.stat.shipped || 0) / 2) }]; },
  know: [['货叉联锁（Interlock）', '货叉中位信号是 X/Y 轴 MoveAbsolute 的使能前提', '手没缩回来就别转身，不然会打到门框'], ['库位表与 FIFO', '用数组保存每个货位的入库序号，取最小序号出库', '像超市补货，旧的摆前面先卖掉'], ['行程时间最优', '堆垛机 X、Y 同时运动，时间 = max(Tx, Ty)', '斜着走，横向和纵向一起动，慢的那个决定总时间'], ['归位（Homing）', 'MC_Home Mode 3 主动回零，建立机械坐标系', '量东西之前先把尺子的 0 对齐']],
  ref(r, o) { wareRef(r, wareOf(o), !!o.pre); },
};
/** 仓库参考程序（铝挤压整线也会复用） */
export function wareRef(r: Ref, s: WS, pre: boolean, main = true) {
  const n = s.n, A = Array.from({ length: n }, (_, i) => i + 1), total = 2 * s.cols * s.levs;
  r.fb('FB_堆垛机', `in 复位:Bool\nin 执行:Bool // 上升沿开始一次搬运\nin 源排:Int // 1=负向 2=正向\nin 源列:Int // 0=站台\nin 源层:Int // 0=站台高度\nin 目标排:Int\nin 目标列:Int\nin 目标层:Int\nin 货叉中位:Bool\nio 轴X:TO_PositioningAxis\nio 轴Y:TO_PositioningAxis\nio 轴Z:TO_PositioningAxis\nout 就绪:Bool\nout 完成:Bool\nout 故障:Bool\nout 步:Int\nst 电源X:MC_Power\nst 电源Y:MC_Power\nst 电源Z:MC_Power\nst 复位X:MC_Reset\nst 复位Y:MC_Reset\nst 复位Z:MC_Reset\nst 回零X:MC_Home\nst 回零Y:MC_Home\nst 回零Z:MC_Home\nst 定位X:MC_MoveAbsolute\nst 定位Y:MC_MoveAbsolute\nst 定位Z:MC_MoveAbsolute\nst 执行沿:R_TRIG\nst 上步:Int := -1\nst 新步:Bool\nst 动XY:Bool\nst 动Z:Bool\nst 目标X:Real\nst 目标Y:Real\nst 目标Z:Real\nst 源高:Real\nst 放高:Real\nst 稳定:TON_TIME\ncon 列距:Real := ${CW * 1000}.0\ncon 层距:Real := ${LH * 1000}.0\ncon 首层:Real := ${Y0 * 1000}.0\ncon 站台高:Real := ${YS * 1000}.0\ncon 叉程:Real := ${RZ * 1000}.0\ncon 微升:Real := 120.0 // 把托盘抬离横梁`, `// 三轴堆垛机搬运顺序：先收叉，再走行；取货微升，放货下降
#电源X(Axis := #轴X, Enable := TRUE);
#电源Y(Axis := #轴Y, Enable := TRUE);
#电源Z(Axis := #轴Z, Enable := TRUE);
#故障 := #轴X.StatusBits.Error OR #轴Y.StatusBits.Error OR #轴Z.StatusBits.Error;
#执行沿(CLK := #执行);
#完成 := FALSE;
IF #故障 THEN #步 := 0; END_IF;

#新步 := #步 <> #上步;             // 刚进入新的一步：先撤销命令，下个周期再触发
#上步 := #步;
IF #新步 THEN #动XY := FALSE; #动Z := FALSE; END_IF;

CASE #步 OF
    0:  // 伺服上电
        IF #电源X.Status AND #电源Y.Status AND #电源Z.Status AND NOT #故障 THEN #步 := 1; END_IF;
    1:  // 货叉先回中位
        IF #回零Z.Done THEN #步 := 2; END_IF;
    2:  // 行走与起升回原点
        IF #回零X.Done AND #回零Y.Done THEN #步 := 10; END_IF;
    10: // 等待作业
        IF #执行沿.Q THEN
            IF #源层 = 0 THEN #源高 := #站台高; ELSE #源高 := #首层 + INT_TO_REAL(#源层 - 1) * #层距; END_IF;
            IF #目标层 = 0 THEN #放高 := #站台高; ELSE #放高 := #首层 + INT_TO_REAL(#目标层 - 1) * #层距; END_IF;
            #步 := 20;
        END_IF;
    20: // 空叉低位去取货点
        #目标X := INT_TO_REAL(#源列) * #列距; #目标Y := #源高;
        #动XY := NOT #新步 AND #货叉中位;
        IF #定位X.Done AND #定位Y.Done AND NOT #新步 THEN #步 := 30; END_IF;
    30: // 伸叉到托盘下方
        IF #源排 = 1 THEN #目标Z := -#叉程; ELSE #目标Z := #叉程; END_IF;
        #动Z := NOT #新步;
        IF #定位Z.Done AND NOT #新步 THEN #步 := 40; END_IF;
    40: // 微升，托盘离开支撑面
        #目标Y := #源高 + #微升;
        #动XY := NOT #新步;
        IF #定位Y.Done AND NOT #新步 THEN #步 := 50; END_IF;
    50: // 带货收叉
        #目标Z := 0.0;
        #动Z := NOT #新步;
        IF #定位Z.Done AND #货叉中位 AND NOT #新步 THEN #步 := 60; END_IF;
    60: // 高位去放货点
        #目标X := INT_TO_REAL(#目标列) * #列距; #目标Y := #放高 + #微升;
        #动XY := NOT #新步 AND #货叉中位;
        IF #定位X.Done AND #定位Y.Done AND NOT #新步 THEN #步 := 70; END_IF;
    70: // 带货伸叉
        IF #目标排 = 1 THEN #目标Z := -#叉程; ELSE #目标Z := #叉程; END_IF;
        #动Z := NOT #新步;
        IF #定位Z.Done AND NOT #新步 THEN #步 := 80; END_IF;
    80: // 下降，把托盘放到横梁上
        #目标Y := #放高;
        #动XY := NOT #新步;
        IF #定位Y.Done AND NOT #新步 THEN #步 := 90; END_IF;
    90: // 空叉收回
        #目标Z := 0.0;
        #动Z := NOT #新步;
        IF #定位Z.Done AND #货叉中位 AND NOT #新步 THEN #完成 := TRUE; #步 := 10; END_IF;
END_CASE;
#就绪 := #步 = 10 AND NOT #完成;

#复位X(Axis := #轴X, Execute := #复位);
#复位Y(Axis := #轴Y, Execute := #复位);
#复位Z(Axis := #轴Z, Execute := #复位);
#回零Z(Axis := #轴Z, Execute := #步 = 1 AND NOT #新步, Position := 0.0, Mode := 3);
#回零X(Axis := #轴X, Execute := #步 = 2 AND NOT #新步, Position := 0.0, Mode := 3);
#回零Y(Axis := #轴Y, Execute := #步 = 2 AND NOT #新步, Position := 200.0, Mode := 3);
#定位X(Axis := #轴X, Execute := #动XY, Position := #目标X, Velocity := ${s.vx}.0);
#定位Y(Axis := #轴Y, Execute := #动XY, Position := #目标Y, Velocity := ${s.vy}.0);
#定位Z(Axis := #轴Z, Execute := #动Z, Position := #目标Z, Velocity := ${s.vz}.0);`, '堆垛机搬运顺序控制');
  r.fb('FB_巷道', `in 运行:Bool\nin 入库模式:Bool\nin 复位:Bool\nin 入库到位:Bool\nin 出库站有货:Bool\nin 出库口有货:Bool\nin 货叉中位:Bool\nin 载货台有货:Bool\nin 出库链条在转:Bool // 直接接输出点，RGV 叫它转的时候也算\nio 轴X:TO_PositioningAxis\nio 轴Y:TO_PositioningAxis\nio 轴Z:TO_PositioningAxis\nout 入库输送:Bool\nout 出库输送:Bool\nout 故障:Bool\nout 库存数:DInt\nst 堆垛机:"FB_堆垛机"\nst 库位:Array[1..${total}] of DInt // 0=空，其它=入库序号\nst 序号:DInt\nst 作业:Int // 0空闲 1入库 2出库\nst 作业格:Int\nst 排:Int\nst 列:Int\nst 层:Int\nst 已初始化:Bool\nst 到位稳定:TON_TIME\nst 离站沿:R_TRIG\nst 离口沿:R_TRIG\nst 途中!:Int // 出库链条机上，已经离开放货位、还没离开出口的托盘数\nst 净空计时:TONR_TIME // 只累计链条真正在走的时间\nst 放货位净空:Bool\nst 执行:Bool\ntmp i:Int\ntmp p:Int\ntmp c:Int\ntmp l:Int\ntmp 代价:Real\ntmp 最优:Real\ntmp 最早:DInt\ncon 列数:Int := ${s.cols}\ncon 层数:Int := ${s.levs}\ncon 历史起始列:Int := ${pre ? s.k : 99} // 从这一列起是历史库存`, `// 巷道调度：库位表 + 最短行程入库 + 先入先出出库
IF NOT #已初始化 THEN                 // 首次运行登记历史库存
    #序号 := 0;
    FOR #c := #历史起始列 TO #列数 DO
        FOR #p := 1 TO 2 DO
            FOR #l := 1 TO #层数 DO
                #序号 := #序号 + 1;
                #库位[((#p - 1) * #列数 + #c - 1) * #层数 + #l] := #序号;
            END_FOR;
        END_FOR;
    END_FOR;
    #库存数 := #序号;
    #已初始化 := TRUE;
END_IF;

#到位稳定(IN := #入库到位 AND #货叉中位, PT := T#400ms);
CASE #作业 OF
    0:
        #执行 := FALSE; #作业格 := 0;
        IF #运行 AND #堆垛机.就绪 THEN
            IF #到位稳定.Q THEN            // 站台有托盘就先入库（切到出库时把在途托盘收尾）
                #最优 := 1.0E9;            // 找行程时间最短的空格
                FOR #p := 1 TO 2 DO
                    FOR #c := 1 TO #列数 DO
                        FOR #l := 1 TO #层数 DO
                            #i := ((#p - 1) * #列数 + #c - 1) * #层数 + #l;
                            IF #库位[#i] = 0 THEN
                                #代价 := MAX(IN1 := INT_TO_REAL(#c) * ${CW * 1000}.0 / ${s.vx}.0, IN2 := INT_TO_REAL(#l) * ${LH * 1000}.0 / ${s.vy}.0);
                                IF #代价 < #最优 THEN
                                    #最优 := #代价; #作业格 := #i; #排 := #p; #列 := #c; #层 := #l;
                                END_IF;
                            END_IF;
                        END_FOR;
                    END_FOR;
                END_FOR;
                IF #作业格 > 0 THEN #作业 := 1; END_IF;
            ELSIF NOT #入库模式 AND NOT #入库到位 AND #放货位净空 THEN
                #最早 := 2147483647;       // 找序号最小（最早入库）的货
                FOR #p := 1 TO 2 DO
                    FOR #c := 1 TO #列数 DO
                        FOR #l := 1 TO #层数 DO
                            #i := ((#p - 1) * #列数 + #c - 1) * #层数 + #l;
                            IF #库位[#i] > 0 AND #库位[#i] < #最早 THEN
                                #最早 := #库位[#i]; #作业格 := #i; #排 := #p; #列 := #c; #层 := #l;
                            END_IF;
                        END_FOR;
                    END_FOR;
                END_FOR;
                IF #作业格 > 0 THEN #作业 := 2; END_IF;
            END_IF;
        END_IF;
    1:  // 入库：站台1排 → 货位
        #堆垛机.源排 := 1; #堆垛机.源列 := 0; #堆垛机.源层 := 0;
        #堆垛机.目标排 := #排; #堆垛机.目标列 := #列; #堆垛机.目标层 := #层;
        #执行 := TRUE;
        IF #堆垛机.完成 THEN
            #序号 := #序号 + 1; #库位[#作业格] := #序号; #库存数 := #库存数 + 1; #作业 := 0; #执行 := FALSE;
        END_IF;
    2:  // 出库：货位 → 站台2排
        #堆垛机.源排 := #排; #堆垛机.源列 := #列; #堆垛机.源层 := #层;
        #堆垛机.目标排 := 2; #堆垛机.目标列 := 0; #堆垛机.目标层 := 0;
        #执行 := TRUE;
        IF #堆垛机.完成 THEN
            #库位[#作业格] := 0; #库存数 := #库存数 - 1; #作业 := 0; #执行 := FALSE;
        END_IF;
END_CASE;

#堆垛机(复位 := #复位, 执行 := #执行, 货叉中位 := #货叉中位, 轴X := #轴X, 轴Y := #轴Y, 轴Z := #轴Z);
#故障 := #堆垛机.故障;

// 链条机：货叉在中位才允许动，防止把托盘从货叉上拖走
#入库输送 := #运行${n > 1 ? '' : ' AND #入库模式'} AND #货叉中位 AND NOT #入库到位;
// 出库链条机：托盘离开放货位加 1，离开出口减 1。只要途中还有托盘就一直送到出口，不许停在半路
#离站沿(CLK := NOT #出库站有货); IF #离站沿.Q THEN #途中 := #途中 + 1; END_IF;
#离口沿(CLK := NOT #出库口有货); IF #离口沿.Q AND #途中 > 0 THEN #途中 := #途中 - 1; END_IF;
#出库输送 := #运行 AND #货叉中位 AND (#出库站有货 OR #途中 > 0)${n > 1 ? ' AND NOT #出库口有货' : ''};
// 放货位净空：光电看不见托盘还不够（托盘的尾巴可能还压着），链条再走满 3 秒（约 1 米）才算让开
#净空计时(IN := #出库链条在转, R := #出库站有货, PT := T#3s);
#放货位净空 := NOT #出库站有货 AND (#净空计时.Q OR #途中 = 0);`, '一条巷道的调度');
  r.db('立库数据', '运行:Bool\n故障:Bool\n复位:Bool'); if (n > 1) r.db('RGV数据', `巷道取货:Array[1..${n}] of Bool // RGV 正在从该巷道接货\n巷道故障:Array[1..${n}] of Bool`);
  for (const a of A) r.idb(`巷道${a}_DB`, 'FB_巷道'); const nets = [N('启停与故障', '( "启动按钮" | "立库数据"."运行" ) "停止按钮" "急停按钮" /"立库数据"."故障" { ="运行指示灯" } { ="灯塔_绿灯" } ="立库数据"."运行"', '停止、急停是常闭接线，正常为 1。\n大白话：没有人喊停、也没出故障，按一下启动就一直工作。')];
  for (const a of A) nets.push(N(`${a} 号巷道`, `"FB_巷道"@"巷道${a}_DB"[ 运行:="立库数据"."运行", 入库模式:="入库模式", 复位:="复位按钮", 入库到位:="${a}巷入库到位", 出库站有货:="${a}巷出库站有货", 出库口有货:="${a}巷出库口有货", 货叉中位:="${a}巷货叉中位", 载货台有货:="${a}巷载货台有货", 出库链条在转:="${a}巷出库输送机", 轴X:="Axis_${a}巷行走", 轴Y:="Axis_${a}巷起升", 轴Z:="Axis_${a}巷货叉", 入库输送=>"${a}巷入库输送机"${n > 1 ? '' : `, 出库输送=>"${a}巷出库输送机"`} ]`)); nets.push(N('故障汇总', `( ${A.map(a => `"巷道${a}_DB".故障`).join(' | ')} | /"急停按钮" ) { ="故障指示灯" } { ="灯塔_红灯" } ="立库数据"."故障"`));
  if (n > 1) { rgvRef(r, s); r.idb('RGV_DB', 'FB_RGV'); nets.push(N('RGV 穿梭车', '"FB_RGV"@"RGV_DB"[ 运行:="立库数据"."运行", 复位:="复位按钮", 轴:="Axis_RGV行走" ]')); } if (main) r.main(nets); return nets;
}
function rgvRef(r: Ref, s: WS) {
  const n = s.n, A = Array.from({ length: n }, (_, i) => i + 1), P = Math.round(PITCH * 1000);
  r.fb('FB_RGV', `in 运行:Bool\nin 复位:Bool\nio 轴:TO_PositioningAxis\nout 步:Int\nst 电源:MC_Power\nst 复位轴:MC_Reset\nst 回零:MC_Home\nst 定位:MC_MoveAbsolute\nst 上步:Int := -1\nst 新步:Bool\nst 动:Bool\nst 已拉出:Bool // 托盘已经离开巷道出口\nst 目标:Real\nst 任务:Int // 1进货 2出货\nst 巷:Int := 1\nst 轮询:Int := 1\nst 入口空:Array[1..${n}] of Bool\nst 出口有:Array[1..${n}] of Bool\nst 叉中位:Array[1..${n}] of Bool // 堆垛机货叉在中位才允许动出库链条\nst 送入:Array[1..${n}] of Bool\nst 清空延时:TON_TIME\ntmp i:Int\ntmp k:Int`, `// RGV：在进货口、各巷道、出货口之间接送托盘，出货优先，进货轮流分配
${A.map(a => `#入口空[${a}] := NOT "${a}巷入库口有货" AND NOT "${a}巷入库到位";\n#出口有[${a}] := "${a}巷出库口有货";\n#叉中位[${a}] := "${a}巷货叉中位";`).join('\n')}
#电源(Axis := #轴, Enable := TRUE);
#复位轴(Axis := #轴, Execute := #复位);
IF #轴.StatusBits.Error THEN #步 := 0; END_IF;
#新步 := #步 <> #上步; #上步 := #步;
IF #新步 THEN #动 := FALSE; END_IF;
"RGV链条正转" := FALSE; "RGV链条反转" := FALSE;
"出货主输送机" := #运行 AND "出货口有货";
"进货主输送机" := #运行 AND "入库模式" AND NOT "进货到位";
FOR #i := 1 TO ${n} DO "RGV数据".巷道取货[#i] := FALSE; END_FOR;

CASE #步 OF
    0:  IF #电源.Status AND NOT #轴.StatusBits.Error THEN #步 := 1; END_IF;
    1:  IF #回零.Done THEN #步 := 10; END_IF;
    10: // 选任务
        #任务 := 0;
        IF #运行 THEN
            FOR #i := 1 TO ${n} DO
                IF #任务 = 0 AND #出口有[#i] AND NOT "出货口有货" THEN #任务 := 2; #巷 := #i; END_IF;
            END_FOR;
            IF #任务 = 0 AND "入库模式" AND "进货到位" THEN
                FOR #i := 0 TO ${n - 1} DO
                    #k := (#轮询 - 1 + #i) MOD ${n} + 1;
                    IF #任务 = 0 AND #入口空[#k] THEN #任务 := 1; #巷 := #k; END_IF;
                END_FOR;
                IF #任务 = 1 THEN #轮询 := #巷 MOD ${n} + 1; END_IF;
            END_IF;
            IF #任务 > 0 THEN #步 := 20; END_IF;
        END_IF;
    20: // 去接货点
        #已拉出 := FALSE;
        IF #任务 = 1 THEN #目标 := 0.0; ELSE #目标 := INT_TO_REAL(#巷 - 1) * ${P}.0 + ${RZ * 2000}.0; END_IF;
        #动 := NOT #新步;
        IF #定位.Done AND NOT #新步 THEN #步 := 30; END_IF;
    30: // 接货
        IF #任务 = 1 THEN
            "RGV链条正转" := TRUE; "进货主输送机" := TRUE;
            IF "RGV右端光电" THEN #步 := 40; END_IF;
        ELSE
            // 联锁：堆垛机正在放货时，两台链条机都必须停
            // 前一托一离开出口，巷道链条就停，不然后面那托会跟着骑到 RGV 上
            IF NOT #出口有[#巷] THEN #已拉出 := TRUE; END_IF;
            "RGV链条反转" := #叉中位[#巷] OR #已拉出; "RGV数据".巷道取货[#巷] := #叉中位[#巷] AND NOT #已拉出;
            IF "RGV左端光电" THEN #步 := 40; END_IF;
        END_IF;
    40: // 去送货点
        IF #任务 = 1 THEN #目标 := INT_TO_REAL(#巷 - 1) * ${P}.0; ELSE #目标 := ${(n - 1) * P + RZ * 2000}.0; END_IF;
        #动 := NOT #新步;
        IF #定位.Done AND NOT #新步 THEN #步 := 50; END_IF;
    50: // 送货
        IF #任务 = 1 THEN "RGV链条正转" := TRUE; ELSE "RGV链条反转" := TRUE; "出货主输送机" := TRUE; END_IF;
        IF #清空延时.Q THEN #步 := 10; END_IF;
END_CASE;
#清空延时(IN := #步 = 50 AND NOT "RGV左端光电" AND NOT "RGV右端光电", PT := T#900ms);
#回零(Axis := #轴, Execute := #步 = 1 AND NOT #新步, Position := 0.0, Mode := 3);
#定位(Axis := #轴, Execute := #动, Position := #目标, Velocity := 2000.0);
${A.map(a => `"${a}巷出库输送机" := "巷道${a}_DB".出库输送 OR "RGV数据".巷道取货[${a}];`).join('\n')}`, 'RGV 调度');
}
