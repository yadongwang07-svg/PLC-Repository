import * as THREE from 'three'; import { Tpl, N } from './base'; import { Conveyor, PhotoEye, Panel, Stack, Cylinder, cabinet, Hmi, anchor } from '../parts'; import { carton, metalBox, Feeder, Bin, chute } from '../items'; import { Mk, M } from '../gfx';
const PNL = [{ t: 'btn', n: '启动按钮', c: 'green', cm: '绿色点动按钮（常开）' }, { t: 'btn', n: '停止按钮', c: 'red', nc: true, cm: '红色点动按钮（常闭）' }, { t: 'btn', n: '复位按钮', c: 'blue', cm: '蓝色点动按钮（常开）' }, { t: 'estop', n: '急停按钮', cm: '急停（常闭，拍下为 0）' }, { t: 'sel', n: '自动模式', pos: ['手动', '自动'], def: 1, cm: '手动/自动旋钮，自动=1' }, { t: 'lamp', n: '运行指示灯', c: 'green' }, { t: 'lamp', n: '故障指示灯', c: 'red' }] as any[]; export const stdPanel = PNL;
export const motor: Tpl = {
  id: 'motor', name: '传送带起保停与计数', cat: '入门', lvl: 1, desc: '一条皮带输送机、一个操作台、一个末端光电。学会自锁、互锁、计数和延时。', opts: [{ k: 'len', name: '输送机长度', t: 'sel', def: 6, vals: [[4, '4 米'], [6, '6 米'], [9, '9 米']] }],
  build(w, o) { const L = o.len; new Conveyor(w, 0, 0, { len: L, tag: '输送带电机', cm: '接触器 KM1：输送带电机', name: 'CV-01', guard: .14, speed: .5 }); new PhotoEye(w, '末端光电', '输送带末端有料=1', [L / 2 - .35, .92, .42], [L / 2 - .35, .92, -.42]); new Feeder(w, -L / 2 + .4, 1, 0, 3.2, () => carton(w, -L / 2 + .4, 1.45, 0)); chute(w, L / 2 + .02, 0, .78, .5, 1, .62, [1, 0]); new Bin(w, L / 2 + 1.5, 0, 1.1, 1, .34, 'boxOut', { max: 4 }); new Panel(w, -1, 1.7, 0, '输送带操作台', PNL.filter(x => x.n !== '自动模式')); new Stack(w, .2, 0, 1.75, '灯塔', { buzz: true }); cabinet(w, 2.4, -2.6, 0); w.spot(1.2, 1, Math.PI); w.spot(L / 2 + 1.5, 1.4, Math.PI); w.spot(2.4, 1.3, Math.PI); w.grow(-L / 2 - 2, L / 2 + 3, -3.4, 3); return { lane: 3.6, start: [-1, 3.2, 0], npc: 2 }; },
  tasks: () => [
    { id: 'run', title: '按下启动，输送带自锁运行', pro: '用“启动按钮”常开触点并联“输送带电机”自锁触点，串联“停止按钮”“急停按钮”（均为常闭输入，程序中用常开触点），驱动“输送带电机”。', plain: '按一下启动，皮带就一直转，松手也不停。做法是让输出自己“拉住”自己，这就叫自锁。', check: c => { if (c.w.sigs.find(s => s.name === '启动按钮')!.v) c.st.p = c.w.t; const m = c.q('输送带电机'); return c.st.p !== undefined && m && c.w.t - c.st.p > 1.5 && !c.q('启动按钮') ? 1 : 0; } },
    { id: 'stop', title: '按停止或急停，输送带立即停', pro: '停止与急停采用常闭触点接入（正常=1，按下/断线=0），串联在自锁回路中，实现故障安全。', plain: '停止按钮平时是“通”的，按下才断开。这样就算电线断了，机器也会停下来，更安全。', check: c => { if (c.q('输送带电机')) c.st.r = 1; return c.st.r && (!c.q('停止按钮') || !c.q('急停按钮')) && !c.q('输送带电机') ? 1 : 0; } },
    { id: 'lamp', title: '运行灯与绿灯指示', pro: '“运行指示灯”和“灯塔_绿灯”与电机输出同步。', plain: '机器在转，绿灯就亮，让人远远看一眼就知道。', check: c => c.q('输送带电机') && c.q('运行指示灯') && c.q('灯塔_绿灯') ? 1 : 0 },
    { id: 'cnt', title: '每输送 5 箱自动停止', pro: '用 CTU 对“末端光电”上升沿计数，PV=5 时断开自锁回路，重新启动时复位计数器。', plain: '数到 5 个箱子就停，再按启动就从 0 重新数。', check: c => { const s = c.q('末端光电'); if (s && !c.st.l) c.st.n = (c.st.n || 0) + 1; c.st.l = s; const m = c.q('输送带电机'); if (m && !c.st.m) c.st.n = 0; const was = c.st.m; c.st.m = m; if (was && !m && c.st.n === 5 && c.q('停止按钮') && c.q('急停按钮')) return 1; return Math.min(.9, (c.st.n || 0) / 5 * .9); } }],
  know: [['自锁（Seal-in）', '用输出的常开触点并联启动触点形成保持回路', '像拉住一扇门的手：门开了以后自己用脚顶着，不用一直推'], ['常闭输入（NC）', '停止/急停接常闭触点，断线等同于按下', '平时灯是亮的，灯灭就说明出事了']],
  ref(r) { r.idb('计数器_DB', 'IEC_COUNTER'); r.db('数据', '累计数量:DInt := 0 // 累计输送数量\n沿存储:Bool'); r.main([N('起保停：启动自锁，停止/急停/计满断开', '( "启动按钮" | "输送带电机" ) "停止按钮" "急停按钮" /"计数器_DB".QU { ="运行指示灯" } { ="灯塔_绿灯" } ="输送带电机"', '停止与急停为常闭接线：正常时输入为 1，所以程序里用常开触点。\n大白话：两个红按钮没被按、且没数满 5 个时，按一下启动就一直转。'), N('末端光电计数，满 5 箱停机', '"末端光电" CTU@"计数器_DB"[ PV:=5, R:=( "启动按钮" /"输送带电机" | "复位按钮" ) ]', '再次按下启动时清零。'), N('累计产量', 'P:"末端光电","数据"."沿存储" ADD:DInt[ IN1:="数据"."累计数量", IN2:=1, OUT=>"数据"."累计数量" ]', '上升沿只在有料的那一个扫描周期加 1。'), N('急停或计满提示', '( /"急停按钮" | "计数器_DB".QU "Clock_1Hz" ) { ="故障指示灯" } ="灯塔_红灯"'), N('待机黄灯', '/"输送带电机" "急停按钮" ="灯塔_黄灯"')]); }
};
export const sorting: Tpl = {
  id: 'sort', name: '高速计数器追踪分拣流水线', cat: '流水线', lvl: 2, desc: '皮带输送 + 高度/材质检测 + 编码器追踪 + 双气缸分拣。学会 HSC、FIFO 队列、FB 封装。', opts: [{ k: 'gap', name: '来料间隔', t: 'sel', def: 2.6, vals: [[3.5, '慢（3.5 秒）'], [2.6, '标准（2.6 秒）'], [2, '快（2 秒）']] }, { k: 'npc', name: '工人数量', t: 'num', def: 3, min: 0, max: 6 }],
  build(w, o) {
    new Conveyor(w, -4.6, 0, { len: 2.8, kind: 'roller', tag: '进料辊道电机', cm: '接触器：进料辊道', name: 'CV-01', guard: .12, speed: .6 }); const cv = new Conveyor(w, 1.3, 0, { len: 9, tag: '主皮带电机', cm: '变频器启动：主皮带', name: 'CV-02', speed: .6 }); w.encs.set('主皮带编码器', () => cv.c.dist * 1000);
    new PhotoEye(w, '进料光电', '进料口有料=1', [-3.6, .9, .42], [-3.6, .9, -.42]); new PhotoEye(w, '检测位光电', '检测工位有料=1', [-1.5, .88, .42], [-1.5, .88, -.42]); new PhotoEye(w, '高度光电', '箱高>0.30m 时=1', [-1.5, 1.1, .42], [-1.5, 1.1, -.42]); new PhotoEye(w, '金属接近开关', '电感式：检测到金属=1', [-1.5, .84, .36], [-1.5, .84, -.36], { only: i => i.kind === 'metal', man: false, post: false }); new PhotoEye(w, '末端光电', '主皮带末端有料=1', [5.55, .9, .42], [5.55, .9, -.42]);
    const push = (n: number, x: number) => { const g = new THREE.Group(); w.scene.add(g); const mk = new Mk(); mk.box(M.orange(), .42, .2, .03, 0, 0, 0).box(M.rubber(), .4, .18, .012, 0, 0, -.02).cyl(M.chrome(), .014, .72, 0, 0, .37, 'z'); g.add(mk.build()); const b = new Mk(); b.cyl(M.alu(), .042, .66, x, .97, .86, 'z').box(M.dark(), .11, .11, .05, x, .97, .54).box(M.dark(), .11, .11, .05, x, .97, 1.18).box(M.light(), .1, .9, .1, x, .45, .95).box(M.light(), .5, .06, .3, x, .03, .95).box(M.black(), .16, .07, .08, x + .13, .9, .9); b.tube(M.blue(), [[x + .13, .94, .9], [x + .1, 1.08, .75], [x, 1.02, .6]], .007, 6).tube(M.blue(), [[x + .16, .94, .9], [x + .14, 1.1, 1.05], [x, 1.02, 1.17]], .007, 6); w.scene.add(b.build()); g.position.set(x, .97, .46); w.kin(g, [{ box: [.42, .2, .04] }], .3); const at = anchor(w.scene as any, x, 1.0, .86); new Cylinder(w, { ext: w.do(`推杆${n}_伸出`, `电磁阀 YV${n}：推杆${n}伸出`, at, [0, .12, 0]), s0: w.di(`推杆${n}_后限位`, `推杆${n}缩回到位=1`, at, [.15, .12, .3]), s1: w.di(`推杆${n}_前限位`, `推杆${n}伸出到位=1`, at, [.15, .12, -.3]), t: .42, tr: .4, at, on: p => { g.position.z = .46 - p * .84; } }); chute(w, x, -.33, .78, .4, 1.12, .72, [0, -1]); new PhotoEye(w, `滑槽${n}满料`, `滑槽${n}入口处有料=1，持续为 1 表示堵料`, [x + .42, .86, -.62], [x - .42, .86, -.62], { man: false }); }; push(1, 1); push(2, 3.5);
    new Bin(w, 1, -2, 1, 1.1, .3, 'bigOK', { color: M.green(), good: i => i.kind === 'big', max: 2 }); new Bin(w, 3.5, -2, 1, 1.1, .3, 'metalOK', { color: M.blue(), good: i => i.kind === 'metal', max: 3 }); chute(w, 5.82, 0, .78, .5, 1, .62, [1, 0]); new Bin(w, 7.35, 0, 1.1, 1.1, .32, 'boxOK', { color: M.yellow(), good: i => i.kind === 'box', max: 4 });
    new Feeder(w, -5.5, 1, 0, o.gap, () => { const r = w.rnd(); return r < .34 ? carton(w, -5.5, 1.5, 0, [.28, .37, .28], 'big', undefined, 4) : r < .64 ? metalBox(w, -5.5, 1.4, 0) : carton(w, -5.5, 1.4, 0, [.28, .22, .26]); });
    new Panel(w, -3, 1.8, 0, '分拣线操作台', PNL); new Stack(w, -1.9, 0, 1.85, '灯塔', { buzz: true }); cabinet(w, -3.6, -2.8, 0, 3); new Hmi(w, -4.4, 1.9, 0, '分拣线监控', () => [['大箱', String(w.stat.bigOK || 0)], ['金属箱', String(w.stat.metalOK || 0)], ['普通箱', String(w.stat.boxOK || 0)], ['错分', String(w.stat.wrong || 0), w.stat.wrong ? '#c62828' : '#2e7d32'], ['皮带速度', cv.c.v.toFixed(2) + ' m/s']]); w.spot(5.5, 1.2, Math.PI); w.spot(3.9, 1.5, Math.PI); w.spot(-1.5, 1, Math.PI); w.grow(-7, 9, -3.8, 3); return { lane: 4, start: [-3, 3.4, 0], npc: o.npc };
  },
  tasks: () => [
    { id: 'line', title: '整线启停与指示灯', pro: '启动后“进料辊道电机”“主皮带电机”运行，停止/急停全停，运行灯同步。', plain: '一个按钮让整条线转起来，一个按钮让它全停。', check: c => c.q('进料辊道电机') && c.q('主皮带电机') && c.q('运行指示灯') ? 1 : 0 },
    { id: 'big', title: '大箱推入 1 号滑槽（6 件）', pro: '在检测位锁存“高度光电”，用 HSC 编码器值追踪位移 2500 mm 后触发“推杆1_伸出”。', plain: '在检测口记住“这是大箱”，再用编码器当尺子量皮带走了多远，走到推杆前就推出去。', check: c => Math.min(1, (c.w.stat.bigOK || 0) / 6) }, { id: 'metal', title: '金属箱推入 2 号滑槽（6 件）', pro: '用“金属接近开关”识别，追踪位移 5000 mm 后触发“推杆2_伸出”。', plain: '金属的走得更远一点，到第二个推杆再推。', check: c => Math.min(1, (c.w.stat.metalOK || 0) / 6) }, { id: 'ok', title: '连续分拣 20 件零错分', pro: '普通箱直通末端，全部正确件数≥20 且错分=0。', plain: '一件都不能分错。', check: c => { const n = (c.w.stat.bigOK || 0) + (c.w.stat.metalOK || 0) + (c.w.stat.boxOK || 0); return c.w.stat.wrong ? 0 : Math.min(1, n / 20); } }],
  know: [['高速计数器（HSC）', '硬件计数，不受扫描周期影响，值映射在 %ID1000', '普通计数像人眼数，太快会漏；高速计数器像专用的电子卷尺'], ['FIFO 队列', '先进先出缓冲区，保存每件产品的位置与类型', '像排队买票，先来的先处理']],
  ref(r) {
    r.udt('UDT_工件', '有效:Bool\n中心位置:DInt // 编码器坐标 mm\n类型:Int // 0普通 1大箱 2金属'); r.db('分拣数据', '运行:Bool\n故障:Bool\n满料停线:Bool // 滑槽堵料时暂停输送\n大箱计数:DInt\n金属计数:DInt\n普通计数:DInt');
    r.fb('FB_工件追踪', 'in 使能:Bool\nin 编码器:DInt // HSC 当前值 mm\nin 检测光电:Bool\nin 大箱信号:Bool\nin 金属信号:Bool\nin 距离1:DInt // 检测位到推杆1\nin 距离2:DInt\nin 提前量:DInt // 补偿气缸动作时间\nout 推1:Bool\nout 推2:Bool\nout 直通:Bool // 普通箱通过\nst 队列:Array[0..15] of "UDT_工件"\nst 写指针:Int\nst 沿:R_TRIG\nst 沿下:F_TRIG\nst 起点:DInt\nst 是大箱:Bool\nst 是金属:Bool\ntmp i:Int\ntmp 位移:DInt', `// 用高速计数器追踪每个工件：检测 → 入队 → 到位输出
#推1 := FALSE; #推2 := FALSE; #直通 := FALSE;
#沿(CLK := #检测光电);
#沿下(CLK := #检测光电);
IF NOT #使能 THEN RETURN; END_IF;

IF #沿.Q THEN                      // 工件头部到达检测位
    #起点 := #编码器; #是大箱 := FALSE; #是金属 := FALSE;
END_IF;
IF #检测光电 THEN                  // 经过期间锁存特征
    #是大箱 := #是大箱 OR #大箱信号;
    #是金属 := #是金属 OR #金属信号;
END_IF;
IF #沿下.Q THEN                    // 工件尾部离开：计算中心并入队
    #队列[#写指针].有效 := TRUE;
    #队列[#写指针].中心位置 := (#起点 + #编码器) / 2;
    IF #是金属 THEN #队列[#写指针].类型 := 2;
    ELSIF #是大箱 THEN #队列[#写指针].类型 := 1;
    ELSE #队列[#写指针].类型 := 0;
    END_IF;
    #写指针 := (#写指针 + 1) MOD 16;
END_IF;

FOR #i := 0 TO 15 DO               // 逐个判断是否到达推杆
    IF #队列[#i].有效 THEN
        #位移 := #编码器 - #队列[#i].中心位置;
        IF #队列[#i].类型 = 1 AND #位移 >= #距离1 - #提前量 THEN
            #推1 := TRUE; #队列[#i].有效 := FALSE;
        ELSIF #队列[#i].类型 = 2 AND #位移 >= #距离2 - #提前量 THEN
            #推2 := TRUE; #队列[#i].有效 := FALSE;
        ELSIF #位移 > #距离2 + 300 THEN
            #直通 := TRUE; #队列[#i].有效 := FALSE;
        END_IF;
    END_IF;
END_FOR;`, '编码器追踪 + FIFO 队列。大白话：给每个箱子记下“在尺子的哪一格”，走够距离就推。');
    r.fb('FB_推杆', 'in 触发:Bool\nin 前限位:Bool\nin 后限位:Bool\nin 复位:Bool\nout 伸出:Bool\nout 故障:Bool // 1.5秒未到位\nst 超时:TON_TIME', [N('触发后伸出，到前限位自动缩回', '#触发 =S:#伸出'), N('到位或复位后缩回', '( #前限位 | #复位 ) =R:#伸出'), N('动作超时检测', '#伸出 TON@#超时[ PT:=T#1.5s ] =S:#故障'), N('故障复位', '#复位 =R:#故障')], '单电控气缸标准块，可重复调用');
    r.idb('追踪_DB', 'FB_工件追踪'); r.idb('满料延时1', 'IEC_TIMER'); r.idb('满料延时2', 'IEC_TIMER'); r.idb('推杆1_DB', 'FB_推杆'); r.idb('推杆2_DB', 'FB_推杆');
    r.main([N('整线启停（自锁）', '( "启动按钮" | "分拣数据"."运行" ) "停止按钮" "急停按钮" "自动模式" /"分拣数据"."故障" ="分拣数据"."运行"'), N('滑槽满料检测：遮挡超过 0.8 秒判定堵料', '( "滑槽1满料" TON@"满料延时1"[ PT:=T#800ms ] | "滑槽2满料" TON@"满料延时2"[ PT:=T#800ms ] ) ="分拣数据"."满料停线"', '堵料时暂停皮带，清空后自动恢复。大白话：前面堵车了，后面的先别走。'), N('输送电机与运行指示', '"分拣数据"."运行" { ="运行指示灯" } /"分拣数据"."满料停线" { ="进料辊道电机" } { ="主皮带电机" } ="灯塔_绿灯"'), N('编码器追踪分拣（HSC1）', '"FB_工件追踪"@"追踪_DB"[ 使能:="分拣数据"."运行", 编码器:="HSC1_当前值", 检测光电:="检测位光电", 大箱信号:="高度光电", 金属信号:="金属接近开关", 距离1:=2500, 距离2:=5000, 提前量:=90 ]', '检测位到推杆1为 2500mm，到推杆2为 5000mm。'), N('1 号推杆：大箱', '"FB_推杆"@"推杆1_DB"[ 触发:="追踪_DB"."推1", 前限位:="推杆1_前限位", 后限位:="推杆1_后限位", 复位:="复位按钮", 伸出=>"推杆1_伸出" ]'), N('2 号推杆：金属箱', '"FB_推杆"@"推杆2_DB"[ 触发:="追踪_DB"."推2", 前限位:="推杆2_前限位", 后限位:="推杆2_后限位", 复位:="复位按钮", 伸出=>"推杆2_伸出" ]'), N('分类计数', '{ "追踪_DB"."推1" INC:DInt[ IN_OUT:="分拣数据"."大箱计数" ] } { "追踪_DB"."推2" INC:DInt[ IN_OUT:="分拣数据"."金属计数" ] } "追踪_DB"."直通" INC:DInt[ IN_OUT:="分拣数据"."普通计数" ]'), N('故障汇总与报警', '( "推杆1_DB"."故障" | "推杆2_DB"."故障" ) { ="故障指示灯" } { "Clock_1Hz" ="灯塔_蜂鸣器" } { ="灯塔_红灯" } ="分拣数据"."故障"')]);
  }
};
