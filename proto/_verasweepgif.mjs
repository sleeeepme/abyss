/* ヴェラ第二形態の薙ぎ払い（eyesweep）を1/25秒刻みでコマ撮りする（/tmp/vsweep/f000.png…）。測定ハーネス扱い（掃引に入らない）。
   GIF にするのは python3 -I proto/_verasweepgif.py（PIL）。 */
import { chromium } from 'playwright';
import { install } from './_h.mjs';
import path from 'path'; import fs from 'fs';
const SLOW=Number(process.env.SLOW||1);   // 1＝実速（1/25秒刻み）／3＝1/3速のスロー（1/75秒刻み）
const OUT=SLOW>1?'/tmp/vsweep-slow':'/tmp/vsweep'; fs.rmSync(OUT,{recursive:true,force:true}); fs.mkdirSync(OUT,{recursive:true});
const b=await chromium.launch({args:['--allow-file-access-from-files']});
const ctx=await b.newContext({viewport:{width:700,height:640}, deviceScaleFactor:2, hasTouch:true, isMobile:true});
const pg=await ctx.newPage(); const errs=[]; pg.on('pageerror',e=>errs.push(e.message)); pg.on('console',m=>console.log('PAGE',m.text()));
await pg.goto('file://'+path.resolve('proto/index.html')); await pg.waitForTimeout(400);
await install(pg);
// 本編のループ（rAF）が盤面を進めないよう update を包む。進めるのは下で __go を立てた stepSim だけ（_shot_vera2.mjs と同じやり方）
await pg.evaluate(()=>{ const f=window.update; window.update=function(...a){ if(!window.__go) return; return f.apply(this,a); }; });
const info=await pg.evaluate(()=>{
  TH.run(10,{seed:44}); W.enemies.filter(x=>!x.boss).forEach(x=>x.dead=true); S.hero.party=[];
  setScreen('game'); TS=30;   // 実機（幅390）と同じ1マス30pxに固定する（広い画面で撮るので、扇の全体が入る）
  window.E=W.enemies.find(x=>x.uniqueBoss===10); bossChangeForm(E); if(S.run.formFx) S.run.formFx=null;
  E.moveCd=99; E.cd=99; E.recover=0; E.hit=0; E.hp=E.maxHp; E.revealed=true; W.seen.forEach(r=>r.fill(1));
  E.parts.forEach(p=>partHit(E,1e9,0,0,p)); E.down=0; E.broken=0; E.brk=0; E.cast=null; E.moveCd=99;
  E.x=W.fl.W/2; E.y=(W.fl.H-1)/2+.5;
  // 主人公は東 5.2 マス（光線の通り道）に立ったまま。仲間を置くと6回当たって倒れ、盤面が止まって撮れないので置かない
  P.x=E.x+5.2; P.y=E.y-0.5; P.invuln=0;
  S.debug={on:true,god:true};
  window._hold=()=>{ P.vx=P.vy=0; };
  E.sweepCd=0.05;
  return {TS, w:innerWidth, h:innerHeight, dpr:devicePixelRatio};
});
console.log(info);
let f=0, castSeen=false; const states=[];
const R=290;   // 切り抜きの半径(css px)
let eyeShot=false;
let tail=0;
for(let i=0;i<2000*SLOW && f<150*SLOW;i++){
  const c=await pg.evaluate((SLOW)=>{
    _hold(); FEEL.slow=0; FEEL.slowScale=1; window.__go=true; stepSim(1/(25*SLOW),{dt:1/(25*SLOW)}); window.__go=false; draw();
    const cam={x:P.x*TS-innerWidth/2, y:P.y*TS-innerHeight/2};
    const st=E.cast?'tele':(S.run.sweepFx?'freeze':(E.sweep?'beam':(W.fx.some(q=>q.t==='sweepmines')?'boom':'idle')));
    if(E.cast && !window._pm){ window._pm=1; console.log('cast', E.cast.max, E.teleMul); } return {x:E.x*TS-cam.x, y:E.y*TS-cam.y, ey:(E.y+BOSS_MOVES.eyesweep.eyeOy)*TS-cam.y, st, leg:E.sweep?E.sweep.leg:-1, ang:E.sweep?eyesweepAngle(E.sweep):0, hp:S.hero.hpNow, swt:E.sweep?+E.sweep.t.toFixed(3):-1, nfx:W.fx.filter(q=>q.t==="sweepmines").length};
  }, SLOW);
  if(!castSeen && c.st==='idle') continue;       // 溜めが始まるまで
  castSeen=true;
  const x=Math.max(0,Math.min(700-2*R, c.x-160)), y=Math.max(0,Math.min(640-2*R, c.y-R));
  await pg.waitForTimeout(70);
  await pg.screenshot({path:`${OUT}/f${String(f++).padStart(3,'0')}.png`, clip:{x, y, width:2*R, height:Math.min(2*R,640)}});
  states.push(c.st);
  if(states.includes('beam') && c.st==='idle' && ++tail>25*SLOW) break;     // 爆発が消えてから隙の1秒ぶん撮って終わり
  if(!eyeShot && c.st==='beam' && c.leg===0 && states.filter(q=>q==='beam').length===4){      // 光線が出て少し経った所：目のあたりを撮る
    eyeShot=true; await pg.screenshot({path:`${OUT}/eye.png`, clip:{x:c.x-70, y:c.ey-60, width:140, height:120}}); }
}
fs.writeFileSync(`${OUT}/states.json`, JSON.stringify(states));
console.log('frames',f,errs.slice(0,3)); console.log(states.map((x,i)=>i+':'+x[0]).join(' ')); await b.close();
