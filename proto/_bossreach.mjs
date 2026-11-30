/* 測定用（掃引には入らない）：中ボスが穴の部屋から主人公の所まで歩いて届くか（壁との当たり半径を変えたとき通路で詰まらないか）。
   node proto/_bossreach.mjs [seeds] */
import { boot, install } from './_h.mjs';
const N=+process.argv[2]||12;
const {b, pg} = await boot(); await install(pg);
const res = await pg.evaluate((N)=>{
  const out={};
  for(const d of [5,15,25]){ let reached=0, tot=0, tsum=0;
    for(let s=1;s<=N;s++){
      TH.run(1,{seed:s}); TH.floor(d); TH.immortal();
      const e=W.enemies.find(x=>x.boss); if(!e) continue;
      W.enemies=[e]; e.hp=e.maxHp=1e9; e.atkV=0;
      const rr=W.fl.rooms.filter(r=>Math.hypot(r.cx+.5-e.x,r.cy+.5-e.y)>5).sort((a,b)=>Math.hypot(a.cx-e.x,a.cy-e.y)-Math.hypot(b.cx-e.x,b.cy-e.y))[0];
      P.x=rr.cx+.5; P.y=rr.cy+.5; e.state='chase';
      let t=0, ok=false;
      for(;t<60;t+=1){ stepSim(1,{}); e.state='chase'; if(Math.hypot(e.x-P.x,e.y-P.y)<2.2){ ok=true; break; } }
      tot++; if(ok){ reached++; tsum+=t; }
    }
    out[d]={reached, tot, avgT: reached? +(tsum/reached).toFixed(1):null};
  }
  return out;
}, N);
await b.close(); console.log(JSON.stringify(res));
