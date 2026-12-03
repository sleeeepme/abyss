// レベルアップで喜ぶ（2026-12-03）：小さく2回跳ねる（描画のずらしだけ）＋音符。近くの仲間は遅れて1回
import { boot, install, done } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R={};
R.hero = await pg.evaluate(()=>{
  S.hero=newHero(); TH.run(4,{seed:21}); S.hero.party=[]; setScreen('game'); TH.immortal(); TH.clearEnemies();
  W.fx=[]; W.pops=[];
  const x0=P.x, y0=P.y;
  const before=cheerLift(P), json0=JSON.stringify(S.hero).includes('cheer');
  addXp(S.hero, xpNeed(S.hero.lv)+xpNeed(S.hero.lv+1), true);        // 2つ上がる（始め直すだけ）
  const started=!!P.cheer && P.cheer.kind==='main';
  const notes=W.fx.filter(f=>f.t==='cheernote').length;
  const json1=JSON.stringify(S.hero).includes('cheer') || JSON.stringify(P).includes('cheer');
  let maxLift=0, sawRise=false; const lifts=[];
  for(let i=0;i<20;i++){ draw(); const l=cheerLift(P); lifts.push(l); maxLift=Math.max(maxLift,l);
    if(l>0){ sawRise = sawRise || (P._dwy < P.y); } TH.step(0.05); }
  return {zeroBefore: before===0, started, oneNote: notes===1, notInSave: !json0 && !json1,
          rises: sawRise, peak5: maxLift===5, posSame: P.x===x0 && P.y===y0,
          gapBetween: lifts.slice(5,8).includes(0),   // 2回の間で一度つく
          endsZero: cheerLift(P)===0 && !P.cheer};
});
R.gone = await pg.evaluate(()=>{
  TH.step(1.0);
  return {noNote: !W.fx.some(f=>f.t==='cheernote' && f.life>0), noCheer: !P.cheer};
});
R.party = await pg.evaluate(()=>{
  S.hero=newHero(); TH.run(8,{seed:23}); setScreen('game'); TH.immortal(); TH.clearEnemies();
  const a1=TH.ally(8,'knight',10), a2=TH.ally(8,'mage',10), a3=TH.ally(8,'hunter',10);
  S.hero.party=[a1,a2,a3]; a1.x=P.x+2; a1.y=P.y; a2.x=P.x+3; a2.y=P.y+1; a3.x=P.x+12; a3.y=P.y; a2.hpNow=allyStats(a2).maxHp;
  W.fx=[];
  addXp(S.hero, xpNeed(S.hero.lv)+1, true);
  const near=a1.cheer && a1.cheer.kind==='join', far=!a3.cheer, delayed=cheerLift(a1)===0;
  const notesHero=W.fx.filter(f=>f.t==='cheernote' && f.who===P).length;
  // 遅れて跳ねる：0.15秒後から
  const seq=[]; for(let i=0;i<12;i++){ seq.push(cheerLift(a1)); TH.step(0.05); }
  const joinLift = Math.max(...seq);
  // 仲間のレベルアップ：本人に main、主人公が近ければ join
  W.fx=[]; S.hero.party.forEach(a=>{ a.cheer=null; }); P.cheer=null;
  a2.dead=false; const a2x=a2.x;
  addXp(a2, xpNeed(a2.lv)+1, false);
  const own=a2.cheer && a2.cheer.kind==='main';
  const noteOwn=W.fx.filter(f=>f.t==='cheernote' && f.who===a2).length===1 && W.fx.filter(f=>f.t==='cheernote').length===1;
  const heroJoin=P.cheer && P.cheer.kind==='join';
  let thrown=null; try{ for(let i=0;i<4;i++) draw(); }catch(e){ thrown=e.message; }
  // 死んだ仲間・遠い仲間・動きを減らす設定では跳ねない
  const dead=TH.ally(8,'knight',5); dead.dead=true; dead.x=P.x+1; dead.y=P.y; S.hero.party.push(dead);
  addXp(S.hero, xpNeed(S.hero.lv)+1, true);
  return {nearJoin: !!near, farNone: far, delayedStart: delayed, joinPeak3: joinLift===3, ownMain: !!own, oneNoteOwn: noteOwn,
          heroJoin: !!heroJoin, drawsFine: thrown===null, heroNote: notesHero===1,
          deadNone: !dead.cheer, a2Still: a2.x===a2x};
});
R.reduced = await pg.evaluate(()=>{
  S.hero=newHero(); TH.run(4,{seed:24}); S.hero.party=[]; setScreen('game'); W.fx=[];
  const orig=Object.getOwnPropertyDescriptor(FEEL_REDUCED.__proto__,'matches');
  let lift=null, note=0;
  try{
    Object.defineProperty(FEEL_REDUCED,'matches',{get:()=>true,configurable:true});
    addXp(S.hero, xpNeed(S.hero.lv)+1, true); TH.step(0.15);
    lift=cheerLift(P); note=W.fx.filter(f=>f.t==='cheernote').length;
  } finally { delete FEEL_REDUCED.matches; }
  return {noHop: lift===0, noteStill: note===1};
});
await done(b, errs, R);
