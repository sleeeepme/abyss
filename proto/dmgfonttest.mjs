// ダメージ数字の専用ドット字と動き（2026-12-06）
import { boot, install, done } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R={};
R.font = await pg.evaluate(()=>{
  const need='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+-.%!?/:×★'.split('');
  const missing=need.filter(c=>!DMGFONT[c]);
  const dims=Object.entries(DMGFONT).every(([k,rows])=>rows.length===7 && rows.every(r=>r.length===rows[0].length && /^[.#]+$/.test(r)));
  const wide=Array.from('0123456789ABCDEFGHJKLMNOPQRSTUVWXYZ').every(c=>DMGFONT[c][0].length===5);
  const bm=dmgFontBitmap('10','#ffffff');
  const d=bm.getContext('2d').getImageData(0,0,bm.width,bm.height).data;
  let semi=0, white=0, ink=0, other=0;
  for(let i=0;i<d.length;i+=4){ const a=d[i+3]; if(a!==0 && a!==255) semi++;
    if(a===255){ const k=d[i]+','+d[i+1]+','+d[i+2]; if(k==='255,255,255') white++; else if(k==='11,11,16') ink++; else other++; } }
  const edgeInk=(()=>{ for(let x=0;x<bm.width;x++){ if(d[x*4+3]===255 && d[x*4]===255) return false; } return true; })();
  return {allGlyphs: missing.length===0, sevenHigh: dims, fiveWide: wide, sizeOk: bm.height===9 && bm.width===13,
    noSemiAlpha: semi===0, onlyWhiteAndInk: other===0 && white>0 && ink>0, outlineOnEdge: edgeInk,
    unknownIsNull: dmgFontBitmap('落','#fff')===null && dmgFontBitmap('1落','#fff')===null};
});
R.motion = await pg.evaluate(()=>{
  TH.run(3,{seed:21}); setScreen('game'); TH.immortal(); TH.clearEnemies(); W.fx=[]; W.pops=[];
  const calls=[]; const orig=window.dmgFontDraw;
  window.dmgFontDraw=function(t,x,y,c){ if(!_uiQ) calls.push({t,x,y,c,a:ctx.globalAlpha}); return orig(t,x,y,c); };
  pop(P.x+2,P.y,10,'#fff');
  const ys=[]; let n=0, maxT=0, goneAt=null; const dt=0.05;
  for(let i=0;i<14;i++){
    calls.length=0; draw();
    const c=calls.find(k=>k.t==='10'); ys.push(c?c.y:null);
    if(!c && goneAt===null) goneAt=i*dt;
    TH.step(dt);
  }
  const vis=ys.filter(y=>y!==null);
  window.dmgFontDraw=orig;
  const monotone=vis.every((y,i)=>i===0||y<=vis[i-1]);
  const d1=vis[1]-vis[0], dLast=vis[vis.length-1]-vis[vis.length-2];
  return {appears: vis.length>0, risesUp: vis[0]-vis[vis.length-1] >= 8, monotone,
    easesOut: Math.abs(vis[1]-vis[0]) >= Math.abs(vis[vis.length-1]-vis[vis.length-2]),
    holdsStill: ys.length>=9 && ys[7]!==null && ys[7]===ys[6],
    vanishes: goneAt!==null && goneAt>=0.35 && goneAt<=0.6};
});
R.alpha = await pg.evaluate(()=>{
  W.pops=[]; const al=[]; const orig=window.dmgFontDraw;
  window.dmgFontDraw=function(t,x,y,c){ if(!_uiQ) al.push(ctx.globalAlpha); return orig(t,x,y,c); };
  pop(P.x+2,P.y,7,'#fff');
  for(let i=0;i<9;i++){ draw(); TH.step(0.05); }
  window.dmgFontDraw=orig;
  return {drew: al.length>0, neverFaded: al.every(a=>a===1)};
});
R.multi = await pg.evaluate(()=>{
  W.pops=[]; for(let i=0;i<6;i++) pop(P.x+2,P.y,1,'#fff');
  const pos=new Set(W.pops.map(p=>p.jx.toFixed(3)+','+p.jy.toFixed(3)));
  const calls=[]; const orig=window.dmgFontDraw;
  window.dmgFontDraw=function(t,x,y,c){ if(!_uiQ) calls.push(x+','+y); return orig(t,x,y,c); };
  draw(); window.dmgFontDraw=orig;
  return {offsetsDiffer: pos.size>=5, drawnSpots: new Set(calls).size>=4, drawnAll: calls.length===6};
});
R.colors = await pg.evaluate(()=>{
  const g=(o)=>dmgPopStyle(Object.assign({v:5,c:'#fff',mark:''},o)).col;
  const fire=Object.values(DTYPE)[1].col;
  const cols={enemy:g({c:'#9fd'}), crit:g({c:'#ffd06a'}), hero:g({player:true,c:'#fff'}), ally:g({ally:true}), heal:g({mark:'+',c:'#7fe0c0'}), elem:g({c:fire})};
  return {enemyWhite: cols.enemy==='#ffffff', critYellow: cols.crit==='#ffd84a',
    heroRed: cols.hero==='#ff6a5a', allyRed: cols.ally==='#ff6a5a', healGreen: cols.heal==='#7fe08a', elemKept: cols.elem===fire,
    healText: dmgPopStyle({v:8,mark:'+',c:'#fff'}).txt==='+8', heroText: dmgPopStyle({v:8,player:true,c:'#f00',mark:''}).txt==='-8'};
});
R.cap = await pg.evaluate(()=>{
  W.pops=[]; for(let i=0;i<120;i++) pop(P.x,P.y,i,'#fff');
  let n=0; const orig=window.dmgFontDraw; window.dmgFontDraw=function(t,x,y,c){ if(!_uiQ) n++; return orig(t,x,y,c); };
  draw(); window.dmgFontDraw=orig; return {capped: n<=48 && n>0};
});
R.fallback = await pg.evaluate(()=>{
  W.pops=[]; pop(P.x,P.y,0,'#8fc7ff','⟡'); let n=0; const orig=window.dmgFontDraw; window.dmgFontDraw=function(t,x,y,c){ n++; return orig(t,x,y,c); };
  draw(); window.dmgFontDraw=orig; return {oldPathForUnknownMarks: n===0};
});
await done(b, errs, R);
