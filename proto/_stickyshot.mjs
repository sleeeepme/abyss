// 下部固定ボタンの撮影（390x844 dpr3）。出力 output/sticky-*.png。各画面でボタンが見えているかも数値で出す。
import { boot, install } from './_h.mjs';
const {b, pg} = await boot(); await install(pg);
await pg.setViewportSize({width:390,height:844});
const out={};
const shot=async(name,sel)=>{
  await pg.waitForTimeout(350);
  out[name]=await pg.evaluate((sel)=>{
    const bt=document.querySelector(sel), r=bt.getBoundingClientRect();
    const bx=bt.closest('.box')||bt.closest('.screen');
    return {btnBottom:Math.round(r.bottom), vh:innerHeight, visible:r.bottom<=innerHeight&&r.top>=0,
      scrollable:bx.scrollHeight>bx.clientHeight+2, topBtn:Math.round(r.top)};
  },sel);
  await pg.screenshot({path:`output/sticky-${name}.png`});
};
await pg.evaluate(()=>{
  TH.run(1,{seed:21}); TH.floor(9);
  S.hero.lv=12;
  for(let i=0;i<3;i++){ const a=TH.ally(9,['knight','thief','priest'][i],10); a.slot=i; uniqueAllyName(a,party()); S.hero.party.push(a); }
  for(let i=0;i<24;i++){ const it=buildItem(pickBase(9),RARITY[1+(i%3)],9); S.run.loot.push(it); }
  openStat();
});
await shot('stat','#stat-ok');
await pg.evaluate(()=>{ closeStat(); openBag(); });
await shot('bag','#bag-ok');
await pg.evaluate(()=>{ closeBag(); openAllyEquip(party()[0],'game'); });
await shot('allyeq','#ae-close');
await pg.evaluate(()=>{ document.getElementById('m-allyeq').classList.remove('on'); setScreen('town');
  for(let i=0;i<40;i++) S.stash.push(buildItem(pickBase(9),RARITY[1+(i%3)],9));
  setScreen('stash'); });
await shot('town-stash','#scr-stash .back');
console.log(JSON.stringify(out,null,1));
await b.close();
