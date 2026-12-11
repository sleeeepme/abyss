/* 灯り（蛍石）の仕様。
   ・明るさ 1〜10。10 が今までの明るさ。10→9 だけ LIGHT_FIRST 秒、そこから LIGHT_STEP 秒ごとに 1 段暗くなり、1 より下がらない
   ・味方1人・眷属1体につき +1（上限 10）
   ・蛍石を拾う／商人から買うと新しい灯り（10）に替わる
   ・巡回者は「明るさ1で過ごした時間」で来る（潜った時間ではない）
   ・灯りの外の敵は黒い影、明るさ3以下では見えない */
import { boot, install, done } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R = {};

R.lightDecays = await pg.evaluate(()=>{
  TH.run(8,{seed:3}); S.hero.party=[];
  const start = lightLevel();
  S.run.elapsed += LIGHT_FIRST - 1;  const stillFull = lightLevel();   // 2分近くはまだ10
  S.run.elapsed += 2;                const after1 = lightLevel();      // 3分で9
  S.run.elapsed += lightStep()*2;     const after3 = lightLevel();      // そこから90秒ごと
  S.run.elapsed += lightStep()*20;    const floor = lightLevel();
  return {start, stillFull, after1, after3, floor, ok: start===10 && stillFull===10 && after1===9 && after3===7 && floor===1};
});

R.lightStepEarly = await pg.evaluate(()=>{
  TH.run(8,{seed:3});
  const r=[1,3,4,9].map(n=>{ S.runs=n; return lightStep(); });
  return {early: r[0]===LIGHT_STEP_EARLY && r[1]===LIGHT_STEP_EARLY, later: r[2]===LIGHT_STEP && r[3]===LIGHT_STEP, slower: LIGHT_STEP_EARLY>LIGHT_STEP};
});
R.guaranteedStone = await pg.evaluate(()=>{
  startRun(3); const n3=W.drops.filter(d=>d.stone).length;
  startRun(4); const n4=W.drops.filter(d=>d.stone).length;
  return {onFloor3: n3>=1, notFloor4: n4===0};
});

R.alliesAndKinAdd = await pg.evaluate(()=>{
  TH.run(8,{seed:3}); S.hero.party=[];
  S.run.stoneAt = S.run.elapsed - lightAgeFor(5) - 1;          // 灯りそのものは 5
  const alone = lightLevel();
  const a1=TH.ally(8,'knight',10), a2=TH.ally(8,'mage',10); S.hero.party.push(a1,a2);
  const withTwo = lightLevel();
  S.hero.boons = (S.hero.boons||[]).concat([{id:'kin',rar:'common'}]);
  const withKin = lightLevel();
  S.run.stoneAt = S.run.elapsed;                              // 新しい灯り
  const capped = lightLevel();
  S.hero.boons = S.hero.boons.filter(x=>x.id!=='kin'); S.hero.party=[];   // 後の検査に持ち越さない
  return {alone, withTwo, withKin, capped, ok: alone===5 && withTwo===7 && withKin===8 && capped===10};
});

R.stonePickupResets = await pg.evaluate(()=>{
  TH.run(8,{seed:3}); S.hero.party=[];
  S.run.elapsed += lightAgeFor(2) + 1; const before = lightLevel();
  W.drops.push({x:P.x, y:P.y, stone:true});
  autoPickup();
  return {before, after: lightLevel(), ok: before===2 && lightLevel()===10 && !W.drops.some(d=>d.stone)};
});

R.merchantSellsStone = await pg.evaluate(()=>{
  TH.run(12,{seed:3}); S.hero.party=[];
  let m=null; for(let i=0;i<200 && !m;i++) m=spawnMerchant(W.fl, 12, []);
  W.shop=m;
  const st=m.stock.find(x=>x.stone);
  S.run.elapsed += lightAgeFor(4) + 1; const before=lightLevel();
  S.run.gold = st.price + 5;
  const r=buyFromMerchant(st.uid);
  return {price:st.price, before, after:lightLevel(), gold:S.run.gold,
          ok: !!st && r.ok && r.stone && before===4 && lightLevel()===10 && S.run.gold===5 && !m.stock.includes(st)};
});

R.glowingFoesDropStones = await pg.evaluate(()=>{
  TH.run(12,{seed:3}); S.hero.party=[];
  const fam=FAMILY.find(f=>f.id==='flame'), arch=ARCH.find(a=>a.id==='turret');
  const plain=FAMILY.find(f=>f.id==='beast'), parch=ARCH.find(a=>a.id==='rush');
  let glow=0, dull=0;
  for(let i=0;i<600;i++){
    W.drops=[];
    const e=W.enemies[0]; Object.assign(e,{fam, arch, elite:false, uniq:false, boss:false, dead:false, hp:1});
    killEnemy(e); if(W.drops.some(d=>d.stone)) glow++;
    W.drops=[];
    Object.assign(e,{fam:plain, arch:parch, dead:false, hp:1});
    killEnemy(e); if(W.drops.some(d=>d.stone)) dull++;
  }
  return {glow, dull, ok: glow>10 && glow<90 && dull===0};
});

R.intruderComesOnlyInTheDark = await pg.evaluate(()=>{
  TH.run(1,{seed:9}); TH.floor(8); S.hero.party=[]; TH.immortal();
  // 長く潜っていても、灯りがあるうちは来ない
  S.run.stoneAt = S.run.elapsed = 5000; S.run.darkT=0;
  for(let i=0;i<30;i++) stepSim(1);
  const brightNoIntruder = !liveIntruder() && (S.run.darkT||0)===0;
  // 灯りが尽きる（明るさ1）と時計が進み、INTRUDER_AFTER 秒で来る
  S.run.stoneAt = S.run.elapsed - lightAgeFor(1) - 60;
  const lv = lightLevel();
  for(let i=0;i<INTRUDER_AFTER-5;i++) stepSim(1);
  const notYet = !liveIntruder();
  for(let i=0;i<8;i++) stepSim(1);
  return {lv, brightNoIntruder, notYet, came: !!liveIntruder(), darkT:+(S.run.darkT||0).toFixed(1),
          ok: lv===1 && brightNoIntruder && notYet && !!liveIntruder()};
});

R.foesOutsideLightAreShadowsThenHidden = await pg.evaluate(()=>{
  TH.run(8,{seed:12}); setScreen('game'); S.hero.party=[]; CAVE.lightSnap=true;
  const e=W.enemies.find(x=>!x.boss); W.enemies=[e]; Object.assign(e,{ms:0, atkV:0, lurk:0, dead:false});
  const at=(L,d)=>{ S.run.stoneAt=S.run.elapsed-lightAgeFor(L)-1; e.x=P.x+d; e.y=P.y; draw(); return enemyLit(e); };
  const r={near10:at(10,2), far10:at(10,9), far6:at(6,6.2), near3:at(3,1.5), far3:at(3,4)};
  CAVE.lightSnap=false;
  return {...r, ok: r.near10==='lit' && r.far10==='shadow' && r.far6==='shadow' && r.near3==='lit' && r.far3==='hidden'};
});

R.lanternEdgeKeepsFoeVisible = await pg.evaluate(()=>{
  TH.run(8,{seed:12}); setScreen('game'); S.hero.party=[];
  const room=W.fl.rooms.find(r=>r.cx>=3 && r.cx<W.fl.W-9 && r.cy>=3 && r.cy<W.fl.H-3);
  const x=room.cx+.5,y=room.cy+.5;
  for(let j=-2;j<=2;j++) for(let i=-1;i<=8;i++) W.fl.g[room.cy+j][room.cx+i]=T.FLOOR;
  W.seen.forEach(row=>row.fill(1)); W.drops=[]; W.shop=null;
  const foe=W.enemies.find(e=>!e.boss && !e.uniq);
  Object.assign(foe,{x,y,arch:ARCH[0],fam:FAMILY[0],tele:0,lurk:0,dead:false});
  W.enemies=[foe]; P.x=x; P.y=y;
  const render=drawFeelLanternEdgeMist, snap=CAVE.lightSnap;
  let opacity=null;
  drawFeelLanternEdgeMist=(sx,sy,alpha)=>{opacity=alpha; render(sx,sy,alpha);};
  function sample(d){
    foe.x=x+d; opacity=null; draw();
    return {opacity,mode:enemyLit(foe),drawn:foe._drawn===_drawSerial};
  }
  try{
    CAVE.lightSnap=true; S.run.noStone=false;
    S.run.stoneAt=S.run.elapsed-lightAgeFor(1)-1; draw();
    const lit=CAVE.litTiles, visible=CAVE.visTiles;
    const inside=sample(lit+.20), edge=sample(lit+.45), beyondOldCut=sample((lit+1+visible)/2);
    const outside=sample(visible+.15);
    W.fl.g[room.cy][room.cx+1]=T.WALL;
    const behindWall=sample(lit+.65);
    return {inside,edge,beyondOldCut,outside,behindWall,
      ok: inside.mode==='lit' && inside.opacity===null && inside.drawn &&
          edge.mode==='hidden' && edge.opacity>0 && edge.drawn &&
          beyondOldCut.drawn && beyondOldCut.opacity>=.35 && beyondOldCut.opacity<edge.opacity &&
          outside.opacity===null && !outside.drawn && behindWall.opacity===null && !behindWall.drawn};
  }finally{drawFeelLanternEdgeMist=render; CAVE.lightSnap=snap;}
});

R.lightShrinksTheLantern = await pg.evaluate(()=>{
  TH.run(8,{seed:12}); setScreen('game'); S.hero.party=[]; CAVE.lightSnap=true; CAVE.noFlicker=true;
  const at=(L)=>{ S.run.stoneAt=S.run.elapsed-lightAgeFor(L)-1; draw(); return {lit:CAVE.litTiles, vis:CAVE.visTiles}; };
  const a=at(10), m=at(5), z=at(1);
  CAVE.lightSnap=false; CAVE.noFlicker=false;
  return {a, m, z, ok: a.lit>m.lit && m.lit>z.lit && z.lit<1.5 && a.vis>m.vis && m.vis>z.vis && z.vis<3.5};
});

/* 2026-10-02：最初の蛍石は、入口から**まっすぐ歩いて届く**所に置く（壁の向こうの部屋だと、灯りへ歩いて壁に当たる）。
   入口の真ん中から蛍石まで、体の幅ぶん左右にずらした線にも壁が無いこと。歩いた道のりが遠回りでないこと。 */
R.firstStoneStraight = await pg.evaluate(()=>{
  let bad=[], n=0;
  for(let seed=1;seed<=60;seed++){
    S.tutStone=false; TH.run(1,{seed}); const f=W.fl, st=W.drops.find(d=>d.stone); n++;
    if(!st){ bad.push(seed); continue; }
    const x0=f.start.cx+.5, y0=f.start.cy+.5, L=Math.hypot(st.x-x0,st.y-y0), nx=-(st.y-y0)/L, ny=(st.x-x0)/L;
    let ok=true; for(const o of [-0.3,0,0.3]) for(let i=0;i<=Math.ceil(L*4);i++){ const t=i/Math.ceil(L*4), x=x0+(st.x-x0)*t+nx*o, y=y0+(st.y-y0)*t+ny*o; if(!tileWalk(f,Math.floor(x),Math.floor(y))) ok=false; }
    if(!ok) bad.push(seed);
  }
  S.tutStone=true;
  return {n, bad, ok: bad.length===0};
});

/* 初めての潜りだけ、蛍石を持たずに入る。入口のそばに1つ落ちていて、拾うと灯りが灯る。 */
R.firstDiveStartsWithoutStone = await pg.evaluate(()=>{
  S.tutStone = false;
  TH.run(1,{seed:2}); S.hero.party=[];
  const dark = lightLevel(), noStone = S.run.noStone;
  const st = W.drops.find(d=>d.stone);
  const dist = st ? Math.hypot(st.x-P.x, st.y-P.y) : null;
  // 入口の部屋ではなく次の部屋に置き、周りは最初から見えている（遠くの灯りとして見える）
  const inStartRoom = st && (()=>{ const r=W.fl.start; return st.x>=r.x && st.x<r.x+r.w && st.y>=r.y && st.y<r.y+r.h; })();
  const seenAround = st && W.seen[Math.floor(st.y)][Math.floor(st.x)]===1 && W.seen[Math.floor(st.y)][Math.floor(st.x)+2]===1;
  setScreen('game'); CAVE.lightSnap=true; draw();
  const lightUp = (()=>{ /* 蛍石の灯りの中の敵は見える */ const e=W.enemies.find(x=>!x.boss); if(!e) return true;
    const ox=e.x, oy=e.y; e.x=st.x+1.2; e.y=st.y; const r=enemyLit(e); e.x=ox; e.y=oy; return r==='lit'; })();
  CAVE.lightSnap=false;
  for(let i=0;i<20;i++) stepSim(1);                 // 拾う前は暗闇の時計も進まない
  const darkT = S.run.darkT||0;
  P.x=st.x; P.y=st.y; autoPickup();
  const lit = lightLevel(), learned = S.tutStone;
  TH.run(1,{seed:3}); S.hero.party=[];
  const second = {noStone: S.run.noStone, lv: lightLevel(), stone: W.drops.some(d=>d.stone)};
  return {dark, noStone, dist, inStartRoom, seenAround, lightUp, darkT, lit, learned, second,
          ok: dark===1 && noStone && dist!=null && dist>=4 && dist<=12.5 && !inStartRoom && seenAround && lightUp && darkT===0 && lit===10 && learned
              && !second.noStone && second.lv===10 && !second.stone};
});

/* 根の層から先は明るい空間。暗くならない代わりに瘴気が溜まる（同じ時計）。
   画面は暗くならず、影も巡回者も無い。明るさ3以下で継続ダメージ。蛍石は瘴気を払う。 */
R.brightZonesUseMiasma = await pg.evaluate(()=>{
  TH.run(1,{seed:4}); TH.floor(24); setScreen('game'); S.hero.party=[]; CAVE.lightSnap=true;
  S.run.stoneAt = S.run.elapsed - lightAgeFor(4) - 1;              // 4
  draw();
  const lv4 = {lv:lightLevel(), dark:lightDarkLevel(), mia:miasmaLevel(), lit:+CAVE.litTiles.toFixed(2)};
  const hp0 = S.hero.hpNow = stats(S.hero).maxHp;
  for(let i=0;i<4;i++) tickMiasma(1);
  const noHurtAt4 = S.hero.hpNow===hp0;
  S.run.stoneAt = S.run.elapsed - lightAgeFor(3) - 1;              // 3
  const a=TH.ally(24,'knight',20); S.hero.party=[a];             // 仲間がいると +1 になるので、4 のまま
  const withAlly = lightLevel();
  S.hero.party=[];
  for(let i=0;i<4;i++) tickMiasma(1);
  const hurtAt3 = hp0 - S.hero.hpNow;
  const want3 = 4*Math.max(1, Math.round(stats(S.hero).maxHp*MIASMA_DOT[3]));
  S.run.darkT = INTRUDER_AFTER + 10; tickIntruder();
  const noIntruder = !liveIntruder();
  const e=W.enemies.find(x=>!x.boss); e.x=P.x+12; e.y=P.y;
  const far = enemyLit(e);
  let m=null; for(let i=0;i<200 && !m;i++) m=spawnMerchant(W.fl, 24, []);
  const sold = m.stock.some(x=>x.stone);
  S.hero.hpNow = hp0; W.drops.push({x:P.x, y:P.y, stone:true}); autoPickup();
  for(let i=0;i<3;i++) tickMiasma(1);
  const cleansed = lightLevel()===10 && S.hero.hpNow===hp0;
  CAVE.lightSnap=false;
  return {lv4, noHurtAt4, withAlly, hurtAt3, want3, noIntruder, far, sold, cleansed,
          ok: lv4.lv===4 && lv4.dark===10 && lv4.mia===4 && lv4.lit>5 && noHurtAt4 && withAlly===4
              && hurtAt3===want3 && noIntruder && far==='lit' && sold && cleansed};
});

/* シルトジェリーなど自分で光る敵は、暗くても見え、そばの敵も照らす。 */
R.glowingFoesLightTheirSurroundings = await pg.evaluate(()=>{
  TH.run(12,{seed:12}); setScreen('game'); S.hero.party=[]; CAVE.lightSnap=true;
  S.run.stoneAt = S.run.elapsed - lightAgeFor(2) - 1;          // 明るさ2
  const slime=FAMILY.find(f=>f.id==='slime'), beast=FAMILY.find(f=>f.id==='beast');
  const turret=ARCH.find(a=>a.id==='turret'), rush=ARCH.find(a=>a.id==='rush');
  const es=W.enemies.filter(x=>!x.boss).slice(0,3); W.enemies=es;
  Object.assign(es[0],{fam:slime, arch:turret, x:P.x+5, y:P.y, dead:false});
  Object.assign(es[1],{fam:beast, arch:rush,   x:P.x+6.2, y:P.y+0.8, dead:false});
  Object.assign(es[2],{fam:beast, arch:rush,   x:P.x-5, y:P.y, dead:false});
  draw();
  const r={lv:lightLevel(), glow:enemyLit(es[0]), near:enemyLit(es[1]), far:enemyLit(es[2])};
  CAVE.lightSnap=false;
  return {...r, ok: r.lv===2 && r.glow==='lit' && r.near==='lit' && r.far==='hidden'};
});

await done(b, errs, R);
