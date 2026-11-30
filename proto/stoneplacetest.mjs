/* 蛍石の置き場所：降りる穴・帰還ポータルの上と、その周り1マスに置かない。
   床置きの蛍石は2通り——3階の確定1個（placeGuaranteedStone）と、初めての潜りの最初の1個（placeFirstStone）。
   どちらも部屋の真ん中に置くので、穴（一番遠い部屋の真ん中）と重なることがあった。 */
import { boot, install } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R = await pg.evaluate(()=>{ try{
  const R={}, N=200;
  const minD={g3:99, first:99}; let n3=0, nF=0, overlap=0;
  const meas=(key)=>{
    for(const d of W.drops){ if(!d.stone) continue;
      let m=Math.hypot(d.x-W.fl.stair.x, d.y-W.fl.stair.y);
      if(W.portal) m=Math.min(m, Math.hypot(d.x-W.portal.x, d.y-W.portal.y));
      minD[key]=Math.min(minD[key], m); if(m<1.5) overlap++; return true; }
    return false;
  };
  for(let s=1;s<=N;s++){
    S.tutStone=true; TH.run(3,{seed:s}); TH.floor(3); if(meas('g3')) n3++;
    S.tutStone=false; S.cleared2={}; TH.run(1,{seed:s}); TH.floor(1);
    if(S.run.noStone && meas('first')) nF++;
  }
  R.info={minD, n3, nF, overlap};
  R.g3Placed = n3>0;
  R.firstPlaced = nF>0;
  R.g3Clear = minD.g3 >= 2.0;
  R.firstClear = minD.first >= 2.0;
  return R;
}catch(e){ return {crash:String(e&&e.stack||e)}; }});
await b.close();
console.log(JSON.stringify({errs,R},null,1));
