import { chromium } from 'playwright'; import path from 'path'; import {install} from '/root/tr/proto/_h.mjs';
const b=await chromium.launch({args:['--allow-file-access-from-files']});
const ctx=await b.newContext({viewport:{width:390,height:700}, deviceScaleFactor:1, hasTouch:true, isMobile:true});
const pg=await ctx.newPage(); const errs=[]; pg.on('pageerror',e=>errs.push(e.message));
await pg.clock.install();
await pg.goto('file:///root/tr/proto/index.html'); await pg.clock.runFor(500);
await pg.clock.pauseAt(new Date(Date.now()+2000));   // 撮影の間に時計が進まないよう止める（以後は runFor だけで進む）
await install(pg);
await pg.evaluate(()=>{ S.debug={on:true,god:true}; TH.run(20,{seed:3}); setScreen('game');
  const e=W.enemies.find(x=>x.boss); P.x=e.x-5; P.y=e.y+0.5; e.x=P.x+2.0; e.y=P.y-0.6; for(const b of W.enemies) if(b.boss){ b.maxHp=b.hp=1e9; } });
await pg.evaluate(()=>{ P.atkCd=99; W.fx=W.fx.filter(f=>f.t!=='bolt'); });
await pg.clock.runFor(1200);
let f=0; const shot=async()=>{ await pg.evaluate(()=>{ W.pops.length=0; P.atkCd=99; }); await pg.screenshot({path:`/tmp/ms/gf/f${String(f++).padStart(3,'0')}.png`}); };
for(let i=0;i<8;i++){ await pg.clock.runFor(33); await shot(); }
await pg.evaluate(()=>{ const e=W.enemies.find(x=>x.boss); duelInit(e); P.vx=0; P.vy=0; bossBreak(e); });
for(let i=0;i<75;i++){ await pg.clock.runFor(33); await shot(); }
console.log('frames',f,errs.slice(0,3)); await b.close();
