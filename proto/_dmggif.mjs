/* ダメージ数字の見本：字の一覧（output/dmgfont-sheet.png）、出る様子（output/dmg-compare.gif）、途中の静止画（output/dmg-still.png）。測定ハーネス扱い */
import { boot, install } from './_h.mjs';
import fs from 'fs';
import { execSync } from 'child_process';
const {b, pg} = await boot(); await install(pg);
// 字の一覧（8倍）
const sheet=await pg.evaluate(()=>{
  const keys=Object.keys(DMGFONT), Z=8, cols=12, cell=9, rows=Math.ceil(keys.length/cols);
  const c=document.createElement('canvas'); c.width=cols*cell*Z+Z; c.height=(rows*cell+1)*Z; const x=c.getContext('2d');
  x.fillStyle='#5a7f88'; x.fillRect(0,0,c.width,c.height); x.imageSmoothingEnabled=false;
  keys.forEach((k,i)=>{ const bm=dmgFontBitmap(k,'#ffffff'); x.drawImage(bm,(i%cols)*cell*Z+Z,(Math.floor(i/cols)*cell+1)*Z,bm.width*Z,bm.height*Z); });
  const nums=dmgFontBitmap('1234567890','#ffffff'), crit=dmgFontBitmap('128','#ffd84a'), hero=dmgFontBitmap('-14','#ff6a5a'), heal=dmgFontBitmap('+9','#7fe08a');
  return c.toDataURL();
});
fs.mkdirSync('output',{recursive:true});
fs.writeFileSync('output/dmgfont-sheet.png', Buffer.from(sheet.split(',')[1],'base64'));
// 戦闘の様子
const info=await pg.evaluate(()=>{
  TH.run(3,{seed:21}); TH.floor(3); TH.immortal(); { const keep=W.enemies.find(e=>!e.boss)||W.enemies[0]; W.enemies.length=0; if(keep){ W.enemies.push(keep); window._foe=keep; } } setScreen('game'); W.fx=[]; W.pops=[];
  stepSim(0.3,{draw:true});
  const e=W.enemies[0]; return {n:W.enemies.length};
});
const dir='/tmp/dmgf'; fs.rmSync(dir,{recursive:true,force:true}); fs.mkdirSync(dir,{recursive:true});
const N=48; // 1/20秒 ×48 = 2.4秒
let still=false;
for(let i=0;i<N;i++){
  const c=await pg.evaluate((i)=>{
    const f=window._foe; if(f){ f.x=P.x+1.6; f.y=P.y; f.hp=f.maxHp||9999; f.cd=9; f.vx=f.vy=0; } const ex=P.x+1.6, ey=P.y;
    if(i===2) pop(ex,ey-0.3,10,'#fff');
    if(i===14){ [0,1,2,3,4].forEach(k=>pop(ex,ey-0.3,1,'#fff')); }
    if(i===26) pop(ex,ey-0.3,34,'#ffd06a','',true);
    if(i===32) pop(P.x,P.y-0.4,6,'#fff','',false,false), (W.pops[W.pops.length-1].player=true);
    if(i===38) pop(P.x,P.y-0.5,12,'#7fe0c0','+');
    if(i>0) TH.step(1/20);
    P.vx=P.vy=0; draw();
    return {x:Math.round(innerWidth/2+0.8*TS), y:Math.round(innerHeight/2-0.3*TS), TS};
  }, i);
  const clip={x:Math.max(0,c.x-90),y:Math.max(0,c.y-100),width:180,height:140};
  await pg.screenshot({path:`${dir}/f${String(i).padStart(3,'0')}.png`, clip});
  if(i===4) fs.copyFileSync(`${dir}/f004.png`,'output/dmg-still.png');
}
// 会心のバウンスを 1/3 速で（1/60 秒ごとに撮り、20fps で再生）
const dir2='/tmp/dmgf2'; fs.rmSync(dir2,{recursive:true,force:true}); fs.mkdirSync(dir2,{recursive:true});
for(let i=0;i<40;i++){
  const c=await pg.evaluate((i)=>{
    const f=window._foe; if(f){ f.x=P.x+1.6; f.y=P.y; f.hp=f.maxHp||9999; f.cd=9; f.vx=f.vy=0; } const ex=P.x+1.6, ey=P.y;
    if(i===0){ W.pops=[]; pop(ex,ey-0.3,34,'#ffd06a','',true); }
    if(i>0) TH.step(1/60);
    P.vx=P.vy=0; draw();
    return {x:Math.round(innerWidth/2+0.8*TS), y:Math.round(innerHeight/2-0.3*TS)};
  }, i);
  await pg.screenshot({path:`${dir2}/f${String(i).padStart(3,'0')}.png`, clip:{x:Math.max(0,c.x-90),y:Math.max(0,c.y-100),width:180,height:140}});
}
await b.close();
execSync(`ffmpeg -y -loglevel error -framerate 20 -i ${dir2}/f%03d.png -vf "scale=720:-1:flags=neighbor,split[a][b];[a]palettegen[p];[b][p]paletteuse" output/dmg-crit-slow.gif`);
execSync(`ffmpeg -y -loglevel error -framerate 20 -i ${dir}/f%03d.png -vf "scale=720:-1:flags=neighbor,split[a][b];[a]palettegen[p];[b][p]paletteuse" output/dmg-compare.gif`);
console.log('ok');
