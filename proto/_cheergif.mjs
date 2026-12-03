/* レベルアップで喜ぶ様子をコマ撮り（/tmp/cheer/f000.png…）。測定ハーネス扱い（掃引に入らない） */
import { boot, install } from './_h.mjs';
import fs from 'fs';
const {b, pg} = await boot(); await install(pg);
fs.mkdirSync('/tmp/cheer',{recursive:true});
const info=await pg.evaluate(()=>{
  TH.run(1,{seed:21}); TH.floor(8); TH.immortal(); TH.clearEnemies(); setScreen('game');
  ['knight','mage'].forEach((job,i)=>{ const a=TH.ally(8,job,10); a.slot=i; a.x=P.x+(i?-1.4:1.4); a.y=P.y+0.3; uniqueAllyName(a,party()); S.hero.party.push(a); });
  stepSim(0.3,{draw:true});
  window._freeze=()=>{ P.vx=P.vy=0; party().forEach(a=>{a.vx=a.vy=0;}); };
  return {TS, dpr:devicePixelRatio};
});
const N=40;
for(let i=0;i<N;i++){
  const c=await pg.evaluate((i)=>{
    if(i===4) addXp(S.hero, xpNeed(S.hero.lv)+1, true);
    if(i>0) TH.step(1/20);
    draw(); return {x:Math.round(innerWidth/2), y:Math.round(innerHeight/2)};
  }, i);
  const s=info.dpr;
  await pg.screenshot({path:`/tmp/cheer/f${String(i).padStart(3,'0')}.png`, clip:{x:c.x-70,y:c.y-62,width:140,height:110}});
}
await b.close();
