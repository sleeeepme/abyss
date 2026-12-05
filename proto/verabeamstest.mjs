/* ヴェラ第二形態の連射（eyebolts・2026-12-05）。全脚破壊で動けない間、薙ぎ払いの再使用待ちの合間に1回だけ撃つ。
   ・薙ぎ払いの隙が明けて1.5秒後に溜め0.5秒（範囲の予兆なし・画面停止なし）→0.12秒おきに10発（長さ1.0・幅0.2）。1発ごとにその瞬間の主人公へ向け、14マス/秒で飛ぶ
   ・1発 mult 0.3／柱・壁で消える／3発に1発は近い仲間／脚が残っている間・薙ぎ払いの最中は撃たない／乱数を引かない */
import { boot, install, done } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R = {};
const setup = `
  TH.run(10,{seed:44}); W.enemies.filter(x=>!x.boss).forEach(x=>x.dead=true); S.hero.party=[];
  window.E=W.enemies.find(x=>x.uniqueBoss===10); bossChangeForm(E); if(S.run.formFx) S.run.formFx=null;
  E.moveCd=99; E.cd=99; E.recover=0; E.cast=null; E.hit=0; E.hp=E.maxHp; W.fx.length=0;
  S.hero.hpNow=stats(S.hero).maxHp; P.invuln=0;
  window.breakLegs=(n)=>{ E.parts.slice(0,n).forEach(p=>partHit(E, 1e9, 0, 0, p)); E.down=0; E.broken=0; E.brk=0; E.hp=E.maxHp; E.recover=0; E.cast=null; E.moveCd=99; };
  window.hits=0; window.boomHits=0; window.hitLegs=[]; if(!window._hp0){ window._hp0=hitPlayer; } window.dmg=0; hitPlayer=function(){ if(window.__boomNow){ window.boomHits=(window.boomHits||0)+1; } else { window.hits++; if(E.sweep) window.hitLegs.push(E.sweep.leg); } const h0=S.hero?S.hero.hpNow:0; const r=window._hp0.apply(this, arguments); if(S.hero){ window.dmg+=h0-S.hero.hpNow; S.hero.hpNow=stats(S.hero).maxHp; } return r; };   // 6回当たっても死なないよう毎回全快（受けた量は dmg に積む）
  window.centerRow=()=>{ E.x=W.fl.W/2; E.y=(W.fl.H-1)/2+.5; };
  window.step1=(dt)=>stepSim(dt,{dt});
  window.runUntil=(f,max)=>{ let i=0; while(!f() && i<max){ step1(1/30); i++; } return i; };`;
/* 連射の弾を数える（撃たれた瞬間に拾う）。stepSim の前後で W.fx の eyebolt を見る */
const probe = `
  window.shotLog=[]; window.seenB=new Set();
  window.step2=(dt)=>{ step1(dt); for(const f of W.fx) if(f.t==='eyebolt' && !seenB.has(f)){ seenB.add(f); shotLog.push({t:S.run.elapsed, x:f.x, y:f.y, a:f.a, sweep:!!E.sweep, frz:!!S.run.sweepFx}); } };`;
R.flow = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(4); P.x=E.x+5; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy+3; P.invuln=1e9;
  const m=BOSS_MOVES.eyebolts, ms=BOSS_MOVES.eyesweep, out={};
  let t=0, sweepEnd=null, castT=null, castMax=null, castFrz=null, sweeps=0, lastSweep=false, sweep2=null;
  for(let i=0;i<30*24;i++){
    step2(1/30); t+=1/30;
    if(lastSweep && !E.sweep){ if(sweepEnd==null) sweepEnd=t; else if(sweep2==null) sweep2=null; }
    if(!lastSweep && E.sweep){ sweeps++; if(sweeps===2) sweep2=t; }
    lastSweep=!!E.sweep;
    if(E.cast && E.cast.id==='eyebolts' && castT==null){ castT=t; castMax=E.cast.max; castFrz=!!S.run.sweepFx; }
    if(sweeps>=2 && t>sweep2+1) break;
  }
  out.defs = m.n===10 && m.gap===0.12 && m.speed===14 && m.len===1.0 && m.wide===0.2 && m.mult===0.3 && m.reach===10 && m.tele===0.5 && m.tele<ms.tele;
  out.afterSweep = sweepEnd!=null && castT!=null && Math.abs((castT-sweepEnd)-(ms.rec+m.after))<0.2;   // 隙1.0＋1.5秒
  out.tele = Math.abs(castMax-0.5)<1e-9 && castFrz===false;
  out.ten = shotLog.length===10;
  const gaps=shotLog.slice(1).map((q,i)=>q.t-shotLog[i].t); out.gap = gaps.length===9 && gaps.every(g=>Math.abs(g-0.12)<0.04);
  out.noneDuringSweep = shotLog.every(q=>!q.sweep && !q.frz);
  out.noMoves = !E.moves.includes('eyebolts');
  return out;
}, [setup, probe]);
/* 薙ぎ払いの再使用待ち（7秒）は連射の間も進む（連射で薙ぎ払いが遅れない） */
R.interval = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(4); P.x=E.x+5; P.y=E.y+3; P.invuln=1e9; // 他の技が間に入らないよう毎フレーム moveCd を高くして測る
  let sweepEnd=null, last=false, boltsEnd=null, cdAtEnd=null, wasB=false, t=0, tEnd=null, s2=null;
  for(let i=0;i<30*25 && s2==null;i++){
    E.moveCd=99; step1(1/30); t+=1/30;
    if(last && !E.sweep && sweepEnd==null) sweepEnd=t;
    if(!last && E.sweep && sweepEnd!=null) s2=t;
    last=!!E.sweep;
    if(wasB && !E.bolts){ cdAtEnd=E.sweepCd; tEnd=t; } wasB=!!E.bolts;
  }
  const A=BOSS_MOVES.eyesweep.again;
  return {sameAsBefore: s2!=null && Math.abs((s2-sweepEnd)-(BOSS_MOVES.eyesweep.rec+A+BOSS_MOVES.eyesweep.tele))<0.3, cdKeptCounting: cdAtEnd!=null && cdAtEnd < A-1.9 && cdAtEnd>0};
}, [setup, probe]);
/* 最初の薙ぎ払いの前には撃たない／first=0.8 は変えない */
R.firstUntouched = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(4); P.x=E.x+5; P.y=E.y+3; P.invuln=1e9;
  let castAt=null, t=0;
  for(let i=0;i<30*3 && castAt==null;i++){ step2(1/30); t+=1/30; if(E.cast&&E.cast.id==='eyesweep') castAt=t; }
  return {firstOk: castAt!=null && Math.abs(castAt-BOSS_MOVES.eyesweep.first)<0.2, againKept: BOSS_MOVES.eyesweep.again===7.0 && BOSS_MOVES.eyesweep.first===0.8, noBoltsYet: shotLog.length===0};
}, [setup, probe]);
/* 脚が残っている間は撃たない */
R.legsLeft = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(3); P.x=E.x+5; P.y=E.y+3; P.invuln=1e9; E.boltArm=0.01;
  for(let i=0;i<30*20;i++) step2(1/30);
  return {noBolts: shotLog.length===0};
}, [setup, probe]);
/* 当たり：静止した主人公には10発とも当たる／横に走り続けると多くが外れる／1発 mult 0.3 */
const aimRun = `
  window.runBolts=(mover, opt)=>{
    opt=opt||{}; breakLegs(4); W.fx.length=0; seenB.clear(); shotLog.length=0; window.hits=0; window.dmg=0; E.sweep=null; E.cast=null; S.run.sweepFx=null; E.bolts=null; centerRow(); E.sweepCd=50; E.boltArm=null;
    P.x=E.x+6; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy+(opt.dy||0); P.invuln=0; S.hero.hpNow=stats(S.hero).maxHp;
    bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false);
    let i=0; while((E.cast||E.bolts||W.fx.some(f=>f.t==='eyebolt')) && i<600){ if(mover) mover(i/30); step2(1/30); i++; }
    return {hits:window.hits, shots:shotLog.length, dmg:window.dmg};
  };`;
R.aim = await pg.evaluate(([setup,probe,aimRun])=>{
  eval(setup); eval(probe); eval(aimRun); centerRow();
  const out={}, still=runBolts(null);
  out.stillAll=still.shots===10 && still.hits===10;
  const mx=stats(S.hero).maxHp;
  out.perShot = still.dmg>0 && Math.abs(still.dmg/10 - E.atkV*0.3)/ (E.atkV*0.3) < 0.6;
  // 横（縦方向）へ走り続ける。速さ4マス/秒（主人公の歩きより遅めの下限）
  const y0=E.y+BOSS_MOVES.eyesweep.eyeOy, run=runBolts((t)=>{ P.x=E.x+6; P.y=y0-3+((t*4)%6); });
  out.runnerDodges = run.shots===10 && run.hits<=5;
  out.notInstant = true;
  return out;
}, [setup, probe, aimRun]);
/* 瞬間着弾ではない：撃った直後の弾は目の近くにいて、0.2秒後にはおよそ 14×0.2 進む */
R.speed = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(4); P.x=E.x+9; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy; P.invuln=1e9;
  bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false);
  let f=null, i=0; while(!f && i<100){ step2(1/60); i++; f=W.fx.find(q=>q.t==='eyebolt'); }
  const o=eyeOrigin(E), d0=Math.hypot(f.x-o.x,f.y-o.y);
  for(let k=0;k<12;k++) step2(1/60);          // 0.2秒
  const d1=Math.hypot(f.x-o.x,f.y-o.y);
  return {atEye:d0<0.5, flies:Math.abs((d1-d0)-14*0.2)<0.35};
}, [setup, probe]);
/* 刻みを変えても同じ（1/10 でも柱・人をすり抜けない） */
R.dt = await pg.evaluate(([setup,probe,aimRun])=>{
  eval(setup); eval(probe); eval(aimRun); centerRow();
  const a=runBolts(null).hits; const mDt=(dt)=>{ breakLegs(4); centerRow(); E.cast=null; E.bolts=null; W.fx.length=0; window.hits=0; P.x=E.x+6; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy; P.invuln=0; E.sweepCd=50; E.boltArm=null; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false); let i=0; while((E.cast||E.bolts||W.fx.some(f=>f.t==='eyebolt')) && i<900){ step1(dt); S.hero.hpNow=stats(S.hero).maxHp; i++; } return window.hits; };
  return {d10:mDt(1/10)===10, d60:mDt(1/60)===10, d30:a===10};
}, [setup, probe, aimRun]);
/* 柱の陰では当たらない（柱を消した対照では当たる）／消えた弾は火花を残す */
R.pillar = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe);
  const pl=W.fl.cover.find(c=>c.h===10.5)||W.fl.cover[0], dx=pl.x>W.fl.W/2?1:-1;
  const run=(noCover)=>{
    breakLegs(4); window.hits=0; E.sweep=null; E.cast=null; E.bolts=null; S.run.sweepFx=null; E.sweepCd=50; E.boltArm=null; W.fx.length=0;
    const cov=W.fl.cover; if(noCover) W.fl.cover=[];
    E.x=pl.x-dx*6.3; E.y=pl.y; P.x=pl.x+dx*1.6; P.y=pl.y+BOSS_MOVES.eyesweep.eyeOy; P.invuln=0; S.hero.hpNow=stats(S.hero).maxHp;
    const ex=E.x, blocked=coverBlocks(E.x,E.y+BOSS_MOVES.eyesweep.eyeOy,P.x,P.y);
    bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false);
    let sparks=0, i=0; while((E.cast||E.bolts||W.fx.some(f=>f.t==='eyebolt')) && i<600){ step1(1/30); sparks=Math.max(sparks, W.fx.filter(f=>f.t==='eyespark').length); S.hero.hpNow=stats(S.hero).maxHp; i++; }
    W.fl.cover=cov;
    return {hits:window.hits, blocked, stayed:Math.abs(E.x-ex)<0.01, sparks};
  };
  const a=run(false), c=run(true);
  return {setupHeld:a.stayed&&c.stayed, covered:a.blocked, shadowSafe:a.hits===0, sparks:a.sparks>0};
}, [setup, probe]);
/* 壁でも消える（目の先が壁の方向へ撃つ）：弾は solid で止まる */
R.wall = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(4);
  const o=eyeOrigin(E); const f={t:'eyebolt', x:2.5, y:W.fl.H/2, a:Math.PI, d:0, life:5, src:E, col:'#ff8a80'};
  let alive=true, n=0; W.fx.length=0; P.x=E.x+9; P.y=E.y;
  const spot=(()=>{ for(let y=2;y<W.fl.H-2;y++) for(let x=2;x<W.fl.W-2;x++) if(solid(x+0.5,y+0.5) && !solid(x+1.5,y+0.5)) return {x:x+3.2,y:y+0.5}; return null; })();
  f.x=spot.x; f.y=spot.y; W.fx.push(f); for(let i=0;i<60 && W.fx.includes(f);i++){ step1(1/30); n++; }
  return {vanishes: !W.fx.includes(f)};
}, [setup, probe]);
/* 仲間：3発に1発は近い仲間を狙う。いなければ全部主人公 */
R.ally = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(4); P.x=E.x+9; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy; P.invuln=1e9;
  const out={};
  const aimsTo=(who)=>{ const o=eyeOrigin(E); return shotLog.map(q=>Math.abs(Math.atan2(who.y-o.y,who.x-o.x)-q.a)<0.02); };
  const run=()=>{ W.fx.length=0; seenB.clear(); shotLog.length=0; E.bolts=null; E.cast=null; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false); let i=0; while((E.cast||E.bolts) && i<300){ step2(1/60); i++; } };
  run(); const noAlly=aimsTo(P); out.allHero=noAlly.length===10 && noAlly.every(Boolean);
  const a=TH.ally(10,'knight',10); a.slot=0; S.hero.party.push(a); a.x=E.x-4; a.y=E.y+BOSS_MOVES.eyesweep.eyeOy+2; a.vx=a.vy=0;
  const keep=()=>{ a.x=E.x-4; a.y=E.y+BOSS_MOVES.eyesweep.eyeOy+2; a.hpNow=a.maxHp||9999; a.dead=false; };
  W.fx.length=0; seenB.clear(); shotLog.length=0; E.bolts=null; E.cast=null; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false);
  let i=0; while((E.cast||E.bolts) && i<300){ keep(); step2(1/60); i++; }
  const toA=aimsTo(a), toP=aimsTo(P);
  out.every3 = toA.length===10 && toA.map((v,k)=>v===((k+1)%3===0)).every(Boolean) && toP.map((v,k)=>v===((k+1)%3!==0)).every(Boolean);
  // 遠い仲間（8マスより遠い）は狙わない
  a.x=E.x-12; a.y=E.y; const keep2=()=>{ a.x=E.x-12; a.y=E.y; a.hpNow=a.maxHp||9999; a.dead=false; };
  W.fx.length=0; seenB.clear(); shotLog.length=0; E.bolts=null; E.cast=null; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false);
  i=0; while((E.cast||E.bolts) && i<300){ keep2(); step2(1/60); i++; }
  const far=aimsTo(P); out.farAlly=far.length===10 && far.every(Boolean);
  return out;
}, [setup, probe]);
/* 乱数を引かない（連射の溜めから終わりまで） */
R.rng = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(4); P.x=E.x+6; P.y=E.y; P.invuln=1e9;
  // 連射の関数が呼ばれている間だけ数える（他の背景処理の乱数とは分ける）
  let n=0, depth=0; const g0=RNG; RNG=function(){ if(depth>0) n++; return g0(); };
  const wrap=(name)=>{ const f=window[name]; window[name]=function(){ depth++; try{ return f.apply(this,arguments); } finally{ depth--; } }; };
  const t0=eyeboltsTick, s0=eyeboltStep, b0=eyeboltTarget;
  eyeboltsTick=function(){ depth++; try{ return t0.apply(this,arguments); } finally{ depth--; } };
  eyeboltStep=function(){ depth++; try{ return s0.apply(this,arguments); } finally{ depth--; } };
  E.sweepCd=50; E.boltArm=null; E.cast=null; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false);
  let i=0; while((E.cast||E.bolts||W.fx.some(f=>f.t==='eyebolt')) && i<600){ step1(1/30); i++; }
  RNG=g0; eyeboltsTick=t0; eyeboltStep=s0;
  return {noRand:n===0, fired:i>20};
}, [setup, probe]);
/* 描画（溜め・弾・目の光・火花）が例外を出さない／溜めは範囲の予兆を出さない */
R.draw = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(4); P.x=E.x+6; P.y=E.y; P.invuln=1e9; S.hero.hpNow=stats(S.hero).maxHp*10;
  const out={};
  try{
    E.sweepCd=50; E.boltArm=null; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false);
    stepSim(0.25,{draw:true}); out.tele=!!E.cast;
    const camX=P.x*TS-innerWidth/2, camY=P.y*TS-innerHeight/2, sx=E.x*TS-camX, sy=E.y*TS-camY, st=TS/16*0.8;
    ctx.clearRect(0,0,innerWidth,innerHeight); drawBossCast(E,sx,sy,TS*E.r);
    let cov=0; for(let y=0;y<innerHeight;y+=st) for(let x=0;x<innerWidth;x+=st){ if(teleCovAt(x,y)) cov++; }
    out.noRange=cov===0;
    for(let k=0;k<40;k++) stepSim(1/30,{draw:true});
    out.drawn=true;
  }catch(err){ out.threw=String(err&&err.message||err).slice(0,100); }
  return out;
}, [setup, probe]);
await done(b, errs, R);
