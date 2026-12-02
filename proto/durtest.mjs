/* 耐久の減り（wearGear）の回帰テスト。
   ・未強化（強化値 0）の武器だけ減りが 0.7 倍。強化済みの武器・防具・盾・装飾品は従来どおり
   ・小数の減りは it._wear に持ち越され、消えない（累積して整数で引く）
   ・仲間の武器にも同じ係数がかかる
   ・実攻撃経路（damageGear('weapon')）でも同じだけ減る
   R の真偽値はすべて「true＝期待どおり」。 */
import {boot, done, install} from './_h.mjs';
const {b, pg, errs} = await boot();
await install(pg);
const R = {};

// 1. 1000 回傷めたときの総ロス：未強化の武器は 0.7 倍、それ以外は 1.0 倍
R.ratio = await pg.evaluate(()=>{
  const N=1000;
  const loss=(slot, up, rar)=>{
    const it={slot, up, rar, durMax:1e9, dur:1e9, _wear:0}; let lost=0;
    for(let i=0;i<N;i++) lost+=wearGear(it,1,1);
    return lost / (N / gearDurMul(it));      // 倍率ぶんを除いた「素の減り」との比
  };
  const near=(v,x)=>Math.abs(v-x)<0.01;
  const w0=loss('weapon',0,0), w0r=loss('weapon',0,2), w1=loss('weapon',1,0), w5=loss('weapon',5,0);
  const sh=loss('shield',0,0), ar=loss('armor',0,0), ac=loss('accessory',0,0);
  return {w0:+w0.toFixed(3), w1:+w1.toFixed(3), ar:+ar.toFixed(3),
          unupgradedIs07: near(w0,0.7) && near(w0r,0.7), upgradedSame: near(w1,1) && near(w5,1),
          shieldSame: near(sh,1), armorSame: near(ar,1), accSame: near(ac,1)};
});

// 2. 端数は消えない：1 回の傷み 0.7 を 10 回で 7 落ちる（切り捨てで 0 にならない）
R.carry = await pg.evaluate(()=>{
  const it={slot:'weapon', up:0, rar:0, durMax:100, dur:100, _wear:0}; let lost=0;
  for(let i=0;i<10;i++) lost+=wearGear(it,1,1);
  const first=(()=>{ const t={slot:'weapon',up:0,rar:0,_wear:0}; return wearGear(t,1,1); })();
  return {lost, tenGivesSeven: lost===7, singleHitRoundsDownToZero: first===0};
});

// 3. 仲間の武器にも同じ係数（ALLY_DUR_MUL とも掛け合わさる）
R.ally = await pg.evaluate(()=>{
  const lossOf=(up)=>{ const it={slot:'weapon',up,rar:0,durMax:1e9,dur:1e9,_wear:0}; let l=0; for(let i=0;i<1000;i++) l+=wearGear(it,1,ALLY_DUR_MUL); return l; };
  const u=lossOf(0), g=lossOf(1)*1;   // up=1 は gearDurMul が 1.12 倍
  return {u, expect: Math.floor(1000*0.7/ALLY_DUR_MUL), near: Math.abs(u-1000*0.7/ALLY_DUR_MUL)<=1};
});

// 4. 実攻撃経路：damageGear('weapon') を呼んだ回数ぶんだけ、未強化は 0.7 倍で減る
R.path = await pg.evaluate(()=>{
  TH.run(1,{seed:3}); TH.immortal();
  S.hero.equip.weapon = buildItem(BASES.find(x=>x.id==='sword'), RARITY[0], 1);
  const w=S.hero.equip.weapon;
  if(!w || !w.durMax) return {hasWeapon:false};
  const run=(up)=>{ w.up=up; w.durMax=100000; w.dur=100000; w._wear=0; for(let i=0;i<1000;i++) damageGear('weapon',1); return 100000-w.dur; };
  const lo=run(0), hi=run(1);
  const mulHi=gearDurMul(w);
  w.up=0;
  return {hasWeapon:true, lo, hi, unupLessThanUp0: Math.abs(lo - 1000*0.7/gearDurMul({...w,up:0}))<=1,
          upSame: Math.abs(hi - 1000/gearDurMul({...w,up:1}))<=1};
});

// 5. 何回の攻撃で壊れるか（攻撃1回につき weaponHitChance の確率で傷み1）。1F・5F・10F の代表的な武器
R.table = await pg.evaluate(()=>{
  const out=[]; const rows=[];
  ['sword','axe','bow','staff'].forEach(id=>{
    const base=BASES.find(x=>x.id===id); if(!base) return;
    [1,5,10].forEach(f=>{
      [0,2].forEach(rar=>{
        const it=buildItem(base, RARITY[rar], f);
        const mul=gearDurMul(it);
        const hits=(m)=>it.durMax*mul/m;          // 傷み回数＝耐久×壊れにくさ÷（1回の傷み）
        const atk=(m)=>Math.round(hits(m)/DUR.weaponHitChance);
        rows.push({base:id, floor:f, rar, durMax:it.durMax, before:atk(1), after:atk(0.7)});
      });
    });
  });
  return {rows, ratioOk: rows.every(r=>Math.abs(r.after/r.before-1/0.7)<0.01)};
});
R.tableOk = R.table.ratioOk;

await done(b, errs, R);
