/* 測定・撮影用（掃引には入らない）：壁際にボスを置いて、めり込みと壁との前後を撮る。
   node proto/_bosswall.mjs <tag> [depth,...]  → /tmp/bw_<tag>_<depth>_<case>.png と、体の食い込み量の JSON */
import { boot, install } from './_h.mjs';
const tag=process.argv[2]||'x', depths=(process.argv[3]||'5,15,25').split(',').map(Number);
const {b, pg} = await boot(); await install(pg);
const out={};
for(const d of depths){
  for(const side of ['S','N','E','Dfront','Dback']){   // S：壁がボスの南（手前）、N：壁がボスの北（奥）
    const info = await pg.evaluate(([d,side])=>{
      TH.run(1,{seed:7}); TH.floor(d); TH.immortal(); W.seen.forEach(r=>r.fill(1));
      const e=W.enemies.find(x=>x.boss); if(!e) return {err:'noboss'};
      const fl=W.fl, g=fl.g, WALL=T.WALL;
      // 左右3マス・奥行き3マスが床で、side 側の隣が壁の場所
      if(side[0]==='D'){   // 立ち物（鍾乳石・岩・柱）の手前（南）／奥（北）にボスを置く。足もとが立ち物の根元から 0.5 マス
        const dk=CAVE.decoList().find(d=>(d.k==='stalag'||d.k==='rock'||d.k==='column'||d.k==='stalagC') && d.ok!==-1 && d.y/16>8 && d.y/16<W.fl.H-6);
        if(!dk) return {err:'nodeco'};
        const Qd=16, dx0=dk.x/Qd, dy0=dk.y/Qd;
        e.x=dx0; e.y=dy0+(side==='Dfront'?1.0:-1.2); e.ms=0; e.atkV=0; e.hp=e.maxHp=1e9; e.state='idle'; e.cd=999; e.moveCd=999;
        P.x=e.x+1.2; P.y=e.y-(side==='Dfront'?3:-3); P.hp=1e9; W.enemies=[e]; e.hit=0; e.hop=null; e.cast=null; e.tele=0;
        for(let i=0;i<3;i++){ draw(); updateHUD(); }
        return {deco:dk.k, dx:+dx0.toFixed(1), dy:+dy0.toFixed(1)};
      }
      let spot=null;
      const DIR={S:[0,1],N:[0,-1],E:[1,0]}[side];
      for(let y=4;y<fl.H-5&&!spot;y++) for(let x=4;x<fl.W-5&&!spot;x++){
        if(g[y+DIR[1]][x+DIR[0]]!==WALL) continue;
        let ok=true;
        for(let yy=-3;yy<=3&&ok;yy++) for(let xx=-3;xx<=3;xx++){ if(xx*DIR[0]+yy*DIR[1]>=1) continue; const t=g[y+yy][x+xx]; if(t===WALL||t===T.PIT){ ok=false; break; } }
        if(ok) spot={x,y,dx:DIR[0],dy:DIR[1]};
      }
      if(!spot) return {err:'nospot'};
      e.x=spot.x+.5-spot.dx*2; e.y=spot.y+.5-spot.dy*2; e.ms=0; e.atkV=0; e.hp=e.maxHp=1e9; e.state='idle'; e.cd=999; e.moveCd=999;
      // 壁へ押し込む（本編の moveEnt と同じ）
      for(let i=0;i<80;i++) moveEnt(e,spot.dx*0.05,spot.dy*0.05);
      P.x=e.x-spot.dx*3.2; P.y=e.y-spot.dy*3.2; if(!spot.dx&&!spot.dy) P.y+=3; if(spot.dy) P.x=e.x+1.2; P.hp=1e9;
      W.enemies=[e]; e.hit=0; e.hop=null; e.cast=null; e.tele=0;
      for(let i=0;i<3;i++){ draw(); updateHUD(); }
      const wallEdge = spot.dy>0 ? spot.y+1 : spot.dy<0 ? spot.y : (spot.dx>0 ? spot.x+1 : spot.x);   // 壁マスの境界
      const v=e._vis||{};
      return {r:e.r, cr:e.cr, ey:+e.y.toFixed(2), ex:+e.x.toFixed(2), wallEdge, gapCenter:+Math.abs(wallEdge-(spot.dx?e.x:e.y)).toFixed(2),
              visTop:v.top&&+(v.top/TS).toFixed(2), visBot:v.bot&&+(v.bot/TS).toFixed(2), visW:v.w&&+(v.w/TS).toFixed(2),
              // 体の下端が壁の境界を越えて食い込む量（マス）。S のとき bot、N のとき top を見る
              sink: v.bot ? +(spot.dx ? (e.x+v.w/2/TS)-wallEdge : spot.dy>0 ? (e.y+v.bot/TS)-wallEdge : wallEdge-(e.y+v.top/TS)).toFixed(2) : null};
    },[d,side]);
    out[d+side]=info;
    await pg.waitForTimeout(200); await pg.screenshot({path:`/tmp/bw_${tag}_${d}_${side}.png`});
  }
}
await b.close(); console.log(JSON.stringify(out,null,1));
