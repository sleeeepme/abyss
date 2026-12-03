import assert from 'node:assert/strict';
import { boot, install, done } from './_h.mjs';

const {b,pg,errs}=await boot();
await install(pg);
const R=await pg.evaluate(()=>{
  TH.run(6,{seed:42}); setScreen('game');
  const base=W.enemies.find(e=>!e.moss&&!e.uniq&&!e.boss);
  const x=W.fl.start.cx+.5,y=W.fl.start.cy+.5;
  for(let j=-4;j<=4;j++) for(let i=-5;i<=6;i++) W.fl.g[Math.floor(y)+j][Math.floor(x)+i]=T.FLOOR;
  W.seen.forEach(row=>row.fill(1)); W.npc=null; W.arts=[]; TH.immortal();
  function stage(family,arch,dist){
    const a=ARCH.find(a=>a.id===arch),fam=FAMILY.find(f=>f.id===family)||{...FAMILY[0],id:family};
    const e={...base,fam,arch:a,name:zakoName(family,arch)||'苔玉',x,y,cd:0,tele:0,ms:a.ms,st:{},bu:{},trait:null};
    P.x=x+dist; P.y=y; P.atkCd=999; W.enemies=[e]; W.fx=[]; S.hero.party=[];
    enemyUpdate(e,1/60);
    return e;
  }
  function tick(e,sec){ for(let i=0;i<Math.ceil(sec*60);i++) enemyUpdate(e,1/60); }
  const results={},has=(name,pass)=>{results[name]={ok:!!pass};};
  const range=(family,arch)=>STONE_MOVES[family][arch].reach*.78;
  for(const [fam,row] of Object.entries(STONE_MOVES)){
    for(const [arch,m] of Object.entries(row)){
      const e=stage(fam,arch,range(fam,arch)),c=e.stoneCast;
      if(!c){ has(e.name,false); continue; }
      e.frz=.2; enemyUpdate(e,.1);
      const held=e.tele===m.wind;
      e.frz=0;
      draw();
      P.y+=5; // 横へ動いても予告した向き・地点は変わらない
      tick(e,m.wind+.015);
      let ok=false;
      if(m.kind==='charge'){
        for(let i=0;i<90 && e.stoneRun;i++) enemyUpdate(e,1/60);
        ok=e.x>x+2 && Math.abs(e.y-y)<.01;
      }else if(m.kind==='shots'){
        const bolts=W.fx.filter(f=>f.t==='bolt');
        ok=bolts.length===m.angles.length && bolts.every((f,i)=>Math.abs(Math.atan2(f.vy,f.vx)-m.angles[i])<.001 && f.from===e);
      }else{
        const fx=W.fx.find(f=>f.t==='stoneImpact');
        ok=fx && fx.x===c.x && fx.y===c.y && !fx.hit.includes('hero') && (!m.retreat || e.recoil>0);
      }
      has(e.name,held && ok);
    }
  }
  let e=stage('undead','turret',3);
  P.x=x+1;
  tick(e,1);
  has('祈りの輪の内側に入れる',!W.fx[0].hit.includes('hero'));
  e=stage('undead','turret',3); tick(e,1);
  has('輪の帯は命中',W.fx[0].hit.includes('hero'));
  e=stage('slime','turret',3); P.y+=2; tick(e,.88);
  const pool=W.fx.find(f=>f.t==='stoneImpact');
  P.y=y; e.dead=true; TH.step(.2);
  P.y+=2; TH.step(.1); P.y=y; TH.step(.2);
  has('泥は遅れて踏んでも一人一度',pool.hit.filter(k=>k==='hero').length===1);
  TH.step(1.4);
  has('泥は消える',!W.fx.includes(pool));
  e=stage('slime','rush',1.7);
  const ally=TH.ally(6,'knight',20); S.hero.party=[ally]; ally.x=x+1.2; ally.y=y;
  const hp=ally.hpNow;
  tick(e,.66);
  has('前方の仲間に実ダメージ',ally.hpNow<hp);
  e=stage('slime','range',5); tick(e,1.4);
  has('蛇は射撃後に横へ回る',Math.abs(e.y-y)>.3);
  e=stage('beast','range',5); W.arts=[{kind:'skdecoy',t:2,lure:8,x,y:y+3}];
  e.stoneCast=null; e.stoneCd=0; e.tele=0; e.cd=0; enemyUpdate(e,1/60);
  has('身代わりへ照準',Math.abs(e.stoneCast.angle-Math.PI/2)<.001);
  W.arts=[];
  const wallX=Math.floor(x)+2,wallY=Math.floor(y);
  W.fl.g[wallY][wallX]=T.WALL;
  e=stage('beast','swarm',1);
  const end=x+e.stoneCast.length;
  tick(e,1.15);
  has('猪は壁で予告と突進が止まる',end<wallX && Math.abs(e.x-end)<.01 && e.stoneRest>0);
  e=stage('beast','turret',3); has('壁越しに足元を指定しない',!e.stoneCast);
  W.fl.g[wallY][wallX]=T.FLOOR;
  e=stage('beast','turret',3); tick(e,2.5);
  has('固有技の間に通常射撃',e.tele>0 && !e.stoneCast);
  tick(e,2.35);
  has('固有技を再び使う',!!e.stoneCast);
  has('特殊個体は対象外',['boss','elite','uniq','intruder','revenant','summoned','mirror','pinned'].every(k=>!mobMoveFor({...e,[k]:true})));
  TH.floor(10); has('10Fはボス戦',W.enemies.some(e=>e.boss)&&W.enemies.every(e=>!mobMoveFor(e)));
  TH.floor(11); has('11Fでも蛙の足元狙いを引き継ぐ',mobMoveFor(e)===STONE_MOVES.beast.turret);
  return results;
});
const saved=await pg.evaluate(()=>{
  ABYSS_SAVE.continue();
  TH.run(1,{seed:3}); setScreen('game'); el('m-help').classList.add('on'); pauseGame(true);
  const e=W.enemies.find(e=>e.fam.id==='beast' && e.arch.id==='swarm');
  const room=W.fl.rooms.find(r=>r.w>=8 && r.h>=5);
  e.x=room.cx-1.4; e.y=room.cy; P.x=e.x+2.5; P.y=e.y;
  W.enemies=[e]; W.npc=null; W.arts=[]; e.cd=0;
  enemyUpdate(e,1/60); enemyUpdate(e,.24);
  ABYSS_SAVE.afterAction();
  return {tele:e.tele,length:e.stoneCast.length,saved:ABYSS_SAVE.info().revision>0};
});
await pg.reload(); await pg.waitForFunction(()=>ABYSS_SAVE.info().ready);
const resumed=await pg.evaluate(()=>{
  ABYSS_SAVE.continue();
  const e=W.enemies[0], tele=e.tele,length=e.stoneCast.length;
  enemyUpdate(e,tele+.001);
  return {tele,length,running:!!e.stoneRun};
});
R['通常出現した猪が保存時の予告から突進を再開']={saved,resumed,ok:saved.saved && resumed.running &&
  resumed.tele===saved.tele && resumed.length===saved.length};
await done(b,errs,R);
assert.deepEqual(errs,[]);
assert.deepEqual(Object.keys(R).filter(k=>!R[k].ok),[]);
