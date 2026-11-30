/* 中ボスの壁との当たり：体が大きいので、壁まで 0.45 だと半身が壁にめり込んで描かれた。
   中ボス（5・15・25階）は 0.7、大ボスは今までどおり 0.45。 */
import { boot, install } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R = await pg.evaluate(()=>{ try{
  const R={};
  const cr={}; 
  for(const d of [5,15,25,20,30]){ TH.run(1,{seed:4}); TH.floor(d); const e=W.enemies.find(x=>x.boss); cr[d]=e&&e.cr; }
  R.info=cr;
  R.midCr = cr[5]===BOSS_MID_COLLIDE_MAX && cr[15]===BOSS_MID_COLLIDE_MAX && cr[25]===BOSS_MID_COLLIDE_MAX;
  R.midWiderThanBefore = BOSS_MID_COLLIDE_MAX>BOSS_COLLIDE_MAX;
  R.greatUnchanged = cr[20]===BOSS_COLLIDE_MAX && cr[30]===BOSS_COLLIDE_MAX;
  // 壁へ押し込んでも、中心は壁から cr 以上離れる
  TH.run(1,{seed:7}); TH.floor(15); const e=W.enemies.find(x=>x.boss), g=W.fl.g;
  let spot=null;
  for(let y=4;y<W.fl.H-5&&!spot;y++) for(let x=4;x<W.fl.W-5&&!spot;x++){
    if(g[y][x+1]!==T.WALL) continue; let ok=true;
    for(let yy=-3;yy<=3&&ok;yy++) for(let xx=-3;xx<=0;xx++){ const t=g[y+yy][x+xx]; if(t===T.WALL||t===T.PIT){ ok=false; break; } }
    if(ok) spot={x,y};
  }
  e.x=spot.x+.5-2; e.y=spot.y+.5;
  for(let i=0;i<80;i++) moveEnt(e,0.05,0);
  R.stopsAtCr = Math.abs((spot.x+1)-e.x) >= e.cr-0.001 && Math.abs((spot.x+1)-e.x) < e.cr+0.1;
  return R;
}catch(e){ return {crash:String(e&&e.stack||e)}; }});
await b.close();
console.log(JSON.stringify({errs,R},null,1));
