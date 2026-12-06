/* 2026-12-04：描画の解像度を落とした段（PERF 1・2）でも、盤面の文字は本来の解像度の層（#cvui）に描く。
   段0では層を使わない（1枚のまま）。街などに出たら層の文字は消える。 */
import { boot, install } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R = await pg.evaluate(()=>{
  TH.run(1,{seed:21}); TH.floor(2); TH.immortal(); setScreen('game');
  const out={};
  const inked=()=>{ const c=document.getElementById('cvui'); if(c.width<2) return 0;
    const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data; let n=0; for(let i=3;i<d.length;i+=4) if(d[i]) n++; return n; };
  ABYSS_PERF.setTier(0); stepSim(0.2,{draw:true}); draw();
  out.tier0LayerOnlyIfCoarse = (document.getElementById('cvui').style.display==='none') === (devicePixelRatio<=2);
  ABYSS_PERF.setTier(1); draw();
  const c=document.getElementById('cvui');
  out.tier1Layer = c.style.display==='block' && c.width===Math.round(innerWidth*Math.min(3,devicePixelRatio));
  P.x=W.fl.stair.x-1; P.y=W.fl.stair.y; stepSim(0.2,{draw:true}); draw();
  out.tier1HasText = inked()>50;
  setScreen('hub'); draw();
  out.clearedOffGame = inked()===0;
  ABYSS_PERF.setTier(0);
  /* 盤面の文字はドットのまま（1ドット＝整数画素・縁が半透明に滲まない） */
  const bm=pxLabelBitmap([['次の階へ','dot']],'#7fc3e0');
  const d=bm.getContext('2d').getImageData(0,0,bm.width,bm.height).data; let odd=0;
  for(let i=3;i<d.length;i+=4) if(d[i]!==0 && d[i]<225) odd++;
  out.labelIsDots = !!bm && odd===0 && bm.height<=14;
  return out;
});
console.log(JSON.stringify({errs, R}, null, 2));
await b.close();
