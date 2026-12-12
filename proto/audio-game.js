/* Load last, after feel/dash/save wrappers. All original return values are preserved. */
(() => {
  'use strict';
  const A=window.ABYSS_AUDIO;if(!A)return;
  /* 音の出どころ：主人公からの距離と、左右の位置（pan。7マス横で ±0.7 まで。2026-11-14） */
  const where=(e,ally=false)=>{const ok=e&&e!==P&&Number.isFinite(e.x)&&Number.isFinite(e.y);return {ally,distance:ok?Math.hypot(e.x-P.x,e.y-P.y):0,pan:ok?Math.max(-.7,Math.min(.7,(e.x-P.x)/10)):0};};
  const emit=(id,o)=>{try{A.emit(id,o);}catch{}};
  const wrap=(name,after,before)=>{const f=window[name];if(typeof f!=='function')return;window[name]=function(...args){let old;try{old=before?.(...args);}catch{}const result=f.apply(this,args);try{after(args,result,old);}catch{}return result;};};
  /* 意味のある音は、ボタンの処理が終わってから（画面の切替の A.stop に消されないように）鳴らす */
  let semAt=-Infinity,levelAt=-Infinity,sceneAt=-Infinity;
  const later=(id,o)=>{semAt=performance.now();setTimeout(()=>emit(id,o),0);};
  const landSeen=new WeakSet(),fellSeen=new WeakSet();
  const attack=st=>st.proj==='arrow'?'arrow':st.proj?'magic':st.dmgType==='blunt'?'blunt':'slash';
  wrap('playerAttack',(_,r,cd)=>{if(cd<=0&&P.atkCd>0)emit(attack(stats(S.hero)));},()=>P.atkCd);
  wrap('allyAttack',([a,st],r,shots)=>{if(a.shots!==shots)emit(attack(st),where(a,true));},a=>a.shots);
  // The visual hit hook runs only on a landed hit; passive damage ticks stay silent.
  wrap('feelImpact',([target,src,crit])=>{if(target===P)return; if(target?.arch)emit(crit?'critical':'hit',where(target,src!==P));});
  wrap('hitPlayer',(_,blocked)=>{if(blocked===false)emit(P.guard&&stats(S.hero).hasShield?'guard':'hurt');});
  wrap('feelPerfect',()=>emit('parry'));
  /* 敵の攻撃（2026-10-29 ユーザー指定「敵の攻撃時にもSEを作ってほしい」）。出た瞬間に鳴らす（当たったかどうかは被弾の音が受け持つ）。
     遠い敵ほど小さく（where の距離）。たくさんの敵が同時に振っても、音ごとの間隔（cooldown）で間引かれる。 */
  const FOE={swing:'foeSwing',shot:'foeShot',bow:'foeBow',lunge:'foeLunge',bell:'foeBell'};
  wrap('feelFoeAttack',([e,kind])=>{const id=FOE[kind];if(id)emit(id,where(e));});
  const BOSS_SFX={slam:'foeHeavy',burst:'foeHeavy',wave:'foeHeavy',pillars:'foeHeavy',cleave:'foeCleave',charge:'foeLunge',beam:'foeBeam',tentacle:'foeCleave',grab:'foeLunge',ink:'foeShot',pinch:'foeSwing',bubble:'foeShot',roll:'foeLunge',
    /* 遺構のヒル（2026-11-16） */ gravel:'foeThud',venom:'foeSpray',gulp:'foeBite',spawn:'foeSpit',boulder:'foeRumble',
    /* ブレヒトの掛け合いと合体 */ anvil:'foeClang',throw:'foeHeavy',splitslam:'foeHeavy',inout:'foeCleave',inkbubble:'foeShot',spinroll:'foeLunge',
    /* 施しのマレット（2026-11-16。音は今ある物の流用） */ offer:'foeSpit',hands:'foeRumble',reach:'foeThud',lightfall:'foeBeam',confuse:'foeHeavy',giveall:'foeHeavy',hourglass:'foeClang',
    /* 礫の狩人（ヴェラ第二形態・2026-11-30。音は今ある物の流用） */ scuttle:'foeLunge',cage:'foeHeavy',stomp:'foeHeavy',eyesweep:'foeBeam'};
  wrap('resolveBossMove',([e],r,o)=>{const s=o&&!o.follow&&BOSS_SFX[o.id];if(s)emit(s,where(e));},e=>e&&e.cast&&{id:e.cast.id,follow:!!e.cast.follow});   // 相方の構え（follow）は鳴らさない
  /* 溜め始め：ヒルは喉が鳴る（吸い込みは吸う音が溜めの間ずっと続く） */
  const CAST_SFX={gravel:'foeGurgle',venom:'foeGurgle',spawn:'foeGurgle',boulder:'foeGurgle',gulp:'foeInhale'};
  wrap('bossBeginCast',([e,id])=>{const s=CAST_SFX[id];if(s)emit(s,where(e));});
  /* 技の途中の出来事：絵（feelPixelArt）が出た瞬間に鳴らす */
  const ART_SFX={bl_shatter:'foeHeavy',bl_hatch:'foeHatch',bl_choke:'foeChoke',bb_ff:'foeClang',bb_death:'foeFoam'};
  wrap('feelPixelArt',([id,x,y])=>{const s=ART_SFX[id];if(s)emit(s,where({x,y}));});
  wrap('brechtPurge',([e],r,was)=>{if(!was&&e&&e.brecht&&e.brecht.purged)emit('foeShatter',where(e));},e=>!!(e&&e.brecht&&e.brecht.purged));   // 鎧が砕ける
  wrap('stompImpact',([e,st])=>emit('foeHeavy',where(st)));   // 地団駄の1回ごと（最後の回は resolveBossMove の stomp も重なって大きく鳴る）
  wrap('zakoBurst',([e])=>emit('foeHeavy',where(e)));
  wrap('tapDash',(_,success)=>{if(success)emit('dash');});
  wrap('feelWeaponArtStart',([ent])=>emit('skill',where(ent,ent!==P)));
  wrap('feelUltimate',([ent])=>emit('skill',where(ent,ent!==P)));
  // Ordinary enemy deaths only after dead changes; phase transitions are not kills.
  wrap('killEnemy',([e,ally],r,was)=>{if(!was&&e.dead)emit(e.boss?'boss':'kill',where(e,e.boss?false:!!ally));},e=>e.dead);
  /* 技の閃き（2026-11-14）。電球が出た瞬間に鳴らす（音の中で、灯る瞬間に「ピコーン」が来る）。
     主人公は時間が緩む（feelSlow 0.35秒・0.35倍）ぶん、灯るのが 0.45 秒後。仲間は 0.22 秒後 */
  wrap('artFlashFx',([x,y,def,ent])=>{const o=where(ent);o.variant=(!ent||ent===P)?'hero':'ally';emit('flash',o);});
  wrap('die',(_,r,count)=>{if(S.deaths>count)emit('death');},()=>S.deaths);
  wrap('autoPickup',(_,r,n)=>{if(W.drops.length<n)emit('pickup');},()=>W.drops.length);
  wrap('useConsum',(_,ok)=>{if(ok)emit('heal');});
  wrap('onLevelUp',([h,self])=>{if(self)emit('level');},([h,self])=>{if(self)levelAt=performance.now();});   // 先に印を付ける（中で出る Lv の帯の通知音を鳴らさない）
  /* ---------- 場面の音（2026-10-25 「低い響き」）----------
     穴に落ちる：次の階へ入るとき（ポータルから現れるときは今までの階層移動の音）と、根の層の踏み外し。
     穴から落ちてくる：一行の落下（W.dropIn）が始まった瞬間に、人数ぶんの着地が入った音を1つ鳴らす
     （音の中の着地の時刻＝主人公 0.48秒、仲間 0.13秒ずつ遅れ。ゲームの DROPIN と同じ）。
     咆哮：ヴェラの第二形態の咆哮（bossFormRoar）と、決闘のボスが段階で吠えるとき（duelPhase）。 */
  wrap('enterFloor',([d,opt])=>{later((opt&&opt.atPortal&&W.portal)?'floor':'fall');sceneAt=performance.now();});
  wrap('tickPits',()=>{if(P.fallAnim&&!fellSeen.has(P.fallAnim)){fellSeen.add(P.fallAnim);emit('fall');}});
  wrap('tickDropIn',(_,r,d)=>{if(d&&d.kind!=='portal'&&d.t>=0&&!landSeen.has(d)){landSeen.add(d);emit('land',{variant:d.list.length});sceneAt=performance.now();}},()=>W.dropIn);
  wrap('bossFormRoar',()=>emit('roar'));
  wrap('bossDeathRoar',()=>emit('roar'));   // 合体したブレヒトの最期の咆哮（泡になる直前）
  wrap('bossFormShatter',([e])=>emit('foeHeavy',where(e)));   // 変身の殻が割れる
  wrap('duelPhase',([e],r,old)=>{if(e&&e.roar>0&&!(old>0))emit('roar');},e=>e&&e.roar);
  /* ---------- UIの意味のある音 ----------
     押したボタンの汎用音（選択）より、何が起きたかの音を優先する：買えた／払えた、できなかった、装備した、知らせが出た。
     どちらも同じ1回の操作で起きるので、意味のある音を鳴らしたら、その操作の汎用音は鳴らさない（semAt）。 */
  wrap('buyFromMerchant',(_,r)=>later(r&&r.ok?'buy':'deny'));
  wrap('doUpgrade',(_,r)=>later(r?'buy':'deny'));
  wrap('wearOnHero',()=>later('equip'));
  wrap('wearOnAlly',(_,ok)=>later(ok===false?'deny':'equip'));
  wrap('bannerNow',([t,sub,col])=>{const now=performance.now();
    if(typeof NOTIF_URGENT_COL!=='undefined'&&col===NOTIF_URGENT_COL)return;
    if(now-levelAt<2500||now-sceneAt<1500)return;            // レベルアップ・階に入った音と重ねない
    emit('notify');});
  wrap('setScreen',()=>A.stop());
  wrap('openAd',()=>A.stop());
  /* BGM（2026-10-22）。拠点（潜っていない間）は拠点の曲、潜っている間は層の曲（石・水・根）、中ボス戦はその曲、ヴェラの第二形態はその曲。タイトル・広告中は止める。
     画面の切り替わり方が多い（死亡・帰還・各メニュー）ので、決まった間隔で「今どこか」を見て合わせる。 */
  /* 中ボス戦（5・15・25…階、bossTier==='mid'）。階に入っただけでは替えない——ボスは一撃入れるまで正体を伏せているので、
     「戦いが始まった」と分かる時に替える：正体が割れた（revealed）か、BOSS_NEAR マス以内まで近づいたとき。
     一度始まったらその個体が倒れるまで続ける（離れても戻さない）。倒したら層の曲へ戻る。
     覚えておくのは音の側の WeakSet（敵の中身には書かない＝保存や判定に混ざらない）。 */
  const BOSS_NEAR=6, fought=new WeakSet();
  const midBossFight=()=>{
    if(S.run.bossTier!=='mid'||!W||!W.enemies)return false;
    const b=W.enemies.find(e=>e.boss&&!e.dead);if(!b)return false;
    if(!fought.has(b)&&(b.revealed||Math.hypot(b.x-P.x,b.y-P.y)<=BOSS_NEAR))fought.add(b);
    return fought.has(b);
  };
  /* 大ボスの第二形態の曲（2026-10-23）。第二形態は部位（e.parts）を持つ——第一形態には無い。
     その階に入った時点で曲を取ってきて解いておく（変わった瞬間に鳴らしたい）。倒したら層の曲へ戻る。 */
  const FORM2_BGM={10:'vera2'};
  /* 層の曲（2026-11-25：水の層・根の層を追加）と、戦闘中バトル版（タイミング同期移行） */
  const ZONE_BGM={stone:'stone',sump:'sump',root:'root'};
  const ZONE_BATTLE_BGM={stone:'stone_battle',sump:'sump_battle',root:'root_battle'};
  const COMBAT_HOLD_MS=3200;
  let combatAt=-Infinity;
  const isZoneFoe=e=>e&&!e.dead&&!e.boss&&!e.egg&&!e.hand&&!e.moss;
  const zoneCombat=()=>{
    if(!W||!W.enemies)return false;
    let anyAlive=false,engaged=false;
    for(const e of W.enemies){
      if(!isZoneFoe(e))continue;
      anyAlive=true;
      const dist=Math.hypot(e.x-P.x,e.y-P.y);
      const reach=Math.max((e.arch?.aggro||8)+2,10);
      if(dist<=reach&&(e.state==='chase'||e.tele>0||e.lunge||e.stoneCast||e.stoneRun||e.hit>0)){engaged=true;break;}
    }
    if(!anyAlive){combatAt=-Infinity;return false;}
    const now=performance.now();
    if(engaged){combatAt=now;return true;}
    return now-combatAt<COMBAT_HOLD_MS;
  };
  const markCombat=e=>{
    if(e&&!isZoneFoe(e))return;
    if(!W||!W.enemies||!W.enemies.some(isZoneFoe))return;
    combatAt=performance.now();
    if(A.music)A.music(bgmWant());
  };
  /* 大ボスの戦いの曲（2026-11-25：施しのマレット 30F）。始め方は中ボスと同じ——正体が割れたか、BOSS_NEAR マス以内に近づいたら。
     倒れるまで続け、倒したら層の曲へ戻る */
  const BOSS_BGM={30:'mallet'};
  const bossFight=()=>{
    if(!W||!W.enemies)return null;
    const b=W.enemies.find(e=>e.boss&&!e.dead&&BOSS_BGM[e.uniqueBoss]);if(!b)return null;
    if(!fought.has(b)&&(b.revealed||Math.hypot(b.x-P.x,b.y-P.y)<=BOSS_NEAR))fought.add(b);
    return fought.has(b)?BOSS_BGM[b.uniqueBoss]:null;
  };
  /* 打ち直しのブレヒト（20F・2体）（2026-11-26 ユーザー指定）：第一段階（鎧〜脱いだ後）は中ボス戦の曲、
     合体したらボス戦の曲（ヴェラ第二形態と同じ「Strike of the Stone Giant」）。始め方は中ボスと同じ（正体が割れる／6マス以内）。
     どちらかの個体で始まったら、2体とも倒れるまで続く */
  const BRECHT_BGM={first:'midboss', merged:'vera2'};
  const brechtFight=()=>{
    if(!W||!W.enemies)return null;
    const bs=W.enemies.filter(e=>e.boss&&!e.dead&&e.brecht);if(!bs.length)return null;
    for(const b of bs)if(!fought.has(b)&&(b.revealed||Math.hypot(b.x-P.x,b.y-P.y)<=BOSS_NEAR))fought.add(b);
    if(!bs.some(b=>fought.has(b))){try{A.musicPrefetch&&A.musicPrefetch(BRECHT_BGM.merged);}catch{}return null;}
    return bs.some(b=>b.brecht.merged)?BRECHT_BGM.merged:BRECHT_BGM.first;
  };
  const form2Fight=()=>{
    if(!W||!W.enemies)return null;
    const b=W.enemies.find(e=>e.boss&&!e.dead&&FORM2_BGM[e.uniqueBoss]);if(!b)return null;
    const id=FORM2_BGM[b.uniqueBoss];
    if(b.parts&&!b.form2)return id;
    try{A.musicPrefetch&&A.musicPrefetch(id);}catch{}
    /* 第一形態の間は中ボス戦の曲（2026-12-03 ユーザー指定：ヴェラの第一形態に曲が無かった）。始め方は中ボスと同じ */
    if(!fought.has(b)&&(b.revealed||Math.hypot(b.x-P.x,b.y-P.y)<=BOSS_NEAR))fought.add(b);
    return fought.has(b)?'midboss':null;
  };
  const bgmWant=()=>{try{
    if(typeof _adSession!=='undefined'&&_adSession)return null;
    if(!S.hero||S.screen==='title')return null;
    if(!S.run)return 'hub';
    const f2=form2Fight();if(f2)return f2;
    const br=brechtFight();if(br)return br;
    if(midBossFight())return 'midboss';
    const ub=bossFight();if(ub)return ub;
    // 潜っている間は層の曲（戦闘中は同一層のバトル版へタイミング同期で移行）
    const z=typeof zoneAt==='function'?zoneAt(S.run.depth):null;
    if(!z||!ZONE_BGM[z.id])return null;
    return zoneCombat()&&ZONE_BATTLE_BGM[z.id]?ZONE_BATTLE_BGM[z.id]:ZONE_BGM[z.id];
  }catch{return null;}};
  if(A.music){A.music(bgmWant());setInterval(()=>A.music(bgmWant()),400);
    wrap('bossChangeForm',()=>A.music(bgmWant()));
    wrap('brechtMerge',()=>A.music(bgmWant()));
    wrap('enterFloor',()=>{combatAt=-Infinity;A.music(bgmWant());});
    wrap('startRun',()=>{combatAt=-Infinity;A.music(bgmWant());});
    wrap('die',()=>{combatAt=-Infinity;A.music(bgmWant());});
    wrap('feelImpact',([target])=>{if(target&&target!==P)markCombat(target);});
    wrap('feelFoeAttack',([e])=>markCombat(e));
    wrap('hitPlayer',(_,blocked)=>{if(blocked===false)markCombat();});
    wrap('feelPerfect',()=>markCombat());
    wrap('killEnemy',()=>A.music(bgmWant()));}   // 戦闘開始・撃破・階層移動は400ms待たず即座にBGMを合わせる
  // Capture touchend because existing bindTap handlers stop bubbling and prevent click.
  /* ボタンの役割で音を分ける（2026-10-25）。id と文字から決める。data-sfx があればそれを使う。
       開く（バッグ・ステータス・地図・街の各施設）／閉じる（-close・閉じる・×）／戻る（cancel・no・戻る・キャンセル）
       決定（-ok・-yes・-do・-go・-join・-down・はじめる）／タブ（role=tab）／オン・オフ（チェック・スイッチ）／それ以外は選択 */
  const UI_OPEN=/^(bagbtn|statbtn|mapbtn|dbgbtn|btn-go-|btn-gacha$)/;
  function uiSound(node){
    const id=node.id||'',txt=(node.textContent||'').trim();
    if(node.dataset.sfx)return [node.dataset.sfx];
    if(node.getAttribute('role')==='tab')return ['tab'];
    if(node.matches('input[type=checkbox],[role=switch]'))return ['toggle',{variant:(node.checked||node.getAttribute('aria-checked')==='true')?'on':'off'}];
    if(/-close$|^close|^(bag|stat|help|keep|clr|gres|r)-ok$/.test(id)||/^(閉じる|×|✕)$/.test(txt))return ['close'];   // パネルを閉じる「OK」も閉じる音
    if(/cancel|-no$|-back$|-pass$/.test(id)||/^(キャンセル|戻る|やめる)/.test(txt))return ['back'];
    if(UI_OPEN.test(id))return ['open'];
    if(/-ok$|-yes$|-do$|-go$|-join$|-down$|^t-start$/.test(id))return ['confirm'];
    return ['ui'];
  }
  let lastTouch=-Infinity;
  function ui(e){
    if(e.type==='touchend')lastTouch=performance.now();else if(performance.now()-lastTouch<700)return;
    const node=e.target?.closest?.('button,[role="button"],.btn,.row[data-uid],[role="tab"],[role="switch"],input[type=checkbox],#bagbtn,#statbtn,#mapbtn');
    if(!node||node.disabled||node.dataset.audioIgnore!==undefined)return;
    if(node.closest('#hud,#stick,#cv')&&!/bag|stat|menu|map/.test(node.id))return;
    const [id,o]=uiSound(node),at=performance.now();
    /* ボタンの処理（画面の切替で効果音を止める A.stop を含む）が全部終わってから鳴らす。
       queueMicrotask だと、捕まえた側（この関数）の直後＝ボタンの処理より前に走り、画面の切替で消されていた。
       その操作で意味のある音（買えた・できない・装備…）が鳴ったなら、汎用の音は出さない。 */
    setTimeout(()=>{if(semAt>=at)return;emit(id,o);},0);
  }
  document.addEventListener('touchend',ui,{capture:true,passive:true});document.addEventListener('click',ui,true);
})();
