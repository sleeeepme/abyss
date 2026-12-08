/* 雑魚を主人公の通常攻撃が何発で倒すか（直行した想定の強さ）を階ごとに出す測定。合否なし。
   node proto/_hits.mjs --file proto/index.html --depths 1,2,3,4,5,10,15,20,25,30,35,40,45,49
   強さの想定（--depths の順に）: SP と Lv は下の表。9F相当の装備引きは _vera.mjs と同じ手順。
   出すもの：雑魚／精鋭を主人公の通常攻撃が何発で倒すか（hits*）と、
   その階の雑魚／精鋭の攻撃が何発で主人公を倒すか（taken*：HP満タンから、回避・盾・恩寵は無視）。
   深い階の想定：SP は 20F の 450 から 30F の 1500（_balance.mjs の最上段）へ直線
   （段が全部開き、能力強化がほぼ買える）。Lv は 20F までと同じ「階＝Lv」の延長（Lv が階を越えて伸びる経路は無い）。
   装備は「1つ前の階で6回引いて良い物だけ着る」の延長（深い階の本当の装備はもっと良いので、これは下限寄り）。 */
import { chromium, devices } from 'playwright';
import path from 'path';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const DEPTHS = arg('depths', '1,2,3,4,5,10,15,20,25,30,35,40,45,49').split(',').map(Number);
const SEEDS = +arg('seeds', 12);
const LVADD = +arg('lvadd', 0);   // 想定Lvに足す（10Fのヴェラを倒した直後は 階+2 程度）
/* SP の想定は階に対して折れ線（段差にすると、段が変わる階で「急に強くなって雑魚が柔らかく見える」だけの谷ができる）。
   4F まで 0／5F 130／10F 300／20F 450／30F 以降 1500（_balance.mjs の最上段）。間は直線。 */
const spAt = d => { const k = [[4, 0], [5, 130], [10, 300], [20, 450], [30, 1500]];
  if (d <= 4) return 0; if (d >= 30) return 1500;
  for (let i = 1; i < k.length; i++) if (d <= k[i][0]) return Math.round(k[i-1][1] + (k[i][1]-k[i-1][1]) * (d-k[i-1][0]) / (k[i][0]-k[i-1][0])); };
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 13'], hasTouch: true, isMobile: true });
const pg = await ctx.newPage();
const errs = []; pg.on('pageerror', e => errs.push(e.message));
await pg.goto('file://' + path.resolve(arg('file', 'proto/index.html')));
await pg.waitForTimeout(400);
await pg.evaluate(() => { if (!S.hero) { S.name = '測定'; startAdventure(); } window.DROP_IN = false; S.tutStone = true; });
const out = [];
const mulNow = {}; for (const d of DEPTHS) mulNow[d] = await pg.evaluate(d => mobHpMulAt(d), d);
const mobHpMulNow = d => mulNow[d];
for (const d of DEPTHS) {
  const sp = spAt(d), lv = Math.max(1, (d <= 5 ? d : Math.round(d * 1.0)) + (d >= 6 ? LVADD : 0));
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
      const hst = stats(S.hero), hmax = hst.maxHp;
      const taken = (e) => { const tg = { isPlayer: true, lv: S.hero.lv, def: hst.def, res: hst.res, st: {}, bu: {} };
        let dm = resolveDamage(tg, [{ type: e.dt || 'blunt', amount: e.atkV }], e.lv).total;
        if (hst.charmDR) dm *= (1 - hst.charmDR / 100); if (hst.upgDR) dm *= (1 - hst.upgDR / 100); return Math.max(1, dm); };
      for (const e of W.enemies) { if (e.boss || e.undying || e.swarmling || e.uniq || e.intruder) continue;   // 磯虫の群れ（hp0.2）・規格外・乱入者は別枠なので数えない
        let tot = 0; const N = 30; for (let i = 0; i < N; i++) { const c = Object.assign({}, e, { st: {}, bu: {}, hp: e.maxHp }); tot += resolveDamage(c, playerParts(st, (rnd() * 100 < st.crit ? CRIT_MUL : 1)), S.hero.lv, { ailMul: playerAilMul(st) }).total; }
        res.push({ rush: e.arch.id === 'rush', elite: !!e.elite, hp: e.maxHp, dmg: tot / N, hits: e.maxHp / (tot / N), taken: hmax / taken(e) }); }
      return { res, n: W.enemies.filter(e => !e.boss).length, atk: st.atk };
    }, { seed: s + 1, d, sp, lv });
    rows.push(r);
  }
    const q = (arr, f) => { const v = [...arr].sort((x, y) => x - y); return v.length ? +v[Math.min(v.length - 1, Math.floor(v.length * f))].toFixed(2) : null; };
  const all = rows.flatMap(r => r.res), mob = all.filter(x => !x.elite), eli = all.filter(x => x.elite);
  out.push({ depth: d, sp, lv, enemies: +(rows.reduce((a, r) => a + r.n, 0) / rows.length).toFixed(1), hpMed: q(mob.map(x => x.hp), .5), dmgMed: q(mob.map(x => x.dmg), .5),
    hitsP25: q(mob.map(x => x.hits), .25), rushMed: q(mob.filter(x => x.rush).map(x => x.hits), .5), mulNow: +mobHpMulNow(d).toFixed(3), hitsMed: q(mob.map(x => x.hits), .5), hitsP75: q(mob.map(x => x.hits), .75),
    takenP25: q(mob.map(x => x.taken), .25), takenMed: q(mob.map(x => x.taken), .5), takenP75: q(mob.map(x => x.taken), .75),
    eliteN: eli.length, eliteHitsP25: q(eli.map(x => x.hits), .25), eliteHitsMed: q(eli.map(x => x.hits), .5), eliteTakenMed: q(eli.map(x => x.taken), .5) });
}
console.log(JSON.stringify({ errs, out }, null, 1));
await b.close();
