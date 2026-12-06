import assert from 'node:assert/strict';
import {boot,install,done} from './_h.mjs';

const {b,pg,errs}=await boot();
await install(pg);
const R=await pg.evaluate(()=>{
  const results={}, samples=new Map();
  const check=(name,condition)=>{results[name]={ok:!!condition};};
  TH.run(11,{seed:37});
  for(const depth of [11,15,19]){
    for(let seed=1;seed<=32;seed++){
      RNG=mulberry32(seed*157+depth);
      const fl=genFloor(depth);
      for(const e of [...spawnEnemies(fl,depth),...spawnMoss(fl,depth)]){
        if(!e.boss && !e.elite && !e.uniq) samples.set(e.fam.id+'/'+e.arch.id,e);
      }
    }
  }
  TH.floor(19); setScreen('game'); TH.immortal();
  const f=W.fl, cx=Math.floor(f.W/2), cy=Math.floor(f.H/2), x=cx+.5, y=cy+.5;
  for(let j=-6;j<=6;j++) for(let i=-7;i<=7;i++) f.g[cy+j][cx+i]=T.FLOOR;
  W.haz={kind:'water',g:Array.from({length:f.H},()=>new Uint8Array(f.W))};
  W.npc=null; S.hero.party=[]; W.arts=[]; W.seen.forEach(r=>r.fill(1));
  function stage(key,dist,opts={}){
    const e={...samples.get(key),x,y,tele:0,cd:0,st:{},bu:{},trait:null,aqua:false,...opts};
    P.x=x+dist; P.y=y; W.enemies=[e]; W.fx=[]; enemyUpdate(e,1/60); return e;
  }
  function fire(e){enemyUpdate(e,e.tele+.001);}
  const lastImpact=()=>W.fx.filter(f=>f.t==='stoneImpact').at(-1);
  function moveCoverage(move,cast,impact=false){
    const camX=P.x*TS-innerWidth/2, camY=P.y*TS-innerHeight/2;
    drawStoneMoveTelegraph(move,cast,camX,camY,.5,impact);
    return (px,py)=>teleCovAt(px*TS-camX,py*TS-camY);
  }
  check('通常出現した24種とシルトモスを収集',samples.size===25);
  for(const [key,sample] of samples){
    const m=mobMoveFor(sample);
    const e=stage(key,m.reach*.76);
    const tele=e.tele; e.frz=.2; enemyUpdate(e,.1); e.frz=0;
    const marked=e.stoneCast && e.tele===tele && tele===m.wind;
    if(marked){draw(); fire(e); draw();}
    check(sample.name,marked && (m.kind==='charge'?e.stoneRun:m.kind==='shots'?
      W.fx.filter(f=>f.t==='bolt').length===m.angles.length:lastImpact()?.move===m));
  }
  let e=stage('armor/turret',3);
  fire(e);
  const first=lastImpact();
  const phase=e.stoneCast?.second && !first.hit.includes('hero');
  P.x=x+1; fire(e);
  check('鐘の外輪は懐へ移ると回避',phase && !lastImpact().hit.includes('hero') && !e.stoneCast);
  e=stage('armor/turret',3); fire(e); fire(e);
  check('外輪に残ると命中',lastImpact().hit.includes('hero'));
  // 主人公を右へ逃がしても、左側の音源へ戻り、壁と淵を迂回して集合する。
  const bell=stage('armor/turret',3);
  const listener=(key,dx,dy,extra={})=>({...samples.get(key),x:x+dx,y:y+dy,
    state:'idle',tele:0,cd:0,st:{},bu:{},aqua:false,trait:null,...extra});
  const walker=listener('armor/rush',5,0), hopper=listener('slime/turret',4,1);
  const busy=listener('undead/range',4,-1,{tele:.4}), later=listener('slime/range',9,0);
  const boss=listener('armor/swarm',4,0,{boss:true});
  const locked=listener('armor/rush',-3,0);
  const blocked=[[cx-4,cy],[cx-2,cy],[cx-3,cy-1],[cx-3,cy+1],[cx+2,cy]];
  for(const [i,j] of blocked) f.g[j][i]=T.WALL;
  W.haz.g[cy+1][cx+2]=3;
  W.enemies=[bell,walker,hopper,busy,later,boss,locked];
  P.x=x+17;
  enemyUpdate(bell,.1);
  check('構えただけでは集合しない',W.enemies.every(o=>!o.bellRally));
  fire(bell);
  check('一拍目が届く敵だけに集合先が付く',walker.bellRally && hopper.bellRally && busy.bellRally &&
    !bell.bellRally && !locked.bellRally && !later.bellRally && !boss.bellRally);
  enemyUpdate(busy,.2);
  check('予告中の敵は攻撃を終えてから向かう',busy.tele>0 && busy.x===x+4 && busy.y===y-1);
  later.x=x+4; fire(bell);
  check('二拍目で範囲に入った敵も反応',!!later.bellRally);
  let onFloor=true,hopped=false,detour=false;
  for(let i=0;i<360;i++){
    for(const mob of [walker,hopper]) enemyUpdate(mob,1/60);
    hopped ||= !!hopper.hop;
    detour ||= walker.y<y-.6;
    onFloor &&= [walker,hopper].every(mob=>standable(mob.x,mob.y));
  }
  check('鐘の周囲に歩行と跳躍で集合し通常行動に復帰',onFloor && hopped && detour &&
    [walker,hopper].every(mob=>!mob.bellRally && Math.hypot(mob.x-x,mob.y-y)<1.5));
  for(const [i,j] of blocked) f.g[j][i]=T.FLOOR;
  W.haz.g[cy+1][cx+2]=0;
  e=stage('flame/turret',3); fire(e);
  check('火の環の中央は安全',!lastImpact().hit.includes('hero'));
  const ash=lastImpact(); P.y+=1.1; TH.step(.10); TH.step(.10);
  check('残火は入った相手に一度',ash.hit.filter(k=>k==='hero').length===1);
  e=stage('flame/swarm',3); fire(e); P.y+=2;
  for(let i=0;i<90 && e.stoneRun;i++) enemyUpdate(e,1/60);
  const landing=e.stoneCast?.second && Math.abs(e.stoneCast.x-e.x)<.001;
  P.x=e.x; P.y=e.y; fire(e);
  check('牡羊は止まった地点を予告してから踏み鳴らす',landing && lastImpact().hit.includes('hero') && e.stoneRest>0);
  e=stage('flame/range',4); fire(e);
  const firstBolt=W.fx.filter(f=>f.t==='bolt').at(-1);
  e.cd=0; e.stoneCd=0; enemyUpdate(e,.01); fire(e);
  check('蝙蝠は二発目の射線を左右交互に変える',firstBolt.vy>0 && W.fx.at(-1).vy<0);
  e=stage('frost/range',4);
  let covered=moveCoverage(mobMoveFor(e),e.stoneCast);
  check('平行線の予告は左右の帯だけを塗る',covered(x+4,y-.82) && !covered(x+4,y) && covered(x+4,y+.82));
  fire(e);
  check('氷の平行線の中央は通れる',!lastImpact().hit.includes('hero'));
  e=stage('frost/range',4); P.y+=.82; fire(e);
  check('平行線の片側へ移ると命中',lastImpact().hit.includes('hero'));
  e=stage('frost/turret',3); P.x+=.75; P.y+=.75; fire(e);
  check('足元の十字は斜めへ抜ける',!lastImpact().hit.includes('hero'));
  e=stage('frost/turret',3); fire(e);
  const cross=lastImpact();
  check('十字の重なりでも一度',cross.hit.filter(k=>k==='hero').length===1);
  covered=moveCoverage(cross.move,cross,true);
  check('十字の着弾は四方向の腕を塗り、斜めを空ける',
    covered(x+4,y) && covered(x+2,y) && covered(x+3,y+1) && covered(x+3,y-1) && !covered(x+3.75,y+.75));
  f.g[cy][cx+2]=T.WALL;
  e=stage('armor/swarm',1); const length=e.stoneCast.lanes[0].length; P.x=x+3;
  fire(e); check('倒れる柱は壁の手前まで',length<=1.5 && !lastImpact().hit.includes('hero') && e.stoneRest>0);
  f.g[cy][cx+2]=T.FLOOR;
  W.haz.g[cy][cx]=1;
  e=stage('frost/rush',2,{aqua:true});
  check('水に馴染む個体は浅瀬でも予告が0.40秒以上',e.tele===.40 && e.cd<1.5);
  W.haz.g[cy][cx]=0; e=stage('frost/rush',2,{aqua:true});
  check('岸では通常の予告秒数',e.tele===SUMP_MOVES.frost.rush.wind);
  e=stage('armor/turret',3,{hop:{t:0,x0:x,y0:y,x1:x+.6,y1:y,sec:.30}});
  const noCast=!e.stoneCast && e.hop.t>0;
  enemyUpdate(e,.4); enemyUpdate(e,.02);
  check('跳躍は着地してから構える',noCast && !e.hop && e.stoneCast?.x===e.x);
  const pair=spawnSlaters(f,19).slice(0,2); W.enemies=pair; P.x=x+3; P.y=y;
  pair.forEach(s=>{Object.assign(s,{x,y,cd:1});enemyUpdate(s,.1);});
  check('同じ群れが左右から詰める',pair.length===2 && (pair[0].y-y)*(pair[1].y-y)<0 && pair.every(s=>s.x>x));
  TH.floor(20); check('20Fのボスは専用AI',W.enemies.length>=2 && W.enemies.every(e=>!mobMoveFor(e)));
  TH.floor(21); check('21Fで水の技を持ち越さない',!mobMoveFor(samples.get('armor/turret')));
  return results;
});
const saved=await pg.evaluate(()=>{
  ABYSS_SAVE.continue(); TH.run(15,{seed:5}); setScreen('game');
  pauseGame(true); el('m-help').classList.add('on');
  const base=W.enemies.find(e=>!e.boss && !e.elite && !e.uniq);
  const e={...base,arch:ARCH.find(a=>a.id==='turret'),fam:FAMILY.find(f=>f.id==='armor'),
    x:W.fl.start.cx+.5,y:W.fl.start.cy+.5,cd:0,aqua:false};
  const helper={...base,arch:ARCH[0],x:e.x+2.2,y:e.y,state:'idle'};
  W.enemies=[e,helper]; W.npc=null; W.arts=[]; P.x=e.x+1; P.y=e.y; TH.immortal();
  enemyUpdate(e,.01); enemyUpdate(e,e.tele+.01); enemyUpdate(e,.16);
  ABYSS_SAVE.afterAction();
  return {second:e.stoneCast?.second,tele:e.tele,x:e.stoneCast?.x,route:helper.bellRally,saved:ABYSS_SAVE.info().revision>0};
});
await pg.reload(); await pg.waitForFunction(()=>ABYSS_SAVE.info().ready);
const resumed=await pg.evaluate(()=>{
  ABYSS_SAVE.continue();
  const e=W.enemies[0], c=e.stoneCast, tele=e.tele;
  const route=W.enemies[1].bellRally;
  P.x=e.x+3; P.y=e.y; enemyUpdate(e,tele+.01);
  const effects=W.fx.filter(f=>f.t==='stoneImpact' && f.move.inner);
  return {second:c?.second,tele,x:c?.x,route,fired:effects.length===1 && effects[0].hit.includes('hero')};
});
R['鐘の二拍目を保存再開して一度だけ発動']={ok:saved.saved && saved.second && resumed.second &&
  saved.tele===resumed.tele && saved.x===resumed.x && resumed.fired};
R['集合経路も保存再開できる']={ok:!!saved.route && JSON.stringify(saved.route)===JSON.stringify(resumed.route)};
await done(b,errs,R);
assert.deepEqual(errs,[]);
assert.deepEqual(Object.keys(R).filter(k=>!R[k].ok),[]);
