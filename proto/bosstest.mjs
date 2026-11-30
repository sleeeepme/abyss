// ボス階と潜在の検証
import { chromium, devices } from 'playwright'; import path from 'path';
const b=await chromium.launch();
const ctx=await b.newContext({...devices['iPhone 13'],hasTouch:true,isMobile:true});
const pg=await ctx.newPage();
const errs=[]; pg.on('pageerror',e=>errs.push('PAGEERROR '+e.message));
pg.on('console',m=>{ if(m.type()==='error') errs.push('CONSOLE '+m.text()); });
await pg.goto('file://'+path.resolve('proto/index.html')); await pg.waitForTimeout(350);
/* タイトル画面を1枚跨いでから拠点に入るようになった。
   このスイートが見たいのは拠点から先なので、ここで済ませておく。 */
await pg.evaluate(()=>{ if(!S.hero){ S.name='テスト'; startAdventure(); } });
const R={};

// --- 1. ボス階の判定: 5の倍数=中、10の倍数=大
R.schedule = await pg.evaluate(()=>{
  const out={};
  for(let d=1;d<=30;d++){ const t=bossTierAt(d); if(t) out[d]=t; }
  const bad = Object.entries(out).some(([d,t])=>
    (+d%10===0 && t!=='great') || (+d%10!==0 && t!=='mid'));
  const nonBoss = [1,2,3,4,6,7,8,9,11,12].every(d=>bossTierAt(d)===null);
  return {map:out, correctTiers:!bad, nonBossFloorsClean:nonBoss};
});

/* --- 2. ボス階にボスが湧き、穴のそばで待ち構えている
   第20階層だけは**2体**。近くに置くのは、穴へ向かえば必ず出会うようにするため
   （2体なので真上には置けない。左右に振ってある）。 */
R.spawn = await pg.evaluate(()=>{
  const check=(d)=>{ RNG=mulberry32(d*7919); const fl=genFloor(d);
    const es=spawnEnemies(fl,d); const bs=es.filter(e=>e.boss);
    const near = bs.length ? Math.max(...bs.map(x=>Math.hypot(x.x-fl.stair.x, x.y-fl.stair.y))) : 99;
    const want = (d===TWIN_BOSS_DEPTH) ? 2 : 1;
    return {count:bs.length, want, rar:bs[0]&&bs[0].rar,
            atStairs: near < 4.0,          // 穴の目の前（双子は左右に3.2ずつ）
            trash: es.length-bs.length,
            countOk: bs.length===want,
            name: bs[0]&&bs[0].name};
  };
  const d3=(()=>{ RNG=mulberry32(3*7919); const fl=genFloor(3);
    return spawnEnemies(fl,3).filter(e=>e.boss).length; })();
  return {d5:check(5), d10:check(10), d15:check(15), d20:check(20), noBossOnD3:d3===0};
});

// --- 3. ボスは通常敵より遥かに硬い
R.stats = await pg.evaluate(()=>{
  RNG=mulberry32(555); const fl=genFloor(10);
  const es=spawnEnemies(fl,10);
  const boss=es.find(e=>e.boss);
  /* 大広間になったボス階には雑魚が湧かない。比べる相手は同じ深さの
     **普通の階**から取る——見たいのは「第10階層の敵と比べて硬いか」であって、
     「ボス階に雑魚が居るか」ではない。 */
  RNG=mulberry32(556); const flT=genFloor(9);
  const trash=spawnEnemies(flT,10).find(e=>!e.boss);
  RNG=mulberry32(555); const fl5=genFloor(5);
  const mid=spawnEnemies(fl5,5).find(e=>e.boss);
  return {greatHp:boss.maxHp, trashHp:trash.maxHp, ratio:+(boss.maxHp/trash.maxHp).toFixed(1),
          midHp:mid.maxHp, greaterThanMid: boss.maxHp>mid.maxHp,
          bossRadius:boss.r, trashRadius:trash.r};
});

// --- 4. ボスを倒すまで階段が使えない
R.stairLock = await pg.evaluate(async ()=>{
  S.upg={}; S.hero=newHero(); startRun(5);
  const lockedAtStart = S.run.bossAlive===true;
  P.x=W.fl.stair.x; P.y=W.fl.stair.y;
  interact();
  const modalBlocked = !document.getElementById('m-stairs').classList.contains('on');
  // ボスを倒す
  const boss=W.enemies.find(e=>e.boss);
  boss.hp=1; killEnemy(boss);
  /* ボス撃破は 1.15 秒の演出（game-feel.js の FEEL_TUNING.bossSeconds）を挟んでから
     報酬・クリア画面へ進む。**報酬の確定そのものは killEnemy の中で即座に済んでいる**
     ので S.run.bossAlive は先に落ちるが、画面の遷移だけが後ろにずれる。
     画面を見る検証は、必ず演出を進ませてから行う。 */
  stepSim(14);   // 撃破演出（合体したブレヒトは泡になって消える 3.45秒。2026-11-16）＋演出のあとに順に出す知らせ（報酬・レベルアップ・資質・大技、約7秒）
  const unlocked = S.run.bossAlive===false;
  return {lockedAtStart, modalBlocked, unlocked};
});

// --- 5. 撃破で潜在3択が出る / 選ぶと反映される
R.boonPick = await pg.evaluate(async ()=>{
  const shown = document.getElementById('m-boon').classList.contains('on');
  const cards = document.querySelectorAll('#boon-choices [data-boon]').length;
  const paused = S.screen==='boon';
  const ids = [...document.querySelectorAll('#boon-choices [data-boon]')]
    .map(n=>_boonPending[+n.dataset.boon].id);
  const distinct = new Set(ids).size===ids.length;
  return {shown, cards, paused, distinctChoices:distinct};
});

// --- 6. 選んだ潜在がステータスに乗る
R.boonApplied = await pg.evaluate(async ()=>{
  // HP潜在に差し替えて確実に検証する
  _boonPending=[{id:'hp',rar:'uncommon'},{id:'atk',rar:'uncommon'},{id:'ms',rar:'uncommon'}];
  document.getElementById('boon-choices').innerHTML =
    _boonPending.map((b,i)=>`<div class="boon" data-boon="${i}">${b.id}</div>`).join('');
  const before=stats(S.hero);
  document.querySelector('[data-boon="0"]').click();
  await new Promise(r=>setTimeout(r,250));
  const after=stats(S.hero);
  return {hpBefore:before.maxHp, hpAfter:after.maxHp,
          increased: after.maxHp>before.maxHp,
          // 調整値を直接書かない。定義から引いて比べる
          expected: Math.round(before.maxHp*(1+boonValue('hp','uncommon')/100))===after.maxHp,
          resumed: S.screen==='game', boonCount:S.hero.boons.length};
});

// --- 7. 重ねがけ / 大ボスは効果が大きい
R.stacking = await pg.evaluate(()=>{
  S.hero=newHero(); S.hero.boons=[];
  const base=stats(S.hero).maxHp;
  S.hero.boons.push({id:'hp',rar:'uncommon'});
  const one=stats(S.hero).maxHp;
  S.hero.boons.push({id:'hp',rar:'uncommon'});
  const two=stats(S.hero).maxHp;
  S.hero.boons=[{id:'hp',rar:'rare'}];
  const great=stats(S.hero).maxHp;
  return {base, one, two, great, stacks: two>one, greatBigger: great>one,
          midPct:+((one/base-1)*100).toFixed(0), greatPct:+((great/base-1)*100).toFixed(0)};
});

// --- 8. 潜在は拠点に戻っても残り、死ぬと消える
R.persistence = await pg.evaluate(()=>{
  S.hero=newHero(); S.hero.boons=[{id:'atk',rar:'rare'}];
  startRun(1);
  S.run.depth=5; returnToTown();
  const afterReturn = S.hero.boons.length;
  /* 初期装備の「疾き」で回避 6% が乗っている。1発で死ぬ前提だと、
     たまたま回避を引いた回にこの検証が静かに false になる。死ぬまで殴る。 */
  startRun(1);
  for(let _i=0;_i<40 && S.hero;_i++){ S.hero.hpNow=1; hitPlayer(null,99999,'blunt',5); }
  const heroGone = S.hero===null;
  S.hero=newHero();
  return {survivesReturn: afterReturn===1, lostOnDeath: heroGone && S.hero.boons.length===0};
});

// --- 9. 激昂 / 大ボスの放射弾
// 放射弾は固定タイマーではなく「散弾（burst）」という技になったので、
// 技として撃たれることを見る（詳細は bossaoe.mjs）
R.phases = await pg.evaluate(async ()=>{
  S.greatDown={}; S.midDown={};   // ボスは一度倒すと出なくなる。各検証は未撃破から始める
  S.upg={hp:8}; S.hero=newHero(); startRun(10);
  const boss=W.enemies.find(e=>e.boss);
  W.enemies=[boss];
  boss.x=P.x+2.5; boss.y=P.y;
  boss.atkV=0;                               // 検証中に殺されないようにする
  const teleBefore=boss.teleMul, msBefore=boss.ms;
  boss.hp=boss.maxHp*0.4;                    // 半分を切らせる
  const boltsBefore=W.fx.filter(f=>f.t==='bolt').length;
  // 散弾を直接撃たせて、放射状の弾が出ることを確かめる
  boss.cast={id:'burst', t:0, max:BOSS_MOVES.burst.tele, dir:0};
  resolveBossMove(boss); boss.cast=null;
  const boltsAfter=W.fx.filter(f=>f.t==='bolt').length;
  await new Promise(r=>setTimeout(r,1200));  // 激昂の判定が走るまで回す
  return {raged: boss.rage===true, teleShorter: boss.teleMul<teleBefore,
          faster: boss.ms>msBefore, alive: !!S.run,
          burstFired: boltsAfter>boltsBefore, anyBoltsSeen: boltsAfter>0,
          hasBurstMove: boss.moves.includes('burst')};
});

/* --- 11. 大広間のボスは、入口から穴までの距離ぶん常に見えている。
   通常の索敵距離（aggro）のままだと、広い部屋の半分以上をただ突っ立って
   過ごすことになり、それが「攻撃してこない」に見えていた（報告：第10階層）。
   遠くに立たせたまま様子を見て、動き出す（chase に入る）ことを確かめる。 */
R.arenaAware = await pg.evaluate(()=>{
  S.greatDown={}; S.midDown={};   // ボスは一度倒すと出なくなる。各検証は未撃破から始める
  S.hero=newHero(); S.upg={}; startRun(10); S.hero.party=[];
  const boss=W.enemies.find(e=>e.boss);
  // 広間の対角ぐらい離す。通常の索敵距離（10前後）よりずっと遠い。
  P.x = boss.x - 20; P.y = boss.y;
  const idleAtStart = boss.state;
  stepSim(0.3);
  const dist = Math.hypot(P.x-boss.x, P.y-boss.y);
  return {arena: !!W.fl.arena, idleAtStart, chasesAfter: boss.state==='chase', dist:+dist.toFixed(1),
          ok: !!W.fl.arena && boss.state==='chase'};
});

/* --- 12. 第20階層の双子は先に倒した方では終わらない。
   片方を倒しても：確定ドロップは出ない・恩寵は出ない・階段は解禁されない。
   代わりに残った方が合体して第3形態になる（teleMul低下・ms上昇。2026-11-06 ブレヒトの三つの形）。
   両方倒して初めて、通常のボス撃破処理が1回だけ流れる。 */
R.twinSequential = await pg.evaluate(()=>{
  S.greatDown={}; S.midDown={};   // ボスは一度倒すと出なくなる。各検証は未撃破から始める
  S.upg={}; S.hero=newHero(); startRun(20); S.hero.party=[];
  document.getElementById('m-boon').classList.remove('on'); S.screen='game'; _boonPending=null;
  const twins=W.enemies.filter(e=>e.boss&&e.twin);
  const bothTwins = twins.length===2;
  const [t1,t2]=twins;
  const teleBefore=t2.teleMul, msBefore=t2.ms;
  W.drops=[];
  t1.hp=1; killEnemy(t1);
  const afterFirst = {
    drops:W.drops.length, bossStillAlive: S.run.bossAlive===true,
    boonNotShownYet: !document.getElementById('m-boon').classList.contains('on'),
    t1Dead:t1.dead, t2Alive:!t2.dead,
    // 2026-11-06：20階の双子（打ち直しのブレヒト）は、片方を倒すと残った方に合体する（BRECHT.merge）。溜めが短く、速くなる
    teleFaster: t2.teleMul<teleBefore, msFaster: t2.ms>msBefore, merged: !!(t2.brecht && t2.brecht.merged)};
  t2.hp=1; killEnemy(t2);
  stepSim(14);   // 撃破演出（合体したブレヒトは泡になって消える 3.45秒。2026-11-16）＋演出のあとに順に出す知らせ（報酬・レベルアップ・資質・大技、約7秒）
  const afterSecond = {
    drops:W.drops.length, bossCleared: S.run.bossAlive===false,
    boonShown: document.getElementById('m-boon').classList.contains('on')};
  document.getElementById('m-boon').classList.remove('on'); S.screen='game'; _boonPending=null;
  return {bothTwins, afterFirst, afterSecond,
          noRewardOnFirst: afterFirst.drops===0 && afterFirst.bossStillAlive && afterFirst.boonNotShownYet,
          buffedOnFirst: afterFirst.teleFaster && afterFirst.msFaster,
          rewardOnSecond: afterSecond.drops>0 && afterSecond.bossCleared && afterSecond.boonShown,
          ok: bothTwins && afterFirst.drops===0 && afterFirst.bossStillAlive && afterFirst.boonNotShownYet
              && afterFirst.teleFaster && afterFirst.msFaster && afterFirst.merged
              && afterSecond.drops>0 && afterSecond.bossCleared && afterSecond.boonShown};
});

/* --- 13. 第30階層：毒沼の広間にも息継ぎ場所が要る。
   入口・穴の周りだけでなく、上・下・中央にも毒の無い場所を作った。
   床全体はほぼ毒（大半は覆われている）ことも確認する。 */
R.poisonSafeZones = await pg.evaluate(()=>{
  RNG=mulberry32(30*7919);
  const fl=genFloor(30);
  const h=spawnHazards(fl,30);
  // 2026-11-21：30階は根の層の遺跡の広間（fl.hall）で組む。上・中央・下は広間の四角で測る
  const Hl=fl.hall, cx=Hl?Hl.x+Hl.w/2:(fl.W-1)/2, cy=Hl?Hl.y+Hl.h/2:(fl.H-1)/2, rx=Hl?Hl.w/2:fl.W/2-2.5, ry=Hl?Hl.h/2:fl.H/2-2.5;
  const spots={
    center:[cx,cy], top:[cx,cy-ry+2.0], bottom:[cx,cy+ry-2.0],
    stair:[fl.stair.x,fl.stair.y], start:[fl.start.cx+0.5,fl.start.cy+0.5]};
  let poisonedTiles=0, totalFloor=0;
  for(let y=1;y<fl.H-1;y++) for(let x=1;x<fl.W-1;x++){
    if(!tileWalk(fl,x,y)) continue;
    totalFloor++;
    if(h.g[y]&&h.g[y][x]) poisonedTiles++;
  }
  const free={};
  for(const k of Object.keys(spots)){
    const [sx,sy]=spots[k]; const gx=Math.floor(sx), gy=Math.floor(sy);
    free[k] = !(h.g[gy]&&h.g[gy][gx]);
  }
  return {kind:h.kind, free, poisonRatio:+(poisonedTiles/totalFloor).toFixed(2),
          mostlyPoisoned: poisonedTiles/totalFloor>0.6,
          ok: h.kind==='poison' && free.center && free.top && free.bottom
              && free.stair && free.start && poisonedTiles/totalFloor>0.6};
});

/* --- 14. 第30階層の主は、雑魚を呼ぶたび広間のどこかへ跳ぶ。
   他の「招来」持ちボス（第30階層以外）は跳ばないことも見ておく
   ——1体だけの専用挙動であって、技そのものの仕様変更ではない。 */
R.bossWarpsOnSummon = await pg.evaluate(()=>{
  S.greatDown={}; S.midDown={};   // ボスは一度倒すと出なくなる。各検証は未撃破から始める
  S.hero=newHero(); S.upg={}; startRun(30); S.hero.party=[];
  const boss=W.enemies.find(e=>e.boss);
  const isMallet = boss.uniqueBoss===POISON_BOSS_DEPTH;
  const x0=boss.x, y0=boss.y;
  boss.cast={id:'summon', t:0, max:BOSS_MOVES.summon.tele, dir:0};
  resolveBossMove(boss); boss.cast=null;
  const moved = Math.hypot(boss.x-x0, boss.y-y0) > 3;
  const stillStandable = standable(boss.x, boss.y);
  return {isMallet, moved, stillStandable, dist:+Math.hypot(boss.x-x0,boss.y-y0).toFixed(1),
          ok: isMallet && moved && stillStandable};
});
R.otherSummonBossDoesNotWarp = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(50); S.hero.party=[];   // 50Fの主も summon を持つ（15Fのヒルは 2026-11-16 に「仔を吐く」へ替えた）
  const boss=W.enemies.find(e=>e.boss);
  const notMallet = boss.uniqueBoss!==POISON_BOSS_DEPTH;
  const hasSummon = boss.moves.includes('summon');
  const x0=boss.x, y0=boss.y;
  boss.cast={id:'summon', t:0, max:BOSS_MOVES.summon.tele, dir:0};
  resolveBossMove(boss); boss.cast=null;
  const stayed = Math.hypot(boss.x-x0, boss.y-y0) < 0.01;
  return {notMallet, hasSummon, stayed, ok: notMallet && hasSummon && stayed};
});

// --- 10. ボス撃破の確定ドロップ
R.drops = await pg.evaluate(()=>{
  S.greatDown={}; S.midDown={};   // ボスは一度倒すと出なくなる。各検証は未撃破から始める
  S.hero=newHero(); startRun(10);
  const boss=W.enemies.find(e=>e.boss);
  W.drops=[];
  /* 第10階層は二形態になった。1回削り切っただけでは変身するだけで、
     落とし物は**最後の形態を倒したとき**に1回だけ出る。
     ここで「変身の時点では何も落ちない」ことも一緒に見ておく
     ——落ちてしまうと、形態のぶんだけ報酬が二度もらえることになる。 */
  boss.hp=1; killEnemy(boss);
  const afterForm1=W.drops.length;
  while(!boss.dead){ boss.hp=1; killEnemy(boss); }
  const n=W.drops.length;
  document.getElementById('m-boon').classList.remove('on'); S.screen='game'; _boonPending=null;
  return {dropped:n, expected:BOSS_STATS.great.drops, afterForm1,
          nothingOnFormChange: afterForm1===0,
          ok:n>=BOSS_STATS.great.drops && afterForm1===0};
});

/* --- 15. ラストボスは51階。50階の主（初めの供物）はそのまま大ボスとして残る。
   50に落ちても踏破にならず、50の倍数（100など）ももう final を返さない。 */
R.finalDepthMoved = await pg.evaluate(()=>{
  return {t50: bossTierAt(50), t51: bossTierAt(51), t100: bossTierAt(100), t60: bossTierAt(60),
          ok: bossTierAt(50)==='great' && bossTierAt(51)==='final'
              && bossTierAt(100)!=='final' && bossTierAt(60)!=='final'};
});

// --- 16. 51階の主：アビスの門番、アズレイア。人型サイズで湧く。50階の主（引き連れ）はそのまま。
R.finalSpawn = await pg.evaluate(()=>{
  RNG=mulberry32(51*7919); const fl51=genFloor(51);
  const es51=spawnEnemies(fl51,51);
  const boss51=es51.find(e=>e.boss);
  RNG=mulberry32(50*7919); const fl50=genFloor(50);
  const es50=spawnEnemies(fl50,50);
  const boss50=es50.find(e=>e.boss);
  const escort50 = es50.some(e=>e.escort);
  const noEscort51 = !es51.some(e=>e.escort);
  return {name51:boss51&&boss51.name, tier51:boss51&&boss51.tier, r51:boss51&&boss51.r,
          name50:boss50&&boss50.name, tier50:boss50&&boss50.tier,
          humanSized: boss51 && boss51.r<0.6, escort50, noEscort51,
          ok: boss51&&boss51.name==='アビスの門番、アズレイア' && boss51.tier==='final' && boss51.r<0.6
              && boss50&&boss50.name==='初めの供物' && boss50.tier==='great'
              && escort50===true && noEscort51===true};
});

// --- 17. 51階の主を倒したときだけ「踏破」になる。50階の主を倒しても踏破にならない。
R.finalClearGate = await pg.evaluate(()=>{
  S.greatDown={}; S.midDown={};   // ボスは一度倒すと出なくなる。各検証は未撃破から始める
  S.upg={}; S.hero=newHero(); startRun(50); S.hero.party=[];
  const boss50=W.enemies.find(e=>e.boss);
  boss50.hp=1; killEnemy(boss50);
  stepSim(14);   // 撃破演出（合体したブレヒトは泡になって消える 3.45秒。2026-11-16）＋演出のあとに順に出す知らせ（報酬・レベルアップ・資質・大技、約7秒）
  const notClearedAt50 = S.screen!=='clear';
  document.getElementById('m-boon').classList.remove('on'); S.screen='game'; _boonPending=null;
  const clearedBefore=S.cleared||0;

  S.upg={}; S.hero=newHero(); startRun(51); S.hero.party=[];
  const boss51=W.enemies.find(e=>e.boss);
  boss51.hp=1; killEnemy(boss51);
  stepSim(14);   // 撃破演出（合体したブレヒトは泡になって消える 3.45秒。2026-11-16）＋演出のあとに順に出す知らせ（報酬・レベルアップ・資質・大技、約7秒）
  const clearedAt51 = S.screen==='clear';
  const clearedAfter=S.cleared||0;
  document.getElementById('m-clear').classList.remove('on'); document.getElementById('m-boon').classList.remove('on');
  S.screen='game'; _boonPending=null;
  return {notClearedAt50, clearedAt51, clearedBefore, clearedAfter,
          ok: notClearedAt50 && clearedAt51===true && clearedAfter===clearedBefore+1};
});

// --- 18. 定期ワープ：溜め中でなければワープする
R.finalWarp = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(51); S.hero.party=[];
  const boss=W.enemies.find(e=>e.boss);
  const x0=boss.x, y0=boss.y;
  boss.cast=null; boss.warpCd=0;
  finalBossTick(boss, 0.016);
  const moved = Math.hypot(boss.x-x0, boss.y-y0) > 1.0;
  const stillStandable = standable(boss.x, boss.y);
  return {moved, stillStandable, warpCdReset: boss.warpCd>0, ok: moved && stillStandable};
});

// --- 19. HP半分で全体を巻き込む一撃（激昂の節目に相乗り）
R.finalHalfNova = await pg.evaluate(async ()=>{
  S.upg={hp:8}; S.hero=newHero(); S.hero.lv=30; S.hero.str=30;S.hero.dex=30;S.hero.vit=30;
  startRun(51); S.hero.party=[];
  const boss=W.enemies.find(e=>e.boss);
  boss.revealed=true;
  const hpBefore=S.hero.hpNow;
  boss.hp = boss.maxHp*0.49;   // 激昂の閾値をまたがせる
  bossRage(boss);
  const hurt = hpBefore - S.hero.hpNow;
  return {raged:boss.rage, hurt, hurtByNova: hurt>0, ok: boss.rage===true && hurt>0};
});

/* --- 20. HP25%未満：常に4人（本体+幻3体）になって攻撃してくる。
   幻はHPが無いに等しく（削っても本体の残量には影響しない）、
   fleePhase に入るまで自然には消えない。 */
R.finalQuadPhase = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(51); S.hero.party=[];
  const boss=W.enemies.find(e=>e.boss);
  const beforeCount=W.enemies.filter(e=>!e.dead).length;
  boss.hp = boss.maxHp*0.24;
  finalBossTick(boss, 0.016);
  const mirrors=W.enemies.filter(e=>e.mirror && e.master===boss && !e.dead);
  const bossHpUnaffected = boss.hp === boss.maxHp*0.24;
  return {quadPhase:boss.quadPhase, mirrorCount:mirrors.length, bossHpUnaffected,
          ok: boss.quadPhase===true && mirrors.length===3 && bossHpUnaffected};
});

/* --- 21. HP10%未満：幻を消して1体に戻り、逃走＋遠距離主体に切り替わる。
   一度この段階に入ったら、離れる方向にしか動かない（fleeing）。 */
R.finalFleePhase = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(51); S.hero.party=[];
  const boss=W.enemies.find(e=>e.boss);
  boss.hp = boss.maxHp*0.24;
  finalBossTick(boss, 0.016);                 // まず4人化させる
  const mirrorsBefore=W.enemies.filter(e=>e.mirror && e.master===boss && !e.dead).length;
  boss.hp = boss.maxHp*0.09;
  finalBossTick(boss, 0.016);
  const mirrorsAfter=W.enemies.filter(e=>e.mirror && e.master===boss && !e.dead).length;
  const onlyRanged = boss.moves.every(m=>['beam','burst','pillars','clone'].includes(m));
  return {mirrorsBefore, mirrorsAfter, fleeing:boss.fleeing, onlyRanged, moves:boss.moves,
          ok: mirrorsBefore===3 && mirrorsAfter===0 && boss.fleeing===true && onlyRanged};
});

// --- 22. 分身技：一時的な幻を出す。時間が経つと自然に消える（寿命つき）
R.finalCloneMove = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(51); S.hero.party=[];
  const boss=W.enemies.find(e=>e.boss);
  const before=W.enemies.filter(e=>!e.dead).length;
  boss.cast={id:'clone', t:0, max:BOSS_MOVES.clone.tele, dir:0};
  resolveBossMove(boss); boss.cast=null;
  const mirrors=W.enemies.filter(e=>e.mirror && e.master===boss && !e.dead);
  const hasTtl = mirrors.every(m=>m.ttl>0);
  // 寿命を使い切らせて消えることを確かめる
  mirrors.forEach(m=>{ enemyUpdate(m, m.ttl+0.1); });
  const goneAfterTtl = W.enemies.filter(e=>e.mirror && e.master===boss && !e.dead).length===0;
  return {spawned:mirrors.length, hasTtl, goneAfterTtl,
          ok: mirrors.length===BOSS_MOVES.clone.n && hasTtl && goneAfterTtl};
});

/* --- 23. 第50階層の主が呼ぶ雑魚（眷属・招来）は経験値3倍。
   「戦いながらレベルを上げる」ための倍率なので、対象は escort / summoned だけ
   ——同じ階の自然湧きの雑魚は変わらない。 */
R.offeringTrashXp3x = await pg.evaluate(()=>{
  S.greatDown={}; S.midDown={};   // ボスは一度倒すと出なくなる。各検証は未撃破から始める
  S.hero=newHero(); S.upg={}; startRun(50); S.hero.party=[];
  const mk=(extra)=>Object.assign({x:P.x,y:P.y,arch:ARCH[0],fam:FAMILY[0],lv:20,elite:false,aff:[],
    maxHp:999,hp:999,atkV:0,def:0,res:{},dt:'blunt',st:{},bu:{},state:'chase',t:0,cd:99,
    vx:0,vy:0,hit:0,tele:0,dead:false,r:0.34,ms:0,teleMul:1,col:'#fff',name:'的'}, extra);
  const gain=(extra)=>{
    S.hero.xp=0; S.hero.lv=20;
    const before=totalXpOf(S.hero);
    killEnemy(mk(extra));
    return totalXpOf(S.hero)-before;
  };
  const plainXp = gain({});
  const escortXp = gain({escort:true});
  const summonedXp = gain({summoned:true});
  const ratioEscort=+(escortXp/plainXp).toFixed(2), ratioSummoned=+(summonedXp/plainXp).toFixed(2);
  return {plainXp, escortXp, summonedXp, ratioEscort, ratioSummoned,
          escortIsTriple: Math.abs(ratioEscort-3)<0.05,
          summonedIsTriple: Math.abs(ratioSummoned-3)<0.05,
          ok: Math.abs(ratioEscort-3)<0.05 && Math.abs(ratioSummoned-3)<0.05};
});

/* --- 24. 主を倒すと：残っていた眷属は消え、パーティは全回復する */
R.offeringDefeatCleanup = await pg.evaluate(()=>{
  S.greatDown={}; S.midDown={};   // ボスは一度倒すと出なくなる。各検証は未撃破から始める
  S.hero=newHero(); S.upg={}; startRun(50); S.hero.party=[];
  const ally=makeAlly(50, S.hero);
  ally.x=P.x+0.5; ally.y=P.y;
  S.hero.party.push(ally);
  const boss=W.enemies.find(e=>e.boss);
  const escortsBefore=W.enemies.filter(e=>e.escort && !e.dead).length;
  S.hero.hpNow=1; ally.hpNow=1;
  boss.hp=1; killEnemy(boss);
  const escortsAfter=W.enemies.filter(e=>e.escort && !e.dead).length;
  const heroFull = S.hero.hpNow===stats(S.hero).maxHp;
  const allyFull = ally.hpNow===allyStats(ally).maxHp;
  document.getElementById('m-boon').classList.remove('on'); S.screen='game'; _boonPending=null;
  return {escortsBefore, escortsAfter, heroFull, allyFull,
          ok: escortsBefore===KIN_MAX && escortsAfter===0 && heroFull && allyFull};
});

/* ================= 25. ラスボス戦だけ、枷が周期的に切り替わる =================
   白の層の固定の枷（zoneBane）とは別に、アビスの口と実際に殴り合っている
   間だけ、一定時間ごとに別の枷へランダムに切り替わるゲージを持つ。 */

// 25-a. 気づかれる前は掛からない。一撃入れて revealed になった瞬間に1つ目が立つ
R.finalBossBaneStarts = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(51); S.hero.party=[]; P.invuln=1e9;
  const boss=W.enemies.find(e=>e.boss);
  boss.revealed=false;
  stepSim(0.5);
  const noneBefore = !S.run.bossBane;
  boss.revealed=true;
  stepSim(0.05);
  const started = !!S.run.bossBane;
  const validId = started && !!trialBaneDef(S.run.bossBane.id);
  const fullGauge = started && S.run.bossBane.t > BOSS_BANE_SEC-1;
  return {noneBefore, started, validId, fullGauge,
          ok: noneBefore && started && validId && fullGauge};
});

// 25-b. ゲージは実際に減っていき、尽きると別の枷へ切り替わる。切れたらまた次へ、を繰り返す
R.finalBossBaneCycles = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(51); S.hero.party=[]; P.invuln=1e9;
  const boss=W.enemies.find(e=>e.boss);
  boss.revealed=true;
  stepSim(0.05);
  const first=S.run.bossBane.id, tAtStart=S.run.bossBane.t;
  stepSim(BOSS_BANE_SEC*0.5);
  const tMid=S.run.bossBane.t;
  const draining = tMid < tAtStart - BOSS_BANE_SEC*0.3;
  stepSim(BOSS_BANE_SEC*0.5+0.1);       // 残り半分を使い切って、切り替わった直後まで進める
  const second=S.run.bossBane.id;
  const secondFresh = S.run.bossBane.t > BOSS_BANE_SEC-0.5;
  stepSim(BOSS_BANE_SEC+0.1);           // もう1周（今度は満タンから丸ごと）
  const third=S.run.bossBane.id;
  const allValid = [first,second,third].every(id=>!!trialBaneDef(id));
  return {first, second, third, tAtStart:+tAtStart.toFixed(1), tMid:+tMid.toFixed(1),
          draining, secondFresh, allValid,
          ok: draining && secondFresh && allValid};
});

// 25-c. 白の層の枷・試練の枷より、ラスボス戦中の枷が優先して効く
R.finalBossBaneTakesPriority = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(51); S.hero.party=[]; P.invuln=1e9;
  const boss=W.enemies.find(e=>e.boss);
  // 優先順位だけを見たいので、本来は同時に起きない状態をあえて重ねる
  S.run.zoneBane='heavy';
  S.run.trial={t:10, max:45, bane:'dull', wave:1};
  boss.revealed=true;
  stepSim(0.05);
  const activeId=S.run.bossBane.id;
  const wins = trialBane().id===activeId;
  S.run.trial=null; S.run.zoneBane=null;
  return {activeId, wins, ok: wins};
});

// 25-d. ボスを倒すと、切り替わる枷はその場で消える（もう戦っていないので）
R.finalBossBaneClearsOnVictory = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(51); S.hero.party=[]; P.invuln=1e9;
  const boss=W.enemies.find(e=>e.boss);
  boss.revealed=true;
  stepSim(0.05);
  const hadBane = !!S.run.bossBane;
  boss.hp=1; killEnemy(boss);
  const clearedBane = !S.run.bossBane;
  document.getElementById('m-boon').classList.remove('on');
  document.getElementById('m-clear').classList.remove('on');
  S.screen='game'; _boonPending=null;
  return {hadBane, clearedBane, ok: hadBane && clearedBane};
});

/* 25-e. 「主」なら誰でもではなく、本物のアビスの口（51階・uniqueBoss===FINAL_DEPTH）
   だけが対象。50階の主（初めの供物）は見つかった状態でも切り替わらない。 */
R.onlyRealFinalBossCycles = await pg.evaluate(()=>{
  S.greatDown={}; S.midDown={};   // ボスは一度倒すと出なくなる。各検証は未撃破から始める
  S.hero=newHero(); S.upg={}; startRun(50); S.hero.party=[]; P.invuln=1e9;
  const boss50=W.enemies.find(e=>e.boss);
  boss50.revealed=true;
  stepSim(0.5);
  const noBaneAt50 = !S.run.bossBane;
  const notFinalUnique = boss50.uniqueBoss!==FINAL_DEPTH;
  return {noBaneAt50, notFinalUnique, ok: noBaneAt50 && notFinalUnique};
});

/* 25-f. 1つの枷と付き合う時間を長く取る。
   15秒で回していたころは、読んで立ち回りを変える前に次へ移っていた。 */
R.finalBossBaneRunsLong = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(51); S.hero.party=[]; P.invuln=1e9;
  const boss=W.enemies.find(e=>e.boss);
  boss.revealed=true;
  stepSim(0.05);
  const id0=S.run.bossBane.id;
  stepSim(14);                                  // 旧設定なら、ここで既に1周している
  const sameAfter14 = S.run.bossBane.id===id0 && S.run.bossBane.t>0;
  return {secs:BOSS_BANE_SEC, id0, tLeft:+S.run.bossBane.t.toFixed(1),
          longEnough: BOSS_BANE_SEC>=30, sameAfter14,
          ok: BOSS_BANE_SEC>=30 && sameAfter14};
});

/* ============ 26. 最深部：名前・地名・分身の偽装・行き止まり ============ */

// 26-a. 主は「アビスの門番、アズレイア」。51階そのものの地名は「アビスの口」。
R.finalNames = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(51); S.hero.party=[]; P.invuln=1e9;
  const boss=W.enemies.find(e=>e.boss);
  return {boss:boss.name, place:floorPlaceName(51), zone:zoneAt(51).nm,
          place12:floorPlaceName(12),
          bossIsGuardian: boss.name==='アビスの門番、アズレイア',
          floorIsMouth:   floorPlaceName(51)==='アビスの口',
          placeDiffersFromZone: floorPlaceName(51)!==zoneAt(51).nm,
          otherFloorsUseZone:   floorPlaceName(12)===zoneAt(12).nm,
          ok: boss.name==='アビスの門番、アズレイア' && floorPlaceName(51)==='アビスの口'
              && floorPlaceName(12)===zoneAt(12).nm};
});

// 26-b. 分身は名前も大きさも本体と同じ。輪・王冠・HP帯は本体からも消える。
R.mirrorsIndistinguishable = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(51); S.hero.party=[]; P.invuln=1e9;
  const boss=W.enemies.find(e=>e.boss);
  boss.revealed=true;
  boss.hp=Math.round(boss.maxHp*0.6);      // 本体は既に削れている＝帯が出る条件
  const bareBoss = finalDisguised(boss);   // まだ幻はいない
  spawnFinalMirrors(boss, 3, null);
  const ms=W.enemies.filter(e=>e.mirror && !e.dead);
  const named = ms.length>0 && ms.every(m=>m.name===boss.name);
  const noPhantomTag = ms.every(m=>!/幻/.test(m.name));
  const sameSize = ms.every(m=>m.r===boss.r && m.looksBoss===true);
  const hidesBoss = finalDisguised(boss) && ms.every(m=>finalDisguised(m));
  // 幻を片付ければ、本体の印は戻る
  despawnFinalMirrors(boss);
  const marksReturn = !finalDisguised(boss);
  return {count:ms.length, bossName:boss.name, mirrorNames:ms.map(m=>m.name),
          quietBeforeClones: !bareBoss,
          named, noPhantomTag, sameSize, hidesBoss, marksReturn,
          ok: named && noPhantomTag && sameSize && hidesBoss && marksReturn && !bareBoss};
});

// 26-c. 51階から先へは降りられない。帰る道だけが残る。
//       穴は帰還ポータルを兼ねなくなった——帰るのは穴のそばのポータル（門番を倒すと開く）。
R.bottomStopsDescent = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; startRun(51); S.hero.party=[]; P.invuln=1e9;
  openStairs();
  const atBottom={title:el('st-title').textContent,
                  downHidden: el('st-down').style.display==='none',
                  holeHasNoReturn: el('st-ret').style.display==='none',
                  portalBesideHole: !!W.portal && Math.hypot(W.portal.x-W.fl.stair.x, W.portal.y-W.fl.stair.y)<3,
                  portalClosedWhileBoss: !!W.portal && !W.portal.open};
  // 押しても降りない（結線側にも歯止めがある）
  const d0=S.run.depth;
  el('st-down').click();
  const stayed = S.run.depth===d0;
  el('m-stairs').classList.remove('on'); setScreen('game');
  // 50階では今まで通り降りられる
  S.greatDown={}; S.midDown={};   // ボスは一度倒すと出なくなる。各検証は未撃破から始める
  startRun(50); P.invuln=1e9;
  openStairs();
  const at50={downShown: el('st-down').style.display!=='none'};
  el('m-stairs').classList.remove('on'); setScreen('game');
  return {atBottom, at50, stayed, depth:d0,
          canDescend50: canDescendFrom(50), stopsAt51: !canDescendFrom(51),
          portalAt51: returnPortalAt(51),
          ok: atBottom.downHidden && atBottom.holeHasNoReturn && atBottom.portalBesideHole && stayed
              && at50.downShown && returnPortalAt(51) && !canDescendFrom(51)};
});

// 26-d. 帰還による自動再開は撤廃済み——51階から帰っても開始階は動かず、
//       解放済み一覧が52階以降へはみ出すこともない。
R.bottomCapsResume = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; S.startDepth=1; startRun(51); S.hero.party=[]; P.invuln=1e9;
  returnToTown();
  const start=S.startDepth;
  const u=unlockedDepths();
  document.getElementById('m-ret').classList.remove('on');
  return {startDepth:start, unlocked:u, deepestUnlocked:Math.max(...u),
          startDepthUntouched: start===1,
          resumeCapped: start<=FINAL_DEPTH,
          noFloorsBeyond: u.every(d=>d<=FINAL_DEPTH),
          ok: start===1 && start<=FINAL_DEPTH && u.every(d=>d<=FINAL_DEPTH)};
});

/* ---------- 倒した大ボスは二度と出ない ----------
   同じ大ボスが何度も出ると、中継地点も大技も繰り返し取れてしまう。
   何より「倒した」という出来事が記録に残らない。 */
R.greatBossStaysDown = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={hp:9,atk:9}; S.hero.lv=30;
  S.deepest=25; S.greatKills=0; S.cleared2={}; S.greatDown={};
  startRun(10); enterFloor(10);
  const yn=(v)=>v?'はい':'いいえ';
  const first={tier:S.run.bossTier, bosses:W.enemies.filter(e=>e.boss).length,
               arena:yn(W.fl.arena), portalShut:yn(S.run.bossAlive)};
  const bs=W.enemies.find(e=>e.boss);
  if(bs) onGreatBossDown(bs);
  const killsAfter=greatKills();
  enterFloor(10);
  const secondArena=!!W.fl.arena, secondShut=!!S.run.bossAlive;
  const second={tier:S.run.bossTier, bosses:W.enemies.filter(e=>e.boss).length,
                arena:yn(secondArena), portalShut:yn(secondShut)};
  // まだ倒していない20階は、これまでどおり大ボス階
  enterFloor(20);
  const other={tier:S.run.bossTier, bosses:W.enemies.filter(e=>e.boss).length};
  // 15階（5の倍数）は中ボスのまま
  enterFloor(15);
  const mid={tier:S.run.bossTier};
  return {first, second, other, mid, killsAfter,
          firstVisitHasBoss: first.tier==='great' && first.bosses>0,
          goneOnRevisit: second.tier===null && second.bosses===0,
          revisitIsPlainFloor: !secondArena,
          portalOpenOnRevisit: !secondShut,
          untouchedGreatRemains: other.tier==='great' && other.bosses>0,
          midBossUnaffected: mid.tier==='mid',
          killCountKept: killsAfter===1,
          ok: first.tier==='great' && first.bosses>0
              && second.tier===null && second.bosses===0 && !secondArena
              && !secondShut && other.tier==='great' && other.bosses>0
              && mid.tier==='mid' && killsAfter===1};
});

/* 撃破の記録は口座側。潜り直しても消えない（同じ探索の中だけの話ではない）。 */
R.greatBossDownSurvivesNewRun = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={hp:9,atk:9}; S.deepest=25;
  S.greatKills=0; S.greatDown={};
  startRun(10); enterFloor(10);
  const bs=W.enemies.find(e=>e.boss);
  if(bs) onGreatBossDown(bs);
  // 死んで新しいキャラで潜り直す
  S.run=null; S.hero=newHero();
  startRun(10); enterFloor(10);
  return {tier:S.run.bossTier, bosses:W.enemies.filter(e=>e.boss).length,
          stillGone: S.run.bossTier===null && W.enemies.filter(e=>e.boss).length===0,
          ok: S.run.bossTier===null && W.enemies.filter(e=>e.boss).length===0};
});

/* ============ 二形態のボス（第10階層・空引きのヴェラ） ============
   ユーザー要望：「10階のボスを倒した後に第二形態に変身する。
   第一形態は人型でMサイズ、範囲攻撃は使わず遠距離攻撃がメイン。
   第二形態は今の状態」。

   ここで守りたいのは3つ。
     ・第一形態は**範囲攻撃を1つも持たない**（形の定義そのもの）
     ・削り切っても**死なず**、報酬も撃破記録も出ない（出したら二度もらえる）
     ・変身したら第二形態は**元の姿とまったく同じ値**に戻る */

// 10-a. 第一形態：人型Mサイズ・間合いを取る型・範囲技なし
R.formFirstShape = await pg.evaluate(()=>{
  S.greatDown={}; S.hero=newHero(); startRun(10); enterFloor(10);
  const e=W.enemies.find(x=>x.boss);
  // 範囲で当てる技（円・扇・輪・落石）は1つも持っていないこと
  const AOE=['slam','cleave','wave','pillars'];
  const hasAoe = e.moves.some(m=>AOE.includes(m));
  return {name:e.name, arch:e.arch.id, moves:e.moves.slice(), r:e.r, cr:e.cr,
          keepsDistance: e.arch.keep>0,          // 間合いを取る（回り型）
          shootsFromAfar: e.arch.range>3,        // 遠距離＝弾を撃つ側
          noAoe: !hasAoe,
          mSized: e.r>0.44 && e.r<0.85,          // 規格外(0.44)より大きく中ボス(0.85)より小さい
          hasSecondForm: !!e.form2,
          ok: e.arch.keep>0 && e.arch.range>3 && !hasAoe
              && e.r>0.44 && e.r<0.85 && !!e.form2};
});

// 10-b. 削り切っても死なない。報酬も撃破記録も出ない
R.formChangeGivesNoReward = await pg.evaluate(()=>{
  S.greatDown={}; S.beacons=[]; S.greatKills=0; S.bossClear=0; S.bossBoon={};
  S.hero=newHero(); startRun(10); enterFloor(10);
  const e=W.enemies.find(x=>x.boss);
  e.revealed=true;
  const before={hp:e.maxHp, moves:e.moves.slice()};
  e.hp=1; killEnemy(e);
  return {before, after:{hp:e.maxHp, moves:e.moves.slice()},
          survives: !e.dead,
          refilled: e.hp===e.maxHp,
          grew: e.maxHp>before.hp,
          noGreatKill: (S.greatKills||0)===0,
          noBeacon: (S.beacons||[]).length===0,
          noBossClear: (S.bossClear||0)===0,
          bossStillAlive: S.run.bossAlive!==false,
          ok: !e.dead && e.hp===e.maxHp && (S.greatKills||0)===0
              && (S.beacons||[]).length===0 && (S.bossClear||0)===0};
});

// 10-c. 第二形態は「今までのヴェラ」そのもの（技・大きさ・攻防が元に戻る）
R.formSecondIsTheOldBoss = await pg.evaluate(()=>{
  S.greatDown={}; S.hero=newHero(); startRun(10); enterFloor(10);
  const e=W.enemies.find(x=>x.boss);
  const stash=Object.assign({}, e.form2);       // 変身で戻るはずの値
  e.hp=1; killEnemy(e);
  const U=uniqueBossAt(10);
  const same = e.r===stash.r && e.cr===stash.cr
            && Math.abs(e.atkV-stash.atkV)<1e-6 && Math.abs(e.def-stash.def)<1e-6
            && Math.abs(e.ms-stash.ms)<1e-6 && e.maxHp===stash.maxHp;
  return {moves:e.moves.slice(), want:U.moves, name:e.name, firstName:U.nm, secondName:U.nm2,
          movesMatchTable: JSON.stringify(e.moves)===JSON.stringify(U.moves),
          statsRestored: same,
          rageReset: e.rage===false,
          formConsumed: !e.form2,                // 二度は変身しない
          // 姿が石の魔物に変わるので、名前も変わる（〈特徴、人名〉の形）
          renamed: e.name===U.nm2 && e.name!==U.nm,
          ok: JSON.stringify(e.moves)===JSON.stringify(U.moves) && same
              && e.rage===false && !e.form2 && e.name===U.nm2};
});

/* 10-f. 形態変化の見せ場。一度盤面を止めて、姿が変わったら咆哮を出し、
        そのあと戦闘へ戻る（ユーザー要望）。
        止め方に pauseGame は使えない——窓が無いと gamePaused() が自分で
        解除してしまうので、S.run.formFx で update() の頭を止めている。 */
R.formChangeFreezesThenRoars = await pg.evaluate(()=>{
  S.greatDown={}; S.hero=newHero(); startRun(10); enterFloor(10);
  if(typeof TH!=='undefined' && TH.immortal) TH.immortal();
  const e=W.enemies.find(x=>x.boss); e.revealed=true;
  e.hp=1; killEnemy(e);
  const froze = !!S.run.formFx;
  // 止まっているあいだ、主人公もボスも動かない
  const px=P.x, py=P.y, ex=e.x, ey=e.y;
  stepSim(0.3);
  const heldStill = Math.abs(P.x-px)+Math.abs(P.y-py)<1e-6
                 && Math.abs(e.x-ex)+Math.abs(e.y-ey)<1e-6;
  const stillFrozen = !!S.run.formFx;
  stepSim(BOSS_FORM_FX.roarAt);       // 咆哮の頃（2026-11-05 変身の演出で約3.6秒に延びた。時刻は表から読む）
  const roared = !S.run.formFx || S.run.formFx.roared===true;
  stepSim(BOSS_FORM_FX.dur);          // 明ける
  const resumed = !S.run.formFx;
  const stillAlive = !e.dead;
  return {froze, heldStill, stillFrozen, roared, resumed, stillAlive,
          ok: froze && heldStill && stillFrozen && roared && resumed && stillAlive};
});

// 10-d. 第一形態は激昂しても範囲技を開かない（形の定義が壊れない）
R.formFirstRageStaysRanged = await pg.evaluate(()=>{
  S.greatDown={}; S.hero=newHero(); startRun(10); enterFloor(10);
  const e=W.enemies.find(x=>x.boss);
  e.hp=Math.floor(e.maxHp*0.5);  bossRage(e);
  const AOE=['slam','cleave','wave','pillars'];
  return {raged:e.rage, moves:e.moves.slice(),
          stillNoAoe: !e.moves.some(m=>AOE.includes(m)),
          ok: e.rage===true && !e.moves.some(m=>AOE.includes(m))};
});

/* 10-e. 合計HPの配分。1形態だったころ（＝第二形態の素の値）に対して、
        合計が 1.05 倍に収まっていること。増えたぶんは範囲攻撃を持たない
        第一形態に乗っているので、長さは増えても危険度は据え置き。 */
R.formHpBudget = await pg.evaluate(()=>{
  S.greatDown={}; S.hero=newHero(); startRun(10); enterFloor(10);
  const e=W.enemies.find(x=>x.boss);
  const first=e.maxHp, second=e.form2.maxHp;
  const base=second/BOSS_FORM_HP.second/((UNIQUE_BOSSES[10].form1||{}).secondHpMul||1);        // 1形態だったころのHP（2026-11-30：ヴェラは第二形態のHPを secondHpMul 倍にしたので割り戻す。予算の考え方は変えない）
  const mul=((UNIQUE_BOSSES[10].form1||{}).secondHpMul||1);
  const ratio=(first+second/mul)/base;      // 第二形態の強化（secondHpMul）を除いた配分で見る
  return {first, second, base:Math.round(base), ratio:+ratio.toFixed(3),
          split:BOSS_FORM_HP,
          firstIsShorter: first<second,          // 顔見せの方を短くする
          withinBudget: Math.abs(ratio-1.05)<0.02,
          ok: first<second && Math.abs(ratio-1.05)<0.02};
});

/* 27. 帰還ポータルは穴とは別の物。ボスを倒すと穴のそばに現れ、帰るのはそちら。
       穴は降りるだけ（帰還ボタンを出さない）。 */
R.portalApartFromHole = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; S.greatDown={};
  startRun(5); S.hero.party=[]; P.invuln=1e9;
  const st=W.fl.stair, p=W.portal;
  const closedFirst = !!p && !p.open && S.run.bossAlive;
  const besideHole = !!p && Math.hypot(p.x-st.x, p.y-st.y)>=1.6 && Math.hypot(p.x-st.x, p.y-st.y)<3;
  const standOn = !!p && standable(p.x, p.y);
  const boss=W.enemies.find(e=>e.boss);
  while(!boss.dead){ boss.hp=0; killEnemy(boss); }
  document.querySelectorAll('.modal.on').forEach(m=>m.classList.remove('on')); setScreen('game');
  const opensOnKill = p.open===true;
  // 穴：降りるだけ
  P.x=st.x; P.y=st.y; interact();
  const hole={title:el('st-title').textContent, down:el('st-down').style.display!=='none',
              noReturn:el('st-ret').style.display==='none'};
  el('m-stairs').classList.remove('on'); setScreen('game');
  // ポータル：帰るだけ
  P.x=p.x; P.y=p.y; interact();
  const portal={title:el('st-title').textContent, noDown:el('st-down').style.display==='none',
                ret:el('st-ret').style.display!=='none', noHeal:el('st-heal').style.display==='none'};
  S.run.gold=40; S.gold=0;
  el('st-ret').click(); document.querySelectorAll('.modal.on').forEach(m=>m.classList.remove('on'));
  const wentHome = !S.run;
  // ポータル階でない階にはポータルが無い
  S.hero=newHero(); startRun(3);
  const noneOff = W.portal===null;
  return {hole, portal, closedFirst, besideHole, standOn, opensOnKill, wentHome, noneOff,
          holeOnlyDescends: hole.title==='降りる穴' && hole.down && hole.noReturn,
          portalOnlyReturns: portal.title==='帰還ポータル' && portal.noDown && portal.ret && portal.noHeal,
          ok: closedFirst && besideHole && standOn && opensOnKill && wentHome && noneOff
              && hole.down && hole.noReturn && portal.ret && portal.noDown};
});

/* --- 中ボスは一度倒したら二度と出ない（2026-11-14）。倒した階は中継地点になり、
       街からその階の帰還ポータルの前へ戻れる。 */
R.midOnce = await pg.evaluate(()=>{
  S.hero=newHero(); S.upg={}; S.greatDown={}; S.midDown={}; S.beacons=[]; S.bossBoon={};
  startRun(5); S.hero.party=[]; P.invuln=1e9;
  const hadBoss = !!W.enemies.find(e=>e.boss);
  const boss=W.enemies.find(e=>e.boss);
  while(!boss.dead){ boss.hp=0; killEnemy(boss); }
  document.querySelectorAll('.modal.on').forEach(m=>m.classList.remove('on')); setScreen('game');
  const recorded = midDowned(5);
  const beacon = unlockedDepths().includes(5);
  returnToTown(); document.querySelectorAll('.modal.on').forEach(m=>m.classList.remove('on'));
  S.startDepth=5; startRun(5);
  const noBoss = !W.enemies.some(e=>e.boss && !e.dead);
  const portalOpen = !!W.portal && W.portal.open;
  const atPortal = !!W.portal && Math.hypot(P.x-W.portal.x, P.y-W.portal.y) < 3;
  const fifteenStill = bossTierAt(15)==='mid';
  // 古いセーブ：恩寵の記録（bossBoon）から倒した中ボスを読み直す
  S.midDown=undefined; S.bossBoon={5:1, 10:1}; migrateMidDown();
  const migrated = midDowned(5) && !midDowned(15) && !S.midDown[10];
  S.midDown={}; S.bossBoon={}; S.beacons=[];
  return {hadBoss, recorded, beacon, noBoss, portalOpen, atPortal, fifteenStill, migrated,
          ok: hadBoss && recorded && beacon && noBoss && portalOpen && atPortal && fifteenStill && migrated};
});

await b.close();
console.log(JSON.stringify({errs,R},null,2));
