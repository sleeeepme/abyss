/* ヴェラ第二形態：仲間の攻撃が脚に当たるか／崩しゲージの溜まり方（2026-12-04 ユーザー指摘
   「ヴェラが部位破壊以外でブレイクする頻度を半分に。味方が部位に攻撃をしていないように見える」）。
   見るもの：
     allyHitsLegs   ボスを止めて、仲間だけ（主人公は離れて立つだけ）で40秒戦わせる。職ごとに、いずれかの脚のHPが減る
     allyBreaksLeg  仲間だけで脚が壊れる（ひとつ以上）職がある
     gainHalf       ヴェラの崩しは同じ手数で、他のボスの半分しか溜まらない（部位破壊の分は変えない）
     legBreakSame   脚を壊したときの崩しへの加算は他のボスと同じ */
import { boot, install, done } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R = {};
R.allyHitsLegs = await pg.evaluate(()=>{
  const out={}; let all=true, anyBroke=false;
  for(const job of ['warrior','knight','hunter','mage','rogue']){
    TH.run(10,{seed:44}); W.enemies.filter(x=>!x.boss).forEach(x=>x.dead=true); TH.immortal();
    const e=W.enemies.find(x=>x.uniqueBoss===10); bossChangeForm(e); if(S.run.formFx) S.run.formFx=null;
    e.moveCd=99; e.cd=99; e.cast=null; e.tele=0; e.ms=0; e._cf=1;
    S.hero.party=[]; const a=TH.ally(10, job, 10); a.hpNow=1e9; a.invuln=1e9; S.hero.party=[a];
    P.x=e.x-4.5; P.y=e.y+2; P._v2ok=null; a.x=P.x+0.5; a.y=P.y;
    const hp0=e.parts.map(p=>p.hp);
    for(let i=0;i<40*30;i++){ e.cd=99; e.moveCd=99; e.cast=null; e.tele=0; e.hp=e.maxHp; e.brk=0; e.down=Math.min(e.down||0,0); stepSim(1/30); }
    const lost=e.parts.map((p,i)=>hp0[i]-p.hp), broke=e.parts.filter(p=>p.broken).length;
    out[job]={lost:lost.map(Math.round), broke, bodyLost:Math.round(e.maxHp-e.hp)};
    if(!(lost.some(v=>v>0))) all=false;
    if(broke>0) anyBroke=true;
  }
  out.ok=all; out.anyBroke=anyBroke; return out;
});
R.allyBreaksLeg = R.allyHitsLegs.anyBroke;
R.gainHalf = await pg.evaluate(()=>{
  const gain=(uid, tier)=>{ TH.run(uid===10?10:20,{seed:44}); W.enemies.filter(x=>!x.boss).forEach(x=>x.dead=true);
    const e=W.enemies.find(x=>x.boss); if(uid===10) bossChangeForm(e); duelInit(e); e.brk=0; addBreak(e, 4); return e.brk; };
  const vera=gain(10), other=gain(20);
  return {vera, other, ok: Math.abs(vera*2-other)<1e-6 && other>0};
});
R.legBreakSame = await pg.evaluate(()=>{
  const leg=()=>{ const e=W.enemies.find(x=>x.boss); duelInit(e); e.brk=0; e.hp=e.maxHp; e.parts=e.parts||makeBossParts(e,'legs'); const p=e.parts[0]; partHit(e, 1e12, e.x+p.ox, e.y+p.oy, p); return e.brk; };
  TH.run(10,{seed:44}); W.enemies.filter(x=>!x.boss).forEach(x=>x.dead=true); const e1=W.enemies.find(x=>x.boss); bossChangeForm(e1); const v=leg();
  return {v, ok: Math.abs(v-DUEL.pt.leg*DUEL.brkGain)<1e-6};
});
await done(b, errs, R);
