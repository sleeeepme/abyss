/* ============================================================
   ペルソナ別の通しプレイ（1階 → 20階踏破）
   ------------------------------------------------------------
   テストではない。合否を出さない。_balance.mjs の操縦（道を引いて歩く・近くの敵を倒す・予兆から離れる）
   を土台に、**街に戻ってSPを振り、また潜る**までを何周も回す。
   ペルソナ（遊び方の違う人）ごとに、何回目の潜りで 5・10・15・20階のボスを越えたか、
   どこで・何に倒されたか、詰まった所・止まった窓（モーダル）を記録する。

   使い方:
     node proto/_campaign.mjs --persona novice --runs 40 --out out.json
     ペルソナ: novice / careful / aggro / collector
   ============================================================ */
import { chromium, devices } from 'playwright';
import path from 'path';
import fs from 'fs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const PERSONA = arg('persona', 'novice');
const RUNS = +arg('runs', 40);
const OUT = arg('out', null);
const GOAL = +arg('goal', 20);
const MINUTES = +arg('minutes', 80);
const SEED = +arg('seed', 1);
const PRE = arg('pre', null), POST = arg('post', null), REPORT = arg('report', null), STOP_AT = +arg('stop-at', 0);
const DUMP_AT = +arg('dump-at', 0), DUMP = arg('dump', null), LOAD = arg('load', null);

const PERSONAS = {
  /* はじめて遊ぶ人。予兆を半分くらいしか避けない。部屋の敵は近いのだけ倒して穴へ急ぐ。
     スキルは画面の上から順に、買えるものを買う。仲間は雇わない。帰還ポータルは使わない（気づかない）。 */
  novice:   { nm:'初心者', dodge:'walk', dodgeP:0.45, react:0.35, sweep:false, loot:true, upg:'ui', boon:'first',
              build:[], allies:0, reviveSP:false, ret:'never', repair:false, start:'deepest', npc:false, skills:'ult' },
  /* 慎重派。予兆は必ず避ける。部屋の敵は全部倒す。HP・防御から振る。街を育て、仲間を2人連れ、
     5階ごとのポータルでは HP が半分を切っていたら帰る。装備は直す。 */
  careful:  { nm:'慎重派', dodge:'walk', dodgeP:1.0, react:0.15, sweep:true, loot:true,
              upg:['hp','def','dr','regen','revive','atk','wave','aspd','ms','crit','range','mf'], boon:'rare',
              build:['tavern','altar','forge','market'], allies:2, reviveSP:true, ret:'lowhp', repair:true, start:'deepest', npc:true, skills:'all' },
  /* 攻め派。ジャスト回避（ダッシュ）で予兆を抜ける。敵は近いのだけ。攻撃・攻速・会心から振る。帰らない。 */
  aggro:    { nm:'攻め派', dodge:'dash', dodgeP:0.9, react:0.1, sweep:false, loot:true,
              upg:['atk','aspd','crit','dash','wave','hp','def','dr','ms','range','regen','revive','mf'], boon:'rare',
              build:['forge'], allies:0, reviveSP:false, ret:'never', repair:true, start:'deepest', npc:false, skills:'all' },
  /* 集める人・仲間重視。部屋は全部回り、落とし物は全部拾う。仲間を最大まで連れ、道中の仲間候補にも声をかける。
     ポータルでは必ず帰って拾った物を持ち帰る。振り方は満遍なく（安い順）。 */
  collector:{ nm:'仲間・収集派', dodge:'walk', dodgeP:0.8, react:0.25, sweep:true, loot:true, upg:'cheap', boon:'rare',
              build:['tavern','stash','market','altar','forge'], allies:9, reviveSP:true, ret:'always', repair:true, start:'deepest', npc:true, skills:'all' },
};
const P0 = PERSONAS[PERSONA]; if (!P0) { console.error('unknown persona'); process.exit(2); }

const b = await chromium.launch({ args:['--allow-file-access-from-files'] });
const ctx = await b.newContext({ ...devices['iPhone 13'], hasTouch: true, isMobile: true });
const pg = await ctx.newPage();
const errs = [];
pg.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
pg.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
await pg.goto('file://' + path.resolve('proto/index.html'));
await pg.evaluate((raw) => { try{ localStorage.clear(); if(raw) localStorage.setItem('abyss.autosave.v1', raw); }catch(e){} }, LOAD ? fs.readFileSync(LOAD,'utf8') : null);
await pg.reload(); await pg.waitForTimeout(900);
if (PRE) await pg.evaluate(PRE);
if (LOAD) await pg.evaluate((seed) => { ABYSS_SAVE.continue(); RNG = mulberry32(seed * 977 + 13); if (!S.run && S.screen!=='town') setScreen('town'); }, SEED);

await pg.evaluate(([persona, seed]) => {
  let rs = seed * 2654435761 >>> 0;
  const R = () => { rs ^= rs << 13; rs >>>= 0; rs ^= rs >> 17; rs ^= rs << 5; rs >>>= 0; return rs / 4294967296; };
  window.CAMP = {
    P: persona, issues: [], modalsSeen: {},
    issue(kind, detail){ const k=kind+':'+detail; if(this.issues.filter(i=>i.k===k).length<3) this.issues.push({k, kind, detail, run:S.runs, depth:S.run?S.run.depth:null}); },
    flow(fl, tx, ty, loose) {
      /* 人は暗い淵（落ちる所）と、その縁の1マスを避けて歩く。避けると穴へ届かない時だけ、縁は通る */
      const haz = W.haz, FW = fl.W, H = fl.H, dist = new Int32Array(FW * H).fill(-1), qx = new Int32Array(FW * H), qy = new Int32Array(FW * H);
      const water = haz && haz.kind === 'water';
      let bad = null;
      if (water) { bad = new Uint8Array(FW * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < FW; x++) if (tileWalk(fl, x, y) && waterVoidAt(x + .5, y + .5)) {
          bad[y * FW + x] = 2; if (!loose) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < FW && Y < H && !bad[Y * FW + X]) bad[Y * FW + X] = 1; } } }
      const ft = this.st && this.st.fallTiles; if (ft && ft.size) { bad = bad || new Uint8Array(FW * H);
        for (const k of ft) { const [dd, xy] = k.split(':'); if (+dd !== S.run.depth) continue; const [fx, fy] = xy.split(',').map(Number);
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = fx + dx, Y = fy + dy; if (X >= 0 && Y >= 0 && X < FW && Y < H) bad[Y * FW + X] = Math.max(bad[Y * FW + X], (dx||dy) ? 1 : 2); } } }
      let h = 0, t = 0; const sx = Math.floor(tx), sy = Math.floor(ty);
      if (sx < 0 || sy < 0 || sx >= FW || sy >= H) return null;
      dist[sy * FW + sx] = 0; qx[t] = sx; qy[t] = sy; t++;
      while (h < t) { const x = qx[h], y = qy[h], d = dist[y * FW + x]; h++;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue;
          const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= FW || ny >= H) continue;
          if (dist[ny * FW + nx] >= 0 || !tileWalk(fl, nx, ny)) continue;
          if (bad && bad[ny * FW + nx] > (loose ? 1 : 0)) continue;
          if (dx && dy && (!tileWalk(fl, x + dx, y) || !tileWalk(fl, x, y + dy) || (bad && (bad[y * FW + x + dx] > (loose?1:0) || bad[(y + dy) * FW + x] > (loose?1:0))))) continue;
          dist[ny * FW + nx] = d + 1; qx[t] = nx; qy[t] = ny; t++; } }
      if (bad && !loose && dist[Math.floor(P.y) * FW + Math.floor(P.x)] < 0) return this.flow(fl, tx, ty, true);
      return dist;
    },
    step(fl, dist, px, py) {
      const W = fl.W, H = fl.H, x = Math.floor(px), y = Math.floor(py);
      if (x < 0 || y < 0 || x >= W || y >= H) return null;
      const here = dist[y * W + x]; if (here < 0) return null;
      if (here === 0) return { tx: x + .5, ty: y + .5 };
      let best = here, bx = null, by = null;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const d = dist[ny * W + nx]; if (d < 0 || d >= best) continue;
        if (dx && dy && (!tileWalk(fl, x + dx, y) || !tileWalk(fl, x, y + dy))) continue;
        best = d; bx = nx; by = ny; }
      return bx === null ? null : { tx: bx + .5, ty: by + .5 };
    },
    toward(px, py, tx, ty) { const dx = tx - px, dy = ty - py, m = Math.hypot(dx, dy); return m < 1e-4 ? { dx: 0, dy: 0 } : { dx: dx / m, dy: dy / m }; },
    roomAt(fl, x, y) { for (const r of (fl.rooms || [])) if (x >= r.x - .5 && x <= r.x + r.w + .5 && y >= r.y - .5 && y <= r.y + r.h + .5) return r; return null; },
    score(it){ return !it ? -1 : (it.slot === 'weapon' ? (it.atk || 0) * (it.spd || 1) : (it.def || 0) + (it.maxHp || 0) * 0.05) * ((it.durMax>0 && it.dur<=0)?0.01:1); },
    /* 探索中：鑑定済みだけ着ける（本編の決まり：未鑑定は装備できない） */
    equipRun() {
      if (!S.hero || !S.run) return;
      for (const it of S.run.loot) {
        if (!it || !it.slot || it.consum || !it.ident) continue;
        if (it.durMax > 0 && it.dur <= 0) continue;
        const cur = S.hero.equip[it.slot];
        if (this.score(it) > this.score(cur) * 1.05) {
          if (it.slot==='weapon' && cur && cur.hands===1 && it.hands===2 && S.hero.equip.shield) continue;
          S.hero.equip[it.slot] = it; const i = S.run.loot.indexOf(it); if (i >= 0) S.run.loot.splice(i, 1);
          if (cur) S.run.loot.push(cur); clampHp(); return;
        }
      }
    },
    /* 街：倉庫から良い物を着ける */
    equipTown() {
      for (let k=0;k<6;k++){
        let did=false;
        for (const it of S.stash.slice()) {
          if (!it || !it.slot || !it.ident || (it.durMax>0 && it.dur<=0)) continue;
          const cur = S.hero.equip[it.slot];
          if (this.score(it) > this.score(cur) * 1.05) {
            S.hero.equip[it.slot] = it; S.stash.splice(S.stash.indexOf(it),1); if (cur) S.stash.push(cur); did=true; }
        }
        if(!did) break;
      }
      if (S.hero) S.hero.hpNow = stats(S.hero).maxHp;
    },
    /* ---------- 街でやること ---------- */
    town() {
      const p = this.P, log = { buys: [], blds: [], hired: 0, gold0: S.gold, sp0: S.shards };
      if (S.run) { log.called = S.run.depth; log.lv = S.hero && S.hero.lv; log.party = party().length; return log; }   // アビスの口に呼ばれた代は街を通らない
      if (!S.hero) S.hero = newHero();
      this.equipTown();
      if (p.repair && typeof repairables==='function') { const c = repairAllCost(); if (c && S.gold >= c) { S.gold -= c; repairables().forEach(it => it.dur = it.durMax); log.repair = c; } }
      // 建物
      for (const id of p.build) { const bd = BUILDINGS.find(x => x.id === id); if (!bd) continue;
        const lv = bldLv(id); if (lv >= bd.max) continue; const c = bldCost(bd, lv);
        if (S.gold >= c && (lv === 0 || S.gold > c * 2)) { S.gold -= c; S.bld[id] = lv + 1; log.blds.push(id + (lv + 1)); } }
      // スキル（SP）
      let order;
      if (p.upg === 'ui') order = UPGRADES.filter(u => !(u.hidden && u.hidden())).map(u => u.id);
      else if (p.upg === 'cheap') order = null; else order = p.upg.slice();
      for (let guard = 0; guard < 60; guard++) {
        let cand = (order || UPGRADES.map(u => u.id)).map(id => UPGRADES.find(u => u.id === id)).filter(u => u && upgLv(u.id) < u.max && !upgLocked(u) && upgNeedOk(u));
        if (!order) cand.sort((a, b2) => upgCost(a, upgLv(a.id)) - upgCost(b2, upgLv(b2.id)));
        const u = cand.find(u => upgCost(u, upgLv(u.id)) <= (S.shards || 0));
        if (!u) break; if (!upgBuy(u.id)) break; log.buys.push(u.id);
      }
      // 大技
      if (!S.ult || !unlockedUlts().some(u => u.id === S.ult)) { const u = unlockedUlts()[0]; if (u) S.ult = u.id; }
      if (S.ult && p.skills==='all') { for (let g=0; g<5; g++){ const id=S.ult; if (typeof ultCanUp==='function' && ultCanUp(id) && (S.shards||0) > ultUpCost(ultLv(id))*1.5){ const c=ultUpCost(ultLv(id)); S.shards-=c; S.ultLv=S.ultLv||{}; S.ultLv[id]=ultLv(id)+1; log.buys.push('ult'); } else break; } }
      // 仲間
      if (p.allies > 0 && hubUnlocked('tavern')) {
        for (let g = 0; g < 6 && party().length < Math.min(p.allies, partyMax()); g++) {
          const list = [...tavernStock(), ...tavernPool()].filter(a => hireCheck(a).ok).sort((a, b2) => (b2.lv || 0) - (a.lv || 0));
          if (!list.length) break; const r = hireAlly(list[0].uidA); if (!r.ok) break; log.hired++;
        }
      }
      // 開始階
      const ds = unlockedDepths(); S.startDepth = p.start === 'deepest' ? ds[ds.length - 1] : 1;
      log.start = S.startDepth; log.gold1 = S.gold; log.sp1 = S.shards; log.party = party().length;
      log.lv = S.hero.lv; return log;
    },
    /* ---------- 窓（モーダル）を閉じる ---------- */
    modals() {
      const p = this.P;
      const open = [...document.querySelectorAll('.modal.on')].map(m => m.id);
      if (!open.length && S.screen === 'game') return null;
      const sc = S.screen; this.modalsSeen[sc + '|' + open.join(',')] = (this.modalsSeen[sc + '|' + open.join(',')] || 0) + 1;
      if (sc === 'boon' && _boonPending) {
        const list = _boonPending.slice();
        const pick = p.boon === 'rare' ? list.sort((a, b2) => (BOON_RAR_I[b2.rar] || 0) - (BOON_RAR_I[a.rar] || 0))[0] : list[0];
        _boonPending = null; applyBoon(S.hero, pick); el('m-boon').classList.remove('on'); setScreen('game'); return 'boon';
      }
      if (sc === 'fallen' && _fallen) {
        const a = _fallen;
        if (p.reviveSP && canRevive(a) && (S.shards || 0) >= fallenReviveCost(a)) { completeFallenRevive(a, true); return 'revive'; }
        letFallenGo(); return 'letgo';
      }
      if (open.includes('m-artname')) { el('an-ok').click(); return 'artname'; }
      if (sc === 'keep') { el('keep-ok').click(); return 'keep'; }
      if (sc === 'ally' && W.npc) { const ok = p.npc && canJoin(W.npc).ok; el(ok ? 'ally-join' : 'ally-pass').click(); if (S.screen!=='game'){ setScreen('game'); } return ok ? 'npcjoin' : 'npcpass'; }
      if (sc === 'btarget') { if (S.screen!=='game'){ document.querySelectorAll('.modal.on').forEach(m=>m.classList.remove('on')); setScreen('game'); } return 'btarget'; }
      if (sc === 'game' && open.length) { open.forEach(id => el(id).classList.remove('on')); return 'closed:' + open.join(','); }
      if (['event','trial','mshop','forge','stat','bag','allyeq','help'].includes(sc)) { document.querySelectorAll('.modal.on').forEach(m=>m.classList.remove('on')); setScreen('game'); return 'closed:' + sc; }
      return 'unknown:' + sc + '|' + open.join(',');
    },
    /* ---------- 1回の潜り ---------- */
    run(maxFrames) {
      const p = this.P;
      if (!this.st) {
        const called = !!(S.run && S.run.depth === FINAL_DEPTH);   // 死んだ回数でアビスの口へ直に落とされた代
        if (!S.run) startRun(); setScreen('game');
        const killOrig = window._campKill || (window._campKill = killEnemy);
        const self = this;
        if (!window._campHitP) { window._campHitP = hitPlayer; hitPlayer = function (src, dmg) { const h0 = S.hero ? S.hero.hpNow : 0; const r = window._campHitP.apply(this, arguments);
          const h1 = S.hero ? S.hero.hpNow : 0;
          if (h1 < h0 && !src) { let bd = 0.8; window._campVB = false; for (const f of W.fx) if (f.t === 'bolt') { const d = Math.hypot(f.x - P.x, f.y - P.y); if (d < bd) { bd = d; src = f.bsrc || f.from || f.src || null; window._campVB = !!src; } } }
          if (h1 < h0) { const vb = window._campVB ? '弾:' : ''; window._campVB = false; CAMP.hitFrame = true; CAMP.lastHit = { who: vb + (src ? (src.boss ? 'ボス:' + (src.name||'') : src.intruder ? '侵入者' : src.revenant ? '還り損ない' : src.elite ? '精鋭' : src.uniq ? '規格外' : '雑魚') : '飛び道具'), dmg: Math.round(h0 - h1) }; } return r; }; }
        if (!window._campTicks) { window._campTicks = true;
          for (const [fn, lab] of [['tickPits','落下（穴・淵）'],['tickHazards','地形（床の水・毒など）'],['tickMiasma','瘴気'],['tickLeech','ヒルの吸い付き'],['tickStatus','状態異常']]) {
            const f = window[fn]; if (typeof f !== 'function') continue;
            window[fn] = function () { const h0 = S.hero ? S.hero.hpNow : 0; const r = f.apply(this, arguments); const h1 = S.hero ? S.hero.hpNow : 0;
              if (h1 < h0 - 0.01) { CAMP.hitFrame = true; CAMP.lastHit = { who: lab + (fn==='tickHazards'&&W.haz?':'+W.haz.kind:''), dmg: Math.round(h0 - h1) };
                if (fn==='tickPits' && CAMP.st) { CAMP.st.fallTiles = CAMP.st.fallTiles || new Set(); if (S.run) CAMP.st.fallTiles.add(S.run.depth+':'+Math.floor(CAMP.fx)+','+Math.floor(CAMP.fy)); CAMP.st.dk=''; (CAMP.st.falls=CAMP.st.falls||[]).push({d:S.run&&S.run.depth, t:+CAMP.st.floorT.toFixed(1), dodging:!!CAMP.dodging, tgt:CAMP.tgtKind, far:CAMP.tgtFar, mv:[+stickDx.toFixed(2),+stickDy.toFixed(2)], pos:[+P.x.toFixed(1),+P.y.toFixed(1)], push:!!(P.knock||P.kb||P.pushV), near:W.enemies.filter(e=>!e.dead&&Math.hypot(e.x-P.x,e.y-P.y)<2).map(e=>e.name).slice(0,3)}); } } return r; }; } }
        killEnemy = function (e) { if (e && !e.dead && self.st) { self.st.kills++; if (e.boss) self.st.bosses.push(S.run.depth); } return killOrig.apply(this, arguments); };
        CAMP.lastHit = null;
        this.st = { start: S.run.depth, deepest: S.run.depth, kills: 0, bosses: [], floors: [], floorT: 0, t: 0, dist: null, dk: '', lastX: -1, lastY: -1, stall: 0, noFight: 0, dodgeDecided: new Map(), cur: null, outcome: null };
        this.st.called = called;
        this.mark();
      }
      const s = this.st;
      for (let f = 0; f < maxFrames; f++) {
        if (!S.hero || !S.run) { s.outcome = s.outcome || 'death'; break; }
        const m = this.modals(); if (m) { s.mc = (s.mc || 0) + 1; if (s.mc > 4000) { this.issue('modalLoop', m + '@' + S.screen); s.outcome = 'blocked'; break; } if (m.startsWith('unknown')) { this.issue('modal', m); s.outcome = 'blocked'; break; } continue; }
        const fl = W.fl; if (!fl) { s.outcome = 'lost'; break; }
        s.deepest = Math.max(s.deepest, S.run.depth);
        if (window._campStopAt && S.run.depth === window._campStopAt) return { cont: false, pause: true, depth: S.run.depth };
        // 目的地
        let tgt, engaging = false, loot = null;
        const room = p.sweep ? this.roomAt(fl, P.x, P.y) : null;
        const foe = s.noFight > 0 ? null : W.enemies.reduce((best, e) => { if (e.dead || e.summoned&&e.hand) return best;
          const d = Math.hypot(e.x - P.x, e.y - P.y);
          const inRoom = room && e.x >= room.x - .5 && e.x <= room.x + room.w + .5 && e.y >= room.y - .5 && e.y <= room.y + room.h + .5;
          return ((d < 3.0 || inRoom) && (!best || d < best.d)) ? { e, d } : best; }, null);
        const portalNow = W.portal && !S.run.bossAlive && returnPortalAt(S.run.depth) && S.run.depth > s.start && this.wantReturn();
        if (S.run.bossAlive) { const bs = W.enemies.find(e => e.boss && !e.dead); tgt = bs ? { x: bs.x, y: bs.y } : { x: fl.stair.x, y: fl.stair.y }; }
        else if (foe) { tgt = { x: foe.e.x, y: foe.e.y }; engaging = true; }
        else if (p.loot && s.noFight <= 0 && (loot = (W.drops || []).reduce((best, d) => { if (!d.it && !d.stone) return best; const dd = Math.hypot(d.x - P.x, d.y - P.y); return (dd < (p.sweep?12:7) && (!best || dd < best.d)) ? { d: dd, x: d.x, y: d.y } : best; }, null))) tgt = { x: loot.x, y: loot.y };
        else if (p.npc && W.npc && !W.npc.joined && s.noFight<=0 && Math.hypot(W.npc.x-P.x,W.npc.y-P.y)<14 && canJoin(W.npc).ok && !s.npcTried) {
          tgt = { x: W.npc.x, y: W.npc.y };
          if (nearNpc()) { s.npcTried = true; interact(); continue; }
        }
        else if (portalNow) { tgt = { x: W.portal.x, y: W.portal.y }; if (nearPortal()) { returnToTown(); s.outcome = 'return'; if (S.screen==='keep') this.modals(); break; } }
        else tgt = { x: fl.stair.x, y: fl.stair.y };
        // 予兆から離れる（ペルソナごとの確率で決め、同じ溜めには同じ判断）
        const tele = W.enemies.find(e => !e.dead && (e.tele > 0 || e.cast) && Math.hypot(e.x - P.x, e.y - P.y) < (e.boss ? 6 : 4.5));
        CAMP.tgtKind = S.run.bossAlive ? 'boss' : engaging ? 'foe' : loot ? 'loot' : portalNow ? 'portal' : 'stair'; CAMP.tgtFar = +Math.hypot(tgt.x-P.x,tgt.y-P.y).toFixed(1);
        let dodging = false; CAMP.dodging = false;
        if (tele) {
          const key = tele; let dec = s.dodgeDecided.get(key);
          const castId = tele.cast ? tele.cast : tele.tele;
          if (!dec || dec.c !== castId) { dec = { c: castId, go: R() < p.dodgeP, at: s.t + p.react * (0.5 + R()) }; s.dodgeDecided.set(key, dec); }
          if (dec.go && s.t >= dec.at) {
            dodging = true; CAMP.dodging = true; const away = this.toward(tele.x, tele.y, P.x, P.y);
            if (p.dodge === 'dash' && typeof tapDash === 'function' && typeof FEEL === 'object' && FEEL.dashCd <= 0 && ((tele.tele > 0 && tele.tele < .18) || (tele.cast && tele.cast.t < .18))) { stickDx = away.dx; stickDy = away.dy; tapDash(innerWidth / 2, innerHeight / 2); }
            else { stickDx = away.dx; stickDy = away.dy; }
          }
        }
        if (!dodging) {
          const far = Math.hypot(tgt.x - P.x, tgt.y - P.y), stopAt = (engaging || S.run.bossAlive) ? 1.15 : .15;
          let mv;
          if (far < stopAt) mv = { dx: 0, dy: 0 };
          else if (far < 2.5) mv = this.toward(P.x, P.y, tgt.x, tgt.y);
          else { const key = S.run.depth + ':' + Math.floor(tgt.x) + ',' + Math.floor(tgt.y);
            if (s.dk !== key) { s.dist = this.flow(fl, tgt.x, tgt.y); s.dk = key; }
            const nx = s.dist ? this.step(fl, s.dist, P.x, P.y) : null; mv = nx ? this.toward(P.x, P.y, nx.tx, nx.ty) : this.toward(P.x, P.y, tgt.x, tgt.y); }
          if (Math.hypot(P.x - s.lastX, P.y - s.lastY) < .02 && far >= stopAt) s.stall += 1 / 60; else s.stall = 0;
          if (s.stall > .8) mv = { dx: -mv.dy, dy: mv.dx };
          if (s.stall > 2.0) { s.stall = 0; s.dk = ''; if (engaging || loot) s.noFight = 3.0; s.stalls = (s.stalls||0)+1; }
          stickDx = mv.dx; stickDy = mv.dy;
        }
        s.lastX = P.x; s.lastY = P.y; s.noFight = Math.max(0, s.noFight - 1 / 60);
        if (typeof ultReady === 'function' && ultReady() && (p.skills === 'all' || p.skills === 'ult') && (S.run.bossAlive || W.enemies.filter(e=>!e.dead&&Math.hypot(e.x-P.x,e.y-P.y)<4).length>=3)) fireUlt();
        if (p.skills === 'all') { if (typeof waveReady === 'function' && waveReady() && (foe||S.run.bossAlive)) fireWave();
          if (typeof playerArt==='function' && playerArt() && (P.artCd||0)<=0 && (foe||S.run.bossAlive)) { try{ firePlayerArt(); }catch(e){} }
          if (typeof linkReady==='function' && linkReady() && (foe||S.run.bossAlive)) { try{ fireLink(); }catch(e){} } }
        if (f % 30 === 0) this.equipRun();
        if (!S.hero || !S.run) { s.outcome = s.outcome || "death"; break; }
        const hpB = S.hero.hpNow; CAMP.hitFrame = false; CAMP.fx = P.x + stickDx * 0.6; CAMP.fy = P.y + stickDy * 0.6;
        stepSim(1 / 60); s.floorT += 1 / 60; s.t += 1 / 60;
        if (S.hero && !CAMP.hitFrame && S.hero.hpNow < hpB - 0.01) CAMP.lastHit = { who: 'その他（'+(S.run?'F'+S.run.depth:'')+'）', dmg: Math.round(hpB - S.hero.hpNow), d: S.run && S.run.depth };
        if (!S.hero || !S.run || !W.fl) { s.outcome = 'death'; break; }
        if (s.cur) { s.cur.t = +s.floorT.toFixed(1); const pc = Math.round(S.hero.hpNow / stats(S.hero).maxHp * 100); if (pc < s.cur.hpMin) s.cur.hpMin = pc;
          const bs = W.enemies.find(e => e.boss && !e.dead); if (bs && Math.hypot(bs.x-P.x,bs.y-P.y)<8) { s.cur.bossT += 1/60; s.cur.bossHp = Math.round(bs.hp / bs.maxHp * 100); } }
        if (!S.run.bossAlive && onStair() && canDescendFrom(S.run.depth) && !portalNow) {
          if (S.run.depth >= 20 && s.bosses.includes(20)) { s.outcome = 'goal'; break; }
          enterFloor(S.run.depth + 1); s.floorT = 0; s.dk = ''; this.mark(); continue; }
        if (S.run.depth === 20 && s.bosses.includes(20) && !S.run.bossAlive) { s.outcome = 'goal'; break; }
        if (s.floorT > 300) { s.outcome = S.run.bossAlive ? 'bossWall' : 'stuck';
          this.issue(s.outcome, 'F'+S.run.depth+' '+JSON.stringify({p:[+P.x.toFixed(1),+P.y.toFixed(1)], stair:[W.fl.stair.x,W.fl.stair.y], left:W.enemies.filter(e=>!e.dead).length, near:W.enemies.filter(e=>!e.dead&&Math.hypot(e.x-P.x,e.y-P.y)<6).length, reach:(()=>{const d=this.flow(W.fl,W.fl.stair.x,W.fl.stair.y); return d?d[Math.floor(P.y)*W.fl.W+Math.floor(P.x)]:null;})(), stalls:s.stalls||0, bossHp: (W.enemies.find(e=>e.boss&&!e.dead)||{}).hp}));
          break; }
      }
      stickDx = stickDy = 0;
      if (!s.outcome) return { cont: true, depth: S.run ? S.run.depth : null, t: s.t };
      return this.finish();
    },
    wantReturn() {
      const p = this.P; if (p.ret === 'never') return false; if (p.ret === 'always') return true;
      return S.hero && S.hero.hpNow / stats(S.hero).maxHp < 0.5 || (S.run && S.run.depth >= 5 && S.run.depth % 10 === 0);
    },
    mark() { const st = stats(S.hero); this.st.cur = { d: S.run.depth, hpIn: Math.round(S.hero.hpNow / st.maxHp * 100), hpMin: 100, t: 0, lv: S.hero.lv, atk: Math.round(st.atk), maxHp: Math.round(st.maxHp), party: livingParty().length, bossT: 0, bossHp: null }; this.st.floors.push(this.st.cur); },
    finish() {
      const s = this.st; this.st = null;
      const res = { called: !!s.called, start: s.start, deepest: s.deepest, outcome: s.outcome, kills: s.kills, bosses: s.bosses, t: Math.round(s.t), floors: s.floors, stalls: s.stalls||0, falls: (s.falls||[]).slice(0,12), fallN: (s.falls||[]).length };
      // 死因：最後の階で何に削られていたか
      if (s.outcome === 'death' || (!S.run && s.outcome !== 'return')) {
        res.outcome = 'death';
        res.lastFloor = s.floors[s.floors.length - 1];
        res.killer = CAMP.lastHit || null;
        const okBtn = el('d-ok'); if (document.getElementById('m-death').classList.contains('on')) okBtn.click();
      }
      if (s.outcome === 'stuck' || s.outcome === 'bossWall' || s.outcome === 'blocked') { if (S.run) { S.hero.hpNow = 0; die(); } if (document.getElementById('m-death').classList.contains('on')) el('d-ok').click(); }
      if (s.outcome === 'return' || s.outcome === 'goal') { if (S.screen === 'keep') el('keep-ok').click(); if (S.run && s.outcome==='goal') { S.run=null; } el('m-ret').classList.remove('on'); }
      document.querySelectorAll('.modal.on').forEach(m => m.classList.remove('on'));
      setScreen('town');
      res.after = { gold: S.gold, sp: S.shards, greatKills: S.greatKills || 0, deepest: S.deepest, heroLv: S.hero ? S.hero.lv : null, party: party().length };
      return res;
    },
  };
  if (!S.hero) { S.name = 'テスト'; startAdventure(); }
}, [P0, SEED]);

if (POST) await pg.evaluate(POST);
const t0 = Date.now();
const runs = [];
const miles = {};
for (let i = 0; i < RUNS; i++) {
  if ((Date.now() - t0) / 60000 > MINUTES) break;
  const town = await pg.evaluate(() => CAMP.town());
  let r;
  if (STOP_AT) await pg.evaluate((d) => { window._campStopAt = d; }, STOP_AT);
  for (;;) { r = await pg.evaluate(() => CAMP.run(60 * 120)); if (!r.cont) break; }
  if (r.pause) { const raw = await pg.evaluate(() => { ABYSS_SAVE.continue(); ABYSS_SAVE.afterAction(); return localStorage.getItem('abyss.autosave.v1'); }); fs.writeFileSync(DUMP, raw || ''); console.log('PAUSED at F' + r.depth + ' run#' + (i + 1), 'dumped', raw ? raw.length : 0); break; }
  r.town = town; r.i = i + 1; runs.push(r);
  for (const d of r.bosses) if (!miles[d]) miles[d] = i + 1;
  if (DUMP && DUMP_AT && miles[DUMP_AT] === i + 1) { await pg.waitForTimeout(300); const raw = await pg.evaluate(() => { ABYSS_SAVE.continue(); ABYSS_SAVE.afterAction(); return localStorage.getItem('abyss.autosave.v1'); }); fs.writeFileSync(DUMP, raw || ''); console.log('DUMPED', DUMP, raw ? raw.length : 0); break; }
  const lf = r.lastFloor ? ` 最後F${r.lastFloor.d} 入HP${r.lastFloor.hpIn}% ボス残${r.lastFloor.bossHp ?? '-'}% 死因:${r.killer?r.killer.who:'?'}` : '';
  console.log(`#${i + 1} 開始F${r.start} → 最深F${r.deepest} ${r.outcome} Lv${r.floors.length?r.floors[r.floors.length-1].lv:'?'} 撃破${r.kills} ボス[${r.bosses}] ${r.t}s 仲間${town.party} SP残${r.after.sp} G${r.after.gold} 振:${town.buys.join(',')}${lf}`);
  if (r.outcome === 'goal') break;
}
if (REPORT) console.log('REPORT', JSON.stringify(await pg.evaluate(REPORT)));
const extra = await pg.evaluate(() => ({ issues: CAMP.issues, modals: CAMP.modalsSeen, S: { deaths: S.deaths, greatKills: S.greatKills, upg: S.upg, bld: S.bld, deepest: S.deepest } }));
const out = { persona: PERSONA, nm: P0.nm, runs, miles, errs: [...new Set(errs)].slice(0, 20), ...extra, minutes: +((Date.now() - t0) / 60000).toFixed(1) };
console.log('MILES', JSON.stringify(miles), 'errs', out.errs.length, 'issues', JSON.stringify(extra.issues));
if (OUT) fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
await b.close();
