// 道中の罠（traps.js）。すべて true = 期待どおり
import { boot, install, done } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R={};
const go = (depth,seed)=>`S.hero=newHero(); S.deepest=60; TH.run(${depth},{seed:${seed||41}}); S.hero.party=[]; setScreen('game');`;
// 出る・出ない
R.where = await pg.evaluate(()=>{
  const cnt=(d)=>{ S.hero=newHero(); S.deepest=60; TH.run(d,{seed:41}); return W.traps.length; };
  const out={d1:cnt(1)===0, d2:cnt(2)===0, d3:cnt(3)>0, d13:cnt(13)>0, arena10:cnt(10)===0, arena20:cnt(20)===0};
  for(const d of [5,15]){
    TH.run(d,{seed:41}); const fl=W.fl, st=fl.stair;
    const br=fl.rooms.find(rm=>st.x>=rm.x-1&&st.x<=rm.x+rm.w+1&&st.y>=rm.y-1&&st.y<=rm.y+rm.h+1);
    out['boss'+d]=!W.traps.some(t=>br && t.x>=br.x&&t.x<br.x+br.w&&t.y>=br.y&&t.y<br.y+br.h);
  }
  let startOk=true, stairOk=true, spaceOk=true, fcOk=true;
  for(const d of [3,6,13,23,33,43]) for(const sd of [1,2,3]){
    TH.run(d,{seed:sd}); const fl=W.fl, s=fl.start;
    for(const t of W.traps){ if(t.x>=s.x&&t.x<s.x+s.w&&t.y>=s.y&&t.y<s.y+s.h) startOk=false; if(Math.hypot(t.x-fl.stair.x,t.y-fl.stair.y)<3) stairOk=false; }
    for(let i=0;i<W.traps.length;i++) for(let j=i+1;j<W.traps.length;j++) if(Math.hypot(W.traps[i].x-W.traps[j].x,W.traps[i].y-W.traps[j].y)<4) spaceOk=false;
  }
  for(const d of [4,9,14]) for(const sd of [1,2,3,4,5]){ TH.run(d,{seed:sd}); if(W.traps.some(t=>t.k==='floorc')) fcOk=false; }
  return Object.assign(out,{startOk,stairOk,spaceOk,noFloorcOn4_9_14:fcOk});
});
// 乱数の独立
R.rng = await pg.evaluate(()=>{
  // 罠を置いても本編の乱数列が進まないこと（同じ回でも中身の種は回ごとに変わるので、列そのものを比べる）
  TH.run(13,{seed:7});
  RNG=mulberry32(12345); const n=spawnTraps(W.fl,13).length; const a=[RNG(),RNG(),RNG()].join();
  RNG=mulberry32(12345); const b2=[RNG(),RNG(),RNG()].join();
  return {same:a===b2 && n>0};
});
// 天井・採掘
R.ceil = await pg.evaluate(()=>{
  TH.run(13,{seed:41}); TH.clearEnemies(); P.invuln=0; const t=W.traps.find(x=>x.k==='ceil');
  const mx=stats(S.hero).maxHp; S.hero.hpNow=mx; P.x=t.x+0.3; P.y=t.y; TH.step(1.2);
  const hit=mx-S.hero.hpNow, rock=t.st==='rock';
  P.x=t.x+1.6; P.y=t.y; const blocked=!standableFor(t);
  function standableFor(t){ const x0=P.x; TH.move(0.6,-1,0); const moved=Math.abs(P.x-x0); return moved>1.0; }
  P.x=t.x+1.0; P.y=t.y; const near=!!nearOre(); startMine(nearOre()); TH.step(3);
  return {dmg:Math.abs(hit-mx*0.18)<=2, rock, blocksMove:blocked, nearRock:near, mined:t.st==='gone'||!W.traps.includes(t)};
});
// 床の崩落
R.floorc = await pg.evaluate(()=>{
  let f=null; for(let sd=1;sd<40&&!f;sd++){ TH.run(3,{seed:sd}); f=W.traps.find(x=>x.k==='floorc'); }
  if(!f) return {found:false};
  S.hero.party=[TH.ally(3,'warrior',1)]; TH.clearEnemies(); P.invuln=0; const d0=S.run.depth;
  P.x=f.x; P.y=f.y; TH.step(1.5);
  const fell=S.run.depth===d0+1, absent=livingParty().length===0;
  TH.step(12.0); const still=livingParty().length===0; TH.step(3.5);
  const back=livingParty().length===1, a=S.hero.party[0];
  return {found:true, fell, absentFirst:absent&&still, presentAfter:back, noStuckFall:!P.fallAnim&&!a.fallAnim, invuln:P.invuln>=0};
});
// 格子
R.gate = await pg.evaluate(()=>{
  let g=null; for(let sd=1;sd<60&&!g;sd++){ TH.run(13,{seed:sd}); g=W.traps.find(x=>x.k==='gate'); }
  if(!g) return {found:false};
  TH.clearEnemies(); TH.immortal();
  const s=g.axis==='x'?[1,0]:[0,1];
  P.x=g.x-s[0]*1.6; P.y=g.y-s[1]*1.6; TH.step(0.1); P.x=g.x+s[0]*1.6; P.y=g.y+s[1]*1.6; TH.step(1.2);
  const closed=g.st==='closed', solid=trapSolid(g.tiles[0][0]+0.5,g.tiles[0][1]+0.5);
  for(let i=0;i<6;i++){ trapHitAt(g.x,g.y,0.2); TH.step(0.2); }
  const broken=g.st==='broken';
  // 自動で上がる
  TH.run(13,{seed:g.seed||1}); 
  return {found:true, closed, solid, broken};
});
R.gateAuto = await pg.evaluate(()=>{
  let g=null; for(let sd=1;sd<60&&!g;sd++){ TH.run(13,{seed:sd}); g=W.traps.find(x=>x.k==='gate'); }
  if(!g) return {found:false};
  TH.clearEnemies(); TH.immortal(); const s=g.axis==='x'?[1,0]:[0,1];
  P.x=g.x-s[0]*1.6; P.y=g.y-s[1]*1.6; TH.step(0.1); P.x=g.x+s[0]*1.6; P.y=g.y+s[1]*1.6; TH.step(1.2);
  TH.step(TRAPS.gate.auto+1); return {found:true, up:g.st==='up'};
});
// 層の仕掛け
R.gim = await pg.evaluate(()=>{
  const out={};
  const pickT=(depth,k)=>{ for(let sd=1;sd<40;sd++){ TH.run(depth,{seed:sd}); TH.clearEnemies(); const t=W.traps.find(x=>x.k===k); if(t) return t; } return null; };
  const prep=()=>{ S.hero.hpNow=stats(S.hero).maxHp; P.invuln=0; };
  let t=pickT(3,'sand'); if(t){ prep(); P.x=t.x; P.y=t.y; TH.step(1.0); out.sand=P.sandT>0; draw(); }
  t=pickT(13,'flood'); if(t){ prep(); P.x=t.x; P.y=t.y; const x0=P.x,y0=P.y; TH.step(2.0); out.flood=Math.hypot(P.x-x0,P.y-y0)>1.5; }
  t=pickT(23,'root'); if(t){ prep(); P.x=t.x; P.y=t.y; TH.step(0.8); out.root=P.rootT>0; }
  t=pickT(33,'arrow'); if(t){ prep(); P.x=t.x; P.y=t.y; const h=S.hero.hpNow; TH.step(1.5); out.arrow=S.hero.hpNow<h; }
  t=pickT(43,'steam'); if(t){ prep(); P.x=t.x; P.y=t.y; const h=S.hero.hpNow; TH.step(5); out.steam=S.hero.hpNow<h; }
  t=pickT(53,'vanish'); if(t){ prep(); P.x=t.x; P.y=t.y; t.cyc=TRAPS.vanish.solid-0.1; const h=S.hero.hpNow; TH.step(2.0); out.vanish=S.hero.hpNow<h; }
  return out;
});
// ランタンの危険の気配
R.lantern = await pg.evaluate(()=>{
  TH.run(13,{seed:41}); TH.clearEnemies(); const t=W.traps.find(x=>x.k==='ceil'); W.seen.forEach(r=>r.fill(0));
  const lit=lanternLitR(), m=lanternSenseMul(); const d=Math.min(2.4*m, Math.max(lit+0.3,0.5));
  P.x=t.x+d; P.y=t.y; LAN.alert=null; lanternScan();
  return {alert: d<=2.5*m && d>lit ? (LAN.alert&&LAN.alert.kind==='danger') : true};
});
// 描画（全層・全状態）
R.draw = await pg.evaluate(()=>{
  let threw=null;
  try{
    for(const d of [3,13,23,33,43,53]){
      TH.run(d,{seed:41}); TH.clearEnemies(); W.seen.forEach(r=>r.fill(1)); TH.immortal();
      for(const t of W.traps){
        const sts=t.k==='ceil'?['armed','tele','rock']:t.k==='gate'?['open','warn','closed']:t.k==='floorc'?['idle','creak']:['armed','tele','cool'];
        for(const s of sts){ t.st=s; t.t=0.3; if(t.k==='steam'||t.k==='vanish') t.cyc=(s==='tele'?2.4:s==='cool'?3.4:0.5); P.x=t.x; P.y=t.y; P.sandT=1; P.rootT=1; draw(); }
      }
    }
  }catch(e){ threw=e.message; }
  return {noThrow:threw===null};
});
await done(b, errs, R);
