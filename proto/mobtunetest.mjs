/* 2026-11-30 の調整：序盤の未鑑定品／雑魚のHP／中ボス階の雑魚の数／大蛙HP／ヴェラ第二形態の序盤の間隔。 */
import { boot, install, done } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R = {};
/* 2〜4F の宝箱から、未鑑定のアンコモンが出る（多数の階を引いた上限側で確かめる） */
R.earlyUnid = await pg.evaluate(()=>{
  let got=0, n=0, badRar=0, d1=0;
  for(let seed=1; seed<=30; seed++){
    for(const d of [1,2,3,4]){
      TH.run(d,{seed}); S.hero.equip.weapon = S.hero.equip.weapon || genItem(1,0,1);
      enterFloor(d);
      for(const dr of W.drops){ if(!dr.chest || !dr.it) continue;
        if(!dr.it.ident){ if(d===1) d1++; else { got++; if(dr.it.rar!==1) badRar++; } } if(d>1) n++; }
    }
  }
  return {someUnid: got>=15, onlyUncommon: badRar===0, notOnF1: d1===0, ok: got>=15&&badRar===0&&d1===0};
});
/* 雑魚のHP倍率：1〜4F は段階的、5F=2.0、19F=3.9、その先も 50F まで増え続け（頭打ちにしない）、50F より先は据え置き。単調に増える */
R.mobHp = await pg.evaluate(()=>{
  const m=d=>mobHpMulAt(d);
  let mono=true; for(let d=2; d<=60; d++) if(m(d) < m(d-1)) mono=false;
  const keepsGrowing = m(30)>m(19) && m(40)>m(30) && m(50)>m(40);
  return {f1Same: m(1)===1, early: m(3)>m(2) && m(4)>m(3), f5: m(5)===2.0, f19: m(19)===3.9, keepsGrowing, flatAfter50: m(50)===m(80), monotonic: mono,
          ok: m(1)===1 && m(3)>m(2) && m(4)>m(3) && m(5)===2.0 && m(19)===3.9 && keepsGrowing && m(50)===m(80) && mono};
});
/* 中ボス階（5・15）にも雑魚がいる。ボスの広間（階段のある部屋）には置かない */
R.midFloorMobs = await pg.evaluate(()=>{
  const out=[];
  for(const d of [5,15]){
    TH.run(d,{seed:3}); enterFloor(d);
    const mobs=W.enemies.filter(e=>!e.boss);
    const room=W.fl.rooms.find(rm=>W.fl.stair.x>=rm.x-1&&W.fl.stair.x<=rm.x+rm.w+1&&W.fl.stair.y>=rm.y-1&&W.fl.stair.y<=rm.y+rm.h+1);
    const inHall = room ? mobs.filter(e=>e.x>=room.x&&e.x<=room.x+room.w&&e.y>=room.y&&e.y<=room.y+room.h).length : 0;
    out.push({d, n:mobs.length, inHall});
  }
  return {enough: out.every(o=>o.n>=10), hallEmpty: out.every(o=>o.inHall===0), ok: out.every(o=>o.n>=10&&o.inHall===0)};
});
/* 5F の大蛙は HP 2倍（同じ階の基準式との比） */
R.frogHp = await pg.evaluate(()=>{
  const U=UNIQUE_BOSSES[5];
  return {ok: U.hpMul===2.0};
});
/* ヴェラ：変身後の激昂前だけ間隔が 1/1.2（2026-11-30：第二形態は全期間さらに 1/VERA2_FREQ。激昂後はこちらだけ） */
R.veraEarly = await pg.evaluate(()=>{
  const e={boss:true, uniqueBoss:10, form2:null, rage:false};
  const a=veraEarlyCdMul(e), F=VERA2_FREQ;
  const rage=veraEarlyCdMul({...e, rage:true}), f1=veraEarlyCdMul({...e, form2:{}}), other=veraEarlyCdMul({boss:true, uniqueBoss:5, form2:null, rage:false});
  return {early: Math.abs(a-1/1.2/F)<1e-9, rageUntouched: Math.abs(rage-1/F)<1e-9, firstFormUntouched: f1===1, otherBossUntouched: other===1,
          ok: Math.abs(a-1/1.2/F)<1e-9 && Math.abs(rage-1/F)<1e-9 && f1===1 && other===1};
});
await done(b, errs, R);
