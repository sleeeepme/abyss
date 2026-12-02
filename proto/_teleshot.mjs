/* 予兆の撮影。使い方：node proto/_teleshot.mjs <出力の接頭辞>（カレントのワークツリーの index.html を撮る） */
import { boot, install } from './_h.mjs';
const pre = process.argv[2] || '/tmp/tele/shot';
const {b, pg} = await boot(); await install(pg);
const scenes = [
  ['frog_slam',   5, 0, 'slam'], ['frog_cleave', 5, 0, 'cleave'],
  ['vera1_beam', 10, 1, 'beam'], ['vera1_burst', 10, 1, 'burst'],
  ['vera2_scuttle',10,2,'scuttle'], ['vera2_cage',10,2,'cage'], ['vera2_stomp',10,2,'stomp'],
  ['hill_venom', 15, 0, 'venom'], ['hill_gulp', 15, 0, 'gulp'], ['hill_gravel', 15, 0, 'gravel'],
  ['brecht_tentacle', 20, 0, 'tentacle'], ['brecht_pinch', 20, 0, 'pinch'], ['brecht_ink', 20, 0, 'ink'],
  ['mareth_reach', 30, 0, 'reach'], ['mareth_confuse', 30, 0, 'confuse'], ['mareth_giveall', 30, 0, 'giveall'],
];
for(const [name,d,form,id] of scenes){
  const ok = await pg.evaluate(([d,form,id])=>{
    TH.run(d,{seed:44}); W.enemies.filter(x=>!x.boss).forEach(x=>x.dead=true); S.hero.party=[]; TH.immortal();
    W.seen.forEach(r=>r.fill(1));
    const E=W.enemies.find(x=>x.boss); if(!E) return 'noboss';
    if(form===2){ bossChangeForm(E); if(S.run.formFx) S.run.formFx=null; }
    E.moveCd=99; E.cd=99; E.recover=0; E.hit=0; W.fx.length=0;
    E.x=P.x+2.2; E.y=P.y-0.3;
    if(id==='scuttle'){ E.x=P.x+5; E.y=P.y; }
    try{ bossBeginCast(E,id,{x:P.x,y:P.y},false); }catch(e){ return 'err '+e.message; }
    if(!E.cast) return 'nocast';
    E.cast.t=E.cast.max*0.45;
    for(let i=0;i<2;i++){ draw(); updateHUD(); }
    return 'ok';
  },[d,form,id]);
  if(ok!=='ok'){ console.log(name,ok); continue; }
  await pg.waitForTimeout(120);
  await pg.screenshot({path:`${pre}_${name}.png`});
}
// 雑魚：固有技の印と通常の予兆リング
for(const [name,d,famId] of [['zako_stone',5,null],['zako_ring',3,null]]){
  const r = await pg.evaluate(([name,d])=>{
    TH.run(d,{seed:12}); W.seen.forEach(r=>r.fill(1)); S.hero.party=[]; TH.immortal();
    const en=W.enemies.filter(x=>!x.boss&&!x.dead).slice(0,6);
    en.forEach((e,i)=>{ e.x=P.x+2.2+Math.cos(i*1.05)*2.2; e.y=P.y+Math.sin(i*1.05)*2.0; e.cd=99; e.atkV=0; });
    W.enemies=en;
    if(name==='zako_ring'){ en.forEach(e=>{ e.tele=e.arch.tele*0.5; e.state='atk'; }); }
    else{
      const fams=Object.keys(STONE_MOVES); let k=0, fin=[];
      en.forEach((e,i)=>{ const fam=STONE_MOVES[fams[i%fams.length]]; const ar=Object.keys(fam); const a=ar[i%ar.length];
        e.fam=Object.assign({},e.fam,{id:fams[i%fams.length]}); e.arch=Object.assign({},e.arch,{id:a});
        const m=STONE_MOVES[e.fam.id][e.arch.id]; if(m && beginStoneMove(e,m,{x:P.x,y:P.y})){ e.tele=m.wind*0.45; fin.push(e.fam.id+':'+a+':'+m.kind); } });
      return 'stone '+fin.join();
    }
    return 'ring';
  },[name,d]);
  console.log(name,r);
  await pg.evaluate(()=>{ for(let i=0;i<2;i++){ draw(); updateHUD(); } });
  await pg.waitForTimeout(120); await pg.screenshot({path:`${pre}_${name}.png`});
}
await b.close();
