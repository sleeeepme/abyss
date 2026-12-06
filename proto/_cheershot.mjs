import { boot, install } from './_h.mjs';
const {b, pg} = await boot(); await install(pg);
await pg.evaluate(()=>{
  TH.run(1,{seed:21}); TH.floor(8); TH.immortal(); TH.clearEnemies();
  ['knight','mage'].forEach((job,i)=>{ const a=TH.ally(8,job,10); a.slot=i; a.x=P.x+(i?-1.6:1.6); a.y=P.y+0.2; uniqueAllyName(a,party()); S.hero.party.push(a); });
  stepSim(0.3,{draw:true});
  addXp(S.hero, xpNeed(S.hero.lv)+1, true);
  window.update=()=>{};
  const m=party()[0]; m.cheer.delay=0; m.cheer.t=0.13; m.cheer.kind='join';
  P.cheer.t=0.16;
  W.fx.forEach(f=>{ if(f.t==='cheernote'){ f.life=0.5; } });
  for(let i=0;i<3;i++) draw();
});
await pg.waitForTimeout(200);
await pg.screenshot({path:'/tmp/cheer-full.png'});
const info=await pg.evaluate(()=>({w:innerWidth,h:innerHeight,TS}));
console.log(JSON.stringify(info));
await b.close();
