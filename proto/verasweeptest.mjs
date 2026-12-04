/* ヴェラ第二形態の薙ぎ払い（eyesweep・2026-12-04）。脚を全部壊されて動けない間だけ撃つ大技。
   ・全脚破壊→少し間→溜め→画面停止（P が動かない・ゲーム時間が進まない）→光線が回る→隙
   ・扇の中（柱の陰でも懐でもない）には当たる／柱の陰・懐・扇の外は当たらない／1回の薙ぎで同じ相手には1回だけ
   ・脚が残っている間は撃たない／予兆（ドット）は扇の判定と一致 */
import { boot, install, done } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R = {}, N = {};
const setup = `
  TH.run(10,{seed:44}); W.enemies.filter(x=>!x.boss).forEach(x=>x.dead=true); S.hero.party=[];
  window.E=W.enemies.find(x=>x.uniqueBoss===10); bossChangeForm(E); if(S.run.formFx) S.run.formFx=null;
  E.moveCd=99; E.cd=99; E.recover=0; E.cast=null; E.hit=0; E.hp=E.maxHp; W.fx.length=0;
  S.hero.hpNow=stats(S.hero).maxHp; P.invuln=0;
  window.breakLegs=(n)=>{ E.parts.slice(0,n).forEach(p=>partHit(E, 1e9, 0, 0, p)); E.down=0; E.broken=0; E.brk=0; E.hp=E.maxHp; E.recover=0; E.cast=null; E.moveCd=99; };
  window.hits=0; if(!window._hp0){ window._hp0=hitPlayer; } hitPlayer=function(){ window.hits++; return window._hp0.apply(this, arguments); };
  window.centerRow=()=>{ E.x=W.fl.W/2; E.y=(W.fl.H-1)/2+.5; };
  window.step1=(dt)=>stepSim(dt,{dt});
  window.runUntil=(f,max)=>{ let i=0; while(!f() && i<max){ step1(1/30); i++; } return i; };`;

/* 流れ：全脚破壊→0.8秒→溜め1.0秒→画面停止0.5秒→光線1.4秒→隙。主人公は扇の中（右5マス） */
R.flow = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4);
  P.x=E.x+5; P.y=E.y-0.75+0.2;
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
  out.pNoMove=!moved; out.timeStopped=S.run.elapsed===el0; out.sweepWaits=E.sweep.t===sweepT && E.x===ex; out.noDmgWhileFrozen=S.hero.hpNow===hp0;
  // 薙ぎ払い
  const n2=runUntil(()=>!E.sweep, 200); out.sweepSecs=Math.abs(n2/30-m.dur)<0.12;
  out.hitOnce=window.hits===1; out.hurt=S.hero.hpNow<hp0;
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
    breakLegs(4); window.hits=0; S.hero.hpNow=stats(S.hero).maxHp; E.sweep=null; E.cast=null; S.run.sweepFx=null; E.sweepCd=null; centerRow();
    P.x=E.x+px; P.y=E.y-0.75+py;
    runUntil(()=>E.cast, 120);
    if(afterStart) afterStart();
    runUntil(()=>E.sweep, 200);
    let i=0; while((E.sweep||S.run.sweepFx) && i<3000){ step1(dt); i++; }
    return window.hits;
  };
  out.mid=sweepAt(5,0.2,1/30)===1;
  out.mid240=sweepAt(5,0.2,1/240)===1;
  out.mid10=sweepAt(5,0.2,1/10)===1;
  out.near=sweepAt(3.8,0.2,1/60)===1;                       // 懐のすぐ外（体の横）
  out.belly=sweepAt(0,-2.45,1/30)===0;                      // 懐（体のすぐ上。目から3.4マス以内）
  out.behindFan=sweepAt(5,0.2,1/30,()=>{ P.x=E.x-5; P.y=E.y; })===0;   // 溜めの途中で扇の反対側へ
  out.farOut=sweepAt(5,0.2,1/30,()=>{ P.x=E.x+5; P.y=E.y-0.75+10; })===0; // 長さ（9マス）の外
  out.dmgMult=Math.abs(m.mult/BOSS_MOVES.beam.mult-1.8)<0.05;
  return out;
}, setup);
/* 柱の陰は当たらない（柱を消した対照では当たる） */
R.pillar = await pg.evaluate((setup)=>{
  eval(setup);
  const pl=W.fl.cover.find(c=>c.h===10.5)||W.fl.cover[0], dx=pl.x>W.fl.W/2?1:-1;
  const run=(noCover)=>{
    breakLegs(4); window.hits=0; S.hero.hpNow=stats(S.hero).maxHp; E.sweep=null; E.cast=null; S.run.sweepFx=null; E.sweepCd=null;
    const cov=W.fl.cover; if(noCover) W.fl.cover=[];
    E.x=pl.x-dx*6.3; E.y=pl.y; P.x=pl.x+dx*1.6; P.y=pl.y;
    const ex=E.x; const blocked=coverBlocks(E.x,E.y-0.75,P.x,P.y);
    runUntil(()=>E.cast, 120); runUntil(()=>E.sweep, 200);
    let i=0; while((E.sweep||S.run.sweepFx) && i<400){ step1(1/30); i++; }
    W.fl.cover=cov;
    return {hits:window.hits, blocked, stayed:Math.abs(E.x-ex)<0.01};
  };
  const a=run(false), c=run(true);
  return {setupHeld:a.stayed&&c.stayed, covered:a.blocked, shadowSafe:a.hits===0, controlHit:c.hits===1};
}, setup);
/* 仲間にも当たる */
R.ally = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4);
  const a=TH.ally(10,'knight',10); a.slot=0; S.hero.party.push(a);
  P.x=E.x+5; P.y=E.y-0.75;
  a.x=E.x-5; a.y=E.y-0.75; a.vx=0; a.vy=0; const hp0=a.hpNow;
  runUntil(()=>E.sweep, 200);
  let i=0; while((E.sweep||S.run.sweepFx) && i<400){ a.x=E.x-5; a.y=E.y-0.75; a.vx=a.vy=0; step1(1/30); i++; }
  return {allyHurt:a.hpNow<hp0 || a.dead};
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
/* 予兆の扇（ドット）と判定の一致 */
R.tele = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4); P.x=E.x+5; P.y=E.y;
  bossBeginCast(E,'eyesweep',{x:P.x,y:P.y},false); const c=E.cast; c.t=c.max*0.5;
  const camX=P.x*TS-innerWidth/2, camY=P.y*TS-innerHeight/2, sx=E.x*TS-camX, sy=E.y*TS-camY, D=TS/16, st=D*0.8;
  ctx.clearRect(0,0,innerWidth,innerHeight); drawBossCast(E,sx,sy,TS*E.r);
  const hit=(x,y)=>bossMoveHits(E,c,(x+camX)/TS,(y+camY)/TS,0);
  let bad=0, nHit=0;
  for(let y=0;y<innerHeight;y+=st) for(let x=0;x<innerWidth;x+=st){
    const h=hit(x,y), v=teleCovAt(x,y); if(h) nHit++;
    if(h!==v){ let near=false; for(let k=0;k<8&&!near;k++){ const a=k*Math.PI/4; if(hit(x+Math.cos(a)*D, y+Math.sin(a)*D)!==h) near=true; } if(!near) bad++; }
  }
  return {matches:bad===0, drawn:nHit>1000, inFan:hit(sx+5*TS, sy-0.75*TS+4), outFanSafe:!hit(sx-5*TS, sy), bellySafe:!hit(sx, sy-0.75*TS+0.5*TS) && !hit(sx+3.0*TS, sy-0.75*TS) && hit(sx+3.8*TS, sy-0.75*TS)};
}, setup);
/* 描画（溜め・停止・光線）が例外を出さず、光線の中心に白が乗る */
R.draw = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4); P.x=E.x+5; P.y=E.y; P.invuln=1e9;
  const out={};
  try{
    runUntil(()=>E.cast, 120); stepSim(0.5,{draw:true}); out.tele=true;
    runUntil(()=>S.run.sweepFx, 60); stepSim(0.1,{draw:true}); out.frozen=!!S.run.sweepFx;
    runUntil(()=>!S.run.sweepFx, 60); stepSim(0.3,{draw:true}); out.beam=!!E.sweep;
    out.moves=!E.moves.includes('eyesweep');
  }catch(err){ out.threw=String(err&&err.message||err).slice(0,100); }
  return out;
}, setup);
await done(b, errs, R);
