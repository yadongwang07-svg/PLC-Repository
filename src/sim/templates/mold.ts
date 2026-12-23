// 注塑机工程：四段温控 PID + 合模/注射/保压/冷却顺序 + 三轴伺服取件机械手 + 视觉剔除
import { N, Tpl } from './base'; import { Conveyor, PhotoEye, Panel, Stack, Hmi, cabinet, fence } from '../parts'; import { Bin, chute } from '../items'; import { stdPanel } from './basic'; import { Molder, Picker, pusher, DEF } from '../mold'; import { M, Mk } from '../gfx';
const Z1 = -2.1;
export const molding: Tpl = {
  id: 'mold', name: '注塑机与取件机械手', cat: '单机设备', lvl: 3, desc: '150 吨注塑机：四段料筒温控、比例阀合模、注射保压、冷却顶出，三轴伺服机械手取件。工艺参数设错，产品真的会缺料、飞边、缩水、变形。', opts: [{ k: 'hot', name: '热机状态开始', t: 'bool', def: false, hint: '料筒已预热到 200 ℃，省去升温等待' }, { k: 'npc', name: '工人数量', t: 'num', def: 3, min: 0, max: 6 }],
  build(w, o) {
    let rb: Picker | null = null; const m = new Molder(w, () => rb); if (o.hot) { m.T = [200, 200, 200, 200]; m.Ts = [200, 200, 200, 200]; } rb = new Picker(w, Z1); w.stat.mold = m; w.stat.rob = rb;
    new Conveyor(w, 1.75, Z1, { len: 5, tag: '成品皮带', cm: '接触器：成品输送皮带', name: 'CV-01', wid: .6, speed: .35, guard: .1 }); new PhotoEye(w, '落料位光电', '机械手放料位有制品=1', [.12, .9, Z1 + .42], [.12, .9, Z1 - .42], { man: false }); new PhotoEye(w, '视觉检测次品', '工业相机：经过的是次品=1', [2, .88, Z1 + .4], [2, .88, Z1 - .4], { only: i => i.kind === 'bad', man: false, post: false }); new PhotoEye(w, '剔除位光电', '剔除气缸前有制品=1', [2.9, .88, Z1 + .42], [2.9, .88, Z1 - .42], { man: false }); pusher(w, '剔除气缸', 2.75, Z1 + .46, .8, .8); chute(w, 2.75, Z1 - .33, .78, .42, 1, .6, [0, -1]); new Bin(w, 2.75, Z1 - 1.85, .9, .9, .3, 'rejected', { color: M.red(), max: 8, good: i => i.kind === 'bad' });
    chute(w, 4.27, Z1, .78, .5, .8, .62, [1, 0]); new Bin(w, 5.6, Z1, 1, 1, .32, 'goodBox', { color: M.green(), max: 12, good: i => i.kind === 'good' }); const mk = new Mk(); mk.box(M.steel(), .05, 1.7, .05, 2, .85, Z1 - .5).box(M.steel(), .05, .05, .55, 2, 1.7, Z1 - .25).box(M.black(), .12, .16, .12, 2, 1.6, Z1).cyl(M.dark(), .04, .06, 2, 1.49, Z1).box(M.navy(), .8, .7, .02, 2, 1.45, Z1 + .5); w.scene.add(mk.build());
    new Panel(w, .75, 1.75, 0, '注塑机操作台', stdPanel); new Stack(w, -2.1, 1.88, .4, '灯塔', { buzz: true }); cabinet(w, 5.6, .5, 0, 3); new Hmi(w, 1.75, 1.75, 0, '注塑工艺监控', () => { const f = (i: number) => m.Ts[i].toFixed(1) + ' ℃'; return [['喷嘴', f(0)], ['前段', f(1)], ['中段', f(2)], ['后段', f(3)], ['模板位置', m.x.toFixed(0) + ' mm'], ['锁模力', m.F.toFixed(0) + ' kN'], ['螺杆位置', m.screw.toFixed(1) + ' mm'], ['模腔压力', m.Pc.toFixed(0) + ' MPa'], ['良品 / 次品', `${w.stat.shotGood || 0} / ${w.stat.shotBad || 0}`], ['上一模', m.last ? DEF[m.last] : (w.stat.shot ? '合格' : '-'), m.last ? '#c62828' : '#2e7d32'], ['周期', m.cyc ? m.cyc.toFixed(1) + ' s' : '-']]; }, { w: .84, h: .58 });
    let ne = 0; w.late.push(() => { for (; ne < w.ev.length; ne++) { const e = w.ev[ne]; if (e.k === 'shot') { const k = e.d ? 'shotBad' : 'shotGood'; w.stat[k] = (w.stat[k] || 0) + 1; } } if (w.ev.length >= 500) { w.ev.splice(0, 250); ne = w.ev.length; } }); fence(w, [[-1.3, Z1 + 1.1], [-1.3, Z1 - 1], [1.6, Z1 - 1]]); w.spot(-.3, 1.5, Math.PI); w.spot(1.75, 2.5, Math.PI); w.spot(5.6, 1.5, Math.PI); w.spot(-2, 1.4, Math.PI); w.grow(-4, 7, -5, 3.4, 5.5); return { lane: 3.9, start: [.1, 3.3, .1], npc: o.npc };
  },
  tips: ['合模最后一段一定要慢，不然几吨重的模具“哐”一声撞坏，修一次好几万。', '保压压力太大会挤出飞边，太小会缩水。', '料没熔化就转螺杆，会把螺杆扭断。'],
  tasks: () => [
    { id: 'heat', title: '料筒四段升温并稳定在 220 ℃', pro: '四路热电偶 AI 经 NORM_X/SCALE_X 换算为 0~400 ℃，用 PID_Compact 在 OB30（100 ms）中闭环，PWM 驱动固态继电器。四段均保持 220±5 ℃ 达 5 s。', plain: '塑料粒子要先化成“热蜂蜜”才能打进模具。PID 就像老厨师看火：离目标远就开大火，快到了就关小火，不会烧过头。', check: c => { const ok = c.w.stat.mold.Ts.every((t: number) => Math.abs(t - 220) <= 5); c.st.t = ok ? (c.st.t || 0) + .01 : 0; return Math.min(1, c.st.t / 5); } },
    { id: 'clamp', title: '安全合模并建立锁模力', pro: '合模分两段：快速 → 距离小于 100 mm 时降为低速（撞击速度需低于 170 mm/s）→ 合模到位后“高压锁模阀”置位，锁模力 ≥ 1000 kN；全程与“安全门关闭”“机械手模外”联锁。', plain: '像关车门：先快后慢，最后轻轻扣上再锁死。门没关好、机械手还在里面，就绝对不能合。', check: c => c.w.stat.crash || c.w.stat.danger ? 0 : Math.min(1, c.w.stat.mold.F / 1000) },
    { id: 'first', title: '打出第一个合格品', pro: '储料 ≥ 115 mm；注射 80~100 MPa；熔体充满后切换保压 50~100 MPa 保持 ≥ 1.8 s；冷却至制品 ≤ 80 ℃ 后开模。', plain: '备够料 → 用力推进去 → 继续压一会儿（不然会凹下去）→ 冷透了再开模（不然会变形）。', check: c => Math.min(1, c.w.stat.shotGood || 0) },
    { id: 'robot', title: '机械手取件并放到皮带', pro: '开模到位后机械手下行、引拔靠近，“顶针顶出”与“吸盘真空到位”握手，真空建立后再后退、上行、横走、翻转、放料。', plain: '机械手先贴上去吸住，再让顶针推出来。没吸住就推，产品会掉到地上。', check: c => c.w.stat.lost ? 0 : Math.min(1, c.w.stat.placed || 0) },
    { id: 'auto', title: '连续生产 5 件良品，零事故', pro: '全自动循环，良品 ≥ 5，撞模、掉件、开门合模均为 0。', plain: '不用人管，自己一直做，五个都合格。', check: c => c.w.stat.crash || c.w.stat.lost || c.w.stat.danger ? 0 : Math.min(1, (c.w.stat.goodBox || 0) / 5) },
    { id: 'door', title: '合模途中开门立即停止', pro: '“安全门关闭”=0 时，合模阀必须在 100 ms 内断开，关门后才允许继续。', plain: '有人开门，机器马上不动，保护人的手。', check: c => { const m = c.w.stat.mold; if (c.st.ok) return 1; if (c.w.stat.danger) return 0; const o = !c.q('安全门关闭'); if (o && !c.st.o && m.v < -20) c.st.a = c.w.t; c.st.o = o; if (!o) c.st.a = 0; if (c.st.a && c.w.t - c.st.a > .6 && Math.abs(m.v) < 1 && !c.q('合模阀')) c.st.ok = 1; return c.st.ok ? 1 : 0; } }],
  know: [['PID 闭环控制', 'PID_Compact 放在循环中断 OB30 中，Output_PWM 驱动固态继电器', 'P 看现在差多少，I 看一直差了多久，D 看变化有多快'], ['V/P 切换', '注射（速度/压力控制）在熔体充满约 98% 时切换为保压', '往瓶里灌水：快满时要改成慢慢加，不然会溅出来'], ['锁模力', '模具投影面积 × 模腔压力 < 锁模力，否则涨模产生飞边', '夹三明治时手劲不够，酱会从边上挤出来'], ['握手信号', '两台设备用“请求/完成”信号互相确认后再动作', '递东西时先问“拿稳了吗？”再松手']],
  ref(r) {
    r.db('工艺参数', '料筒温度:Real := 220.0 // ℃\n锁模力:Real := 1200.0 // kN\n注射压力:Real := 90.0 // MPa\n保压压力:Real := 70.0 // MPa\n保压时间:Time := T#2.5s\n冷却时间:Time := T#5.5s\n储料位置:Real := 125.0 // mm\n转保压位置:Real := 15.3 // mm，螺杆到这里就从注射切换为保压', '修改这里的起始值，再下载，就能看到不同的产品缺陷');
    r.db('联锁', '运行:Bool\n故障:Bool\n温度就绪:Bool\n允许取件:Bool // 主机 → 机械手\n请求顶出:Bool // 机械手 → 主机\n取件完成:Bool // 机械手 → 主机');
    r.fb('FB_温区', 'in 使能:Bool\nin 原始值:Int // 0~27648\nin 设定:Real // ℃\nout 温度:Real\nout 加热:Bool\nout 到温:Bool // ±5 ℃\nst PID:PID_Compact\ntmp 比例:Real', `// 一段料筒：模拟量换算 + PID + PWM 输出
#比例 := NORM_X(MIN := 0, VALUE := #原始值, MAX := 27648);
#温度 := SCALE_X(MIN := 0.0, VALUE := #比例, MAX := 400.0);
#PID.Gain := 5.0; #PID.Ti := 40.0; #PID.Td := 1.5;
#PID(Setpoint := #设定, Input := #温度, Reset := NOT #使能, Mode := 3);
#加热 := #使能 AND #PID.Output_PWM;
#到温 := ABS(#温度 - #设定) < 5.0;`, '单段温控。大白话：量一下多热，离目标远就多通电，近就少通电');
    const zn = ['喷嘴', '前段', '中段', '后段']; for (const z of zn) r.idb(`温区_${z}`, 'FB_温区');
    r.cyclic('温控中断', 100, zn.map(z => `"温区_${z}"(使能 := "联锁".运行 AND "急停按钮", 原始值 := "${z}温度", 设定 := "工艺参数".料筒温度, 加热 => "${z}加热");`).join('\n') + `\n"联锁".温度就绪 := ${zn.map(z => `"温区_${z}".到温`).join(' AND ')};`, '每 100 ms 精确执行一次，PID 计算需要固定的时间间隔');
    r.fb('FB_注塑主机', `in 运行:Bool\nin 复位:Bool\nout 步:Int\nout 故障:Bool\nout 产量:DInt\nst 位置:Real\nst 锁模力:Real\nst 螺杆:Real\nst 冷却完成:Bool\nst 保压定时:TON_TIME\nst 冷却定时:TON_TIME\nst 注射超时:TON_TIME\nst 合模允许:Bool\nst 合模速度:Real // %\nst 压力:Real // MPa`, `// 注塑机主机顺序：合模 → 锁模 → 注射 → 保压 → 冷却+储料 → 开模 → 等取件
#位置 := SCALE_X(MIN := 0.0, VALUE := NORM_X(MIN := 0, VALUE := "模板位置", MAX := 27648), MAX := 600.0);
#锁模力 := SCALE_X(MIN := 0.0, VALUE := NORM_X(MIN := 0, VALUE := "锁模力", MAX := 27648), MAX := 1500.0);
#螺杆 := SCALE_X(MIN := 0.0, VALUE := NORM_X(MIN := 0, VALUE := "螺杆位置", MAX := 27648), MAX := 200.0);
#合模允许 := #运行 AND "安全门关闭" AND "机械手模外" AND "顶针后限位" AND NOT #故障;

IF #复位 THEN #故障 := FALSE; IF #步 > 0 AND #步 < 40 THEN #步 := 0; END_IF; END_IF;
IF "螺杆过载" OR #注射超时.Q THEN #故障 := TRUE; END_IF;

CASE #步 OF
    0:  // 准备：温度到、模具开、备好第一份料
        IF #运行 AND "联锁".温度就绪 AND #螺杆 >= "工艺参数".储料位置 THEN #步 := 10; END_IF;
    10: // 快速合模
        IF #位置 < 150.0 THEN #步 := 20; END_IF;
    20: // 低速合模保护模具
        IF "合模到位" THEN #步 := 30; END_IF;
    30: // 高压锁模
        IF #锁模力 >= "工艺参数".锁模力 THEN #步 := 40; END_IF;
    40: // 注射充填
        IF #螺杆 <= "工艺参数".转保压位置 THEN #步 := 50; END_IF;
    50: // 保压补缩
        IF #保压定时.Q THEN #步 := 60; END_IF;
    60: // 冷却，同时为下一模储料
        IF #冷却定时.Q AND #螺杆 >= "工艺参数".储料位置 THEN #步 := 70; END_IF;
    70: // 泄压后快速开模
        IF #位置 > 450.0 THEN #步 := 80; END_IF;
    80: // 低速开模到位
        IF "开模到位" THEN #步 := 90; END_IF;
    90: // 等机械手取走
        IF "联锁".取件完成 THEN #产量 := #产量 + 1; #步 := 0; END_IF;
END_CASE;

#保压定时(IN := #步 = 50, PT := "工艺参数".保压时间);
#冷却定时(IN := #步 = 60, PT := "工艺参数".冷却时间);
#注射超时(IN := #步 = 40 AND #运行, PT := T#5s);
"联锁".允许取件 := #步 = 90;

// 合模机构输出
"合模阀" := #合模允许 AND (#步 = 10 OR #步 = 20);
"高压锁模阀" := #步 >= 30 AND #步 <= 60;
"开模阀" := #运行 AND (#步 = 70 OR #步 = 80) AND NOT "开模到位";
CASE #步 OF
    10, 70: #合模速度 := 90.0;
    20, 80: #合模速度 := 20.0;
ELSE #合模速度 := 0.0;
END_CASE;
"合模速度给定" := REAL_TO_INT(#合模速度 / 100.0 * 27648.0);

// 注射与塑化输出
CASE #步 OF
    40: #压力 := "工艺参数".注射压力;
    50: #压力 := "工艺参数".保压压力;
ELSE #压力 := 0.0;
END_CASE;
"注射压力给定" := REAL_TO_INT(#压力 / 160.0 * 27648.0);
"注射阀" := "合模到位" AND (#步 = 40 OR #步 = 50);
"储料电机" := #运行 AND "联锁".温度就绪 AND NOT #故障 AND (#步 = 0 OR #步 = 60) AND #螺杆 < "工艺参数".储料位置;
"冷却水阀" := #步 >= 40 AND #步 <= 90;
"顶针顶出" := #步 = 90 AND "开模到位" AND "联锁".请求顶出;`, '注塑机主机顺序控制');
    r.fb('FB_取件机械手', `in 运行:Bool\nin 复位:Bool\ninout 轴X:TO_PositioningAxis\n`.replace('inout', 'io') + `io 轴Y:TO_PositioningAxis\nio 轴Z:TO_PositioningAxis\nout 步:Int\nout 故障:Bool\nst 电源X:MC_Power\nst 电源Y:MC_Power\nst 电源Z:MC_Power\nst 复位X:MC_Reset\nst 复位Y:MC_Reset\nst 复位Z:MC_Reset\nst 回零X:MC_Home\nst 回零Y:MC_Home\nst 回零Z:MC_Home\nst 定位X:MC_MoveAbsolute\nst 定位Y:MC_MoveAbsolute\nst 定位Z:MC_MoveAbsolute\nst 上步:Int := -1\nst 新步:Bool\nst 动X:Bool\nst 动Y:Bool\nst 动Z:Bool\nst 目标X:Real\nst 目标Y:Real\nst 目标Z:Real\nst 吸件超时:TON_TIME\nst 放料延时:TON_TIME\ncon 待机高:Real := 350.0 // 模具上方待命\ncon 取件深:Real := 1400.0\ncon 引拔:Real := 100.0\ncon 放料位:Real := 2100.0\ncon 放料深:Real := 1625.0`, `// 三轴伺服取件：待命 → 下行 → 靠近吸住 → 顶出握手 → 后退 → 上行 → 横走翻转 → 放料
#电源X(Axis := #轴X, Enable := TRUE);
#电源Y(Axis := #轴Y, Enable := TRUE);
#电源Z(Axis := #轴Z, Enable := TRUE);
IF #轴X.StatusBits.Error OR #轴Y.StatusBits.Error OR #轴Z.StatusBits.Error THEN #故障 := TRUE; #步 := 0; END_IF;
IF #吸件超时.Q THEN #故障 := TRUE; END_IF;
IF #复位 THEN #故障 := FALSE; END_IF;
#新步 := #步 <> #上步; #上步 := #步;
IF #新步 THEN #动X := FALSE; #动Y := FALSE; #动Z := FALSE; END_IF;
"联锁".取件完成 := FALSE;

CASE #步 OF
    0:  IF #电源X.Status AND #电源Y.Status AND #电源Z.Status AND NOT #故障 THEN #步 := 1; END_IF;
    1:  // 先后退、再抬高，最后横走回零，避免刮到模具
        IF #回零X.Done THEN #步 := 2; END_IF;
    2:  IF #回零Y.Done THEN #步 := 3; END_IF;
    3:  IF #回零Z.Done THEN #步 := 10; END_IF;
    10: // 模具上方待命
        #目标Y := #待机高; #动Y := NOT #新步;
        IF #定位Y.Done AND #运行 AND "联锁".允许取件 AND "手腕朝模" AND NOT #新步 THEN #步 := 20; END_IF;
    20: // 下行进入开模空间
        #目标Y := #取件深; #动Y := NOT #新步;
        IF #定位Y.Done AND NOT #新步 THEN #步 := 30; END_IF;
    30: // 靠近制品，打开真空
        "吸盘真空阀" := TRUE;
        #目标X := #引拔; #动X := NOT #新步;
        IF #定位X.Done AND NOT #新步 THEN #步 := 40; END_IF;
    40: // 请求顶出，等真空建立
        IF "吸盘真空到位" AND "顶针前限位" THEN #步 := 50; END_IF;
    50: // 带件后退，脱离型芯
        #目标X := 0.0; #动X := NOT #新步;
        IF #定位X.Done AND NOT #新步 THEN #步 := 60; END_IF;
    60: // 上行离开模具
        #目标Y := 0.0; #动Y := NOT #新步;
        "联锁".取件完成 := "机械手模外";
        IF #定位Y.Done AND NOT #新步 THEN #步 := 70; END_IF;
    70: // 横走到皮带上方并翻转
        #目标Z := #放料位; #动Z := NOT #新步; "手腕翻转" := TRUE;
        IF #定位Z.Done AND "手腕朝下" AND NOT "落料位光电" AND NOT #新步 THEN #步 := 80; END_IF;
    80: // 下行到皮带表面
        #目标Y := #放料深; #动Y := NOT #新步;
        IF #定位Y.Done AND NOT #新步 THEN #步 := 90; END_IF;
    90: // 断真空放料
        "吸盘真空阀" := FALSE;
        IF #放料延时.Q THEN #步 := 100; END_IF;
    100: // 抬高后返回
        #目标Y := 0.0; #动Y := NOT #新步;
        IF #定位Y.Done AND NOT #新步 THEN #步 := 110; END_IF;
    110: #目标Z := 0.0; #动Z := NOT #新步; "手腕翻转" := FALSE;
        IF #定位Z.Done AND NOT #新步 THEN #步 := 10; END_IF;
END_CASE;
"联锁".请求顶出 := #步 = 40;
#吸件超时(IN := #步 = 40, PT := T#3s);
#放料延时(IN := #步 = 90, PT := T#300ms);

#复位X(Axis := #轴X, Execute := #复位);
#复位Y(Axis := #轴Y, Execute := #复位);
#复位Z(Axis := #轴Z, Execute := #复位);
#回零X(Axis := #轴X, Execute := #步 = 1 AND NOT #新步, Position := 0.0, Mode := 3);
#回零Y(Axis := #轴Y, Execute := #步 = 2 AND NOT #新步, Position := 0.0, Mode := 3);
#回零Z(Axis := #轴Z, Execute := #步 = 3 AND NOT #新步, Position := 0.0, Mode := 3);
#定位X(Axis := #轴X, Execute := #动X, Position := #目标X, Velocity := 400.0);
#定位Y(Axis := #轴Y, Execute := #动Y, Position := #目标Y, Velocity := 1500.0);
#定位Z(Axis := #轴Z, Execute := #动Z, Position := #目标Z, Velocity := 1600.0);`, '取件机械手顺序控制');
    r.fb('FB_次品剔除', 'in 次品:Bool\nin 到位:Bool\nin 前限位:Bool\nout 剔除:Bool\nst 待剔:Bool\nst 延时:TON_TIME', [N('相机看到次品就记住', '#次品 =S:#待剔'), N('次品走到气缸前，延时 0.1 秒对准中心后推出', '#待剔 #到位 TON@#延时[ PT:=T#100ms ] =S:#剔除'), N('推到头就缩回并忘掉', '#前限位 { =R:#剔除 } =R:#待剔')], '视觉检测 + 气缸剔除');
    r.idb('主机_DB', 'FB_注塑主机'); r.idb('机械手_DB', 'FB_取件机械手'); r.idb('剔除_DB', 'FB_次品剔除');
    r.main([N('启停（自锁）', '( "启动按钮" | "联锁"."运行" ) "停止按钮" "急停按钮" "自动模式" { ="运行指示灯" } ="联锁"."运行"', '停止、急停为常闭接线，正常时为 1。\n大白话：按一下启动，料筒开始加热，温度够了自动开始生产。'), N('注塑主机顺序', '"FB_注塑主机"@"主机_DB"[ 运行:="联锁"."运行", 复位:="复位按钮" ]'), N('取件机械手', '"FB_取件机械手"@"机械手_DB"[ 运行:="联锁"."运行", 复位:="复位按钮", 轴X:="Axis_机械手引拔", 轴Y:="Axis_机械手上下", 轴Z:="Axis_机械手横走" ]'), N('成品皮带：剔除气缸伸出时停带', '"联锁"."运行" "剔除气缸_后限位" ="成品皮带"'), N('次品剔除', '"FB_次品剔除"@"剔除_DB"[ 次品:="视觉检测次品", 到位:="剔除位光电", 前限位:="剔除气缸_前限位", 剔除=>"剔除气缸_伸出" ]'), N('故障与灯塔', '( "主机_DB"."故障" | "机械手_DB"."故障" | /"急停按钮" ) { ="故障指示灯" } { "Clock_1Hz" ="灯塔_蜂鸣器" } { ="灯塔_红灯" } ="联锁"."故障"'), N('绿灯生产，黄灯升温或待机', '"联锁"."运行" { "联锁"."温度就绪" ="灯塔_绿灯" } /"联锁"."温度就绪" ="灯塔_黄灯"')]);
  }
};
