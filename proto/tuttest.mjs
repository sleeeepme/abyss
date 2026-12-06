// 持ち物の薬草の連続使用・消耗品の先頭並び・初めての閃き／大技の案内（初回だけ・盤面停止・再開）。
import {boot,install,done} from './_h.mjs';
const {b,pg,errs}=await boot();await install(pg);const R={};
const SHOT=process.env.TUT_SHOT||'';
await pg.evaluate(()=>{ S.hero=newHero(); TH.run(1,{seed:5}); S.hero.party=[]; setScreen('game'); S.tutArt=false; S.tutUlt=false; });

// --- 消耗品は並べ方に関わらず先頭
R.consumFirst = await pg.evaluate(()=>{
  const sw=genBaseItem('sword',1,0), ax=genBaseItem('axe',1,0); ax.rar=3; ax.ident=true;
  S.run.loot=[sw,makeConsum('herb'),ax,makeConsum('salve'),makeConsum('herb')];
  const out={};
  for(const field of ['acquired','performance','rarity','type'])
    for(const direction of ['asc','desc']){
      S.itemSort={bag:{field,direction}};
      const o=sortedItemStacks(S.run.loot,'bag').map(s=>isConsum(s.it));
      out[field+direction]=o.slice(0,2).every(Boolean) && o.slice(2).every(x=>!x);
    }
  S.itemSort=null;
  return out;
});

// --- 薬草を続けて使える（仲間なし／仲間あり。画面が bag のまま、スクロール位置も保つ）
R.herbSolo = await pg.evaluate(async ()=>{
  S.run.loot=[...Array.from({length:12},()=>genBaseItem('sword',1,0)),makeConsum('herb'),makeConsum('herb'),makeConsum('herb')];
  S.hero.hpNow=1; openBag();
  const taps=[];
  for(let i=0;i<3;i++){
    const n=S.run.loot.filter(x=>x.consum==='herb').length;
    const node=document.querySelector('#bag-loot .item');       // 先頭＝薬草
    node.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    await new Promise(r=>setTimeout(r,800));                    // tapAccepted の 700ms をまたぐ
    taps.push({before:n, after:S.run.loot.filter(x=>x.consum==='herb').length, screen:S.screen});
  }
  closeBag();
  return {stayedOpen:taps.every(t=>t.screen==='bag'), used:taps.every(t=>t.after===t.before-1), hp:S.hero.hpNow>1};
});
R.herbParty = await pg.evaluate(async ()=>{
  S.run.loot=[...Array.from({length:12},()=>genBaseItem('sword',1,0)),makeConsum('herb'),makeConsum('herb')];
  const ally=makeAlly(1,S.hero); S.hero.party=[ally]; ally.hpNow=1; openBag();
  const box=document.querySelector('#m-bag .box'); box.scrollTop=0;
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  // 2026-12-04：同じ薬が残っている間は選ぶ窓のまま続けて使え、最後の1個を使うと持ち物へ戻る
  document.querySelector('#bag-loot .item').dispatchEvent(new MouseEvent('click',{bubbles:true}));
  await wait(100);
  const picker=S.screen==='btarget';
  document.querySelector('[data-ut="1"]').dispatchEvent(new MouseEvent('click',{bubbles:true}));
  await wait(300);
  const stays=S.screen==='btarget' && /残り 1/.test(document.getElementById('bt-sub').textContent);
  document.querySelector('[data-ut="1"]').dispatchEvent(new MouseEvent('click',{bubbles:true}));
  await wait(300);
  const back=S.screen==='bag' && document.getElementById('m-bag').classList.contains('on');
  const left=S.run.loot.filter(x=>x.consum==='herb').length;
  closeBag(); S.hero.party=[];
  return {picker, stays, back, left0:left===0};
});
// 仲間ありで来た先が持ち物でもステータスでも、同じ窓へ同じ位置で戻る
R.scrollKept = await pg.evaluate(async ()=>{
  S.run.loot=[...Array.from({length:30},()=>genBaseItem('sword',1,0)),makeConsum('herb'),makeConsum('herb')];
  const ally=makeAlly(1,S.hero); S.hero.party=[ally]; ally.hpNow=1; openBag();
  const box=document.querySelector('#m-bag .box'); box.scrollTop=140;
  const y0=box.scrollTop;
  openUseTarget(S.run.loot.find(isConsum));
  document.querySelector('[data-ut="0"]').dispatchEvent(new MouseEvent('click',{bubbles:true}));
  document.getElementById('bt-close').dispatchEvent(new MouseEvent('click',{bubbles:true}));   // 薬草が残っているので閉じて戻る
  const y1=box.scrollTop; closeBag(); S.hero.party=[];
  return {moved:y0>0, kept:Math.abs(y1-y0)<2};
});

// --- 閃きの案内：閃き→名前の窓→（閉じたら）吹き出し。盤面は止めない。初回だけ
R.artTut = await pg.evaluate(async ()=>{
  S.tutArt=false; _tutPend=null; _tutQueue.length=0;
  S.hero.equip.weapon=buildItem(BASES.find(b=>b.id==='sword'),RARITY[0],5);
  S.arts={}; S.artPick={};
  const RNG0=RNG; RNG=()=>0;                 // 必ず閃く（乱数列は使い捨て。末尾で戻す）
  tryFlashArt('sword'); RNG=RNG0;
  const o={};
  stepSim(0.5); o.notYet=!el('m-tut').classList.contains('on');
  stepSim(1.6);
  o.nameFirst=el('m-artname').classList.contains('on') && !el('m-tut').classList.contains('on') && !S.tutArt;
  stepSim(2);
  o.stillWaitsForName=!el('m-tut').classList.contains('on') && !S.tutArt;
  closeArtRename(); updateHUD();
  const weapon=S.hero.equip.weapon;
  S.hero.equip.weapon=null; updateHUD();
  stepSim(2);
  o.waitsForButton=!el('artbtn').classList.contains('on') && !S.tutArt && !el('m-tut').classList.contains('on');
  S.hero.equip.weapon=weapon; updateHUD();
  stepSim(1.6);
  o.shown=el('m-tut').classList.contains('on') && S.tutArt===true;
  o.notPaused=gamePaused()===false;
  o.notModal=!el('m-tut').classList.contains('modal') && !document.querySelector('.modal.on');
  const t0=S.hero.x, f0=_tickCount; stepSim(1); o.simRuns=_tickCount>f0;
  o.text=el('tut-body').textContent==='このボタンで武器技を使う。';
  o.title=el('tut-title').textContent==='技を閃いた';
  o.dismissMs=TUT_DISMISS_MS===10000;
  // 「ステータスで技を付け替えられる」の案内は、閃きの吹き出しが消えてから順番に出す
  updateHUD(); o.guideWaits=!el('statbtn').classList.contains('art-guide');
  closeTut(); updateHUD(); o.guideAfter=el('statbtn').classList.contains('art-guide');
  // 吹き出しは端末の画素に揃った位置に置く（半画素ずれると枠に細い線・四隅の欠け。2026-12-04）
  { const r=document.querySelector('.art-guide-note').getBoundingClientRect(), d=devicePixelRatio;
    const ok=v=>Math.abs(v*d-Math.round(v*d))<0.01;
    o.guideOnPixels=ok(r.left)&&ok(r.top)&&ok(r.width)&&ok(r.height); }
  // 10秒で消えて、二度と出ない
  _artGuideAt-=TUT_DISMISS_MS+1; updateHUD();
  o.guideGoneAfter10s=!el('statbtn').classList.contains('art-guide') && S.tutArtEquipSeen===true;
  updateHUD(); o.guideStaysGone=!el('statbtn').classList.contains('art-guide');
  return o;
});
if(SHOT){ await pg.evaluate(()=>{ for(let i=0;i<3;i++){ draw(); updateHUD(); } }); await pg.waitForTimeout(300); await pg.screenshot({path:SHOT+'-art.png'}); }
// 吹き出しの外のタップは奪わない（持ち物ボタンがそのまま効く）。タップで閉じるのは吹き出しだけ。
const bagButton=await pg.locator('#bagbtn').boundingBox();
R.artTutPassThrough = await pg.evaluate(()=>({pointerNone:getComputedStyle(el('m-tut')).pointerEvents==='none', bubbleAuto:getComputedStyle(el('m-tut').querySelector('.tut-bubble')).pointerEvents==='auto'}));
await pg.touchscreen.tap(bagButton.x+bagButton.width/2,bagButton.y+bagButton.height/2);
R.artTutClose = await pg.evaluate(()=>{
  const bagOpened=S.screen==='bag' || el('m-bag').classList.contains('on');
  return {bagOpened, closedByScreenChange:!el('m-tut').classList.contains('on') && _tutOpen===null};
});
await pg.evaluate(()=>{ if(typeof closeBag==='function') closeBag(); setScreen('game'); updateHUD(); });
// 吹き出し自身のタップで閉じる／10秒で自然に消える（盤面は終始止まらない）
R.artTutTapAndTimer = await pg.evaluate(async ()=>{
  const o={};
  S.tutArt=false; _tutPend=null; openTut('art');
  o.opened=el('m-tut').classList.contains('on');
  return o;
});
await pg.waitForTimeout(800);
{
  const bb=await pg.locator('#m-tut .tut-bubble').boundingBox();
  await pg.touchscreen.tap(bb.x+bb.width/2,bb.y+bb.height/2);
}
R.artTutTapAndTimer2 = await pg.evaluate(async ()=>{
  const o={};
  await new Promise(r=>setTimeout(r,100));
  o.tapCloses=!el('m-tut').classList.contains('on') && gamePaused()===false && S.screen==='game';
  S.tutArt=false; openTut('art');
  const t=_tutDismissTimer; o.timerSet=!!t;
  return o;
});
await pg.waitForTimeout(9000);
R.artTutAt9 = await pg.evaluate(()=>({stillOn:el('m-tut').classList.contains('on')}));
await pg.waitForTimeout(1600);
R.artTutAt10 = await pg.evaluate(()=>({gone:!el('m-tut').classList.contains('on') && gamePaused()===false}));
R.artTutOnce = await pg.evaluate(()=>{
  S.arts={}; const RNG0=RNG; RNG=()=>0; tryFlashArt('sword'); RNG=RNG0;
  stepSim(2); closeArtRename(); stepSim(4);
  return {notAgain:!el('m-tut').classList.contains('on') && _tutPend===null};
});

// --- 瞬歩の窓（target なし）：止める。撮影用
R.dashTut = await pg.evaluate(()=>{
  S.tutDash=false; _tutPend=null; closeTut(); queueTut('dash'); stepSim(2);
  return {shown:el('m-tut').classList.contains('on') && el('m-tut').classList.contains('modal') && !el('m-tut').hasAttribute('data-target'), paused:gamePaused()===true};
});
if(SHOT){ await pg.evaluate(()=>{ for(let i=0;i<3;i++){ draw(); updateHUD(); } }); await pg.waitForTimeout(300); await pg.screenshot({path:SHOT+'-dash.png'}); }
await pg.evaluate(()=>closeTut());

// --- 大技の案内
R.ultTut = await pg.evaluate(()=>{
  S.greatKills=0; S.ult=null; S.ultLv={}; S.tutUlt=false; _tutPend=null; closeTut();
  onGreatBossDown({tier:'great'});
  const o={};
  stepSim(0.5); o.notDuringBanner=!document.getElementById('m-tut').classList.contains('on');
  stepSim(8,{draw:true});
  o.shown=document.getElementById('m-tut').classList.contains('on') && S.tutUlt===true;
  o.paused=gamePaused()===true;
  const t=document.getElementById('tut-body').textContent;
  o.text=t==='このボタンで大技を使う。';
  o.buttonVisible=el('ultbtn').getBoundingClientRect().width>0;
  return o;
});
if(SHOT){ await pg.evaluate(()=>{ for(let i=0;i<3;i++){ draw(); updateHUD(); } }); await pg.waitForTimeout(300); await pg.screenshot({path:SHOT+'-ult.png'}); }
const noButton=await pg.locator('#m-tut button').count()===0;
await pg.locator('#m-tut').waitFor({state:'hidden',timeout:12000});
R.ultTutAutoClose={noButton,resumed:await pg.evaluate(()=>!gamePaused())};
R.ultTutOnce = await pg.evaluate(()=>{
  onGreatBossDown({tier:'great'}); stepSim(10,{draw:true});
  return {notAgain:!document.getElementById('m-tut').classList.contains('on')};
});
await done(b,errs,R);
