/* 予兆はドットで描く（2026-12-02）。
   ・各ボスの技の予兆を実際に描き、画面の各点について「当たり判定（bossMoveHits・半径0）」と
     「ドットで塗ったマス」を突き合わせる。食い違う点のうち、周り1ドットの中に判定の境目が無いもの
     （＝境界から1ドット以上ずれたもの）の数を数える。0 が期待どおり。
   ・雑魚の固有技の床の印もドットで描かれ、キャンバス外の丸め（arc）を使わない。
   ・裏画用紙は使い回し（同じ canvas のまま）。 */
import { boot, install, done } from './_h.mjs';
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
/* 使い回し：2回描いても同じ裏画用紙 */
R.reuse = await pg.evaluate(()=>{
  const a=TELE.mask; teleOpen(); teleCircle(100,100,30,teleWo(.2,.6)); teleFlush(); teleOpen(); teleFlush();
  return {sameBuffers: a===TELE.mask, closed: TELE.open===false};
});
/* 雑魚の固有技の印 */
R.stone = await pg.evaluate(()=>{
  const camX=P.x*TS-innerWidth/2, camY=P.y*TS-innerHeight/2; let ok=true; const kinds=new Set();
  for(const fam of Object.values(STONE_MOVES)) for(const m of Object.values(fam)){
    kinds.add(m.kind);
    const c={x:P.x+2,y:P.y,angle:0.4,length:3};
    try{ drawStoneMoveDots(m,c,camX,camY,0.5,false); drawStoneMoveDots(m,c,camX,camY,0.5,true); }catch(e){ ok=false; }
  }
  return {noThrow:ok, kinds:[...kinds].sort().join()};
});
R.noSmoothArcInCast = await pg.evaluate(()=>{
  const src=drawBossCast.toString()+marethDrawCast.toString()+drawStoneMoveDots.toString()+drawEnemyTeleRing.toString();
  return !/\.arc\(|\.stroke\(|setLineDash/.test(src);
});
console.log(JSON.stringify({errs, R, N},null,1)); await b.close();
