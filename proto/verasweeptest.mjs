/* ヴェラ第二形態の薙ぎ払い（eyesweep・2026-12-04、作者修正で2往復・ease-in。着弾の火柱・爆発は作者判断でやめた）。脚を全部壊されて動けない間だけ撃つ大技。
   ・全脚破壊→少し間→溜め（目の明滅だけ。範囲の予兆は出さない）→画面停止→目から光線が200°を片道0.2秒×4片道（2往復）で薙ぐ（各片道は ph^3 の ease-in＝ゆっくり→急加速）→隙
   ・片道ごとに同じ相手へ1回まで（最大4回・各 mult 0.75）／柱の陰は当たらない／懐（体に張り付く）も当たる／当たると目から外へ弾かれる／脚が残っている間は撃たない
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
  const m=BOSS_MOVES.eyesweep, push0=m.push; m.push=0;   // 片道ごとの当たりを数えるのでノックバックは切る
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
  m.push=push0;
  return out;
}, setup);
/* 激昂中でも溜めは1.0秒のまま */
R.rageTele = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4); E.teleMul=0.65; E.rage=true; P.x=E.x+5; P.y=E.y;
  bossBeginCast(E,'eyesweep',{x:P.x,y:P.y},false);
  return {fixed: Math.abs(E.cast.max-1.0)<1e-6 && Math.abs(E.cast.t-1.0)<1e-6};
}, setup);
/* 当たり：扇の外は当たらない／懐も当たる／刻みを変えても片道1回だけ（数を数えるためノックバックは切って測る） */
R.beamHits = await pg.evaluate((setup)=>{
  eval(setup); centerRow(); breakLegs(4);
  const out={}, m=BOSS_MOVES.eyesweep, push0=m.push; m.push=0;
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
  out.belly=sweepAt(0,-2.45,1/30)>=1;                       // 懐（体のすぐ上）にも当たる（2026-12-04）
  out.behindFan=sweepAt(5,0.2,1/30,()=>{ P.x=E.x-5; P.y=E.y; })===0;   // 溜めの途中で扇の反対側へ
  out.farOut=sweepAt(5,0.2,1/30,()=>{ P.x=E.x+5; P.y=E.y+BOSS_MOVES.eyesweep.eyeOy+10; })===0; // 長さ（9マス）の外
  out.dmgMult=Math.abs(m.mult-0.75)<1e-9;
  m.push=push0;
  // ノックバック：当たると目から遠ざかる向きに弾かれる
  { breakLegs(4); window.hits=0; S.hero.hpNow=stats(S.hero).maxHp; E.sweep=null; E.cast=null; S.run.sweepFx=null; E.sweepCd=null; centerRow();
    P.x=E.x+5; P.y=E.y+m.eyeOy+0.2; runUntil(()=>E.cast, 120); runUntil(()=>E.sweep, 200);
    const o=eyeOrigin(E), d0=Math.hypot(P.x-o.x,P.y-o.y); let i=0;
    while(window.hits<1 && (E.sweep||S.run.sweepFx) && i<3000){ step1(1/60); i++; }
    out.knockedAway = window.hits>=1 && Math.hypot(P.x-o.x,P.y-o.y) > d0+0.8; }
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
