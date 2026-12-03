/* 2026-12-03：ヴェラ（10F）の第一形態に中ボス戦の曲、第二形態でボス戦の曲（vera2）。
   あわせて、フレイムのリキャストが同じ段の技の1.3倍になっていること。 */
import { boot, install } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const wait=ms=>pg.waitForTimeout(ms);
const R={};
await pg.evaluate(()=>{ TH.run(10,{seed:7}); TH.floor(10); setScreen('game'); });
await wait(600);
R.notBeforeFight = await pg.evaluate(()=>ABYSS_AUDIO.inspect().music.want)!=='midboss';
await pg.evaluate(()=>{ const v=W.enemies.find(e=>e.boss); v.revealed=true; });
await wait(600);
R.form1Midboss = await pg.evaluate(()=>ABYSS_AUDIO.inspect().music.want)==='midboss';
R.form2Vera2 = await pg.evaluate(()=>{ const v=W.enemies.find(e=>e.boss); bossChangeForm(v); return ABYSS_AUDIO.inspect().music.want; })==='vera2';
Object.assign(R, await pg.evaluate(()=>{
  const f=artDef('stflame'), ice=artDef('sticicle');
  const tier1=WEAPON_ARTS.staff.find(a=>a.id!=='stflame' && artTier(a)===1) || artDef('swslash');
  const other = ART_BASES.flatMap(b=>artsOf(b)).find(a=>artTier(a)===1 && a.id!=='stflame');
  return { flameCd130: Math.abs(artCooldown(f,false)/artCooldown(other,false)-1.3)<1e-9,
           othersUnchanged: Math.abs(artCooldown(other,false)-ART_CD[0])<1e-9 };
}));
console.log(JSON.stringify({errs, R}, null, 2));
await b.close();
