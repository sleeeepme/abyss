/* ヴェラ第二形態の新技の予兆の撮影（2026-11-30）。使い方: node proto/_shot_vera2.mjs → /tmp/vera2_*.png */
import { boot, install } from './_h.mjs';
const {b, pg} = await boot(); await install(pg);
await pg.evaluate(()=>{ for(const n of ['update','stepSim']){ const f=window[n]; if(typeof f==='function'){ window['__'+n]=f; window[n]=function(...a){ if(window.__hold && !window.__go) return; return f.apply(this,a); }; } } });   // 撮る瞬間は盤面の進行を止める（描画だけ回る）
const prep = async (id, px, py, until) => {
  await pg.evaluate(([id, px, py, until]) => {
    window.__hold=false; window.__go=true; TH.run(10,{seed:44}); W.enemies.filter(x=>!x.boss).forEach(x=>x.dead=true); S.hero.party=[]; TH.immortal();
    const E=W.enemies.find(x=>x.uniqueBoss===10); bossChangeForm(E); if(S.run.formFx) S.run.formFx=null; E.revealed=true;
    E.moveCd=99; E.cd=99; E.recover=0; W.fx.length=0; W.seen.forEach(r=>r.fill(1));
    const cy=(W.fl.H-1)/2+.5; E.x=W.fl.W/2-5; E.y=cy; P.x=E.x+px; P.y=E.y+py;
    bossBeginCast(E,id,{x:P.x,y:P.y},false);
    while(E.cast && (E.cast.max-E.cast.t) < until) stepSim(1/30);
    for(let i=0;i<3;i++){ draw(); updateHUD(); }
    window.__go=false; window.__hold=true;
  }, [id, px, py, until]);
  await pg.waitForTimeout(250);
};
await prep('scuttle', 7, 0.3, 0.7);  await pg.screenshot({path:'/tmp/vera2_scuttle.png'});
await prep('cage', 6, 0, 0.9);       await pg.screenshot({path:'/tmp/vera2_cage_tele.png'});
await pg.evaluate(()=>{ window.__go=true; const E=W.enemies.find(x=>x.uniqueBoss===10); while(E.cast) stepSim(1/30); for(let i=0;i<8;i++) stepSim(1/30); for(let i=0;i<3;i++){ draw(); updateHUD(); } window.__go=false; });
await pg.waitForTimeout(250); await pg.screenshot({path:'/tmp/vera2_cage_rocks.png'});
await prep('stomp', 2.5, 1.5, 0.85); await pg.screenshot({path:'/tmp/vera2_stomp.png'});
await b.close();
