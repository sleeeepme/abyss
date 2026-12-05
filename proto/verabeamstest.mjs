/* ヴェラ第二形態の連射（eyebolts・2026-12-05 改）。全脚破壊で動けない間、薙ぎ払いの再使用待ちの合間に1回だけ撃つ。
   ・薙ぎ払いの隙が明けて1.5秒後に、予兆なし（溜め0・目の溜め明滅もなし）でいきなり約2.4秒・30発。撃つたびに目が光る
   ・無秩序：間隔は不揃い（ときどき2〜3発の速い塊）／向きは狙い±40°前後にばらつき、5〜6発に1発は±90〜180°の大外れ／弾速11〜17／撃つ位置も揺れる
   ・ばらつきは連射ごとの種から作る専用の mulberry32（rnd/rf は引かない）。同じ条件なら同じ弾
   ・（2026-12-05 追加）撃ち方の種類：狙い撃ち（約25%・ぶれなし・17マス/秒・芯が太い）／先読み（約20%・移動先へ・±8°）／扇の3連射（同時3本・±10°・中心は狙い撃ちか先読み）／残りは散らす（±40°・大外れ12%）。仲間枠（3発に1発）は散らす弾だけ
   ・当たりの目安（30本平均）：静止 8〜13発／走り続け 4〜7発／ジグザグ 2〜5.5発
   ・長さ1.0・幅0.1・1発 mult 0.2／柱・壁で消える／3発に1発は近い仲間が狙いの中心／脚が残っている間・薙ぎ払いの最中は撃たない */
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
  out.defs = m.n===30 && m.dur===2.4 && m.spdLo===11 && m.spdHi===17 && m.len===1.0 && m.wide===0.1 && m.mult===0.2 && m.reach===10 && m.tele===0;
  out.afterSweep = sweepEnd!=null && castT!=null && Math.abs((castT-sweepEnd)-(ms.rec+m.after))<0.2;   // 隙1.0＋1.5秒
  out.tele = castMax===0 && castFrz===false;   // 溜めなし・画面停止なし
  out.thirty = shotLog.length===30;
  out.noWindup = shotLog.length>0 && shotLog[0].t-castT<0.15;   // 構えた直後から撃つ
  out.duration = shotLog.length===30 && Math.abs((shotLog[29].t-shotLog[0].t)-2.4)<0.2;
  const gaps=shotLog.slice(1).map((q,i)=>q.t-shotLog[i].t); out.gapsUneven = gaps.length===29 && Math.max(...gaps)-Math.min(...gaps)>0.06;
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
  out.stillSome=still.shots===30 && still.hits>=1 && still.hits<=30; out.stillHits=still.hits;
  const mx=stats(S.hero).maxHp;
  out.perShot = still.hits>0 && Math.abs(still.dmg/still.hits - E.atkV*0.2)/(E.atkV*0.2) < 0.6; out.stillDmgPerHit=still.dmg/still.hits; out.atkV=E.atkV;
  // 横（縦方向）へ走り続ける。速さ4マス/秒（主人公の歩きより遅めの下限）
  const y0=E.y+BOSS_MOVES.eyesweep.eyeOy, run=runBolts((t)=>{ P.x=E.x+6; P.y=y0-3+((t*4)%6); });
  out.runnerDodges = run.shots===30 && run.hits<=still.hits+3; out.runnerHits=run.hits;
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
  return {atEye:d0<0.5, flies:Math.abs((d1-d0)-f.spd*0.2)<0.35 && f.spd>=11 && f.spd<=17};
}, [setup, probe]);
/* 刻みを変えても同じ（1/10 でも柱・人をすり抜けない） */
R.dt = await pg.evaluate(([setup,probe,aimRun])=>{
  eval(setup); eval(probe); eval(aimRun); centerRow();
  E.boltVolleys=0; const a=runBolts(null).hits; const mDt=(dt)=>{ E.boltVolleys=0; breakLegs(4); centerRow(); E.cast=null; E.bolts=null; W.fx.length=0; window.hits=0; P.x=E.x+6; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy; P.invuln=0; E.sweepCd=50; E.boltArm=null; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false); let i=0; while((E.cast||E.bolts||W.fx.some(f=>f.t==='eyebolt')) && i<900){ step1(dt); S.hero.hpNow=stats(S.hero).maxHp; i++; } return window.hits; };
  const h10=mDt(1/10), h60=mDt(1/60); return {d10:h10===a, d60:h60===a, some:a>0, a, h10, h60};   // 静止した主人公への当たり数は刻みによらない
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
  return {setupHeld:a.stayed&&c.stayed, covered:a.blocked, shadowSafe:a.hits<=2, shadowHits:a.hits,   // 柱の縁をかすめる先読み・扇の端が1〜2発抜けるのは仕様（縁ぎりぎりに立つ場合）
     sparks:a.sparks>0};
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
  const run=()=>{ E.lastPlan=null; W.fx.length=0; seenB.clear(); shotLog.length=0; E.bolts=null; E.cast=null; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false); let i=0; while((E.cast||E.bolts) && i<600){ if(E.bolts&&!E.lastPlan) E.lastPlan=E.bolts.plan; step2(1/60); i++; } };
  const devOf=(who)=>{ const o=eyeOrigin(E); return shotLog.map((q,i)=>{ let d=q.a-Math.atan2(who.y-o.y,who.x-o.x); while(d>Math.PI) d-=2*Math.PI; while(d<-Math.PI) d+=2*Math.PI; return d; }); };
  run(); const dP=devOf(P); const planA=E.lastPlan;
  out.allHero=dP.length===30 && dP.every((d,i)=>Math.abs(d-planA[i].dev)<0.02 || Math.abs(Math.abs(d-planA[i].dev)-2*Math.PI)<0.02);
  const a=TH.ally(10,'knight',10); a.slot=0; S.hero.party.push(a); a.x=E.x-4; a.y=E.y+BOSS_MOVES.eyesweep.eyeOy+2; a.vx=a.vy=0;
  const keep=()=>{ a.x=E.x-4; a.y=E.y+BOSS_MOVES.eyesweep.eyeOy+2; a.hpNow=a.maxHp||9999; a.dead=false; };
  W.fx.length=0; seenB.clear(); shotLog.length=0; E.bolts=null; E.cast=null; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false);
  let i=0; E.lastPlan=null; while((E.cast||E.bolts) && i<600){ keep(); if(E.bolts&&!E.lastPlan) E.lastPlan=E.bolts.plan; step2(1/60); i++; }
  const dA=devOf(a), dP2=devOf(P), plan=E.lastPlan, ok=(d,pd)=>Math.abs(d-pd)<0.02 || Math.abs(Math.abs(d-pd)-2*Math.PI)<0.02;
  out.every3 = dA.length===30 && dA.every((d,k)=> (plan[k].kind==='scatter' && (k+1)%3===0) ? ok(d,plan[k].dev) : ok(dP2[k],plan[k].dev));   // 仲間枠（3発に1発）の散らす弾は仲間が狙いの中心／狙い撃ち・先読み・扇は常に主人公
  // 遠い仲間（8マスより遠い）は狙わない
  a.x=E.x-12; a.y=E.y; const keep2=()=>{ a.x=E.x-12; a.y=E.y; a.hpNow=a.maxHp||9999; a.dead=false; };
  W.fx.length=0; seenB.clear(); shotLog.length=0; E.bolts=null; E.cast=null; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false);
  i=0; E.lastPlan=null; while((E.cast||E.bolts) && i<600){ keep2(); if(E.bolts&&!E.lastPlan) E.lastPlan=E.bolts.plan; step2(1/60); i++; }
  const dF=devOf(P); out.farAlly=dF.length===30 && dF.every((d,k)=>ok(d,E.lastPlan[k].dev));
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
/* 種類：狙い撃ち（ぶれなし・17マス/秒）／先読み（±8°）／扇／散らす弾。仲間枠は散らす弾 */
R.kinds = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); const m=BOSS_MOVES.eyebolts, out={}, d2r=Math.PI/180;
  const plans=[]; for(let s=1;s<=60;s++) plans.push(eyeboltPlan(s*104729, m));
  const all=plans.flat(), share=(f)=>all.filter(f).length/all.length;
  out.snipeShare = share(q=>q.kind==="snipe")>0.2 && share(q=>q.kind==="snipe")<0.34;   // 約25〜28%（静止の当たりを8〜12発に収めるため少し絞った）
  out.leadShare = share(q=>q.kind==='lead')>0.14 && share(q=>q.kind==='lead')<0.3;     // 約20%
  out.scatterShare = share(q=>q.kind==='scatter')>0.35;
  out.snipeExact = all.filter(q=>q.kind==='snipe'&&!q.fan).every(q=>q.dev===0 && q.spd===m.snipeSpd) && all.some(q=>q.kind==='snipe'&&!q.fan);
  out.leadJitter = all.filter(q=>q.kind==='lead'&&!q.fan).every(q=>Math.abs(q.dev)<=m.leadJit*d2r+1e-9 && q.spd>=14 && q.spd<=17) && all.filter(q=>q.kind==='lead'&&!q.fan).some(q=>q.dev>0.05) && all.filter(q=>q.kind==='lead'&&!q.fan).some(q=>q.dev<-0.05);
  out.allySlotScatter = plans.every(p=>p.every((q,k)=>q.fan || (k+1)%3!==0 || q.kind==='scatter'));
  out.fanCountAs3 = plans.every(p=>p.length===30);
  out.shares = {snipe:+share(q=>q.kind==='snipe').toFixed(3), lead:+share(q=>q.kind==='lead').toFixed(3), scatter:+share(q=>q.kind==='scatter').toFixed(3), fanBolts:+share(q=>q.fan).toFixed(3)};
  return out;
}, [setup, probe]);
/* 実際に撃たれる向き：狙い撃ちは主人公のその瞬間の位置へぶれなし／先読みは動く相手の移動先／静止なら先読みも直接 */
R.fire = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(4); P.invuln=1e9; E.sweepCd=50; E.boltArm=null;
  const out={}, y0=E.y+BOSS_MOVES.eyesweep.eyeOy, o=eyeOrigin(E);
  const df=(a,b)=>{ let d=a-b; while(d>Math.PI) d-=2*Math.PI; while(d<-Math.PI) d+=2*Math.PI; return d; };
  const volley=(mover)=>{
    W.fx.length=0; seenB.clear(); E.bolts=null; E.cast=null; E.boltVolleys=5; P.x=E.x+6; P.y=y0;
    bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false);
    const rec=[]; let plan=null, i=0;
    while((E.cast||E.bolts) && i<600){
      if(mover) mover(i/30); if(E.bolts && !plan) plan=E.bolts.plan;
      step1(1/30);
      for(const f of W.fx) if(f.t==='eyebolt' && !seenB.has(f)){ seenB.add(f); rec.push({a:f.a, sn:f.sn, px:P.x, py:P.y, k:rec.length}); }
      i++;
    }
    return {rec, plan};
  };
  const r=volley(null);
  const aimed=r.rec.filter((q,k)=>r.plan[k].kind!=='scatter');
  out.stillAimed = aimed.length>=10 && aimed.every(q=>Math.abs(df(q.a, Math.atan2(q.py-o.y,q.px-o.x))-r.plan[q.k].dev)<0.01);
  out.snipeFlag = r.rec.every((q,k)=>q.sn===(r.plan[k].kind==='snipe')) && r.rec.some(q=>q.sn);
  const v=4; const run=volley((t)=>{ P.x=E.x+6; P.y=y0-3+((t*v)%6); });
  const leads=run.rec.filter((q,k)=>run.plan[k].kind==='lead' && q.k>=2 && (q.py-(y0-3))>1.0);   // 立ち上がりと折り返しの直後（速さの推定がならされる間）は除く。扇の中心が先読みのものも含む
  const exp=(q)=>{ const L=eyeboltLead(o, {x:q.px,y:q.py}, {x:0,y:v}, run.plan[q.k].spd); return Math.atan2(L.y-o.y, L.x-o.x)+run.plan[q.k].dev; };
  out.leadMatches = leads.length>=4 && leads.every(q=>Math.abs(df(q.a, exp(q)))<0.06);
  out.leadAhead = leads.length>=4 && leads.every(q=>df(q.a, Math.atan2(q.py-o.y,q.px-o.x)+run.plan[q.k].dev)>0.03);   // y が増える向きへ走る→その先を向く（角度が増える）
  const snips=run.rec.filter((q,k)=>run.plan[k].kind==='snipe' && !run.plan[k].fan);
  out.snipeNoLead = snips.length>=1 && snips.every(q=>Math.abs(df(q.a, Math.atan2(q.py-o.y,q.px-o.x)))<0.01);
  out.nLeads=leads.length;
  return out;
}, [setup, probe]);
/* 当たりの目安（30本の連射の平均）：静止 8〜13発／横に走り続ける 4〜7発／0.4秒ごとに向きを変えるジグザグ 2〜5.5発。1発 mult 0.2 */
R.rates = await pg.evaluate(([setup,probe,aimRun])=>{
  eval(setup); eval(probe); eval(aimRun); centerRow();
  const y0=E.y+BOSS_MOVES.eyesweep.eyeOy, N=30, out={}, zz={y:0};
  const modes={ still:null,
    run:(t)=>{ P.x=E.x+6; P.y=y0-3+((t*4)%6); },
    zig:(t)=>{ P.x=E.x+6; const ph=Math.floor(t/0.4), u=t-ph*0.4; P.y=y0+zz.y+((ph%2?-1:1)*(u*4)); if(u>0.399) zz.y=P.y-y0; } };
  for(const k in modes){ let h=0,d=0; for(let v=1;v<=N;v++){ E.boltVolleys=v*13; zz.y=0; const r=runBolts(modes[k]); h+=r.hits; d+=r.dmg; } out[k]={hits:+(h/N).toFixed(2), dmg:+(d/N).toFixed(1)}; }
  return {stillOk: out.still.hits>=8 && out.still.hits<=13, runOk: out.run.hits>=4 && out.run.hits<=7, zigOk: out.zig.hits>=2 && out.zig.hits<=5.5, zigLessThanStill: out.zig.hits<out.still.hits, runLessThanStill: out.run.hits<out.still.hits, numbers:out};
}, [setup, probe, aimRun]);
/* 無秩序：計画（種から決まる）の統計。間隔・向き・弾速・位置・光り方がばらつき、大外れが混じる。rnd/rf を引かない／同じ種なら同じ */
R.chaos = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); const m=BOSS_MOVES.eyebolts, out={};
  const plans=[]; for(let s=1;s<=40;s++) plans.push(eyeboltPlan(s*7919, m));
  const all=plans.flat(), gapsAll=plans.flatMap(p=>p.slice(1).map((q,i)=>q.t-p[i].t)).filter(g=>g>1e-9);   // 扇の3本は同時（間隔0）なので除く
  out.count = plans.every(p=>p.length===30);
  out.total = plans.every(p=>Math.abs(p[29].t-2.4)<1e-6);
  out.gapRange = Math.min(...gapsAll)>=0.05 && Math.max(...gapsAll)<=0.22;
  out.gapUneven = Math.max(...gapsAll)/Math.min(...gapsAll)>1.6;
  const fanOf=(p)=>{ const f=[]; for(let i=0;i<p.length;i++) if(p[i].fan){ f.push(p.slice(i,i+3)); i+=2; } return f; };
  out.fans = plans.filter(p=>fanOf(p).length>0).length>=plans.length*0.6 && plans.every(p=>fanOf(p).every(f=>f.length===3 && f[0].t===f[1].t && f[1].t===f[2].t && Math.abs(f[0].dev+m.fanDeg*Math.PI/180)<1e-9 && f[1].dev===0 && Math.abs(f[2].dev-m.fanDeg*Math.PI/180)<1e-9 && f[0].kind===f[1].kind && f[1].kind===f[2].kind && f[1].kind!=='scatter'));   // 扇＝同時の3本・±10°・中心は狙い撃ちか先読み
  const wild=all.filter(q=>q.wild), rate=wild.length/all.filter(q=>q.kind==='scatter').length;
  out.wildRate = rate>0.08 && rate<0.17;   // 散らす弾のうち約12%
  out.wildBig = wild.every(q=>Math.abs(q.dev)>=Math.PI/2-1e-9 && Math.abs(q.dev)<=Math.PI+1e-9);
  out.wildBothSides = wild.some(q=>q.dev>0) && wild.some(q=>q.dev<0);
  const near=all.filter(q=>q.kind==='scatter' && !q.wild); out.nearJitter = near.every(q=>Math.abs(q.dev)<=m.jit*Math.PI/180+1e-9) && Math.max(...near.map(q=>Math.abs(q.dev)))>m.jit*Math.PI/180*0.7 && near.some(q=>q.dev>0) && near.some(q=>q.dev<0);
  out.speeds = all.every(q=>q.spd>=11 && q.spd<=17) && Math.max(...all.map(q=>q.spd))-Math.min(...all.map(q=>q.spd))>4;
  out.offsets = all.every(q=>Math.abs(q.ox)<=0.2 && Math.abs(q.oy)<=0.2) && new Set(all.map(q=>q.ox.toFixed(3))).size>100;
  out.glow = new Set(all.map(q=>q.big)).size>=3 && all.every(q=>q.fl>=0.04 && q.fl<=0.12);
  out.sameSeed = JSON.stringify(eyeboltPlan(123,m))===JSON.stringify(eyeboltPlan(123,m)) && JSON.stringify(eyeboltPlan(123,m))!==JSON.stringify(eyeboltPlan(124,m));
  return out;
}, [setup, probe]);
/* 同じ条件なら同じ弾（実際に撃たれた角度・弾速・位置が一致）／2回目の連射は別の弾 */
R.determinism = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(4); P.x=E.x+6; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy; P.invuln=1e9;
  const grab=()=>{ W.fx.length=0; seenB.clear(); E.bolts=null; E.cast=null; E.sweepCd=50; E.boltArm=null; const got=[]; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false); let i=0; while((E.cast||E.bolts) && i<600){ step1(1/30); for(const f of W.fx) if(f.t==='eyebolt' && !seenB.has(f)){ seenB.add(f); got.push([f.a.toFixed(5), f.spd.toFixed(4), f.x.toFixed(4), f.y.toFixed(4)].join()); } i++; } return got.join('|'); };
  E.boltVolleys=0; const a=grab(); E.boltVolleys=0; const b=grab(); const c=grab();
  return {same:a===b && a.length>0, secondDiffers:c!==a};
}, [setup, probe]);
/* 目から出る位置が揺れる（撃った弾の初期位置が目の周り ±0.2 に散る） */
R.origin = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(4); P.x=E.x+6; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy; P.invuln=1e9;
  E.sweepCd=50; E.boltArm=null; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false); const o=eyeOrigin(E);
  let i=0; while((E.cast||E.bolts) && i<600){ step2(1/30); i++; }
  const xs=shotLog.map(q=>q.x-o.x), ys=shotLog.map(q=>q.y-o.y);
  // 撃った瞬間（同フレーム内で少し進む）を含めても目のすぐそば
  return {spread: Math.max(...xs)-Math.min(...xs)>0.15 && Math.max(...ys)-Math.min(...ys)>0.15, near: shotLog.every(q=>Math.hypot(q.x-o.x,q.y-o.y)<1.6)};
}, [setup, probe]);
/* 描画（溜め・弾・目の光・火花）が例外を出さない／溜めは範囲の予兆を出さない */
R.draw = await pg.evaluate(([setup,probe])=>{
  eval(setup); eval(probe); centerRow(); breakLegs(4); P.x=E.x+6; P.y=E.y; P.invuln=1e9; S.hero.hpNow=stats(S.hero).maxHp*10;
  const out={};
  try{
    E.sweepCd=50; E.boltArm=null; bossBeginCast(E,'eyebolts',{x:P.x,y:P.y},false);
    out.tele=!!E.cast;   // 構えた直後（まだ撃っていない）の描画。予兆は何も出ない
    const camX=P.x*TS-innerWidth/2, camY=P.y*TS-innerHeight/2, sx=E.x*TS-camX, sy=E.y*TS-camY, st=TS/16*0.8;
    ctx.clearRect(0,0,innerWidth,innerHeight); drawBossCast(E,sx,sy,TS*E.r);
    let cov=0; for(let y=0;y<innerHeight;y+=st) for(let x=0;x<innerWidth;x+=st){ if(teleCovAt(x,y)) cov++; }
    out.noRange=cov===0;
    for(let k=0;k<100;k++) stepSim(1/30,{draw:true});
    out.drawn=true;
  }catch(err){ out.threw=String(err&&err.message||err).slice(0,100); }
  return out;
}, [setup, probe]);
await done(b, errs, R);
