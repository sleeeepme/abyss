/* 雑魚を主人公の通常攻撃が何発で倒すか（直行した想定の強さ）を階ごとに出す測定。合否なし。
   node proto/_hits.mjs --file proto/index.html --depths 1,2,3,4,5,10,15,20
   強さの想定（--depths の順に）: SP と Lv は下の表。9F相当の装備引きは _vera.mjs と同じ手順。 */
import { chromium, devices } from 'playwright';
import path from 'path';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const DEPTHS = arg('depths', '1,2,3,4,5,10,15,20').split(',').map(Number);
const SEEDS = +arg('seeds', 8);
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 13'], hasTouch: true, isMobile: true });
const pg = await ctx.newPage();
const errs = []; pg.on('pageerror', e => errs.push(e.message));
await pg.goto('file://' + path.resolve(arg('file', 'proto/index.html')));
await pg.waitForTimeout(400);
await pg.evaluate(() => { if (!S.hero) { S.name = '測定'; startAdventure(); } window.DROP_IN = false; S.tutStone = true; });
const out = [];
for (const d of DEPTHS) {
  const sp = d <= 4 ? 0 : d <= 5 ? 130 : d <= 10 ? 300 : 450, lv = Math.max(1, d <= 5 ? d : Math.round(d * 1.0));
  const rows = [];
  for (let s = 0; s < SEEDS; s++) {
    const r = await pg.evaluate(({ seed, d, sp, lv }) => {
      const order = ['hp', 'def', 'dr', 'atk', 'wave', 'regen', 'revive', 'aspd', 'ms', 'crit', 'range', 'mf'];
      S.bossClear = d >= 20 ? 20 : d >= 10 ? 10 : d >= 5 ? 5 : 0; S.greatDown = {}; S.deathPressure = {}; S.ultLv = {}; S.mastery = {}; S.arts = {};
      const up = {}; let left = sp, moved = true;
      while (moved) { moved = false; for (const id of order) { const u = UPGRADES.find(x => x.id === id); if (!u) continue; const l = up[id] || 0; if (l >= u.max) continue; if (typeof upgLocked === 'function' && upgLocked(u)) continue; const c = upgCost(u, l); if (c > left) continue; left -= c; up[id] = l + 1; moved = true; } }
      S.salt = seed; S.runs = seed; S.upg = up; S.deaths = 0; S.hero = newHero(); S.grave = null;
      startRun(Math.max(1, d - 1));
      const rolls = 6; for (let i = 0; i < rolls; i++) { const it = genItem(Math.max(1, d - 1), 0, Math.max(1, d - 1)); if (!it || !it.slot) continue; it.ident = true; const cur = S.hero.equip[it.slot];
        const sc = x => !x ? -1 : (x.slot === 'weapon' ? (x.atk || 0) * (x.spd || 1) : (x.def || 0)); if (sc(it) > sc(cur)) S.hero.equip[it.slot] = it; }
      const h = S.hero; h.charPot = []; for (let L = 2; L <= lv; L++) { h.lv = L; h.str++; h.dex++; h.vit++; h.charPot.push(rollCharPotential(h)); }
      S.runs = seed; startRun(d); setScreen('game');
      const st = stats(S.hero); const res = [];
      for (const e of W.enemies) { if (e.boss || e.elite || e.undying) continue;
        let tot = 0; const N = 30; for (let i = 0; i < N; i++) { const c = Object.assign({}, e, { st: {}, bu: {}, hp: e.maxHp }); tot += resolveDamage(c, playerParts(st, (rnd() * 100 < st.crit ? CRIT_MUL : 1)), S.hero.lv, { ailMul: playerAilMul(st) }).total; }
        res.push({ hp: e.maxHp, dmg: tot / N, hits: e.maxHp / (tot / N), cnt: 1 }); }
      return { res, n: W.enemies.filter(e => !e.boss).length, atk: st.atk };
    }, { seed: s + 1, d, sp, lv });
    rows.push(r);
  }
  if(!rows[0].res.length){console.log(JSON.stringify(rows[0]),errs);process.exit(1);}
  const hits = rows.flatMap(r => r.res.map(x => x.hits)).sort((a, b) => a - b), med = hits[hits.length >> 1];
  const dm = rows.flatMap(r => r.res.map(x => x.dmg)).sort((a, b) => a - b);
  const hp = rows.flatMap(r => r.res.map(x => x.hp)).sort((a, b) => a - b);
  out.push({ depth: d, sp, lv, enemies: +(rows.reduce((a, r) => a + r.n, 0) / rows.length).toFixed(1), hpMed: hp[hp.length >> 1], dmgMed: +dm[dm.length >> 1].toFixed(1), hitsMed: +med.toFixed(2), hitsP25: +hits[hits.length >> 2].toFixed(2), hitsP75: +hits[(hits.length * 3) >> 2].toFixed(2) });
}
console.log(JSON.stringify({ errs, out }, null, 1));
await b.close();
