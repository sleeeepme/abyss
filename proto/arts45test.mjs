// 武器技 lv4・lv5（2026-12-02）：並び・閃きの傾斜・新しい技の働き
import { boot, install } from './_h.mjs';
const {b, pg} = await boot(); await install(pg);
const errs=[]; pg.on('pageerror',e=>errs.push(e.message));
const R = await pg.evaluate(()=>{
  const R={};
  const WANT={sword:['居合','回転斬り','残像剣','残影','多段斬り'], great:['大回転斬り','地走り','レイジングアッパー','ベアクラッシュ','ガードブレイク'],
    dagger:['乱斬り','ダンシングソード','ミラージュ','剣の雨','ショットダガー'], axe:['トマホーク','スピンアクス','スパイラルホーク','フレアエッジ','巨人狩り'],
    spear:['スウィング','ショットランス','ドラグーン','稲妻','無双三段'], bow:['アローレイン','連射','バーストショット','サンダーショット','フロストノヴァ'],
    mace:['アームブレイク','癒し打ち','ホーリーシールド','地ならし','ぶちかまし'], staff:['フレイム','アイシクルエッジ','ライトニング','クイック','サモン']};
  R.order = Object.keys(WANT).every(k=>JSON.stringify(artsOf(k).map(d=>d.nm))===JSON.stringify(WANT[k]));
  R.icons = Object.values(WEAPON_ARTS).flat().every(d=>!!SKILL_ICON_GRID[d.id]);
  R.pixel = Object.values(WEAPON_ARTS).flat().every(d=>PIXEL_ART_FX.span(d.id)>0);
  R.flash5 = ART_FLASH_P.length===5 && ART_FLASH_P[3]<ART_FLASH_P[2] && ART_FLASH_P[4]<ART_FLASH_P[3];
  // 待ち：平均を越えると閃きやすくなる
  const q=artFlashChance('sword',5,false,0), mean=1/q;
  R.pity = Math.abs(artFlashChance('sword',5,false,mean*2)/q-3)<1e-6 && artFlashChance('sword',5,false,mean*0.5)===q;
  // 期待値（熟練0、待ちあり）の目安：lv5 の1段ぶんの平均が 3000〜8000 発
  let ex=0, surv=1; for(let n=1;n<40000;n++){ const p=artFlashChance('sword',5,false,n); ex+=surv*p*n; surv*=1-p; }
  R.lv5mean = Math.round(ex); R.lv5ok = ex>3000 && ex<9000;
  // 場を作る
  TH.run(1,{seed:5}); TH.floor(6); W.traps=[]; P.invuln=0;   // 罠（traps.js）が試し場に掛からないように S.hero.hpNow=stats(S.hero).maxHp;
  let best=null;
  for(let y=5;y<W.fl.H-5&&!best;y++) for(let x=6;x<W.fl.W-6&&!best;x++){ let ok=true;
    for(let dy=-3;dy<=3&&ok;dy++) for(let dx=-5;dx<=5&&ok;dx++) if(solid(x+dx,y+dy)) ok=false;
    if(ok) best={x:x+0.5,y:y+0.5}; }
  const proto=W.enemies.find(e=>!e.boss);
  const place=(list)=>{ P.x=best.x; P.y=best.y; P.dirx=1; P.diry=0; W.arts=[]; W.enemies=list.map(([dx,dy])=>Object.assign({},proto,{x:best.x+dx,y:best.y+dy,hp:1e6,maxHp:1e6,atkV:5,ms:0,dead:false,st:{},bu:{},cd:99,frz:0,artDefDown:0,artAtkDown:0,elite:false,boss:false,r:0.32})); gridBuild(); return W.enemies; };
  const run=(s)=>{ for(let i=0;i<Math.round(s*60);i++) stepSim(1/60); };
  const fire=id=>fireArt(artDef(id), S.hero);

  let es=place([[1.5,0],[2,0.5]]); fire('gtguard'); R.guard = es.every(e=>e.artDefDown>9);
  const dmgOf=(e,def)=>resolveDamage(e,[{type:'slash',amount:100}],10,{noVariance:true}).total;
  es[0].def=80; es[1].def=80; es[1].artDefDown=0; R.guardDef = dmgOf(es[0])>dmgOf(es[1]);
  es=place([[1.2,0]]); fire('mcarm'); R.arm = es[0].artAtkDown>9;
  S.hero.hpNow=5000; const h0=S.hero.hpNow; P.invuln=0; hitPlayer(es[0], 40, 'blunt', 10); const d1=h0-S.hero.hpNow;
  es[0].artAtkDown=0; S.hero.hpNow=h0; P.invuln=0; hitPlayer(es[0], 40, 'blunt', 10); const d2=h0-S.hero.hpNow; S.hero.hpNow=stats(S.hero).maxHp;
  R.armDmg = d1>0 && d1<d2;
  es=place([[1.5,0]]); fire('axflare'); R.flareElem = stats(S.hero).dmgType==='fire'; run(11); R.flareEnds = stats(S.hero).dmgType!=='fire';
  es=place([[5,0]]); fire('dgshot'); const st=stats(S.hero); R.shot = st.proj==='arrow' && st.range>=5.5;
  const a1=TH.ally(6,'warrior',6); S.hero.party=[a1]; a1.x=best.x-1; a1.y=best.y;
  const as0=allyStats(a1).aspd, hs0=stats(S.hero).aspd; fire('stquick');
  R.quick = Math.abs(allyStats(a1).aspd/as0-1.15)<1e-6 && Math.abs(stats(S.hero).aspd/hs0-1.15)<1e-6;
  S.hero.barrier=0; a1.barrier=0; fire('mcshield'); R.shieldAll = S.hero.barrier>=1 && a1.barrier>=1;
  S.hero.party=[]; S.hero.artBuff={};
  es=place([[2,0],[-3,1],[0,-2.5],[4,2]]); const hp=es.map(e=>e.hp); fire('swzanzo'); R.screen = es.every((e,i)=>e.hp<hp[i]);
  es=place([[1.2,0]]); const x0=P.x; fire('swzanei'); R.back = P.x < x0-1.5 && P.invuln>0 && es[0].hp<1e6; R.backDbg=[P.x-x0, P.invuln, 1e6-es[0].hp];
  es=place([[1.0,0],[2.2,0.2]]); P.invuln=0; fire('gtbear'); R.bearInv = P.invuln>0.8; run(1.0); R.bear = P.x>best.x+2 && es.every(e=>e.hp<1e6);
  es=place([[1.2,0]]); fire('mcslam'); run(1.0); R.slam = es[0].x > best.x+2.2;
  es=place([[1.5,0]]); es[0].boss=true; fire('mcslam'); run(1.0); R.slamBoss = Math.abs(es[0].x-(best.x+1.5))<0.05;
  es=place([[2.5,0],[3,0.6]]); fire('bwnova'); R.nova = es.every(e=>e.frz>1);
  es=place([[1.5,0]]); const e1=es[0]; fire('axgiant'); const small=1e6-e1.hp; es=place([[1.5,0]]); es[0].elite=true; gridBuild(); fire('axgiant'); const big=1e6-es[0].hp; R.giant = big>small*1.3; R.giantDbg=[small,big];
  es=place([[1.2,0],[4,0.5]]); fire('spthunder'); R.thunder = es[1].hp<1e6 && hasStatus(es[1],'shock') && stats(S.hero).dmgType==='shock';
  S.hero.artBuff={};
  es=place([[1.5,0]]); P.invuln=0; fire('spmusou'); R.musou = P.invuln>0.6; run(0.8); R.musouHits = es[0].hp<1e6;
  es=place([[2.5,0],[3,0.5]]); fire('dgrain'); run(1.2); R.rain = es.some(e=>e.hp<1e6);
  es=place([[3,0]]); fire('stsummon'); R.summon = W.arts.filter(f=>f.kind==='artsummon').length===1; run(2.5); R.summonShoots = es[0].hp<1e6;
  fire('stsummon'); R.summonOnce = W.arts.filter(f=>f.kind==='artsummon').length===1;
  es=place([[1.5,0],[2,0.4]]); fire('mcquake'); R.quake = es.every(e=>e.hp<1e6);
  // 段の進み：lv4 は lv3 の後
  S.arts={sword:3}; S.artSince={}; let got=null;
  for(let i=0;i<200000 && !got;i++) got=tryFlashArt('sword');
  R.flash4 = got && got.id==='swzanei' && S.arts.sword===4 && S.artSince.sword===0;
  if(typeof closeArtRename==='function') try{ closeArtRename(); }catch(e){}

  R.cd = artCooldown(artDef('swzanei'),false)===5 && artCooldown(artDef('iai'),false)===8;
  R.mirage = artDef('dgmirage').t===5;
  /* 連続攻撃の技は鍛錬Lvで回数が増える（多段斬り・乱斬り 3→5、連射 5→8）。威力は据え置き */
  S.cleared2={30:1}; const hitsAt=(id,n)=>{ S.artUses={[id]:n}; return artGrowthDef(artDef(id), S.hero); };
  R.growHits = hitsAt('swmulti',0).hits===3 && hitsAt('swmulti',60).hits===4 && hitsAt('swmulti',200).hits===5 && hitsAt('swmulti',200).mult===artDef('swmulti').mult
    && hitsAt('dgslash',200).hits===5 && hitsAt('bwrapid',200).hits===8 && Math.abs(hitsAt('iai',200).mult/artDef('iai').mult-1.4)<1e-9;
  /* 実際に5回当たる（Lv.5 の多段斬り） */
  S.artUses={swmulti:200}; es=place([[1.2,0]]); let n=0; const H0=hitEnemy; hitEnemy=function(){ if(duelCtx && duelCtx.kind==='art') n++; return H0.apply(this, arguments); };
  fire('swmulti'); run(1.2); hitEnemy=H0; R.growHitsReal = n===5; R.growN=n;
  R.growText = artGrowthBonusText(artDef('swmulti')).includes('攻撃回数 5回');
  /* 回転系は範囲が広がり（Lv.5 で +40%）、無双三段以外の連続攻撃は回数が増える */
  R.growSpin = ['swspin','gtspin','axspin','spswing'].every(id=>Math.abs(hitsAt(id,200).r/artDef(id).r-1.4)<1e-9 && hitsAt(id,200).mult===artDef(id).mult);
  R.growMore = hitsAt('gtspin',200).hits===4 && hitsAt('spswing',200).hits===4 && hitsAt('axspiral',200).hits===5 && hitsAt('sticicle',200).hits===5
    && hitsAt('bwthunder',200).hits===5 && hitsAt('dgrain',200).n===16 && hitsAt('spmusou',200).hits===3;
  S.artUses={gtspin:200}; es=place([[3.3,0]]); fire('gtspin'); R.spinReach = es[0].hp<1e6;   // 基本 3.2 マスの外にも届く
  S.cleared2={}; S.artUses={};
  R.ok = Object.entries(R).filter(([k])=>!['lv5mean','backDbg','giantDbg','growN'].includes(k)).every(([k,v])=>v===true);
  return R;
});
R.errs=errs;
console.log(JSON.stringify(R,null,1));
await b.close();
