/* 仲間の踏み込みと被弾の反動をコマ撮りする（_gifbrk.mjs と同じ作り）。出力先は引数 */
import { chromium } from 'playwright'; import {install} from './_h.mjs';
const b=await chromium.launch({args:['--allow-file-access-from-files']});
const ctx=await b.newContext({viewport:{width:390,height:500}, deviceScaleFactor:1, hasTouch:true, isMobile:true});
const pg=await ctx.newPage(); const errs=[]; pg.on('pageerror',e=>errs.push(e.message));
await pg.clock.install();
await pg.goto('file://'+process.cwd()+'/proto/index.html'); await pg.clock.runFor(500);
await pg.clock.pauseAt(new Date(Date.now()+2000));
await install(pg);
await pg.evaluate(()=>{ S.debug={on:true,god:true}; TH.run(3,{seed:4}); setScreen('game');
  const a=TH.ally(3,'warrior',5); S.hero.party=[a]; a.x=P.x+1.2; a.y=P.y; a.hpNow=allyStats(a).maxHp*50; a.iframe=0;
  const e=W.enemies.find(x=>!x.boss); W.enemies=[e]; e.x=a.x+1.0; e.y=a.y; e.hp=e.maxHp=1e6; e.ms=0; P.atkCd=99; });
const out=process.argv[2]; let f=0;
for(let i=0;i<90;i++){ await pg.clock.runFor(33); await pg.evaluate(()=>{ P.atkCd=99; W.pops.length=0; }); await pg.screenshot({path:`${out}/f${String(f++).padStart(3,'0')}.png`}); }
console.log('frames',f,errs.slice(0,3)); await b.close();
