/* --font の先頭を BestTenDOT／AbyssDot に切り替えて、画面ごとに文字を持つ要素の大きさを比べる。測定ハーネス扱い */
import { boot, install } from './_h.mjs';
const {b, pg} = await boot(); await install(pg);
await pg.evaluate(async()=>{ await document.fonts.load('20px AbyssDot'); await document.fonts.load('20px BestTenDOT'); });
const OLD='"BestTenDOT","AbyssDot","Misaki",-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP",sans-serif';
const NEW='"AbyssDot","BestTenDOT","Misaki",-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP",sans-serif';
const screens=['title','town','char','shop','stash','upg','bld','tavern','mem','gacha','game','stat','bag'];
const out={};
for(const sc of screens){
  const shots={};
  for(const [k,f] of [['old',OLD],['new',NEW]]){
    shots[k]=await pg.evaluate(async([sc,f])=>{
      document.documentElement.style.setProperty('--font',f);
      try{
        if(sc==='game'||sc==='stat'||sc==='bag'){ if(!S.run) TH.run(5,{seed:21}); setScreen('game'); TH.immortal(); stepSim(0.3,{draw:true}); updateHUD();
          if(sc==='stat') openStat(); if(sc==='bag') { try{ closeStat(); }catch(e){} openBag&&openBag(); } }
        else { try{ closeStat(); }catch(e){} setScreen(sc); }
      }catch(e){ return {err:String(e)}; }
      await new Promise(r=>setTimeout(r,250));
      const vis=[...document.querySelectorAll('body *')].filter(e=>{ const r=e.getBoundingClientRect(); const cs=getComputedStyle(e);
        return r.width>0&&r.height>0&&cs.visibility!=='hidden'&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()); });
      return vis.map(e=>{ const r=e.getBoundingClientRect(); const cs=getComputedStyle(e);
        return {id:(e.id?'#'+e.id:'')+'.'+String(e.className).split(' ')[0]+'|'+e.tagName+'|'+e.textContent.trim().slice(0,14), w:Math.round(r.width), h:Math.round(r.height), x:Math.round(r.x), y:Math.round(r.y), of:e.scrollWidth>e.clientWidth+1, bold:parseInt(cs.fontWeight)>=600}; });
    },[sc,f]);
  }
  if(shots.old.err||shots.new.err){ out[sc]={err:shots.old.err||shots.new.err}; continue; }
  const diffs=[];
  const m=new Map(shots.old.map(o=>[o.id,o]));
  for(const n of shots.new){ const o=m.get(n.id); if(!o) continue;
    if(Math.abs(o.h-n.h)>2 || (n.of&&!o.of) || Math.abs(o.y-n.y)>2) diffs.push({id:n.id,old:[o.w,o.h,o.y],new:[n.w,n.h,n.y],of:n.of&&!o.of}); }
  out[sc]={n:shots.new.length, bold:shots.new.filter(e=>e.bold).length, diffs:diffs.slice(0,15), nd:diffs.length};
}
console.log(JSON.stringify(out,null,1));
await b.close();
