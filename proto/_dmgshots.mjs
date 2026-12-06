/* 英数字フォント差し替えの見本：output/abyssdot-sheet.png・hud.png・stat.png・town.png（390×844 dpr3）。測定ハーネス扱い */
import { boot, install } from './_h.mjs';
import fs from 'fs';
const {b, pg} = await boot(); await install(pg);
fs.mkdirSync('output',{recursive:true});
await pg.evaluate(async()=>{ await document.fonts.load('20px AbyssDot'); await document.fonts.load('20px BestTenDOT'); });
// 見本表
await pg.evaluate(()=>{
  const d=document.createElement('div'); d.id='_sheet';
  d.style.cssText='position:fixed;left:0;top:0;right:0;bottom:0;z-index:99999;background:#10141c;color:#e6e9f0;padding:8px;overflow:hidden;line-height:1.35';
  const all='ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789 + - . % ! ? / : ( ) , ; \' " = _ # & < > [ ] * ~ | @ $';
  const ex=['SP 65 / 599G','LV.12','HP 108/135','Lv.3 攻撃 +5 HP','EXP 12 / 40 次の階へ'];
  let h='';
  for(const [px] of [[12],[16],[20]]){
    h+=`<div style="font:10px/1 var(--font);color:#8b93a7;margin-top:6px">${px}px　上＝AbyssDot（英数字）／下＝BestTenDOT</div>`;
    h+=`<div style="font-family:'AbyssDot','BestTenDOT';font-size:${px}px;word-break:break-all">${all}</div>`;
    h+=`<div style="font-family:'BestTenDOT';font-size:${px}px;color:#8b93a7;word-break:break-all">${all}</div>`;
    for(const e of ex){
      h+=`<div style="display:flex;gap:10px;white-space:nowrap"><span style="font-family:'AbyssDot','BestTenDOT';font-size:${px}px;color:#ffd06a">${e}</span><span style="font-family:'BestTenDOT';font-size:${px}px;color:#8b93a7">${e}</span></div>`;
    }
  }
  d.innerHTML=h; document.body.appendChild(d);
});
await pg.screenshot({path:'output/abyssdot-sheet.png'});
await pg.evaluate(()=>document.getElementById('_sheet').remove());
// HUD
await pg.evaluate(()=>{ TH.run(5,{seed:21}); setScreen('game'); TH.immortal(); stepSim(0.5,{draw:true}); for(let i=0;i<3;i++){ draw(); updateHUD(); } });
await pg.waitForTimeout(300); await pg.screenshot({path:'output/hud.png'});
// ステータス
await pg.evaluate(()=>{ openStat(); });
await pg.waitForTimeout(300); await pg.screenshot({path:'output/stat.png'});
await pg.evaluate(()=>{ closeStat(); setScreen('town'); });
await pg.waitForTimeout(600); await pg.screenshot({path:'output/town.png'});
await b.close();
console.log('ok');
