/* ボスの予兆パスと本編の当たり判定、雑魚の予兆、盤面への加算合成を確認する。 */
import assert from 'node:assert/strict';
import { boot, install } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R = {}, N = {};
const res = await pg.evaluate(()=>{
  const out={}, cnt={};
  const depths=[5,10,15,20,25,30,40,50];
  for(const d of depths){
    for(const form of (d===10?[1,2]:[0])){
      TH.run(d,{seed:44}); W.enemies.filter(x=>!x.boss).forEach(x=>x.dead=true); S.hero.party=[]; TH.immortal();
      const E=W.enemies.find(x=>x.boss); if(!E) continue;
      if(form===2){ bossChangeForm(E); if(S.run.formFx) S.run.formFx=null; }
      const ids=[...new Set([...(E.moves||[]),...(E.rageMoves||[]),...(E.rage||[])])];
      for(const id of ids){
        try{
          E.dead=false; E.cast=null; E.hit=0; E.x=P.x+3; E.y=P.y+0.5;
          bossBeginCast(E,id,{x:P.x,y:P.y},false);
          const c=E.cast; if(!c) continue;
          c.t=c.max*0.4;
          const camX=P.x*TS-innerWidth/2, camY=P.y*TS-innerHeight/2;
          const sx=E.x*TS-camX, sy=E.y*TS-camY, Rr=TS*E.r;
          const D=TS/16, st=D*0.8;
          if(id==='wave') continue;   // 波は輪の弾で、bossMoveHits では判定しない（予兆の円は波の出どころ）
          if(MARETH_MOVES && MARETH_MOVES[id] && !['reach','confuse','giveall'].includes(id)) continue;
          ctx.clearRect(0,0,innerWidth,innerHeight);
          drawBossCast(E,sx,sy,Rr);
          const hit=(x,y)=>bossMoveHits(E,c,(x+camX)/TS,(y+camY)/TS,0);
          let nHit=0, nCov=0, bad=0, tot=0;
          for(let y=0;y<innerHeight;y+=st) for(let x=0;x<innerWidth;x+=st){
            const h=hit(x,y), v=teleCovAt(x,y); tot++; if(h)nHit++; if(v)nCov++;
            if(h!==v){
              let near=false;
              for(let k=0;k<8&&!near;k++){ const a=k*Math.PI/4, q=hit(x+Math.cos(a)*D*1.0, y+Math.sin(a)*D*1.0); if(q!==h) near=true; }
              if(!near) bad++;
            }
          }
          const key=d+(form?('f'+form):'')+'_'+id;
          out[key]={bad:bad===0}; cnt[key]={bad,nHit,nCov};
        }catch(err){ out[d+'_'+id]={threw:String(err&&err.message||err).slice(0,80)}; }
      }
    }
  }
  return {out,cnt};
});
Object.assign(R, res.out); N.counts = res.cnt;
R.composite = await pg.evaluate(()=>{
  const main=ctx, layerOn=UIL.on, uiQueue=_uiQ;
  ctx=cv.getContext('2d');
  ctx.save();
  try{
    const m=ctx.getTransform(), sample=(x,y)=>[...ctx.getImageData(Math.floor(x*m.a+m.e),Math.floor(y*m.d+m.f),1,1).data];
    ctx.globalAlpha=1;
    ctx.globalCompositeOperation='source-over';
    ctx.fillStyle='rgb(30,80,110)';
    ctx.fillRect(0,0,120,120);
    UIL.on=true;
    _uiQ=[];
    let world=false, ui=false;
    uiLater(()=>{
      world=ctx.canvas===cv;
      teleOpen(); teleRing(45,45,11,27,teleWo(.2,.7)); teleFlush();
    },true);
    uiLater(()=>{ ui=ctx.canvas===cvui; });
    flushUiQ(_uiQ);
    const clear=sample(45,45), inside=sample(64,45);
    return {
      world, ui,
      restored:ctx.globalCompositeOperation==='source-over',
      hollow:clear[0]===30 && !teleCovAt(45,45) && teleCovAt(64,45),
      added:inside[0]>=79 && inside[1]>=96 && inside[2]>=122 && inside[3]===255,
    };
  }finally{ _uiQ=uiQueue; UIL.on=layerOn; ctx.restore(); ctx=main; }
});
R.cover = await pg.evaluate(()=>{
  const floor=W.fl, cavesOn=CAVE.on, rubble=W.rubble, traps=W.traps, obstaclesAt=CAVE.obstaclesAt;
  const h=12,w=12;
  W.fl={H:h,W:w,g:Array.from({length:h},()=>new Uint8Array(w).fill(T.FLOOR)),cover:[]};
  W.traps=[];
  CAVE.on=true;
  ctx.save(); ctx.setTransform(1,0,0,1,0,0);
  const sample=(x,y)=>ctx.getImageData(Math.floor(x*TS),Math.floor(y*TS),1,1).data[0];
  const check=(edgeX)=>{
    ctx.fillStyle='#102030'; ctx.fillRect(0,0,w*TS,h*TS);
    teleGround=feelTelegraphGround(0,0);
    try{
      teleOpen();
      teleCircle(2.5*TS,4.5*TS,5*TS,teleWo(.45,.7));
      teleFlush();
    }finally{ teleGround=null; }
    const fill=sample(3.5,4.5), outline=sample(edgeX-1/TS,4.5);
    return fill>16 && outline>fill+35 && sample(edgeX+1/TS,4.5)===16
      && sample(4.5,4.5)===16
      && sample(6,4.5)===16 && sample(5,6.55)>16;
  };
  try{
    W.rubble=[]; CAVE.obstaclesAt=()=>[];
    W.fl.g[4][4]=T.WALL;
    const wall=check(4);
    W.fl.g[4][4]=T.FLOOR; W.fl.cover=[{tx:4,ty:4}];
    const pillar=check(4);
    W.fl.cover=[];
    const ob={x:4.5,y:4.5,r:.42,life:1};
    W.rubble=[ob];
    const rubbleClips=check(ob.x-ob.r);
    W.rubble=[];
    CAVE.obstaclesAt=(x,y)=>x===4&&y===4 ? [ob] : [];
    const scenery=check(ob.x-ob.r);
    return {wall,pillar,rubble:rubbleClips,scenery};
  }finally{
    ctx.restore();
    W.fl=floor; W.rubble=rubble; W.traps=traps; CAVE.on=cavesOn; CAVE.obstaclesAt=obstaclesAt;
  }
});
/* 雑魚の固有技の印 */
R.stone = await pg.evaluate(()=>{
  const camX=P.x*TS-innerWidth/2, camY=P.y*TS-innerHeight/2; let ok=true; const kinds=new Set();
  for(const fam of Object.values(STONE_MOVES)) for(const m of Object.values(fam)){
    kinds.add(m.kind);
    const c={x:P.x+2,y:P.y,angle:0.4,length:3,lanes:[{x:P.x+2,y:P.y,angle:0.4,length:3}]};
    try{ drawStoneMoveTelegraph(m,c,camX,camY,0.5,false); drawStoneMoveTelegraph(m,c,camX,camY,0.5,true); }catch(e){ ok=false; }
  }
  return {noThrow:ok, kinds:[...kinds].sort().join()};
});
console.log(JSON.stringify({errs, R, N},null,1)); await b.close();
assert.deepEqual(errs,[]);
for(const [key,value] of Object.entries(res.out)) assert.equal(value.bad,true,key);
assert(Object.values(R.composite).every(Boolean));
assert(Object.values(R.cover).every(Boolean),JSON.stringify(R.cover));
assert(R.stone.noThrow);
