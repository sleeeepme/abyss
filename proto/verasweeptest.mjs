/* ヴェラ第二形態の薙ぎ払い（eyesweep・2026-12-04、作者修正で2往復・ease-in・火柱に）。脚を全部壊されて動けない間だけ撃つ大技。
   ・全脚破壊→少し間→溜め（目の明滅だけ。範囲の予兆は出さない）→画面停止→目から光線が200°を片道0.2秒×4片道（2往復）で薙ぐ（各片道は ph^3 の ease-in＝ゆっくり→急加速）→隙
   ・火柱は光線の先端（柱で止まればその手前）の軌跡にだけ、着弾直後に立つ（半径0.8・mult 0.5・1波1回・柱の陰でも当たる）
   ・片道ごとに同じ相手へ1回まで（最大4回・各 mult 0.75）／柱の陰・懐は当たらない／脚が残っている間は撃たない
   ・光線の根元・安全地帯の中心は絵の目の位置（eyeOy）。絵（VERA2）の目のドットから検算する */
import { boot, install, done } from './_h.mjs';
import { readFileSync } from 'node:fs';
const {b, pg, errs} = await boot(); await install(pg);
const R = {}, N = {};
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

/* 流れ：全脚破壊→0.8秒→溜め1.0秒→画面停止0.5秒→光線 0.2秒×4片道（0.8秒）→隙。主人公は扇の中（右5マス） */
R.flow = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4);
  P.x=E.x+5; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy+0.2;
  const m=BOSS_MOVES.eyesweep;
  const out={ allBroken:E.parts.every(q=>q.broken), ready:eyesweepReady(E) };
  const nWait=runUntil(()=>E.cast, 120); const waitS=nWait/30;
  out.casts=!!E.cast && E.cast.id==='eyesweep'; out.waitOk=waitS>=m.first-0.1 && waitS<=m.first+0.2;
  const tele=E.cast?E.cast.max:0; out.teleOk=Math.abs(tele-1.0)<1e-6;
  const nT=runUntil(()=>!E.cast, 120); out.teleSecs=Math.abs(nT/30-1.0)<0.1;
  out.freezeStarts=!!S.run.sweepFx && !!E.sweep;
  // 画面停止：入力を与えても P は動かず、ゲーム時間も盤面の時計も進まない
  const el0=S.run.elapsed, px=P.x, py=P.y, sweepT=E.sweep.t, ex=E.x, hp0=S.hero.hpNow;
  let frames=0, moved=false;
  while(S.run.sweepFx && frames<60){ stickDx=1; stickDy=0; step1(1/30); stickDx=0; frames++; if(P.x!==px||P.y!==py) moved=true; }
  out.frozenSecs=Math.abs(frames/30-m.freeze)<0.1;
  out.pNoMove=!moved; out.timeStopped=S.run.elapsed===el0; out.sweepWaits=E.sweep.t===sweepT && E.x===ex; out.noDmgWhileFrozen=window.dmg===0;
  // 薙ぎ払い
  const legsSeen=new Set(), angs=[]; let n2=0;
  while(E.sweep && n2<400){ legsSeen.add(E.sweep.leg); angs.push(eyesweepAngle(E.sweep)); step1(1/30); n2++; }
  out.sweepSecs=Math.abs(n2/30-m.dur*m.legs)<0.15 && Math.abs(m.dur*m.legs-0.8)<0.01;
  out.fourLegs=legsSeen.size===4 && m.legs===4;
  let cont=true, turns=0; for(let i=1;i<angs.length;i++){ if(Math.abs(angs[i]-angs[i-1])>3*m.arc*Math.PI/180*(1/30)/m.dur*1.05+1e-6) cont=false; if(i>1 && (angs[i]-angs[i-1])*(angs[i-1]-angs[i-2])<0) turns++; }
  out.noStopAtTurn=cont && turns===3;                       // 4片道＝折り返し3回、角度は連続
  out.hitPerLeg=window.hits===4 && window.hitLegs.join()==='0,1,2,3';
  { const d=(i,j)=>Math.abs(angs[j]-angs[i]); out.easeIn = d(3,6) > 4*d(0,3); }   // 片道の前半（0〜0.1秒）より後半の角速度が大きい
  out.hurt=window.dmg>0;
  out.recover=Math.abs(E.recover-m.rec)<1e-6;
  out.timeRuns=S.run.elapsed>el0;
  return out;
}, setup);
/* 激昂中でも溜めは1.0秒のまま */
R.rageTele = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4); E.teleMul=0.65; E.rage=true; P.x=E.x+5; P.y=E.y;
  bossBeginCast(E,'eyesweep',{x:P.x,y:P.y},false);
  return {fixed: Math.abs(E.cast.max-1.0)<1e-6 && Math.abs(E.cast.t-1.0)<1e-6};
}, setup);
/* 当たり：扇の外・懐は当たらない／刻みを変えても1回だけ */
R.beamHits = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4);
  const out={}, m=BOSS_MOVES.eyesweep;
  const sweepAt=(px,py,dt,afterStart)=>{
    breakLegs(4); window.hits=0; window.boomHits=0; window.hitLegs=[]; S.hero.hpNow=stats(S.hero).maxHp; E.sweep=null; E.cast=null; S.run.sweepFx=null; E.sweepCd=null; centerRow();
    P.x=E.x+px; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy+py;
    runUntil(()=>E.cast, 120);
    if(afterStart) afterStart();
    runUntil(()=>E.sweep, 200);
    let i=0; while((E.sweep||S.run.sweepFx) && i<3000){ step1(dt); i++; }
    return window.hits;
  };
  out.mid=sweepAt(5,0.2,1/30)===4;
  out.mid240=sweepAt(5,0.2,1/240)===4;
  out.mid120=sweepAt(5,0.2,1/120)===4;
  out.mid60=sweepAt(5,0.2,1/60)===4;
  out.mid10=sweepAt(5,0.2,1/10)===4;
  out.near10=sweepAt(3.8,0.2,1/10)===4;      // 速い区間でもすり抜けない
  out.near=sweepAt(3.8,0.2,1/60)===4;                       // 懐のすぐ外（体の横）
  out.belly=sweepAt(0,-2.45,1/30)===0;                      // 懐（体のすぐ上。目から3.4マス以内）
  out.behindFan=sweepAt(5,0.2,1/30,()=>{ P.x=E.x-5; P.y=E.y; })===0;   // 溜めの途中で扇の反対側へ
  out.farOut=sweepAt(5,0.2,1/30,()=>{ P.x=E.x+5; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy+10; })===0; // 長さ（9マス）の外
  out.dmgMult=Math.abs(m.mult-0.75)<1e-9;
  return out;
}, setup);
/* 柱の陰は当たらない（柱を消した対照では当たる） */
R.pillar = await pg.evaluate((setup)=>{
  eval(setup);
  const pl=W.fl.cover.find(c=>c.h===10.5)||W.fl.cover[0], dx=pl.x>W.fl.W/2?1:-1;
  const run=(noCover)=>{
    breakLegs(4); window.hits=0; window.boomHits=0; window.hitLegs=[]; S.hero.hpNow=stats(S.hero).maxHp; E.sweep=null; E.cast=null; S.run.sweepFx=null; E.sweepCd=null;
    const cov=W.fl.cover; if(noCover) W.fl.cover=[];
    E.x=pl.x-dx*6.3; E.y=pl.y; P.x=pl.x+dx*1.6; P.y=pl.y;
    const ex=E.x; const blocked=coverBlocks(E.x,E.y+BOSS_MOVES.eyesweep.eyeOy,P.x,P.y);
    runUntil(()=>E.cast, 120); runUntil(()=>E.sweep, 200);
    let i=0; while((E.sweep||S.run.sweepFx) && i<400){ step1(1/30); i++; }
    W.fl.cover=cov;
    return {hits:window.hits, blocked, stayed:Math.abs(E.x-ex)<0.01};
  };
  const a=run(false), c=run(true);
  return {setupHeld:a.stayed&&c.stayed, covered:a.blocked, shadowSafe:a.hits===0, controlHit:c.hits>=1};
}, setup);
/* 仲間にも当たる */
R.ally = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4);
  const a=TH.ally(10,'knight',10); a.slot=0; S.hero.party.push(a);
  P.x=E.x+5; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy;
  a.x=E.x-5; a.y=E.y+BOSS_MOVES.eyesweep.eyeOy; a.vx=0; a.vy=0; const hp0=a.hpNow;
  runUntil(()=>E.sweep, 200);
  let i=0; while((E.sweep||S.run.sweepFx) && i<400){ a.x=E.x-5; a.y=E.y+BOSS_MOVES.eyesweep.eyeOy; a.vx=a.vy=0; step1(1/30); i++; }
  return {allyHurt:a.hpNow<hp0 || a.dead};
}, setup);
/* 火柱：光線の先端の軌跡にだけ、着弾直後に立つ。当たりは根元から半径0.8・mult 0.5・1波（片道）につき1回。柱の陰でも当たる。懐・扇の外には立たない */
R.boom = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4);
  const m=BOSS_MOVES.eyesweep, b=m.boom, o=eyeOrigin(E), out={};
  out.cfg = b.delay>=0 && b.delay<=0.1 && b.rad===0.8 && b.mult===0.5 && b.n<=12 && b.life>=0.35 && b.life<=0.45 && m.dur===0.2 && m.legs===4;
  P.x=E.x+5; P.y=o.y+0.2; P.invuln=0;
  const SW={a0:-1.745, span:m.arc*Math.PI/180, dur:m.dur};
  const spawn=(leg)=>{ W.fx.length=0; eyesweepMines(E, m, SW, leg||0); return W.fx.find(f=>f.t==='sweepmines'); };
  const cov0=W.fl.cover; W.fl.cover=[];
  const mi=spawn(0).mines;
  out.count = mi.length>=8 && mi.length<=14;
  out.noneInside = mi.every(q=>Math.hypot(q.x-o.x,q.y-o.y)>m.safe);
  out.onTipOnly = mi.every(q=>Math.abs(Math.hypot(q.x-o.x,q.y-o.y)-m.len)<0.05);          // 先端の軌跡（最大長の円弧）にだけ。内側の地面には立たない
  const srt=mi.slice().sort((p,q)=>Math.atan2(p.y-o.y,p.x-o.x)-Math.atan2(q.y-o.y,q.x-o.x));
  out.spacing = srt.every((q,i)=>i===0||Math.hypot(q.x-srt[i-1].x,q.y-srt[i-1].y)>=0.85);
  out.spans = Math.abs(Math.atan2(srt[0].y-o.y,srt[0].x-o.x)-SW.a0)<0.05 && Math.abs(Math.atan2(srt[srt.length-1].y-o.y,srt[srt.length-1].x-o.x)-(SW.a0+SW.span))<0.05;
  out.delayAfterPass = mi.every(q=>q.at-q.tc>=0 && q.at-q.tc<=0.1);                         // 通過の直後（赤熱の待ちは無い）
  out.tcMatchesBeam = mi.every(q=>{ const a=eyesweepLegAngle(SW,0,q.tc/m.dur); return Math.abs(a-Math.atan2(q.y-o.y,q.x-o.x))<0.02; });
  const sorted=mi.slice().sort((p,q)=>p.tc-q.tc); out.inPassOrder = sorted.every((q,i)=>i===0||q.at>=sorted[i-1].at-1e-9);
  const m1=spawn(1).mines; out.backLeg = m1.every(q=>{ const a=eyesweepLegAngle(SW,1,q.tc/m.dur); return Math.abs(a-Math.atan2(q.y-o.y,q.x-o.x))<0.02; });
  const a1=spawn(0).mines, a2=spawn(0).mines; out.deterministic = a1.length===a2.length && a1.every((q,i)=>q.x===a2[i].x&&q.y===a2[i].y&&q.at===a2[i].at);
  W.fl.cover=cov0;
  // 柱に当たって止まった所にも立つ（柱の手前の面）：東 4.2 マスに柱を1本置く
  const cov=W.fl.cover; const tx=Math.floor(o.x+4.2), ty=Math.floor(o.y); W.fl.cover=[{tx,ty,x:tx+0.5,y:ty+0.5,h:10.5}];
  const fc=spawn(0).mines;
  window.__fc=fc.map(q=>[+q.x.toFixed(2),+q.y.toFixed(2)]); out.pillarStops = fc.some(q=>Math.hypot(q.x-o.x,q.y-o.y)<m.len-1 && q.x<tx+0.01 && !coverAt(Math.floor(q.x),Math.floor(q.y))) && fc.every(q=>!coverAt(Math.floor(q.x),Math.floor(q.y)));
  W.fl.cover=cov;
  // 実際に撃つ：光線が通る前は立たず、通った直後に立つ。主人公に当たり、波ごとに1回まで
  E.sweep=null; E.cast=null; S.run.sweepFx=null; E.sweepCd=null; W.fx.length=0; centerRow();
  P.x=E.x+5; P.y=E.y+m.eyeOy+0.2; window.hits=0; window.boomHits=0; window.dmg=0;
  const fxs=()=>W.fx.filter(f=>f.t==='sweepmines');
  runUntil(()=>E.cast,120); runUntil(()=>E.sweep,200);
  { const q=fxs()[0].mines[Math.floor(fxs()[0].mines.length/2)]; P.x=q.x; P.y=q.y; }                                       // 先端の軌跡の上（火柱の根元）に立つ
  out.spawnedFirst = fxs().length===1;
  let seen=new Set(), maxUp=0, i=0, early=false, lateOk=true;
  while((E.sweep||fxs().length) && i<1200){
    step1(1/60); i++;
    const sw=E.sweep; fxs().forEach(f=>seen.add(f));
    fxs().forEach(f=>f.mines.forEach(q=>{ if(q.b && f.el<q.tc) early=true; }));      // 光線が通る前に燃えない
    maxUp=Math.max(maxUp, fxs().reduce((a,f)=>a+f.mines.filter(q=>f.el>=q.at&&f.el<q.at+f.blife).length,0));
  }
  out.noEarly = !early;
  out.explodes = maxUp>=3 && seen.size===4;
  out.allUp = [...seen].every(f=>f.mines.every(q=>q.b));
  out.boomHurt = window.boomHits>=1;
  out.oncePerWave = window.boomHits<=2*seen.size;                                          // 火柱1回＋爆発1回まで（波ごと）
  // 静止した位置に立たせて、当たる所・当たらない所を確かめる（火柱が立つあいだ時計を進める）
  const staticHit=(px,py)=>{ E.sweep=null; E.cast=null; S.run.sweepFx=null; W.fx.length=0; centerRow(); window.boomHits=0; window.hits=0; P.invuln=0;
    const o2=eyeOrigin(E); P.x=o2.x+px; P.y=o2.y+py; const cv=W.fl.cover; W.fl.cover=[]; const ff=spawn(0); W.fl.cover=cv; for(let k=0;k<100;k++) tickSweepMines(ff, 0.02); return window.boomHits>0; };
  const mk=mi[Math.floor(mi.length/2)]; out.control = staticHit(mk.x-o.x, mk.y-o.y);
  out.innerSafe = !staticHit(5,0) && !staticHit(6.5,0);                                    // 内側の地面には立たない
  out.bellySafe = !staticHit(0,-2.45) && !staticHit(-2.4,0.2) && !staticHit(2.4,0);
  out.behindSafe = !staticHit(-5,0);
  out.farSafe = !staticHit(5,10) && !staticHit(12,0);
  // 柱の陰でも当たる（地面の炎）
  E.sweep=null; E.cast=null; S.run.sweepFx=null; E.sweepCd=null; W.fx.length=0; centerRow();
  const cov2=W.fl.cover; { const tx2=Math.floor(E.x+4), ty2=Math.floor(E.y+m.eyeOy); W.fl.cover=[{tx:tx2,ty:ty2,x:tx2+0.5,y:ty2+0.5,h:10.5}]; }
  P.x=E.x+6.5; P.y=E.y+m.eyeOy+0.05; P.invuln=0; window.boomHits=0;
  out.shadowed = coverBlocks(E.x,E.y+m.eyeOy,P.x,P.y);
  W.fx.push({t:'sweepmines', src:E, el:0, mines:[{x:P.x+0.3,y:P.y,tc:0,at:0.1,k:0,b:false}], hit:new Set(), kicked:false, rad:m.boom.rad, mult:m.boom.mult, blife:m.boom.life, life:1, max:1});
  tickSweepMines(W.fx[0], 0.2);
  W.fl.cover=cov2; out.shadowHit = window.boomHits===1;
  return out;
}, setup);
/* 仲間にも爆発が当たる */
R.boomAlly = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4);
  const m=BOSS_MOVES.eyesweep, a=TH.ally(10,'knight',10); a.slot=0; S.hero.party.push(a);
  P.x=E.x-9; P.y=E.y+m.eyeOy+8; P.invuln=1e9;
  a.x=E.x+5; a.y=E.y+m.eyeOy+0.2; a.vx=0; a.vy=0; const hp0=a.hpNow; let boomed=false;
  runUntil(()=>E.sweep,300);
  const o=eyeOrigin(E), f=()=>W.fx.filter(q=>q.t==='sweepmines'), hpAfterBeam=()=>a.hpNow;
  let i=0; while((E.sweep||S.run.sweepFx||f().length) && i<1200){ a.x=E.x+5; a.y=E.y+m.eyeOy+0.2; a.vx=a.vy=0; step1(1/60); i++; }
  return {allyHurt:a.hpNow<hp0 || a.dead};
}, setup);
/* 火柱の後に爆発：遅れて同じ根元で起きる。爆発の当たり（半径1.1・mult 0.6）は1波1回・柱の陰でも当たる。素材は読み込まれ、描画で例外が出ない */
R.blast = await pg.evaluate(async (setup)=>{
  eval(setup); centerRow(); breakLegs(4);
  const m=BOSS_MOVES.eyesweep, b=m.boom, bl=b.blast, out={};
  out.cfg = bl.rad===1.1 && bl.mult===0.6 && bl.after>=0.35 && bl.after<=0.4 && bl.up>0 && bl.up<1.2;
  for(let i=0;i<100 && !CAVE.sweepFxReady();i++) await new Promise(r=>setTimeout(r,50));
  out.assets = !!CAVE.sweepFx && CAVE.sweepFxReady() && CAVE.sweepFx.pillar.n===9 && CAVE.sweepFx.big.n===12 && CAVE.sweepFx.pillar.img.width===24*9 && CAVE.sweepFx.big.img.width===32*12;
  const mk=(el,hitBlast)=>{ W.fx.length=0; window.boomHits=0; window.blastHits=0; P.invuln=0; const f={t:'sweepmines', src:E, el:0, mines:[{x:P.x,y:P.y+bl.up,tc:0,at:0.1,k:0,b:false,bb:false}], hit:new Set(), hitB:new Set(), kicked:false, kickedB:false, rad:b.rad, mult:b.mult, blife:b.life, life:3, max:3}; W.fx.push(f); return f; };
  // aoeHit を数える（爆発は __blastNow が立つ）
  window.blastHits=0; { const h0=window._hp0; const cur=hitPlayer; hitPlayer=function(){ if(window.__blastNow) window.blastHits++; return cur.apply(this,arguments); }; }
  // 遅れ：火柱（at=0.1）が立って0.2秒では爆発の当たりも揺れもまだ。0.385秒後に起きる
  const cov0=W.fl.cover; W.fl.cover=[]; P.x=E.x+6; P.y=E.y+1;
  let f=mk(); for(let k=0;k<30;k++) tickSweepMines(f, 0.01);   // el=0.3 → at+0.2
  out.notYet = f.mines[0].b===true && f.mines[0].bb===false && !f.kickedB && window.blastHits===0;
  for(let k=0;k<30;k++) tickSweepMines(f, 0.01);               // el=0.6 → at+0.5
  out.later = f.mines[0].bb===true && f.kickedB===true;
  // 爆発の当たりは根元より少し上が中心・半径1.1：火柱の半径0.8の外（根元から1.0マス）でも爆発には当たる
  const probe=(dx,dy,cover)=>{ P.x=E.x+6+dx; P.y=E.y+1+dy; const bx=E.x+6, by=E.y+1; const cv=W.fl.cover; if(cover) W.fl.cover=cover; const g=mk(); g.mines[0].x=bx; g.mines[0].y=by; S.hero.hpNow=stats(S.hero).maxHp; for(let k=0;k<120;k++) tickSweepMines(g,0.01); W.fl.cover=cv; return {boom:window.boomHits, blast:window.blastHits}; };
  const edge=probe(0,-1.0);     // 爆発の中心（根元より0.75上）のそば：火柱(0.8)の外でも爆発(1.1)の内
  out.blastReaches = edge.blast===1;
  out.onceOnly = probe(0,-0.6).blast===1;                       // 1波に1回（柱の当たりとは別に数える）
  out.outside = probe(0,-2.4).blast===0 && probe(3,0).blast===0;
  // 柱の陰でも当たる
  const tx=Math.floor(E.x+6-1.2), ty=Math.floor(E.y+1);
  out.behindPillar = probe(0,-0.6,[{tx,ty,x:tx+0.5,y:ty+0.5,h:10.5}]).blast===1;
  // 波をまたぐと別（2波＝同じ相手に2回）
  { P.x=E.x+6; P.y=E.y+0.4; W.fx.length=0; window.blastHits=0; const g1=mk(), g2=mk(); W.fx.length=0; W.fx.push(g1,g2); for(const g of [g1,g2]){ g.mines[0].x=E.x+6; g.mines[0].y=E.y+1; } for(let k=0;k<120;k++){ tickSweepMines(g1,0.01); tickSweepMines(g2,0.01); } out.perWave = window.blastHits===2; }
  W.fl.cover=cov0;
  // 描画：コマ送りが例外なく描ける（火柱の途中・爆発の途中・終わり）
  try{
    centerRow(); P.x=E.x+5; P.y=E.y; P.invuln=1e9; W.fx.length=0;
    const g=mk(); g.mines[0].x=P.x; g.mines[0].y=P.y; g.life=3;
    const camX=P.x*TS-innerWidth/2, camY=P.y*TS-innerHeight/2; let drew=0;
    for(const el of [0.05,0.2,0.45,0.6,0.9,1.3,1.6]){ g.el=el; ctx.clearRect(0,0,innerWidth,innerHeight); drawSweepMines(g,camX,camY); const d=ctx.getImageData(0,0,innerWidth*(_dpr||1),innerHeight*(_dpr||1)).data; let a=0; for(let i=3;i<d.length;i+=4*7) if(d[i]) a++; if(a>0) drew++; }
    out.draws = drew>=5;                                          // 火柱・爆発のどこかで何か描かれている
    out.drawOk = true;
  }catch(err){ out.drawOk=String(err&&err.message||err).slice(0,100); }
  return out;
}, setup);
/* 脚が残っている間は撃たない／再使用待ちで繰り返す */
R.legsLeft = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(3); P.x=E.x+5; P.y=E.y; P.invuln=1e9;
  const out={notReady:!eyesweepReady(E)}; let fired=false;
  for(let i=0;i<600;i++){ step1(1/30); if((E.cast&&E.cast.id==='eyesweep')||E.sweep) fired=true; }
  out.neverFires=!fired;
  return out;
}, setup);
R.repeat = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4); P.x=E.x+5; P.y=E.y; P.invuln=1e9;
  let casts=0, last=null;
  for(let i=0;i<30*22;i++){ step1(1/30); const c=E.cast&&E.cast.id==='eyesweep'?E.cast:null; if(c&&c!==last) casts++; last=c; }
  return {repeats:casts>=2, notEverySecond:casts<=3};
}, setup);
/* 溜めは目の明滅だけ：範囲の予兆（扇の網・縁・懐の輪）は出さない */
R.tele = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4); P.x=E.x+5; P.y=E.y;
  bossBeginCast(E,'eyesweep',{x:P.x,y:P.y},false); const c=E.cast; c.t=c.max*0.5;
  const camX=P.x*TS-innerWidth/2, camY=P.y*TS-innerHeight/2, sx=E.x*TS-camX, sy=E.y*TS-camY, D=TS/16, st=D*0.8;
  ctx.clearRect(0,0,innerWidth,innerHeight); drawBossCast(E,sx,sy,TS*E.r);
  let cov=0; for(let y=0;y<innerHeight;y+=st) for(let x=0;x<innerWidth;x+=st){ if(teleCovAt(x,y)) cov++; }
  const m=BOSS_MOVES.eyesweep;
  return {noFan:cov===0, noFanFn:typeof drawSweepFan==='undefined', inFan:bossMoveHits(E,c,E.x+5,E.y+m.eyeOy+0.2,0), outFanSafe:!bossMoveHits(E,c,E.x-5,E.y,0)};
}, setup);
/* 光線の根元は絵の目の位置：VERA2 のコマの目（琥珀のドット）の重心から、脚4本折れの座り（落ち込み）を足して検算 */
const cl=readFileSync(new URL('./cave-look.js', import.meta.url),'utf8');
const v2png=cl.match(/"base":"(data:image\/png;base64,[^"]+)"/), drop=cl.match(/const V2_DROP=(\[\[.*?\]\]);/);
R.eye = await pg.evaluate(async ([setup, png, dropS])=>{
  eval(setup); centerRow(); breakLegs(4);
  const im=new Image(); im.src=png; await im.decode();
  const cv=document.createElement('canvas'); cv.width=im.width; cv.height=im.height; const g=cv.getContext('2d'); g.drawImage(im,0,0);
  const d=g.getImageData(0,0,im.width,im.height).data, FW=147, ys=[], xs=[];
  for(const [s0,n] of [[0,32],[44,6]]){ for(let f=s0;f<s0+n;f++){      // 待機32コマ・予兆6コマ
    let sy=0,sx=0,k=0;
    for(let y=30;y<62;y++) for(let x=62;x<86;x++){ const i=(y*im.width+f*FW+x)*4; if(!d[i+3]) continue; const r=d[i],gg=d[i+1],b=d[i+2];
      if(r>gg+15 && gg>b+10 && r>90){ sy+=y; sx+=x; k++; } }
    if(k>=20){ ys.push(sy/k); xs.push(sx/k); } } }
  const my=ys.reduce((a,b)=>a+b,0)/ys.length, mx=xs.reduce((a,b)=>a+b,0)/xs.length;
  const D=eval(dropS), drop=D[D.length-1][1], m=BOSS_MOVES.eyesweep, o=eyeOrigin(E);
  const wantY=(my+drop-52)/16, wantX=(mx-73.5)/16;       // 錨点（ax=73.5, ay=52）から。1ドット＝1/16マス
  return {frames:ys.length>30, eyeY:Math.abs(m.eyeOy-wantY)<0.08, eyeX:Math.abs(wantX)<0.1, originAtEye:Math.abs(o.x-E.x)<1e-9 && Math.abs(o.y-(E.y+m.eyeOy))<1e-9, wantY:+wantY.toFixed(3)};
}, [setup, v2png[1], drop[1]]);
/* 描画（溜め・停止・光線）が例外を出さず、光線の中心に白が乗る */
R.draw = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4); P.x=E.x+5; P.y=E.y; P.invuln=1e9;
  const out={};
  try{
    runUntil(()=>E.cast, 120); stepSim(0.5,{draw:true}); out.tele=true;
    runUntil(()=>S.run.sweepFx, 60); stepSim(0.1,{draw:true}); out.frozen=!!S.run.sweepFx;
    runUntil(()=>!S.run.sweepFx, 60); stepSim(0.15,{draw:true}); out.beam=!!E.sweep; stepSim(0.3,{draw:true}); out.beamMid=!!E.sweep;
    for(let k=0;k<30;k++) stepSim(1/30,{draw:true}); out.pillarsDrawn=true;
    out.moves=!E.moves.includes('eyesweep');
  }catch(err){ out.threw=String(err&&err.message||err).slice(0,100); }
  return out;
}, setup);
await done(b, errs, R);
