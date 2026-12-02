import { boot, install } from './_h.mjs';
const {b, pg} = await boot(); await install(pg);
const r = await pg.evaluate(()=>{
  const out={}; const NEW=typeof teleOpen==='function';
  TH.run(25,{seed:44}); W.enemies.filter(x=>!x.boss).forEach(x=>x.dead=true); TH.immortal();
  const E=W.enemies.find(x=>x.boss);
  const camX=P.x*TS-innerWidth/2, camY=P.y*TS-innerHeight/2;
  const time=(name,fn,n=300)=>{ for(let i=0;i<20;i++)fn(); const t=performance.now(); for(let i=0;i<n;i++)fn(); out[name]=+((performance.now()-t)/n).toFixed(4); };
  for(const id of ['pillars','cleave','slam','scuttle','cage','stomp']){
    if(!(E.moves.includes(id))) { E.moves.push(id); }
  }
  for(const id of ['pillars','cleave','slam']){
    E.x=P.x+3; E.y=P.y; E.cast=null; bossBeginCast(E,id,{x:P.x,y:P.y},false); E.cast.t=E.cast.max*0.5;
    time('ms/call '+id,()=>drawBossCast(E,E.x*TS-camX,E.y*TS-camY,TS*E.r));
  }
  // 雑魚の予兆リング 20体ぶん
  const sx=innerWidth/2, sy=innerHeight/2;
  time('ms/frame 20 zako rings',()=>{ for(let i=0;i<20;i++){ const p=0.5;
    if(NEW) drawEnemyTeleRing(sx+i*3,sy,p,0.4); else { ctx.strokeStyle='rgba(255,110,80,'+(0.4+p*0.55)+')'; ctx.lineWidth=2+p*3; ctx.beginPath(); ctx.arc(sx+i*3,sy,TS*(0.5+p*0.4),0,7); ctx.stroke(); } } },100);
  const c={x:P.x+2,y:P.y,angle:0.3,length:3}; const fnS=NEW?drawStoneMoveDots:drawFeelStoneMove;
  time('ms/frame 10 stone moves',()=>{ for(const k of Object.keys(STONE_MOVES)){ for(const a of Object.values(STONE_MOVES[k])) fnS(a,c,camX,camY,0.5,false); } },100);
  out.TS=TS; out.vp=innerWidth+'x'+innerHeight;
  return out;
});
console.log(JSON.stringify(r)); await b.close();
