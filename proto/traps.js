/* 道中の罠（2026-12-04）。index.html から呼ばれる入口は
   spawnTraps / tickTraps / drawTraps / drawTrapsTall / trapSolid / trapPit /
   trapHitAt / trapSwing / trapNearRock / trapRockMined / trapDangerPoints / trapsReset / trapFallLand。
   乱数は階の中身と別の列（layoutSeed を混ぜた副列）から引く。階の敵・落とし物の並びは罠の有無で変わらない。 */
const TRAPS = {
  off:false,                 // true で罠を出さない（RNG 独立の検証用）
  from:3, space:4, stairClear:3,
  count:{ceil:[2,4], gim:[3,5], gate:0.5, floorc:0.6},
  ceil:{trig:0.8, r:1.2, tele:0.8, pct:0.18, rockR:0.45, hint:[2,3], mineMul:0.4},
  floorc:{r:0.9, creak:1.0, pct:0.10, min:5, inv:1.0, arrive:15.0, gap:0.4,   // 仲間が追いつくまで約15秒（しばらく1人で戦う）
   clear:5},
  gate:{hits:6, warn:0.6, auto:20},
  sand:{trig:1.2, tele:0.6, dur:3, re:8},
  flood:{trig:1.5, w:1.5, len:6, tele:1.0, push:3, pushT:0.4, pct:0.05, re:10},
  root:{r:1.0, tele:0.5, dur:1.5, re:6},
  arrow:{tele:0.7, speed:14, pct:0.12, re:5, reach:8},
  steam:{idle:2.2, tele:0.8, burst:1.0, r:1.0, pct:0.10},
  vanish:{r:1.3, solid:3.0, fade:1.0, gone:1.5},
};
const TRAP_GIMMICK = {stone:'sand', sump:'flood', root:'root', ruin:'arrow', furnace:'steam', pale:'vanish'};
const TRAP_DIRS = [[1,0],[-1,0],[0,1],[0,-1]];

/* ---------- 置く ---------- */
function spawnTraps(fl, depth){
  const out=[];
  if(TRAPS.off || depth<TRAPS.from || !fl || fl.arena) return out;
  const keep=RNG; RNG=mulberry32((layoutSeed(depth) ^ 0x5bd1e995)>>>0);   // 副列
  try{
    const inRoom=(rm,x,y,m)=>x>=rm.x-m && x<rm.x+rm.w+m && y>=rm.y-m && y<rm.y+rm.h+m;
    const boss = bossTierAt(depth) ? fl.rooms.find(rm=>fl.stair.x>=rm.x-1 && fl.stair.x<=rm.x+rm.w+1 && fl.stair.y>=rm.y-1 && fl.stair.y<=rm.y+rm.h+1) : null;
    const hz=(x,y)=>!!(W.haz && W.haz.g && W.haz.g[y] && W.haz.g[y][x]);
    const floorAt=(gx,gy)=>gx>=0&&gy>=0&&gx<fl.W&&gy<fl.H && fl.g[gy][gx]===T.FLOOR && !hz(gx,gy);
    const wallAt=(gx,gy)=>gx<0||gy<0||gx>=fl.W||gy>=fl.H||fl.g[gy][gx]===T.WALL;
    const tiles=[];
    for(let y=1;y<fl.H-1;y++) for(let x=1;x<fl.W-1;x++){
      if(!floorAt(x,y)) continue;
      tiles.push({x:x+0.5, y:y+0.5, tx:x, ty:y, room:fl.rooms.some(rm=>inRoom(rm,x,y,0))});
    }
    for(let i=tiles.length-1;i>0;i--){ const j=Math.floor(RNG()*(i+1)); const t=tiles[i]; tiles[i]=tiles[j]; tiles[j]=t; }
    const things=[W.forge,W.shop,W.ev,W.trial,W.npc,...(W.ores||[])].filter(o=>o&&Number.isFinite(o.x));
    const free=(x,y)=>{
      if(Math.hypot(fl.stair.x-x, fl.stair.y-y) < TRAPS.stairClear) return false;
      if(inRoom(fl.start,Math.floor(x),Math.floor(y),1)) return false;
      if(boss && inRoom(boss,Math.floor(x),Math.floor(y),1)) return false;
      for(const o of out) if(Math.hypot(o.x-x,o.y-y) < TRAPS.space) return false;
      for(const o of things) if(Math.hypot(o.x-x,o.y-y) < 2) return false;
      return true;
    };
    const patchOk=(t,r)=>{
      const pts=[[0,0]]; for(let i=0;i<8;i++) pts.push([Math.cos(i*Math.PI/4)*r, Math.sin(i*Math.PI/4)*r]);
      return pts.every(p=>floorAt(Math.floor(t.x+p[0]), Math.floor(t.y+p[1])));
    };
    const take=(pred)=>{ for(const t of tiles) if(free(t.x,t.y) && pred(t)) return t; return null; };
    // 天井の崩落
    for(let n=ri(TRAPS.count.ceil[0],TRAPS.count.ceil[1]); n>0; n--){
      const t=take(()=>true); if(!t) break;
      out.push({k:'ceil', x:t.x, y:t.y, st:'armed', t:0, hint:rf(0.3,2.5), age:9});
    }
    // 分断の格子（まっすぐな通路の真ん中）
    if(RNG()<TRAPS.count.gate && fl.corr){
      const segs=[];
      for(const c of fl.corr){
        const ax=c[0],ay=c[1],bx=c[2],by=c[3];
        const H=(y)=>[ 'x', y, Math.min(ax,bx), Math.max(ax,bx)];   // 横に走る通路（行 y,y+1）
        const V=(x)=>[ 'y', x, Math.min(ay,by), Math.max(ay,by)];   // 縦に走る通路（列 x,x+1）
        if(c[4]===0){ segs.push(H(ay)); segs.push(V(bx)); } else { segs.push(V(ax)); segs.push(H(by)); }
      }
      for(let i=segs.length-1;i>0;i--){ const j=Math.floor(RNG()*(i+1)); const t=segs[i]; segs[i]=segs[j]; segs[j]=t; }
      for(const s of segs){
        if(s[3]-s[2]<4) continue;
        const m=Math.floor((s[2]+s[3])/2);
        let tiles2, ok;
        if(s[0]==='x'){ const y=s[1]; tiles2=[[m,y],[m,y+1]];
          ok=tiles2.every(t=>floorAt(t[0],t[1])) && wallAt(m,y-1) && wallAt(m,y+2) && floorAt(m-1,y)&&floorAt(m+1,y)&&floorAt(m-1,y+1)&&floorAt(m+1,y+1); }
        else{ const x=s[1]; tiles2=[[x,m],[x+1,m]];
          ok=tiles2.every(t=>floorAt(t[0],t[1])) && wallAt(x-1,m) && wallAt(x+2,m) && floorAt(x,m-1)&&floorAt(x,m+1)&&floorAt(x+1,m-1)&&floorAt(x+1,m+1); }
        if(!ok) continue;
        if(tiles2.some(t=>fl.rooms.some(rm=>inRoom(rm,t[0],t[1],0)))) continue;
        const gx=(tiles2[0][0]+tiles2[1][0]+1)/2, gy=(tiles2[0][1]+tiles2[1][1]+1)/2;
        if(!free(gx,gy)) continue;
        out.push({k:'gate', x:gx, y:gy, axis:s[0], tiles:tiles2, st:'open', t:0, hits:0, side:0, hitCd:0});
        break;
      }
    }
    // 床の崩落（次の階がボス階になる階・ボス階では出さない）
    if(RNG()<TRAPS.count.floorc && depth%5!==4 && !bossTierAt(depth)){
      const t=take(t=>t.room && patchOk(t,TRAPS.floorc.r+0.3));
      if(t) out.push({k:'floorc', x:t.x, y:t.y, st:'idle', t:0, said:false, seed:Math.floor(RNG()*1000)});
    }
    // 層の仕掛け
    const kind=TRAP_GIMMICK[(fl.zone&&fl.zone.id)||'stone'] || 'sand';
    for(let n=ri(TRAPS.count.gim[0],TRAPS.count.gim[1]); n>0; n--){
      let t=null, tr=null;
      if(kind==='steam'){ t=take(t=>!t.room && patchOk(t,TRAPS.steam.r)) || take(t=>patchOk(t,TRAPS.steam.r)); if(t) tr={k:'steam', cyc:rf(0,TRAPS.steam.idle+TRAPS.steam.tele+TRAPS.steam.burst), set:null, ph:''}; }
      else if(kind==='vanish'){ t=take(t=>patchOk(t,TRAPS.vanish.r)); if(t) tr={k:'vanish', cyc:rf(0,TRAPS.vanish.solid+TRAPS.vanish.fade+TRAPS.vanish.gone)}; }
      else if(kind==='root'){ t=take(t=>t.room && patchOk(t,TRAPS.root.r)); if(t) tr={k:'root', st:'armed', t:0, cool:0}; }
      else if(kind==='sand'){ t=take(t=>t.room && patchOk(t,0.9)); if(t) tr={k:'sand', st:'armed', t:0, cool:0}; }
      else if(kind==='flood'){
        t=take(t=>{ let best=null,bc=-1;
          for(const d of TRAP_DIRS){ let c=0; for(let i=1;i<=TRAPS.flood.len;i++) if(floorAt(Math.floor(t.x+d[0]*i), Math.floor(t.y+d[1]*i))) c++;
            if(c>bc || (c===bc && RNG()<0.5)){ bc=c; best=d; } }
          t._d=best; t._c=bc; return t.room && bc>=TRAPS.flood.len-1; });
        if(t) tr={k:'flood', st:'armed', t:0, cool:0, dx:t._d[0], dy:t._d[1], push:[]};
      }else if(kind==='arrow'){
        t=take(t=>{
          if(!t.room) return false;
          const opts=[];
          for(let ai=0;ai<4;ai+=2) for(let s=0;s<2;s++){
            const d=TRAP_DIRS[ai+s], o=TRAP_DIRS[ai+(1-s)];
            let a=0; while(a<=TRAPS.arrow.reach && !wallAt(t.tx+d[0]*a, t.ty+d[1]*a)) a++;
            if(a<3 || a>TRAPS.arrow.reach) continue;
            let b=0; while(b<=14 && !wallAt(t.tx+o[0]*b, t.ty+o[1]*b)) b++;
            if(b<2 || b>14) continue;
            opts.push({d,o,a,b});
          }
          if(!opts.length) return false;
          t._o=pick(opts); return true; });
        if(t){ const o=t._o;
          tr={k:'arrow', st:'armed', t:0, cool:0, dx:o.o[0], dy:o.o[1],
              sx:t.x+o.d[0]*(o.a-0.5), sy:t.y+o.d[1]*(o.a-0.5), len:(o.a-0.5)+(o.b-0.5),
              slot:[t.tx+o.d[0]*o.a, t.ty+o.d[1]*o.a], ar:null}; }
      }
      if(!t || !tr) break;
      tr.x=t.x; tr.y=t.y; out.push(tr);
    }
  } finally { RNG=keep; }
  return out;
}

/* ---------- 共通 ---------- */
function trapsReset(opt){
  P.sandT=0; P.rootT=0;
  party().forEach(a=>{ a.rootT=0; if(!(opt&&opt.fall)) a.arriveT=0; });
}
function trEnts(){
  const o=[];
  if(S.hero && S.run) o.push({k:'p', e:P});
  livingParty().forEach(a=>o.push({k:'a', e:a}));
  for(const e of W.enemies) if(!e.dead && !e.boss) o.push({k:'e', e});
  return o;
}
/* 最大HPの割合で傷つける。当たったら true */
function trHurt(o, frac, col, min){
  if(o.k==='p'){
    if(!S.hero || !S.run) return false;
    if((typeof godMode==='function' && godMode()) || (P.invuln||0)>0) return false;
    const dmg=Math.max(min||1, Math.round(stats(S.hero).maxHp*frac));
    S.hero.hpNow-=dmg; popPlayerDamage(dmg, col); W.fx.push({t:'hurt', life:0.14});
    if(S.hero.hpNow<=0) die();
    return true;
  }
  if(o.k==='a'){
    const a=o.e; if((a.iframe||0)>0) return false;
    const dmg=Math.max(min||1, Math.round(allyStats(a).maxHp*frac));
    a.hpNow-=dmg; pop(a.x, a.y-0.4, dmg, col); a.iframe=Math.max(a.iframe||0, 0.3);
    if(a.hpNow<=0) downAlly(a);
    return true;
  }
  const e=o.e; if(e.dead || e.boss) return false;
  const dmg=Math.max(1, Math.round((e.maxHp||e.hp||10)*frac));
  e.hp-=dmg; e.hit=0.12; pop(e.x, e.y-0.4, dmg, col);
  if(e.hp<=0) killEnemy(e);
  return true;
}
function trDust(x,y,n,col){
  if(typeof feelSpray==='function') feelSpray(x, y, col||'#9a907c', n||10, 1, 'dust');
  W.fx.push({t:'ultring', x, y, r:0, max:1.6, life:0.3, maxLife:0.3, col:col||'#9a907c'});
}
function trKick(s,t){ if(typeof feelKick==='function') feelKick(s,t); }
function trNear(x,y,r){   // 主人公か仲間がこの円に入っているか
  if(S.hero && S.run && Math.hypot(P.x-x,P.y-y)<r) return true;
  return livingParty().some(a=>Math.hypot(a.x-x,a.y-y)<r);
}
/* (cx,cy) から minD 未満にいる者を外へ出す（岩・格子に埋めない） */
function trShove(cx,cy,minD,ents){
  for(const o of ents){
    const e=o.e, d=Math.hypot(e.x-cx,e.y-cy);
    if(d>=minD) continue;
    const a0=d>0.01 ? Math.atan2(e.y-cy,e.x-cx) : Math.random()*6.28;
    for(let i=0;i<8;i++){
      const a=a0+i*Math.PI/4, nx=cx+Math.cos(a)*(minD+0.05), ny=cy+Math.sin(a)*(minD+0.05);
      if(standable(nx,ny)){ e.x=nx; e.y=ny; break; }
    }
  }
}

/* ---------- 参照される述語 ---------- */
function trapSolid(x,y){
  const gx=Math.floor(x), gy=Math.floor(y);
  for(const t of W.traps){
    if(t.k==='gate' && t.st==='closed'){ if(t.tiles.some(c=>c[0]===gx && c[1]===gy)) return true; }
    else if(t.k==='ceil' && t.st==='rock'){ if(Math.hypot(x-t.x,y-t.y)<TRAPS.ceil.rockR) return true; }
  }
  return false;
}
function trapPit(x,y){
  for(const t of W.traps){
    if(t.k!=='vanish') continue;
    if(t.cyc>=TRAPS.vanish.solid+TRAPS.vanish.fade && Math.hypot(x-t.x,y-t.y)<TRAPS.vanish.r) return true;
  }
  return false;
}
function trapHasVanish(){ return !!(W.traps && W.traps.some(t=>t.k==='vanish')); }
/* 攻撃が格子に当たったか（弾・斬撃）。当たれば true */
function trapHitAt(x,y,r){
  let hit=false;
  for(const t of W.traps){
    if(t.k!=='gate' || t.st!=='closed') continue;
    const al=t.axis==='x' ? Math.abs(x-t.x) : Math.abs(y-t.y), pp=t.axis==='x' ? Math.abs(y-t.y) : Math.abs(x-t.x);
    if(al<=0.5+(r||0) && pp<=1.0+(r||0)){ hit=true; trGateHit(t); }
  }
  return hit;
}
function trapSwing(x,y,range,ang,half){
  for(const t of W.traps){
    if(t.k!=='gate' || t.st!=='closed') continue;
    const dx=t.x-x, dy=t.y-y, d=Math.hypot(dx,dy);
    if(d>range+0.9) continue;
    const da=Math.abs(((Math.atan2(dy,dx)-ang+Math.PI*3)%(Math.PI*2))-Math.PI);
    if(d<1.0 || da<=half+0.35) trGateHit(t);
  }
}
function trGateHit(t){
  if(t.hitCd>0) return;
  t.hitCd=0.12; t.hits++; t.shake=0.15;
  trDust(t.x,t.y,4,'#8c8c96');
}
function trapNearRock(x,y,r){
  for(const t of W.traps) if(t.k==='ceil' && t.st==='rock' && !t.mined && Math.hypot(t.x-x,t.y-y)<r) return t;
  return null;
}
function trapRockMined(t){
  t.st='gone'; t.mined=true;
  trDust(t.x,t.y,10,'#a69a86');
  log('岩を砕いた');
}
/* ランタンの危険の気配に使う、仕掛けの前の天井 */
function trapDangerPoints(){
  return (W.traps||[]).filter(t=>t.k==='ceil' && t.st==='armed');
}

/* ---------- 毎フレーム ---------- */
function tickTraps(dt){
  if(!S.hero || !S.run || !W.fl) return false;
  dt=Math.min(dt,0.25);
  W.trapT=(W.trapT||0)+dt;
  if(P.sandT>0) P.sandT=Math.max(0,P.sandT-dt);
  if(P.rootT>0) P.rootT=Math.max(0,P.rootT-dt);
  for(const a of party()){
    if(a.rootT>0){
      a.rootT=Math.max(0,a.rootT-dt);
      if(a.rootX!==undefined){ a.x=a.rootX; a.y=a.rootY; }   // 絡まれた仲間は動けない
    }
    if(a.arriveT>0 && a.arriveRunN===S.runs && !a.dead){
      a.arriveT-=dt;
      if(a.arriveT<=0){
        a.arriveT=0;
        const i=party().indexOf(a);
        const p=snapToStandable(W.fl, P.x+Math.cos(i*2.1)*1.2, P.y+Math.sin(i*2.1)*1.2);
        a.x=p.x; a.y=p.y; a.atkCd=0; a.swing=0; a.mode='follow'; a.fallAnim=null; a.fallBlink=0; a.iframe=0.6;
        a.crumb=0; a.stuck=0; a.svx=0; a.svy=0; a.lastDp=undefined; a.slideT=0;
        trDust(a.x,a.y,10,'#b0a58f');
      }
    }
  }
  if(!W.traps || !W.traps.length) return false;
  const d0=S.run.depth;
  for(const tr of W.traps){
    switch(tr.k){
      case 'ceil': trTickCeil(tr,dt); break;
      case 'floorc': trTickFloorC(tr,dt); break;
      case 'gate': trTickGate(tr,dt); break;
      case 'sand': trTickSand(tr,dt); break;
      case 'flood': trTickFlood(tr,dt); break;
      case 'root': trTickRoot(tr,dt); break;
      case 'arrow': trTickArrow(tr,dt); break;
      case 'steam': trTickSteam(tr,dt); break;
      case 'vanish': tr.cyc=(tr.cyc+dt)%(TRAPS.vanish.solid+TRAPS.vanish.fade+TRAPS.vanish.gone); break;
    }
    if(!S.hero || !S.run) return true;
    if(S.run.depth!==d0) return true;     // 階が変わった
  }
  if(W.traps.some(t=>t.k==='ceil'&&t.st==='gone')) W.traps=W.traps.filter(t=>!(t.k==='ceil'&&t.st==='gone'));
  /* 格子の近くで敵がいないとき、主人公が格子へ向けて振る（自動攻撃は敵がいないと出ないので） */
  const g=W.traps.find(t=>t.k==='gate' && t.st==='closed' && Math.hypot(t.x-P.x,t.y-P.y)<1.5);
  if(g && !P.target && !P.fallAnim && (P.atkCd||0)<=0 && typeof playerAttack==='function'){
    const d=Math.hypot(g.x-P.x,g.y-P.y)||1; P.dirx=(g.x-P.x)/d; P.diry=(g.y-P.y)/d;
    playerAttack();
  }
  return !S.hero || !S.run;
}

/* 天井の崩落 */
function trTickCeil(t,dt){
  const C=TRAPS.ceil;
  if(t.st==='armed'){
    t.age+=dt; t.hint-=dt;
    if(t.hint<=0){ t.hint=rf2(C.hint[0],C.hint[1]); t.age=0; }
    if(trNear(t.x,t.y,C.trig)){ t.st='tele'; t.t=0; }
  }else if(t.st==='tele'){
    t.t+=dt;
    if(t.t>=C.tele){
      t.st='rock'; t.rock=true; t.t=0;
      trKick(3.2,0.25); trDust(t.x,t.y,16,'#a69a86');
      log('天井が崩れた！');
      const ents=trEnts().filter(o=>Math.hypot(o.e.x-t.x,o.e.y-t.y)<C.r);
      for(const o of ents) trHurt(o, C.pct, '#d8c8a8');
      if(!S.hero || !S.run) return;
      trShove(t.x,t.y,C.rockR+0.35,trEnts());
    }
  }
}
function rf2(a,b){ return a+Math.random()*(b-a); }   // 見た目だけの揺らぎ（本編の乱数列は進めない）

/* 床の崩落 */
function trTickFloorC(t,dt){
  const F=TRAPS.floorc;
  const inside=S.hero && Math.hypot(P.x-t.x,P.y-t.y)<F.r;
  if(t.st==='idle'){
    if(inside){ t.st='creak'; t.t=0; if(!t.said){ t.said=true; log('足元がきしむ'); } }
  }else if(t.st==='creak'){
    if(!inside){ t.st='idle'; t.t=0; return; }
    t.t+=dt;
    t.crumb=(t.crumb||0)-dt;
    if(t.crumb<=0){ t.crumb=0.2; trKick(0.9,0.12); if(typeof feelSpray==='function') feelSpray(t.x+rf2(-0.6,0.6), t.y+rf2(-0.6,0.6), '#8a8070', 3, 0.6, 'dust'); }
    if(t.t>=F.creak){ t.st='gone'; trapFall(); }
  }
}
function trapFall(){
  if(!S.run || !canDescendFrom(S.run.depth)) return false;
  enterFloor(S.run.depth+1, {fall:true});    // 穴を見つけた扱いにはしない（markFloorCleared は呼ばない）
  if(typeof last!=='undefined') last=performance.now();
  return true;
}
/* 落ちた先：敵から離れた床に降りる。仲間はあとから降ってくる */
function trapFallLand(fl){
  const F=TRAPS.floorc, depth=S.run.depth;
  const keep=RNG; RNG=mulberry32(((layoutSeed(depth) ^ 0x7f4a7c15) + (S.runs|0)*2654435761)>>>0);
  let spot=null;
  try{
    const boss = bossTierAt(depth) ? fl.rooms.find(rm=>fl.stair.x>=rm.x-1 && fl.stair.x<=rm.x+rm.w+1 && fl.stair.y>=rm.y-1 && fl.stair.y<=rm.y+rm.h+1) : null;
    for(const need of [F.clear, 3]){
      for(let i=0;i<400 && !spot;i++){
        const gx=ri(1,fl.W-2), gy=ri(1,fl.H-2), x=gx+0.5, y=gy+0.5;
        if(fl.g[gy][gx]!==T.FLOOR || !standable(x,y)) continue;
        if(!clearOfStair(fl,x,y)) continue;
        if(boss && x>=boss.x-1 && x<boss.x+boss.w+1 && y>=boss.y-1 && y<boss.y+boss.h+1) continue;
        if(W.enemies.some(e=>!e.dead && Math.hypot(e.x-x,e.y-y)<need)) continue;
        spot={x,y};
      }
      if(spot) break;
    }
  } finally { RNG=keep; }
  if(!spot) spot=snapToStandable(fl, fl.start.cx+0.5, fl.start.cy+0.5);
  P.x=spot.x; P.y=spot.y; P.vx=P.vy=0; P.fallAnim=null; P.fallBlink=0; P.safeX=undefined; P.safeY=undefined;
  const dmg=Math.max(F.min, Math.round(stats(S.hero).maxHp*F.pct));
  S.hero.hpNow=Math.max(1, S.hero.hpNow-dmg);
  if(typeof popPlayerDamage==='function') popPlayerDamage(dmg,'#c8b890');
  P.invuln=F.inv;
  log('床が抜けた！');
  party().filter(a=>!a.dead).forEach((a,i)=>{ a.arriveT=F.arrive+i*F.gap; a.arriveRunN=S.runs; a.fallAnim=null; a.fallBlink=0; a.iframe=0; });
  if(W.dropIn){ W.dropIn.list=W.dropIn.list.filter(m=>m.pi<0); W.dropIn.end=DROPIN.fall+DROPIN.land; }
  trKick(2.5,0.2);
}

/* 分断の格子 */
function trTickGate(t,dt){
  const G=TRAPS.gate;
  t.hitCd=Math.max(0,(t.hitCd||0)-dt); t.shake=Math.max(0,(t.shake||0)-dt);
  const rel=(e)=>t.axis==='x' ? {al:e.x-t.x, pp:e.y-t.y} : {al:e.y-t.y, pp:e.x-t.x};
  if(t.st==='open'){
    const r=rel(P);
    if(Math.abs(r.pp)<1.3 && Math.abs(r.al)<2.5 && Math.abs(r.al)>0.3){
      const s=r.al>0?1:-1;
      if(t.side && s!==t.side){ t.st='warn'; t.t=0; }
      t.side=s;
    }
  }else if(t.st==='warn'){
    t.t+=dt;
    if(t.t>=G.warn){
      const blocked=trEnts().some(o=>{ const r=rel(o.e); return Math.abs(r.al)<0.8 && Math.abs(r.pp)<1.4; });
      if(!blocked){
        t.st='closed'; t.t=0; t.hits=0;
        trKick(2.2,0.2); trDust(t.x,t.y,12,'#8c8c96'); log('格子が落ちた');
      }else t.t=G.warn;    // 誰かが下にいる間は落とさない
    }
  }else if(t.st==='closed'){
    t.t+=dt;
    if(t.hits>=G.hits){ t.st='broken'; trDust(t.x,t.y,16,'#8c8c96'); trKick(2,0.2); log('格子が壊れた'); }
    else if(t.t>=G.auto){ t.st='up'; trDust(t.x,t.y,8,'#8c8c96'); log('格子が上がった'); }
  }
}

/* 砂の吹き上げ */
function trTickSand(t,dt){
  const C=TRAPS.sand;
  if(t.st==='armed'){ if(Math.hypot(P.x-t.x,P.y-t.y)<C.trig){ t.st='tele'; t.t=0; } }
  else if(t.st==='tele'){ t.t+=dt; if(t.t>=C.tele){ t.st='cool'; t.t=0; P.sandT=C.dur; trDust(t.x,t.y,14,'#c8b078'); log('砂が吹き上げた！'); } }
  else{ t.t+=dt; if(t.t>=C.re){ t.st='armed'; t.t=0; } }
}

/* 鉄砲水 */
function trFloodIn(t,e){
  const C=TRAPS.flood, dx=e.x-t.x, dy=e.y-t.y;
  const al=dx*t.dx+dy*t.dy, pp=-dx*t.dy+dy*t.dx;
  return al>=-0.3 && al<=C.len && Math.abs(pp)<=C.w/2;
}
function trTickFlood(t,dt){
  const C=TRAPS.flood;
  if(t.st==='armed'){ if(Math.hypot(P.x-t.x,P.y-t.y)<C.trig){ t.st='tele'; t.t=0; } }
  else if(t.st==='tele'){
    t.t+=dt;
    if(t.t>=C.tele){
      t.st='push'; t.t=0; log('鉄砲水！'); trKick(1.8,0.3);
      t.push=trEnts().filter(o=>trFloodIn(t,o.e));
      for(const o of t.push) trHurt(o, C.pct, '#7fc3e0');
    }
  }else if(t.st==='push'){
    const step=C.push/C.pushT*dt;
    t.t+=dt;
    for(const o of t.push){
      if(!S.hero || !S.run) return;
      const e=o.e; if(e.dead) continue;
      let left=step;
      while(left>0){ const s=Math.min(0.2,left); moveEnt(e, t.dx*s, t.dy*s); left-=s; }
    }
    if(t.t>=C.pushT){ t.st='cool'; t.t=0; t.push=[]; }
  }else{ t.t+=dt; if(t.t>=C.re){ t.st='armed'; t.t=0; } }
}

/* 絡む根 */
function trTickRoot(t,dt){
  const C=TRAPS.root;
  if(t.st==='armed'){ if(trNear(t.x,t.y,C.r)){ t.st='tele'; t.t=0; } }
  else if(t.st==='tele'){
    t.t+=dt;
    if(t.t>=C.tele){
      t.st='cool'; t.t=0;
      if(Math.hypot(P.x-t.x,P.y-t.y)<C.r){ P.rootT=C.dur; log('根が絡みついた'); }
      for(const a of livingParty()) if(Math.hypot(a.x-t.x,a.y-t.y)<C.r){ a.rootT=C.dur; a.rootX=a.x; a.rootY=a.y; }
    }
  }else{ t.t+=dt; if(t.t>=C.re){ t.st='armed'; t.t=0; } }
}

/* 矢の罠 */
function trTickArrow(t,dt){
  const C=TRAPS.arrow;
  if(t.st==='armed'){ if(S.hero && Math.hypot(P.x-t.x,P.y-t.y)<0.45){ t.st='tele'; t.t=0; } }
  else if(t.st==='tele'){ t.t+=dt; if(t.t>=C.tele){ t.st='fly'; t.t=0; t.s=0; } }
  else if(t.st==='fly'){
    let left=C.speed*dt, done=false;
    while(left>0 && !done){
      const s=Math.min(0.25,left); left-=s; t.s+=s;
      const ax=t.sx+t.dx*t.s, ay=t.sy+t.dy*t.s;
      if(t.s>=t.len){ done=true; break; }
      for(const o of trEnts()){
        if(Math.hypot(o.e.x-ax,o.e.y-ay)<0.45){
          trHurt(o, C.pct, '#e8d8b0'); done=true; trDust(ax,ay,4,'#c8c0b0'); break;
        }
      }
      if(!S.hero || !S.run) return;
    }
    if(done){ t.st='cool'; t.t=0; }
  }else{ t.t+=dt; if(t.t>=C.re){ t.st='armed'; t.t=0; } }
}

/* 蒸気の噴出 */
function trTickSteam(t,dt){
  const C=TRAPS.steam, tot=C.idle+C.tele+C.burst;
  t.cyc=(t.cyc+dt)%tot;
  const ph = t.cyc<C.idle ? 'idle' : t.cyc<C.idle+C.tele ? 'tele' : 'burst';
  if(ph==='burst'){
    if(t.ph!=='burst'){ t.set=new Set(); trKick(0.8,0.15); }
    for(const o of trEnts()){
      if(t.set.has(o.e)) continue;
      if(Math.hypot(o.e.x-t.x,o.e.y-t.y)<C.r){ t.set.add(o.e); trHurt(o, C.pct, '#e8eef4'); if(!S.hero||!S.run) return; }
    }
  }
  t.ph=ph;
}

/* ---------- 描画（ドット絵。整数ピクセルの矩形だけで描く） ---------- */
function trU(){ return Math.max(1, Math.round(TS/13)); }
function trPx(x,y,w,h,col){ ctx.fillStyle=col; ctx.fillRect(Math.round(x), Math.round(y), Math.max(1,Math.round(w)), Math.max(1,Math.round(h))); }
function trLite(x,y){   // 灯りの届き具合（暗い所では罠の絵も沈む。警告は対象外）
  if(window.CAVE && CAVE.lightAt){ const l=+CAVE.lightAt(x,y); return Math.max(0.3, Math.min(1, isFinite(l)?l:1)); }
  return 1;
}
function trSeen(x,y){ return typeof tileSeen!=='function' || tileSeen(x,y); }
function trOn(sx,sy,m){ const c=ctx.canvas; return sx>-m && sy>-m && sx<c.width+m && sy<c.height+m; }
function trTeleCircle(sx,sy,rad,w){
  ctx.fillStyle='rgba(255,90,70,'+(0.10+w*0.22)+')';
  ctx.beginPath(); pxArc(ctx,sx,sy,rad,0,7); ctx.fill();
  ctx.strokeStyle='rgba(255,120,100,'+(0.35+w*0.4)+')'; ctx.lineWidth=trU();
  ctx.beginPath(); pxArc(ctx,sx,sy,rad,0,7); ctx.stroke();
}
function trHash(i,j){ const v=Math.sin(i*127.1+j*311.7)*43758.5453; return v-Math.floor(v); }
function trCracks(sx,sy,rad,n,seed,col){   // 放射状のひび
  const u=trU();
  for(let i=0;i<n;i++){
    const a=trHash(seed,i)*6.283, L=rad*(0.5+trHash(i,seed)*0.5);
    for(let s=0;s<L;s+=u){ const j=Math.round(Math.sin(s*0.4+i)*u*0.8); trPx(sx+Math.cos(a)*s+(Math.abs(Math.cos(a))<0.7?j:0), sy+Math.sin(a)*s*0.8+(Math.abs(Math.cos(a))>=0.7?j:0), u, u, col); }
  }
}
function trRock(sx,sy){
  const w=TS*0.92, h=TS*0.8, u=trU();
  trPx(sx-w*0.5, sy+h*0.28, w, u*2, 'rgba(0,0,0,.35)');
  const rows=[[.45,'#8c8678'],[.75,'#7d7769'],[.95,'#6e695d'],[1,'#5f5b51'],[.8,'#4f4c44']];
  rows.forEach((r,k)=>{ const rw=w*r[0]; trPx(sx-rw/2, sy-h*0.5+k*h/5, rw, h/5+1, r[1]); });
  trPx(sx-w*0.3, sy-h*0.32, u*2, u, '#a39c8a'); trPx(sx+w*0.1, sy+h*0.02, u, u*2, '#3e3b35');
}
function drawTraps(camX,camY){
  if(!W.traps || !W.traps.length || !S.hero) return;
  const u=trU(), T_=W.trapT||0;
  ctx.save();
  for(const t of W.traps){
    const sx=Math.round(t.x*TS-camX), sy=Math.round(t.y*TS-camY);
    if(!trOn(sx,sy,TS*8)) continue;
    if(!trSeen(t.x,t.y) && t.k!=='gate') continue;
    const lite=trLite(t.x,t.y);
    ctx.globalAlpha=1;
    switch(t.k){
      case 'ceil':
        if(t.st==='armed'){
          ctx.globalAlpha=lite; trCracks(sx,sy,TS*0.35,4,t.x*7+t.y,'#3a372f');
          if(t.age<0.7){   // 時々こぼれる小石と土ぼこり
            const k=t.age/0.5;
            if(k<1){ trPx(sx+u*2, sy-TS*1.1*(1-k)-u, u, u, '#b0a894'); trPx(sx-u*3, sy-TS*0.8*(1-k)-u, u, u, '#9a9382'); }
            else{ const q=(t.age-0.5)/0.2; trPx(sx+u*(1+q*3), sy-u*2*q, u, u, 'rgba(170,160,140,'+(1-q)+')'); trPx(sx-u*(2+q*3), sy-u*q, u, u, 'rgba(170,160,140,'+(1-q)+')'); }
          }
        }else if(t.st==='tele'){
          const w=t.t/TRAPS.ceil.tele;
          ctx.fillStyle='rgba(0,0,0,'+(0.18+w*0.3)+')'; ctx.beginPath(); pxArc(ctx,sx,sy,TS*TRAPS.ceil.r*w,0,7); ctx.fill();
          trTeleCircle(sx,sy,TS*TRAPS.ceil.r,w);
        }else if(t.st==='rock'){ ctx.globalAlpha=Math.max(lite,0.55); trRock(sx,sy); }
        break;
      case 'floorc': {
        if(t.st==='gone') break;
        const k = t.st==='creak' ? t.t/TRAPS.floorc.creak : 0;
        const jx = t.st==='creak' ? Math.round(Math.sin(T_*60)*u*0.6*(0.4+k)) : 0;
        ctx.globalAlpha=Math.max(lite,0.5);
        ctx.fillStyle='rgba(20,18,14,'+(0.22+k*0.25)+')'; ctx.beginPath(); pxArc(ctx,sx+jx,sy,TS*TRAPS.floorc.r*(0.85+k*0.12),0,7); ctx.fill();
        trCracks(sx+jx,sy,TS*TRAPS.floorc.r*(0.75+k*0.3),7+Math.round(k*5),t.seed,k>0.6?'#0c0b09':'#26231d');
        if(t.st==='creak') for(let i=0;i<5;i++){ const a=trHash(i,t.seed)*6.28, r=TS*0.7*trHash(t.seed,i), f=(T_*2+i*0.3)%1; trPx(sx+Math.cos(a)*r, sy+Math.sin(a)*r+f*TS*0.5, u, u, '#7a7262'); }
        break; }
      case 'gate': {
        if(t.st==='broken'||t.st==='up'){ break; }
        ctx.globalAlpha=Math.max(lite,0.6);
        // 開いているときも見える溝（天井の切れ目）
        const c0=t.tiles[0], c1=t.tiles[1];
        const rx=Math.min(c0[0],c1[0])*TS-camX, ry=Math.min(c0[1],c1[1])*TS-camY;
        const rw=(Math.abs(c0[0]-c1[0])+1)*TS, rh=(Math.abs(c0[1]-c1[1])+1)*TS;
        if(t.st==='open' || t.st==='warn'){
          if(t.axis==='x'){ trPx(rx+rw/2-u, ry, u*2, rh, '#1a1814'); trPx(rx+rw/2-u*2, ry-u, u*4, u, '#4a463e'); trPx(rx+rw/2-u*2, ry+rh, u*4, u, '#4a463e'); }
          else{ trPx(rx, ry+rh/2-u, rw, u*2, '#1a1814'); trPx(rx-u, ry+rh/2-u*2, u, u*4, '#4a463e'); trPx(rx+rw, ry+rh/2-u*2, u, u*4, '#4a463e'); }
        }
        break; }
      case 'sand': {
        ctx.globalAlpha=lite;
        ctx.fillStyle='rgba(120,100,60,.22)'; ctx.beginPath(); pxArc(ctx,sx,sy,TS*0.7,0,7); ctx.fill();
        for(let i=0;i<8;i++){ const a=T_*(t.st==='tele'?5:1.2)+i*0.785, r=TS*(0.2+0.4*((i*0.37+T_*0.3)%1)); trPx(sx+Math.cos(a)*r, sy+Math.sin(a)*r*0.6, u, u, i%2?'#d8c088':'#a89058'); }
        trPx(sx-u, sy-u, u*2, u*2, '#5a4a2a');
        if(t.st==='tele'){ ctx.globalAlpha=1; trTeleCircle(sx,sy,TS*TRAPS.sand.trig*0.6,t.t/TRAPS.sand.tele); }
        break; }
      case 'flood': {
        ctx.globalAlpha=lite;
        trPx(sx-u*3, sy-u*3, u*6, u*6, '#1c2a34'); trPx(sx-u*2, sy-u*2, u*4, u*4, '#3a6a88'); trPx(sx-u, sy-u, u*2, u*2, '#9ad0e8');
        if(t.st==='tele'){
          ctx.globalAlpha=1; const w=t.t/TRAPS.flood.tele, L=TRAPS.flood.len*TS, Wd=TRAPS.flood.w*TS;
          ctx.fillStyle='rgba(255,90,70,'+(0.10+w*0.22)+')';
          const ax=t.dx>0?sx:t.dx<0?sx-L:sx-Wd/2, ay=t.dy>0?sy:t.dy<0?sy-L:sy-Wd/2;
          const rw=t.dx?L:Wd, rh=t.dy?L:Wd;
          ctx.fillRect(Math.round(ax),Math.round(ay),Math.round(rw),Math.round(rh));
          ctx.strokeStyle='rgba(255,120,100,'+(0.35+w*0.4)+')'; ctx.lineWidth=u; ctx.strokeRect(Math.round(ax)+0.5,Math.round(ay)+0.5,Math.round(rw),Math.round(rh));
          for(let i=0;i<TRAPS.flood.len;i++){   // 水の矢印
            const f=((i+ (T_*3)%1))*TS; const px=sx+t.dx*f, py=sy+t.dy*f;
            trPx(px-u, py-u, u*2, u*2, '#9ad0e8'); trPx(px-t.dx*u*2-Math.abs(t.dy)*u*2, py-t.dy*u*2-Math.abs(t.dx)*u*2, u, u, '#7fc3e0'); trPx(px-t.dx*u*2+Math.abs(t.dy)*u*2, py-t.dy*u*2+Math.abs(t.dx)*u*2, u, u, '#7fc3e0');
          }
        }
        break; }
      case 'root': {
        ctx.globalAlpha=lite;
        const k = t.st==='tele' ? t.t/TRAPS.root.tele : 0;
        ctx.fillStyle='rgba(30,22,12,.25)'; ctx.beginPath(); pxArc(ctx,sx,sy,TS*TRAPS.root.r*0.9,0,7); ctx.fill();
        for(let i=0;i<7;i++){
          const a=i*0.9+0.3, L=TS*TRAPS.root.r*(0.5+0.4*trHash(i,t.x)+k*0.25);
          for(let s=0;s<L;s+=u){ const wob=Math.round(Math.sin(s*0.35+i*2)*u); trPx(sx+Math.cos(a)*s+wob*Math.abs(Math.sin(a)), sy+Math.sin(a)*s*0.8+wob*Math.abs(Math.cos(a)), u, u, s<L*0.4?'#4a3420':'#6a4a2c'); }
        }
        if(t.st==='tele'){ ctx.globalAlpha=1; trTeleCircle(sx,sy,TS*TRAPS.root.r,k); }
        break; }
      case 'arrow': {
        ctx.globalAlpha=lite;
        trPx(sx-u*3, sy-u*3, u*6, u*6, '#5a574e'); trPx(sx-u*2, sy-u*2, u*4, u*4, t.st==='armed'?'#7a766a':'#4a473f'); trPx(sx-u, sy-u*2, u*2, u*4, '#3a372f');
        const slx=(t.slot[0]+0.5)*TS-camX, sly=(t.slot[1]+0.5)*TS-camY;   // 壁の矢の穴
        trPx(slx-u*2, sly-u*2, u*4, u*4, '#161412'); trPx(slx-u, sly-u, u*2, u*2, '#000');
        if(t.st==='tele'){
          ctx.globalAlpha=1; const w=t.t/TRAPS.arrow.tele;
          for(let s=0;s<t.len;s+=0.2){ trPx((t.sx+t.dx*s)*TS-camX-u, (t.sy+t.dy*s)*TS-camY-u, u*2, u*2, 'rgba(255,'+Math.round(90+w*30)+',70,'+(0.35+w*0.5)+')'); }
        }
        break; }
      case 'steam': {
        ctx.globalAlpha=lite;
        trPx(sx-u*3, sy-u*3, u*6, u*6, '#2a2622'); trPx(sx-u*2, sy-u*2, u*4, u*4, '#161412');
        for(let i=-1;i<=1;i++) trPx(sx+i*u*2-u/2, sy-u*2, u, u*4, '#4a4640');
        const C=TRAPS.steam;
        if(t.ph==='idle' && t.cyc>C.idle*0.6){ ctx.globalAlpha=lite*0.6; trPx(sx-u, sy-u*2-((T_*2)%1)*u*3, u*2, u, 'rgba(230,235,240,.6)'); }
        if(t.ph==='tele'){ ctx.globalAlpha=1; trTeleCircle(sx,sy,TS*C.r,(t.cyc-C.idle)/C.tele); }
        break; }
      case 'vanish': {
        const V=TRAPS.vanish, c=t.cyc, gone=c>=V.solid+V.fade;
        ctx.globalAlpha=1;
        if(gone){
          ctx.fillStyle='#050608'; ctx.beginPath(); pxArc(ctx,sx,sy,TS*V.r,0,7); ctx.fill();
          ctx.strokeStyle='rgba(180,190,200,.35)'; ctx.lineWidth=u; ctx.beginPath(); pxArc(ctx,sx,sy,TS*V.r,0,7); ctx.stroke();
        }else{
          const fade=c>=V.solid, k=fade?(c-V.solid)/V.fade:0;
          const flick = fade && (Math.floor(T_*14)%2===0);
          ctx.globalAlpha=flick?0.35:Math.max(lite,0.6);
          ctx.fillStyle='rgba(235,235,240,'+(0.10+k*0.1)+')'; ctx.beginPath(); pxArc(ctx,sx,sy,TS*V.r,0,7); ctx.fill();
          for(let i=0;i<10;i++){ const a=i*0.628, r=TS*V.r*(0.4+0.5*trHash(i,3)); trPx(sx+Math.cos(a)*r, sy+Math.sin(a)*r, u*2, u, 'rgba(250,250,255,.5)'); }
          if(fade){ ctx.globalAlpha=1; ctx.strokeStyle='rgba(255,100,80,'+(0.4+k*0.5)+')'; ctx.lineWidth=u*1.5; ctx.beginPath(); pxArc(ctx,sx,sy,TS*V.r,0,7); ctx.stroke(); }
        }
        break; }
    }
  }
  ctx.restore();
}

/* キャラの上に重ねるもの：格子・降る小石・蒸気・飛ぶ矢・足元の根・砂の暗がり */
function drawTrapsTall(camX,camY){
  if(!S.hero) return;
  const u=trU(), T_=W.trapT||0;
  ctx.save();
  for(const t of (W.traps||[])){
    const sx=Math.round(t.x*TS-camX), sy=Math.round(t.y*TS-camY);
    if(!trOn(sx,sy,TS*8)) continue;
    ctx.globalAlpha=1;
    if(t.k==='ceil' && t.st==='tele'){
      const w=t.t/TRAPS.ceil.tele;
      for(let i=0;i<9;i++){
        const a=trHash(i,t.x)*6.28, r=TS*TRAPS.ceil.r*0.9*trHash(t.y,i), f=Math.min(1,(w*1.6+trHash(i,5)*0.5)%1.2);
        trPx(sx+Math.cos(a)*r, sy+Math.sin(a)*r*0.8-TS*1.6*(1-f), u*(1+(i%3===0)), u*(1+(i%3===0)), i%2?'#b0a894':'#8a8474');
      }
      if(w>0.55){ const k=(w-0.55)/0.45, rr=TS*0.4*k; trPx(sx-rr, sy-TS*1.8*(1-k)-rr, rr*2, rr*2, '#6e695d'); }   // 落ちてくる大きな岩
    }
    else if(t.k==='gate' && (t.st==='warn' || t.st==='closed')){
      const c0=t.tiles[0], c1=t.tiles[1];
      const rx=Math.min(c0[0],c1[0])*TS-camX, ry=Math.min(c0[1],c1[1])*TS-camY;
      const rw=(Math.abs(c0[0]-c1[0])+1)*TS, rh=(Math.abs(c0[1]-c1[1])+1)*TS;
      const up = t.st==='warn' ? TS*0.9*(1-Math.min(1,t.t/TRAPS.gate.warn)) : 0;
      const shk = (t.st==='warn' ? Math.round(Math.sin(T_*80)*u) : (t.shake>0 ? Math.round(Math.sin(T_*90)*u) : 0));
      const worn = t.st==='closed' ? t.hits/TRAPS.gate.hits : 0;
      const bar=(px,py)=>{ trPx(px, py-TS*0.9-up, u, TS*0.9, '#6a6a74'); trPx(px, py-TS*0.9-up, u, u, '#a8a8b4'); trPx(px+u, py-TS*0.9-up+u, u, TS*0.9-u, '#3a3a42'); };
      if(t.axis==='x'){ const bx=rx+rw/2-u/2+shk; for(let i=0;i<8;i++) bar(bx, ry+(i+0.5)*rh/8); trPx(bx-u*2, ry-TS*0.9-up, u*5, u*2, '#4a4a54'); trPx(bx-u*2, ry+rh-TS*0.9-up, u*5, u*2, '#4a4a54'); }
      else{ const by=ry+rh/2+shk; for(let i=0;i<8;i++) bar(rx+(i+0.5)*rw/8, by); trPx(rx, by-TS*0.9-up, rw, u*2, '#4a4a54'); }
      if(worn>0.3){ trCracks(rx+rw/2, ry+rh/2-TS*0.4, TS*0.5, 2+Math.round(worn*4), t.x, '#1c1c22'); }
    }
    else if(t.k==='steam' && t.ph==='burst'){
      const C=TRAPS.steam, k=(t.cyc-C.idle-C.tele)/C.burst;
      for(let i=0;i<18;i++){
        const a=trHash(i,t.x)*6.28, r=TS*C.r*0.8*trHash(i,t.y), f=(k*1.4+trHash(i,9))%1;
        const s=u*(1+Math.round(f*2));
        ctx.globalAlpha=(1-f)*0.8;
        trPx(sx+Math.cos(a)*r, sy+Math.sin(a)*r*0.7-f*TS*1.1, s, s, i%3?'#eef2f6':'#c8d0d8');
      }
    }
    else if(t.k==='arrow' && t.st==='fly'){
      const ax=(t.sx+t.dx*t.s)*TS-camX, ay=(t.sy+t.dy*t.s)*TS-camY;
      for(let i=0;i<5;i++) trPx(ax-t.dx*i*u, ay-t.dy*i*u, u, u, i===0?'#e8e0d0':i<3?'#8a6a3a':'#c8c0b0');
      trPx(ax+t.dx*u, ay+t.dy*u, u, u, '#f0f0f0');
    }
    else if(t.k==='sand' && t.st==='tele'){
      const w=t.t/TRAPS.sand.tele;
      for(let i=0;i<14;i++){ const a=T_*6+i*0.45, r=TS*(0.9-w*0.5)*(0.4+0.6*trHash(i,1)); trPx(sx+Math.cos(a)*r, sy+Math.sin(a)*r*0.7-w*TS*0.5, u, u, i%2?'#e0c890':'#b09860'); }
    }
  }
  // 足元の根
  const roots=[]; if(P.rootT>0) roots.push(P); for(const a of livingParty()) if(a.rootT>0) roots.push(a);
  for(const e of roots){
    const ex=e.x*TS-camX, ey=e.y*TS-camY+TS*0.2;
    for(let i=0;i<8;i++){
      const a=i*0.785, L=TS*(0.35+0.25*trHash(i,e.x)), h=Math.min(1,(1.5-e.rootT)/0.25+0.3);
      for(let s=0;s<L*h;s+=u) trPx(ex+Math.cos(a)*(TS*0.3+s*0.6), ey+Math.sin(a)*(TS*0.18+s*0.3)-s*0.9, u, u, s<L*0.5?'#4a3420':'#6a4a2c');
    }
  }
  // 砂に巻かれる：視界が狭まる
  if(P.sandT>0){
    const dur=TRAPS.sand.dur, a=Math.max(0,Math.min(1,(dur-P.sandT)/0.3,P.sandT/0.6));
    const cx=P.x*TS-camX, cy=P.y*TS-camY, R=TS*(9-5.8*a);
    const g=ctx.createRadialGradient(cx,cy,R*0.25,cx,cy,R);
    g.addColorStop(0,'rgba(34,26,14,0)'); g.addColorStop(1,'rgba(34,26,14,'+(0.9*a)+')');
    ctx.globalAlpha=1; ctx.fillStyle=g; ctx.fillRect(-4000,-4000,9000,9000);
    ctx.fillStyle='rgba(34,26,14,'+(0.9*a)+')';
    for(let i=0;i<16;i++){ const f=(T_*1.6+i*0.19)%1; trPx(cx-R*1.2+f*R*2.4, cy+(trHash(i,2)-0.5)*R*1.4, u*2, u, i%2?'#d8c088':'#a89058'); }
  }
  ctx.restore();
}
