import {boot,install,done} from './_h.mjs';
import assert from 'node:assert/strict';
const {b,pg,errs}=await boot();await install(pg);const R={};
try{
R.dash=await pg.evaluate(()=>{
  S.upg={}; S.tutDash=false; _tutPend=null; _tutQueue.length=0;
  TH.run(1,{seed:4});const locked=_tutPend!=='dash';
  S.upg.dash=1; TH.run(1,{seed:4}); W.enemies=[];
  _banner=null;_notifQ=[];_notifT=0;_feelHold=0;
  tickTut(1);const shown=_tutOpen==='dash' && S.tutDash && gamePaused();
  closeTut();TH.run(1,{seed:4});const once=_tutPend!=='dash';
  return {locked,shown,once,ok:locked&&shown&&once};
});
R.balance=await pg.evaluate(()=>{
  TH.run(10,{seed:2});const e=W.enemies.find(e=>e.boss);duelInit(e);
  e.phase=1;e.brkN=0;e.brkMax=duelBrkMax(e);e.brk=0;e.broken=0;e.down=0;
  addBreak(e,10);const gain=Math.abs(e.brk-7)<1e-9;
  e.down=2; const down=duelVuln(e);e.broken=2;const both=duelVuln(e);
  e.down=0;const broken=duelVuln(e);e.broken=0;e.recover=0;
  const normal=duelVuln(e);
  const parts=makeBossParts({...e,maxHp:8000},'legs');
  const legs=parts.length===4 && parts.every(p=>p.max===1000 && p.hp===1000);
  return {gain,down,broken,both,normal,legs,ok:gain&&legs&&down===1.5&&both===1.5&&broken===1.5&&normal===1};
});
R.undead=await pg.evaluate(()=>{
  TH.run(4,{seed:3});W.enemies=[]; W.drops=[]; S.hero.boons=[];S.hero.party=[];
  const e=spawnEnemies(W.fl,4).find(e=>!e.boss&&!e.uniq&&!e.undying);
  Object.assign(e,{fam:FAMILY.find(f=>f.id==='undead'),elite:false,aff:[],lv:10,swarmling:false,noXp:false,noDrop:false,x:P.x+1,y:P.y});
  W.enemies=[e];const original=grantXp;const earned=[];grantXp=x=>{earned.push(x);return x;};
  const gold=S.run.gold,sp=S.shards;
  try{
    killEnemy(e);const corpse=W.risen.length===1&&W.risen[0].e===e&&e.dead&&!e.pixelBurst;
    tickRisen(59);const waits=e.dead;
    tickRisen(1.1);const revived=!e.dead&&e.hp===e.maxHp&&W.enemies.filter(x=>x===e).length===1;
    killEnemy(e);
    const onlyXp=S.run.gold===gold&&S.shards===sp&&W.drops.length===0&&earned.length===2&&earned.every(x=>x===16);
    const bossExcluded=!canRise({...e,boss:true}),revenantExcluded=!canRise({...e,revenant:true});
    return {corpse,waits,revived,onlyXp,bossExcluded,revenantExcluded,earned,ok:corpse&&waits&&revived&&onlyXp&&bossExcluded&&revenantExcluded};
  }finally{grantXp=original;}
});
R.labels=await pg.evaluate(()=>{
  const sword=genBaseItem('sword',1,0);sword.ident=false;
  const hidden=itemName(sword).includes(baseOf(sword).nm)&&!itemName(sword).includes('武器');
  sword.ident=true;const known=itemSubLine(sword).includes(baseOf(sword).nm);
  updateHUD();const hud=el('dsub').textContent;renderTown();
  const sp=el('hub-sp').textContent.includes('SP')&&!el('hub-sp').textContent.includes('◆');
  return {hidden,known,sp,ok:hidden&&known&&sp};
});
await pg.evaluate(()=>{
  setScreen('game');W.enemies=[];W.seen.forEach(r=>r.fill(1));
  const e=W.risen[0].e;e.x=P.x+1;e.y=P.y+1;
  S.tutArtEquipPending=true;S.tutArtEquipSeen=false;_artNamePend=null;
  document.querySelectorAll('.modal.on').forEach(n=>n.classList.remove('on'));
  updateHUD();draw();
});
await pg.waitForTimeout(450);
await pg.screenshot({path:'/tmp/abyss-dec02-corpse-guide.png'});
R.guide=await pg.evaluate(()=>{
  const n=document.querySelector('.art-guide-note'),r=n.getBoundingClientRect(),btn=el('statbtn').getBoundingClientRect();
  const visible=getComputedStyle(n).display!=='none'&&r.left>=0&&r.right<=btn.left&&r.top>=0;
  openStat();const cleared=!S.tutArtEquipPending&&S.tutArtEquipSeen;closeStat();updateHUD();
  return {visible,cleared,ok:visible&&cleared};
});
assert.deepEqual(errs,[]);
for(const [name,r] of Object.entries(R))assert.equal(r.ok,true,JSON.stringify({name,...r}));
}finally{await done(b,errs,R);}
