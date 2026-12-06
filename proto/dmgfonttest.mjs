// ダメージ数字の専用ドット字と動き（2026-12-06）
import { boot, install, done } from './_h.mjs';
const {b, pg, errs} = await boot(); await install(pg);
const R={};
R.font = await pg.evaluate(()=>{
  const need='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+-.%!?/:×★'.split('');
  const missing=need.filter(c=>!DMGFONT[c]);
  const dims=Object.entries(DMGFONT).every(([k,rows])=>rows.length===7 && rows.every(r=>r.length===rows[0].length && /^[.#]+$/.test(r)));
  // 英数字は等幅（5）。例外は縦棒を2幅のまま左右対称に置く字（1・I・T＝4幅、Y＝6幅）。字の中に余白（ベアリング）を持たない（空白以外）
  const EXC={'1':4,'I':4,'T':4,'Y':6};
  const wide=Array.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ').every(c=>DMGFONT[c][0].length===(EXC[c]||5))
    && Object.entries(DMGFONT).every(([k,rows])=>k===' ' || (rows.some(r=>r[0]==='#') && rows.some(r=>r[r.length-1]==='#')));
  const zeroVsO=DMGFONT['0'].join()!==DMGFONT['O'].join() && DMGFONT['O'][0].length===5;
  const bm=dmgFontBitmap('10','#ffffff');
  const d=bm.getContext('2d').getImageData(0,0,bm.width,bm.height).data;
  let semi=0, white=0, ink=0, other=0;
  for(let i=0;i<d.length;i+=4){ const a=d[i+3]; if(a!==0 && a!==255) semi++;
    if(a===255){ const k=d[i]+','+d[i+1]+','+d[i+2]; if(k==='255,255,255') white++; else if(k==='11,11,16') ink++; else other++; } }
  const edgeInk=(()=>{ for(let x=0;x<bm.width;x++){ if(d[x*4+3]===255 && d[x*4]===255) return false; } return true; })();
  return {allGlyphs: missing.length===0, zeroDiffersFromO: zeroVsO, sevenHigh: dims, fiveWide: wide, sizeOk: bm.height===9 && bm.width===12,
    noSemiAlpha: semi===0, onlyWhiteAndInk: other===0 && white>0 && ink>0, outlineOnEdge: edgeInk,
    unknownIsNull: dmgFontBitmap('落','#fff')===null && dmgFontBitmap('1落','#fff')===null};
});
R.motion = await pg.evaluate(()=>{
  TH.run(3,{seed:21}); setScreen('game'); TH.immortal(); TH.clearEnemies(); W.fx=[]; W.pops=[];
  const calls=[]; const orig=window.dmgFontDraw;
  window.dmgFontDraw=function(t,x,y,c){ if(!_uiQ) calls.push({t,x,y,c,a:ctx.globalAlpha}); return orig(t,x,y,c); };
  pop(P.x+2,P.y,10,'#fff');
  const ys=[]; let n=0, maxT=0, goneAt=null; const dt=0.05;
  for(let i=0;i<26;i++){
    calls.length=0; draw();
    const c=calls.find(k=>k.t==='10'); ys.push(c?c.y:null);
    if(!c && goneAt===null) goneAt=i*dt;
    TH.step(dt);
  }
  const vis=ys.filter(y=>y!==null);
  window.dmgFontDraw=orig;
  // 打ち上がるだけ（2026-12-06）：上へ上がって止まる／1.0秒前後で消える
  const top=Math.min(...vis), topI=vis.indexOf(top);
  return {appears: vis.length>0, risesUp: vis[0]-top >= 8,
    upOnly: vis.every((y,i)=>i===0||y<=vis[i-1]),   // 打ち上がるだけ（落ちない：2026-12-06）
    vanishes: goneAt!==null && goneAt>=0.9 && goneAt<=1.1};
});
R.alpha = await pg.evaluate(()=>{
  W.pops=[]; const al=[]; const orig=window.dmgFontDraw;
  window.dmgFontDraw=function(t,x,y,c){ if(!_uiQ) al.push(ctx.globalAlpha); return orig(t,x,y,c); };
  pop(P.x+2,P.y,7,'#fff');
  for(let i=0;i<20;i++){ draw(); TH.step(0.05); }
  window.dmgFontDraw=orig;
  // 前半は濃いまま、後半で薄れていく（2026-12-06：フェードアウトに変更）
  return {drew: al.length>0, solidFirst: al.slice(0,16).every(a=>a===1),   // 0.8秒までは濃いまま・最後の0.15秒でスッと消える
           fadesOut: al[al.length-1]<0.5 && al.every((a,i)=>i===0||a<=al[i-1]+1e-9)};
});
R.multi = await pg.evaluate(()=>{
  W.pops=[]; for(let i=0;i<6;i++) pop(P.x+2,P.y,1,'#fff');
  const pos=new Set(W.pops.map(p=>p.jx.toFixed(3)+','+p.jy.toFixed(3)));
  const calls=[]; const orig=window.dmgFontDraw;
  window.dmgFontDraw=function(t,x,y,c){ if(!_uiQ) calls.push(x+','+y); return orig(t,x,y,c); };
  const delays=W.pops.map(p=>p.delay||0);
  draw(); const first=calls.length;                       // 同時に出しても、出だしは1つだけ
  TH.step(0.4); calls.length=0; draw(); window.dmgFontDraw=orig;   // 0.3秒あれば全部出ている
  return {offsetsDiffer: pos.size>=5, drawnSpots: new Set(calls).size>=4, drawnAll: calls.length===6,
    staggered: first===1 && delays.every((d,i)=>i===0||d>delays[i-1]) && Math.max(...delays)<=0.3+1e-9};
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

R.sizeSteps = await pg.evaluate(()=>{
  const sc=Math.hypot(ctx.getTransform().a,ctx.getTransform().b)*((ctx===uictx)?UIL.k:1);
  const base=dmgDotPx(sc);
  const orig=CanvasRenderingContext2D.prototype.drawImage; let last=null;
  CanvasRenderingContext2D.prototype.drawImage=function(img,x,y,w,h){ if(img&&img.width&&w) last=w/img.width; return orig.apply(this,arguments); };
  const q=(crit,age)=>{ last=null; dmgFontDraw('10',100,100,'#fff',crit,age); return last; };
  const out={base, normal:q(false,1), crit:q(true,1), normalEarly:q(false,0.01), critEarly:q(true,0.012), critPeak:q(true,0.04), critLate:q(true,0.066), critSettled:q(true,0.2)};
  CanvasRenderingContext2D.prototype.drawImage=orig;
  return {normalOneStepUp: out.normal===out.base+1,   // 2026-12-06 作者指定：盤面の文字より一段大きく
          critSameAsNormal: out.crit===out.normal,       // 会心は同じ大きさ。大きく見えるのは出た瞬間のバウンスだけ
    normalNeverBounces: out.normalEarly===out.normal,
    critBouncesThenReturns: out.critEarly>out.crit && Math.abs(out.critPeak/out.crit-1.5)<0.03 && out.critLate>out.crit && out.critLate<out.critPeak && out.critSettled===out.crit,   // 100→150→100%
    stepsAreIntegers: [out.base,out.normal,out.crit,out.critSettled].every(Number.isInteger),
    styleFlagsCrit: dmgPopStyle({v:9,c:'#ffd06a',mark:'',bold:true}).crit===true && dmgPopStyle({v:9,c:'#fff',mark:''}).crit===false};
});
R.critBounceInGame = await pg.evaluate(()=>{
  TH.run(3,{seed:21}); setScreen('game'); TH.immortal(); TH.clearEnemies(); W.fx=[]; W.pops=[];
  const seen=[]; const orig=window.dmgFontDraw;
  window.dmgFontDraw=function(t,x,y,c,crit,age){ if(!_uiQ) seen.push({t,crit,age}); return orig.apply(this,arguments); };
  pop(P.x+2,P.y,34,'#ffd06a','',true); pop(P.x+2,P.y,10,'#fff');
  draw(); TH.step(0.07); draw(); window.dmgFontDraw=orig;
  const c=seen.filter(k=>k.t==='34'), n=seen.filter(k=>k.t==='10');
  return {critFlagPassed: c.length===2 && c.every(k=>k.crit===true), normalNotCrit: n.every(k=>k.crit===false),
    ageAdvances: c.length===2 && c[0].age<0.02 && c[1].age>0.05 && c[1].age<0.1};
});
R.abyssDot = await pg.evaluate(async()=>{
  await document.fonts.load('20px AbyssDot'); await document.fonts.load('20px BestTenDOT');
  const faces=[...document.fonts].map(f=>f.family.replace(/['"]/g,''));
  const css=[...document.styleSheets].flatMap(s=>{ try{ return [...s.cssRules].map(r=>r.cssText.slice(0,400)); }catch(e){ return []; } }).join('\n');
  const w=(font,t)=>{ const x=document.createElement('canvas').getContext('2d'); x.font=font; return x.measureText(t).width; };
  const fx=getComputedStyle(document.documentElement).getPropertyValue('--font-fx'), fn=getComputedStyle(document.documentElement).getPropertyValue('--font');
  return {faceLoaded: faces.includes('AbyssDot') && document.fonts.check('20px AbyssDot'),
    noSilkscreen: !faces.includes('Silkscreen') && !/Silkscreen/.test(css) && !/Silkscreen/.test(fx+fn),
    fxStackStartsAbyssDot: /^"?AbyssDot"?/.test(fx.trim()) && /"BestTenDOT"/.test(fx), fontStackStartsAbyssDot: /^"?AbyssDot"?/.test(fn.trim()) && /"BestTenDOT"/.test(fn),
    advanceIsGlyphPlusOneDot: Math.abs(w('20px AbyssDot','0')-20*(5+1)*0.125)<0.01,
    lowercaseIsUppercaseGlyph: w('20px AbyssDot','a')===w('20px AbyssDot','A') && w('20px AbyssDot','i')===w('20px AbyssDot','I'),
    appliesToDigits: w('20px AbyssDot,serif','8')!==w('20px serif','8'),
    kanaFallsToBestTen: w('20px "AbyssDot","BestTenDOT"','あ')===w('20px "BestTenDOT"','あ') && w('20px "AbyssDot","BestTenDOT"','あ')>0,
    statUsesIt: /AbyssDot/.test(getComputedStyle(document.getElementById('stat')||document.body).fontFamily)};
});
R.canvasText = await pg.evaluate(async()=>{
  await document.fonts.load('50px BestTenDOT');
  const en=pxGlyphGrid('LV.12','en'), lower=pxGlyphGrid('lv.12','en'), kana=pxGlyphGrid('攻撃','dot');
  const mix=fxParts('+5 攻撃'), mixBm=fxBitmap('+5 攻撃','#fff');
  const calls=[]; const orig=window.fxTextDraw; window.fxTextDraw=function(t){ const r=orig.apply(this,arguments); calls.push([t,r]); return r; };
  TH.run(3,{seed:21}); setScreen('game'); TH.immortal(); W.fx=[]; W.pops=[]; lvTextFx(); lvGainFx(S.hero,Object.assign({},stats(S.hero),{atk:0,maxHp:0,def:0}));
  W.pops.push({x:P.x,y:P.y-1,txt:'+5 EXP',c:'#e5d18c',life:1.1,max:1.1,reward:true});
  for(let i=0;i<8;i++){ TH.step(0.1); draw(); }
  window.fxTextDraw=orig;
  return {enGrid: !!en && en.bot-en.top===6 && en.bot===kana.bot, lowerSame: !!lower && lower.cols===en.cols,
    mixedRuns: mix.length===3 && mix[0][1]==='en' && mix[1][1]==='dot' || (mix.length===2 && mix[0][1]==='en' && mix[1][1]==='dot'), mixedBitmap: !!mixBm,
    levelUpUsesDotFont: calls.some(([t,r])=>t==='L'&&r), gainRowsUseIt: calls.some(([t,r])=>/攻撃|HP/.test(t)&&r), expUsesIt: calls.some(([t,r])=>t==='+5 EXP'&&r),
    noSilkscreenInCanvas: !/Silkscreen/.test(FX_FONT) && PXFONTS.en.fam==='AbyssDot'};
});
await done(b, errs, R);
