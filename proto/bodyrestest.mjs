// 雑魚の耐性：物理3種は体の作り（種ごと）、属性は系統。ボスは従来どおり。
import { boot, install, done } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R={};

R.body = await pg.evaluate(()=>{
  const z=(f,a)=>zakoRes(f,a);
  const bone=z('undead','rush'), hound=z('beast','rush'), ember=['rush','range','turret','swarm'].map(a=>z('flame',a));
  const beastKinds=['rush','range','turret','swarm'].map(a=>JSON.stringify(z('beast',a)));
  const bossRes=FAMILY.find(f=>f.id==='undead').res;
  return {
    boneWeakBlunt: bone.blunt<=-15,
    boneResistSlash: bone.slash>=30,
    boneResistPierce: bone.pierce>=20,
    houndWeakSlash: hound.slash<=-15,
    houndWeakFire: hound.fire<=-15,
    sameFamilyDiffers: new Set(beastKinds).size>1,
    emberAllFireResist: ember.every(r=>r.fire>=50),
    emberAttrFromFamily: z('flame','rush').frost===-50 && z('flame','swarm').frost===-50,
    cached: z('beast','rush')===z('beast','rush'),
    bossUnchanged: bossRes.slash===40 && bossRes.blunt===-35 && bossRes.frost===30 && bossRes.fire===-20,
    everyZakoAssigned: FAMILY.every(f=>ARCH.every(a=>!!zakoBodyOf(f.id,a.id) && !!BODY_KIND[zakoBodyOf(f.id,a.id)])),
  };
});

// 実際に生成された雑魚は体質の耐性を持ち、ボスは系統の耐性のまま
R.spawned = await pg.evaluate(()=>{
  S.name='t'; if(!S.hero) startAdventure(); window.DROP_IN=false; S.tutStone=true;
  let n=0, ok=0, bossOk=true;
  for(const d of [5,15,25]){ S.salt=d; S.runs=d; startRun(d); setScreen('game');
    for(const e of W.enemies){
      if(e.boss){ if(e.res!==e.fam.res) bossOk=false; continue; }
      if(e.undying||e.swarmling||e.uniq||e.intruder||!e.arch||!e.fam||!ZAKO_BODY[e.fam.id]) continue;
      n++; if(JSON.stringify(e.res)===JSON.stringify(zakoRes(e.fam,e.arch.id))) ok++; } }
  return {sawZako:n>0, allMatch:ok===n, bossKeepsFamilyRes:bossOk};
});

await done(b, errs, R);
