/* ヴェラ第二形態の新しい技（2026-11-30）：横走り・礫の檻・脚踏み。
   ・横走り：予兆の帯が出る／本当に走る／柱にぶつかると止まって1.5秒よろける（技を溜めない・動かない）／帯の外にいれば当たらない
   ・礫の檻：8つの岩・空きは1か所で、ヴェラと反対側／岩は壁になって時間で消える／空きから出れば当たらない
   ・脚踏み：予兆が出て、離れれば当たらない。第一形態はどれも使わない */
import { boot, install, done } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R = {};
const setup = `
  TH.run(10,{seed:44}); W.enemies.filter(x=>!x.boss).forEach(x=>x.dead=true); S.hero.party=[]; TH.immortal();
  window.E=W.enemies.find(x=>x.uniqueBoss===10); bossChangeForm(E); if(S.run.formFx) S.run.formFx=null;
  E.moveCd=99; E.cd=99; E.recover=0; E.cast=null; E.hit=0; W.fx.length=0; S.hero.hpNow=stats(S.hero).maxHp; P.invuln=0;`;
R.roster = await pg.evaluate(()=>{
  TH.run(10,{seed:44}); const e=W.enemies.find(x=>x.uniqueBoss===10); const f1=e.moves.slice();
  bossChangeForm(e); const f2=e.moves.slice();
  return {form1Clean: !f1.includes('scuttle')&&!f1.includes('cage')&&!f1.includes('stomp'), form2Has: f2.includes('scuttle')&&f2.includes('cage')&&f2.includes('stomp')};
});
R.scuttle = await pg.evaluate((setup)=>{
  eval(setup);
  // 柱のない行（広間の真ん中の高さ）で、主人公の高さに合わせて走る
  const c0=W.fl.cover, cy=(W.fl.H-1)/2+.5; E.x=W.fl.W/2; E.y=cy;
  P.x=E.x+7; P.y=cy+0.3;
  bossBeginCast(E,'scuttle',{x:P.x,y:P.y}, false);
  const c=E.cast, drawn=!!(c && c.lane!=null && Number.isFinite(c.x1)), hitsTele=bossMoveHits(E,c,P.x,P.y,P.r), safeTele=!bossMoveHits(E,c,P.x,P.y+4,P.r);
  const x0=E.x; let steps=0;
  while(E.cast && steps<120){ stepSim(1/30); steps++; }
  const hpAfter=S.hero.hpNow, started=!!E.scut||E.x!==x0;
  for(let i=0;i<150 && E.scut;i++) stepSim(1/30);
  const moved=Math.abs(E.x-x0);
  return {drawn, hitsTele, safeTele, startedRunning:started, ranFar:moved>6, tookHit:hpAfter<stats(S.hero).maxHp, noPillarNoStumble: !(E.recover>1.2)};
}, setup);
R.scuttleDodge = await pg.evaluate((setup)=>{
  eval(setup); const cy=(W.fl.H-1)/2+.5; E.x=W.fl.W/2; E.y=cy; P.x=E.x+7; P.y=cy;
  bossBeginCast(E,'scuttle',{x:P.x,y:P.y}, false);
  const lane=E.cast.lane; let hp0=S.hero.hpNow;
  P.y=lane+4;                                  // 帯の外へ
  for(let i=0;i<200 && (E.cast||E.scut);i++){ P.y=lane+4; stepSim(1/30); }
  return {dodged: S.hero.hpNow>=hp0};
}, setup);
R.scuttlePillar = await pg.evaluate((setup)=>{
  eval(setup);
  const p=W.fl.cover.find(c=>c.h===10.5)||W.fl.cover[0];
  const dirx=p.x>W.fl.W/2?1:-1;
  E.x=p.x-dirx*9; E.y=p.y; P.x=E.x+dirx*5; P.y=E.y;   // 柱の手前に主人公、その先に柱
  bossBeginCast(E,'scuttle',{x:P.x,y:P.y}, false);
  P.y=E.y+9;   // 主人公は帯の外へ（殴られてよろけると走りが続かない）
  const c=E.cast, planned=c.pillar, stopsShort=Math.abs(c.x1-p.x)>3 && Math.abs(c.x1-p.x)<7;
  for(let i=0;i<60 && E.cast;i++) stepSim(1/30);
  let t=0, xStop=null;
  while(E.scut && t<300){ stepSim(1/30); t++; }
  const stopped=!E.scut, x1=E.x, rec=E.recover, y0=E.y;
  // よろけている間は動かず技を溜めない
  let moved=0, casted=false; E.moveCd=0;
  for(let i=0;i<30;i++){ const xb=E.x; stepSim(1/30); moved+=Math.abs(E.x-xb); if(E.cast) casted=true; }
  // 柱の陰：柱の向こう側に立っていれば当たらない
  return {planned, stopsShort, stopped, stumble: rec>1.2 && rec<=1.5+0.05, frozen: moved<0.01 && !casted, stoppedBeforePillar: Math.abs(x1-p.x)>3.5};
}, setup);
R.cage = await pg.evaluate((setup)=>{
  eval(setup); let allOk=true, gapAway=true, one=true; const m=BOSS_MOVES.cage;
  for(let k=0;k<30;k++){
    eval(setup); E.x=W.fl.W/2+(k%5-2)*3; E.y=(W.fl.H-1)/2+.5+((k%3)-1)*3; P.x=E.x+6-(k%4); P.y=E.y+(k%3)-1;
    bossBeginCast(E,'cage',{x:P.x,y:P.y}, false); const c=E.cast;
    const toV=Math.atan2(E.y-c.cy, E.x-c.cx), d=Math.abs(((c.gap-toV+Math.PI*3)%(Math.PI*2))-Math.PI);
    if(c.spots.length!==m.n) allOk=false;
    if(d < Math.PI/2) gapAway=false;          // 空きの向きが、ヴェラの向きから90度以上離れている
    // 輪の隙間は空きの1か所だけ：隣り合う落下点どうしの角度差
    const ang=c.spots.map(sp=>Math.atan2(sp.y-c.cy, sp.x-c.cx)); const all=[c.gap, ...ang].map(a=>((a%(Math.PI*2))+Math.PI*2)%(Math.PI*2)).sort((x,y)=>x-y);
    let big=0; for(let i=0;i<all.length;i++){ const nx=all[(i+1)%all.length], df=((nx-all[i])+Math.PI*2)%(Math.PI*2); if(df>Math.PI*2/(m.n+1)*1.5) big++; }
    if(big!==1 && big!==0) one=false;
  }
  return {eightRocks:allOk, gapAwayFromVera:gapAway, oneGap:one};
}, setup);
R.cageRocks = await pg.evaluate((setup)=>{
  eval(setup); const cy=(W.fl.H-1)/2+.5; E.x=W.fl.W/2-6; E.y=cy; P.x=E.x+9; P.y=cy; W.rubble=[];
  bossBeginCast(E,'cage',{x:P.x,y:P.y}, false); const c=E.cast, teleShown=!!(c.spots&&c.spots.length===8&&bossMoveHits(E,c,P.x,P.y,P.r));
  const hp0=S.hero.hpNow, cx=c.cx, cyy=c.cy;
  for(let i=0;i<200 && E.cast;i++) stepSim(1/30);
  const n=(W.rubble||[]).filter(b=>b.cage).length, wall=rubbleAt(c.cx+Math.cos(c.gap+Math.PI)*2.2, c.cy+Math.sin(c.gap+Math.PI)*2.2, 0.1)!=null, gapOpen=rubbleAt(c.cx+Math.cos(c.gap)*2.2, c.cy+Math.sin(c.gap)*2.2, 0.35)==null;
  // 中にいて空きから出る：棘が出る前に抜ける
  return {teleShown, rocksStay:n>=14, wall, gapOpen};
}, setup);
R.cageGapSafe = await pg.evaluate((setup)=>{
  eval(setup); const cy=(W.fl.H-1)/2+.5; E.x=W.fl.W/2-6; E.y=cy; P.x=E.x+9; P.y=cy; W.rubble=[];
  bossBeginCast(E,'cage',{x:P.x,y:P.y}, false); const c=E.cast; const ux=Math.cos(c.gap), uy=Math.sin(c.gap);
  S.hero.hpNow=stats(S.hero).maxHp; P.invuln=0; const hp0=S.hero.hpNow;
  // 溜めのうちに空きの外（輪の外 4.2 マス）へ歩いて出る
  for(let i=0;i<200 && (E.cast||(W.cageSp&&W.cageSp.length));i++){
    const T=Math.hypot(P.x-c.cx,P.y-c.cy)<1.9?{x:c.cx+ux*2.2,y:c.cy+uy*2.2}:{x:c.cx+ux*4.2,y:c.cy+uy*4.2};
    const dx=T.x-P.x, dy=T.y-P.y, d=Math.hypot(dx,dy)||1; stickDx=dx/d; stickDy=dy/d; stepSim(1/30); }
  stickDx=stickDy=0;
  const out=Math.hypot(P.x-c.cx,P.y-c.cy), lostEsc=hp0-S.hero.hpNow;   // 床の毒などの微小な削りは数える（檻の被害とは桁が違う）
  // 同じ檻の中に居座ると棘に当たる
  eval(setup); E.x=W.fl.W/2-6; E.y=cy; P.x=E.x+9; P.y=cy; W.rubble=[]; W.cageSp=[];
  bossBeginCast(E,'cage',{x:P.x,y:P.y}, false); const h1=S.hero.hpNow, mx=stats(S.hero).maxHp;
  for(let i=0;i<200 && (E.cast||(W.cageSp&&W.cageSp.length));i++) stepSim(1/30);
  const lostStay=h1-S.hero.hpNow;
  return {escapedUnhurt: out>2.6 && lostEsc<lostStay*0.4, stayHurt: lostStay>0};
}, setup);
R.cageFades = await pg.evaluate((setup)=>{
  eval(setup); const cy=(W.fl.H-1)/2+.5; E.x=W.fl.W/2-6; E.y=cy; P.x=E.x+9; P.y=cy; W.rubble=[];
  bossBeginCast(E,'cage',{x:P.x,y:P.y}, false);
  for(let i=0;i<60 && E.cast;i++) stepSim(1/30);
  const n0=W.rubble.filter(b=>b.cage).length;
  for(let i=0;i<30*BOSS_MOVES.cage.life+10;i++) stepSim(1/30);
  return {had:n0>=14, gone:W.rubble.filter(b=>b.cage).length===0};
}, setup);
R.stomp = await pg.evaluate((setup)=>{
  eval(setup); const cy=(W.fl.H-1)/2+.5, m=BOSS_MOVES.stomp;
  // 予兆：4回（手前左→手前右→奥左→奥右）、最後は体の周り全体。壊れた脚は飛ばす
  E.x=W.fl.W/2; E.y=cy; P.x=E.x+30; P.y=E.y;   // 遠く
  bossBeginCast(E,'stomp',{x:E.x+2,y:E.y}, false);
  const st=E.cast.stages, order=st.slice(0,3).map(s=>{ const p=E.parts.find(q=>Math.abs(E.x+q.ox-s.x)<1e-6&&Math.abs(E.y+q.oy-s.y)<1e-6); return p&&p.id; }).join();
  const four=st.length===4 && st[3].big && st[3].r>=2.6 && Math.abs(st[0].r-1.6)<1e-6;
  const firstShort=st[0].T<=0.6, firstVisibleAtStart=stompVisible(E,E.cast).length===1;
  // 壊れた脚は踏まない／激昂後は6回
  eval(setup); E.x=W.fl.W/2; E.y=cy; P.x=E.x+30; E.parts[0].broken=true;
  bossBeginCast(E,'stomp',{x:E.x+2,y:E.y}, false); const skipBroken=!E.cast.stages.some(s=>Math.abs(E.x+E.parts[0].ox-s.x)<1e-6&&Math.abs(E.y+E.parts[0].oy-s.y)<1e-6);
  eval(setup); E.x=W.fl.W/2; E.y=cy; P.x=E.x+30; E.rage=true; bossBeginCast(E,'stomp',{x:E.x+2,y:E.y}, false); const rage6=E.cast.stages.length===6;
  // 1回目の脚の足元に立っていると、1回目で当たる／最後の大きな踏み込みは体の周り
  const hitAt=(dx,dy,until)=>{ eval(setup); E.x=W.fl.W/2; E.y=cy; P.x=E.x+30; P.y=E.y;
    bossBeginCast(E,'stomp',{x:E.x+2,y:E.y}, false); const s0=E.cast.stages[0], sl=E.cast.stages[3]; P.x=dx(s0,sl); P.y=dy(s0,sl); const h0=S.hero.hpNow; let n=0;
    while(E.cast && n<until){ stepSim(1/30); n++; } return S.hero.hpNow<h0; };
  const leg1Hit=hitAt(s0=>s0.x, s0=>s0.y+0.5, 22);                           // 0.55秒＋余裕で1回目
  const farSafe=!hitAt(()=>W.fl.W/2+30, ()=>cy, 200);
  const bigHit=hitAt((s0,sl)=>sl.x+2.3, (s0,sl)=>sl.y+0.0, 200);              // 体の周り 2.6 の中
  // 1回目の脚から離れて、次に踏む脚のほうへ寄らなければ当たらない（逆側へ回る）
  const otherSide=!hitAt((s0,sl)=>s0.x+(s0.x<sl.x?-3.5:3.5), (s0,sl)=>s0.y+2.4, 22);
  return {order:order==='SW,SE,NW', four, firstShort, firstVisibleAtStart, skipBroken, rage6, leg1Hit, farSafe, bigHit, otherSide};
}, setup);
R.legDown = await pg.evaluate(()=>BOSS_PARTS.legs.down<=2.0+1e-9);
await done(b, errs, R);
