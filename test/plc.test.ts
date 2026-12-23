import { kit } from './kit'; import { newProject, iface, N, bid, Project, Block, newNet, lad } from '../src/plc/model'; import { compile } from '../src/plc/compiler'; import { Cpu } from '../src/plc/runtime'; import { Servo } from '../src/plc/motion'; import { resolve } from '../src/plc/watch';
const mk = (f: (p: Project) => void) => { const p = newProject('t'); f(p); return p; };
const B = (o: Partial<Block>): Block => ({ id: bid(), num: 1, name: 'x', kind: 'FC', ...o } as Block);
export function go(p: Project, prep?: (c: Cpu) => void) { const r = compile(p); if (!r.prog) throw new Error(r.msgs.map(m => `${m.block} N${(m.net ?? -1) + 1} L${m.line ?? ''}: ${m.text}`).join('\n')); const c = new Cpu(); prep?.(c); c.load(p, r.prog); c.run(); return c; }
export default function () {
  const t = kit(); const tag = (p: Project, s: string) => { for (const l of s.trim().split(/\s*;\s*/)) { const [name, type, addr] = l.split(' '); p.tables[0].tags.push({ name, type, addr }); } };
  const ob = (p: Project) => p.blocks[0]; const v = (c: Cpu, e: string) => { const r = resolve(c, e); if (typeof r === 'string') throw new Error(e + ': ' + r); return r.get(); }; const set = (c: Cpu, e: string, x: any) => (resolve(c, e) as any).set(x);
  { // 起保停
    const c = go(mk(p => { tag(p, '启动 Bool %I0.0;停止 Bool %I0.1;电机 Bool %Q0.0'); ob(p).nets = [N('', '( "启动" | "电机" ) "停止" ="电机"')]; }));
    set(c, '"停止"', true); c.scan(.01); t.eq(v(c, '"电机"'), false, '未启动'); set(c, '"启动"', true); c.scan(.01); t.eq(v(c, '"电机"'), true, '启动'); set(c, '"启动"', false); c.scan(.01); t.eq(v(c, '"电机"'), true, '自锁'); set(c, '"停止"', false); c.scan(.01); t.eq(v(c, '"电机"'), false, '停止');
  }
  { // 定时器、计数器、比较、运算、分支、边沿
    const c = go(mk(p => { tag(p, 'a Bool %M10.0;q1 Bool %M10.1;q2 Bool %M10.2;q3 Bool %M10.3;m1 Bool %M11.0;m2 Bool %M11.1;w Int %MW20;r Real %MD24;w2 Int %MW30;ctQ Bool %M10.4;x Bool %M10.5;y Bool %M10.6;rst Bool %M10.7');
      p.blocks.push(B({ kind: 'DB', name: 'T1', num: 1, of: 'IEC_TIMER' }), B({ kind: 'DB', name: 'C1', num: 2, of: 'IEC_COUNTER' }), B({ kind: 'DB', name: 'D', num: 3, std: true, members: [{ name: 'f', type: 'Bool' }, { name: 'n', type: 'Int', start: '7' }, { name: 'arr', type: 'Array[1..5] of Real' }] }));
      ob(p).nets = [N('', '"a" TON@"T1"[ PT:=T#100ms ] ="q1"'), N('', '"a" CTU@"C1"[ PV:=3, R:=( "rst" ), CV=>"w" ] ="ctQ"'), N('', '["w" >= 2 :Int] ="q2"'), N('', 'ADD[ IN1:="w", IN2:=10, IN3:="D".n, OUT=>"w2" ] SCALE_X[ MIN:=0.0, VALUE:=0.5, MAX:=200.0, OUT=>"r" ]'), N('', 'P:"a",%M50.0 { [ "w" == 2 ] =S:"x" } =S:"y"'), N('', '"a" ( /"q1" | "q2" ( "x" | "y" ) ) NOT ="q3"'), N('', 'MOVE[ IN:="r", OUT1=>"D".arr[2] ]')]; }));
    set(c, '"a"', true); for (let i = 0; i < 5; i++) c.scan(.01); t.eq(v(c, '"q1"'), false, 'TON 未到'); t.eq(v(c, '"w"'), 1, 'CTU'); for (let i = 0; i < 8; i++) c.scan(.01); t.eq(v(c, '"q1"'), true, 'TON 到'); t.eq(v(c, '"T1".ET'), 100, 'ET 封顶'); t.eq(v(c, '"y"'), true, 'P 边沿'); t.eq(v(c, '"x"'), false, '分支比较'); t.eq(v(c, '"r"'), 100, 'SCALE_X'); t.eq(v(c, '"w2"'), 18, 'ADD 三输入'); t.eq(v(c, '"D".arr[2]'), 100, 'MOVE 到数组');
  }
  { // SCL + FB 多重实例 + FC + 数组越界 + 类型检查
    const p = mk(p => { p.blocks.push(B({ kind: 'FC', num: 1, name: 'FC_Avg', lang: 'SCL', iface: iface('in a:Array[0..3] of Real\nin n:Int\nout mx:Real\nret Real\ntmp i:Int\ntmp s:Real'), code: `#s := 0; #mx := #a[0];
FOR #i := 0 TO #n - 1 DO
  #s += #a[#i];
  IF #a[#i] > #mx THEN #mx := #a[#i]; END_IF;
END_FOR;
#FC_Avg := #s / #n;` }), B({ kind: 'FB', num: 1, name: 'FB_Seq', lang: 'SCL', iface: iface('in go:Bool\nout step_:Int\nout done:Bool\nst st:Int\nst t:TON_TIME\nst trig:R_TRIG\ncon MAXS:Int := 30'), code: `#trig(CLK := #go);
CASE #st OF
  0: IF #trig.Q THEN #st := 10; END_IF;
  10, 11..19: // 等待
    #t(IN := TRUE, PT := T#50ms);
    IF #t.Q THEN #t(IN := FALSE, PT := T#0s); #st := 20; END_IF;
  20: #st := #MAXS;
  ELSE #done := TRUE;
END_CASE;
#step_ := #st;` }), B({ kind: 'FB', num: 2, name: 'FB_Top', lang: 'SCL', iface: iface('in go:Bool\nst a:"FB_Seq"\nst b:"FB_Seq"\nst c:Int'), code: `#a(go := #go);\n#b(go := #a.done, step_ => #c);` }), B({ kind: 'DB', num: 10, name: 'Top_DB', of: 'FB_Top' }), B({ kind: 'DB', num: 11, name: 'G', members: [{ name: 'v', type: 'Array[0..3] of Real', start: '[1.0, 2.0, 6.0, 3.0]' }, { name: 'avg', type: 'Real' }, { name: 'mx', type: 'Real' }, { name: 'i', type: 'Int' }, { name: 'w', type: 'Word' }, { name: 'd', type: 'DInt' }, { name: 's', type: 'String[20]' }] }));
      ob(p).lang = 'SCL'; ob(p).code = `"Top_DB"(go := TRUE);
"G".avg := "FC_Avg"(a := "G".v, n := 4, mx => "G".mx);
"G".i := REAL_TO_INT(2.5) + 32767; // 溢出回绕
"G".w := SHL(IN := W#16#0001, N := 4) OR 16#000F;
"G".d := LIMIT(MN := 0, IN := "G".i, MX := 100) + 7 / 2;
"G".w.%X15 := TRUE;
"G".s := CONCAT(IN1 := 'ab', IN2 := INT_TO_STRING(5));`; }); const c = go(p);
    c.scan(.01); t.eq(v(c, '"G".avg'), 3, 'FC 平均'); t.eq(v(c, '"G".mx'), 6, 'FC 输出'); t.eq(v(c, '"G".i'), -32767, 'INT 溢出回绕'); t.eq(v(c, '"G".w'), 0x801f, '位运算/片段'); t.eq(v(c, '"G".d'), 3, 'LIMIT+整除'); t.eq(v(c, '"G".s'), 'ab+5', '字符串'); t.eq(v(c, '"Top_DB".a.st'), 10, '多重实例'); for (let i = 0; i < 20; i++) c.scan(.01); t.eq(v(c, '"Top_DB".b.done'), true, '级联完成'); t.eq(v(c, '"Top_DB".c'), 30, '输出回写');
  }
  { // 编译报错
    const er = (code: string) => { const p = mk(p => { ob(p).lang = 'SCL'; ob(p).code = code; ob(p).iface = iface('tmp a:Int\ntmp r:Real\ntmp b:Bool\ntmp arr:Array[0..2] of Int'); }); return compile(p).msgs.filter(m => m.sev === 'error'); };
    t.ok(er('#a := #r;')[0]?.text.includes('REAL_TO_INT'), 'Real→Int 报错提示'); t.ok(er('#a := 5')[0]?.text.includes('；') || er('#a := 5')[0]?.text.includes(';'), '缺分号'); t.eq(er('#a := 1;\n#zz := 2;')[0]?.line, 2, '错误行号'); t.ok(er('#arr[5] := 1;')[0]?.text.includes('超出范围'), '下标常量越界'); t.ok(er('IF #a THEN #b := TRUE; END_IF;')[0]?.text.includes('Bool'), 'IF 非布尔'); t.ok(er('#a = 3;')[0]?.text.includes(':='), '等号误用'); t.eq(er('#r := #a * 2 + 1.5; #b := #a > 3 AND NOT #b;').length, 0, '合法语句');
  }
  { // 死循环看门狗
    const c = go(mk(p => { ob(p).lang = 'SCL'; ob(p).code = 'WHILE TRUE DO ; END_WHILE;'; })); c.scan(.01); t.eq(c.mode, 'STOP', '看门狗停机');
  }
  { // 伺服定位
    const p = mk(p => { p.axes.push({ name: 'Axis_X', servo: 'sx', vmax: 1000, acc: 2000, dec: 2000, swMin: -10, swMax: 1500 }); const f = (n: string, i: number) => p.blocks.push(B({ kind: 'DB', num: i, name: n + '_DB', of: n })); f('MC_Power', 1); f('MC_Home', 2); f('MC_MoveAbsolute', 3); p.blocks.push(B({ kind: 'DB', num: 4, name: 'G', members: [{ name: 'go', type: 'Bool' }, { name: 'pos', type: 'LReal', start: '800.0' }] })); ob(p).nets = [N('', 'MC_Power@"MC_Power_DB"[ Axis:="Axis_X", Enable:=TRUE ]'), N('', 'MC_Home@"MC_Home_DB"[ Axis:="Axis_X", Execute:="MC_Power_DB".Status, Position:=0.0, Mode:=3 ]'), N('', 'MC_MoveAbsolute@"MC_MoveAbsolute_DB"[ Axis:="Axis_X", Execute:="G".go, Position:="G".pos, Velocity:=500.0 ]')]; });
    const s = new Servo('sx', -50, 1600, 1500, 200); const c = go(p, c => c.servos.set('sx', s)); const run = (n: number) => { for (let i = 0; i < n * 100; i++) { c.scan(.01); s.step(.01); } }; run(4); t.eq(v(c, '"Axis_X".StatusBits.HomingDone'), true, '回零完成'); set(c, '"G".go', true); run(1); t.ok(s.vel > 450, '匀速段速度 ' + s.vel); run(2); t.eq(v(c, '"MC_MoveAbsolute_DB".Done'), true, '定位完成'); t.ok(Math.abs(v(c, '"Axis_X".ActualPosition') - 800) < .5, '定位精度 ' + v(c, '"Axis_X".ActualPosition')); set(c, '"G".go', false); run(.1); set(c, '"G".pos', 9999); set(c, '"G".go', true); run(.1); t.eq(v(c, '"MC_MoveAbsolute_DB".Error'), true, '超软限位报错');
  }
  { // 并联短路、空分支报错
    const p = mk(p => { ob(p).nets = [newNet('', lad('%I0.0 { } =%Q0.0')), newNet('', lad('%I0.0 =?'))]; }); t.eq(compile(p).msgs.filter(m => m.sev === 'error').length, 2, '开放分支与缺操作数');
  }
  { // 跳转
    const c = go(mk(p => { ob(p).nets = [N('', '=JMP:L1'.replace('=JMP:L1', '%M100.0 =%M101.0')), N('', '=%M101.1')]; ob(p).nets![0].s.push({ id: 9001, t: 'O', op: 'JMP', a: 'L1' }); ob(p).nets!.push(newNet('', [{ id: 9002, t: 'O', op: 'LABEL', a: 'L1' }, ...lad('=%M101.2')])); })); c.poke('%M100.0', 1); c.scan(.01); t.eq(c.peek('%M101.1'), false, 'JMP 跳过'); t.eq(c.peek('%M101.2'), true, 'LABEL 执行');
  }
  { // 博途 SCL 写法兼容：REGION、嵌套注释、EN/ENO、类型后缀、外设直读
    const c = go(mk(p => { tag(p, 'A Bool %M0.0; I Int %MW4; D DInt %MD8; X Bool %M0.1; Y Bool %M0.2; In Bool %I0.0'); p.blocks.push(B({ kind: 'FC', num: 3, name: 'F', lang: 'SCL', iface: iface('in p:Int\nret Int'), code: 'IF #p < 0 THEN ENO := FALSE; END_IF; #F := #p * 2;' })); ob(p).lang = 'SCL'; ob(p).nets = undefined; ob(p).code = 'REGION 我的 区域 1\n(* a (* b *) c *) "I" := "F"(3);\nEND_REGION 结束\n"D" := MIN_DINT(IN1 := 7, IN2 := LIMIT_DINT(MN := 0, IN := 99, MX := 50));\n"F"(EN := "A", p := -1, ENO => "X");\n"F"(p := 1, ENO => "Y");\nREGION\nEND_REGION;'; }));
    c.scan(.01); t.eq(v(c, '"I"'), 6, 'REGION 内语句执行'); t.eq(v(c, '"D"'), 7, 'MIN_DINT'); t.eq(v(c, '"X"'), false, 'EN=0 时 ENO=0'); t.eq(v(c, '"Y"'), true, 'ENO=1'); set(c, '"A"', true); c.scan(.01); t.eq(v(c, '"X"'), false, '块内 ENO := FALSE');
  }
  return t.done();
}
