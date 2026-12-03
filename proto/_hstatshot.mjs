// 探索中ステータス（#m-stat）と仲間の装備画面の撮影。出力 output/hstat.png / output/ally.png
import { boot, install } from './_h.mjs';
const {b, pg} = await boot(); await install(pg);
await pg.evaluate(()=>{
  TH.run(1,{seed:21}); TH.floor(9);
  S.hero.lv=12; S.hero.hpNow=Math.floor(stats(S.hero).maxHp*0.8);
  S.relics=S.relics||[];
  const a=TH.ally(9,'knight',10); a.slot=0; uniqueAllyName(a,party()); S.hero.party.push(a);
  openStat();
});
await pg.waitForTimeout(400); await pg.screenshot({path:'output/hstat.png'});
await pg.evaluate(()=>{ closeStat(); openAllyEquip(party()[0],'game'); });
await pg.waitForTimeout(400); await pg.screenshot({path:'output/ally.png'});
await b.close();
