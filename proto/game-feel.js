/* Presentation and timing feedback. Combat formulas, AI and rewards stay in index.html. */
const updateSimulation=update, resolveEnemyDeath=killEnemy;
const ALLY_EFFECT_FX=window.AllyEffectStudy;
const WEAPON_ART_FX=window.WeaponArtEffectStudy;
const FEEL_ATTACK_SECONDS=.48;
const FEEL_TUNING=Object.freeze({justWindow:.12,perfectSlowSeconds:.18,perfectSlowScale:.22,
  normalMoveSpeed:3,recoilSeconds:.2,recoilDistance:.09,bossRecoilDistance:.035,
  itemOutlinePeriod:1.8,itemOutlineMinAlpha:.25,
  enemyLevelOrangeFrom:5,enemyLevelRedFrom:10,
  enemyLevelNormalColor:'#98a1b2',enemyLevelYellowColor:'#ffe066',
  enemyLevelOrangeColor:'#ff9a5a',enemyLevelRedColor:'#ff625a',
  characterIdleSeconds:1.28,characterMoveThreshold:.16,
  tiltBlur:5,tiltFocus:.50,tiltBand:.40,tiltFade:.30,
  vignetteDarkness:.90,vignetteClear:.15,
  bossSeconds:1.15,bossZoom:.20,criticalShake:4.6,ultimateShake:6});
const FEEL={floor:null,time:0,kick:0,kickMax:.2,strength:0,step:0,particles:[],dashCd:0,lightX:1,lightY:0,
  motion:new WeakMap(),motes:[],ripples:[],hits:[],weaponArts:[],slow:0,slowScale:1,just:0,justUsed:false,boss:null,stopGap:0,dashBuf:null};
const FEEL_REDUCED=matchMedia('(prefers-reduced-motion: reduce)');
// 死亡強化の加算Lvで色分け。実Lvや主人公とのLv差では判定しない。
function feelEnemyLevelColor(bonus=deathPressureLevel(S.run?.depth||1)){
  if(bonus>=FEEL_TUNING.enemyLevelRedFrom) return FEEL_TUNING.enemyLevelRedColor;
  if(bonus>=FEEL_TUNING.enemyLevelOrangeFrom) return FEEL_TUNING.enemyLevelOrangeColor;
  return bonus>0 ? FEEL_TUNING.enemyLevelYellowColor : FEEL_TUNING.enemyLevelNormalColor;
}
// Deterministic decoration noise is independent of combat / loot RNG.
function feelHash(x,y,s=0){let n=Math.imul(x+17,374761393)^Math.imul(y+31,668265263)^Math.imul((S.run?.depth||1)+s,1274126177);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;}
function feelDecorAt(x,y,Z){return feelHash(x,y)<(Z.id==='root'?.30:Z.id==='stone'?.23:.16);}
function feelMotion(e){let m=FEEL.motion.get(e);if(!m){m={speed:0,phase:0,flash:0,crit:0,step:0,recoil:0,recoilX:0,recoilY:0,
  idlePhase:feelHash(Math.floor((e?.x||0)*17),Math.floor((e?.y||0)*17),11)*Math.PI*2};FEEL.motion.set(e,m);}return m;}
/* 仲間が殴った瞬間、攻撃の方へ少しだけ踏み込む（2026-12-06 ユーザー指定「攻撃している感」）。
   魔法（杖）の仲間は踏み込まない（同日「魔法系の攻撃は揺らさなくても良い」）。見た目だけで座標は動かさない */
const FEEL_LUNGE={sec:.16, out:.3, dist:.13}, FEEL_ALLY_RECOIL=.17;   // 仲間の被弾の反動（敵は recoilDistance .09）
function feelAttackLunge(e,ang){
  if(!e||FEEL_REDUCED.matches||!Number.isFinite(ang))return;
  const m=feelMotion(e); m.lunge=FEEL_LUNGE.sec; m.lungeX=Math.cos(ang)*FEEL_LUNGE.dist; m.lungeY=Math.sin(ang)*FEEL_LUNGE.dist;
}
function feelEntityOffset(e){
  if(FEEL_REDUCED.matches)return {x:0,y:0};
  const m=feelMotion(e);
  const recoil=(m.recoil/FEEL_TUNING.recoilSeconds)**2*TS;
  // 歩行はスプライト内の脚だけで表現する。ここで座標まで揺らすと、
  // 新しい歩行アニメーションと二重になり、味方が不自然に跳ねて見える。
  // 被弾時の反動は移動アニメーションではないので残す。
  /* 攻撃の踏み込み（feelAttackLunge）：素早く前へ出て、ゆっくり戻る */
  let lx=0, ly=0;
  if(m.lunge>0){ const t=1-m.lunge/FEEL_LUNGE.sec, k=t<FEEL_LUNGE.out ? t/FEEL_LUNGE.out : (1-t)/(1-FEEL_LUNGE.out);
    lx=m.lungeX*k*TS; ly=m.lungeY*k*TS; }
  return {x:m.recoilX*recoil+lx,y:m.recoilY*recoil+ly};
}
// 危険な床だけ薄く塗る。円環の中心と二叉射撃の中央は空けておく。
function drawFeelStoneMove(m,c,camX,camY,progress,impact){
  const p=clamp(progress,0,1);
  const color=impact ? (m.linger?'#a6c975':'#ffce91') : '#ff986e';
  ctx.save();
  ctx.translate(c.x*TS-camX,c.y*TS-camY);
  ctx.rotate(c.angle);
  ctx.scale(TS,TS);
  ctx.strokeStyle=rgba(color,impact ? .36+.55*p : .55+.40*p);
  ctx.fillStyle=rgba(color,impact ? .12+.22*p : .065+.10*p);
  ctx.lineWidth=.055;
  ctx.beginPath();
  if(m.kind==='shots'){
    ctx.setLineDash([.23,.17]);
    for(const offset of m.angles){
      const dx=Math.cos(offset), dy=Math.sin(offset);
      ctx.moveTo(dx*.38,dy*.38); ctx.lineTo(dx*m.reach,dy*m.reach);
    }
    ctx.stroke();
  }else{
    if(m.kind==='charge'){
      ctx.roundRect(-m.width,-m.width,c.length+2*m.width,2*m.width,m.width);
    }else if(m.kind==='sweep'){
      ctx.moveTo(0,0); pxArc(ctx,0,0,m.radius,-m.arc,m.arc); ctx.closePath();
    }else{
      pxArc(ctx,0,0,m.radius,0,Math.PI*2); ctx.closePath();
      if(m.inner){ ctx.moveTo(m.inner,0); ctx.arc(0,0,m.inner,0,Math.PI*2,true); ctx.closePath(); }
    }
    ctx.fill('evenodd'); ctx.stroke();
    if(m.kind==='mark' && !impact){
      const r=.10+.42*(1-p);
      ctx.beginPath(); pxArc(ctx,0,0,r,0,Math.PI*2); ctx.stroke();
    }else if(m.kind==='charge'){
      const tip=Math.max(.28,c.length-.15);
      ctx.beginPath(); ctx.moveTo(tip-.26,-.18); ctx.lineTo(tip,0); ctx.lineTo(tip-.26,.18); ctx.stroke();
    }
  }
  ctx.restore();
}
// Clip floor warnings at the first obstruction along each line from the attack origin.
function clipFeelTelegraph(ground,sx,sy,reach){
  const {camX,camY,clips,bounds}=ground;
  const extent=reach+ctx.lineWidth;
  bounds.left=Math.min(bounds.left,sx-extent); bounds.right=Math.max(bounds.right,sx+extent);
  bounds.top=Math.min(bounds.top,sy-extent); bounds.bottom=Math.max(bounds.bottom,sy+extent);
  // A source exactly on a tile edge belongs to the tile on its right/bottom.
  const x=(sx+camX)/TS+1e-7, y=(sy+camY)/TS+1e-7, r=Math.ceil(extent/TS);
  const key=sx+','+sy+','+r;
  let masks=clips.get(key);
  if(!masks){
    masks=feelTelegraphMasks(x,y,r,camX,camY,ground);
    clips.set(key,masks);
  }
  for(const mask of masks) ctx.clip(mask,'evenodd');
  return masks;
}
function feelTelegraphMasks(x,y,r,camX,camY,ground){
  const f=W.fl, sx=x*TS-camX, sy=y*TS-camY, far=(r+1)*TS;
  const masks=[];
  const edgeX=Math.floor(x), edgeY=Math.floor(y);
  const wall=(tx,ty)=>(tx!==edgeX||ty!==edgeY) &&
    (f.g[ty]?.[tx]===T.WALL || coverAt(tx,ty) || ground.gates.has(tx+','+ty));
  const near=(ax,ay,bx,by)=>{
    const px=clamp(x,ax,bx)-x, py=clamp(y,ay,by)-y;
    return px*px+py*py<r*r;
  };
  // Each exclusion path includes an outer circle. Successive clips also exclude overlapping shadows.
  const mask=()=>{
    const path=new Path2D();
    path.arc(sx,sy,far+1,0,Math.PI*2); path.closePath();
    masks.push(path);
    return path;
  };
  const extend=(path,a,b)=>{
    path.lineTo(sx+far*Math.cos(a),sy+far*Math.sin(a));
    path.arc(sx,sy,far,a,b);
    path.closePath();
  };
  for(let ty=Math.max(0,Math.floor(y-r));ty<=Math.min(f.H-1,Math.floor(y+r));ty++){
    for(let tx=Math.max(0,Math.floor(x-r));tx<=Math.min(f.W-1,Math.floor(x+r));tx++){
      if(!wall(tx,ty)||!near(tx,ty,tx+1,ty+1)) continue;
      let path=null;
      const side=(ax,ay,bx,by)=>{
        const ux=ax-x, uy=ay-y, vx=bx-x, vy=by-y;
        path ||= mask();
        path.moveTo(sx+ux*TS,sy+uy*TS);
        path.lineTo(sx+vx*TS,sy+vy*TS);
        extend(path,Math.atan2(vy,vx),Math.atan2(uy,ux));
      };
      // Only faces pointing toward the origin can start a shadow.
      if(y<ty && !wall(tx,ty-1)) side(tx,ty,tx+1,ty);
      if(x>tx+1 && !wall(tx+1,ty)) side(tx+1,ty,tx+1,ty+1);
      if(y>ty+1 && !wall(tx,ty+1)) side(tx+1,ty+1,tx,ty+1);
      if(x<tx && !wall(tx-1,ty)) side(tx,ty+1,tx,ty);
    }
  }

  const objects=new Set(ground.objects);
  if(window.CAVE?.on && CAVE.obstaclesAt){
    for(let ty=Math.floor(y-r);ty<=Math.floor(y+r);ty++)
      for(let tx=Math.floor(x-r);tx<=Math.floor(x+r);tx++)
        CAVE.obstaclesAt(tx,ty)?.forEach(ob=>objects.add(ob));
  }
  for(const ob of objects){
    const dx=ob.x-x, dy=ob.y-y, d=Math.hypot(dx,dy);
    if(d<=ob.r || d-ob.r>=r) continue;
    const a=Math.atan2(dy,dx), half=Math.asin(ob.r/d);
    const ox=sx+dx*TS, oy=sy+dy*TS;
    const start=a+Math.PI/2+half, end=a+Math.PI*1.5-half, rad=ob.r*TS;
    const path=mask();
    path.moveTo(ox+rad*Math.cos(start),oy+rad*Math.sin(start));
    path.arc(ox,oy,rad,start,end);
    extend(path,a-half,a+half);
  }
  return masks;
}
function feelTelegraphGround(camX,camY){
  const gates=new Set();
  const objects=(W.rubble||[]).filter(ob=>ob.life>0);
  for(const o of [W.forge,W.trial,...(W.ores||[])]){
    if(o&&!o.mined&&tileSeen(o.x,o.y)) objects.push({x:o.x,y:o.y,r:.28});
  }
  for(const t of W.traps||[]){
    if(t.k==='ceil' && t.st==='rock') objects.push({x:t.x,y:t.y,r:TRAPS.ceil.rockR});
    else if(t.k==='gate' && t.st==='closed')
      for(const [x,y] of t.tiles) gates.add(x+','+y);
  }
  const bounds={left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity};
  return {camX,camY,objects,gates,clips:new Map(),bounds};
}

const LANTERN_EDGE_MIST_PROFILE=[[0,1],[.44,1],[.61,.79],[.72,.32],[1,0]];
/* 灯りの縁で隠れた敵。中央は黒く埋め、外側は網点の密度を落とす。 */
function drawFeelLanternEdgeMist(sx,sy){
  const unit=Math.max(1,Math.round(TS/16)), radius=TS*19/30;
  const bx=Math.round(sx/unit)*unit, by=Math.round(sy/unit)*unit;
  const n=Math.ceil(radius/unit);
  ctx.save();
  ctx.fillStyle='#030609';
  for(let j=-n;j<=n;j++) for(let i=-n;i<=n;i++){
    const x=bx+i*unit, y=by+j*unit;
    const d=Math.hypot(x+unit/2-sx,y+unit/2-sy)/radius;
    if(d>=1) continue;
    let band=1;
    while(d>LANTERN_EDGE_MIST_PROFILE[band][0]) band++;
    const [start,a]=LANTERN_EDGE_MIST_PROFILE[band-1], [end,b]=LANTERN_EDGE_MIST_PROFILE[band];
    const density=a+(b-a)*(d-start)/(end-start);
    if(density>FEEL_BAYER4[(i&3)+4*(j&3)]) ctx.fillRect(x,y,unit,unit);
  }
  ctx.restore();
}

/* 眷属は主人公の後、照明の前に描く。攻撃・追従の座標は本編のまま。 */
/* 復活待ちの亡者。床に横たわる骨と衣を残し、目の灯りで再生中と伝える。 */
function drawFeelUndeadCorpses(camX,camY){
  const grid=[
    '....................',
    '..HHH...............',
    '.HBBBH..CCCC..CC....',
    '.HBEHHCCBBBCCCC.....',
    '..HHH..BBBBBB..CC...',
    '.....CC.CBC..CCCC...',
    '....CC..CBC.....CC..',
    '....................'];
  const colors={H:'#55584d',B:'#a3a18b',C:'#4f5954',E:'#a6dfb0'};
  for(const r of W.risen||[]){
    const e=r.e;
    if(!e?.dead || !tileSeen(e.x,e.y) || enemyLit(e)==='hidden') continue;
    const x=e.x*TS-camX,y=e.y*TS-camY;
    if(x<-80||y<-80||x>innerWidth+80||y>innerHeight+80) continue;
    const q=Math.max(1,Math.round(TS/20)), ox=Math.round(x-10*q), oy=Math.round(y-2*q);
    ctx.save();
    drawFeelGroundShadow(x,y+q*3,TS*.8,.65);
    for(let j=0;j<grid.length;j++) for(let i=0;i<grid[j].length;i++){
      const c=grid[j][i];if(c==='.')continue;
      ctx.fillStyle=colors[c];ctx.fillRect(ox+i*q,oy+j*q,q,q);
    }
    const pulse=.35+.3*Math.sin(performance.now()/(r.t<5?100:500));
    ctx.globalAlpha=pulse;ctx.fillStyle='#bcffce';ctx.fillRect(ox+3*q,oy+3*q,q,q);
    ctx.globalAlpha=1;
    if(Math.hypot(e.x-P.x,e.y-P.y)<3.2) label(r.t<5?'起き上がりそうだ':'再生中',x,y-TS*.35,'#a6c6ad',.75);
    ctx.restore();
  }
}
function drawFeelKins(camX,camY){
  [S.hero, ...livingParty()].forEach(h=>{
    if(!h || h.dead) return;
    /* 穴から落ちてくる間は、眷属も主人と一緒に上から落ちてくる（まだ画面の上なら出さない） */
    const dp=typeof dropInPose==='function' ? dropInPose(h===S.hero?P:h) : null;
    if(dp && dp.hide) return;
    const dropY=dp ? (dp.y||0) : 0;
    (h.kins||[]).forEach(k=>{                // 眷属（最大3体）
      if(k.x===undefined) return;
      const sx=k.x*TS-camX, sy=k.y*TS-camY+dropY;
      const pl=0.6+0.4*Math.sin(performance.now()/170+k.ang);
      ctx.save();
      ctx.globalAlpha=0.20*pl; ctx.fillStyle='#8fd8ff';     // 足もとの淡い光は残す（撃つ線と同じ色）
      ctx.beginPath(); pxArc(ctx,sx,sy,TS*0.32,0,7); ctx.fill();
      ctx.globalAlpha=1;
      if(!k.look) k.look=pickKinLook(h.kins);               // 前のセーブから来た眷属にも絵を配る
      /* 6種のドット絵（鬼火・蝙蝠・梟・目玉・骸骨・海月）。ふわふわ上下させる。
         絵が読めていないときだけ前の光る丸で出す。 */
      const bob=Math.round(Math.sin(performance.now()/260+k.ang*3)*TS/16)*1;
      // 24px canvas = 16px body grid + 4px glow padding per side; preserve body scale.
      if(!CharacterArt.put('kin-'+k.look, sx, sy-TS*0.08+bob, TS*24/16)){
        ctx.globalAlpha=0.95; ctx.fillStyle='#dff2ff';
        ctx.beginPath(); pxArc(ctx,sx,sy,TS*0.14,0,7); ctx.fill();
      }
      ctx.restore();
    });
  });
}

function feelBlink(e){
  const m=feelMotion(e);let alpha=m.flash>0&&Math.floor(m.flash*32)%2===0?.4:1;
  if(m.artLife>0&&m.artId==='dgmirage')alpha*=.42+.12*Math.sin(m.artAge*24);
  if(m.artLife>0&&m.artId==='iai'){
    const t=m.artAge;alpha*=t<.08?1:t<.15?1-clamp((t-.08)/.07):t<.21?0:clamp((t-.21)/.09);
  }
  return alpha;
}
function feelElement(dt,elem){return elem||(['fire','shock','frost','arcane'].includes(dt)?dt:'neutral');}
function feelWeaponKind(base,dt,proj){
  if(proj==='arrow'||base==='bow')return 'bow';
  if(proj==='bolt'||base==='staff')return 'magicbolt';
  return ({great:'greatsword',mace:'hammer',spear:'spear',sword:'swordaxe',axe:'swordaxe',dagger:'dagger'})[base]
    ||(dt==='pierce'?'spear':dt==='blunt'?'hammer':'swordaxe');
}
/* ---------- キャンバスの文字にタグを出さない（最後の砦） ----------
   ログ（innerHTML）にはアイコンの <i …> を置くが、帯・名札・頭上の文字はキャンバスに描く。
   同じ文字列を渡すと、タグ（データURL込みの長い英数字）がそのまま画面に出る。
   渡す側は直してあるが、1ヶ所でも取りこぼすと同じ事故になるので、描く所で落とす。 */
(function(){
  const C2=window.CanvasRenderingContext2D&&CanvasRenderingContext2D.prototype; if(!C2||C2._noTags)return;
  const clean=t=>(typeof t==='string'&&t.indexOf('<')>=0)?t.replace(/<[^>]*>/g,'').replace(/\s{2,}/g,' ').trim():t;
  const f=C2.fillText, s=C2.strokeText;
  C2.fillText=function(t,...a){return f.call(this,clean(t),...a);};
  C2.strokeText=function(t,...a){return s.call(this,clean(t),...a);};
  C2._noTags=true;
})();
function feelImpact(e,src,crit,dt,elem){
  /* ボスは弱点の属性で当たったときだけ白く光る（2026-11-26。index.html の bossFlashOK） */
  const fok=typeof bossFlashOK!=='function'||bossFlashOK(e);
  const m=feelMotion(e);m.flash=fok?.22:0;m.crit=fok&&crit?.25:0;
  // Replace the visual recoil on each hit; never accumulate or change simulation coordinates.
  /* src は座標を持たない物（罠・地形・消えた撃ち手）も来る。
     そのとき dx が NaN になり、Math.hypot(NaN,..)||1 が 1 に化けるので
     recoilX が NaN のまま残る。反動が 0 に戻っても NaN*0 は NaN なので、
     以後**そのキャラの描画オフセットが永久に NaN**＝消えたまま戻らない。 */
  let dx=src?e.x-src.x:-(e.dirx||1),dy=src?e.y-src.y:-(e.diry||0);
  if(!Number.isFinite(dx)||!Number.isFinite(dy)){dx=-(e.dirx||1);dy=-(e.diry||0);}
  if(!Number.isFinite(dx)||!Number.isFinite(dy)){dx=-1;dy=0;}
  const n=Math.hypot(dx,dy)||1;
  /* 仲間が殴られたときは後ろへの反動を大きめに（2026-12-06 ユーザー指定）。敵は今まで通り */
  const distance=e.boss?FEEL_TUNING.bossRecoilDistance:(!e.arch&&e!==P?FEEL_ALLY_RECOIL:FEEL_TUNING.recoilDistance);
  m.recoil=FEEL_TUNING.recoilSeconds;m.recoilX=dx/n*distance;m.recoilY=dy/n*distance;
  feelSpray(e.x,e.y,crit?'#fff1ad':'#ddd7be',crit?18:5,crit?2.4:1.2,'spark',e);   // 火花も相手に付いて動く（ノックバックで置き去りにしない）
  /* 当たりの絵は**当たった相手に付けて動かす。** 座標だけ控えると、ノックバック（knockBack は最大2.6マス
     その場で動かす）や走っている敵では、絵だけが元の場所に残って「敵と違う所に出る」ように見えた。 */
  FEEL.hits.push({x:e.x,y:e.y,ent:e,age:0,element:feelElement(dt,elem),target:e.arch?'enemy':'ally',seed:(FEEL.hits.length*7)&31});
  if(FEEL.hits.length>32)FEEL.hits.splice(0,FEEL.hits.length-32);
  if(crit)feelKick(FEEL_TUNING.criticalShake,.19);
  if(crit&&src===P&&e.arch&&!e.boss)feelHitStop(HIT_STOP.crit);
  /* 当たった相手を一瞬つぶす（スクワッシュ）。drawFeelSpriteImage が m.squash を見て横に広げ縦に縮める */
  m.squash=e.boss?0:(crit?.16:.1);m.squashT=SQUASH_SEC;
}
function feelSlow(seconds,scale){FEEL.slow=Math.max(FEEL.slow,seconds);FEEL.slowScale=Math.min(FEEL.slowScale,scale);}
/* ヒットストップ（2026-12-11）。主人公の会心と、主人公が雑魚を倒した瞬間だけ、世界をほんの一瞬止めて手応えを出す。
   feelSlow と同じ仕組み（シミュレーションの dt を縮める）なので、敵も味方も同じだけ止まり、探索時間も減らない。
   連射や範囲技で毎フレーム止まると重く感じるので、一度止めたら HIT_STOP.gap 秒は止めない。 */
const HIT_STOP=Object.freeze({crit:.055,kill:.045,scale:.06,gap:.2});
function feelHitStop(seconds){
  syncFeel(); if(FEEL.boss||FEEL.stopGap>0) return;
  FEEL.stopGap=HIT_STOP.gap; feelSlow(seconds,HIT_STOP.scale);
}
function feelPerfect(txt,col){
  feelSlow(FEEL_TUNING.perfectSlowSeconds,FEEL_TUNING.perfectSlowScale);feelKick(3.1,.15);feelSpray(P.x,P.y,col,26,2.8);
  W.fx.push({t:'feelring',x:P.x,y:P.y,col,life:.38,max:.38,r:1.4});
  if(txt) W.pops.push({x:P.x,y:P.y-.7,txt,c:col,life:.85,max:.85});
}
function feelJustDodge(){
  if(FEEL.just<=0||FEEL.justUsed)return false;
  FEEL.justUsed=true;feelPerfect('JUST DODGE','#c4fff1');return true;
}
/* ボタンで放つ技（大技・武器技・衝撃波・一斉攻撃）を出した瞬間、画面を少しだけ寄せる
   （2026-10-13 ユーザー要望）。すっと寄って（.12秒）少し留まり（.22秒）、ゆっくり戻る（.5秒）。
   寄るのは盤面だけで、HUD は動かない。中心は主人公（＝画面の真ん中）。動きを減らす設定では寄らない。 */
const SKILL_ZOOM={amt:.07, inS:.12, hold:.22, outS:.5};
function feelSkillZoom(amt=SKILL_ZOOM.amt){ syncFeel(); FEEL.skillZoom={t0:FEEL.time, amt}; }
function feelSkillZoomK(){
  const z=FEEL.skillZoom; if(!z) return 0;
  const t=FEEL.time-z.t0, Z=SKILL_ZOOM, sm=x=>x*x*(3-2*x);
  if(t<0) return 0;
  if(t<Z.inS) return sm(t/Z.inS);
  if(t<Z.inS+Z.hold) return 1;
  if(t<Z.inS+Z.hold+Z.outS) return 1-sm((t-Z.inS-Z.hold)/Z.outS);
  FEEL.skillZoom=null; return 0;
}
/* ボスの崩れ（BREAK!）：崩した相手へぐっと寄って（.10秒）留まり（.45秒）戻る（.45秒）。同時に時間を遅くする
   （2026-11-29 ユーザー指定「ブレイクが発生した時は英字でBREAK！って表示した上で画面をズーム&スローのエフェクト」）。
   スローは実時間で減るので、遅くなっている間に演出が間延びしない。寄る・戻るも実時間（performance.now）で数える。
   文字は index.html の drawBreakText。動きを減らす設定では寄らない（スローと文字は出る）。 */
const BREAK_FX={zoom:.22, inS:.10, hold:.45, outS:.45, slowS:.55, slowScale:.25, sparks:26, sparkSpeed:7.7, sparkLift:.35, sparkSize:.17}   // 2026-11-30 倍に（小さい方はその約半分）;
function feelBossBreak(e){
  syncFeel();
  FEEL.breakZoom={t0:performance.now()/1000, x:e?e.x:P.x, y:e?e.y:P.y};
  feelSlow(BREAK_FX.slowS, BREAK_FX.slowScale);
  /* 飛沫は攻撃の当たり（feelImpact）の会心の火花を遠くまで（2026-11-30 ユーザー指定）。
     当たりの絵（中央の十字）は出さない（同日「中央の十字は消して」）。big は drawFeelHits に残してある */
  if(e){
    /* 輪の波紋と重ならないよう、火花は輪の中心から出して内側に収める（2026-11-30 ユーザー指定）：
       速さを抑え（減速 SPARK_DRAG と合わせて届くのは約0.6マス）、上への跳ね（vz）も弱める */
    const n0=FEEL.motes.length;
    feelSpray(e.x,e.y,'#fff1ad',BREAK_FX.sparks,BREAK_FX.sparkSpeed,'spark',e);
    // 大きい粒と、普通の当たりの大きさの粒を交互に混ぜる（2026-11-30）
    for(let i=n0;i<FEEL.motes.length;i++){ const m=FEEL.motes[i]; m.vz*=BREAK_FX.sparkLift; m.z=0; m.life=m.max=.7; m.size=(i-n0)%2?BREAK_FX.sparkSize:BREAK_FX.sparkSize*.53; m.solid=true; }   // solid：最後まで濃く、終わりだけ薄れる
  }
}
function feelBreakZoomK(){
  const z=FEEL.breakZoom; if(!z) return 0;
  const t=performance.now()/1000-z.t0, Z=BREAK_FX, sm=x=>x*x*(3-2*x);
  if(t<0) return 0;
  if(t<Z.inS) return sm(t/Z.inS);
  if(t<Z.inS+Z.hold) return 1;
  if(t<Z.inS+Z.hold+Z.outS) return 1-sm((t-Z.inS-Z.hold)/Z.outS);
  FEEL.breakZoom=null; return 0;
}
function feelUltimate(ent,col='#f7d898'){
  feelKick(FEEL_TUNING.ultimateShake,.3);feelSpray(ent.x,ent.y,col,48,4);
  W.fx.push({t:'feelring',x:ent.x,y:ent.y,col,life:.6,max:.6,r:3});
}
/* ---------- 武器技・崩落の演出 ----------
   2026-09-23: ドット演出（weapon-art-pixel.js / window.PixelArtFx）へ差し替え。
   PixelArtFx が無いとき（feeltest など単体で開いたとき）は旧 WeaponArtEffectStudy で描く。
   描き分け：足元に敷く物（魔法陣・ひび・照準）は drawFeelArtGround で敵より下に、
   刃・炎・雷・岩などは drawFeelWeaponArts で主人公より上に描く。 */
const PIXEL_ART_FX=window.PixelArtFx;
// 持続する技は W.arts 側の時計で描く（絵と当たりの時刻を揃えるため、ここでは二重に積まない）
const FEEL_PERSISTENT_ARTS=['stflame','stbolt','dgdance'];
/* 同時に生かしておける演出の数。**1ヶ所にまとめてある。**
   ここは長いあいだ、同じ FEEL.weaponArts を
     feelWeaponArtStart … 24 で切る
     feelPixelArt      … 64 で切る
   と別々の数で切っていた。つまり演出が 24 個より多く出ているところへ
   武器技を1つ出すと、**まだ生きている演出が最大40個、その場で消えた。**
   実測（第3階層で単発演出を40個出してから剣技を1つ）: 40個 → 24個、17個が消失。
   報告「一度に多くのエフェクトを出すとバグる／描画欠損があった」はこれ。
   数を分ける理由は無いので1つにする。 */
const FEEL_ART_MAX=96;
function feelTrimArts(){
  if(FEEL.weaponArts.length>FEEL_ART_MAX) FEEL.weaponArts.splice(0,FEEL.weaponArts.length-FEEL_ART_MAX);
}
function feelWeaponArtStart(ent,def,x,y,angle){
  if(!def||(!PIXEL_ART_FX&&!WEAPON_ART_FX))return;
  const m=feelMotion(ent);m.artId=def.id;m.artAge=0;m.artLife=def.id==='dgmirage'?(def.t||2.6):.48;
  if(PIXEL_ART_FX){
    if(!FEEL_PERSISTENT_ARTS.includes(def.id))
      FEEL.weaponArts.push({id:def.id,x,y,angle,age:0,max:PIXEL_ART_FX.span(def.id)||1.45,
        range:def.r||def.len||def.dist||3,life:def.t,ent,o:{hits:def.hits},   // 回数の増える技（多段斬り・乱斬り）は振りの数を絵に渡す
        // 居合は踏み込む前の位置、ドラグーンは跳んだ位置に残す（着地は狙いの座標で描く）。残影は斬った位置に残す
        follow:def.k!=='dash'&&def.k!=='dragoon'&&def.k!=='backstep'});
  }else if(!['stflame','stbolt','dgdance','bwrain'].includes(def.id))
    FEEL.weaponArts.push({id:def.id,x,y,angle,age:0,max:1.45,range:def.r||def.len||def.dist||3,
      element:feelElement(def.dt),ent,follow:def.k!=='dash'});
  feelTrimArts();
}
/* 狙いが決まってから座標を渡す（レイジングアッパー・ドラグーン）。 */
function feelWeaponArtAim(ent,id,tx,ty){
  for(let i=FEEL.weaponArts.length-1;i>=0;i--){const f=FEEL.weaponArts[i];if(f.ent===ent&&f.id===id){f.tx=tx;f.ty=ty;return;}}
}
/* 本人に付かない単発の演出（連射の1本・矢の着弾・崩落）。 */
/* 2026-09-23 追加：o.ent を渡すとその人に付いて動く（大技の足元の陣・仲間ひとりずつの印）。
   o.delay 秒だけ遅らせて出す（崩落の雷を順に落とす・印を順に灯す）。 */
function feelPixelArt(id,x,y,o={}){
  if(!PIXEL_ART_FX||!PIXEL_ART_FX.span(id))return;
  FEEL.weaponArts.push({id,x,y,angle:o.angle||0,age:-(o.delay||0),max:PIXEL_ART_FX.span(id)||1,range:o.range,life:o.life,
    tx:o.tx,ty:o.ty,cx:o.cx,cy:o.cy,ent:o.ent||null,follow:!!o.ent,wide:o.wide,arc:o.arc,kind:o.kind,elem:o.elem,pts:o.pts,o:o.o});
  feelTrimArts();
}
function feelArtScale(){return clamp(TS/48,.58,1.35);}
function feelDrawPixelArt(f,layer,camX,camY){
  let x=f.x,y=f.y;
  if(f.follow&&f.ent&&!f.ent.dead){x=f.ent===P?P.x:f.ent.x;y=f.ent===P?P.y:f.ent.y;}
  PIXEL_ART_FX.renderEffect(ctx,{id:f.id,age:f.age,x:x*TS-camX,y:y*TS-camY,angle:f.angle,scale:feelArtScale(),
    range:f.range,life:f.life,layer,wide:f.wide,arc:f.arc,kind:f.kind,elem:f.elem,
    tx:f.tx!=null?f.tx*TS-camX:undefined,ty:f.ty!=null?f.ty*TS-camY:undefined,
    casterX:f.cx!=null?f.cx*TS-camX:undefined,casterY:f.cy!=null?f.cy*TS-camY:undefined,
    pts:f.pts?f.pts.map(q=>[q[0]*TS-camX,q[1]*TS-camY]):undefined,o:f.o});
}
/* W.arts の持続技を PixelArtFx の引数へ。age は周期で割らず、発動からの実時間を渡す。 */
function feelPersistentPixel(f){
  const id=f.def&&f.def.id;
  if(id==='stflame'||id==='stbolt')return{id,age:f.max-f.t,life:f.max,angle:f.a||0,range:f.r};
  if(id==='dgdance')return{id,age:f.max-f.t,life:f.max,orbitA:f.a||0,range:f.r};
  if(f.kind==='arrow'&&(f.artId==='bwrain'||f.artId==='a_rain'))return{id:'bwrain_arrow',age:0,fall:f.t>(f.fall||.45)?-1:clamp(1-f.t/(f.fall||.45),0,1)};
  /* 武器技 lv4・lv5（2026-12-02）。剣の雨の落ちてくる剣・サモンの眷属 */
  if(f.kind==='arrow'&&f.artId==='dgrain')return{id:'dgrain_blade',age:0,fall:f.t>(f.fall||.32)?-1:clamp(1-f.t/(f.fall||.32),0,1)};
  if(f.kind==='artsummon')return{id:'stsummon_live',age:f.max-f.t,life:f.max,o:{a:f.a||0,n:f.n||3}};
  if(f.kind==='field')return{id:'a_field',age:f.max-f.t,life:f.max,range:f.r};
  if(f.kind==='sanct')return{id:'a_sanct',age:f.max-f.t,life:f.max,range:f.r};
  if(f.kind==='collapse')return{skip:true};
  /* スキル技（2026-10-13）。age は置いてからの秒 */
  if(f.kind&&f.kind.startsWith('sk')){
    const age=f.max-f.t;
    if(f.kind==='skboomer')return{id:'s_boomer_blade',age,angle:f.a||0};
    if(f.kind==='skmine')return{id:'s_mine_idle',age,o:{armed:age>=f.arm}};
    if(f.kind==='skvortex')return f.t>0?{id:'s_vortex_live',age,life:f.max,range:f.pull}:{skip:true};
    if(f.kind==='skturret')return{id:'s_turret_live',age,life:f.max,o:{shotAge:f.shot}};
    if(f.kind==='skdecoy')return f.t>0?{id:'s_decoy_live',age,life:f.max}:{skip:true};
    if(f.kind==='skmeteor')return f.t>0?{id:'s_meteor_fall',age,life:f.max,range:f.r}:{skip:true};
    if(f.kind==='skembers')return{id:'s_embers',age,life:f.max,range:f.r};
    if(f.kind==='sktornado')return{id:'s_tornado_live',age,life:f.max,range:f.r};
    return{skip:true};
  }
  return null;
}
function feelDrawPersistentPixel(layer,camX,camY){
  for(const f of (W.arts||[])){
    const p=feelPersistentPixel(f);if(!p||p.skip)continue;
    const sx=f.x*TS-camX,sy=f.y*TS-camY;
    if(sx<-200||sy<-200||sx>innerWidth+200||sy>innerHeight+200)continue;
    PIXEL_ART_FX.renderEffect(ctx,{...p,x:sx,y:sy,scale:feelArtScale(),layer});
  }
  /* 武器技 lv4・lv5（2026-12-02）：効いている間の印。味方は武器の属性・頭の上の短剣・足元の速さ、敵は頭の上の割れた盾・折れた剣 */
  if(layer==='air'&&S.hero){
    for(const h of [S.hero,...(typeof livingParty==='function'?livingParty():[])]){
      const b=h&&h.artBuff;if(!b)continue;
      const ent=h===S.hero?P:h,sx=ent.x*TS-camX,sy=ent.y*TS-camY;
      if(sx<-80||sy<-80||sx>innerWidth+80||sy>innerHeight+80)continue;
      if(b.elem&&b.elem.t>0)PIXEL_ART_FX.renderEffect(ctx,{id:'artenchant',age:(b.elem.max||b.elem.t)-b.elem.t,life:b.elem.max||b.elem.t,elem:b.elem.dt,x:sx,y:sy,scale:feelArtScale(),layer,angle:Math.atan2(ent.diry||0,ent.dirx||1)});
      if(b.shot&&b.shot.t>0)PIXEL_ART_FX.renderEffect(ctx,{id:'dgshot_on',age:(b.shot.max||b.shot.t)-b.shot.t,life:b.shot.max||b.shot.t,x:sx,y:sy,scale:feelArtScale(),layer});
      if(b.quick&&b.quick.t>0)PIXEL_ART_FX.renderEffect(ctx,{id:'stquick_on',age:(b.quick.max||b.quick.t)-b.quick.t,life:b.quick.max||b.quick.t,x:sx,y:sy,scale:feelArtScale(),layer});
    }
  }
  /* スキル技が敵に残す物：凍結の氷・呪印の印（どちらも体より上に描く） */
  if(layer!=='air'||!W.enemies)return;
  for(const e of W.enemies){
    if(!e.dead&&(e.artDefDown>0||e.artAtkDown>0)){
      const sx=e.x*TS-camX,sy=e.y*TS-camY;
      if(sx>-80&&sy>-80&&sx<innerWidth+80&&sy<innerHeight+80){
        const top=(e._vis&&e._vis.top!=null)?e._vis.top:-(e.r||0.34)*TS*1.6;
        if(e.artDefDown>0)PIXEL_ART_FX.renderEffect(ctx,{id:'gtguard_mark',age:FEEL.time,life:e.artDefDown,x:sx-(e.artAtkDown>0?TS*0.22:0),y:sy+top,scale:feelArtScale(),layer});
        if(e.artAtkDown>0)PIXEL_ART_FX.renderEffect(ctx,{id:'mcarm_mark',age:FEEL.time,life:e.artAtkDown,x:sx+(e.artDefDown>0?TS*0.22:0),y:sy+top,scale:feelArtScale(),layer});
      }
    }
    if(e.dead||!(e.frz>0||e.markT>0))continue;
    const sx=e.x*TS-camX,sy=e.y*TS-camY;
    if(sx<-80||sy<-80||sx>innerWidth+80||sy>innerHeight+80)continue;
    if(e.frz>0)PIXEL_ART_FX.renderEffect(ctx,{id:'s_frozen',age:(e.frzMax||0)-e.frz,x:sx,y:sy,range:e.r||0.34,scale:feelArtScale(),layer});
    if(e.markT>0)PIXEL_ART_FX.renderEffect(ctx,{id:'s_marked',age:FEEL.time,x:sx,y:sy,range:e.r||0.34,scale:feelArtScale(),layer});
  }
}
/* 効いている間の足元の輪（守護・鉄壁・命脈・聖域・恩寵）。一番強い物を1つだけ描く。 */
function feelAuraKind(){
  const r=S.run;if(!r)return null;
  if(r.sanct&&r.sanct.t>0)return'sanct';
  if(r.aegis&&r.aegis.t>0)return'aegis';
  if(r.ward&&r.ward.t>0)return'ward';
  if(r.bloom&&r.bloom.t>0)return'bloom';
  if(typeof party==='function'&&party().some(a=>!a.dead&&a.graceT>0))return'grace';
  return null;
}
function feelDrawAuras(layer,camX,camY){
  const kind=feelAuraKind();if(!kind||!S.hero)return;
  const members=[P,...(typeof livingParty==='function'?livingParty():[])];
  members.forEach((m,i)=>PIXEL_ART_FX.renderEffect(ctx,{id:'aura_on',age:FEEL.time+i*.3,x:m.x*TS-camX,y:m.y*TS-camY,
    scale:feelArtScale(),aura:kind,layer}));
}
/* ---------- ボスの攻撃（5F 灰の大蛙・10F ヴェラ）----------
   予兆（赤い円・扇・帯）は本編の drawBossCast がそのまま描く（当たり判定と同じ形）。
   ここで足すのは「溜めている間の本体まわり」と、放った後の絵（resolveBossMove が積む）。
   ヴェラは第一形態（e.form2 がまだある）が空引き＝光の矢、第二形態が礫。 */
function feelBossArt(e){
  if(!PIXEL_ART_FX||!e||!e.boss)return null;
  if(e.uniqueBoss===5)return{pre:'bt',kind:'ash'};
  if(e.uniqueBoss===10)return{pre:'bv',kind:e.form2?'ghost':'stone'};
  if(e.uniqueBoss===15)return{pre:'bl',kind:'leech'};
  return null;
}
/* 灰の大蛙の口の位置（マス）。絵（great-ash-frog、32×32、右向き）の口は中心から右へ 0.30、下へ 0.14（絵の大きさ比）。
   絵の大きさは本編と同じ e.r×2.25 マス。向きは絵の向き（_artFace）、まだ描かれていなければ攻撃の向き。 */
function feelBossMouth(e,dir){
  const face=e._artFace||(Math.cos(dir||0)<0?-1:1),size=(e.r||1)*2.25;
  return {x:e.x+face*.30*size,y:e.y+.14*size};
}
function feelDrawBossCasts(layer,camX,camY){
  const sc=feelArtScale();
  for(const e of (W.enemies||[])){
    if(e.dead||!e.cast)continue;
    const B=feelBossArt(e);if(!B)continue;
    const age=e.cast.max-e.cast.t,life=e.cast.max,sx=e.x*TS-camX,sy=e.y*TS-camY;
    if(B.pre==='bl'){   // 遺構のヒル：溜めは口元（cast.ox,oy）。礫と卵は溜めの終わりに口から着弾点へ飛ぶ
      const c=e.cast,mx=c.ox*TS-camX,my=c.oy*TS-camY,M=typeof BOSS_MOVES!=='undefined'?BOSS_MOVES[c.id]:null;
      PIXEL_ART_FX.renderEffect(ctx,{id:'bl_charge',age,life,x:mx,y:my,angle:c.dir||0,scale:sc,layer,
        range:c.id==='gulp'&&M?M.len:1.5,arc:c.id==='gulp'&&M?M.arc*Math.PI/180:undefined,o:{mv:c.id}});
      if(c.id==='gravel'||c.id==='spawn')(c.spots||[]).forEach((sp,i)=>PIXEL_ART_FX.renderEffect(ctx,{
        id:'bl_spit',age:age+i*.035,life:life+i*.035,x:sp.x*TS-camX,y:sp.y*TS-camY,casterX:mx,casterY:my,scale:sc,layer,seed:i,o:{egg:c.id==='spawn'}}));
      continue;
    }
    PIXEL_ART_FX.renderEffect(ctx,{id:B.pre+'_charge',age,life,x:sx,y:sy,angle:e.cast.dir||0,kind:B.kind,scale:sc,layer});
    if(e.cast.id==='pillars')(e.cast.spots||[]).forEach((sp,i)=>PIXEL_ART_FX.renderEffect(ctx,{
      id:B.pre==='bt'?'bt_spit':'bv_rock',age:age+i*.03,life:life+i*.03,x:sp.x*TS-camX,y:sp.y*TS-camY,
      casterX:sx,casterY:sy,kind:B.kind,scale:sc,layer}));
  }
}
/* 形を持つ弾・輪（ヴェラの矢と礫の波動）。W.fx の記録はそのまま、絵だけ差し替える */
function feelDrawBossFx(layer,camX,camY){
  const sc=feelArtScale();
  /* 遺構のヒル：残る物（毒の溜り・瓦礫）は床の層、転がる大岩と砕けた礫は手前 */
  if(layer==='ground'){
    for(const q of (W.pools||[]))PIXEL_ART_FX.renderEffect(ctx,{id:'bl_pool',age:FEEL.time,x:q.x*TS-camX,y:q.y*TS-camY,range:q.r,scale:sc,layer,seed:q.seed,
      o:{age:q.max-q.life,left:q.life}});
    for(const b of (W.rubble||[]))PIXEL_ART_FX.renderEffect(ctx,{id:'bl_rubble',age:FEEL.time,x:b.x*TS-camX,y:b.y*TS-camY,scale:sc,layer,seed:b.seed,
      o:{born:b.born,left:b.life}});
  }
  /* 打ち直しのブレヒト：溜めの粒、巻き転がりの触手、飛んでいる間の影と風切り */
  for(const e of (W.enemies||[])){
    if(!e.brecht||e.dead)continue;
    const b=e.brecht,sx=e.x*TS-camX,sy=e.y*TS-camY;
    if(e.cast&&layer==='air')PIXEL_ART_FX.renderEffect(ctx,{id:'bb_charge',age:e.cast.max-e.cast.t,life:e.cast.max,x:sx,y:sy,scale:sc,layer,
      o:{form:b.merged?'merge':b.purged?b.inner:'armor'}});
    if(e.roll&&e.roll.wide&&layer==='air')PIXEL_ART_FX.renderEffect(ctx,{id:'bb_spin',age:FEEL.time,x:sx,y:sy,range:e.roll.wide,scale:sc,layer});
    const c=e.cast,F=c&&c.fly;
    if(F&&F.who&&c.t<=F.T&&F.T>0){const w=F.who,k=1-c.t/F.T;
      PIXEL_ART_FX.renderEffect(ctx,{id:'bb_fly',age:FEEL.time,x:w.x*TS-camX,y:w.y*TS-camY,angle:Math.atan2(F.y1-F.y0,F.x1-F.x0),scale:sc,layer,
        o:{k,z:w.flyZ||0,split:c.id==='splitslam'}});}
  }
  for(const f of (W.fx||[])){
    if(f.t==='boulder'&&!f.done)PIXEL_ART_FX.renderEffect(ctx,{id:'bl_boulder',age:FEEL.time,x:f.x*TS-camX,y:f.y*TS-camY,angle:f.dir,scale:sc,layer,o:{age:f.age}});
    else if(f.t==='bolt'&&f.artId==='bl_shard'&&layer==='air')
      PIXEL_ART_FX.renderEffect(ctx,{id:'bl_shard',age:FEEL.time,x:f.x*TS-camX,y:f.y*TS-camY,angle:Math.atan2(f.vy,f.vx),scale:sc,layer,seed:(f.vx*7+f.vy*13)|0});
  }
  for(const f of (W.fx||[])){
    if(f.artId==='bv_arrow'&&f.t==='bolt'&&layer==='air')
      PIXEL_ART_FX.renderEffect(ctx,{id:'bv_arrow',age:FEEL.time,x:f.x*TS-camX,y:f.y*TS-camY,angle:Math.atan2(f.vy,f.vx),kind:f.artKind,scale:sc,layer});
    else if(f.artId==='bv_wave'&&f.t==='wave')
      PIXEL_ART_FX.renderEffect(ctx,{id:'bv_wave',age:FEEL.time,x:f.x*TS-camX,y:f.y*TS-camY,range:f.r,life:f.max,kind:f.artKind,scale:sc,layer,
        isFloor:(sx,sy)=>!solid((sx+camX)/TS,(sy+camY)/TS)});   // 棘は床の上にだけ生やす
  }
}
function drawFeelArtGround(camX,camY){
  drawFeelMist(camX,camY);   // 部屋の隅の地霧（床の層・キャラより下）
  if(!PIXEL_ART_FX)return;
  feelDrawAuras('ground',camX,camY);
  feelDrawBossCasts('ground',camX,camY);
  feelDrawBossFx('ground',camX,camY);
  for(const f of FEEL.weaponArts)feelDrawPixelArt(f,'ground',camX,camY);
  feelDrawPersistentPixel('ground',camX,camY);
  feelDrawGraceWind('ground',camX,camY);   // 疾風の加護のつむじ風（奥側）
}
function drawFeelWeaponArts(camX,camY){
  if(PIXEL_ART_FX){
    for(const f of FEEL.weaponArts)feelDrawPixelArt(f,'air',camX,camY);
    feelDrawPersistentPixel('air',camX,camY);
    feelDrawGraceWind('air',camX,camY);      // 疾風の加護のつむじ風（手前側）
    feelDrawAuras('air',camX,camY);
    feelDrawBossCasts('air',camX,camY);
    feelDrawBossFx('air',camX,camY);
    return;
  }
  if(!WEAPON_ART_FX)return;
  const scale=clamp(TS/48,.58,1.35);
  for(const f of FEEL.weaponArts){
    let x=f.x,y=f.y;
    if(f.follow&&f.ent&&!f.ent.dead){x=f.ent===P?P.x:f.ent.x;y=f.ent===P?P.y:f.ent.y;}
    WEAPON_ART_FX.renderEffect(ctx,{id:f.id,age:f.age,x:x*TS-camX,y:y*TS-camY,
      angle:f.angle,scale,range:f.range,element:f.element});
  }
}
function drawFeelPersistentArt(f,camX,camY){
  // PixelArtFx があれば、持続技は drawFeelArtGround / drawFeelWeaponArts で描いている
  if(PIXEL_ART_FX&&feelPersistentPixel(f))return true;
  if(!WEAPON_ART_FX||!f)return false;
  const scale=clamp(TS/48,.58,1.35),id=f.def&&f.def.id;
  if(id==='stflame'||id==='stbolt'||id==='dgdance'){
    const age=((f.max-f.t)%(id==='stflame'?1.05:1.35));
    WEAPON_ART_FX.renderEffect(ctx,{id,age,x:f.x*TS-camX,y:f.y*TS-camY,
      angle:f.a||0,scale,range:f.r||3,element:feelElement(f.def.dt)});return true;
  }
  if(f.kind==='arrow'&&f.artId==='bwrain'&&ALLY_EFFECT_FX){
    const fall=clamp(1-f.t/(f.fall||.45),0,1),h=(1-fall)*TS*1.8;
    ALLY_EFFECT_FX.render(ctx,{kind:'bow',age:.17,x:f.x*TS-camX,y:f.y*TS-camY-h,
      angle:Math.PI/2,scale,hit:false,element:'neutral',compact:true});return true;
  }
  return false;
}
killEnemy=function(e,byAlly){
  if(e.dead)return;
  const drops=new Set(W.drops);
  /* ボスは撃破演出のあいだ、レベルアップ・資質・大技の知らせを溜めておく（index.html の feelHoldStart） */
  const held=!!(e.boss&&typeof feelHoldStart==='function'&&feelHoldStart());
  const pops0=W.pops.length;
  resolveEnemyDeath(e,byAlly);
  if(!e.dead){ if(held) feelReleaseHold(); return; }
  /* 撃破の報酬の数字（+EXP/+G/+SP）も、撃破演出のあとに出す（演出の上に数字が重ならないように） */
  if(held&&_feelHold){ const fresh=W.pops.splice(pops0).filter(p=>{ if(p.reward){ _feelHold.pops.push(p); return false; } return true; }); W.pops.push(...fresh); }
  for(const d of W.drops)if(!drops.has(d))d.feelDrop={age:0,x:e.x,y:e.y};
  if(!e.boss&&!byAlly)feelHitStop(HIT_STOP.kill);   // 主人公が雑魚を倒した瞬間の手応え
  /* ブレヒトの片方が相方に合わさったとき（撃破ではない）：世界を止める撃破の間（寄り・金の飛沫）は入れない。
     合体の絵（bb_merge）→ 咆哮、の順をふつうの時間で見せる（2026-11-16） */
  const absorbed=!!(e.boss&&e.brecht&&!e.brecht.merged&&W.enemies.some(x=>x!==e&&x.brecht&&x.brecht.merged&&!x.dead));
  if(absorbed){ if(held&&typeof feelReleaseHold==='function') feelReleaseHold(); }
  else if(e.boss){
    const screen=S.screen,modals=[...document.querySelectorAll('.modal.on')];
    const pending=screen!=='game'?()=>{setScreen(screen);modals.forEach(n=>n.classList.add('on'));}:null;
    if(pending){modals.forEach(n=>n.classList.remove('on'));setScreen('game');}
    /* ヴェラ第二形態は撃破演出（cave-look.js の vera2DeathDraw、約7.5秒）を流す。
       そのあいだ世界を止めておき、汎用の金の飛沫と輪は出さない（演出の中で爆散する）。 */
    const dLen=((window.CAVE&&CAVE.vera2&&CAVE.vera2.deathLen)?CAVE.vera2.deathLen(e):0)
      ||((window.CAVE&&CAVE.brechtDeathLen)?CAVE.brechtDeathLen(e):0);   // 合体したブレヒト：泡になって消える（約3.2秒）
    if(dLen>0){ FEEL.boss={x:e.x,y:e.y,age:0,pending,screen,dur:dLen+0.25};feelKick(4,.3); }
    else{
    FEEL.boss={x:e.x,y:e.y,age:0,pending,screen};feelSlow(.32,.2);feelKick(7,.4);
    feelSpray(e.x,e.y,'#ffe5a0',70,4.5);
    W.fx.push({t:'feelring',x:e.x,y:e.y,col:'#ffe5a0',r:4,life:.85,max:.85});
    }
  }
};
function feelDropOffset(d){
  if(!d.feelDrop||FEEL_REDUCED.matches)return {x:0,y:0};
  const p=clamp(d.feelDrop.age/.55,0,1);
  return {x:(d.feelDrop.x-d.x)*(1-p),y:(d.feelDrop.y-d.y)*(1-p)-Math.sin(p*Math.PI)*.8};
}
// Real-time window / slow expiry; gameplay and all movers use the same scaled dt.
update=function(dt){
  syncFeel();
  FEEL.just=Math.max(0,FEEL.just-dt);
  if(FEEL.boss){
    const b=FEEL.boss;b.age+=dt;updateFeel(dt);S.run.elapsed+=dt;
    W.fx=W.fx.filter(f=>{f.life-=dt;return f.life>0;});
    if(b.age>=(b.dur||FEEL_TUNING.bossSeconds)){FEEL.boss=null;FEEL.slow=0;FEEL.slowScale=1;
      /* 演出が終わってから、溜めた知らせ（報酬の数字・レベルアップ・資質・大技）を順に並べ、そのあとに恩寵の選択（index.html の feelReleaseHold） */
      if(typeof feelReleaseHold==='function') feelReleaseHold(b.pending); else if(b.pending) b.pending(); }
    return;
  }
  const scale=FEEL.slow>0?FEEL.slowScale:1;
  FEEL.slow=Math.max(0,FEEL.slow-dt);if(!FEEL.slow)FEEL.slowScale=1;
  const sim=dt*scale,run=S.run;
  const actors=[P,...livingParty(),...(W.npc?[W.npc]:[])];
  // 敵も仲間と同じ描画用の移動量を持つ。座標・AI・速度は変更しない。
  const before=[...actors,...W.enemies].map(e=>[e,e.x,e.y]);
  for(const e of [...actors,...W.enemies]){const m=feelMotion(e);m.flash=Math.max(0,m.flash-sim);m.crit=Math.max(0,m.crit-sim);}
  updateSimulation(sim);
  if(S.run!==run||!S.hero)return;
  S.run.elapsed+=dt-sim; // Slow motion never grants extra expedition time.
  for(const [e,x,y] of before){
    const m=feelMotion(e);
    /* ---------- 有限でない座標のフレームは丸ごと捨てる ----------
       m.phase は足し込み式なので、**1フレームでも NaN が混ざると二度と戻らない**
       （NaN + 何か = NaN）。そして phase が NaN のまま動き出すと
       feelCharacterSpritePose の配列添字が NaN になり、pose が undefined ——
       drawFeelSpriteImage が pose.upperY で投げ、draw() ごと中断する。
       毎フレーム同じ所で投げるので、そのキャラは**消えたまま戻らない**
       （報告「敵と交戦中にキャラが見えなくなって戻らなくなる」の正体）。

       NaN が入る口は1つではない（加入直後でまだ座標を持たない仲間、
       長さ0のベクトルで割る吹き飛ばし等）ので、**入口を1つずつ塞ぐのではなく
       ここで受け止める。** 有限でないフレームは「動いていない」として飛ばし、
       万一 phase が壊れていたら 0 に戻して回復させる。 */
    if(!Number.isFinite(m.phase)) m.phase=0;
    const finite=Number.isFinite(e.x)&&Number.isFinite(e.y)
              &&Number.isFinite(x)&&Number.isFinite(y);
    const dist=finite?Math.hypot(e.x-x,e.y-y):NaN;
    if(!Number.isFinite(dist)){ m.speed=0; continue; }
    m.speed=sim>0&&dist<1?dist/sim:0;m.phase+=dist*4.5;
    if(dist>.001&&dist<1&&!e.dead&&!e.fallAnim){
      m.step+=dist;
      if(m.step>.30){m.step=0;feelFootstep(e);}
    }
  }
};
const SPARK_DRAG=4.0;   // 当たりの火花の減速（1秒あたり e^-4）。2026-11-30
function feelSpray(x,y,col,n,speed=1,kind='spark',ent=null){
  for(let i=0;i<n;i++){
    const a=i*2.399+FEEL.time*3,v=speed*(.35+((i*17)%23)/30);
    FEEL.motes.push({x,y,z:.1,vx:Math.cos(a)*v,vy:Math.sin(a)*v*.5,vz:kind==='dust'?.25:1+v*.4,
      col,kind,life:kind==='dust'?.36:.55,max:kind==='dust'?.36:.55,size:kind==='dust'?.04:.045,
      ent,ex:ent?ent.x:0,ey:ent?ent.y:0});
  }
  if(FEEL.motes.length>420)FEEL.motes.splice(0,FEEL.motes.length-420);
}
function feelFootstep(e){
  const wet=W.haz&&W.haz.g[Math.floor(e.y)]?.[Math.floor(e.x)]&&['water','slick','poison','spore'].includes(W.haz.kind);
  feelSpray(e.x,e.y+.16,wet?hazardDef(W.haz.kind).edge:'#9a907c',wet?5:2,wet?.7:.22,wet?'water':'dust');
  if(wet){FEEL.ripples.push({x:e.x,y:e.y,age:0,col:hazardDef(W.haz.kind).edge});if(FEEL.ripples.length>28)FEEL.ripples.shift();}
}
function drawFeelMotes(camX,camY){
  ctx.save();
  for(const p of FEEL.motes){if(!tileSeen(p.x,p.y))continue;const k=clamp(p.life/p.max,0,1);ctx.globalAlpha=p.solid?Math.min(1,k/.3):k*.85;ctx.fillStyle=p.col;
    /* 当たりの火花（spark）は寿命に合わせて小さくなる（2026-11-30 ユーザー指定「粒も減衰して小さくなるように」） */
    const z=FEEL_REDUCED.matches?0:Math.max(0,p.z),q=Math.max(1,Math.round(TS*p.size*(p.kind==='spark'?.3+.7*k:1)));
    ctx.fillRect(Math.round(p.x*TS-camX),Math.round((p.y-z)*TS-camY),q,q);
  }
  ctx.restore();
}

/* ---------- 疾風の加護が掛かっているあいだ ----------
   「未踏の階まで足が速い」は数字としては効いているが、画面では何も変わらないので
   掛かっていること自体に気づけない（ユーザー要望「スピードが上がっているのが
   分かるようなエフェクトをキャラにつけたい」）。

   2026-10-13：足元から流していた細い筋（線）をやめ、**足元から巻き上がる小さなつむじ風**にした
   （ユーザー要望「線じゃなくてトルネードみたいな風のエフェクトにしたい」）。
   絵はスキル技トルネードの小型版（weapon-art-pixel.js の grace_wind）。輪の奥は体の後ろ、手前は体の前に描く。
   走っているあいだだけ強く出し、止まると網掛けで薄れて消える（速さを風の強さとして読ませる）。
   加護は主人公と仲間の全員に掛かるので、風も全員に出す。 */
const GRACE_FADE_IN=6, GRACE_FADE_OUT=3;     // 1秒あたりに強まる／弱まる量
const _graceLv=new WeakMap();                 // 人ごとの風の強さ 0〜1（保存に乗せないので WeakMap）
function graceMembers(){
  return [P].concat(typeof livingParty==='function'?livingParty():[]).filter(m=>m&&!m.dead);
}
function tickGraceTrail(dt){
  const on=!FEEL_REDUCED.matches && typeof windGrace==='function' && windGrace();
  for(const m of graceMembers()){
    const mo=feelMotion(m);
    const moving=on && mo && mo.speed>=FEEL_TUNING.characterMoveThreshold*1.4;
    const v=_graceLv.get(m)||0;
    _graceLv.set(m, moving ? Math.min(1, v+dt*GRACE_FADE_IN) : Math.max(0, v-dt*GRACE_FADE_OUT));
  }
}
function feelDrawGraceWind(layer,camX,camY){
  if(!PIXEL_ART_FX)return;
  for(const m of graceMembers()){
    const lv=_graceLv.get(m)||0; if(lv<=0.02)continue;
    const sx=m.x*TS-camX, sy=m.y*TS-camY;
    if(sx<-60||sy<-80||sx>innerWidth+60||sy>innerHeight+60)continue;
    PIXEL_ART_FX.renderEffect(ctx,{id:'grace_wind',age:FEEL.time+(m===P?0:(m.uidA||1)*0.37),x:sx,y:sy+TS*0.34,
      scale:feelArtScale(),layer,o:{lv}});
  }
}
function drawFeelRipples(camX,camY){
  if(!W.haz)return;ctx.save();const q=Math.max(1,Math.round(TS/20));
  for(const r of FEEL.ripples){
    const radius=.12+r.age*1.2;
    ctx.globalAlpha=(1-r.age/.85)*.45;ctx.fillStyle=r.col;
    for(let i=0;i<28;i++){
      const a=i*Math.PI*2/28,x=r.x+Math.cos(a)*radius,y=r.y+Math.sin(a)*radius*.65;
      if(!W.haz.g[Math.floor(y)]?.[Math.floor(x)]||!tileSeen(x,y))continue;
      ctx.fillRect(Math.round(x*TS-camX),Math.round(y*TS-camY),q*2,q);
    }
  }ctx.restore();
}
/* 画面外周の暗がり。**1枚焼いて貼るだけにする。**
   放射グラデーションで全画面を毎フレーム塗り直すと、画面ぶんの画素を
   1枚まるごと計算し直すことになる。実測で 15fps ぶん（26階 38→55）。

   これがJSのプロファイルに出てこないのが厄介なところで、
   このフレーム内の記録時間は 0.01ms しかない。塗りはJSが返ったあとに乗る。
   draw が 4.2ms、update が 0.8ms、残り 74% が「空き」に見えていた。

   模様は画面サイズが変わらない限り動かないので、焼いておける。 */
// Post effects use screen-space CSS pixels, independently of the game canvas DPR.
// ?tiltshift=off provides a cheap device-side A/B check, retaining the vignette.
const FEEL_POST=window.FEEL_POST={tiltEnabled:new URLSearchParams(location.search).get('tiltshift')!=='off',
  vignetteEnabled:true,stats:{rebuilds:0,workPixels:0,vignettePixels:0}};
const feelTiltGame={key:'',bands:[]},feelTiltHub={key:'',bands:[]};
function feelTiltSurface(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
function prepareFeelTilt(w,h,cache){
  const t=FEEL_TUNING,key=[w,h,t.tiltBlur,t.tiltFocus,t.tiltBand,t.tiltFade].join(':');
  if(cache.key===key)return;
  cache.key=key;cache.bands=[];FEEL_POST.stats.rebuilds++;
  const top=Math.max(0,Math.floor((t.tiltFocus-t.tiltBand/2)*h));
  const bottom=Math.min(h,Math.ceil((t.tiltFocus+t.tiltBand/2)*h));
  // Limit scratch pixels, never enlarge to DPR 2/3. No full-screen texture copy.
  const scale=Math.min(1,384/w),width=Math.max(1,Math.round(w*scale));
  for(const [y,height]of [[0,top],[bottom,h-bottom]]){
    if(height<=0)continue;
    const maxDistance=Math.max(Math.abs(y/h-t.tiltFocus),Math.abs((y+height)/h-t.tiltFocus))-t.tiltBand/2;
    const maxBlur=Math.min(1,maxDistance/t.tiltFade);
    if(maxBlur<=0)continue;
    const sigma=t.tiltBlur*(w/342)*maxBlur*scale,pad=Math.ceil(sigma*3)+2;
    const bh=Math.max(1,Math.round(height*scale)),bw=width+pad*2,hh=bh+pad*2;
    const a=feelTiltSurface(bw,hh),b=feelTiltSurface(bw,hh),mask=feelTiltSurface(width,bh);
    const m=mask.getContext('2d'),gradient=m.createLinearGradient(0,0,0,bh);
    for(let i=0;i<=32;i++){
      const distance=Math.max(0,Math.abs((y+height*i/32)/h-t.tiltFocus)-t.tiltBand/2);
      // Blend by variance: approximate the sample's smoothly varying blur radius.
      const alpha=Math.min(1,distance/t.tiltFade/maxBlur)**2;
      gradient.addColorStop(i/32,'rgba(0,0,0,'+alpha+')');
    }
    m.fillStyle=gradient;m.fillRect(0,0,width,bh);
    cache.bands.push({y,height,width,bh,pad,scale,sigma,a,b,mask,ac:a.getContext('2d'),bc:b.getContext('2d')});
  }
  FEEL_POST.stats.workPixels=[feelTiltGame,feelTiltHub].reduce((n,c)=>n+c.bands.reduce((v,b)=>v+b.a.width*b.a.height*2+b.mask.width*b.mask.height,0),0);
}
function applyFeelTilt(canvas,target,w,h,cache,region){
  if(!FEEL_POST.tiltEnabled||FEEL_TUNING.tiltBlur<=0)return;
  prepareFeelTilt(w,h,cache);
  target.save();target.imageSmoothingEnabled=true;
  const sourceX=(region?region.width:canvas.width)/w,sourceY=(region?region.height:canvas.height)/h;
  const sourceLeft=region?region.x:0,sourceTop=region?region.y:0;
  for(const band of cache.bands){
    const {y,height,width,bh,pad,scale,sigma,a,b,mask,ac,bc}=band,bw=a.width,hh=a.height;
    ac.globalCompositeOperation='source-over';ac.globalAlpha=1;ac.clearRect(0,0,bw,hh);
    const y0=Math.max(0,y-pad/scale),y1=Math.min(h,y+height+pad/scale);
    const dy=pad+(y0-y)*scale,dh=(y1-y0)*scale;
    ac.drawImage(canvas,sourceLeft,sourceTop+y0*sourceY,w*sourceX,(y1-y0)*sourceY,pad,dy,width,dh);
    // Clamp the outside edge to its last pixel instead of fading it to black.
    if(dy>0)ac.drawImage(a,pad,dy,width,1,pad,0,width,dy);
    if(dy+dh<hh)ac.drawImage(a,pad,dy+dh-1,width,1,pad,dy+dh,width,hh-dy-dh);
    ac.drawImage(a,pad,0,1,hh,0,0,pad,hh);ac.drawImage(a,pad+width-1,0,1,hh,pad+width,0,pad,hh);
    // Separable three-tap blur: six small blits, supported on mobile Safari.
    const offset=sigma*Math.SQRT2;
    bc.clearRect(0,0,bw,hh);bc.globalCompositeOperation='lighter';
    bc.globalAlpha=.25;bc.drawImage(a,-offset,0);bc.drawImage(a,offset,0);bc.globalAlpha=.5;bc.drawImage(a,0,0);
    ac.clearRect(0,0,bw,hh);ac.globalCompositeOperation='lighter';
    ac.globalAlpha=.25;ac.drawImage(b,0,-offset);ac.drawImage(b,0,offset);ac.globalAlpha=.5;ac.drawImage(b,0,0);
    ac.globalAlpha=1;ac.globalCompositeOperation='destination-in';ac.drawImage(mask,pad,pad);
    ac.globalCompositeOperation='source-over';
    target.drawImage(a,pad,pad,width,bh,0,y,w,height);
  }
  target.restore();
}
function drawFeelTiltShift(){applyFeelTilt(cv,ctx,innerWidth,innerHeight,feelTiltGame);}
function drawFeelHubTiltShift(canvas,target){
  // Cover-cropped background: align the focus to the visible viewport.
  const wrap=canvas.parentElement,zoom=parseFloat(canvas.style.width)/canvas.width;
  let region={x:0,y:0,width:canvas.width,height:canvas.height};
  if(wrap&&zoom>0){
    const x=Math.max(0,-parseFloat(canvas.style.left||0)/zoom),y=Math.max(0,-parseFloat(canvas.style.top||0)/zoom);
    region={x,y,width:Math.min(canvas.width-x,wrap.clientWidth/zoom),height:Math.min(canvas.height-y,wrap.clientHeight/zoom)};
  }
  if(region.width<=0||region.height<=0)return;
  target.save();target.translate(region.x,region.y);
  applyFeelTilt(canvas,target,region.width,region.height,feelTiltHub,region);
  target.restore();
}
const feelVignetteCanvas=feelTiltSurface(1,1);
function drawFeelVignette(){if(feelLanternOn())return;paintFeelVignette(ctx,innerWidth,innerHeight,feelVignetteCanvas);drawFeelCornerNet();}
/* 画面の四隅だけに、ドットの網（4×4）で少しだけ暗がりを足す（ユーザー指定：網のビネットは画面がごちゃつくので、四隅に少しだけ）。
   画面に貼り付いた模様なので、画面の大きさが変わらない限り1枚焼いて貼るだけ。?corner=off で消せる。 */
const FEEL_CORNER=window.FEEL_CORNER={on:new URLSearchParams(location.search).get('corner')!=='off',size:.42,max:.6,levels:3};
const feelCornerCanvas=document.createElement('canvas');
function drawFeelCornerNet(){
  const C=FEEL_CORNER;if(!C.on)return;
  const w=innerWidth,h=innerHeight,q=Math.max(1,TS/16),bw=Math.ceil(w/q)+1,bh=Math.ceil(h/q)+1,cv=feelCornerCanvas;
  const key=[bw,bh,q,C.size,C.max,C.levels].join(':');
  if(cv.feelKey!==key){
    cv.feelKey=key;cv.width=bw;cv.height=bh;
    const c=cv.getContext('2d'),im=c.createImageData(bw,bh),u=new Uint32Array(im.data.buffer),R=Math.min(w,h)*C.size,L=C.levels;
    const bayer=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
    for(let j=0;j<bh;j++){const sy=(j+.5)*q,dy=Math.min(sy,h-sy);
      for(let i=0;i<bw;i++){const sx=(i+.5)*q,dx=Math.min(sx,w-sx);
        const d=Math.hypot(dx,dy)/R;if(d>=1)continue;
        const v=(1-d)*(1-d),lv=Math.min(L,Math.floor(v*L+(bayer[(j&3)*4+(i&3)]+.5)/16));if(lv<=0)continue;
        u[j*bw+i]=((Math.round(C.max*lv/L*255)&255)<<24|9<<16|5<<8|2)>>>0;}}
    c.putImageData(im,0,0);
  }
  ctx.save();ctx.imageSmoothingEnabled=false;ctx.drawImage(cv,0,0,bw*q,bh*q);ctx.restore();
}
function paintFeelVignette(target,w,h,canvas){
  if(!FEEL_POST.vignetteEnabled)return;
  const t=FEEL_TUNING;
  const key=[w,h,t.vignetteDarkness,t.vignetteClear].join(':');
  if(canvas.feelVignetteKey!==key){
    canvas.feelVignetteKey=key;
    const scale=Math.min(1,512/w,1024/h),cw=Math.max(1,Math.round(w*scale)),ch=Math.max(1,Math.round(h*scale));
    canvas.width=cw;canvas.height=ch;FEEL_POST.stats.vignettePixels=feelVignetteCanvas.width*feelVignetteCanvas.height;
    const a=canvas.getContext('2d');a.translate(cw/2,ch/2);a.scale(cw/2,ch/2);
    // Match CSS ellipse farthest-corner, including the requested 15% clear center.
    const g=a.createRadialGradient(0,0,0,0,0,Math.SQRT2),clear=t.vignetteClear,dark=t.vignetteDarkness;
    g.addColorStop(clear,'rgba(2,5,9,0)');
    g.addColorStop(clear+(1-clear)*.55,'rgba(2,5,9,'+dark*.48+')');
    g.addColorStop(1,'rgba(2,5,9,'+dark+')');a.fillStyle=g;a.fillRect(-1,-1,2,2);
  }
  target.save();target.imageSmoothingEnabled=true;target.drawImage(canvas,0,0,w,h);target.restore();
}
const feelFlashCanvas=document.createElement('canvas');
const feelAmbientCache=new Map();
function drawFeelAmbient(x,y,col,size){
  let c=feelAmbientCache.get(col);
  if(!c){c=document.createElement('canvas');c.width=c.height=32;const a=c.getContext('2d');
    const g=a.createRadialGradient(16,16,0,16,16,16);g.addColorStop(0,col);g.addColorStop(1,'#00000000');a.fillStyle=g;a.fillRect(0,0,32,32);feelAmbientCache.set(col,c);}
  ctx.save();ctx.globalCompositeOperation='lighter';ctx.globalAlpha=.11;ctx.imageSmoothingEnabled=true;
  const s=12+size*3;ctx.drawImage(c,x-s/2,y-s/2,s,s);ctx.restore();
}
function drawFeelFlash(e,x,y,size){
  const m=feelMotion(e);if(m.flash<=0)return;
  const im=e===P?CharacterArt.image(CharacterArt.heroKey(S.hero)):e.arch?
    (CharacterArt.image(CharacterArt.enemyKey(e))||sprite(mossSpriteKey(e))):CharacterArt.image(CharacterArt.allyKey(e));
  ctx.save();ctx.globalAlpha=m.crit>0?.8:.5;
  if(m.crit>0){ctx.shadowColor='#ffe6a0';ctx.shadowBlur=8;}
  if(im){
    const n=im.naturalWidth; if(feelFlashCanvas.width!==n){feelFlashCanvas.width=feelFlashCanvas.height=n;}
    const c=feelFlashCanvas.getContext('2d');c.clearRect(0,0,n,n);c.drawImage(im,0,0);
    c.globalCompositeOperation='source-in';c.fillStyle=m.crit>0?'#fff2ae':'#fff';c.fillRect(0,0,n,n);c.globalCompositeOperation='source-over';
    ctx.imageSmoothingEnabled=false;ctx.translate(x,y);ctx.scale(e._artFace||1,1);
    ctx.drawImage(feelFlashCanvas,-size/2,-size/2,size,size);
  }else{ctx.fillStyle=m.crit>0?'#fff2ae':'#fff';shape(e.arch?.id||'swarm',x,y,size*.35);ctx.fill();}
  ctx.restore();
}
function drawFeelRing(f,camX,camY){
  const p=clamp(1-f.life/f.max,0,1),q=Math.max(2,Math.round(TS/16));
  ctx.save();ctx.globalAlpha=(1-p)*.8;ctx.fillStyle=f.col;
  for(let i=0;i<48;i++){
    const a=i*Math.PI/24,r=f.r*TS*p;
    ctx.fillRect(Math.round((f.x*TS-camX+Math.cos(a)*r)/q)*q,
      Math.round((f.y*TS-camY+Math.sin(a)*r)/q)*q,q*2,q);
  }
  ctx.restore();
}
function drawFeelSwing(f,camX,camY){
  /* 振りの絵は振った本人に付けて動かす。振った瞬間の座標のままだと、走りながら殴ったとき
     斬撃と当たりの火花が後ろに置き去りになり、「当たりの絵が敵と違う所に出る」ように見えた。 */
  const who=f.ent;if(who&&!who.dead&&Number.isFinite(who.x)&&Number.isFinite(who.y)){f.x=who.x;f.y=who.y;}
  if(PIXEL_ART_FX){
    if(f.skill)return;                      // 衝撃波は s_wave が描く
    const kind=f.weaponKind||feelWeaponKind(f.weaponBase,f.dt);
    PIXEL_ART_FX.renderEffect(ctx,{id:'n_swing',kind,elem:feelElement(f.dt,f.elem),age:Math.max(0,(f.max||FEEL_ATTACK_SECONDS)-f.life),
      x:f.x*TS-camX,y:f.y*TS-camY,angle:f.a||0,scale:feelArtScale(),range:f.r||1.4,hitR:f.hitR,layer:'all'});   // hitR: 当てた相手の所（穂先・槌の火花をそこで止める）
    return;
  }
  if(!ALLY_EFFECT_FX)return;
  const kind=f.weaponKind||feelWeaponKind(f.weaponBase,f.dt),cfg=ALLY_EFFECT_FX.weapons[kind];
  if(!cfg)return;
  const age=Math.max(0,(f.max||FEEL_ATTACK_SECONDS)-f.life);
  const scale=clamp(((f.r||1.4)*TS)/(cfg.reach||35),.65,TS/18);
  ALLY_EFFECT_FX.render(ctx,{kind,age,x:f.x*TS-camX,y:f.y*TS-camY,angle:f.a||0,scale,
    heavy:kind==='greatsword'||kind==='hammer',hit:true,element:feelElement(f.dt,f.elem),compact:true});
}
const feelHitCache=new Map();
function feelHitImage(element,target,age,scale){
  const frame=Math.min(14,Math.floor(age*30)),key=element+'|'+target+'|'+frame+'|'+scale.toFixed(2);
  let im=feelHitCache.get(key);if(im)return im;
  const size=Math.ceil(96*scale),canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const c=canvas.getContext('2d'),anchor=size/2;
  ALLY_EFFECT_FX.renderElementHit(c,{element,age:frame/30,x:anchor,y:anchor,scale,target,compact:true});
  im={canvas,anchor};feelHitCache.set(key,im);return im;
}
function drawFeelHits(camX,camY){
  if(PIXEL_ART_FX){
    const sc=feelArtScale();
    const serial=typeof _drawSerial!=='undefined'?_drawSerial:null;
    for(const f of FEEL.hits){
      const e=f.ent;
      /* **このフレームで絵を描いた場所**に付ける（本編が e._dwx/_dwy に控える）。
         座標から計算し直すと、跳ね・反動・画風の差し替えなど、絵の側だけの
         ずらしを1つでも取りこぼした所で「敵と違う所に出る」（報告が4回あった）。
         生きているのにこのフレームで描かれなかった相手（壁の向こう・暗がり・跡の層で
         まだ見えていない敵）には、当たりの絵も出さない——何も無い所に火花だけが出る。 */
      if(e&&serial!=null&&e._drawn!=null){
        if(e._drawn===serial&&Number.isFinite(e._dwx)&&Number.isFinite(e._dwy)){ f.x=e._dwx; f.y=e._dwy; f.seen=true; }
        else if(!e.dead) continue;
        else if(!f.seen) continue;                                   // 一度も見えなかった相手が倒れても出さない
      }else if(e&&!e.dead&&Number.isFinite(e.x)&&Number.isFinite(e.y)){   // 倒れたら最後の場所に残す
        const off=finiteXY(feelEntityOffset(e)),lift=(e.arch&&typeof hopLift==='function')?hopLift(e):0;
        f.x=e.x+off.x/TS;f.y=e.y+(off.y-lift)/TS;   // 反動・跳ねている高さは画面px（絵と同じだけずらす）
      }
      PIXEL_ART_FX.renderEffect(ctx,{id:'n_hit',age:f.age,x:f.x*TS-camX,y:f.y*TS-camY-TS*.1,scale:sc*(f.big||1),   // big：BREAK! の大きい当たり
      elem:f.element,target:f.target,seed:f.seed||0,layer:'air'});
    }
    return;
  }
  if(!ALLY_EFFECT_FX)return;
  const scale=clamp(TS/48,.65,1.5);
  for(const f of FEEL.hits){const im=feelHitImage(f.element,f.target,f.age,scale);
    ctx.drawImage(im.canvas,f.x*TS-camX-im.anchor,f.y*TS-camY-im.anchor);}
}
const feelProjectileCache=new Map();
function feelProjectileImage(kind,element,scale){
  const key=kind+'|'+element+'|'+scale.toFixed(2);let im=feelProjectileCache.get(key);
  if(im)return im;
  const age=kind==='bow'?.17:.19,head=kind==='bow'?90:88,pad=Math.ceil(18*scale);
  const canvas=document.createElement('canvas');canvas.width=Math.ceil((head+28)*scale+pad*2);
  canvas.height=Math.ceil(52*scale+pad*2);
  const c=canvas.getContext('2d'),anchorX=pad+head*scale,anchorY=canvas.height/2;
  ALLY_EFFECT_FX.render(c,{kind,age,x:pad,y:anchorY,angle:0,scale,hit:false,element,compact:true});
  im={canvas,anchorX,anchorY};feelProjectileCache.set(key,im);return im;
}
function drawFeelWeaponShot(f,camX,camY){
  if(PIXEL_ART_FX){
    const arrow=f.kind==='arrow';
    PIXEL_ART_FX.renderEffect(ctx,{id:'n_shot',kind:arrow?'arrow':'bolt',elem:feelElement(arrow?'pierce':'arcane',f.elem),age:FEEL.time,
      x:f.x*TS-camX,y:f.y*TS-camY,angle:Math.atan2(f.vy,f.vx),scale:feelArtScale(),layer:'air'});
    return;
  }
  if(!ALLY_EFFECT_FX)return;
  const kind=f.kind==='arrow'?'bow':'magicbolt',a=Math.atan2(f.vy,f.vx),scale=clamp(TS/42,.8,1.5);
  const element=feelElement(kind==='magicbolt'?'arcane':'pierce',f.elem),im=feelProjectileImage(kind,element,scale);
  ctx.save();ctx.translate(f.x*TS-camX,f.y*TS-camY);ctx.rotate(a);ctx.imageSmoothingEnabled=false;
  ctx.drawImage(im.canvas,-im.anchorX,-im.anchorY);ctx.restore();
}
function drawFeelMagic(f,camX,camY,col){
  const x=f.x*TS-camX,y=f.y*TS-camY,q=Math.max(2,Math.round(TS/16));
  const n=Math.hypot(f.vx,f.vy)||1,dx=f.vx/n,dy=f.vy/n;
  ctx.save();ctx.globalCompositeOperation='lighter';
  for(let i=8;i>=0;i--){
    const wave=Math.sin(FEEL.time*18-i*.8)*i*q*.13;
    const xx=x-dx*i*q*1.1-dy*wave,yy=y-dy*i*q*1.1+dx*wave;
    ctx.globalAlpha=(1-i/10)*.55;ctx.fillStyle=col;const s=q*(i<2?3:1.5);
    ctx.fillRect(Math.round(xx/q)*q-s/2,Math.round(yy/q)*q-s/2,s,s);
  }
  ctx.globalAlpha=1;ctx.fillStyle='#e7fff6';ctx.fillRect(Math.round(x)-q/2,Math.round(y)-q/2,q,q);ctx.restore();
}
function resetFeel(){
  FEEL.floor=W.fl; FEEL.particles=[]; FEEL.kick=0; FEEL.step=0; FEEL.dashCd=0;
  FEEL.motion=new WeakMap();FEEL.motes=[];FEEL.ripples=[];FEEL.hits=[];FEEL.weaponArts=[];FEEL.slow=0;FEEL.just=0;FEEL.boss=null;FEEL.skillZoom=null;FEEL.breakZoom=null;
  if(typeof feelReleaseHold==='function') feelReleaseHold();
  FEEL.lightX=P.dirx||1; FEEL.lightY=P.diry||0; P.dash=null;
}
function syncFeel(){ if(FEEL.floor!==W.fl) resetFeel(); }
function feelKick(strength,seconds){
  syncFeel(); FEEL.strength=Math.max(FEEL.strength*(FEEL.kick/FEEL.kickMax),strength);
  FEEL.kick=seconds; FEEL.kickMax=seconds;
}
function popPlayerDamage(damage,col,dot=false){
  pop(P.x,P.y-.4,damage,col);
  W.pops[W.pops.length-1].player=true;
  feelKick(dot?1:2.8,dot?.1:.2);
}
/* 毎フレーム filter で新しい配列を作るとゴミ集めが走るので、その場で詰め直す（中身の判定は同じ） */
function feelKeep(a,keep){let j=0;for(let i=0;i<a.length;i++){const v=a[i];if(keep(v))a[j++]=v;}a.length=j;return a;}
function updateFeel(dt){
  syncFeel(); FEEL.time+=dt; FEEL.kick=Math.max(0,FEEL.kick-dt);
  FEEL.dashCd=Math.max(0,FEEL.dashCd-dt); FEEL.stopGap=Math.max(0,(FEEL.stopGap||0)-dt);
  /* ダッシュの先行入力：まだ使えないうちのタップを少しだけ覚えておき、使えるようになった瞬間に出す */
  if(FEEL.dashBuf){FEEL.dashBuf.t-=dt; if(FEEL.dashBuf.t<=0)FEEL.dashBuf=null;
    else if(FEEL.dashCd<=0&&!P.dash){const b=FEEL.dashBuf;FEEL.dashBuf=null;tapDash(b.cx,b.cy);}}
  for(const e of new Set([P,...livingParty(),...(W.npc?[W.npc]:[]),...W.enemies])){
    const m=FEEL.motion.get(e);
    if(m){m.recoil=Math.max(0,m.recoil-dt);if(m.squashT>0)m.squashT=Math.max(0,m.squashT-dt);m.lunge=Math.max(0,(m.lunge||0)-dt);m.artLife=Math.max(0,(m.artLife||0)-dt);m.artAge=(m.artAge||0)+dt;}
  }
  FEEL.step=feelMotion(P).phase;
  let dx=P.moving?P.mvx:(P.dirx||1), dy=P.moving?P.mvy:(P.diry||0);
  if(P.dash){const n=Math.hypot(P.dash.x1-P.dash.x0,P.dash.y1-P.dash.y0)||1;dx=(P.dash.x1-P.dash.x0)/n;dy=(P.dash.y1-P.dash.y0)/n;}
  const blend=1-Math.exp(-dt*12);
  FEEL.lightX+=(dx-FEEL.lightX)*blend; FEEL.lightY+=(dy-FEEL.lightY)*blend;
  feelKeep(FEEL.particles,p=>{
    p.life-=dt; p.x+=p.vx*dt; p.y+=p.vy*dt; p.vy+=dt*1.5;
    p.vx*=Math.exp(-dt*2); return p.life>0;
  });
  feelKeep(FEEL.motes,p=>{
    if(p.ent&&!p.ent.dead&&Number.isFinite(p.ent.x)&&Number.isFinite(p.ent.y)){p.x+=p.ent.x-p.ex;p.y+=p.ent.y-p.ey;p.ex=p.ent.x;p.ey=p.ent.y;}
    p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vz-=dt*3;
    if(p.kind==='spark'){const d=Math.exp(-SPARK_DRAG*dt);p.vx*=d;p.vy*=d;}   // 火花は飛びながら減速する
    return p.life>0;});
  tickGraceTrail(dt);
  feelKeep(FEEL.ripples,r=>{r.age+=dt;return r.age<.85;});
  feelKeep(FEEL.hits,f=>{f.age+=dt;return f.age<.48;});
  feelKeep(FEEL.weaponArts,f=>{f.age+=dt;return f.age<f.max;});
  for(const d of W.drops)if(d.feelDrop)d.feelDrop.age=Math.min(1,d.feelDrop.age+dt);
}
function beginFeelWorld(){
  syncFeel(); ctx.save();
  if(FEEL_REDUCED.matches) return;
  if(FEEL.boss){
    const b=FEEL.boss,k=Math.sin(Math.PI*clamp(b.age/(b.dur||FEEL_TUNING.bossSeconds),0,1)),zoom=1+FEEL_TUNING.bossZoom*k;
    const x=innerWidth/2+clamp((b.x-P.x)*TS,-innerWidth*.28,innerWidth*.28);
    const y=innerHeight/2+clamp((b.y-P.y)*TS,-innerHeight*.28,innerHeight*.28);
    ctx.translate(x,y);ctx.scale(zoom,zoom);ctx.translate(-x,-y);
  }
  { const bk=feelBreakZoomK();
    if(bk>0){ const z=FEEL.breakZoom, zoom=1+BREAK_FX.zoom*bk;
      // 寄る中心は崩れたボス。主人公から遠いときは画面の内側に寄せる（FEEL.boss と同じ考え方）
      const x=innerWidth/2+clamp((z.x-P.x)*TS,-innerWidth*.28,innerWidth*.28);
      const y=innerHeight/2+clamp((z.y-P.y)*TS,-innerHeight*.28,innerHeight*.28);
      ctx.translate(x,y); ctx.scale(zoom,zoom); ctx.translate(-x,-y); } }
  { const zk=feelSkillZoomK();
    if(zk>0){ const zoom=1+FEEL.skillZoom.amt*zk, x=innerWidth/2, y=innerHeight/2;
      ctx.translate(x,y); ctx.scale(zoom,zoom); ctx.translate(-x,-y); } }
  const kick=FEEL.strength*FEEL.kick/FEEL.kickMax;
  // 移動時の画面揺れも止める。歩行のリズムはキャラの脚でのみ見せ、
  // 画面を揺らすのはクリティカルなどの衝撃演出に限る。
  ctx.translate(Math.sin(FEEL.time*83)*kick,
                Math.cos(FEEL.time*71)*kick);
}
function feelHeroOffset(){
  if(FEEL_REDUCED.matches) return {x:0,y:0};
  const k=FEEL.kick/FEEL.kickMax;
  const m=feelEntityOffset(P);
  return {x:m.x+Math.sin(FEEL.time*96)*k*2-P.dirx*P.swing*7,
          y:m.y+Math.cos(FEEL.time*86)*k-P.diry*P.swing*7};
}

/* 全キャラクター共通の16pxグリッド分割アニメーション。
   腰は固定し、待機では上半身、移動では左右の脚だけを1px動かす。実座標や当たり判定は一切触らない。 */
/* 足踏みのコマ番号。**必ず 0〜3 に落とす。**
   phase が NaN や Infinity だと ((floor(x)%4)+4)%4 も NaN になり、
   配列添字が NaN → pose が undefined → 呼び出し側が投げる。
   上流（updateFeel）でも phase を守っているが、添字を作る側でも締めておく——
   ここが素通しだと、新しい経路が1つ増えるたびに同じ事故が戻ってくる。 */
function feelWalkPhase(m){
  const v=Math.floor((m&&m.phase||0)/(Math.PI/2));
  return Number.isFinite(v) ? ((v%4)+4)%4 : 0;
}
function feelCharacterSpritePose(ent,blob=false){
  if(FEEL_REDUCED.matches) return {bodyY:0,upperY:0,leftLegY:0,rightLegY:0,moving:false};
  const m=feelMotion(ent),moving=m.speed>FEEL_TUNING.characterMoveThreshold;
  if(blob){
    const phase=feelWalkPhase(m);
    if(moving) return [{bodyY:1},{bodyY:0},{bodyY:-1},{bodyY:0}][phase];
    return {bodyY:Math.sin(FEEL.time*Math.PI*2/FEEL_TUNING.characterIdleSeconds+m.idlePhase)>.55?-1:1};
  }
  if(moving){
    // ドラクエ式の足踏み: 腰幅を変えず、左右の脚だけを1pxずつ上下させる。
    const phase=feelWalkPhase(m);
    return [{upperY:1,leftLegY:0,rightLegY:0},
      {upperY:0,leftLegY:-1,rightLegY:1},
      {upperY:1,leftLegY:0,rightLegY:0},
      {upperY:0,leftLegY:1,rightLegY:-1}][phase];
  }
  const breath=Math.sin(FEEL.time*Math.PI*2/FEEL_TUNING.characterIdleSeconds+m.idlePhase)>.55;
  return {upperY:breath?-1:1,leftLegY:0,rightLegY:0,moving:false};
}

/* 敵の表面照明。元絵・アニメの現在コマと同じグリッドに法線を作る。
   キャラを追加しても同じ入口を通る。視界・当たり判定・敵AIは変更しない。 */
const FEEL_ENEMY_SURFACE=window.FEEL_ENEMY_SURFACE={
  on:new URLSearchParams(location.search).get('surface')!=='off',
  ambient:.24,keyPower:3.2,maskMix:.35,normalStrength:190,
  maxFrames:256,maxPixels:360000,hz:15,
  stats:{builds:0,hits:0,shades:0,pixels:0,entries:0,ms:0}
};
const feelSurfaceFrames=new Map(),feelSurfaceStates=new WeakMap(),feelSurfaceImages=new WeakMap(),feelSurfaceShapes=new Map();
function feelEnemySurfaceOn(e){
  return FEEL_ENEMY_SURFACE.on&&!!window.AbyssSurfaceLight&&!!window.PixelArtLighterCore&&
    !!e&&e!==P&&!!e.arch&&!!e.fam&&e.hpNow===undefined;
}
function feelSurfaceEnvironment(e,x=e.x,y=e.y){
  const C=FEEL_ENEMY_SURFACE;
  let sample=null;
  if(window.CAVE&&CAVE.on&&typeof CAVE.surfaceLighting==='function'){
    sample=CAVE.surfaceLighting(x,y);
  }
  if(!sample){
    const range=Math.min(8,W.fl?.zone?.lightR||7),d=Math.hypot(x-P.x,y-P.y);
    const visible=typeof losClear!=='function'||losClear(P.x,P.y,x,y);
    sample={ambient:C.ambient,lights:visible&&d<range?[{kind:'hero',x:P.x,y:P.y,radius:range,power:C.keyPower*(1-d/range),z:.85,color:[255,230,195]}]:[]};
  }
  // Match the directional cone and close-range safety light of feelHeroLightImage.
  // Turning the lantern must change sprite lighting even when neither actor moves.
  const dx=x-P.x,dy=y-P.y,d=Math.hypot(dx,dy),length=Math.hypot(FEEL.lightX,FEEL.lightY)||1;
  const cosine=d>.001?(dx*FEEL.lightX+dy*FEEL.lightY)/(d*length):1;
  const cone=feelSmoothstep(.44,.84,cosine),safety=1-feelSmoothstep(12,32,d*16);
  const beam=Math.max(safety*.86+.12,cone);
  return {ambient:sample.ambient,lights:sample.lights.map(l=>l.kind==='hero'?{...l,power:l.power*beam}:l)};
}
function feelShadeEnemyFrame(e,id,face=1,options={}){
  if(!feelEnemySurfaceOn(e)||e.dead||e.hit>0||e.fallAnim)return id;
  if(typeof enemyLit==='function'&&enemyLit(e)!=='lit')return id;
  const begin=performance.now(),C=FEEL_ENEMY_SURFACE,stats=C.stats,w=id.width,h=id.height,src=id.data;
  let [x0,y0,x1,y1]=options.bounds||[0,0,w,h];
  x0=Math.max(0,Math.floor(x0));y0=Math.max(0,Math.floor(y0));x1=Math.min(w,Math.ceil(x1));y1=Math.min(h,Math.ceil(y1));
  if(!options.bounds){
    x0=w;y0=h;x1=y1=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(src[(y*w+x)*4+3]){x0=Math.min(x0,x);x1=Math.max(x1,x+1);y0=Math.min(y0,y);y1=Math.max(y1,y+1);}
  }
  const cw=x1-x0,ch=y1-y0;if(cw<=0||ch<=0)return id;
  let hash=2166136261,hash2=5381,emissionHash=0;
  const crop=new Uint8ClampedArray(cw*ch*4);
  for(let y=0;y<ch;y++){
    crop.set(src.subarray(((y+y0)*w+x0)*4,((y+y0)*w+x1)*4),y*cw*4);
    for(let x=0;x<cw;x++){
      const i=(y*cw+x)*4;const v=crop[i+3]?((crop[i]|crop[i+1]<<8|crop[i+2]<<16|crop[i+3]<<24)>>>0):0;
      hash=Math.imul(hash^v,16777619);hash2=(Math.imul(hash2,33)^v)>>>0;
      if(options.emissive?.[(y+y0)*w+x+x0])emissionHash=(Math.imul(emissionHash,33)^((y*cw+x)+1))>>>0;
    }
  }
  const key=C.normalStrength+','+cw+','+ch+','+(hash>>>0)+','+hash2;
  let entry=feelSurfaceFrames.get(key);
  if(entry){feelSurfaceFrames.delete(key);feelSurfaceFrames.set(key,entry);stats.hits++;}
  else{
    const prepared=AbyssSurfaceLight.generate(cw,ch,crop,{normalStrength:C.normalStrength});
    entry={key,prepared,pixels:cw*ch};feelSurfaceFrames.set(key,entry);stats.builds++;stats.pixels+=entry.pixels;
    while(feelSurfaceFrames.size>C.maxFrames||stats.pixels>C.maxPixels){const first=feelSurfaceFrames.keys().next().value;if(first===key)break;stats.pixels-=feelSurfaceFrames.get(first).pixels;feelSurfaceFrames.delete(first);}
    stats.entries=feelSurfaceFrames.size;
  }
  const tile=options.pixelTiles||1/16,anchor=options.anchor||[w/2,h/2],ax=anchor[0],ay=anchor[1];
  const wx=options.worldX??e.x,wy=options.worldY??e.y,env=feelSurfaceEnvironment(e,wx,wy);
  const lights=env.lights.map(l=>({x:ax+(l.x-wx)/tile*face-x0,y:ay+(l.y-wy)/tile-y0,
    z:l.z/tile,radius:l.radius/tile,power:l.power,color:l.color}));
  const lightKey=lights.map(l=>[Math.round(l.x/2),Math.round(l.y/2),Math.round(l.power*10),Math.round(l.radius),l.color.join(',')].join('/')).join('|');
  const signature=[key,x0,y0,w,h,face,emissionHash,env.ambient,lightKey].join(';');
  let state=feelSurfaceStates.get(e);
  if(!state){state={};feelSurfaceStates.set(e,state);}
  // Current artwork is checked every draw. Only an unchanged pose/light sample is reused.
  if(state.signature===signature&&begin-state.at<1000/C.hz)return state.frame;
  if(!state.frame||state.frame.width!==w||state.frame.height!==h)state.frame=new ImageData(w,h);
  state.frame.data.set(src);
  const lit=AbyssSurfaceLight.shade(entry.prepared,{ambient:env.ambient,steps:6,maskMix:C.maskMix,lights});
  const emission=options.emissive;
  for(let y=0;y<ch;y++)for(let x=0;x<cw;x++){
    const si=(y*cw+x)*4,di=((y+y0)*w+x+x0)*4;
    if(!src[di+3]||(emission&&emission[(y+y0)*w+x+x0]))continue;
    state.frame.data[di]=lit[si];state.frame.data[di+1]=lit[si+1];state.frame.data[di+2]=lit[si+2];
  }
  state.signature=signature;state.at=begin;stats.shades++;stats.ms=performance.now()-begin;
  return state.frame;
}
function feelSurfaceSprite(im,e,size,face){
  if(!feelEnemySurfaceOn(e)||e.dead||e.hit>0||e.fallAnim)return im;
  if(typeof glowFoe==='function'&&glowFoe(e))return im;
  let source=feelSurfaceImages.get(im);
  if(!source){
    const w=im.naturalWidth||im.width,h=im.naturalHeight||im.height;if(!w||!h)return im;
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const c=canvas.getContext('2d',{willReadFrequently:true});c.drawImage(im,0,0);
    source=c.getImageData(0,0,w,h);feelSurfaceImages.set(im,source);
  }
  const frame=feelShadeEnemyFrame(e,source,face,{pixelTiles:size/TS/source.width});
  const state=feelSurfaceStates.get(e);if(!state)return im;
  if(!state.canvas||state.canvas.width!==frame.width||state.canvas.height!==frame.height){state.canvas=document.createElement('canvas');state.canvas.width=frame.width;state.canvas.height=frame.height;}
  state.canvas.getContext('2d').putImageData(frame,0,0);return state.canvas;
}
function drawFeelEnemyShape(e,x,y,r){
  if(!feelEnemySurfaceOn(e)||e.hit>0||e.dead)return false;
  const n=40,ratio=n/2.6,outline=e.boss?3.5:2,color=e.col||e.arch.col;
  const key=[e.arch.id,color,outline,Math.round(r)].join('|');let image=feelSurfaceShapes.get(key);
  if(!image){
    image=document.createElement('canvas');image.width=image.height=n;const original=ctx;ctx=image.getContext('2d');
    try{ctx.fillStyle=color;ctx.strokeStyle='rgba(0,0,0,.55)';ctx.lineWidth=outline*ratio/r;shape(e.arch.id,n/2,n/2,ratio);ctx.fill();ctx.stroke();}finally{ctx=original;}
    feelSurfaceShapes.set(key,image);if(feelSurfaceShapes.size>64)feelSurfaceShapes.delete(feelSurfaceShapes.keys().next().value);
  }
  const shaded=feelSurfaceSprite(image,e,n*r/ratio,1),size=n*r/ratio;
  ctx.save();ctx.imageSmoothingEnabled=false;ctx.drawImage(shaded,x-size/2,y-size/2,size,size);ctx.restore();return true;
}
const SQUASH_SEC=.14;
function feelSquashK(ent){
  const m=ent&&FEEL.motion.get(ent); if(!m||!(m.squash>0)) return 0;
  const p=1-(m.squashT||0)/SQUASH_SEC;            // 0→1
  if(p<0||p>=1) return 0;
  return m.squash*Math.cos(p*Math.PI*1.5)*(1-p);  // つぶれ→少し伸び返し→戻る
}
function drawFeelSpriteImage(im,x,y,size,ent,dx,dy,alpha=1,scale=1,rot=0,blob=false){
  if(!im) return false;
  if(Math.abs(dx||0)>Math.abs(dy||0)+.02) ent._artFace=dx<0?-1:1;
  const face=ent._artFace||1,n=Math.max(2,Math.round(size));
  im=feelSurfaceSprite(im,ent,n,face);
  // Death, falling and reduced-motion stay on the uncut source frame.
  if(ent?.dead||ent?.fallAnim||FEEL_REDUCED.matches){
    ctx.save();ctx.imageSmoothingEnabled=false;ctx.globalAlpha*=alpha;
    ctx.translate(Math.round(x),Math.round(y));if(rot)ctx.rotate(rot);ctx.scale(face*scale,scale);
    ctx.drawImage(im,-Math.round(n/2),-Math.round(n/2),n,n);
    ctx.restore();
    return true;
  }
  const pose=feelCharacterSpritePose(ent,blob);
  const sw=im.naturalWidth||im.width,sh=im.naturalHeight||im.height,unitY=sh/16,hipY=9*unitY,legY=11*unitY;
  const coreL=Math.round(sw*4/16),coreM=Math.round(sw*8/16),coreR=Math.round(sw*12/16);
  // Movement remains on the sprite's logical grid even when the viewport resizes.
  const pixel=Math.max(1,Math.round(n/16)),ox=-Math.round(n/2),oy=-Math.round(n/2);
  const hipH=Math.round((legY-hipY)/sh*n),upperH=Math.round((hipY+unitY)/sh*n),legH=Math.round((sh-legY)/sh*n);
  const hipTop=oy+Math.round(hipY/sh*n),legTop=oy+Math.round(legY/sh*n);
  const x4=ox+Math.round(n*4/16),x8=ox+Math.round(n*8/16),x12=ox+Math.round(n*12/16),x16=ox+n;
  ctx.save();ctx.imageSmoothingEnabled=false;ctx.globalAlpha*=alpha;
  ctx.translate(Math.round(x),Math.round(y));if(rot)ctx.rotate(rot);
  /* 被弾のスクワッシュ：足元を支点に横へ広げ縦に縮め、0.14秒でばねのように戻す（体積はおおよそ保つ） */
  const sq=feelSquashK(ent);
  if(sq){ctx.translate(0,Math.round(n/2*scale*sq));ctx.scale(face*scale*(1+sq),scale*(1-sq));}
  else ctx.scale(face*scale,scale);
  if(blob){
    ctx.drawImage(im,0,0,sw,sh,ox,oy+(pose.bodyY||0)*pixel,n,n);
    ctx.restore();
    return true;
  }
  /* 外側4ドットは杖・剣・弓・腕の固定レイヤー。
     足を動かすために下半分を丸ごと切ると縦長の武器まで裂けるため、
     中央の左右4ドットだけを脚として動かす。 */
  const upperTop=oy+pose.upperY*pixel;
  ctx.drawImage(im,0,0,coreL,sh,ox,upperTop,x4-ox,n);
  ctx.drawImage(im,coreR,0,sw-coreR,sh,x12,upperTop,x16-x12,n);
  ctx.drawImage(im,coreL,0,coreR-coreL,hipY+unitY,x4,upperTop,x12-x4,upperH);
  // The fixed belt overlaps the torso by one row, so the idle inhale never opens a seam.
  ctx.drawImage(im,coreL,hipY,coreR-coreL,legY-hipY,x4,hipTop,x12-x4,hipH);
  /* 踏み出す側の脚は、切り出しを**1行ぶん上（腰の最下行）から**取る。
     脚は legY から下を切って pose.legY ドットぶん下へずらして描くので、
     下げた側はちょうど1ドット、腰との間に背景が覗いていた
     （ユーザー報告「歩行モーションで足と体の間に隙間ができているキャラがいる」）。
     1行ぶん上から取って同じだけ上へ伸ばして置けば、上端は腰に貼り付いたまま、
     足先だけが1ドット下がる＝踏み出して見える。
     脚を上げる側（legY<0）は元から重なるので、そのままにする——
     こちらにも足すと、腰の最下行が2ドット上に重なって腰が滲む。 */
  const legPiece=(sx0,sx1,dx0,dx1,legPose)=>{
    const pad=legPose>0?1:0, srcTop=legY-pad*unitY, srcH=sh-srcTop;
    ctx.drawImage(im,sx0,srcTop,sx1-sx0,srcH,dx0,legTop-pad*pixel+legPose*pixel,dx1-dx0,legH+pad*pixel);
  };
  legPiece(coreL,coreM,x4,x8,pose.leftLegY);
  legPiece(coreM,coreR,x8,x12,pose.rightLegY);
  ctx.restore();
  return true;
}
function drawFeelCharacterSprite(id,x,y,size,ent,dx,dy,alpha=1,scale=1,rot=0){
  const im=CharacterArt.image(id);
  return drawFeelSpriteImage(im,x,y,size,ent,dx,dy,alpha,scale,rot,false);
}

// Short tap = dash. A drag keeps the existing movement stick; HUD taps stay UI taps.
// Collision checks include the character radius and stop before pits, in small steps.
const DASH_BUFFER_SEC=.15;   // 使えるようになる 0.15 秒前までのタップは覚えておく
function tapDash(cx,cy){
  syncFeel();
  if(S.screen==='game'&&S.run&&(P.dash||FEEL.dashCd>0)&&FEEL.dashCd<=DASH_BUFFER_SEC){FEEL.dashBuf={cx,cy,t:DASH_BUFFER_SEC};return false;}   // 覚えただけ。まだ出ていないので false
  if(S.screen!=='game'||!S.hero||!S.run||P.dash||FEEL.dashCd>0||frozenNow()||P.fallAnim||W.mine) return false;
  let dx=stickDx,dy=stickDy;
  if(keys.a||keys.arrowleft) dx=-1; if(keys.d||keys.arrowright) dx=1;
  if(keys.w||keys.arrowup) dy=-1; if(keys.s||keys.arrowdown) dy=1;
  if(Math.hypot(dx,dy)<.15){
    dx=cx-innerWidth/2;dy=cy-innerHeight/2;
    if(Math.hypot(dx,dy)<8){dx=P.dirx||1;dy=P.diry||0;}
  }
  const n=Math.hypot(dx,dy)||1; dx/=n;dy/=n;
  const r=P.r||.32;
  let gx=P.x,gy=P.y;
  for(let d=.08;d<=2.4;d+=.08){
    const x=P.x+dx*d,y=P.y+dy*d;
    if([[-r,-r],[r,-r],[-r,r],[r,r],[0,0]].some(([ox,oy])=>{
      const row=W.fl.g[Math.floor(y+oy)],t=row?.[Math.floor(x+ox)];
      return t===undefined||t===T.WALL||t===T.PIT;
    })) break;
    if(typeof vera2Blocked==='function'&&vera2Blocked(x,y)) break;   // ヴェラ第二形態の絵の中へは突っ込まない（抜けもしない）
    gx=x;gy=y;
  }
  if(Math.hypot(gx-P.x,gy-P.y)<.12) return false;
  P.dirx=dx;P.diry=dy;
  P.dash={x0:P.x,y0:P.y,x1:gx,y1:gy,t:0,max:.2,col:'#91dfcb',art:'s_dash'};
  feelPixelArt('s_dash',P.x,P.y,{angle:Math.atan2(dy,dx),range:Math.hypot(gx-P.x,gy-P.y)});
  FEEL.dashCd=.8; feelKick(1.5,.14);
  FEEL.just=FEEL_TUNING.justWindow;FEEL.justUsed=false;
  return true;
}
const feelPointers=new Map();
cv.addEventListener('pointerdown',e=>{
  if(S.screen!=='game'||e.button!==0) return;
  feelPointers.set(e.pointerId,{x:e.clientX,y:e.clientY,t:performance.now(),drag:false});
});
addEventListener('pointermove',e=>{
  const p=feelPointers.get(e.pointerId);
  if(p&&Math.hypot(e.clientX-p.x,e.clientY-p.y)>10) p.drag=true;
});
addEventListener('pointerup',e=>{
  const p=feelPointers.get(e.pointerId);feelPointers.delete(e.pointerId);
  if(p&&!p.drag&&performance.now()-p.t<300&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<=10) tapDash(e.clientX,e.clientY);
});
addEventListener('pointercancel',e=>feelPointers.delete(e.pointerId));
addEventListener('blur',()=>feelPointers.clear());
addEventListener('keydown',e=>{if(e.key.toLowerCase()==='x'&&!e.repeat) tapDash(innerWidth/2,innerHeight/2);});

// Render the existing effects at a shared coarse pixel resolution, preserving their timing.
const feelFxCanvas=document.createElement('canvas'),feelFxCtx=feelFxCanvas.getContext('2d');
let feelMainCtx=null;
/* この区間だけ ctx を裏キャンバスに差し替える。
   途中で例外が出ると差し替えたまま抜けるので、次のフレームで
   feelMainCtx に裏キャンバス自身が控えられ、**以後ずっと画面へ描かれなくなる**。
   （症状は「絵が止まる／キャラが出ない」だけで、例外もログも残らない）
   入口で必ず表のコンテキストへ戻してから控える。 */
function feelResetCtx(){ if(ctx===feelFxCtx&&feelMainCtx) ctx=feelMainCtx; }
/* 【2026-11-10 perf（Claude・最小差分）】演出を1つも描かなかったコマは、裏キャンバスを消す・画面へ転写する、の両方を省く。
   endPixelFx の drawImage は裏キャンバス全面（画面の1/4〜1/9）の転写で、これが周期的に220〜360msの停止として出ていた。
   戦闘が無いコマ（歩行中など）は演出がまったく無いのが普通なので、空の転写が毎フレーム走っていた。
   描いたかどうかは、裏の ctx の「描く命令」を包んで印を立てて知る（演出側のコードは1行も触らない）。
   印が立たなかったコマは裏が空のまま（前のコマが描いていなければ消す必要も無い）で、画面には何も足さない＝見た目は同じ。 */
let feelFxDirty=false, feelFxHadInk=false;
for(const m of ['fill','stroke','fillRect','strokeRect','fillText','strokeText','drawImage','putImageData']){
  if(typeof feelFxCtx[m]!=='function') continue;
  feelFxCtx[m]=function(){ feelFxDirty=true; return CanvasRenderingContext2D.prototype[m].apply(this,arguments); };   // 実行時に原型を引く（計測用に原型を差し替えるハーネスを妨げない）
}
function beginPixelFx(){
  feelResetCtx();
  const q=Math.max(2,Math.round(TS/16));
  const w=Math.ceil(innerWidth/q),h=Math.ceil(innerHeight/q);
  if(feelFxCanvas.width!==w||feelFxCanvas.height!==h){feelFxCanvas.width=w;feelFxCanvas.height=h;feelFxHadInk=false;}
  feelFxCtx.setTransform(1,0,0,1,0,0);
  if(feelFxHadInk) feelFxCtx.clearRect(0,0,w,h);        // 前のコマに描いた物が残っているときだけ消す
  feelFxDirty=false;
  feelFxCtx.save();feelFxCtx.scale(1/q,1/q);feelMainCtx=ctx;ctx=feelFxCtx;
}
function endPixelFx(){
  const q=Math.max(2,Math.round(TS/16));
  feelFxCtx.restore();ctx=feelMainCtx;
  feelFxHadInk=feelFxDirty;
  if(!feelFxDirty) return;                              // 何も描いていないコマは転写しない
  ctx.save();ctx.imageSmoothingEnabled=false;
  ctx.drawImage(feelFxCanvas,0,0,feelFxCanvas.width*q,feelFxCanvas.height*q);ctx.restore();
}

// Exact grid traversal: rays stop at the first wall face, never behind it.
function feelLightRay(ang,range){
  const dx=Math.cos(ang),dy=Math.sin(ang),f=W.fl;
  let x=Math.floor(P.x),y=Math.floor(P.y),dist=0;
  const sx=dx<0?-1:1,sy=dy<0?-1:1;
  const ddx=Math.abs(1/dx),ddy=Math.abs(1/dy);
  let tx=(dx<0?P.x-x:x+1-P.x)*ddx,ty=(dy<0?P.y-y:y+1-P.y)*ddy;
  for(let i=0;i<40;i++){
    if(tx<ty){dist=tx;tx+=ddx;x+=sx;}else{dist=ty;ty+=ddy;y+=sy;}
    if(dist>=range){dist=range;break;}
    if(!f.g[y]||f.g[y][x]===undefined||f.g[y][x]===T.WALL) break;
  }
  return {x:P.x+dx*dist,y:P.y+dy*dist};
}
const feelLightCanvas=document.createElement('canvas');
const feelLightCtx=feelLightCanvas.getContext('2d');
const FEEL_LIGHT_CASTERS=7;
const FEEL_REFERENCE_TILE=16;
const FEEL_REFERENCE_LIGHT_RADIUS=112;
const FEEL_LIGHT_ALPHA=.20;
const FEEL_PROJECTED_SHADOW_ALPHA=.80;
const FEEL_SHADOW_FADE_START=10;
const FEEL_SHADOW_MAX_BEHIND=32;
const feelActorOcclusionCache=new Map();
let feelHeroLightTexture=null;
function feelSmoothstep(a,b,v){const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);}
function feelHeroLightImage(){
  if(feelHeroLightTexture)return feelHeroLightTexture;
  const r=FEEL_REFERENCE_LIGHT_RADIUS,pad=2,c=document.createElement('canvas');c.width=c.height=r*2+pad*2+1;
  const cc=c.getContext('2d'),im=cc.createImageData(c.width,c.height),data=im.data,ax=r+pad,ay=r+pad;
  for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
    const dx=x-ax,dy=y-ay,d=Math.hypot(dx,dy);if(d>r)continue;
    const radial=clamp(1-d/r,0,1),falloff=radial*radial*(3-2*radial);
    const cone=d<.01?1:feelSmoothstep(.44,.84,dx/d);
    const safety=1-feelSmoothstep(12,32,d);
    const visibility=Math.max(safety*.86+.12,cone);
    const a=Math.round(255*falloff*visibility*FEEL_LIGHT_ALPHA);if(!a)continue;
    const i=(y*c.width+x)*4;data[i]=116;data[i+1]=198;data[i+2]=164;data[i+3]=a;
  }
  cc.putImageData(im,0,0);feelHeroLightTexture={canvas:c,ax,ay};return feelHeroLightTexture;
}
function feelLightCasters(camX,camY,rangePx){
  const found=[];
  const add=(e,radius,strength,size,lift=0)=>{
    if(!e||e.dead||e.hpNow!==undefined&&e.hpNow<=0)return;
    const motion=finiteXY(feelEntityOffset(e));
    // Use the same floor anchor as drawFeelGroundShadow. The projected shadow
    // now grows directly out of the compact contact shadow instead of the
    // actor's body centre.
    const x=e.x*TS-camX+motion.x;
    const y=e.y*TS-camY+motion.y-lift+size*.39;
    const dist=Math.hypot(x-innerWidth/2,y-innerHeight/2);
    if(dist>rangePx+radius||dist<radius*.8)return;
    found.push({x,y,radius,strength,dist});
  };
  for(const e of W.enemies){
    const R=(e.boss||e.looksBoss)?TS*e.r:TS*(e.intruder ? .54 : e.uniq ? .46 : e.elite ? .42 : .32);
    const size=mossSpriteKey(e)?R*2.6:CharacterArt.enemyKey(e)?(e.uniqueBoss===5?R*2.25:TS*(e.elite?1.12:1)):R*2;
    add(e,TS*(e.r||.32)*.82,e.boss?.72:.56,size,typeof hopLift==='function'?hopLift(e):0);
  }
  for(const a of S.hero.party||[]){
    const size=isDurantree(a)?TS*.30*2.6:TS;
    add(a,TS*.17,.56,size);
  }
  found.sort((a,b)=>a.dist-b.dist);
  return found.slice(0,FEEL_LIGHT_CASTERS);
}
function feelActorOcclusionImage(radius,strength){
  radius=Math.round(clamp(radius,3,13)*2)/2;
  const key=radius+'|'+strength,old=feelActorOcclusionCache.get(key);if(old)return old;
  const maxBehind=FEEL_SHADOW_MAX_BEHIND,maxPenumbra=radius*1.55,pad=3;
  const ax=Math.ceil(radius+pad),ay=Math.ceil(maxPenumbra+pad),w=ax+maxBehind+pad+1,h=ay*2+1;
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const cc=c.getContext('2d'),im=cc.createImageData(w,h),data=im.data;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const behind=x-ax,across=Math.abs(y-ay);
    if(behind<=radius*.08||behind>maxBehind)continue;
    const penumbra=radius*(.90+Math.min(behind/44,.62));
    const silhouette=1-feelSmoothstep(penumbra*.43,penumbra,across);
    const fade=1-feelSmoothstep(FEEL_SHADOW_FADE_START,FEEL_SHADOW_MAX_BEHIND,behind);
    const a=Math.round(255*silhouette*fade*strength*FEEL_PROJECTED_SHADOW_ALPHA);if(!a)continue;
    const i=(y*w+x)*4;data[i+3]=a;
  }
  cc.putImageData(im,0,0);const made={canvas:c,ax,ay};feelActorOcclusionCache.set(key,made);return made;
}
function feelCutActorLight(c,caster,sourceX,sourceY,rangePx,q=1){
  const dx=caster.x-sourceX,dy=caster.y-sourceY,dist=Math.hypot(dx,dy);
  if(!Number.isFinite(dist)||dist<caster.radius||dist>rangePx+caster.radius)return;
  const shadow=feelActorOcclusionImage(caster.radius/q,caster.strength??.56);
  c.save();c.translate(caster.x/q,caster.y/q);c.rotate(Math.atan2(dy,dx));
  c.globalCompositeOperation='destination-out';
  c.drawImage(shadow.canvas,-shadow.ax,-shadow.ay);
  c.restore();
}
function drawPlayerLightSmooth(camX,camY){
  const px=P.x*TS-camX,py=P.y*TS-camY;
  /* HOLLOWFLUX と同じ役割分担にする。
     - 低解像度ライトバッファを1枚だけ作る
     - 足元を保証する近距離全周光と、向いている方向の広い円錐光を合成
     - 壁はグリッド追跡で遮蔽
     - 近いキャラ最大7体を円形遮蔽物として、背後の光だけを減らす */
  const q=Math.max(1,TS/FEEL_REFERENCE_TILE),w=Math.ceil(innerWidth/q),h=Math.ceil(innerHeight/q);
  if(feelLightCanvas.width!==w||feelLightCanvas.height!==h){feelLightCanvas.width=w;feelLightCanvas.height=h;}
  const c=feelLightCtx;c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,w,h);
  const angle=Math.atan2(FEEL.lightY,FEEL.lightX);
  // The reference shader evaluates a 112 px radial falloff and its soft cone
  // per internal pixel. Cache that exact field, then rotate it with facing.
  const light=feelHeroLightImage(),rangeTiles=FEEL_REFERENCE_LIGHT_RADIUS/FEEL_REFERENCE_TILE;
  c.save();c.beginPath();c.moveTo(px/q,py/q);
  for(let i=0;i<=128;i++){
    const p=feelLightRay(i/128*Math.PI*2,rangeTiles);
    c.lineTo((p.x*TS-camX)/q,(p.y*TS-camY)/q);
  }
  c.closePath();c.clip();c.translate(px/q,py/q);c.rotate(angle);
  c.imageSmoothingEnabled=true;c.drawImage(light.canvas,-light.ax,-light.ay);c.restore();
  for(const caster of feelLightCasters(camX,camY,rangeTiles*TS))
    feelCutActorLight(c,caster,px,py,rangeTiles*TS,q);
  ctx.save();ctx.globalCompositeOperation='lighter';ctx.imageSmoothingEnabled=false;
  ctx.drawImage(feelLightCanvas,0,0,innerWidth/q,innerHeight/q,0,0,innerWidth,innerHeight);ctx.restore();
}


/* ---------- ランタンの光と暗がり（ドットの網） ----------
   参考：ユーザーが送ってくれた録画（ランタンの周りを数段の明るさに切り、段の境だけ 4×4 の網でつなぐ）。
   - 光の強さを主人公からの距離で決め、5段に切る。段の中はべた、段の境だけ網（Bayer 4×4）。網の1点＝絵の1ドット（TS/16）。
   - 光は壁で止まる（feelLightRay の128本）。向いている側へ少し長く、キャラの背後には影（feelLightCasters）。
   - 暗がりは画面の外周も含めてここで決める（旧いなめらかなビネットは使わない）。
   - キャラの周りは暗がりを抜く：主人公は広く完全に、仲間と敵は少し狭く弱く（ユーザー指定）。
   - 暗がりは UI より下：本編はキャラまで描いた所で drawFeelDarkness を呼び、そのあと名前・HP帯・予兆を描く。
   - 床のマス単位の明暗（lightR）は止め、明暗はこの網だけで出す。層の lightR は光の届く距離の倍率に使う。
   既定は旧い光（なめらか）＋旧いビネット＋四隅だけの網（drawFeelCornerNet）。?lantern=net でこの網に切り替わる。 */
const FEEL_LANTERN=window.FEEL_LANTERN={
  on:new URLSearchParams(location.search).get('lantern')==='net',   // ユーザー判断で既定は旧い光に戻した（画面がごちゃつく）。?lantern=net で網
  darkScale:.72,          // 暗がり全体の濃さ（ユーザー指定で薄め）
  wide:1.3,               // 暗がりの掛からない中央の広さ（ユーザー指定で3割広く）
  dark:[.94,.74,.52,.30,.10,0],        // 段ごとの暗がり（0＝一番暗い）
  light:[0,0,.03,.08,.15,.24],         // 段ごとのランタンの色（足し色）
  col:[116,198,164], darkCol:[2,5,9],
  guard:{hero:[1.35,1], ally:[.95,.86], enemy:[.62,.78]},   // [半径（マス）, 強さ]。敵は +0.25 マス、ボスは体の大きさ
  stats:{ms:0}
};
function feelLanternOn(){return FEEL_LANTERN.on&&!!(W&&W.fl);}
const FEEL_BAYER4=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5].map(v=>(v+.5)/16);
const feelLantern={light:document.createElement('canvas'),dark:document.createElement('canvas'),bw:0,bh:0,q:1,
  li:null,di:null,l32:null,d32:null,guard:null,node:null,rays:new Float32Array(129)};
feelLantern.lc=feelLantern.light.getContext('2d');feelLantern.dc=feelLantern.dark.getContext('2d');
function feelLanternResize(bw,bh){
  const L=feelLantern;if(L.bw===bw&&L.bh===bh)return;
  L.bw=bw;L.bh=bh;L.light.width=L.dark.width=bw;L.light.height=L.dark.height=bh;
  L.li=L.lc.createImageData(bw,bh);L.di=L.dc.createImageData(bw,bh);
  L.l32=new Uint32Array(L.li.data.buffer);L.d32=new Uint32Array(L.di.data.buffer);
  L.guard=new Float32Array(bw*bh);
  L.gw=Math.ceil(bw/4)+2;L.gh=Math.ceil(bh/4)+2;L.node=new Float32Array(L.gw*L.gh);
}
function feelRGBA(c,a){return ((Math.round(a*255)&255)<<24|c[2]<<16|c[1]<<8|c[0])>>>0;}
function drawPlayerLight(camX,camY){
  if(!feelLanternOn())return drawPlayerLightSmooth(camX,camY);
  const t0=performance.now(),L=feelLantern,C=FEEL_LANTERN,iw=innerWidth,ih=innerHeight;
  const q=Math.max(1,TS/FEEL_REFERENCE_TILE),bw=Math.ceil(iw/q)+1,bh=Math.ceil(ih/q)+1;L.q=q;
  feelLanternResize(bw,bh);
  const px=P.x*TS-camX,py=P.y*TS-camY,Z=(W.fl.zone||ZONES[0]);
  const reach=C.wide*clamp((Z.lightR||14)/14,.8,3);
  const flick=FEEL_REDUCED.matches?1:1+.035*Math.sin(FEEL.time*8.3)+.02*Math.sin(FEEL.time*21.7);
  const fa=Math.atan2(FEEL.lightY,FEEL.lightX),fcx=Math.cos(fa),fcy=Math.sin(fa);
  const rays=L.rays;
  for(let i=0;i<=128;i++){const p=feelLightRay(i/128*Math.PI*2,14);rays[i]=Math.hypot(p.x-P.x,p.y-P.y);}
  const casters=feelLightCasters(camX,camY,9*TS);
  // 光の強さは4ドットおきの格子で計算し、間は直線でつなぐ（網は1ドットごと）
  const gw=L.gw,gh=L.gh,node=L.node,cell=4*q;
  for(let gy=0;gy<gh;gy++){const sy=gy*cell,dy=(sy-py)/TS,ny=(sy/ih-.5)*2;
    for(let gx=0;gx<gw;gx++){const sx=gx*cell,dx=(sx-px)/TS,d=Math.hypot(dx,dy);
      let a=Math.atan2(dy,dx);if(a<0)a+=Math.PI*2;
      const f=a/(Math.PI*2)*128,i0=Math.floor(f),rd=rays[i0]+(rays[i0+1]-rays[i0])*(f-i0);
      const cone=d<.01?1:feelSmoothstep(-.2,.9,(dx*fcx+dy*fcy)/d);
      const nx=(sx/iw-.5)*2,vig=feelSmoothstep(.5*C.wide,1.4+.5*(C.wide-1),Math.hypot(nx,ny*.9));
      let v=clamp(1-(d/reach-1.6)/(8.4*flick*(.8+.3*cone)),0,1)*(1-vig*.85);
      if(d>rd+.45)v*=.35;                                   // 壁の向こう
      // キャラの背後の影（光は主人公から出ている）
      if(v>0&&casters.length){const ax=sx-px,ay=sy-py;
        for(const c of casters){const cx=c.x-px,cy=c.y-py,cl=Math.hypot(cx,cy)||1,ux=cx/cl,uy=cy/cl;
          const behind=(ax*ux+ay*uy-cl)/q;if(behind<=c.radius/q*.08||behind>FEEL_SHADOW_MAX_BEHIND)continue;
          const across=Math.abs(ax*uy-ay*ux)/q,r=c.radius/q,pen=r*(.9+Math.min(behind/44,.62));
          const sh=(1-feelSmoothstep(pen*.43,pen,across))*(1-feelSmoothstep(FEEL_SHADOW_FADE_START,FEEL_SHADOW_MAX_BEHIND,behind))*(c.strength??.56)*.8;
          v*=1-sh;}}
      node[gy*gw+gx]=v;}}
  // キャラの周りは暗がりを抜く
  const guard=L.guard;guard.fill(0);
  const stamp=(e,rT,str,lift=0)=>{
    if(!e||e.dead)return;const m=finiteXY(feelEntityOffset(e));
    const cx=e.x*TS-camX+m.x,cy=e.y*TS-camY+m.y-lift-TS*.18,R=rT*TS;
    const i0=Math.max(0,Math.floor((cx-R)/q)),i1=Math.min(bw-1,Math.ceil((cx+R)/q));
    const j0=Math.max(0,Math.floor((cy-R)/q)),j1=Math.min(bh-1,Math.ceil((cy+R)/q));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const dd=Math.hypot((i+.5)*q-cx,((j+.5)*q-cy)*1.1)/R,g=str*(1-feelSmoothstep(.55,1,dd)),k=j*bw+i;
      if(g>guard[k])guard[k]=g;}
  };
  stamp(P,C.guard.hero[0],C.guard.hero[1]);
  for(const a of (S.hero.party||[]))if(!a.dead&&!a.fallen)stamp(a,C.guard.ally[0],C.guard.ally[1]);
  if(W.npc)stamp(W.npc,C.guard.ally[0],C.guard.ally[1]);
  for(const e of W.enemies)if(tileSeen(e.x,e.y))stamp(e,(e.boss?e.r*1.25:C.guard.enemy[0])+.25,C.guard.enemy[1],typeof hopLift==='function'?hopLift(e):0);
  // 1ドットずつ段に切って網を掛ける
  const LC=C.light.map(a=>a>0?feelRGBA(C.col,a):0),DC=C.dark.map(a=>a>0?feelRGBA(C.darkCol,a*C.darkScale):0);
  const DOT=feelRGBA(C.darkCol,Math.max(0,C.dark[0]-.22)*C.darkScale);   // 闇の中の薄い点の格子
  const l32=L.l32,d32=L.d32;
  for(let j=0;j<bh;j++){const gy=Math.floor(j/4),fy=(j-gy*4)/4,row=j*bw,br=(j&3)*4;
    for(let i=0;i<bw;i++){const gx=i>>2,fx=(i&3)/4,n=gy*gw+gx;
      const v=(node[n]*(1-fx)+node[n+1]*fx)*(1-fy)+(node[n+gw]*(1-fx)+node[n+gw+1]*fx)*fy;
      const b=FEEL_BAYER4[br+(i&3)],k=row+i;
      const lv=Math.min(5,Math.floor(v*5+b));l32[k]=LC[lv];
      const g=guard[k],vd=g>v?g:v,ld=Math.min(5,Math.floor(vd*5+b));
      d32[k]=(ld===0&&!(i&1)&&!(j&1))?DOT:DC[ld];}}
  L.lc.putImageData(L.li,0,0);L.dc.putImageData(L.di,0,0);
  ctx.save();ctx.globalCompositeOperation='lighter';ctx.imageSmoothingEnabled=false;
  ctx.drawImage(L.light,0,0,bw*q,bh*q);ctx.restore();
  C.stats.ms=performance.now()-t0;
}
/* 暗がり。本編がキャラまで描いた所で呼ぶ（このあとに名前・HP帯・予兆を描くので、UIは暗がりの上に出る） */
function drawFeelDarkness(){
  if(!feelLanternOn()||!feelLantern.bw)return;
  const L=feelLantern;ctx.save();ctx.imageSmoothingEnabled=false;ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
  ctx.drawImage(L.dark,0,0,L.bw*L.q,L.bh*L.q);ctx.restore();
}


/* ---------- 部屋の隅の地霧・漂う埃・虫 ----------
   ユーザー指定：マップに舞う粒を「大気中の埃や虫」に、部屋の隅には地霧のような薄いもや。霧は「なめらか」の案（網掛けにしない）。
   - 地霧：床1マスごとに四方の壁の近さを数え、直交する二方が近い所（角）だけ濃くする。壁沿いは薄く、通路と部屋の真ん中はほぼ0。
     それを1ドット（TS/16）ごとに補間し、横に長くゆっくり流れる雲の模様を掛ける。濃さは0.04刻み（網は掛けない）。
     床の層（キャラより下・ランタンの暗がりより下）に描くので、暗がりの網で自然に暗くなる。
     計算は3フレームに1回、画面より少し広い範囲を床に貼り付けた座標で作っておき、その間はずらして貼るだけ。
   - 埃：1ドットの粒。床と一緒に動く（画面に貼り付かない）。ランタンの明かりの中の粒だけが光を拾って白く、ときどき瞬く。
   - 虫：部屋ごとに霧の一番濃い角に羽虫の群れ（6匹、ちらちら動く）。主人公の明かりの縁を回る蛾が1匹。
   ?ambient=old で旧い粒（層ごとの四角い粒）に戻せる。 */
const FEEL_AMBIENT=window.FEEL_AMBIENT={on:new URLSearchParams(location.search).get('ambient')!=='old',
  mistMax:.38, motes:70, stats:{ms:0}};
const FEEL_MIST_COL={stone:[176,190,214],sump:[150,200,210],root:[190,205,160],ruin:[210,196,168],furnace:[200,150,120],pale:[220,220,235]};
const FEEL_AIR_COL={stone:'#dfe6f2',sump:'#cfeef5',root:'#e6f0c8',ruin:'#f0e4c8',furnace:'#ffd9a8',pale:'#ffffff'};
function feelAmbHash(x,y,s){let h=(x*374761393+y*668265263+s*1442695041)|0;h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;}
function feelVNoise(x,y,s){
  const xi=Math.floor(x),yi=Math.floor(y);let fx=x-xi,fy=y-yi;fx=fx*fx*(3-2*fx);fy=fy*fy*(3-2*fy);
  const a=feelAmbHash(xi,yi,s),b=feelAmbHash(xi+1,yi,s),c=feelAmbHash(xi,yi+1,s),d=feelAmbHash(xi+1,yi+1,s);
  return a+(b-a)*fx+(c-a)*fy+(a-b-c+d)*fx*fy;
}
const feelMist={fl:null,F:null,W:0,H:0,cv:document.createElement('canvas'),bw:0,bh:0,ax:0,ay:0,frame:0,img:null,u32:null,swarms:[]};
feelMist.cx=feelMist.cv.getContext('2d');
function feelMistField(f){
  const Wd=f.W,Hd=f.H,g=f.g,wall=(x,y)=>x<0||y<0||x>=Wd||y>=Hd||g[y][x]===T.WALL;
  const reach=(x,y,dx,dy)=>{for(let k=1;k<=3;k++)if(wall(x+dx*k,y+dy*k))return clamp(1-(k-1)/1.7,0,1);return 0;};
  const raw=new Float32Array(Wd*Hd),F=new Float32Array(Wd*Hd);
  for(let y=0;y<Hd;y++)for(let x=0;x<Wd;x++){if(wall(x,y))continue;
    const n=reach(x,y,0,-1),so=reach(x,y,0,1),e=reach(x,y,1,0),w=reach(x,y,-1,0);
    raw[y*Wd+x]=Math.max(Math.max(Math.min(n,w),Math.min(n,e),Math.min(so,w),Math.min(so,e)),.22*Math.max(n,so,e,w));}
  for(let y=0;y<Hd;y++)for(let x=0;x<Wd;x++){
    let m=0,sum=0,cnt=0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy;if(wall(xx,yy))continue;const v=raw[yy*Wd+xx];if(v>m)m=v;sum+=v;cnt++;}
    F[y*Wd+x]=wall(x,y)?m*.9:(cnt?sum/cnt:0);}
  // 羽虫：部屋ごとに一番濃い角（6割の部屋だけ）
  const sw=[];
  for(const r of (f.rooms||[])){let best=null,bv=.4;
    for(let y=r.y;y<r.y+r.h;y++)for(let x=r.x;x<r.x+r.w;x++){const v=F[y*Wd+x];if(!wall(x,y)&&v>bv){bv=v;best={x:x+.5,y:y+.5};}}
    if(best&&feelAmbHash(best.x|0,best.y|0,31)<.6)sw.push(best);}
  Object.assign(feelMist,{fl:f,F,W:Wd,H:Hd,swarms:sw});
}
function feelMistAt(wx,wy){
  const M=feelMist,x=wx-.5,y=wy-.5,xi=Math.floor(x),yi=Math.floor(y),fx=x-xi,fy=y-yi;
  const g=(xx,yy)=>(xx<0||yy<0||xx>=M.W||yy>=M.H)?0:M.F[yy*M.W+xx];
  const a=g(xi,yi),b=g(xi+1,yi),c=g(xi,yi+1),d=g(xi+1,yi+1);
  return a+(b-a)*fx+(c-a)*fy+(a-b-c+d)*fx*fy;
}
function drawFeelMist(camX,camY){
  const f=W.fl;if(!FEEL_AMBIENT.on||!f)return;
  const M=feelMist,t0=performance.now();if(M.fl!==f)feelMistField(f);
  const q=TS/FEEL_REFERENCE_TILE,PAD=8,bw=Math.ceil(innerWidth/q)+PAD*2+2,bh=Math.ceil(innerHeight/q)+PAD*2+2;
  const cax=Math.floor(camX/q),cay=Math.floor(camY/q);
  const stale=M.bw!==bw||M.bh!==bh||M.q!==q||Math.abs(cax-PAD-M.ax)>PAD-1||Math.abs(cay-PAD-M.ay)>PAD-1||(M.frame++%3)===0||M.drawnFl!==f;
  if(stale){
    if(M.bw!==bw||M.bh!==bh){M.cv.width=bw;M.cv.height=bh;M.bw=bw;M.bh=bh;M.img=M.cx.createImageData(bw,bh);M.u32=new Uint32Array(M.img.data.buffer);}
    M.q=q;M.ax=cax-PAD;M.ay=cay-PAD;M.drawnFl=f;
    const u=M.u32;u.fill(0);
    const Z=f.zone||ZONES[0],col=FEEL_MIST_COL[Z.id]||FEEL_MIST_COL.stone,rgb=col[2]<<16|col[1]<<8|col[0];
    const t=FEEL.time,A=FEEL_AMBIENT.mistMax,k=q/TS,seen=W.seen;
    for(let j=0;j<bh;j++){const wy=(M.ay+j+.5)*k,ty=Math.floor(wy);if(ty<0||ty>=f.H)continue;const grow=f.g[ty],srow=seen[ty];
      for(let i=0;i<bw;i++){const wx=(M.ax+i+.5)*k,tx=Math.floor(wx);
        if(tx<0||tx>=f.W||grow[tx]===T.WALL||!(srow&&srow[tx]))continue;
        const base=feelMistAt(wx,wy);if(base<=.02)continue;
        const n=.65*feelVNoise(wx*.38+t*.10,wy*.95+t*.02,7)+.35*feelVNoise(wx*1.1-t*.16,wy*2.2,9);
        const a=Math.round(clamp(base*1.3-.18+(n-.5)*1.1,0,1)*A/.04)*.04;if(a<=0)continue;
        u[j*bw+i]=((Math.round(a*255)&255)<<24|rgb)>>>0;}}
    M.cx.putImageData(M.img,0,0);
  }
  ctx.save();ctx.imageSmoothingEnabled=false;ctx.drawImage(M.cv,M.ax*q-camX,M.ay*q-camY,M.bw*q,M.bh*q);ctx.restore();
  FEEL_AMBIENT.stats.ms=performance.now()-t0;
}
const feelMotes=[];
/* 蛾の出入り。ユーザー指定：「常についてくるとナビキャラに見えたり意図を感じる」ので稀に現れるくらい。
   「画面端から飛んでくると目立つ」ので、主人公の近くでふっと現れて（フェードイン）、明かりの縁を回り、近くでふっと消える（フェードアウト）。
   待つ（最初は25〜50秒、以後45〜110秒）→ 近くに現れる（1.2秒）→ 回る（4〜7秒）→ 消える（1.2秒）。
   位置は主人公からのずれ（マス）と不透明度 a を返す。いない間は null。 */
const FEEL_MOTH=window.FEEL_MOTH={first:[25,50],every:[45,110],inT:1.2,orbit:[4,7],outT:1.2};
const feelMoth=window.feelMoth={state:'wait',t:0,wait:null,a0:0,dir:1,orbitT:0,outA:0};
function feelMothStep(dt){
  const M=feelMoth,C=FEEL_MOTH,rnd=(a,b)=>a+Math.random()*(b-a);
  if(M.wait==null)M.wait=rnd(C.first[0],C.first[1]);
  M.t+=dt;
  const orbitPos=(a,tt,rMul=1)=>{const r=(1.25+.2*Math.sin(tt*1.9))*rMul;return {x:Math.cos(a)*r+Math.sin(tt*7.3)*.12,y:Math.sin(a)*r*.6+Math.sin(tt*5.1)*.12};};
  if(M.state==='wait'){
    if(M.t<M.wait)return null;
    M.state='in';M.t=0;M.a0=Math.random()*Math.PI*2;M.dir=Math.random()<.5?-1:1;M.orbitT=rnd(C.orbit[0],C.orbit[1]);
  }
  if(M.state==='in'){                       // 少し外側（1.5倍の半径）から回りながら寄せ、薄い所から濃くする
    const k=Math.min(1,M.t/C.inT),e=k*k*(3-2*k),a=M.a0+M.dir*(M.t-C.inT)*1.1;
    const p=orbitPos(a,M.t-C.inT,1.5-.5*e);p.a=e;
    if(k>=1){M.state='orbit';M.t=0;}
    return p;
  }
  if(M.state==='orbit'){
    const a=M.a0+M.dir*M.t*1.1,p=orbitPos(a,M.t);p.a=1;
    if(M.t>=M.orbitT){M.state='out';M.orbitT=M.t;M.t=0;M.outA=a;}
    return p;
  }
  if(M.state==='out'){                      // 回りながら少し外へ離れつつ薄くなって消える
    const k=Math.min(1,M.t/C.outT),e=k*k*(3-2*k),a=M.outA+M.dir*M.t*1.1;
    if(k>=1){M.state='wait';M.t=0;M.wait=rnd(C.every[0],C.every[1]);return null;}
    const p=orbitPos(a,M.orbitT+M.t,1+.5*e);p.a=1-e;return p;
  }
  return null;
}
function drawFeelAir(Z,dt){
  if(!FEEL_AMBIENT.on||!W.fl)return false;
  const f=W.fl,q=TS/FEEL_REFERENCE_TILE,t=FEEL.time,camX=P.x*TS-innerWidth/2,camY=P.y*TS-innerHeight/2;
  if(feelMist.fl!==f)feelMistField(f);
  if(feelMotes.length!==FEEL_AMBIENT.motes){feelMotes.length=0;for(let i=0;i<FEEL_AMBIENT.motes;i++)
    feelMotes.push({x:feelAmbHash(i,1,41),y:feelAmbHash(i,2,41),p:feelAmbHash(i,3,41)*6.28,s:.5+feelAmbHash(i,4,41),big:feelAmbHash(i,5,41)<.12});}
  const col=FEEL_AIR_COL[Z.id]||FEEL_AIR_COL.stone,Wd=innerWidth+40,Hd=innerHeight+40;
  const reach=5.5*((typeof FEEL_LANTERN!=='undefined'&&FEEL_LANTERN.on)?FEEL_LANTERN.wide:1);
  const hx=P.x*TS-camX,hy=P.y*TS-camY,lightAt=(x,y)=>clamp(1-Math.hypot(x-hx,(y-hy)*1.1)/TS/reach,0,1);
  const px=(x,y,c,a)=>{if(a<=0)return;ctx.globalAlpha=Math.min(1,a);ctx.fillStyle=c;ctx.fillRect(Math.round(x/q)*q,Math.round(y/q)*q,Math.ceil(q),Math.ceil(q));};
  ctx.save();
  for(const m of feelMotes){   // 埃（床と一緒に動く）
    const wx=m.x*Wd+t*TS*.10*m.s+Math.sin(t*.7+m.p)*TS*.25,wy=m.y*Hd+Math.sin(t*.5+m.p*2)*TS*.18+t*TS*.03*m.s;
    const sx=((wx-camX)%Wd+Wd)%Wd-20,sy=((wy-camY)%Hd+Hd)%Hd-20;
    const L=lightAt(sx,sy),tw=.5+.5*Math.sin(t*(1.3+m.s)+m.p*5),a=.10+.75*L*(.45+.55*tw);
    px(sx,sy,L>.35?col:'#8a93a6',a);if(m.big)px(sx+q,sy,col,a*.6);
    if(L>.55&&tw>.97){px(sx-q,sy,col,a*.5);px(sx+q,sy,col,a*.5);px(sx,sy-q,col,a*.5);px(sx,sy+q,col,a*.5);}
  }
  for(const s of feelMist.swarms){   // 羽虫の群れ
    if(!tileSeen(s.x,s.y))continue;
    const cx=s.x*TS-camX,cy=s.y*TS-camY-TS*.35;if(cx<-TS||cy<-TS||cx>innerWidth+TS||cy>innerHeight+TS)continue;
    for(let i=0;i<6;i++){
      const a1=1.7+feelAmbHash(i,1,s.x|0)*1.6,a2=2.3+feelAmbHash(i,2,s.y|0)*1.9,p=feelAmbHash(i,3,1)*6.28,fr=Math.floor(t*14);
      const x=cx+Math.sin(t*a1+p)*TS*.32+(feelAmbHash(i,fr,5)-.5)*q*2,y=cy+Math.sin(t*a2+p*1.3)*TS*.22+(feelAmbHash(i,fr,6)-.5)*q*2;
      const L=lightAt(x,y);px(x,y,L>.25?'#ece6cc':'#9aa2b4',.55+.45*L);}
  }
  // 蛾：常にはいない。ときどき主人公の近くにふっと現れ、明かりの縁を何周かして、ふっと消える
  const mp=feelMothStep(dt||0);
  if(mp){const x=hx+mp.x*TS,y=hy-TS*.5+mp.y*TS,open=Math.floor(t*18)%2===0,c='#efe3c0',A=mp.a==null?1:mp.a;
    px(x,y,c,.95*A);px(x,y+q,'#b9ad8e',.9*A);
    if(open){px(x-q,y,c,.85*A);px(x+q,y,c,.85*A);px(x-2*q,y-q,c,.7*A);px(x+2*q,y-q,c,.7*A);}else{px(x-q,y-q,c,.8*A);px(x+q,y-q,c,.8*A);}}
  ctx.restore();
  return true;
}

/* 接地影は光源方向へ回さない。長い影は drawPlayerLight の照明遮蔽で作り、
   キャラと道具自身には参照ゲーム同様の短い足元影だけを持たせる。 */
const feelGroundShadowCache=new Map();
function feelGroundShadowImage(width,half){
  const key=width+'|'+half,old=feelGroundShadowCache.get(key);if(old)return old;
  const rx=Math.max(3,width*.5),ry=Math.max(1.5,half);
  const margin=Math.max(4,Math.ceil(Math.max(rx,ry)*1.45));
  const w=Math.ceil(rx*2+margin*2),h=Math.ceil(ry*2+margin*2);
  const ax=Math.floor(w/2),ay=Math.floor(h/2),c=document.createElement('canvas');c.width=w;c.height=h;
  const cc=c.getContext('2d'),im=cc.createImageData(w,h),data=im.data;
  for(let iy=0;iy<h;iy++)for(let ix=0;ix<w;ix++){
    const x=ix-ax,y=iy-ay,d2=(x/rx)**2+(y/ry)**2;if(d2>3.5)continue;
    const a=Math.round(145*Math.exp(-d2*1.8));if(!a)continue;
    const i=(iy*w+ix)*4;data[i]=7;data[i+1]=9;data[i+2]=20;data[i+3]=a;
  }
  cc.putImageData(im,0,0);const made={canvas:c,ax,ay};feelGroundShadowCache.set(key,made);return made;
}

function drawFeelGroundShadow(x,y,size,scale=1,alpha=1,sourceX=innerWidth/2,sourceY=innerHeight/2){
  if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(size)||size<=0)return;
  const s=Math.max(2,size*scale),footX=Math.round(x),footY=Math.round(y+s*.39);
  const width=Math.max(5,Math.round(s*.52)),half=Math.max(1,Math.round(s*.065));
  const shadow=feelGroundShadowImage(width,half);
  ctx.save();ctx.globalAlpha*=clamp(alpha,0,1);ctx.imageSmoothingEnabled=true;
  ctx.drawImage(shadow.canvas,footX-shadow.ax,footY-shadow.ay);
  ctx.restore();
}

const feelWaterSample=document.createElement('canvas');feelWaterSample.width=feelWaterSample.height=32;
const feelWaterCtx=feelWaterSample.getContext('2d');
function drawLivingLiquid(hz,sx,sy,gx,gy,time){
  const q=TS/16,phase=FEEL_REDUCED.matches?0:FEEL.time;
  const light=clamp(1.3-Math.hypot(gx+.5-P.x,gy+.5-P.y)/W.fl.zone.lightR,.34,1);
  ctx.save();ctx.fillStyle=shade(hz.col,light*.8);ctx.globalAlpha=.85;ctx.fillRect(sx,sy,TS+1,TS+1);
  ctx.beginPath();ctx.rect(sx,sy,TS,TS);ctx.clip();
  // Continuous, world-space refraction bands, clipped to water rather than the banks.
  for(let row=0;row<16;row+=2){
    const wy=gy*16+row,warp=Math.sin(wy*.22+phase*1.7)*2+Math.sin(gx*.9+phase)*1.5;
    ctx.globalAlpha=.10;ctx.fillStyle=hz.edge;
    for(let col=-4;col<20;col+=7){
      const wx=gx*16+col;
      const bend=Math.sin(wx*.2+wy*.13+phase*1.2)*2;
      ctx.fillRect(sx+(col+warp)*q,sy+(row+bend)*q,q*4,q);
    }
  }
  ctx.globalAlpha=.6;
  if(W.fl.zone.id==='sump'&&feelHash(gx,gy,17)<.38)drawLivingDeco(W.fl.zone,sx,sy,light*.8,gx,gy,true);
  // All pools share a world-space flow; boundaries only appear at the actual bank.
  ctx.fillStyle=hz.edge;
  for(let j=2;j<16;j+=4){
    const wave=Math.sin((gy*16+j)*.24+phase*1.4+gx*.4);
    const x=((gx*7+j*3+Math.floor(phase*3+wave*2))%13+13)%13;
    ctx.globalAlpha=.16+.13*(wave+1)/2;
    ctx.fillRect(Math.round(sx+x*q),Math.round(sy+j*q),q*(2+(j%3)),Math.max(1,q));
    ctx.globalAlpha=.09;ctx.fillRect(Math.round(sx+(15-x)*q),Math.round(sy+(j+1)*q),q,q);
  }
  const wet=(x,y)=>W.haz.g[y]?.[x];
  ctx.globalAlpha=.42;
  if(!wet(gx,gy-1))ctx.fillRect(sx,sy,TS,q);
  if(!wet(gx,gy+1))ctx.fillRect(sx,sy+TS-q,TS,q);
  if(!wet(gx-1,gy))ctx.fillRect(sx,sy,q,TS);
  if(!wet(gx+1,gy))ctx.fillRect(sx+TS-q,sy,q,TS);
  // A small stepped wake follows anyone moving through a pool.
  const d=Math.hypot(gx+.5-P.x,gy+.5-P.y);
  if(d<.8&&P.moving){ctx.globalAlpha=.6;ctx.fillRect(sx+q*3,sy+q*12,q*3,q);ctx.fillRect(sx+q*10,sy+q*10,q*2,q);}
  if(!FEEL_REDUCED.matches){
    // Refract the already drawn submerged detail in 2-pixel strips. Characters / HUD
    // are drawn later, so only the liquid surface and its submerged objects distort.
    /* 読み戻し元は、本体が1フレームに1枚だけ控えている画面（feelWaterFrame）。
       ここで本体キャンバス（cv）から直接読むと、**水1マスごとに描画の同期**が
       起きる。水面を広げたあと、第13階層で 1フレーム 66 回になり
       draw が 18.7ms（34.6fps）まで伸びていた。帯の描画そのものは 0.6ms で、
       残りは全部この読み戻しだった。控えが無いときは今までどおり cv から読む。 */
    const src=(typeof feelWaterFrame!=='undefined' && feelWaterFrameOk) ? feelWaterFrame : cv;
    const tr=ctx.getTransform();feelWaterCtx.clearRect(0,0,32,32);
    feelWaterCtx.drawImage(src,sx*tr.a+tr.e,sy*tr.d+tr.f,TS*tr.a,TS*tr.d,0,0,32,32);
    ctx.globalAlpha=.65;ctx.imageSmoothingEnabled=false;
    for(let row=0;row<32;row+=4){
      const shift=Math.round(Math.sin((gy*32+row)*.16+phase*1.6+gx*.3))*q;
      ctx.drawImage(feelWaterSample,0,row,32,4,sx+shift,sy+row*TS/32,TS,TS/8);
    }
  }
  ctx.restore();
}
function drawLivingDeco(Z,sx,sy,lit,gx,gy,underwater=false){
  const seed=Math.floor(feelHash(gx,gy,2)*65536),q=TS/16;
  sx+=(feelHash(gx,gy,3)-.5)*TS*.45;sy+=(feelHash(gx,gy,4)-.5)*TS*.45;
  const sway=FEEL_REDUCED.matches?0:Math.round(Math.sin(FEEL.time*1.8+seed)*1.1);
  const near=Math.hypot(gx+.5-P.x,gy+.5-P.y)<1&&P.moving;
  const bend=sway+(near?2:0),kind=seed%5;
  const rect=(x,y,w,h,c)=>{ctx.fillStyle=shade(c,lit);ctx.fillRect(Math.round(sx+x*q),Math.round(sy+y*q),w*q,h*q);};
  if(Z.id==='stone'){
    for(let i=0;i<5;i++)rect(3+i*2,10+Math.round(Math.sin(seed+i)*2),2,1,i%2?'#536949':'#354c38');
    if(kind>2)for(let i=0;i<6;i++){rect(7+Math.round(Math.sin(i*.8)*2)+sway,4+i,1,2,'#425b43');if(i%2===0)rect(5+sway,4+i,2,1,'#70815a');}
    return;
  }
  if(Z.id==='sump'){
    if(!underwater){rect(6,10,4,1,'#536d68');return;}
    const time=FEEL_REDUCED.matches?0:FEEL.time;
    if(kind>2){const swim=Math.sin(time*.7+seed)*2;rect(5+swim,8,4,1,'#8abfb7');rect(3+swim+sway,7,2,3,'#598f97');rect(8+swim,8,1,1,'#d2dac0');}
    else for(let i=0;i<3;i++)for(let j=0;j<5;j++)rect(4+i*3+Math.sin(j*.8+time+seed)*1.4,12-j,1,2,'#43887e');
    return;
  }
  if(Z.id==='ruin'){rect(4,9,6,2,'#676979');rect(6,7,3,1,'#83828a');rect(8,10,1,2,'#353b4b');return;}
  if(Z.id==='furnace'){for(let i=0;i<3;i++){rect(4+i*3,9-i%2,2,3,'#593c36');rect(5+i*3,9-i%2,1,1,'#d08049');}return;}
  if(Z.id==='pale'){rect(7,6,1,7,'#91a7b1');rect(5,8,5,1,'#bacad1');rect(6,5,3,1,'#dae3df');return;}
  if(kind<3){
    for(let i=0;i<3;i++){rect(5+i*3,10,1,3,'#435a43');rect(5+i*3+bend,6+i%2,1,4,Z.id==='sump'?'#548d88':'#6c9170');}
  }else if(kind===3){
    rect(7,9,2,4,'#7d8a73');rect(5+bend,7,6,2,Z.id==='root'?'#9bb77b':'#748d86');rect(6+bend,6,4,1,'#b3c5a0');rect(6+bend,7,1,1,'#d1d3a8');
  }else{
    const crawl=FEEL_REDUCED.matches?0:Math.round(Math.sin(FEEL.time*.65+seed)*2);
    rect(6+crawl,10,3,2,'#688879');rect(8+crawl,9,2,2,'#89a590');rect(9+crawl,9,1,1,'#cadab8');
    rect(5+crawl,12,1,1,'#4a665a');rect(8+crawl+sway,12,1,1,'#4a665a');
  }
}

// Sample the enemy's own sprite pixels. Geometric enemies are rasterized first.
function burstEnemyPixels(e){
  syncFeel();
  const im=CharacterArt.image(CharacterArt.enemyKey(e))||sprite(mossSpriteKey(e));
  const n=im?Math.min(32,im.naturalWidth):16;
  const c=document.createElement('canvas');c.width=c.height=n;
  const cc=c.getContext('2d',{willReadFrequently:true});cc.imageSmoothingEnabled=false;
  if(im) cc.drawImage(im,0,0,n,n);
  else{
    const main=ctx;ctx=cc;
    cc.fillStyle=e.col||e.arch.col;shape(e.arch.id,n/2,n/2,n*.36);cc.fill();ctx=main;
  }
  let data;try{data=cc.getImageData(0,0,n,n).data;}catch{return;}
  const r=(e.boss||e.looksBoss)?e.r:(e.intruder?.54:e.uniq?.46:e.elite?.42:.32);
  const size=CharacterArt.enemyKey(e)?(e.uniqueBoss===5?r*2.25:e.elite?1.12:1):im?r*2.6:r*2.8;
  // Hard cap protects mass kills; no gameplay RNG calls for visual particles.
  const cap=1400;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=(y*n+x)*4;if(data[i+3]<100)continue;
    const dx=(x+.5)/n-.5,dy=(y+.5)/n-.5;
    const noise=((x*73+y*151)%97)/97;
    FEEL.particles.push({x:e.x+dx*size*((e._artFace)||1),y:e.y+dy*size,
      vx:FEEL_REDUCED.matches?0:dx*(2+noise*3),vy:FEEL_REDUCED.matches?0:dy*3-1,
      life:.5+noise*.35,max:.5+noise*.35,size:size/n,c:`rgb(${data[i]},${data[i+1]},${data[i+2]})`});
  }
  if(FEEL.particles.length>cap)FEEL.particles.splice(0,FEEL.particles.length-cap);
  e.pixelBurst=true;
}
function drawEnemyPixels(camX,camY){
  ctx.save();
  for(const p of FEEL.particles){
    if(!tileSeen(p.x,p.y))continue;
    ctx.globalAlpha=Math.min(1,p.life/.25);ctx.fillStyle=p.c;
    const size=Math.max(1,Math.round(p.size*TS));
    ctx.fillRect(Math.round(p.x*TS-camX),Math.round(p.y*TS-camY),size,size);
  }
  ctx.restore();
}


// Render-only replacements: projectile physics and attack damage remain in the simulation.
drawSwing=drawFeelSwing;
drawShot=function(f,camX,camY,isAlly){
  drawFeelWeaponShot(f,camX,camY);
};

// Shared pixel art; screen-space integer pixels stay crisp during camera movement.
function drawFeelItemIcon(it,x,y){
  // The black base stays visible while a separate 1 px color edge fades above it.
  // Common stays black; higher tiers use the same rarity colors as item names.
  const outline=it&&!it.consum ? (it.rar===0?'#171323':RARCOL[it.rar]) : undefined;
  const period=FEEL_TUNING.itemOutlinePeriod,min=FEEL_TUNING.itemOutlineMinAlpha;
  const alpha=FEEL_REDUCED.matches||period<=0 ? 1
    : min+(1-min)*(.5+.5*Math.cos(performance.now()/1000/period*Math.PI*2));
  ITEM_ART.draw(ctx,it,x,y,TS,outline,alpha);
}
// Provisional A concepts: native 16px, integer-scaled, without gear rarity outlines.
function drawFeelRelicIcon(id,x,y){
  /* 2026-11-23 ユーザー指定：落ちている遺物は中身に関わらず全部「目の護符石」（ui-icons の relic）。
     何の遺物かは拾うまで分からない。16px の絵を整数倍で置く（半端な倍率だとドットの太さがばらつく）。 */
  if(typeof UI_ICONS!=='undefined' && UI_ICONS.draw(ctx,'relic',x,y,16*Math.max(1,Math.round(TS/16)))) return;
  if(typeof RELIC_ART!=='undefined' && RELIC_ART.draw(ctx,id,x,y,TS)) return;
  ctx.save();ctx.fillStyle='#d6b34a';
  ctx.fillRect(Math.round(x-TS*.15),Math.round(y-TS*.15),Math.round(TS*.3),Math.round(TS*.3));
  ctx.restore();
}
