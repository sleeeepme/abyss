/* 試練の終わりと遺物が落ちる演出をコマ撮りする（_gifbrk.mjs と同じ作り）。出力 /tmp/ms/gr/f###.png */
import { chromium } from 'playwright'; import {install} from './_h.mjs';
const b=await chromium.launch({args:['--allow-file-access-from-files']});
const ctx=await b.newContext({viewport:{width:390,height:700}, deviceScaleFactor:1, hasTouch:true, isMobile:true});
const pg=await ctx.newPage(); const errs=[]; pg.on('pageerror',e=>errs.push(e.message));
await pg.clock.install();
await pg.goto('file://'+process.cwd()+'/proto/index.html'); await pg.clock.runFor(500);
await pg.clock.pauseAt(new Date(Date.now()+2000));
await install(pg);
await pg.evaluate(()=>{ S.debug={on:true,god:true}; TH.run(4,{seed:5}); setScreen('game'); S.relics=[]; W.enemies=W.enemies.filter(e=>e.boss&&false);
  P.atkCd=99; S.run.trial={t:0.05,max:30,bane:null,wave:99,kills:0,x:P.x+2,y:P.y-1}; });
const out=process.argv[2]||'/tmp/ms/gr'; let f=0;
for(let i=0;i<70;i++){ await pg.clock.runFor(33); await pg.evaluate(()=>{ P.atkCd=99; }); await pg.screenshot({path:`${out}/f${String(f++).padStart(3,'0')}.png`}); }
console.log('frames',f,errs.slice(0,3), await pg.evaluate(()=>W.drops.filter(d=>d.relic).length)); await b.close();
