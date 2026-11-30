/* 仲間（騎士・盗賊）が深い階の雑魚と1対1で成り立つか。basetest の R.duel と同じ作りで階だけ広げた測定。合否なし。
   node proto/_duel.mjs --depths 16,20,30,40 --seeds 8 [--herolv 22]   （--herolv 0 で階＝Lv）
   主人公は手出ししない。相手は殴り合う雑魚（rush・精鋭でない）。8秒で決着がつかなければ引き分け（won=false, allyAlive=true）。 */
import { chromium, devices } from 'playwright';
import path from 'path';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const DEPTHS = arg('depths', '16,20,30,40').split(',').map(Number), SEEDS = +arg('seeds', 8), HLV = +arg('herolv', 22);
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 13'], hasTouch: true, isMobile: true });
const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
await pg.goto('file://' + path.resolve(arg('file', 'proto/index.html'))); await pg.waitForTimeout(400);
await pg.evaluate(() => { if (!S.hero) { S.name = 'テスト'; startAdventure(); } });
const out = [];
for (const d of DEPTHS) for (const job of ['knight', 'rogue']) {
  const rows = [];
  for (let seed = 1; seed <= SEEDS; seed++) rows.push(await pg.evaluate(async ({ d, job, seed, HLV }) => {
    S.salt = seed; S.runs = seed; S.hero = newHero(); S.upg = { hp: 8 }; const L = HLV || d; S.hero.lv = L; S.hero.str = S.hero.dex = S.hero.vit = 4 + L;
    startRun(d); S.hero.party = [];
    const a = makeAlly(d, S.hero); a.job = job; a.equip.weapon = genBaseItem(jobDef(job).weapon, d, 1);
    a.x = P.x + 0.5; a.y = P.y; a.hpNow = allyStats(a).maxHp; S.hero.party.push(a);
    const as = allyStats(a);
    const e = W.enemies.find(x => !x.boss && x.arch && x.arch.id === 'rush' && !x.elite && !x.swarmling && !x.uniq); if (!e) return null;
    W.enemies = [e]; e.x = P.x + 2; e.y = P.y; S.hero.equip.weapon = null;
    stepSim(8, { after: () => { if (_fallen) letFallenGo(); } });
    document.querySelectorAll('.modal').forEach(m => m.classList.remove('on')); _fallen = null; _fallenQueue = [];
    return { won: e.dead, alive: !a.dead, hpLeft: a.dead ? 0 : Math.round(a.hpNow / as.maxHp * 100), eHpLeft: e.dead ? 0 : Math.round(e.hp / e.maxHp * 100), eMax: e.maxHp };
  }, { d, job, seed, HLV }));
  const ok = rows.filter(Boolean); const med = a => { const v = [...a].sort((x, y) => x - y); return v[v.length >> 1]; };
  out.push({ depth: d, job, n: ok.length, wins: ok.filter(r => r.won).length, allyAlive: ok.filter(r => r.alive).length, hpLeftMed: med(ok.map(r => r.hpLeft)), eHpLeftMed: med(ok.map(r => r.eHpLeft)), eMaxMed: med(ok.map(r => r.eMax)) });
}
console.log(JSON.stringify({ errs, out })); await b.close();
