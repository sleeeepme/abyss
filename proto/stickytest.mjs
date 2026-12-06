// 閉じる／戻るが画面下に固定されている（長い中身でも下端に見える）
import { boot, install } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
await pg.setViewportSize({width:390,height:844});
const vis=(sel)=>pg.evaluate((sel)=>{const r=document.querySelector(sel).getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;},sel);
const R={};
await pg.evaluate(()=>{ TH.run(1,{seed:21}); TH.floor(9); S.hero.lv=12;
  for(let i=0;i<3;i++){const a=TH.ally(9,['knight','thief','priest'][i],10);a.slot=i;uniqueAllyName(a,party());S.hero.party.push(a);}
  openAllyEquip(party()[0],'game'); });
await pg.waitForTimeout(300);
R.allyEqCloseVisible=await vis('#ae-close');
await pg.evaluate(()=>{ document.getElementById('m-allyeq').classList.remove('on'); setScreen('town');
  for(let i=0;i<40;i++) S.stash.push(buildItem(pickBase(9),RARITY[1+(i%3)],9)); setScreen('stash'); });
await pg.waitForTimeout(300);
R.stashBackVisible=await vis('#scr-stash .back');
console.log(JSON.stringify({errs,R})); await b.close();
