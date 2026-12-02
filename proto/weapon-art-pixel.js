/* 武器技24種＋大魔導士「崩落」のドット演出（Abyss）。
   方針（論理解像度・固定パレット・整数スナップ・状態を持たない粒子）：
   - すべて「絵の1ドット」単位の小さなバッファに描き、最後に補間なしで拡大して貼る。
     1マス = 16ドット（16px のキャラ絵と同じ格子）。ベクター線やぼかしは使わない。
   - 色は固定パレットだけ。フェードは半透明ではなく 4x4 ディザで間引く。
   - 形とポーズは 12fps（斬撃は 24fps）に量子化。粒子は毎フレーム整数に吸着。
   - 粒子は番号から決定的に位置が決まる（状態を持たない＝割り当てゼロ、巻き戻し・コマ送り可）。
   - 魔法系（杖・崩落・戦鎚の癒し打ち／ホーリーシールド）は足元に魔法陣を敷く。
   公開 API（window.PixelArtFx）：
     scene(ctx, id, age)            … 見本シーン（キャラ・床込み）
     renderEffect(ctx, {...})       … 実機用（効果だけ。床とキャラは描かない）
     timeline(id) / phaseAt(id, t)  … 見本の段取り（IDLE/CHARGE/CAST/RECOVER）
     span(id)                       … 実機で描き続ける秒数
*/
(() => {
  'use strict';
  const TILE = 16, TAU = Math.PI * 2, ANIM_FPS = 12;
  const SCENE_W = 160, SCENE_H = 112;
  const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
  const easeOut = p => 1 - (1 - p) * (1 - p);
  const easeIn = p => p * p;
  const q12 = t => Math.floor(t * ANIM_FPS) / ANIM_FPS;       // 12fps の段付き時間
  const q60 = t => Math.floor(t * 60) / 60;
  function hash(i, s) {
    let h = Math.imul((i | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((s | 0) + 0x632be5ab, 0xc2b2ae35);
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }

  /* ---------- 固定パレット（エフェクト用。キャラ絵の色は別） ---------- */
  const HEX = {
    W: '#ffffff', ink: '#0d0c12',
    ar0: '#f0dcff', ar1: '#c98adf', ar2: '#8e62a3', ar3: '#5a3a7a', ar4: '#2e2145',   // 崩落（大魔導士の紫）
    cy0: '#d6ffff', cy1: '#72d9e6', cy2: '#3a8fa8',                                   // 杖の宝石
    fi0: '#fffbe1', fi1: '#ffe36b', fi2: '#ffad3d', fi3: '#ff6a2b', fi4: '#c83a22', fi5: '#6e2418', sm0: '#3a2a2a',
    fr0: '#ecfcff', fr1: '#a1edff', fr2: '#53caff', fr3: '#2f7fc8', fr4: '#1f3f7a',
    sh0: '#fffbd0', sh1: '#fff171', sh2: '#ffcf3e', sh3: '#d88a1e', sh4: '#6e4a1a',
    st0: '#8a7f8f', st1: '#5d5566', st2: '#3b3544', st3: '#221e29', st4: '#15121b',   // 大質量の石
    fl0: '#b9caff', fl1: '#7d88b5', fl2: '#3e4670',                                   // 斬撃の尾（承認済み通常攻撃の fleck 青）
    ac0: '#fff56b',                                                                   // 斬撃の当たり黄（通常攻撃と共通）
    wd0: '#d8c0a0', wd1: '#a4825a', wd2: '#6a4c30',                                   // 斧・柄の木
    bw0: '#c8f0b8', bw1: '#7fc08a', bw2: '#3f7a4c',                                   // 弓の緑
    hl0: '#e8ffe0', hl1: '#9ff0b0', hl2: '#4fc07a', hl3: '#2a6a48',                   // 癒し
    ho0: '#fff6d0', ho1: '#e8d9a0', ho2: '#c0a050', ho3: '#7a6030',                   // 聖（戦鎚）
    du0: '#8b8672', du1: '#5f5b4c', du2: '#3d3a30',                                   // 土煙
    ag0: '#e0f0ff', ag1: '#8fc7ff', ag2: '#4a7fc0', ag3: '#26406a',                   // 鉄壁の青
    lf0: '#f0ffd0', lf1: '#c8e880', lf2: '#8ab848', lf3: '#4a6a28', lf4: '#ffc8e0',   // 命脈の若葉（＋花）
    as0: '#eee1c1', as1: '#daccae', as2: '#9799a5', as3: '#717586', as4: '#565a6c', as5: '#2b2f3d',   // 灰の大蛙（絵と同じ灰）
    tg0: '#f0b0a8', tg1: '#c86a6e', tg2: '#7a3440',                                   // 蛙の舌
    vg0: '#f4fbff', vg1: '#c8e6f5', vg2: '#8fbcd8', vg3: '#557fa0', vg4: '#2f4660',   // ヴェラの空引き（形の無い矢）
    wr0: '#ff5a46', wr1: '#8a2a22',                                                   // 見本の予兆（実機は別に描く）
    /* 礫の岩はヴェラの体の色に合わせる（2026-10-21 ユーザー指定「ヴェラの攻撃の石系のエフェクトをヴェラの色と合わせたい」）。
       灰緑の岩（体の地の色）＋ 青緑の結晶（体の鉱石）。前は灰色（#8c8c8e〜#0b0c10）だった */
    rk0: '#86a39e', rk1: '#6c8883', rk2: '#4e6663', rk3: '#334746', rk4: '#1f2d2d', rk5: '#0b1212',  // 礫の岩（マット：光らせない）
    rs1: '#141d1d', rs2: '#33484a', rs3: '#55716d', rs4: '#7a9893',                   // 礫の岩のスプライト（参考画像の4色）
    vc0: '#c8fff4', vc1: '#7fe0d4', vc2: '#3fa89c',                                   // 礫に混じる結晶（ヴェラの体の鉱石の青緑）
    /* 遺構のヒル（15F）。絵（leech-redesign）から取った色。毒の明るい1色（lv0・lv1）だけ絵に無い */
    ls0: '#bcb79a', ls1: '#aba38a', ls2: '#796d59', ls3: '#4e463d', ls4: '#313024', ls5: '#1e2215',   // 遺構の石
    lm0: '#78884d', lm1: '#5a6933', lm2: '#4a5a2b',                                   // 苔
    lv0: '#e6f7a6', lv1: '#a9c95a', lv2: '#78884d', lv3: '#4a5a2b', lv4: '#252d11',   // 毒（苔の緑から）
    lf0: '#c99391', lf1: '#997a71', lf2: '#85605f', lf3: '#5c4043', lf4: '#2f1d24',   // 肉（卵）
    lw0: '#dae6e1', lw1: '#cedcd7',                                                   // 水面
    /* 打ち直しのブレヒト（20F）。5体の絵から取った色 */
    bi0: '#ecd0bb', bi1: '#d9b8b0', bi2: '#a18790', bi3: '#76616f', bi4: '#56495c', bi5: '#170e24',   // 鉄
    bo0: '#dfb996', bo1: '#a25792', bo2: '#843e76', bo3: '#6b305b', bo4: '#502545',   // 蛸
    bc0: '#759699', bc1: '#55767a', bc2: '#3d565b', bc3: '#293c42',                   // 宿借りの甲
    bg0: '#f9ba38', bg1: '#884d48',                                                   // 火花
    ba0: '#633a7d',                                                                   // 鎧の紫
    /* レジェンド武器の衝撃波（2026-11-19 ユーザー提示の動画に合わせる：白い先端・琥珀の筋・ディザの粒） */
    sw0: '#fff6e0', sw1: '#ffe2a0', sw2: '#f6b54a', sw3: '#d9832a', sw4: '#8a4a18',
    /* 無属性の衝撃波（2026-11-19：白。炎の段は薄い灰へ）と、粒の焦げ茶 */
    nw0: '#f6f8fc', nw1: '#e2e7ef', nw2: '#bcc4d0', nw3: '#8d96a6', nw4: '#5e6676', db0: '#6b4526',
    /* 施しのマレット（30F）のワープの溜り。衣の赤から（2026-11-22） */
    mw0: '#f08a6a', mw1: '#c8483a', mw2: '#8a2418', mw3: '#4a0c08', mw4: '#260403'
  };
  const rgba32 = hex => {
    const n = parseInt(hex.slice(1), 16);
    return ((255 << 24) | ((n & 255) << 16) | (((n >> 8) & 255) << 8) | (n >> 16)) >>> 0;
  };
  const P = {}; for (const k in HEX) P[k] = rgba32(HEX[k]);
  const RAMP = {
    arcane: [P.W, P.ar0, P.ar1, P.ar2, P.ar3, P.ar4],
    cyan: [P.W, P.cy0, P.cy1, P.cy2, P.ar3, P.ar4],
    fire: [P.fi0, P.fi1, P.fi2, P.fi3, P.fi4, P.fi5, P.sm0],
    frost: [P.W, P.fr0, P.fr1, P.fr2, P.fr3, P.fr4],
    shock: [P.W, P.sh0, P.sh1, P.sh2, P.sh3, P.sh4],
    stone: [P.st0, P.st1, P.st2, P.st3, P.st4],
    steel: [P.W, P.W, P.fr0, P.fl0, P.fl1, P.fl2],
    heal: [P.W, P.hl0, P.hl1, P.hl2, P.hl3],
    holy: [P.W, P.ho0, P.ho1, P.ho2, P.ho3],
    dust: [P.du0, P.du1, P.du2],
    wood: [P.wd0, P.wd1, P.wd2],
    bow: [P.W, P.bw0, P.bw1, P.bw2],
    aegis: [P.W, P.ag0, P.ag1, P.ag2, P.ag3],
    leaf: [P.W, P.lf0, P.lf1, P.lf2, P.lf3],
    ash: [P.as0, P.as1, P.as2, P.as3, P.as4, P.as5],
    ghost: [P.W, P.vg0, P.vg1, P.vg2, P.vg3, P.vg4],
    gold: [P.W, P.sw0, P.sw1, P.sw2, P.sw3, P.sw4]
  };
  const rampAt = (r, f) => r[f <= 0 ? 0 : f >= 1 ? r.length - 1 : Math.floor(f * r.length)];

  /* ---------- 床（見本シーン用）と照り返し ---------- */
  const FLOOR = { base: rgba32('#22352c'), brick: rgba32('#26392e'), hi: rgba32('#2d4335'), mortar: rgba32('#1a2a22'),
                  wall: rgba32('#15291e'), edge: rgba32('#42523a') };
  const LIT = {   // 床の色 → 照らされた色（palette swap）
    fire:   ['#3d3322', '#4a3c26', '#63502e', '#2c251a'],
    arcane: ['#2c2840', '#352f4d', '#463c63', '#221f33'],
    frost:  ['#22394a', '#274356', '#33566c', '#1a2c38'],
    shock:  ['#3b3a26', '#48462c', '#5e5a36', '#2b2a1c'],
    heal:   ['#24403a', '#2a4c42', '#386656', '#1c3129'],
    holy:   ['#3a3a2a', '#464430', '#5e5a3c', '#2a2a1e'],
    steel:  ['#2a3a3c', '#304446', '#3e5858', '#1e2c2c'],
    aegis:  ['#243650', '#2a405e', '#34507a', '#1c2a40'],
    bloom:  ['#2c3e24', '#34492a', '#445e34', '#20301c']
  };
  const LIT_MAP = {};
  for (const k in LIT) {
    const m = new Map();
    [FLOOR.base, FLOOR.brick, FLOOR.hi, FLOOR.mortar].forEach((c, i) => m.set(c, rgba32(LIT[k][i])));
    LIT_MAP[k] = m;
  }
  const floorTile = new Uint32Array(16 * 16);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const row = y < 8 ? 0 : 1, bx = (x + (row ? 8 : 0)) % 16, yy = y % 8;
    let c = FLOOR.brick;
    if (yy === 7 || bx === 15) c = FLOOR.mortar;
    else if (yy === 0 && bx > 1 && bx < 13) c = FLOOR.hi;
    else if ((bx * 7 + y * 13) % 23 === 0) c = FLOOR.base;
    floorTile[y * 16 + x] = c;
  }

  /* ---------- 描画バッファ（伸ばすだけで作り直さない） ---------- */
  function makeBuf() { return { W: 0, H: 0, w: 0, h: 0, cv: null, cx: null, img: null, u32: null }; }
  const SCENE_BUF = makeBuf(), FX_BUF = makeBuf();
  function prep(b, w, h) {
    if (w > b.W || h > b.H) {
      b.W = Math.max(w, b.W); b.H = Math.max(h, b.H);
      b.cv = document.createElement('canvas'); b.cv.width = b.W; b.cv.height = b.H;
      b.cx = b.cv.getContext('2d'); b.img = b.cx.createImageData(b.W, b.H);
      b.u32 = new Uint32Array(b.img.data.buffer);
    }
    b.w = w; b.h = h;
    for (let y = 0; y < h; y++) b.u32.fill(0, y * b.W, y * b.W + w);
  }
  let CUR = SCENE_BUF, SX = 0, SY = 0, SCENE_MODE = true;
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const dith = (x, y, lv) => lv >= 1 || lv > (BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
  function px(x, y, c, lv = 1) {
    x = Math.round(x + SX); y = Math.round(y + SY);
    if (x < 0 || y < 0 || x >= CUR.w || y >= CUR.h) return;
    if (lv < 1 && !dith(x, y, lv)) return;
    CUR.u32[y * CUR.W + x] = c;
  }
  function get(x, y) {
    x = Math.round(x + SX); y = Math.round(y + SY);
    if (x < 0 || y < 0 || x >= CUR.w || y >= CUR.h) return 0;
    return CUR.u32[y * CUR.W + x];
  }
  function hline(x0, x1, y, c, lv = 1) { for (let x = Math.round(x0); x <= Math.round(x1); x++) px(x, y, c, lv); }
  function disc(cx, cy, r, c, lv = 1) {
    cx = Math.round(cx); cy = Math.round(cy);
    if (r < 0.5) { px(cx, cy, c, lv); return; }
    const rr = (r + 0.5) * (r + 0.5), ri = Math.ceil(r);
    for (let dy = -ri; dy <= ri; dy++) {
      const w = Math.floor(Math.sqrt(Math.max(0, rr - dy * dy)));
      hline(cx - w, cx + w, cy + dy, c, lv);
    }
  }
  function ellipse(cx, cy, rx, ry, c, lv = 1) {
    cx = Math.round(cx); cy = Math.round(cy); ry = Math.max(1, Math.round(ry));
    for (let dy = -ry; dy <= ry; dy++) {
      const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / ((ry + 0.5) * (ry + 0.5)))));
      hline(cx - w, cx + w, cy + dy, c, lv);
    }
  }
  /* 中点円。dash があれば角度で間引く（回る破線） */
  function ring(cx, cy, r, c, lv = 1, dash = 0, phase = 0) {
    cx = Math.round(cx); cy = Math.round(cy); r = Math.round(r);
    if (r <= 0) { px(cx, cy, c, lv); return; }
    const plot = (dx, dy) => {
      if (dash) { const a = Math.atan2(dy, dx) / TAU + 0.5; if ((Math.floor(a * dash + phase) & 1)) return; }
      px(cx + dx, cy + dy, c, lv);
    };
    let x = r, y = 0, err = 1 - r;
    while (x >= y) {
      plot(x, y); plot(y, x); plot(-y, x); plot(-x, y); plot(-x, -y); plot(-y, -x); plot(y, -x); plot(x, -y);
      y++;
      if (err < 0) err += 2 * y + 1; else { x--; err += 2 * (y - x) + 1; }
    }
  }
  function line(x0, y0, x1, y1, c, lv = 1) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (let n = 0; n < 400; n++) {
      px(x0, y0, c, lv);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function plus(x, y, c, arm = 1, lv = 1) { for (let i = -arm; i <= arm; i++) { px(x + i, y, c, lv); px(x, y + i, c, lv); } }
  /* 床の照り返し（見本では床の色だけを差し替える。実機では床が別なので薄いディザで代用） */
  function lightPool(cx, cy, r, level, tint) {
    if (level <= 0 || r <= 0) return;
    const m = LIT_MAP[tint], ri = Math.ceil(r), rj = Math.ceil(r * 0.62);      // 床なので上下につぶす
    for (let dy = -rj; dy <= rj; dy++) for (let dx = -ri; dx <= ri; dx++) {
      const d = Math.sqrt(dx * dx + (dy / 0.62) * (dy / 0.62)) / r; if (d > 1) continue;
      const lv = clamp(level * 1.7 * (1 - d * d));
      const X = Math.round(cx + dx + SX), Y = Math.round(cy + dy + SY);
      if (X < 0 || Y < 0 || X >= CUR.w || Y >= CUR.h || !dith(X, Y, lv)) continue;
      const i = Y * CUR.W + X;
      if (SCENE_MODE) { const s = m.get(CUR.u32[i]); if (s) CUR.u32[i] = s; }
      else if (CUR.u32[i] === 0 && dith(X, Y, lv * 0.35)) CUR.u32[i] = m.get(FLOOR.hi);
    }
  }

  /* ---------- 16px の絵（ゲームの PNG と同じドット。杖だけ別レイヤーにしてポーズを付ける） ---------- */
  const SPR = {
    archmage: {
      map: ['................', '................', '.............a..', '............aba.', '......cdddc..a..', '.....cdefedc.g..',
            '.....cdhfhfc.g..', '....ccfffffc.g..', '...ciidddddc.g..', '..cijidedddcfk..', '..cijjieddc..g..', '...cijiedc...g..',
            '...cijjic....g..', '...ciiccic...g..', '................', '................'],
      pal: { a: '#72d9e6', b: '#d6ffff', c: '#1f2843', d: '#f1ecd9', e: '#b8b4bd', f: '#e8c9a5', g: '#6a3e31', h: '#32405b', i: '#4b3565', j: '#8e62a3', k: '#a45d35' },
      staff: (x, y) => (x === 13 && y >= 2 && y <= 13) || ((x === 12 || x === 14) && y === 3) || (x === 12 && y === 9),
      gem: [13, 3], outline: 'c'
    },
    mage: {
      map: ['................', '................', '....aa..........', '...abca......a..', '....abccca..ada.', '..abbbcccca.aea.',
            '....affffa...g..', '....afhfha...g..', '....affffa...g..', '..acabibiaafag..', '..accabiba...g..', '..accabiba...g..',
            '...acabiba...g..', '....aaa.aaa..g..', '................', '................'],
      pal: { a: '#1f2843', b: '#30284f', c: '#8669ac', d: '#c7ffff', e: '#8b73d9', f: '#080c1b', g: '#6a3e31', h: '#7fe0e0', i: '#594479' },
      staff: (x, y) => (x === 13 && y >= 3 && y <= 13) || ((x === 12 || x === 14) && (y === 4 || y === 5)),
      gem: [13, 4], outline: 'a'
    },
    warrior: {
      map: ['................', '................', '.....aaaa...b...', '....acddca.aba..', '....aceeeaabba..', '....aeaeaeabba..',
            '.....aeeeaabba..', '..aaafgaaafa....', '.afgaaghgafia...', '.aggaagjgafa....', '.aggaahgfa......', '..agaaggga......',
            '....aiaaia......', '....ii..ii......', '................', '................'],
      pal: { a: '#1f2843', b: '#d7dde3', c: '#6a3e31', d: '#a85f32', e: '#e8d6ba', f: '#cd8e38', g: '#66626d', h: '#3a405c', i: '#874122', j: '#b8c1cc' },
      staff: () => false, gem: [12, 3], outline: 'a'
    },
    knight: {
      map: ['................', '.............a..', '.....aaaaaa.aba.', '....acddeeeabda.', '....aafgfgfabda.', '....acdddeeabda.',
            '....acdddeeabda.', '...aeaaddeaada..', '..acddaaaadbcba.', '..acdaacdaccaa..', '..acddacdaca....', '...acaacddda....',
            '....acdaacda....', '....ahha.ahha...', '................', '................'],
      pal: { a: '#1f2843', b: '#d7dde3', c: '#59677d', d: '#8e9bb0', e: '#bbc5d2', f: '#101626', g: '#b9e6f2', h: '#30394a' },
      staff: () => false, gem: [13, 3], outline: 'a'
    },
    rogue: {
      map: ['................', '................', '.....aaaa.......', '....abbbba......', '...accddbba.....', '...acdededa.....',
            '...acfffffa.....', '..accabbaaa.....', '..accaggggadhij.', '.jihdagkkga.....', '....aggggga.....', '....agklkga.....',
            '....aga.aga.....', '...agga.agga....', '................', '................'],
      pal: { a: '#1f2843', b: '#d6b34a', c: '#a97830', d: '#e8d6ba', e: '#171c31', f: '#3a405c', g: '#6a3e31', h: '#874122', i: '#b8c1cc', j: '#d7dde3', k: '#66626d', l: '#a85f32' },
      staff: () => false, gem: [14, 8], outline: 'a'
    },
    hunter: {
      map: ['................', '................', '...a..bccb......', '..ad.bceeeb.....', '..bdbceeeeb..f..', '..bdbcghihi.fj..',
            '...dbcgiiib.fj..', '...bdbbbbbbbkj..', '....bleelbclkj..', '....bleellbfij..', '.....bldlbccfj..', '.....bdbbbdbfj..',
            '.....bdb.bdb.f..', '.....bb..bb.....', '................', '................'],
      pal: { a: '#dae5b3', b: '#1e222d', c: '#58855f', d: '#56352a', e: '#7fc08a', f: '#b87740', g: '#d3b282', h: '#18202a', i: '#e5c79b', j: '#dad2b6', k: '#ffffff', l: '#965b39' },
      staff: () => false, gem: [12, 8], outline: 'b'
    },
    priest: {
      map: ['................', '................', '.....aaaa.......', '....abbbba...c..', '...abddddda.cec.', '...abdfghgha.c..',
            '...abdfhhhha.c..', '....aadddaa.ac..', '..aaabddbaahhc..', '..abbbddbbaa.c..', '..abbbiibba..c..', '..abbbibbbba.c..',
            '..abbbibbbba.c..', '..aaaaaaaaaa.c..', '................', '................'],
      pal: { a: '#1f2843', b: '#454a68', c: '#cd8e38', d: '#f2e8d0', e: '#f2c14e', f: '#e6c593', g: '#3a405c', h: '#e8d6ba', i: '#7fe0c0' },
      staff: (x, y) => (x === 13 && y >= 3 && y <= 13) || ((x === 12 || x === 14) && y === 4),
      gem: [13, 4], outline: 'a'
    },
    frog: {
      map: ['................................', '................................', '................................', '................................', '................................', '................................', '................................', '..............aaa...............', '.............abcca..aa..........', '...........aaaddccaadda.........', '.........aabeffdcdffdda.aaa.....', '.........accgaafddfbddaaaaga....', '........afcccgaadfbdfahhhhaca...', '......aafdddddaadaaadahihhafa...', '......aaaddeeabbbaadfahihhaffa..', '.....adbbadffaabafddcahhhhacffa.', '....addddbebbfaabfbbccaaaacccda.', '....afddfaefffgbbbfccbfddddbbda.', '....afbffaaaaggjbbfgaaaaaaaaaa..', '...abbbbfaaeggjggbggggggggggg...', '..afdbbbbaeebccgggggjjjjjjjj....', '.afdfccddaeebbbccccjjjjjjjj.....', '.adddcbddaeegbddccggggggggda....', '.affbbdffaffgdccdcaaaaaaafdda...', '.adbbfffafffdbbccfcddggafffda...', '..agbffffaeaddddffdbbga.abbbka..', '..adgdffcba.addaffddbgga.abbaca.', '...aafffaca..aaaadggdgdda.aa.a..', '.....aaa.aa......aaggdddja......', '...................aaaaaa.......', '................................', '................................'],
      pal: { a: '#1f2843', b: '#717586', c: '#9799a5', d: '#565a6c', e: '#2b2f3d', f: '#3f4352', g: '#b2a58b', h: '#e2c252', i: '#151018', j: '#daccae', k: '#eee1c1' },
      staff: () => false, gem: [25, 14], outline: 'a'
    },
    vera: {                                   // 空引きのヴェラ（見本用。狩人の型を青白く。顔はまだある）
      map: ['................', '................', '...a..bccb......', '..ad.bceeeb.....', '..bdbceeeeb..f..', '..bdbcghihi.fj..',
            '...dbcgiiib.fj..', '...bdbbbbbbbkj..', '....bleelbclkj..', '....bleellbfij..', '.....bldlbccfj..', '.....bdbbbdbfj..',
            '.....bdb.bdb.f..', '.....bb..bb.....', '................', '................'],
      pal: { a: '#dff4ff', b: '#1e222d', c: '#557fa0', d: '#3c4a5a', e: '#a8c8dc', f: '#c8e6f5', g: '#c8a882', h: '#18202a', i: '#d8bc98', j: '#8fbcd8', k: '#ffffff', l: '#6a7e90' },
      staff: () => false, gem: [12, 8], outline: 'b'
    },
    vera2: {                                  // 礫の狩人、ヴェラ（石の魔物。見本用）
      map: ['................', '................', '...a..bccb......', '..ad.bceeeb.....', '..bdbceeeeb..f..', '..bdbcghghg.fj..',
            '...dbcggggb.fj..', '...bdbbbbbbbkj..', '....bleelbclkj..', '....bleellbfij..', '.....bldlbccfj..', '.....bdbbbdbfj..',
            '.....bdb.bdb.f..', '.....bb..bb.....', '................', '................'],
      pal: { a: '#c8e6f5', b: '#15121b', c: '#5d5566', d: '#3b3544', e: '#8a7f8f', f: '#8a7f8f', g: '#5d5566', h: '#c8e6f5', i: '#3b3544', j: '#221e29', k: '#dff4ff', l: '#3b3544' },
      staff: () => false, gem: [12, 8], outline: 'b'
    },
    moss: {
      map: ['................', '................', '......aaaa......', '.....abbbba.....', '.....acbbcba....', '....abcdccca....',
            '....adececcca...', '....acddccdfa...', '...adffccfdfda..', '...afdfgdfggda..', '...agacgggfaga..', '....agcaaacfa...',
            '....afgaaffga...', '.....aa..aaa....', '................', '................'],
      pal: { a: '#1f2843', b: '#7f8040', c: '#6c6c38', d: '#616033', e: '#e9e1b6', f: '#51502d', g: '#49472a' },
      staff: () => false, gem: [8, 8], outline: 'a'
    }
  };
  for (const k in SPR) {
    const s = SPR[k]; s.body = []; s.stf = [];
    s.map.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === '.') return;
      const rec = [x, y, rgba32(s.pal[ch]), ch === s.outline ? 1 : 0];
      (s.staff(x, y) ? s.stf : s.body).push(rec);
    }));
  }
  const rimRight = new Int16Array(16), rimTop = new Int16Array(16);
  /* キャラを描く。fx,fy は足元。
     pose = {bob, lift, fwd, sway, rim, rimCol, gemFlash, dx, dy, z, ghost, hidden, face}
     dx/dy は体ごとの踏み込み、z は跳ね、ghost は 0..1（ディザで薄く）、face=-1 で左向き */
  function drawCaster(key, fx, fy, pose) {
    const s = SPR[key], face = pose.face || 1;
    const bx = Math.round(fx + (pose.dx || 0)), by = Math.round(fy + (pose.dy || 0)), z = Math.round(pose.z || 0);
    const left = bx - 8, top = by - 13 - z, lv = pose.ghost != null ? pose.ghost : 1;
    if (!pose.hidden) ellipse(bx, by + 1, z > 6 ? 3 : 5, 1, FLOOR.wall, z > 6 ? 0.6 : 1);   // 足元の影
    rimRight.fill(-999); rimTop.fill(999);
    if (pose.hidden) return { gx: left + s.gem[0], gy: top + s.gem[1] };
    const fxp = x => face > 0 ? x : 15 - x;
    for (const [x, y, c] of s.body) {
      const X = left + fxp(x) + (y >= 11 ? pose.sway : 0), Y = top + y + (y < 12 ? pose.bob : 0);
      px(X, Y, c, lv);
      if (X > rimRight[y]) rimRight[y] = X;
      const col = x; if (Y < rimTop[col]) rimTop[col] = Y;
    }
    for (const [x, y, c] of s.stf) px(left + fxp(x) + pose.fwd * face, top + y - pose.lift + pose.bob, c, lv);
    // リムライト：宝石側（右）の輪郭と、宝石が上にあるときは頭の上端を光らせる
    if (pose.rim >= 0.34) for (let y = 2; y < 14; y++) if (rimRight[y] > -999) {
      if (y >= 11 && pose.rim < 0.67) continue;
      px(rimRight[y], top + y + (y < 12 ? pose.bob : 0), pose.rimCol);
    }
    if (pose.rim >= 0.67) for (let x = 7; x < 12; x++) if (rimTop[x] < 999) px(left + x, rimTop[x], pose.rimCol);
    const gx = left + fxp(s.gem[0]) + pose.fwd * face, gy = top + s.gem[1] - pose.lift + pose.bob;
    if (pose.gemFlash) { px(gx, gy, P.W); if (pose.gemFlash > 1) plus(gx, gy, P.cy0, 1); px(gx, gy, P.W); }
    return { gx, gy };
  }
  /* 敵（苔玉）。st = {flash, kx, ky, z, burn, chill, shock, t} */
  function drawEnemy(fx, fy, st) {
    const s = SPR.moss, z = Math.round(st.z || 0), left = Math.round(fx + (st.kx || 0)) - 8, top = Math.round(fy + (st.ky || 0)) - 13 - z;
    ellipse(fx + (st.kx || 0), fy + (st.ky || 0) + 1, 5 - (z > 3 ? 1 : 0), 1, FLOOR.wall);
    const fr = Math.floor((st.t || 0) * 24);
    for (const [x, y, c, ol] of s.body) {
      let col = c;
      if (st.flash) col = P.W;
      else if (ol && st.shock && (fr & 1)) col = st.outline || P.sh1;
      else if (ol && st.chill) col = P.fr2;
      px(left + x, top + y, col);
    }
    if (st.burn && !st.flash) for (let i = 0; i < 3; i++) {
      const hx = left + 5 + Math.floor(hash(i, Math.floor((st.t || 0) * ANIM_FPS)) * 7), hy = top + 3 + Math.floor(hash(i + 9, Math.floor((st.t || 0) * ANIM_FPS)) * 4);
      px(hx, hy, i ? P.fi2 : P.fi1); px(hx, hy - 1, P.fi3, 0.6);
    }
    if (st.chill && !st.flash) { px(left + 5, top + 2, P.fr0); px(left + 10, top + 3, P.fr1); }
  }

  /* ---------- 共通：溜め（宝石へ渦を巻いて吸い込まれる粒） ---------- */
  function chargeFx(tc, dur, gx, gy, ramp, n = 10) {
    if (tc < 0 || tc > dur) return;
    for (let i = 0; i < n; i++) {
      const st = hash(i, 11) * dur * 0.45, life = dur * 0.55, a = q60(tc) - st;
      if (a < 0 || a > life) continue;
      const p = a / life, r = 15 * (1 - easeOut(p)) + 1, ang = hash(i, 12) * TAU + p * 3.4;
      const x = gx + Math.cos(ang) * r, y = gy + Math.sin(ang) * r * 0.8;
      px(x, y, rampAt(ramp, 1 - p * 0.85));
      const r2 = r + 2, a2 = ang - 0.35;
      px(gx + Math.cos(a2) * r2, gy + Math.sin(a2) * r2 * 0.8, rampAt(ramp, 1 - p * 0.5), 0.6);
    }
  }


  /* ============================================================
     共通の部品
     ============================================================ */
  const q24 = t => Math.floor(t * 24) / 24;
  const norm = a => { a %= TAU; return a < 0 ? a + TAU : a; };

  /* つぶれた楕円の輪（足元の魔法陣や地面の輪に使う）。dash で回る破線 */
  function ellRing(cx, cy, rx, ry, c, lv = 1, dash = 0, phase = 0) {
    cx = Math.round(cx); cy = Math.round(cy);
    if (rx < 1) { px(cx, cy, c, lv); return; }
    const n = Math.max(16, Math.round(rx * 7));
    let lx = null, ly = null;
    for (let i = 0; i <= n; i++) {
      const a = i / n * TAU, x = Math.round(cx + Math.cos(a) * rx), y = Math.round(cy + Math.sin(a) * ry);
      if (dash && (Math.floor(i / n * dash + phase) & 1)) { lx = null; continue; }
      if (lx === null || (Math.abs(x - lx) <= 1 && Math.abs(y - ly) <= 1)) px(x, y, c, lv);
      else line(lx, ly, x, y, c, lv);
      lx = x; ly = y;
    }
  }

  /* ---------- 足元の魔法陣 ----------
     参考ポストの魔法少女と同じ作り：つぶれた二重の輪＋回る刻み＋縁から立ちのぼる文字の粒。
     発動の瞬間だけ白く光り、そのあと元の色へ戻って間引かれて消える。
     t = 発動からの秒（負なら溜め中）、hold = 出している長さ、elem = 色の組 */
  const CIRCLE_COL = {
    arcane: [P.ar1, P.cy1, P.ar3, P.cy0], fire: [P.fi2, P.fi1, P.fi4, P.fi0], frost: [P.fr2, P.fr1, P.fr4, P.fr0],
    shock: [P.sh2, P.sh1, P.sh4, P.sh0], heal: [P.hl2, P.hl1, P.hl3, P.hl0], holy: [P.ho1, P.ho0, P.ho3, P.W],
    aegis: [P.ag1, P.ag0, P.ag3, P.W], bloom: [P.lf2, P.lf1, P.lf3, P.lf4]
  };
  const GLYPH = [[1, 1, 0, 1], [0, 1, 1, 1], [1, 0, 1, 1], [1, 1, 1, 0]];   // 2x2 の文字片
  function magicCircle(cx, cy, t, hold, elem, size = 1, chargeDur = 0.3) {
    const col = CIRCLE_COL[elem] || CIRCLE_COL.arcane;
    const from = -chargeDur;
    if (t < from || t > hold + 0.2) return;
    const tq = q12(t), fr = Math.floor(t * ANIM_FPS);
    const grow = t < 0 ? easeOut(clamp((t - from) / Math.max(0.01, chargeDur))) : 1;
    const fade = t > hold ? 1 - (t - hold) / 0.2 : 1;
    const rx = Math.round((9 + 4 * grow) * size), ry = Math.max(2, Math.round(rx * 0.42));
    const flash = t >= 0 && t < 0.1;
    const c0 = flash ? P.W : col[0], c1 = flash ? P.W : col[1];
    // 外の輪（二重）
    ellRing(cx, cy, rx, ry, c0, fade);
    ellRing(cx, cy, rx - 2, ry - 1, (fr & 1) ? c1 : col[2], fade * 0.9, 18, tq * 2.5);
    // 輪の上の刻み（6つが回る）
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6 + tq * 1.6, x = Math.round(cx + Math.cos(a) * (rx - 1)), y = Math.round(cy + Math.sin(a) * (ry - 0.5));
      px(x, y, flash ? P.W : col[3], fade); px(x + 1, y, c0, fade * 0.7);
    }
    // 中心の菱形
    px(cx - 2, cy, c1, fade); px(cx + 2, cy, c1, fade); px(cx, cy - 1, c1, fade); px(cx, cy + 1, c1, fade);
    if (fr & 1) px(cx, cy, col[3], fade);
    // 縁から立ちのぼる文字片（溜めの間と発動直後）
    const upTo = Math.min(hold, 0.6);
    for (let i = 0; i < 10; i++) {
      const born = from + hash(i, 301) * (upTo - from), a = t - born, life = 0.55;
      if (a < 0 || a > life) continue;
      const p = a / life, ang = hash(i, 302) * TAU;
      const x = Math.round(cx + Math.cos(ang) * rx * 0.9), y = Math.round(cy + Math.sin(ang) * ry * 0.9 - p * 14 * size);
      const g = GLYPH[i & 3], c = p < 0.3 ? col[3] : p < 0.7 ? col[1] : col[2];
      for (let k = 0; k < 4; k++) if (g[k]) px(x + (k & 1), y + (k >> 1), c, fade);
    }
    // 床の照り返し
    lightPool(cx, cy, rx + 3, (flash ? 0.9 : 0.4) * fade * grow, elem === 'arcane' ? 'arcane' : elem);
  }

  /* ---------- 斬撃の三日月 ----------
     承認済みの通常攻撃と同じ「先が太く、尾は糸のように細い」形をドットで描く。
     aLead＝先端の角度、sweep＝尾までの角度（符号が回る向き）、w＝一番厚いところ、flat＝縦のつぶれ。
     erode は 0..1 で、形そのものが欠けていく（半透明にしない）。 */
  function smear(cx, cy, r, aLead, sweep, w, flat, cols, erode = 0, seed = 0, lv = 1) {
    const span = Math.abs(sweep), dir = sweep >= 0 ? 1 : -1;
    if (span < 0.02 || r < 2) return;
    const ri = Math.ceil(r) + 1, ry = Math.ceil(r * flat) + 1;
    for (let dy = -ry; dy <= ry; dy++) {
      const yy = dy / flat;
      for (let dx = -ri; dx <= ri; dx++) {
        const d = Math.sqrt(dx * dx + yy * yy);
        if (d > r + 0.5 || d < r - w - 1) continue;
        const back = norm((aLead - Math.atan2(yy, dx)) * dir);
        if (back > span) continue;
        const u = 1 - back / span;
        const th = Math.max(u > 0.04 && u < 0.985 ? 1 : 0, w * Math.pow(u, 1.6) * Math.pow(1 - u, 0.7) / 0.243);   // 先は細く鉤状に
        if (d < r - th || th <= 0) continue;
        if (erode > 0 && hash(Math.floor(back / span * 9), seed + 7) < erode * (1.1 - u * 0.6)) continue;
        const depth = r - d;                         // 外側の縁 = 白、内へ行くほど本体色 → 尾の色
        let c = depth < 0.9 || u > 0.9 ? cols[0] : depth < th * 0.5 ? cols[1] : cols[2];
        if (u < 0.28) c = depth < 0.9 ? cols[1] : cols[2];
        px(cx + dx, cy + dy, c, lv);
      }
    }
  }
  /* 一振りを時間で動かす：前半で先端が回りきり、後半は尾が追いついて欠けて消える（24fps） */
  function slash(cx, cy, r, a0, a1, w, flat, cols, age, dur, seed = 0) {
    if (age < 0 || age > dur) return;
    const p = q24(age) / dur, total = a1 - a0, sg = total >= 0 ? 1 : -1;
    if (p < 0.45) {
      const k = easeOut(p / 0.45);
      smear(cx, cy, r, a0 + total * k, sg * Math.abs(total) * Math.max(0.08, k), w, flat, cols, 0, seed);
    } else {
      const k = (p - 0.45) / 0.55;
      smear(cx, cy, r, a1, sg * Math.abs(total) * (1 - k * 0.85), w * (1 - k * 0.45), flat, cols, k * 0.9, seed);
    }
  }
  const STEEL = [P.W, P.fr0, P.fl0];                 // 刃：先端白・本体・尾の青
  const tintCols = c => [P.W, c, P.fl0];

  /* 当たりの火花（白い十字＋飛び散る粒）。b = 当たってからの秒 */
  function spark(x, y, b, ramp = RAMP.steel, seed = 0, n = 7, big = 1) {
    if (b < 0 || b > 0.32) return;
    if (b < 0.05) { plus(x, y, P.W, 2 * big); px(x, y, P.ac0); }
    else if (b < 0.09) { plus(x, y, P.ac0, big); }
    for (let i = 0; i < n; i++) {
      const a = hash(i, seed + 401) * TAU, sp = (55 + hash(i, seed + 402) * 55) * big;
      const bb = q60(b);
      px(x + Math.cos(a) * sp * bb, y + Math.sin(a) * sp * bb * 0.7 + 40 * bb * bb, rampAt(ramp, bb / 0.32));
    }
  }
  const DUST_COLS = [P.du0, P.du1, P.du2];
  /* 土煙：ふくらみながら網掛け（4×4ディザ）で薄れて消える。塗りつぶしの丸にしない */
  function dust(x, y, b, n = 6, seed = 0, spread = 10, life = 0.5, cols = null, big = 1, alpha = 1) {
    const C = cols || DUST_COLS;
    if (b < 0 || b > life) return;
    const p = q12(b) / life;
    for (let i = 0; i < n; i++) {
      const h1 = hash(i, seed + 411), h2 = hash(i, seed + 412), h3 = hash(i, seed + 413);
      const a = h1 * TAU, d = spread * easeOut(Math.min(1, p * 1.4)) * (0.5 + h2 * 0.6);
      const r = (1.3 + h3 * 1.4) * (1 + p * 1.4) * big;
      const lv = (p < 0.2 ? 0.8 : 0.8 * (1 - (p - 0.2) / 0.8)) * (0.8 + 0.2 * h2) * alpha;
      if (lv <= 0.03) continue;
      const xx = x + Math.cos(a) * d, yy = y + Math.sin(a) * d * 0.5 - p * 6 - h3 * 2;
      disc(xx + 1, yy + 1, r, C[2], lv * 0.55);                           // 下の影
      disc(xx, yy, r, C[1], lv);                                          // 本体
      disc(xx + (h1 - 0.5) * r, yy - r * 0.6, r * 0.6, C[1], lv * 0.9);    // こぶ
      disc(xx - r * 0.35, yy - r * 0.4, r * 0.45, C[0], lv * 0.7);         // 上の明るい所
    }
  }
  /* 地面のひび（放射）。glow は光っている時間 */
  function cracks(x, y, b, n, L, seed, glow, life = 0.9, cGlow = P.W, cMid = P.fl1) {
    if (b < 0 || b > life) return;
    const lv = b < life * 0.6 ? 1 : 1 - (b - life * 0.6) / (life * 0.4), grow = clamp(b / 0.06);
    for (let i = 0; i < n; i++) {
      const a = (i + hash(i, seed + 421) * 0.7) * TAU / n, Li = L * (0.6 + hash(i, seed + 422) * 0.5);
      let lx = x, ly = y;
      for (let s = 1; s <= 3; s++) {
        const f = s / 3; if (f > grow + 0.01) break;
        const j = (hash(i * 5 + s, seed + 423) * 2 - 1) * 1.8;
        const nx = x + Math.cos(a) * Li * f - Math.sin(a) * j, ny = y + (Math.sin(a) * Li * f + Math.cos(a) * j) * 0.6;
        line(lx, ly, nx, ny, b < glow ? cGlow : b < glow * 2.5 ? cMid : P.st3, lv); lx = nx; ly = ny;
      }
    }
  }
  /* 地面の衝撃の輪（つぶれた楕円が広がる） */
  function groundRing(x, y, b, R, dur, ramp, flat = 0.5) {
    if (b < 0 || b > dur) return;
    const p = b / dur, r = R * easeOut(p);
    ellRing(x, y, r, r * flat, rampAt(ramp, p * 0.9), 1);
    ellRing(x, y, r - 1, (r - 1) * flat, rampAt(ramp, p * 0.9 + 0.25), 1 - p);
  }

  /* ---------- 小さな飛び道具の絵（8方向に回す） ---------- */
  function rot(dx, dy, a) { const c = Math.cos(a), s = Math.sin(a); return [dx * c - dy * s, dx * s + dy * c]; }
  const q8 = a => Math.round(a / (Math.PI / 4)) * (Math.PI / 4);
  function drawAxe(x, y, a, lv = 1) {
    a = q8(a);
    const pts = [[-3, 0, P.wd2], [-2, 0, P.wd1], [-1, 0, P.wd1], [0, 0, P.wd1], [1, 0, P.wd0],
                 [2, -2, P.fl0], [2, -1, P.W], [3, -1, P.W], [2, 1, P.fr0], [3, 1, P.fl0], [3, 0, P.W], [2, 0, P.fr0], [3, -2, P.fl1], [3, 2, P.fl1], [4, -1, P.W], [4, 1, P.fl0]];
    for (const [dx, dy, c] of pts) { const [rx, ry] = rot(dx, dy, a); px(x + rx, y + ry, c, lv); }
  }
  function drawDagger(x, y, a, lv = 1) {
    a = q8(a);
    const pts = [[-3, 0, P.wd1], [-2, 0, P.wd1], [-1, -1, P.ho2], [-1, 0, P.ho1], [-1, 1, P.ho2], [0, 0, P.fr0], [1, 0, P.W], [2, 0, P.W], [3, 0, P.fl0], [4, 0, P.W]];
    for (const [dx, dy, c] of pts) { const [rx, ry] = rot(dx, dy, a); px(x + rx, y + ry, c, lv); }
  }
  function drawArrow(x, y, a, lv = 1, fire = false) {
    const ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
    for (let j = 0; j < 8; j++) px(x - ux * j, y - uy * j, j < 1 ? P.W : j < 6 ? (fire ? P.fi2 : P.wd0) : P.bw1, lv);
    px(x - ux * 1 + nx, y - uy * 1 + ny, P.fr0, lv); px(x - ux * 1 - nx, y - uy * 1 - ny, P.fr0, lv);
    px(x - ux * 7 + nx, y - uy * 7 + ny, P.bw1, lv); px(x - ux * 7 - nx, y - uy * 7 - ny, P.bw1, lv);
  }
  /* 速さの線（進む向きと反対に伸びる） */
  function speedLines(x0, y0, x1, y1, b, dur, n, seed, cols = [P.W, P.fr0, P.fl0]) {
    if (b < 0 || b > dur) return;
    const p = b / dur, L = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / L, uy = (y1 - y0) / L, nx = -uy, ny = ux;
    for (let i = 0; i < n; i++) {
      const off = (hash(i, seed + 431) * 2 - 1) * 5, st = hash(i, seed + 432) * 0.4, len = L * (0.3 + hash(i, seed + 433) * 0.5) * (1 - p);
      const s0 = L * (st + p * 0.6);
      const ax = x0 + ux * s0 + nx * off, ay = y0 + uy * s0 + ny * off;
      line(ax, ay, ax + ux * len, ay + uy * len, cols[i % 3], 1 - p * 0.6);
    }
  }
  /* ============================================================
     崩落（大魔導士 Lv.50）：一点に大質量を落とす
     t=0 発動。0〜0.55 足元の魔法陣と影、0.25〜0.55 石が落ちる、0.55 着弾。
     ============================================================ */
  const COLLAPSE_IMPACT = 0.55, MASS_FALL = 0.12, MASS_Z = 84;
  function massShape(dx, dy, seed) {                      // 岩の輪郭（角度ごとの凸凹）
    const a = Math.atan2(dy, dx);
    return 10 + 1.4 * Math.sin(3 * a + 1.1) + 1.1 * Math.sin(5 * a + seed) + 0.8 * Math.cos(2 * a - 0.4);
  }
  function drawMass(cx, cy, t, glow) {
    cx = Math.round(cx); cy = Math.round(cy);
    const fr = Math.floor(t * ANIM_FPS);
    for (let dy = -13; dy <= 13; dy++) for (let dx = -13; dx <= 13; dx++) {
      const d = Math.sqrt(dx * dx + dy * dy), rr = massShape(dx, dy, 2.3);
      if (d > rr + 1) continue;
      if (d > rr) { if ((fr + dx + dy) & 1) px(cx + dx, cy + dy, P.ar2, 0.7); continue; }   // 紫のにじみ（ディザ）
      if (d > rr - 1) { px(cx + dx, cy + dy, P.st4); continue; }                            // 輪郭
      const n = (-dx * 0.7 - dy * 0.75) / rr;                                               // 左上から光
      let c = n > 0.42 ? P.st0 : n > 0.12 ? P.st1 : n > -0.35 ? P.st2 : P.st3;
      const v1 = Math.abs(Math.sin(dx * 0.85 + dy * 0.42 + 1.3)), v2 = Math.abs(Math.sin(-dx * 0.5 + dy * 1.05 + 0.2));
      if ((v1 < 0.13 || v2 < 0.1) && d < rr - 2) c = glow > 1 ? P.W : ((fr & 1) ? P.cy1 : P.ar1);
      px(cx + dx, cy + dy, c);
    }
    if (glow > 0) px(cx - 2, cy - 1, P.W);
  }
  const RUNES = [[1, 0, 1, 0, 1, 0, 1, 0, 1], [0, 1, 0, 1, 1, 1, 0, 1, 0], [1, 1, 1, 0, 1, 0, 1, 1, 1], [1, 0, 0, 1, 1, 1, 0, 0, 1]];
  function collapseGround(t, o) {
    const R = o.R, tx = o.x, ty = o.y;
    if (o.cx != null) magicCircle(o.cx, o.cy + 1, t, 0.6, 'arcane', 1.15, o.charge || 0);
    // 魔法陣（着弾の範囲をそのまま形にする＝予兆）
    if (t >= 0 && t < COLLAPSE_IMPACT + 0.14) {
      const g = easeOut(clamp(t / 0.2)), fade = t > COLLAPSE_IMPACT ? 1 - (t - COLLAPSE_IMPACT) / 0.14 : 1;
      const fr = Math.floor(t * ANIM_FPS), pulse = fr & 1, rot = fr * 0.07;
      const pull = t > 0.42 ? 1 - clamp((t - 0.42) / 0.13) * 0.25 : 1;
      ring(tx, ty, R * g, pulse ? P.ar1 : P.ar2, 0.9 * fade);
      ring(tx, ty, R * g - 3, P.ar3, 0.8 * fade, 28, rot * 3);
      ring(tx, ty, R * g * 0.5 * pull, P.ar2, 0.85 * fade, 12, -rot * 4);
      for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8 + rot, rr = (R - 8) * g * pull, rx = Math.round(tx + Math.cos(a) * rr), ry = Math.round(ty + Math.sin(a) * rr);
        const rune = RUNES[i & 3], col = t > 0.45 && pulse ? P.W : P.ar1;
        for (let j = 0; j < 9; j++) if (rune[j]) px(rx - 1 + (j % 3), ry - 1 + Math.floor(j / 3), col, fade);
      }
      const dm = Math.round(3 + 2 * g);                                               // 中心の菱形
      for (let i = -dm; i <= dm; i++) { px(tx + i, ty - (dm - Math.abs(i)), P.ar1, fade); px(tx + i, ty + (dm - Math.abs(i)), P.ar1, fade); }
      if (pulse) px(tx, ty, P.W, fade);
      lightPool(tx, ty, R * g, 0.35 + 0.15 * pulse, 'arcane');
    }
    // 落ちてくる影
    if (t >= 0.2 && t < COLLAPSE_IMPACT) {
      const p = clamp((t - 0.2) / (COLLAPSE_IMPACT - 0.2)), rx = 4 + 10 * p;
      ellipse(tx, ty - 1, rx, rx * 0.45, P.st4, 0.35 + 0.45 * p);
    }
    const ti = t - COLLAPSE_IMPACT;
    if (ti < 0) return;
    // 着弾後：照り返し・衝撃波・ひび・クレーター
    lightPool(tx, ty, R * 1.25, ti < 0.08 ? 1 : 0.55 * (1 - clamp((ti - 0.08) / 0.5)), 'arcane');
    if (ti < 0.4) {
      const p = ti / 0.4, r = R * easeOut(p);
      ring(tx, ty, r, rampAt(RAMP.arcane, p * 0.9), 1);
      ring(tx, ty, r - 1, rampAt(RAMP.arcane, p * 0.9 + 0.2), 1 - p);
      ring(tx, ty, r * 0.72, P.ar3, 0.5 * (1 - p));
    }
    for (let i = 0; i < 8; i++) {                                                    // 放射状のひび
      const a = (i + hash(i, 31) * 0.6) * TAU / 8, L = Math.min(R * 0.7, 13 + hash(i, 32) * 20), grow = clamp(ti / 0.09);
      const col = ti < 0.3 ? P.ar1 : ti < 0.8 ? P.ar3 : P.st4, lv = ti < 1.2 ? 1 : 1 - (ti - 1.2) / 0.6;
      if (lv <= 0) continue;
      let x = tx, y = ty;
      const segs = 4;
      for (let s = 1; s <= segs; s++) {
        const f = s / segs; if (f > grow + 0.001) break;
        const j = (hash(i * 7 + s, 33) * 2 - 1) * 2.5;
        const nx = tx + Math.cos(a) * L * f - Math.sin(a) * j, ny = ty + (Math.sin(a) * L * f + Math.cos(a) * j) * 0.85;
        line(x, y, nx, ny, col, lv); x = nx; y = ny;
      }
      if (ti < 0.2) px(tx + Math.cos(a) * 3, ty + Math.sin(a) * 2.5, P.W);
    }
    ellipse(tx, ty, 8, 4, P.st4, ti < 1.3 ? 1 : 1 - (ti - 1.3) / 0.5);            // クレーター
    ellipse(tx, ty - 1, 6, 2, P.st3, ti < 1.3 ? 1 : 1 - (ti - 1.3) / 0.5);
  }
  function collapseAir(t, o) {
    const tx = o.x, ty = o.y, R = o.R, fr = Math.floor(t * ANIM_FPS);
    // 杖から空へ抜ける光（見本ではキャラの宝石から。実機では省略）
    if (o.gx != null && t >= 0 && t < 0.14) {
      const w = t < 0.06 ? 1 : 0, topY = 0 - SY;
      line(o.gx, o.gy, o.gx, topY, P.W); if (w) { line(o.gx - 1, o.gy - 2, o.gx - 1, topY, P.ar1); line(o.gx + 1, o.gy - 2, o.gx + 1, topY, P.ar1); }
      plus(o.gx, o.gy, P.W, t < 0.07 ? 3 : 2); plus(o.gx, o.gy, P.cy0, 1);
    }
    // 落下
    if (t >= MASS_FALL && t < COLLAPSE_IMPACT + 0.12) {
      const p = clamp((t - MASS_FALL) / (COLLAPSE_IMPACT - MASS_FALL)), z = MASS_Z * (1 - easeIn(p)), my = ty - 7 - z;
      // 尾：上へ伸びる筋
      if (p < 1) for (let i = 0; i < 5; i++) {
        const sx = tx - 6 + i * 3, L = (10 + hash(i, 41) * 18) * (0.4 + p);
        for (let k = 0; k < L; k++) px(sx, my - 9 - k + (i === 2 ? -2 : 0), k < 3 ? P.ar0 : k < L * 0.5 ? P.ar1 : P.ar3, 1 - k / L);
      }
      // 石から剥がれて空中に残る粒
      for (let i = 0; i < 12; i++) {
        const te = MASS_FALL + hash(i, 43) * (COLLAPSE_IMPACT - MASS_FALL - 0.05), a = t - te;
        if (a < 0 || a > 0.35) continue;
        const pe = clamp((te - MASS_FALL) / (COLLAPSE_IMPACT - MASS_FALL)), ze = MASS_Z * (1 - easeIn(pe));
        px(tx + (hash(i, 44) * 2 - 1) * 11, ty - 7 - ze - a * 14, rampAt(RAMP.arcane, a / 0.35));
      }
      drawMass(tx, t < COLLAPSE_IMPACT ? my : ty - 6, t, t > COLLAPSE_IMPACT - 0.04 ? 2 : 1);
    }
    const ti = t - COLLAPSE_IMPACT;
    if (ti < 0) return;
    // 閃光
    if (ti < 0.05) { disc(tx, ty - 4, 15, P.W); ring(tx, ty - 4, 19, P.ar0); }
    else if (ti < 0.1) disc(tx, ty - 4, 10, P.ar0, 0.6);
    // 砕けた石（放物線＋一度だけ跳ねる）
    const G = 300;
    for (let i = 0; i < 24; i++) {
      const big = i < 10, a0 = hash(i, 51) * TAU, sp = (big ? 45 : 70) + hash(i, 52) * 55, vz = (big ? 70 : 90) + hash(i, 53) * 70;
      const t0 = big ? 0.1 : 0.02, a = ti - t0; if (a < 0) continue;
      const tLand = 2 * vz / G; let z, d;
      if (a < tLand) { z = vz * a - 0.5 * G * a * a; d = sp * a; }
      else { const b = a - tLand, vz2 = vz * 0.3, tl2 = 2 * vz2 / G; z = b < tl2 ? vz2 * b - 0.5 * G * b * b : 0; d = sp * tLand + sp * 0.35 * Math.min(b, tl2 + 0.1); }
      const lv = a < 0.9 ? 1 : 1 - (a - 0.9) / 0.4; if (lv <= 0) continue;
      const x = tx + Math.cos(a0) * d, y = ty + Math.sin(a0) * d * 0.7;
      if (z > 1) px(x, y, P.st4, lv * 0.7);
      if (big) { px(x, y - z, P.st1, lv); px(x + 1, y - z, P.st2, lv); px(x, y - z + 1, P.st3, lv); px(x + 1, y - z + 1, (i & 1) ? P.ar1 : P.st3, lv); px(x, y - z - 1, P.st0, lv); }
      else px(x, y - z, (i & 3) ? P.st1 : P.st0, lv);
    }
    // 土煙（輪の先端に並ぶ）
    for (let i = 0; i < 10; i++) {
      const p = clamp(ti / 0.55), a = (i + hash(i, 61) * 0.5) * TAU / 10, r = R * 0.82 * easeOut(p);
      const k = 1 - clamp((ti - 0.3) / 0.7); if (k <= 0) continue;          // 薄くするのではなく縮めて消す
      const x = tx + Math.cos(a) * r, y = ty + Math.sin(a) * r * 0.8 - 2 - p * 4, rad = Math.round((1.5 + 2 * p) * k);
      const ox = hash(i, 62) > 0.5 ? 2 : -2;
      disc(x + ox, y + 1, rad - 1, P.st3); disc(x, y, rad, P.st2); if (rad >= 2) px(x - 1, y - rad + 1, P.st1);
    }
    // 立ちのぼる残り火
    for (let i = 0; i < 18; i++) {
      const t0 = 0.05 + hash(i, 71) * 0.6, a = ti - t0, life = 0.7; if (a < 0 || a > life) continue;
      const p = a / life, x = tx + (hash(i, 72) * 2 - 1) * 20 + Math.sin(a * 9 + i) * 1.5, y = ty - 3 - p * 24;
      if ((fr + i) % 5 === 0) continue;
      px(x, y, rampAt(i & 1 ? RAMP.cyan : RAMP.arcane, p));
    }
    if (ti < 0.12) plus(tx, ty - 6, P.W, 2);
  }

  /* ============================================================
     フレイム（杖 lv1）：前方の扇に 2.5 秒燃え続ける
     ============================================================ */
  function flameGround(t, o) {
    magicCircle(o.x, o.y + 1, t, o.life, 'fire', 1, o.charge || 0);
    if (t < 0 || t > o.life + 0.6) return;
    const on = t <= o.life, fr = Math.floor(t * ANIM_FPS);
    const lx = o.x + Math.cos(o.ang) * o.R * 0.5, ly = o.y + Math.sin(o.ang) * o.R * 0.5;
    const env = on ? 0.55 + 0.2 * (hash(fr, 5) > 0.5 ? 1 : 0) : 0.55 * (1 - (t - o.life) / 0.6);
    lightPool(lx, ly - 2, o.R * 0.62, env * 0.8, 'fire');
    // 床に残る火の粉と焦げ
    for (let s = 0; s <= fr; s++) {
      const age = t - s / ANIM_FPS; if (age > 0.7) continue;
      if (s / ANIM_FPS > o.life) break;
      for (let j = 0; j < 3; j++) {
        const u = hash(s * 3 + j, 21) * 2 - 1, d = o.R * (0.25 + 0.75 * hash(s * 3 + j, 22)), th = o.ang + u * o.arc;
        const x = o.x + Math.cos(th) * d, y = o.y + Math.sin(th) * d * 0.9;
        px(x, y, rampAt(RAMP.fire, 0.3 + age / 0.7 * 0.7), age > 0.5 ? 0.5 : 1);
      }
    }
  }
  /* 炎の一粒：丸ではなく上へ尖る涙形。先端が 12fps で左右に揺れる */
  function flamePuff(x, y, s, ci, lean) {
    const c = RAMP.fire[ci], hot = RAMP.fire[Math.max(0, ci - 2)];
    disc(x, y, s, c);
    if (s >= 2) { disc(x + lean, y - s, Math.max(0, s - 2), c); px(x + lean, y - s - Math.max(1, s - 1), c); }
    else px(x + lean, y - 2, c);
    if (s >= 2) disc(x, y + 1, s - 2, hot);
  }
  function flameAir(t, o) {
    if (t < 0 || t > o.life + 0.6) return;
    const EMIT = 64, LIFE = 0.52, tq = q60(t), fr12 = Math.floor(t * ANIM_FPS);
    const k0 = Math.max(0, Math.ceil((tq - LIFE) * EMIT)), k1 = Math.floor(Math.min(tq, o.life) * EMIT);
    const groundY = o.y - 4;
    for (let k = k0; k <= k1; k++) {
      const a = tq - k / EMIT; if (a < 0 || a > LIFE) continue;
      const f = a / LIFE, u = hash(k, 1) * 2 - 1, v = hash(k, 2);
      const th = o.ang + o.arc * u * 0.95;
      const d = o.R * (0.9 + 0.16 * v) * easeOut(f);
      const x = o.gx + Math.cos(th) * d, y = o.gy + Math.sin(th) * d * 0.85 + (groundY - o.gy) * f - 6 * f * f;
      let s = f < 0.1 ? 1 : Math.round(1 + 3.2 * Math.sin(Math.min(1, f * 1.15) * Math.PI * 0.85));
      if (hash(k, fr12) > 0.72) s += 1;
      const ci = Math.floor(f * 7);
      if (ci >= 6) { disc(x, y, s - 1, P.sm0); px(x, y - s, P.sm0); continue; }
      flamePuff(x, y, s, ci, (Math.floor(hash(k, fr12 + 7) * 3) - 1));
    }
    /* ---------- 上空へ舞う火花（ユーザー要望） ----------
       炎そのものは扇の中で完結していて、上へ抜けていく物が何も無かった。
       炎の面から粒を1つずつ立ち上げ、揺れながら細くなって消えるようにする。
       発生は時刻から決め打ち（hash）なので、状態を持たない＝粒の配列が増えない。 */
    const SPK = 20, SPK_LIFE = 1.05;
    const p0 = Math.max(0, Math.ceil((tq - SPK_LIFE) * SPK)), p1 = Math.floor(Math.min(tq, o.life) * SPK);
    for (let sp = p0; sp <= p1; sp++) {
      const a = tq - sp / SPK; if (a < 0 || a > SPK_LIFE) continue;
      const f = a / SPK_LIFE;
      const u = hash(sp, 41) * 2 - 1, v = hash(sp, 42), w2 = hash(sp, 43);
      const th = o.ang + o.arc * u * 0.9, dd = o.R * (0.25 + 0.65 * v);
      const x = o.gx + Math.cos(th) * dd + Math.sin(a * 7 + sp) * (2 + 2 * w2) * f;
      const y = o.gy + Math.sin(th) * dd * 0.85 - (14 + 22 * w2) * f - 6 * f * f;
      const ci = Math.min(6, Math.floor(f * 7.4));
      px(x, y, RAMP.fire[ci], 1 - f * 0.55);
      if (f < 0.3) px(x, y - 1, RAMP.fire[Math.max(0, ci - 1)], 0.75);   // 立ち上がりだけ2ドット
    }
    if (t <= o.life) {                                              // 杖先の噴き出し口
      const big = (fr12 & 1) === 0;
      plus(o.gx, o.gy, P.fi1, big ? 2 : 1); px(o.gx, o.gy, P.fi0);
      if (big) { px(o.gx + Math.cos(o.ang) * 3, o.gy, P.fi0); }
    }
  }

  /* ============================================================
     アイシクルエッジ（杖 lv2）：直線を 0.2 秒刻みで 3 回貫く氷
     ============================================================ */
  const ICE_PASSES = [0, 0.2, 0.4], ICE_TRAVEL = 0.16;
  const passTime = (tp, s, L) => tp + ICE_TRAVEL * (1 - Math.sqrt(Math.max(0, 1 - s / L)));
  function iceGround(t, o) {
    magicCircle(o.x, o.y + 1, t, 0.65, 'frost', 1, o.charge || 0);
    const L = o.R, ux = Math.cos(o.ang), uy = Math.sin(o.ang);
    // 床の照り返し（通った線に沿って）
    const any = growTimes(ICE_PASSES, o, 0.2).some(tp => t >= tp && t < tp + 0.5);
    if (any) lightPool(o.x + ux * L * 0.5, o.y + uy * L * 0.5, L * 0.5, 0.3, 'frost');
    // 霜の跡
    growTimes(ICE_PASSES, o, 0.2).forEach((tp, i) => {
      for (let s = 4; s < L; s += 3) {
        const a = t - passTime(tp, s, L); if (a < 0 || a > 0.9) continue;
        const j = (hash(i * 97 + s, 81) * 2 - 1) * 4, x = o.x + ux * s - uy * j, y = o.y + uy * s + ux * j;
        px(x, y, a < 0.2 ? P.fr1 : a < 0.5 ? P.fr3 : P.fr4, 1 - a / 0.9);
      }
    });
  }
  function iceSpike(x, y, h, w, grow, c1, c2) {
    const hh = Math.max(1, Math.round(h * grow));
    for (let r = 0; r < hh; r++) {
      const hw = Math.round((1 - r / hh) * w);
      for (let dx = -hw; dx <= hw; dx++) px(x + dx, y - r, dx < 0 ? c1 : dx > 0 ? c2 : P.fr0);
    }
    px(x, y - hh, P.W);
    hline(x - w - 1, x + w + 1, y + 1, P.fr4, 0.7);
  }
  function iceAir(t, o) {
    const L = o.R, ux = Math.cos(o.ang), uy = Math.sin(o.ang), nx = -uy, ny = ux;
    growTimes(ICE_PASSES, o, 0.2).forEach((tp, i) => {
      const a = t - tp, big = i === growTimes(ICE_PASSES, o, 0.2).length - 1;
      // 地面から生える氷（通った順に）
      const n = 7;
      for (let j = 0; j < n; j++) {
        const s = L * (j + 1) / (n + 0.4), as = t - passTime(tp, s, L) - 0.01; if (as < 0) continue;
        const side = ((j + i) & 1) ? 1 : -1, off = side * (2 + Math.floor(hash(j + i * 13, 91) * 3));
        const bx = Math.round(o.x + ux * s + nx * off), by = Math.round(o.y + uy * s + ny * off);
        const hmax = (8 + hash(j + i * 13, 92) * 6) * (big ? 1.35 : 1), w = big ? 3 : 2;
        if (as < 0.3) {
          const grow = as < 1 / ANIM_FPS ? 0.45 : 1;                           // 2コマで伸びきる
          iceSpike(bx, by, hmax, w, grow, P.fr1, P.fr3);
          iceSpike(bx - w - 1, by + 1, hmax * 0.5, 1, grow, P.fr1, P.fr3);          // 脇の小さな結晶
          if (big) iceSpike(bx + w + 1, by + 1, hmax * 0.42, 1, grow, P.fr1, P.fr3);
        } else if (as < 0.7) {                                               // 砕けて落ちる
          const b = as - 0.3;
          for (let k = 0; k < 5; k++) {
            const va = hash(k + j * 5 + i * 50, 93) * Math.PI - Math.PI, sp = 20 + hash(k + j * 5, 94) * 25, vz = 30 + hash(k, 95) * 40;
            const z = Math.max(0, hmax * 0.5 + vz * b - 0.5 * 220 * b * b);
            px(bx + Math.cos(va) * sp * b, by - z + Math.sin(va) * sp * b * 0.3, rampAt(RAMP.frost, 0.2 + b / 0.4 * 0.8));
          }
          disc(bx, by - 2, 2 + b * 8, P.fr1, 0.45 * (1 - b / 0.4));
        }
      }
      // 氷の槍
      if (a >= 0 && a <= ICE_TRAVEL + 0.03) {
        const p = clamp(a / ICE_TRAVEL), d = L * easeOut(p), len = Math.min(d, (big ? 16 : 12) + i);
        const tipx = o.x + ux * d, tipy = o.y - 5 + uy * d;
        for (let j = 0; j <= len; j++) {
          const x = tipx - ux * j, y = tipy - uy * j, f = j / Math.max(1, len);
          const c = j < 2 ? P.W : f < 0.5 ? P.fr0 : P.fr1, sc = f < 0.55 ? P.fr2 : P.fr3;
          px(x, y, c);
          if (j >= 2 && f < 0.9) { px(x + nx, y + ny, sc); px(x - nx, y - ny, sc); }
          if (j >= 3 && f < 0.7) { px(x + nx * 2, y + ny * 2, P.fr4); px(x - nx * 2, y - ny * 2, P.fr4); }
        }
        // 槍の後ろの光の粒
        for (let k = 0; k < 6; k++) {
          const s = d - len - 2 - hash(k + i * 9, 96) * 16; if (s < 0) continue;
          px(o.x + ux * s + nx * (hash(k, 97) * 6 - 3), o.y - 5 + uy * s + ny * (hash(k, 98) * 6 - 3), (Math.floor(t * 24) + k) & 1 ? P.fr0 : P.fr2);
        }
      }
      // 3回目：線の先で砕ける
      if (big && a >= ICE_TRAVEL && a < ICE_TRAVEL + 0.35) {
        const b = a - ICE_TRAVEL, ex = o.x + ux * L, ey = o.y - 5 + uy * L;
        if (b < 0.05) { plus(ex, ey, P.W, 3); disc(ex, ey, 2, P.fr0); }
        ring(ex, ey, 2 + b * 34, b < 0.1 ? P.fr0 : P.fr2, 1 - b / 0.35);
        for (let k = 0; k < 10; k++) {
          const va = k * TAU / 10 + hash(k, 99), sp = 40 + hash(k, 100) * 40;
          px(ex + Math.cos(va) * sp * b, ey + Math.sin(va) * sp * b * 0.7 + 60 * b * b, rampAt(RAMP.frost, b / 0.35));
        }
      }
    });
  }

  /* ============================================================
     ライトニング（杖 lv3）：周囲に 3 秒、0.4 秒ごとに雷が落ちる
     ============================================================ */
  function boltStrikes(o) {                    // [時刻, x, y, 大きいか, 狙った敵の番号]
    const out = [[0.02, o.x, o.y, 2, -1]];      // 最初の一本は術者（杖）へ落ちる
    const tgt = o.targets || [];
    for (let k = 1; k * 0.4 <= o.life + 0.001; k++) {
      let x, y, e = -1;
      if (tgt.length && (k % 3 !== 0)) { e = (k * 2) % tgt.length; x = tgt[e][0]; y = tgt[e][1]; }
      else { const a = hash(k, 111) * TAU, r = Math.sqrt(hash(k, 112)) * o.R * 0.85; x = o.x + Math.cos(a) * r; y = o.y + Math.sin(a) * r; }
      out.push([k * 0.4 - 0.02, x, y, 1, e]);
      const a2 = hash(k, 113) * TAU, r2 = Math.sqrt(hash(k, 114)) * o.R * 0.8;
      if (k * 0.4 + 0.2 <= o.life) out.push([k * 0.4 + 0.18, o.x + Math.cos(a2) * r2, o.y + Math.sin(a2) * r2, 0, -1]);
    }
    return out;
  }
  function boltGround(t, o) {
    magicCircle(o.x, o.y + 1, t, 0.75, 'shock', 1.1, o.charge || 0);
    if (t < 0 || t > o.life + 0.9) return;
    // 範囲の輪（回る破線）
    const fin = t > o.life ? 1 - (t - o.life) / 0.25 : 1, fin0 = clamp(t / 0.1);
    const strikes = o._strikes || (o._strikes = boltStrikes(o));
    let flash = false;
    for (const s of strikes) if (s[3] && t - s[0] >= 0 && t - s[0] < 0.07) flash = true;
    if (fin > 0) ring(o.x, o.y, o.R, flash ? P.sh1 : P.sh3, fin * fin0, 32, q12(t) * 1.4);
    if (fin > 0 && flash) ring(o.x, o.y, o.R - 1, P.sh2, 0.5 * fin, 32, q12(t) * 1.4 + 0.5);
    // 輪の中のぱちぱち
    if (t <= o.life) {
      const fr = Math.floor(t * ANIM_FPS);
      for (let i = 0; i < 6; i++) {
        const a = hash(i + fr * 7, 121) * TAU, r = Math.sqrt(hash(i + fr * 7, 122)) * o.R;
        px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r, i & 1 ? P.sh2 : P.sh3);
      }
    }
    for (const [t0, x, y, big] of strikes) {
      const b = t - t0;
      if (b >= -0.08 && b < 0) {                                           // 予兆
        if ((Math.floor(t * 24) & 1) === 0) { px(x, y, P.sh1); px(x - 2, y, P.sh3); px(x + 2, y, P.sh3); px(x, y - 2, P.sh3); px(x, y + 2, P.sh3); }
      }
      if (b < 0 || b > 0.9) continue;
      if (big && b < 0.1) lightPool(x, y, big === 2 ? 26 : 20, b < 0.05 ? 0.95 : 0.5, 'shock');
      // 焦げ跡の星
      const rays = big ? 5 : 3, lv = b < 0.4 ? 1 : 1 - (b - 0.4) / 0.5;
      for (let r = 0; r < rays; r++) {
        const a = r * TAU / rays + hash(Math.round(t0 * 100), 131), Lr = (big ? 4 : 2) + hash(r, Math.round(t0 * 100)) * 3;
        line(x, y, x + Math.cos(a) * Lr, y + Math.sin(a) * Lr * 0.7, b < 0.12 ? P.sh2 : P.sh4, lv);
      }
      px(x, y, b < 0.15 ? P.sh1 : P.sh4, lv);
    }
  }
  function boltPath(x, y, topY, seed, phase, cb) {
    const H = y - topY, n = Math.max(3, Math.ceil(H / 8));
    let px0 = x + (hash(seed, 140 + phase) * 2 - 1) * 3, py0 = topY;
    for (let i = 1; i <= n; i++) {
      const yi = topY + H * i / n, xi = i === n ? x : x + (hash(seed * 31 + i, 141 + phase) * 2 - 1) * 4.5;
      cb(px0, py0, xi, yi, i, n); px0 = xi; py0 = yi;
    }
  }
  function boltAir(t, o) {
    if (t < 0 || t > o.life + 0.9) return;
    const strikes = o._strikes || (o._strikes = boltStrikes(o));
    const topY = o.skyY;
    for (const [t0, x, yGround, big] of strikes) {
      const b = t - t0; if (b < 0 || b > 0.4) continue;
      const seed = Math.round(t0 * 1000), phase = Math.floor(b * 24) & 1;
      const y = big === 2 && o.gy != null ? o.gy : yGround;          // 最初の一本は杖の宝石に落ちる
      const X = big === 2 && o.gx != null ? o.gx : x;
      if (b < 0.16) {
        const core = b < 0.05 ? P.W : b < 0.1 ? P.sh0 : P.sh1, lvC = b < 0.1 ? 1 : 0.6;
        if (big && b < 0.1) {
          boltPath(X, y, topY, seed, phase, (a, c, d, e) => { line(a - 1, c, d - 1, e, P.sh1); line(a + 1, c, d + 1, e, P.sh1); });
          boltPath(X, y, topY, seed, phase, (a, c, d, e) => { line(a - 2, c, d - 2, e, P.sh3, 0.4); line(a + 2, c, d + 2, e, P.sh3, 0.4); });
        }
        boltPath(X, y, topY, seed, phase, (a, c, d, e, i, n) => {
          line(a, c, d, e, core, lvC);
          if (big && b < 0.1 && (i === Math.floor(n * 0.4) || i === Math.floor(n * 0.7))) {   // 枝分かれ
            const sgn = hash(seed + i, 150) > 0.5 ? 1 : -1;
            let bx = d, by = e;
            for (let s = 0; s < 3; s++) { const nx = bx + sgn * (3 + hash(seed + i * 5 + s, 151) * 3), ny = by + 4 + hash(seed + s, 152) * 3; line(bx, by, nx, ny, P.sh1); bx = nx; by = ny; }
          }
        });
      }
      // 着弾
      if (b < 0.06) { plus(X, y, P.W, big ? 3 : 1); disc(X, y, big ? 1 : 0, P.W); }
      if (big && b < 0.22) ring(X, y, 2 + b * 28, b < 0.08 ? P.sh0 : P.sh3, 1 - b / 0.22);
      if (big && b < 0.35) for (let k = 0; k < 8; k++) {
        const va = k * TAU / 8 + hash(seed + k, 160), sp = 45 + hash(seed + k, 161) * 40;
        px(X + Math.cos(va) * sp * b, y + Math.sin(va) * sp * b * 0.7 - 20 * b + 90 * b * b, rampAt(RAMP.shock, b / 0.35));
      }
    }
    // 敵から敵へ走る小さな弧
    const tg = o.targets || [];
    for (const [t0, x, y, big, e] of strikes) {
      const b = t - t0; if (!big || e < 0 || b < 0.03 || b > 0.13 || tg.length < 2) continue;
      const other = tg[(e + 1) % tg.length], mx = (x + other[0]) / 2, my = (y + other[1]) / 2 - 6;
      const ph = Math.floor(t * 24) & 1, j1 = (hash(Math.round(t0 * 100), 170 + ph) * 2 - 1) * 5, j2 = (hash(Math.round(t0 * 100), 172 + ph) * 2 - 1) * 5;
      line(x, y - 5, (x + mx) / 2, (y + my) / 2 - 5 + j1, P.sh0); line((x + mx) / 2, (y + my) / 2 - 5 + j1, mx, my - 5, P.sh1);
      line(mx, my - 5, (mx + other[0]) / 2, (my + other[1]) / 2 - 5 + j2, P.sh1); line((mx + other[0]) / 2, (my + other[1]) / 2 - 5 + j2, other[0], other[1] - 5, P.sh0);
    }
  }


  /* ============================================================
     剣・大剣・短剣
     o = {x,y: 足元, ang: 向き, R: 届く距離(ドット), life, tx,ty: 狙い(あれば), orbitA}
     体の中心は足元から 6 ドット上。
     ============================================================ */
  const body = o => [o.x, o.y - 6];
  const dirv = o => [Math.cos(o.ang), Math.sin(o.ang)];

  /* ---------- 剣 lv1 居合：踏み込み、通り道に一本の光 ---------- */
  function iaiGround(t, o) {
    const [ux, uy] = dirv(o), L = o.R, ex = o.x + ux * L, ey = o.y + uy * L;
    dust(o.x, o.y, t, 6, 11, 9, 0.45);
    dust(ex, ey, t - 0.07, 4, 12, 7, 0.4);
    if (t >= 0 && t < 0.5) lightPool(o.x + ux * L * 0.5, o.y + uy * L * 0.5, L * 0.5, 0.3 * (1 - t / 0.5), 'steel');
  }
  function iaiAir(t, o) {
    const [ux, uy] = dirv(o), L = o.R, [bx, by] = body(o), ex = bx + ux * L, ey = by + uy * L, nx = -uy, ny = ux;
    speedLines(bx, by, ex, ey, t, 0.16, 7, 13);
    // 通り道の一閃：細い線 → 太る → ちぎれて消える
    if (t >= 0.05 && t < 0.42) {
      const b = q24(t - 0.05), thick = b < 0.05 ? 0 : b < 0.12 ? 1 : 0, erode = b < 0.12 ? 0 : (b - 0.12) / 0.25;
      for (let s = 0; s <= L; s++) {
        if (erode > 0 && hash(Math.floor(s / 5), 14) < erode * 1.1) continue;
        const x = bx + ux * s, y = by + uy * s;
        px(x, y, s > L - 3 ? P.ac0 : P.W);
        if (thick) { px(x + nx, y + ny, P.fr0); px(x - nx, y - ny, P.fl0); }
      }
      // 線から横へはじける粒
      if (b >= 0.1) for (let i = 0; i < 6; i++) {
        const s = L * (0.15 + 0.7 * hash(i, 15)), sd = hash(i, 16) > 0.5 ? 1 : -1, bb = b - 0.1;
        px(bx + ux * s + nx * sd * (2 + bb * 60), by + uy * s + ny * sd * (2 + bb * 60) + bb * bb * 80, rampAt(RAMP.steel, bb / 0.3));
      }
    }
    // 抜けた先の三日月
    slash(ex, ey, 13, o.ang - 1.25, o.ang + 1.05, 4, 0.78, STEEL, t - 0.07, 0.17, 17);
  }

  /* ---------- 剣 lv2 回転斬り：一周する三日月 ---------- */
  function swspinGround(t, o) {
    groundRing(o.x, o.y, t - 0.08, o.R, 0.34, RAMP.dust, 0.5);
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + 0.3; dust(o.x + Math.cos(a) * o.R * 0.75, o.y + Math.sin(a) * o.R * 0.4, t - 0.1 - i * 0.02, 1, 20 + i, 4, 0.35); }
  }
  function swspinAir(t, o) {
    const [bx, by] = body(o);
    slash(bx, by, o.R * 0.8, o.ang + 0.6, o.ang + 0.6 - TAU * 1.02, 4, 0.78, STEEL, t, 0.3, 21);
  }

  /* ---------- 剣 lv3 多段斬り：向きを変えて3回 ---------- */
  const MULTI = [0, 0.16, 0.32];
  /* 回数は o.hits（鍛錬Lvで3〜5回。2026-12-02）。往復を繰り返し、最後の1回だけ大きく振り抜く */
  const multiTimes = o => { const n = Math.max(1, o.hits || MULTI.length), a = []; for (let i = 0; i < n; i++) a.push(i * 0.16); return a; };
  function swmultiGround(t, o) { multiTimes(o).forEach((d, i) => { const [ux, uy] = dirv(o); dust(o.x + ux * 4, o.y + uy * 4, t - d, 2, 30 + i, 5, 0.3); }); }
  function swmultiAir(t, o) {
    const [bx, by] = body(o), [ux, uy] = dirv(o), r = o.R * 0.75;
    const arcs = [[-1.0, 0.95, 4], [1.0, -0.95, 4], [-1.25, 1.2, 6]], T = multiTimes(o), n = T.length;
    T.forEach((d, i) => { const a = i === n - 1 ? arcs[2] : arcs[i & 1], k = Math.min(i, 2);
      slash(bx + ux * (2 + k * 2), by + uy * (2 + k * 2), r + k * 2, o.ang + a[0], o.ang + a[1], a[2], 0.78, STEEL, t - d, 0.19, 31 + i); });
  }

  /* ---------- 大剣 lv1 大回転斬り：太い輪を2回、床を擦る ---------- */
  const GTSPIN = [0, 0.22];
  /* 鍛錬Lvで回数が増える技（2026-12-02）。o.hits が基本の数より多ければ、同じ間隔で時刻を足す */
  function growTimes(base, o, step) { const n = Math.max(1, o.hits || base.length), a = base.slice(0, n); while (a.length < n) a.push(a[a.length - 1] + step); return a; }
  function gtspinGround(t, o) {
    growTimes(GTSPIN, o, 0.22).forEach((d, i) => {
      groundRing(o.x, o.y, t - d - 0.06, o.R * 1.05, 0.36, RAMP.dust, 0.5);
      for (let k = 0; k < 10; k++) {               // 床を擦った跡の小石
        const a = k * TAU / 10 + i, b = t - d - 0.05 - k * 0.012; if (b < 0 || b > 0.45) continue;
        const r = o.R * 0.8 + b * 30;
        px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r * 0.5 - Math.max(0, 6 * Math.sin(b / 0.45 * Math.PI)), (k & 1) ? P.du0 : P.du1);
      }
    });
    if (t >= 0 && t < 0.6) lightPool(o.x, o.y, o.R, 0.3 * (1 - t / 0.6), 'steel');
  }
  function gtspinAir(t, o) {
    const [bx, by] = body(o), cols = [P.W, P.fr1, P.fl0];
    growTimes(GTSPIN, o, 0.22).forEach((d, i) => {
      const odd = i & 1, a0 = o.ang + (odd ? 1.2 : 0.4) + (i >> 1) * 0.6;
      slash(bx, by, o.R * (odd ? 0.74 : 0.82), a0, a0 - TAU * 1.02, odd ? 7 : 8, 0.78, cols, t - d, 0.32, 41 + i);
    });
  }

  /* ---------- 大剣 lv2 地走り：扇に走る岩の波 ---------- */
  const QUAKE_T = 0.44;
  function quakeFront(t) { return t < 0.06 ? -1 : easeOut(clamp((t - 0.06) / QUAKE_T)); }
  function gtquakeGround(t, o) {
    const [ux, uy] = dirv(o), half = 35 * Math.PI / 180, p = quakeFront(t);
    // 叩きつけた所
    cracks(o.x + ux * 8, o.y + uy * 8, t - 0.05, 6, 9, 50, 0.08, 1.0);
    dust(o.x + ux * 8, o.y + uy * 8, t - 0.05, 5, 51, 9, 0.45);
    if (p < 0) return;
    const d = o.R * p;
    // 走った跡のひび（中央の線）
    for (let s = 12; s < d; s += 2) {
      const b = t - (0.06 + QUAKE_T * (1 - Math.sqrt(Math.max(0, 1 - s / o.R)))); if (b > 0.9) continue;
      const j = (hash(s, 52) * 2 - 1) * 2;
      px(o.x + ux * s - uy * j, o.y + uy * s + ux * j, b < 0.15 ? P.du0 : P.st3, b < 0.6 ? 1 : 1 - (b - 0.6) / 0.3);
    }
    // 前線の土煙
    if (t < 0.06 + QUAKE_T + 0.2) for (let k = -3; k <= 3; k++) {
      const a = o.ang + k / 3 * half, x = o.x + Math.cos(a) * d, y = o.y + Math.sin(a) * d * 0.9;
      dust(x, y, (t * 7 + k * 0.13) % 0.35, 1, 53 + k + Math.floor(t * 7) * 11, 4, 0.35);
    }
  }
  function rockSpike(x, y, h, w) {
    h = Math.round(h); if (h <= 0) return;
    for (let r = 0; r < h; r++) {
      const hw = Math.max(0, Math.round((1 - r / h) * w));
      for (let dx = -hw; dx <= hw; dx++) px(x + dx, y - r, dx < 0 ? (r > h * 0.4 ? P.st0 : P.st1) : dx > 0 ? P.st3 : P.st2);
    }
    px(x, y - h, P.st0); px(x - 1, y - h + 1, P.du0); hline(x - w - 1, x + w + 1, y + 1, P.st4, 0.6);
  }
  function gtquakeAir(t, o) {
    const [bx, by] = body(o), [ux, uy] = dirv(o), half = 35 * Math.PI / 180, p = quakeFront(t);
    // 振り下ろし（上から前へ）
    slash(bx, by, 14, -Math.PI / 2 - 0.4 * Math.sign(ux || 1), o.ang + 0.3, 6, 0.78, [P.W, P.fr1, P.fl0], t + 0.02, 0.14, 55);
    if (p < 0) return;
    // 岩の刺：前線に並び、通り過ぎたら崩れて沈む
    const rows = 5;
    for (let row = 0; row < rows; row++) {
      const s = o.R * (row + 1) / rows, ts = 0.06 + QUAKE_T * (1 - Math.sqrt(Math.max(0, 1 - s / o.R))), b = t - ts;
      if (b < 0 || b > 0.42) continue;
      const n = 3 + row;
      for (let k = 0; k < n; k++) {
        const a = o.ang + (k / (n - 1) * 2 - 1) * half * 0.95, x = Math.round(o.x + Math.cos(a) * s), y = Math.round(o.y + Math.sin(a) * s * 0.9);
        const hmax = 4 + hash(row * 9 + k, 56) * 3 + row * 0.6, grow = b < 1 / 12 ? 0.5 : b < 0.2 ? 1 : 1 - (b - 0.2) / 0.2;
        if (grow > 0) rockSpike(x, y, hmax * grow, 3);
        if (b > 0.2 && b < 0.35) for (let q = 0; q < 3; q++) { const bb = b - 0.3; px(x + (q - 1) * 3 * (1 + bb * 10), y - hmax * 0.6 - 30 * bb + 200 * bb * bb, P.st1); }
      }
    }
  }

  /* ---------- 大剣 lv3 レイジングアッパー：下から斬り上げ、光の柱で打ち上げる ---------- */
  function upperTarget(o) { const [ux, uy] = dirv(o); return o.tx != null ? [o.tx, o.ty] : [o.x + ux * o.R * 0.62, o.y + uy * o.R * 0.62]; }
  function gtupperGround(t, o) {
    const [tx, ty] = upperTarget(o);
    groundRing(tx, ty, t - 0.12, 20, 0.3, RAMP.steel, 0.45);
    cracks(tx, ty, t - 0.12, 7, 12, 60, 0.12, 1.0);
    dust(tx, ty, t - 0.12, 7, 61, 12, 0.5);
    if (t >= 0.1 && t < 0.5) lightPool(tx, ty, 26, t < 0.2 ? 0.8 : 0.4, 'steel');
  }
  function gtupperAir(t, o) {
    const [bx, by] = body(o), [ux] = dirv(o), sg = ux >= 0 ? 1 : -1, [tx, ty] = upperTarget(o);
    // 斬り上げ（下 → 前 → 上）
    slash(bx + sg * 8, by, 17, Math.PI / 2 + sg * 0.3, -Math.PI / 2 - sg * 0.3, 7, 0.9, [P.W, P.fr1, P.fl0], t, 0.2, 62);
    // 光の柱
    const b = t - 0.12;
    if (b >= 0 && b < 0.42) {
      const hgt = 56 * easeOut(clamp(b / 0.1)), w = b < 0.2 ? 3 : b < 0.3 ? 2 : 1, top = ty - 2 - hgt;
      for (let y = Math.round(ty - 2); y > top; y--) {
        const f = (ty - y) / 56;
        if (b > 0.2 && hash(Math.floor(y / 3), 63 + Math.floor(b * 24)) < (b - 0.2) * 3) continue;
        const ww = f > 0.85 ? w - 2 : f > 0.7 ? w - 1 : w;             // 上へ行くほど細く
        for (let dx = -ww; dx <= ww; dx++) px(tx + dx, y, Math.abs(dx) === ww && ww > 0 ? P.fl0 : Math.abs(dx) === ww - 1 ? P.fr0 : P.W);
      }
      for (let i = 0; i < 10; i++) {                    // 柱に沿って跳ね上がる破片
        const bb = b - hash(i, 64) * 0.08; if (bb < 0) continue;
        px(tx + (hash(i, 65) * 2 - 1) * (4 + bb * 30), ty - 4 - bb * (90 + hash(i, 66) * 60) + bb * bb * 120, rampAt(RAMP.steel, bb / 0.42));
      }
    }
    spark(tx, ty - 8, b, RAMP.steel, 67, 9, 1.4);
  }

  /* ---------- 短剣 lv1 乱斬り：細い斬り跡が交差する3回 ---------- */
  const DGS = [0, 0.12, 0.24];
  function dgslashGround(t, o) { const [ux, uy] = dirv(o); dust(o.x + ux * 3, o.y + uy * 3, t, 3, 70, 5, 0.3); }
  /* 回数は o.hits（鍛錬Lvで3〜5回。2026-12-02）。交差を繰り返し、最後の1回が縦の一閃 */
  function dgslashAir(t, o) {
    const [bx, by] = body(o), [ux, uy] = dirv(o), cx = bx + ux * 13, cy = by + uy * 13;
    const arcs0 = [[-2.3, 0.3], [2.3, -0.3], [-Math.PI / 2 - 0.2, Math.PI / 2 + 0.2]];
    const n = Math.max(1, o.hits || DGS.length), T = [], arcs = [];
    for (let i = 0; i < n; i++) { T.push(i * 0.12); arcs.push(i === n - 1 ? arcs0[2] : arcs0[i & 1]); }
    T.forEach((d, i) => {
      slash(cx, cy, 15, o.ang + arcs[i][0], o.ang + arcs[i][1], 3, 0.8, [P.W, P.fr0, P.fl0], t - d, 0.14, 71 + i);
      const b = t - d - 0.05; if (b >= 0 && b < 0.08) { plus(cx + (i - 1) * 3, cy + (i === 1 ? -2 : 2), P.W, b < 0.04 ? 2 : 1); }   // 交差点の光
    });
    // 刃先のきらめき
    if (t >= 0 && t < 0.4) for (let i = 0; i < 4; i++) {
      const fr = Math.floor(t * 24) + i * 5; if ((fr % 4) !== 0) continue;
      const a = o.ang + (hash(fr, 72) * 2 - 1) * 1.0, r = 6 + hash(fr, 73) * o.R * 0.6;
      plus(bx + Math.cos(a) * r, by + Math.sin(a) * r * 0.8, P.W, 1);
    }
  }

  /* ---------- 短剣 lv2 ダンシングソード：周りを回る一本の刃（当たり判定と同じ角度） ---------- */
  const DANCE_W = 4.5;                          // tickArts の f.a += dt*4.5 と同じ
  function danceAngle(t, o) { return o.orbitA != null ? o.orbitA : t * DANCE_W; }
  function dgdanceGround(t, o) {
    const fade = t > o.life ? 1 - (t - o.life) / 0.3 : clamp(t / 0.15);
    if (fade <= 0) return;
    ellRing(o.x, o.y - 2, o.R, o.R * 0.62, P.fl2, 0.5 * fade, 24, q12(t) * 2);
  }
  function dgdanceAir(t, o) {
    const fade = t > o.life ? 1 - (t - o.life) / 0.3 : 1; if (fade <= 0 || t < 0) return;
    const [bx, by] = body(o), a = danceAngle(t, o), R = o.R, fl = 0.62;
    // 残像の弧と、少し遅れて付いてくる2つの影
    smear(bx, by + 2, R, a, -1.0, 3, fl, [P.W, P.fr0, P.fl0], 0, 81, fade);
    for (let k = 1; k <= 2; k++) {
      const ak = a - k * 0.32;
      drawDagger(bx + Math.cos(ak) * R, by + 2 + Math.sin(ak) * R * fl, ak + Math.PI / 2, fade * (k === 1 ? 0.55 : 0.3));
    }
    const x = bx + Math.cos(a) * R, y = by + 2 + Math.sin(a) * R * fl;
    drawDagger(x, y, a + Math.PI / 2, fade);
    if ((Math.floor(t * 12) & 3) === 0) plus(x, y, P.W, 1, fade);
  }

  /* ---------- 鞘無し（周回刃）：ダンシングソードと同じ短剣を、本体の当たり判定どおりの円に置く ----------
     o.x,o.y＝主人公の足元（＝円の中心）、o.R＝軌道の半径（ドット）、o.angles＝刃ごとの今の角度。
     本編の刃は楕円ではなく正円で回る（当たり判定が正円なので、絵も正円にそろえる）。 */
  function dgbladeAir(t, o) {
    const R = o.R;
    for (const a of (o.angles || [])) {
      smear(o.x, o.y, R, a, -0.6, 2, 1, [P.W, P.fr0, P.fl0], 0, 81, 0.7);
      for (let k = 1; k <= 2; k++) {
        const ak = a - k * 0.30;
        drawDagger(o.x + Math.cos(ak) * R, o.y + Math.sin(ak) * R, ak + Math.PI / 2, k === 1 ? 0.5 : 0.25);
      }
      const x = o.x + Math.cos(a) * R, y = o.y + Math.sin(a) * R;
      drawDagger(x, y, a + Math.PI / 2, 1);
      if ((Math.floor(t * 12 + a * 3) & 3) === 0) plus(x, y, P.W, 1, 1);
    }
  }

  /* ---------- 短剣 lv3 ミラージュ：鏡のかけらが回り、姿が揺らぐ ---------- */
  function dgmirageGround(t, o) {
    if (t < 0 || t > o.life + 0.2) return;
    const fade = t > o.life ? 1 - (t - o.life) / 0.2 : 1;
    ellRing(o.x, o.y + 1, 8, 3, (Math.floor(t * 12) & 1) ? P.fl0 : P.fl1, 0.7 * fade, 12, q12(t) * 3);
    groundRing(o.x, o.y, t, 22, 0.3, RAMP.steel, 0.45);
  }
  function dgmirageAir(t, o) {
    if (t < 0 || t > o.life + 0.2) return;
    const fade = t > o.life ? 1 - (t - o.life) / 0.2 : 1, [bx, by] = body(o), tq = q12(t);
    // 鏡のかけら（4つ）が体の周りを回る
    for (let i = 0; i < 4; i++) {
      const a = i * TAU / 4 + tq * 3, r = 11 + ((i & 1) ? 1 : -1) * Math.round(Math.sin(tq * 6 + i)), x = Math.round(bx + Math.cos(a) * r), y = Math.round(by + Math.sin(a) * r * 0.55);
      const back = Math.sin(a) < 0; if (back && (Math.floor(t * 12) & 1)) continue;
      px(x, y - 2, P.W, fade); px(x - 1, y - 1, P.W, fade); px(x, y - 1, P.fr0, fade); px(x + 1, y - 1, P.fl0, fade);
      px(x - 2, y, P.fr0, fade); px(x - 1, y, P.fr0, fade); px(x, y, P.fl0, fade); px(x + 1, y, P.fl0, fade); px(x + 2, y, P.fl1, fade);
      px(x - 1, y + 1, P.fl0, fade); px(x, y + 1, P.fl1, fade); px(x + 1, y + 1, P.fl1, fade); px(x, y + 2, P.fl2, fade);
    }
    if (t < 0.12) { plus(bx, by, P.W, 4); disc(bx, by, 2, P.fr0); }
  }

  /* ============================================================
     斧・槍・弓・戦鎚
     ============================================================ */
  const AXE = [P.W, P.wd0, P.fl0];

  /* ---------- 斧 lv1 トマホーク：回る斧が線を貫いて飛ぶ ---------- */
  const TOMA_T = 0.42;
  function axeFlight(o, t, T, L, oy = 0) {
    const [ux, uy] = dirv(o), [bx, by] = body(o), p = clamp(t / T), d = L * easeOut(p);
    return [bx + ux * d - uy * oy, by + uy * d + ux * oy, p];
  }
  function axtomaGround(t, o) { const [ux, uy] = dirv(o); dust(o.x + ux * 3, o.y + uy * 3, t, 3, 90, 5, 0.3); }
  function axtomaAir(t, o) {
    if (t < 0 || t > TOMA_T + 0.2) return;
    const [x, y, p] = axeFlight(o, t, TOMA_T, o.R), fade = t > TOMA_T ? 1 - (t - TOMA_T) / 0.2 : 1, spin = Math.floor(t * 24) * (Math.PI / 4);
    // 通った跡の粒
    for (let k = 1; k <= 5; k++) {
      const tk = t - k * 0.03; if (tk < 0) break;
      const [xk, yk] = axeFlight(o, tk, TOMA_T, o.R);
      px(xk, yk + ((k & 1) ? 2 : -2), k < 3 ? P.wd0 : P.wd1, fade * (1 - k / 6));
    }
    smear(x, y, 7, spin, 3.2, 2, 1, AXE, 0, 91, fade);            // 斧の周りの回転の跡
    drawAxe(x, y, spin, fade);
  }

  /* ---------- 斧 lv2 スピンアクス：重い輪、木くずと火花 ---------- */
  function axspinGround(t, o) {
    groundRing(o.x, o.y, t - 0.08, o.R, 0.36, RAMP.dust, 0.5);
    cracks(o.x, o.y, t - 0.05, 5, 8, 92, 0.08, 0.7, P.wd0, P.wd1);
  }
  function axspinAir(t, o) {
    const [bx, by] = body(o);
    slash(bx, by, o.R * 0.78, o.ang - 0.3, o.ang - 0.3 + TAU * 1.02, 7, 0.78, AXE, t, 0.3, 93);
    for (let i = 0; i < 10; i++) {                                    // 木くず
      const b = t - 0.08 - hash(i, 94) * 0.1; if (b < 0 || b > 0.4) continue;
      const a = hash(i, 95) * TAU, r = o.R * 0.75 + b * 50;
      px(bx + Math.cos(a) * r, by + Math.sin(a) * r * 0.6 + b * b * 90, (i & 1) ? P.wd0 : P.wd1);
    }
  }

  /* ---------- 斧 lv3 スパイラルホーク：小さな斧を3つ投げる ---------- */
  const SPIRAL = [0, 0.18, 0.36], SPIRAL_T = 0.3;
  function axspiralGround(t, o) { growTimes(SPIRAL, o, 0.18).forEach((d, i) => { const [ux, uy] = dirv(o); dust(o.x + ux * 3, o.y + uy * 3, t - d, 2, 96 + i, 4, 0.25); }); }
  function axspiralAir(t, o) {
    growTimes(SPIRAL, o, 0.18).forEach((d, i) => {
      const a = t - d; if (a < 0 || a > SPIRAL_T + 0.12) return;
      const oy = ((i % 3) - 1) * 4, [x, y] = axeFlight(o, a, SPIRAL_T, o.R, oy), fade = a > SPIRAL_T ? 1 - (a - SPIRAL_T) / 0.12 : 1, spin = Math.floor(a * 24) * (Math.PI / 4) * (i === 1 ? -1 : 1);
      for (let k = 1; k <= 3; k++) { const tk = a - k * 0.03; if (tk < 0) break; const [xk, yk] = axeFlight(o, tk, SPIRAL_T, o.R, oy); px(xk, yk, P.wd1, fade * 0.7); }
      smear(x, y, 5, spin, 3 * (i === 1 ? -1 : 1), 2, 1, AXE, 0, 97 + i, fade);
      drawAxe(x, y, spin, fade);
      if (a > SPIRAL_T - 0.02 && a < SPIRAL_T + 0.08) spark(x, y, a - SPIRAL_T + 0.02, RAMP.wood, 98 + i, 5, 0.8);
    });
  }

  /* ---------- 槍 lv1 スウィング：穂先で輪を2度払う（細い弧＋柄） ---------- */
  const SWING = [0, 0.2];
  function spswingGround(t, o) { growTimes(SWING, o, 0.2).forEach((d, i) => groundRing(o.x, o.y, t - d - 0.08, o.R * 0.9, 0.24, RAMP.dust, 0.5)); }
  function spswingAir(t, o) {
    const [bx, by] = body(o), R = o.R * 0.9;
    growTimes(SWING, o, 0.2).forEach((d, i) => {
      const a = t - d, dur = 0.24; if (a < 0 || a > dur) return;
      const sg = (i & 1) ? -1 : 1, a0 = o.ang + 0.5 * sg, a1 = a0 - sg * TAU * 1.02;
      slash(bx, by, R, a0, a1, 2, 0.78, [P.W, P.fr0, P.fl0], a, dur, 100 + i);
      const p = q24(a) / dur; if (p > 0.5) return;                  // 回っている間だけ柄を見せる
      const lead = a0 + (a1 - a0) * easeOut(p / 0.45), lx = bx + Math.cos(lead) * R, ly = by + Math.sin(lead) * R * 0.78;
      line(bx + Math.cos(lead) * 4, by + Math.sin(lead) * 3, lx, ly, P.wd1);
      plus(lx, ly, P.W, 1);
    });
  }

  /* ---------- 槍 lv2 ショットランス：一瞬で伸びる針と、根元の音の輪 ---------- */
  function splanceGround(t, o) { const [ux, uy] = dirv(o); dust(o.x - ux * 3, o.y - uy * 3, t, 4, 110, 6, 0.35); }
  function splanceAir(t, o) {
    if (t < 0 || t > 0.45) return;
    const [bx, by] = body(o), [ux, uy] = dirv(o), nx = -uy, ny = ux, L = o.R;
    const ext = L * easeOut(clamp(q24(t) / 0.1)), cut = t < 0.14 ? 0 : clamp((t - 0.14) / 0.24) * L;
    for (let s = Math.round(cut); s <= ext; s++) {
      const x = bx + ux * s, y = by + uy * s, f = s / L;
      px(x, y, P.W);
      if (f < 0.75 && t < 0.2) { px(x + nx, y + ny, P.fr0); px(x - nx, y - ny, P.fl0); }
    }
    if (ext > cut) { const x = bx + ux * ext, y = by + uy * ext; plus(x, y, P.W, t < 0.12 ? 2 : 1); px(x + ux * 3, y + uy * 3, P.fr0); }
    speedLines(bx, by + 3, bx + ux * L, by + uy * L + 3, t - 0.02, 0.16, 3, 111, [P.fl0, P.fl1, P.fl0]);
    // 根元の輪（進む向きに直交する細い楕円）
    const b = t; if (b < 0.22) {
      const r = 3 + b * 50, cx = bx + ux * (6 + b * 30), cy = by + uy * (6 + b * 30);
      for (let k = 0; k < 20; k++) { const a = k / 20 * TAU, w = Math.cos(a) * r * 0.25, h = Math.sin(a) * r; px(cx + ux * w + nx * h, cy + uy * w + ny * h * 0.8, b < 0.08 ? P.W : P.fl0, 1 - b / 0.22); }
    }
  }

  /* ---------- 槍 lv3 ドラグーン：光の柱で跳び、1秒後に降ってくる ---------- */
  const DRAGOON_T = 1.0;
  function dragoonLanding(o) { const [ux, uy] = dirv(o); return o.tx != null ? [o.tx, o.ty] : [o.x + ux * o.R * 0.55, o.y + uy * o.R * 0.55]; }
  function spdragoonGround(t, o) {
    const [lx, ly] = dragoonLanding(o);
    dust(o.x, o.y, t, 7, 120, 10, 0.5);
    groundRing(o.x, o.y, t, 16, 0.25, RAMP.steel, 0.45);
    // 着地点の照準（縮んでいく輪＝あと何秒か）
    if (t > 0.1 && t < DRAGOON_T) {
      const k = (t - 0.1) / (DRAGOON_T - 0.1), r = Math.round(16 - 10 * k), fr = Math.floor(t * 12);
      ellRing(lx, ly, r, r * 0.45, (fr & 1) ? P.W : P.fl0, 1, 8, fr * 0.25);
      for (let i = 0; i < 4; i++) { const a = i * TAU / 4; px(lx + Math.cos(a) * (r + 3), ly + Math.sin(a) * (r + 3) * 0.45, P.fr0); }
      ellipse(lx, ly, 2 + 5 * k, 1 + 2 * k, P.st4, 0.4 + 0.5 * k);       // 落ちてくる影
    }
    const b = t - DRAGOON_T;
    groundRing(lx, ly, b, 30, 0.32, RAMP.steel, 0.45);
    cracks(lx, ly, b, 7, 13, 121, 0.1, 1.0);
    dust(lx, ly, b, 8, 122, 14, 0.55);
    if (b >= 0 && b < 0.3) lightPool(lx, ly, 26, b < 0.08 ? 0.9 : 0.4, 'steel');
  }
  function spdragoonAir(t, o) {
    const [lx, ly] = dragoonLanding(o), top = o.skyY != null ? o.skyY : o.y - 90;
    // 跳ぶ：足元から空へ抜ける柱
    if (t >= 0 && t < 0.2) {
      const w = t < 0.07 ? 2 : t < 0.14 ? 1 : 0;
      for (let y = Math.round(o.y - 2); y > top; y--) for (let dx = -w; dx <= w; dx++) px(o.x + dx, y, dx ? P.fr0 : P.W, t < 0.14 ? 1 : 0.5);
      speedLines(o.x, o.y, o.x, top, t, 0.2, 5, 123);
    }
    // 降る：空から着地点へ
    const b = t - DRAGOON_T;
    if (b >= -0.08 && b < 0.06) {
      const y0 = top, y1 = ly - 2, cur = b < 0 ? y0 + (y1 - y0) * easeIn((b + 0.08) / 0.08) : y1;
      for (let y = Math.round(y0); y <= cur; y++) { px(lx, y, P.W); px(lx - 1, y, P.fr0, 0.8); px(lx + 1, y, P.fl0, 0.8); }
    }
    spark(lx, ly - 5, b, RAMP.steel, 124, 10, 1.5);
  }

  /* ---------- 弓 lv1 アローレイン：空へ放ち、狙った辺りへ降る ---------- */
  function rainArrows(o) {                     // 見本用の着弾予定（実機は W.arts の arrow ごとに描く）
    const [ux, uy] = dirv(o), tx = o.tx != null ? o.tx : o.x + ux * 80, ty = o.ty != null ? o.ty : o.y + uy * 80, out = [];
    for (let i = 0; i < 8; i++) { const a = hash(i, 131) * TAU, r = Math.sqrt(hash(i, 132)) * 2.6 * TILE; out.push([0.5 + hash(i, 133) * 0.7, tx + Math.cos(a) * r, ty + Math.sin(a) * r * 0.9]); }
    return out;
  }
  function rainRing(x, y, fall, lv = 1) {       // 着弾点の輪（fall < 0 は落ち始める前）
    if (fall < 0) { ellRing(x, y, 6, 3, P.bw2, 0.6 * lv); return; }
    const r = Math.round(6 - 3 * fall);
    ellRing(x, y, r, Math.max(1, r * 0.45), fall > 0.7 ? P.bw0 : P.bw1, 0.8 * lv);
  }
  function rainArrow(x, y, fall, lv = 1) {      // 落ちてくる矢（fall: 0 → 1 で落ちきる）
    if (fall < 0 || fall >= 1) return;
    drawArrow(x, y - 2 - (1 - fall) * 30, Math.PI / 2, lv);
  }
  function rainHit(x, y, b) {
    if (b < 0 || b > 0.45) return;
    if (b < 0.25) { line(x, y, x, y - 5, P.wd0); px(x, y - 6, P.bw1); px(x - 1, y - 6, P.bw1); }   // 刺さった矢
    spark(x, y - 2, b, RAMP.bow, Math.round(x * 7 + y), 5, 0.7);
    dust(x, y, b, 2, Math.round(x + y), 4, 0.3);
  }
  function bwrainGround(t, o) {
    if (o.arrows === false) return;
    for (const [t0, x, y] of (o._rain || (o._rain = rainArrows(o)))) {
      if (t < t0 - 0.45 || t >= t0) continue;
      rainRing(x, y, clamp(1 - (t0 - t) / 0.45));
    }
  }
  function bwrainAir(t, o) {
    if (o.arrows !== false) for (const [t0, x, y] of (o._rain || (o._rain = rainArrows(o)))) {
      if (t < t0 - 0.45) continue;
      if (t < t0) rainArrow(x, y, clamp(1 - (t0 - t) / 0.45)); else rainHit(x, y, t - t0);
    }
    // 放つ：弓から空へ5本
    const [bx, by] = body(o);
    if (t >= 0 && t < 0.35) for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i - 2) * 0.16 + Math.cos(o.ang) * 0.25, d = q24(t) * 380 - i * 8;
      if (d < 0) continue;
      drawArrow(bx + Math.cos(a) * d, by + Math.sin(a) * d, a);
    }
    if (t >= 0 && t < 0.1) plus(bx + Math.cos(o.ang) * 5, by - 2, P.W, 2);
  }

  /* ---------- 弓 lv2 連射：1発ずつ相手へ（実機は撃つたびに bwshot を出す） ---------- */
  const RAPID = [0, 0.14, 0.28, 0.42, 0.56], SHOT_T = 0.1;
  function shotAir(t, x0, y0, ang, L, seed) {
    if (t < 0 || t > SHOT_T + 0.3) return;
    const ux = Math.cos(ang), uy = Math.sin(ang), p = clamp(t / SHOT_T), d = L * p;
    if (t <= SHOT_T) {
      drawArrow(x0 + ux * d, y0 + uy * d, ang);
      line(x0 + ux * Math.max(0, d - 16), y0 + uy * Math.max(0, d - 16), x0 + ux * Math.max(0, d - 8), y0 + uy * Math.max(0, d - 8), P.bw0, 0.6);
    }
    if (t < 0.05) plus(x0 + ux * 3, y0 + uy * 3, P.W, 1);
    spark(x0 + ux * L, y0 + uy * L, t - SHOT_T, RAMP.bow, seed, 6, 0.8);
  }
  function bwrapidGround() {}
  function bwrapidAir(t, o) {
    const [bx, by] = body(o), tg = o.targets;
    if (o.shots === false) { if (t < 0.08) plus(bx + Math.cos(o.ang) * 5, by, P.W, 1); return; }
    RAPID.forEach((d, i) => {
      let ang = o.ang, L = o.R * 0.7;
      if (tg && tg.length) { const e = tg[i % tg.length]; ang = Math.atan2(e[1] - 6 - by, e[0] - bx); L = Math.hypot(e[0] - bx, e[1] - 6 - by); }
      shotAir(t - d, bx, by, ang, L, 140 + i);
    });
  }
  function bwshotAir(t, o) { const [bx, by] = body(o); shotAir(t, bx, by, o.ang, o.R, 150); }

  /* ---------- 弓 lv3 バーストショット：燃える矢と、残る火の線 ---------- */
  const BURST_T = 0.2;
  function bwburstGround(t, o) {
    const [ux, uy] = dirv(o), L = o.R;
    if (t >= 0 && t < 0.7) lightPool(o.x + ux * L * 0.5, o.y + uy * L * 0.5, L * 0.45, 0.45 * (1 - t / 0.7), 'fire');
    for (let s = 6; s < L; s += 3) {                               // 床に残る焦げ
      const ts = BURST_T * (s / L), b = t - ts; if (b < 0 || b > 0.7) continue;
      px(o.x + ux * s, o.y + uy * s + (hash(s, 160) > 0.5 ? 1 : -1), b < 0.25 ? P.fi3 : P.fi5, 1 - b / 0.7);
    }
  }
  function bwburstAir(t, o) {
    if (t < 0) return;
    const [bx, by] = body(o), [ux, uy] = dirv(o), L = o.R, p = clamp(t / BURST_T), d = L * p;
    // 放った瞬間の火の輪
    if (t < 0.18) { ring(bx + ux * 4, by + uy * 4, 2 + t * 40, rampAt(RAMP.fire, t / 0.18), 1 - t / 0.18); plus(bx + ux * 4, by + uy * 4, P.fi0, 2); }
    // 通り道に残る炎の粒
    for (let s = 4; s < L; s += 4) {
      const b = t - BURST_T * (s / L); if (b < 0 || b > 0.45) continue;
      const f = b / 0.45, ci = Math.min(5, Math.floor(f * 6));
      flamePuff(bx + ux * s, by + uy * s + Math.round((hash(s, 161) - 0.5) * 3), f < 0.5 ? 2 : 1, ci, (Math.floor(t * 12) + s) % 3 - 1);
    }
    if (t <= BURST_T) { drawArrow(bx + ux * d, by + uy * d, o.ang, 1, true); plus(bx + ux * d, by + uy * d, P.fi0, 1); }
    spark(bx + ux * L, by + uy * L, t - BURST_T, RAMP.fire, 162, 8, 1.1);
  }

  /* ---------- 戦鎚 lv1 ダブルアタック：振り下ろして地面を2度打つ ---------- */
  const DOUBLE = [0, 0.2];
  function smashPoint(o, i) { const [ux, uy] = dirv(o), nx = -uy, ny = ux, sd = i ? 1 : -1; return [o.x + ux * 17 + nx * 5 * sd, o.y + uy * 17 + ny * 5 * sd]; }
  function smashGround(t, o, i, big = 1) {
    const [x, y] = smashPoint(o, i), b = t - 0.07;
    groundRing(x, y, b, 18 * big, 0.3, RAMP.holy, 0.45);
    cracks(x, y, b, 5, 9 * big, 170 + i, 0.08, 0.8, P.W, P.ho2);
    dust(x, y, b, 6, 172 + i, 10 * big, 0.45);
    if (b >= 0 && b < 0.25) lightPool(x, y, 18, b < 0.07 ? 0.8 : 0.35, 'holy');
  }
  function smashAir(t, o, i, big = 1) {
    const [bx, by] = body(o), [x, y] = smashPoint(o, i), [ux] = dirv(o), sg = ux >= 0 ? 1 : -1;
    slash(bx + sg * 4, by - 2, 13, -Math.PI / 2 - sg * 0.5, Math.atan2(y - 3 - by, x - bx), 6, 0.9, [P.W, P.ho1, P.fl0], t, 0.12, 174 + i);
    spark(x, y - 3, t - 0.07, RAMP.holy, 176 + i, 8, 1.2 * big);
  }
  function mcdoubleGround(t, o) { DOUBLE.forEach((d, i) => smashGround(t - d, o, i)); }
  function mcdoubleAir(t, o) { DOUBLE.forEach((d, i) => smashAir(t - d, o, i)); }

  /* ---------- 戦鎚 lv2 癒し打ち：打った所から癒しの輪、足元に魔法陣 ---------- */
  function healCross(x, y, c, lv = 1) { px(x, y - 1, c, lv); px(x - 1, y, c, lv); px(x, y, P.W, lv); px(x + 1, y, c, lv); px(x, y + 1, c, lv); }
  function mchealGround(t, o) {
    magicCircle(o.x, o.y + 1, t, 0.9, 'heal', 1.1, o.charge || 0);
    smashGround(t, o, 1, 1.1);
    groundRing(o.x, o.y, t - 0.12, o.healR, 0.5, RAMP.heal, 0.5);
    if (t >= 0.1 && t < 0.9) lightPool(o.x, o.y, o.healR * 0.8, 0.35 * (1 - (t - 0.1) / 0.8), 'heal');
  }
  function mchealAir(t, o) {
    smashAir(t, o, 1, 1.1);
    // 範囲の中から立ちのぼる十字（仲間の位置があればそこへ多め）
    const pts = o.allies || [];
    for (let i = 0; i < 14; i++) {
      const b = t - 0.12 - hash(i, 180) * 0.35; if (b < 0 || b > 0.7) continue;
      let x, y;
      if (i < pts.length * 3 && pts.length) { const a = pts[i % pts.length]; x = a[0] + (hash(i, 181) * 2 - 1) * 6; y = a[1] - 4; }
      else { const a = hash(i, 182) * TAU, r = Math.sqrt(hash(i, 183)) * o.healR; x = o.x + Math.cos(a) * r; y = o.y + Math.sin(a) * r * 0.6; }
      const p = b / 0.7;
      if ((Math.floor(t * 12) + i) % 4 === 0 && p > 0.5) continue;
      healCross(x, y - p * 16, p < 0.3 ? P.hl0 : p < 0.7 ? P.hl1 : P.hl2);
    }
  }

  /* ---------- 戦鎚 lv3 ホーリーシールド：金の魔法陣と、体を包む殻 ---------- */
  const SHIELD_ICON = ['..aaa..', '.abbba.', 'abcbcba', 'abbbbba', '.abcba.', '..aba..', '...a...'];
  function mcshieldGround(t, o) {
    magicCircle(o.x, o.y + 1, t, 0.9, 'holy', 1.1, o.charge || 0);
  }
  function mcshieldAir(t, o) {
    if (t < 0) return;
    const [bx, by] = body(o), fr = Math.floor(t * 12);
    // 殻：縦長の楕円。2コマで広がり、光ってから落ち着き、間引かれて消える
    if (t < 1.1) {
      const grow = t < 1 / 12 ? 0.6 : 1, lv = t < 0.8 ? 1 : 1 - (t - 0.8) / 0.3, flash = t >= 0.08 && t < 0.16;
      const rx = Math.round(11 * grow), ry = Math.round(13 * grow);
      ellRing(bx, by + 1, rx, ry, flash ? P.W : P.ho1, lv);
      ellRing(bx, by + 1, rx - 1, ry - 1, flash ? P.ho0 : P.ho3, lv * 0.5);
      for (let i = 0; i < 6; i++) {                                  // 殻の上を走る光の点
        const a = i * TAU / 6 + fr * 0.4; if (Math.sin(a) > 0.3 && (fr & 1)) continue;
        px(bx + Math.cos(a) * rx, by + 1 + Math.sin(a) * ry, P.W, lv);
      }
    }
    // 残る印（頭の上の小さな盾）
    if (t > 0.3) {
      const lv = t < 1.2 ? 1 : 1 - (t - 1.2) / 0.2, ox = bx - 3, oy = by - 18 - (fr % 6 < 3 ? 0 : 1);
      SHIELD_ICON.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') px(ox + x, oy + y, ch === 'a' ? P.ho3 : ch === 'b' ? P.ho1 : P.W, lv); }));
    }
  }

  /* ============================================================
     通常攻撃（武器7系統）・ヒット（属性5種）・弾（矢・魔弾）
     実機では 1秒に何十回も出るので、軽く・短く・読みやすく。
     ============================================================ */
  const ELEM = {
    neutral: { cols: [P.W, P.fr0, P.fl0], ramp: RAMP.steel, acc: P.ac0, tint: 'steel' },
    fire:    { cols: [P.fi0, P.fi2, P.fi4], ramp: RAMP.fire, acc: P.fi1, tint: 'fire' },
    shock:   { cols: [P.W, P.sh1, P.sh3], ramp: RAMP.shock, acc: P.sh0, tint: 'shock' },
    frost:   { cols: [P.W, P.fr1, P.fr3], ramp: RAMP.frost, acc: P.fr0, tint: 'frost' },
    arcane:  { cols: [P.W, P.ar1, P.ar3], ramp: RAMP.arcane, acc: P.ar0, tint: 'arcane' }
  };
  const elemOf = o => ELEM[o.elem] || ELEM.neutral;

  /* ---------- 振り（武器ごとの形） ---------- */
  function swingAir(t, o) {
    const E = elemOf(o), [bx, by] = body(o), [ux, uy] = dirv(o), R = Math.max(14, o.R), a = o.ang, k = o.kind || 'swordaxe';
    if (k === 'swordaxe') slash(bx, by, R * 0.8, a - 1.0, a + 0.95, 4, 0.78, E.cols, t, 0.2, 501);
    else if (k === 'greatsword') { slash(bx, by, R * 0.85, a - 1.35, a + 1.2, 6, 0.78, E.cols, t, 0.26, 502); }
    else if (k === 'dagger') {
      const cx = bx + ux * 8, cy = by + uy * 8;
      slash(cx, cy, 10, a - 2.2, a + 0.3, 2, 0.8, E.cols, t, 0.11, 503);
      slash(cx, cy, 10, a + 2.2, a - 0.3, 2, 0.8, E.cols, t - 0.07, 0.11, 504);
    } else if (k === 'hammer') {
      const sg = ux >= 0 ? 1 : -1, reach = o.hitR != null ? Math.min(R * 0.75, o.hitR) : R * 0.75,   // 当てた相手の所で打つ
            hx = bx + ux * reach, hy = by + uy * reach + 4;
      slash(bx + sg * 3, by - 2, 11, -Math.PI / 2 - sg * 0.5, Math.atan2(hy - by, hx - bx), 5, 0.9, E.cols, t, 0.12, 505);
      spark(hx, hy - 2, t - 0.07, E.ramp, 506, 6, 1);
    } else if (k === 'spear') {
      if (t < 0 || t > 0.22) return;
      const tip = o.hitR != null ? Math.min(R, o.hitR) : R;   // 刺した相手の所で止める（突き抜けて何も無い所に＋を出さない）
      const ext = tip * easeOut(clamp(q24(t) / 0.06)), cut = t < 0.1 ? 0 : clamp((t - 0.1) / 0.12) * ext, nx = -uy, ny = ux;
      for (let s = Math.round(cut); s <= ext; s++) {
        const x = bx + ux * s, y = by + uy * s;
        px(x, y, E.cols[0]); if (s > ext * 0.3 && t < 0.12) { px(x + nx, y + ny, E.cols[1]); px(x - nx, y - ny, E.cols[2]); }
      }
      if (ext > cut) plus(bx + ux * ext, by + uy * ext, E.cols[0], t < 0.08 ? 2 : 1);
    } else if (k === 'bow') {
      if (t >= 0 && t < 0.1) { plus(bx + ux * 5, by + uy * 5, P.W, t < 0.05 ? 2 : 1); speedLines(bx, by, bx - ux * 10, by - uy * 10, t, 0.1, 2, 507, [P.bw0, P.bw1, P.bw0]); }
    } else if (k === 'magicbolt') {
      if (t >= 0 && t < 0.14) { const hx = bx + ux * 6, hy = by + uy * 6 - 2; ellRing(hx, hy, 2 + t * 30, 1 + t * 14, E.cols[1], 1 - t / 0.14); plus(hx, hy, E.cols[0], t < 0.06 ? 2 : 1); }
    }
  }
  function swingGround(t, o) {
    const k = o.kind || 'swordaxe', [ux, uy] = dirv(o), R = Math.max(14, o.R);
    if (k === 'hammer') {
      const hx = o.x + ux * R * 0.75, hy = o.y + uy * R * 0.75;
      groundRing(hx, hy, t - 0.07, 9, 0.22, elemOf(o).ramp, 0.45);
      cracks(hx, hy, t - 0.07, 4, 6, 511, 0.06, 0.5, P.W, P.fl1);
    }
    if (k === 'greatsword') dust(o.x + ux * R * 0.7, o.y + uy * R * 0.7, t - 0.12, 3, 512, 5, 0.3);
  }

  /* ---------- 当たり（属性ごと） ---------- */
  function hitAir(t, o) {
    if (t < 0 || t > 0.5) return;
    const E = elemOf(o), x = o.x, y = o.y, big = o.target === 'ally' ? 0.7 : 1, e = o.elem || 'neutral', fr = Math.floor(t * 24);
    spark(x, y, t, E.ramp, 520 + (o.seed || 0), e === 'neutral' ? 7 : 5, big);
    if (e === 'fire' && t < 0.42) for (let i = 0; i < 3; i++) {
      const b = t - i * 0.04; if (b < 0) continue; const f = b / 0.38;
      if (f < 1) flamePuff(x + (i - 1) * 3 * big, y - f * 9 * big, f < 0.4 ? 2 : 1, Math.min(5, Math.floor(f * 6)), (fr + i) % 3 - 1);
    }
    if (e === 'shock' && t < 0.2) for (let i = 0; i < 3; i++) {
      const a = i * TAU / 3 + (fr & 1) * 0.5, L = (7 + (fr & 1) * 2) * big;
      const mx = x + Math.cos(a) * L * 0.5 + (hash(i, fr) - 0.5) * 3, my = y + Math.sin(a) * L * 0.5 + (hash(i + 3, fr) - 0.5) * 3;
      line(x, y, mx, my, P.sh0); line(mx, my, x + Math.cos(a) * L, y + Math.sin(a) * L, P.sh1);
    }
    if (e === 'frost' && t < 0.35) {
      ellRing(x, y, (3 + t * 22) * big, (2 + t * 10) * big, t < 0.12 ? P.fr0 : P.fr2, 1 - t / 0.35);
      for (let i = 0; i < 5; i++) {
        const a = i * TAU / 5 + 0.3, d = (3 + t * 40) * big, sx = x + Math.cos(a) * d, sy = y + Math.sin(a) * d * 0.7 + t * t * 60;
        px(sx, sy - 1, P.W); px(sx, sy, P.fr1); px(sx, sy + 1, P.fr3);
      }
    }
    if (e === 'arcane' && t < 0.4) {
      ring(x, y, (2 + t * 26) * big, rampAt(RAMP.arcane, t / 0.4), 1 - t / 0.4);
      for (let i = 0; i < 4; i++) { const g = GLYPH[i], gx = Math.round(x + (i - 1.5) * 4 * big), gy = Math.round(y - t * 22 - (i & 1) * 2);
        for (let k = 0; k < 4; k++) if (g[k]) px(gx + (k & 1), gy + (k >> 1), i & 1 ? P.ar1 : P.cy1, 1 - t / 0.4); }
    }
  }

  /* ---------- 弾（その場の位置に描く。age は揺らぎだけに使う） ---------- */
  function shotAirN(t, o) {
    const E = elemOf(o), x = o.x, y = o.y, a = o.ang, ux = Math.cos(a), uy = Math.sin(a), fr = Math.floor(t * 24);
    if (o.kind === 'arrow') {
      /* 火属性でも**矢そのものは木の色のまま**にする。
         以前は火のときだけ軸を炎色（P.fi2）で塗っていたが、軸は矢の8ドットのうち
         5ドットを占めるので、塗った時点で矢ではなく「飛んでいる火の棒」になっていた
         （ユーザー報告「火属性の矢を飛ばした際に矢ではなくて火が飛んでいるように見える」）。
         属性は矢の**後ろ**に出す。形は矢のまま、尾だけが燃える。 */
      drawArrow(x, y, a, 1, false);
      if (o.elem && o.elem !== 'neutral') plus(x, y, E.acc, 1);
      for (let k = 1; k <= 3; k++) px(x - ux * (8 + k * 3), y - uy * (8 + k * 3), k === 1 ? P.bw0 : P.bw1, 1 - k / 4);
      if (o.elem === 'fire') for (let k = 0; k < 3; k++) {          // 尾を引く炎
        const d = 12 + k * 3.4, w = ((fr + k) & 1) ? 1 : -1;
        flamePuff(x - ux * d - uy * w * 0.8, y - uy * d + ux * w * 0.8, 1, Math.min(5, 2 + k), (fr + k) % 3 - 1);
      }
      return;
    }
    // 魔弾：芯＋属性色の輪＋うねる尾
    for (let k = 7; k >= 1; k--) {
      const wob = ((fr + k) & 1) ? 1 : -1, sx = x - ux * k * 1.6 - uy * wob * (k > 3 ? 1 : 0), sy = y - uy * k * 1.6 + ux * wob * (k > 3 ? 1 : 0);
      px(sx, sy, rampAt(E.ramp, k / 8), 1 - k / 9);
    }
    disc(x, y, 1, E.cols[1]); plus(x, y, E.cols[0], (fr & 1) ? 2 : 1); px(x, y, P.W);
  }

  /* ============================================================
     大技（主人公8種）・仲間の大技（Lv.50）・スキル技・効いている間の足元の輪
     支える技は「本人の足元の魔法陣」と「仲間ひとりずつに乗る印（*_on）」に分けて描く。
     実機では仲間ごとに *_on を積み、その仲間に付いて動かす。
     ============================================================ */
  const onEach = (o, t, fn) => (o.allies || []).forEach(([x, y], i) => fn(t - 0.1 - i * 0.05, { x, y, lv: o.lv }));
  /* 大技のレベル（2026-11-07）。o.lv（1〜5）。Lv.2・4 は形を変えずに一段ずつ派手にする。
     形が変わる段（Lv.3・5）は本体が呼び方を変える（何発・何回・何列）。 */
  const ulv = o => clamp(Math.round(o.lv || 1), 1, 5);

  /* ---------- 大技：震撼（周囲を叩き割る） ---------- */
  /* 地脈断の地割れ（2026-11-07 作り直し：細い線のひびが安っぽかった）。
     中心から外へ、太さが先細る裂け目。中は暗く、上の縁は光を受け、下の縁は影。
     割れた直後は底が金に灼けて、0.5秒かけて冷えて暗くなる。途中で細い枝が分かれる。 */
  function fissure(x, y, b, a, L, seed, w0, life) {
    if (b < 0 || b > life) return;
    const grow = easeOut(clamp(b / 0.12)), fade = b < life - 0.35 ? 1 : (life - b) / 0.35;
    const heat = b < 0.06 ? 1 : Math.max(0, 1 - (b - 0.06) / 0.22);      // 割れた瞬間だけ底が灼ける
    const step = 1.5, n = Math.max(4, Math.round(L / step));
    let ang = a, cx = x, cy = y;
    const pts = [];
    for (let s = 0; s <= n; s++) {                                        // 折れ線を先に決める（画面上の向きで）
      // 曲がりは裂け目ごとに別の乱数で、元の向きから ±0.6rad に収める（全部が同じ側へ流れていた）
      if (s % 3 === 0) ang = a + clamp(ang - a + (hash(s * 31 + seed * 17, 431) - 0.5) * 0.9, -0.6, 0.6);
      pts.push([cx, cy, ang]);
      cx += Math.cos(ang) * step; cy += Math.sin(ang) * step * 0.6;
    }
    const m = Math.floor(n * grow);
    for (let s = 0; s <= m; s++) {
      const [X0, Y0, an] = pts[s], f = s / n;
      let dx = Math.cos(an), dy = Math.sin(an) * 0.6; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      const nx = -dy, ny = dx;                                            // 画面上の横向き
      const w = Math.max(0.5, w0 * (1 - f * 0.8) * (0.85 + 0.3 * hash(s, seed + 437)));
      for (let k = -w - 1; k <= w + 1; k += 0.5) {
        const X = X0 + nx * k, Y = Y0 + ny * k;
        let c, lv = fade;
        if (k <= -w - 0.5) { c = P.st1; lv *= 0.9; }                      // 上の縁：光を受けた石の角
        else if (k >= w + 0.5) { c = P.st3; }                             // 下の縁：影
        else if (heat > 0 && Math.abs(k) < Math.max(0.6, w * 0.5)) c = heat > 0.5 ? P.ho0 : P.ho2;   // 底の灼け
        else c = Math.abs(k) > w - 0.8 ? P.st4 : P.ink;                   // 裂け目の中
        px(X, Y, c, lv);
      }
      if (s % 5 === 2 && hash(s, seed + 438) < 0.55) {                    // 縁がめくれて欠けた石
        const sd = hash(s, seed + 439) < 0.5 ? -1 : 1, ex = X0 + nx * (w + 2) * sd, ey = Y0 + ny * (w + 2) * sd;
        px(ex, ey, P.st0, fade); px(ex + 1, ey, P.st1, fade); px(ex, ey + 1, P.st2, fade); px(ex + 1, ey + 1, P.st3, fade);
      }
      if (s > 4 && s < m - 4 && s % 7 === 0 && hash(s, seed + 433) < 0.35) {   // 細い枝（暗い溝だけ）
        const ba = an + (hash(s, seed + 434) < 0.5 ? -1 : 1) * (0.6 + hash(s, seed + 435) * 0.4);
        let qx = X0, qy = Y0;
        for (let k = 0; k < 4 + hash(s, seed + 436) * 5; k++) {
          qx += Math.cos(ba) * 1.4; qy += Math.sin(ba) * 0.84;
          px(qx, qy, P.ink, fade); px(qx, qy - 1, P.st2, fade * 0.8);
        }
      }
    }
  }
  /* 衝撃波の帯：線を何本も重ねず、太さのある1本の帯が広がって細り、薄れる */
  function shockBand(x, y, b, R, dur, thick, cs) {
    if (b < 0 || b > dur) return;
    const C = cs || [P.ho0, P.ho1, P.ho2];
    const p = b / dur, r = R * easeOut(p), w = Math.max(1, Math.round(thick * (1 - p * 0.8)));
    for (let k = 0; k < w; k++) {
      const c = k === 0 ? (p < 0.25 ? P.W : C[0]) : k < w - 1 ? C[1] : C[2];
      ellRing(x, y, r - k, (r - k) * 0.5, c, p < 0.5 ? 1 : 1 - (p - 0.5) / 0.5);
    }
  }
  function uQuakeGround(t, o) {
    const R = o.R, L = ulv(o), sd = (o.wave || 0) * 37;
    shockBand(o.x, o.y, t, R, 0.38, L >= 4 ? 4 : L >= 2 ? 3 : 2);           // Lv.4〜：帯が太い
    const nf = L >= 2 ? 8 : 5, life = L >= 2 ? 1.3 : 1.05;                  // Lv.2〜：地割れが長く・多く
    if ((o.wave || 0) === 0) for (let i = 0; i < nf; i++) {                // 地割れは1発目だけ（重ねると汚れる）
      const a = (i + hash(i, 601 + sd) * 0.6) * TAU / nf;
      fissure(o.x, o.y + 1, t - 0.02 - hash(i, 602) * 0.05, a, R * (L >= 2 ? 0.8 : 0.58) * (0.75 + hash(i, 603) * 0.35), 610 + i * 7, L >= 4 ? 2.6 : 2, life);
    }
    /* 煙は発ごとに大きく（衝撃が大きくなっていく）：2発目は1.5倍・3発目は2倍の粒、数も増え、長く残る */
    const wv = o.wave || 0, big = 1 + wv * 0.5, nd = (L >= 4 ? 14 : 10) + wv * 4;
    for (let i = 0; i < nd; i++) { const a = i * TAU / nd + 0.2 + wv * 0.13; dust(o.x + Math.cos(a) * R * 0.9, o.y + Math.sin(a) * R * 0.45, t - 0.22, 1 + wv, 602 + i + sd, 4 + wv * 4, 0.45 + wv * 0.2, null, big); }
    if (t >= 0 && t < 0.25) lightPool(o.x, o.y, R * 0.7, t < 0.1 ? (o.fin ? 1 : 0.8) : 0.3, 'holy');   // 光は一瞬だけ（長く残すと網の点が汚れる）
  }
  /* 地脈断の岩の棘（2026-11-07）：礫の狩人の棘と同じ描き方（参考画像から作った ROCK_SPR.spike）で、
     発ごとに大きくする。1発目は棘の絵を 0.6倍に縮めた物（色の多数決で縮めるので陰影の段は崩れない）、
     2発目は高さ18、3発目は高さ24〜30。大きいほど数を減らして、足元が岩で埋まらないようにする。 */
  let QUAKE_SPIKE_S = null;
  function shrinkSpr(rows, k) {
    const h = rows.length, w = rows[0].length, H = Math.max(3, Math.round(h * k)), Wd = Math.max(3, Math.round(w * k)), out = [];
    for (let y = 0; y < H; y++) {
      let line = '';
      for (let x = 0; x < Wd; x++) {
        const y0 = Math.floor(y / k), y1 = Math.max(y0 + 1, Math.floor((y + 1) / k)), x0 = Math.floor(x / k), x1 = Math.max(x0 + 1, Math.floor((x + 1) / k));
        const cnt = {}; let solid = 0, n = 0;
        for (let yy = y0; yy < Math.min(h, y1); yy++) for (let xx = x0; xx < Math.min(w, x1); xx++) {
          const c = rows[yy][xx]; n++; if (c === '.') continue; solid++; cnt[c] = (cnt[c] || 0) + 1;
        }
        if (solid * 2 < n) { line += '.'; continue; }
        let best = '.', bn = -1; for (const c in cnt) if (cnt[c] > bn || (cnt[c] === bn && c < best)) { bn = cnt[c]; best = c; }
        line += best;
      }
      out.push(line);
    }
    while (out.length && /^\.+$/.test(out[out.length - 1])) out.pop();
    return out;
  }
  function quakeSpike(x, y, frac, size, seed, lv = 1) {
    if (frac <= 0.05) return;
    if (!QUAKE_SPIKE_S) QUAKE_SPIKE_S = [0, 1, 2].map(i => shrinkSpr(ROCK_SPR.spike[i], 0.75));   // 0.6 だと細い茎に見えた
    const spr = size === 0 ? QUAKE_SPIKE_S[seed % 3] : size === 1 ? ROCK_SPR.spike[seed % 3] : ROCK_SPR.spike[3 + (seed % 6)];
    const hw = Math.round(spr[0].length / 2);
    for (let dx = -hw + 1; dx <= hw; dx++) px(x + dx, y + 1, P.rk4, lv);                // 床に落ちる影
    drawRockSpr(spr, x, y, lv, true, Math.max(1, Math.round(spr.length * Math.min(1, frac))));
  }
  function uQuakeAir(t, o) {
    const R = o.R, [bx, by] = body(o);
    const L = ulv(o), wv = Math.min(2, o.wave || 0), sd = wv * 53;
    if (t >= 0 && t < 0.1) { plus(bx, o.y - 2, P.W, o.fin ? 8 : 5); disc(bx, o.y - 2, o.fin ? 4 : 2, P.ho0); }
    if (o.fin && t >= 0 && t < 0.1) { disc(bx, o.y - 3, 6 - t * 30, P.W); plus(bx, o.y - 3, P.ho0, 10); }   // 最後の1発：足元が白く弾ける（輪の線は足さない）
    // 3発目の大きな棘は数を減らし、早めに沈める（敵を長く隠さない）
    const ns = [12, 9, 5][wv] + (L >= 4 ? [4, 3, 2][wv] : 0), hold = [0.18, 0.26, 0.2][wv];
    const list = [];
    for (let i = 0; i < ns; i++) {                         // 輪が通った所から岩が突き出して沈む
      const a = (i + hash(i + sd, 611) * 0.8) * TAU / ns, r = R * (0.45 + 0.5 * hash(i + sd, 612)), ts = 0.36 * (1 - Math.sqrt(Math.max(0, 1 - r / R))), b = t - ts;
      if (b < 0 || b > 0.1 + hold + 0.2) continue;
      list.push([Math.round(o.x + Math.cos(a) * r), Math.round(o.y + Math.sin(a) * r * 0.5), b, i]);
    }
    list.sort((p, q) => p[1] - q[1]);                      // 奥から描く
    for (const [x, y, b, i] of list) {
      const frac = b < 0.08 ? easeOut(b / 0.08) : b < 0.08 + hold ? 1 : 1 - (b - 0.08 - hold) / 0.2;   // 突き出す→止まる→沈む
      quakeSpike(x, y, frac, wv, i + sd, 1);
      if (b < 0.3) dust(x, y + 1, b, 2 + wv, 640 + i + sd, 5 + wv * 4, 0.3 + wv * 0.08, STONE_DUST, 0.7 + wv * 0.35, 0.8);   // 根元の土煙
      const nc = 1 + wv + (L >= 4 ? 1 : 0);                // 飛ぶ石くず（発ごと・Lv.4 で増える）
      for (let k = 0; k < nc; k++) {
        const bb = b - 0.03; if (bb < 0 || bb > 0.45) continue;
        const q = hash(i * 3 + k, 615 + sd) - 0.5, up = 50 + hash(i * 3 + k, 616) * 30 + wv * 20;
        const cx = x + q * (40 + wv * 25) * bb * 2, cy = y - 2 - up * bb + 220 * bb * bb;   // 根元から飛ぶ
        if (cy > y + 2) continue;
        const rr = 1 + wv * 0.9 + hash(i, 617) * 0.8, lvc = bb < 0.35 ? 1 : 1 - (bb - 0.35) / 0.1;   // 結晶の面は出さない（地の岩のまま）
        if (rr < 1.2) px(cx, cy, P.rs2, lvc);
        else { const set = rr >= 2.6 ? ROCK_SPR.chunk_m : ROCK_SPR.chunk_s; drawRockSpr(set[(Math.floor(bb * 14) + k) & 3], cx, cy, lvc); }
      }
    }
  }

  /* ---------- 大技：縮地（走り抜けた線が光り、遅れて斬り跡が弾ける） ---------- */
  const BLINK_T = 0.28;
  function uBlinkGround(t, o) {
    const BT = o.dur || BLINK_T;                                         // 縮地は1回ごとに速くなる（本体が o.dur を渡す）
    const [ux, uy] = dirv(o), L = o.R, ex = o.x + ux * L, ey = o.y + uy * L;
    dust(o.x, o.y, t, 8, 621, 10, 0.5); dust(ex, ey, t - BT, 8, 622, 12, 0.55);
    groundRing(o.x, o.y, t, 18, 0.25, RAMP.frost, 0.45);
    groundRing(ex, ey, t - BT, 26, 0.3, RAMP.frost, 0.45);
    cracks(ex, ey, t - BT, 6, 9, 624, 0.1, 0.7, P.W, P.fr2);
    for (let s = 4; s < L; s += 2) {                                       // 走った床に残る霜の筋
      const b = t - BT * (1 - Math.sqrt(Math.max(0, 1 - s / L))); if (b < 0 || b > 0.7) continue;
      px(o.x + ux * s, o.y + uy * s + 1, b < 0.15 ? P.fr0 : P.fr2, b < 0.35 ? 0.9 : 0.9 * (1 - (b - 0.35) / 0.35));
    }
    if (t >= 0 && t < 0.8) lightPool(o.x + ux * L * 0.5, o.y + uy * L * 0.5, L * 0.6, 0.6 * (1 - t / 0.8), 'frost');
  }
  function uBlinkAir(t, o) {
    const BT = o.dur || BLINK_T;                                         // 縮地は1回ごとに速くなる（本体が o.dur を渡す）
    if (t < 0 || t > 0.95) return;
    const [ux, uy] = dirv(o), [bx, by] = body(o), L = o.R, nx = -uy, ny = ux, d = L * easeOut(clamp(t / BT)), LV = ulv(o);
    if (LV >= 2) for (let g = 1; g <= (LV >= 4 ? 4 : 3); g++) {           // Lv.2〜：走った跡に残る残像（人の形の青い影）
      const s = d - g * 7; if (s < 2) continue;
      const a = (1 - g / 5) * (t < 0.5 ? 0.8 : 0.8 * (1 - (t - 0.5) / 0.45)); if (a <= 0) continue;
      const gx = bx + ux * s, gy = by + uy * s;
      for (let yy = -7; yy <= 3; yy++) { const w = yy < -4 ? 1 : 2; for (let xx = -w; xx <= w; xx++) px(gx + xx, gy + yy, (yy + g) & 1 ? P.cy1 : P.fr1, a * 0.7); }
    }
    if (t < 0.08) { plus(bx, by, P.W, 6); ring(bx, by, 3 + t * 90, P.cy0, 1 - t / 0.08); }   // 踏み切りの閃光
    for (let s = 0; s <= d; s++) {                                         // 太い光の帯（白い芯＋水色の縁）
      const as = t - BT * (1 - Math.sqrt(Math.max(0, 1 - s / L))); if (as > 0.55) continue;
      const x = bx + ux * s, y = by + uy * s, lv = as < 0.18 ? 1 : 1 - (as - 0.18) / 0.37, w = (as < 0.06 ? 2 : 1) - (LV >= 3 ? 0 : (as < 0.06 ? 1 : 0));   // 軌跡は細く（2026-11-07：旧の半分）。Lv.3〜 は出際だけ1段太い
      px(x, y, as < 0.1 ? P.W : as < 0.24 ? P.cy0 : P.fr1, lv);
      for (let k = 1; k <= w; k++) { const c = k === w ? P.fr2 : P.cy1; px(x + nx * k, y + ny * k, c, lv); px(x - nx * k, y - ny * k, c, lv); }
      if (as < 0.12 && (s % 5) === 0) { px(x + nx * (w + 2), y + ny * (w + 2), P.W); px(x - nx * (w + 2), y - ny * (w + 2), P.W); }
    }
    speedLines(bx, by, bx + ux * L, by + uy * L, t, BT + 0.15, 9, 623, [P.W, P.cy0, P.fr1]);
    for (let k = 0; k < 4; k++) {                                          // 通り道に遅れて弾ける斬り跡（X）
      const s = L * (0.2 + k * 0.2), b = t - BT * (s / L) - 0.08; if (b < 0 || b > 0.3) continue;
      const cx = bx + ux * s, cy = by + uy * s, ang = Math.atan2(uy, ux);
      slash(cx, cy, 9, ang + 2.4, ang + 0.7, 1, 0.8, [P.W, P.cy0, P.fr2], b, 0.16, 625 + k);   // 斬り跡は細く（2026-11-07）
      slash(cx, cy, 9, ang - 2.4, ang - 0.7, 1, 0.8, [P.W, P.cy0, P.fr2], b - 0.04, 0.16, 629 + k);
      if (b < 0.06) plus(cx, cy, P.W, LV >= 3 ? 5 : 3);
      spark(cx, cy, b, RAMP.frost, 630 + k, LV >= 3 ? 12 : 6, LV >= 3 ? 1.4 : 1);   // Lv.3〜：火花が増える
    }
    const b = t - BT;                                                 // 抜けた先の破裂
    if (b >= 0 && b < 0.45) {
      const ex = bx + ux * L, ey = by + uy * L;
      if (b < 0.1) { plus(ex, ey, P.W, 7); disc(ex, ey, 3 - b * 20, P.W); }
      ring(ex, ey, 4 + b * 70, b < 0.12 ? P.W : P.cy1, 1 - b / 0.45);
      ellRing(ex, ey + 6, 5 + b * 90, 2 + b * 36, b < 0.1 ? P.W : P.fr1, 1 - b / 0.45);
      spark(ex, ey, b, RAMP.frost, 634, 12, 1.4);
      for (let i = 0; i < 8; i++) { const a2 = i * TAU / 8, r = 6 + b * 60; if (b < 0.25) line(ex + Math.cos(a2) * r * 0.5, ey + Math.sin(a2) * r * 0.35, ex + Math.cos(a2) * r, ey + Math.sin(a2) * r * 0.7, i & 1 ? P.cy0 : P.W, 1 - b / 0.25); }
    }
  }

  /* 縮地 Lv.5：最後に、斬った所すべての斬り跡（X）が一斉に爆ぜる */
  function uBlinkBurstGround(t, o) {
    if (t < 0 || t > 0.6) return;
    groundRing(o.x, o.y, t, 22, 0.3, RAMP.frost, 0.45);
    cracks(o.x, o.y, t, 7, 12, 691, 0.1, 0.6, P.W, P.fr2);
    if (t < 0.25) lightPool(o.x, o.y, 22, t < 0.06 ? 1 : 0.5, 'frost');
  }
  function uBlinkBurstAir(t, o) {
    // 斬り跡の X が白く太く灯って、破片が外へ散る（輪は描かない。盾に見えていた。2026-11-10 レビュー）
    if (t < 0 || t > 0.5) return;
    const x = o.x, y = o.y - 6, a = o.ang || 0;
    if (t < 0.1) {
      const cs = t < 0.05 ? [P.W, P.W, P.W] : [P.W, P.cy0, P.fr1];
      slash(x, y, 14, a + 2.4, a + 0.7, 3, 0.8, cs, 0.02, 0.2, 692);
      slash(x, y, 14, a - 2.4, a - 0.7, 3, 0.8, cs, 0.02, 0.2, 693);
      if (t < 0.05) { plus(x, y, P.W, 7); disc(x, y, 3, P.W); }
    }
    const b = t - 0.04; if (b < 0) return;
    for (let i = 0; i < 10; i++) {                                        // 斬り跡が砕けて飛ぶ細い破片
      const a2 = a + (i - 4.5) * 0.62 + (hash(i, 695) - 0.5) * 0.3, sp = 70 + hash(i, 696) * 50, d = sp * b * (1 - b * 0.9);
      const x1 = x + Math.cos(a2) * d, y1 = y + Math.sin(a2) * d * 0.7, lv = b < 0.25 ? 1 : 1 - (b - 0.25) / 0.2;
      if (lv <= 0) continue;
      line(x1, y1, x1 - Math.cos(a2) * 4, y1 - Math.sin(a2) * 3, i & 1 ? P.cy0 : P.W, lv);
    }
    spark(x, y, b, RAMP.frost, 694, 8, 1.2);
  }


  /* ---------- 大技：灼髄（足元の陣から、前へ順に火柱が噴き上がる） ---------- */
  const BLAZE_COLS = 6;
  /* 火柱 k 本目の床の位置。o.off[k]（マス）だけ横へ寄せる（Lv.5：近い敵へ寄る火柱） */
  function blazeCol(o, k) {
    const [ux, uy] = dirv(o), s = o.R * (k + 1) / (BLAZE_COLS + 0.5), j = (o.off && o.off[k] || 0) * TILE;
    return [o.x + ux * s - uy * j, o.y + uy * s + ux * j];
  }
  function uBlazeGround(t, o) {
    if (!o.side) magicCircle(o.x, o.y + 1, t, 0.8, 'fire', 1.7, o.charge || 0);   // 左右の列は陣を重ねない
    const [ux, uy] = dirv(o), L = o.R, W = o.wide || 18, LV = ulv(o);
    if (t >= 0 && t < 1.4) lightPool(o.x + ux * L * 0.5, o.y + uy * L * 0.5, L * 0.6, (LV >= 4 ? 1 : 0.8) * (1 - t / 1.4), 'fire');
    if (LV >= 4 && t >= 0.1 && t < 1.5) {                                 // Lv.4〜：床が赤く灼ける（帯の中を熾火の色で網掛け）
      const lv = t < 0.9 ? 0.55 : 0.55 * (1 - (t - 0.9) / 0.6);
      for (let s = 4; s < L; s += 2) for (let j = -W * 0.7; j <= W * 0.7; j += 2) {
        if (((s + j) & 2) === 0) continue;
        px(o.x + ux * s - uy * j, o.y + uy * s + ux * j, hash(s * 7 + j, 699) < 0.3 ? P.fi3 : P.fi5, lv);
      }
    }
    for (let k = 0; k < BLAZE_COLS; k++) {                                // 火柱の根元：溶けた床のひびと焦げ
      const b = t - 0.06 - k * 0.06, [x, y] = blazeCol(o, k);
      cracks(x, y, b, 6, W * 0.5, 640 + k, 0.2, 1.3, P.fi1, P.fi4);
      groundRing(x, y, b, W * 0.7, 0.25, RAMP.fire, 0.45);
      if (b > 0.1 && b < 1.4) ellRing(x, y, W * 0.45, W * 0.2, P.fi5, 0.7 * (1 - (b - 0.1) / 1.3));
    }
    for (let s = 8; s < L; s += 2) {                                      // 帯の縁の熾火
      const b = t - 0.3 * (s / L); if (b < 0 || b > 1.3) continue;
      for (const sg of [-1, 1]) {
        const j = sg * W * (0.55 + hash(s, 631 + sg) * 0.4);
        px(o.x + ux * s - uy * j, o.y + uy * s + ux * j, b < 0.4 ? P.fi3 : P.fi5, b < 0.7 ? 1 : 1 - (b - 0.7) / 0.6);
      }
    }
  }
  function flameColumn(x, y, b, H, fr, seed, fat = 0) {                   // 1本の火柱：下から伸びて、上から崩れる（fat：太さの足し）
    if (b < 0 || b > 0.9) return;
    const grow = easeOut(clamp(b / 0.1)), top = H * grow, fall = b > 0.45 ? (b - 0.45) / 0.45 : 0;
    for (let h = 0; h < top; h += 3) {
      const f = h / H, ci = Math.min(5, Math.floor(f * 3 + fall * 3 + (b < 0.08 ? 0 : 1)));
      if (f < fall * 0.9 && fall > 0) continue;                           // 崩れた所から消える
      const wob = ((fr + Math.floor(h / 3)) % 3) - 1;
      flamePuff(x + wob + Math.sin(h * 0.5 + seed) * 1.5, y - h, (f < 0.3 ? 3 : f < 0.7 ? 2 : 1) + fat, ci, wob);
    }
    if (b < 0.12) { disc(x, y - 2, 4 - b * 20, P.W); plus(x, y - top, P.fi0, 3); }
  }
  function uBlazeAir(t, o) {
    if (t < 0) return;
    const [ux, uy] = dirv(o), [bx, by] = body(o), L = o.R, W = o.wide || 18, fr = Math.floor(t * 12), LV = ulv(o);
    if (t < 0.14 && !o.side) { disc(bx + ux * 6, by + uy * 6, 4 - t * 20, P.W); plus(bx + ux * 6, by + uy * 6, P.fi1, 5); }
    for (let s = 6; s < L; s += 4) {                                      // 地を這う炎の帯
      const b = t - 0.3 * (s / L); if (b < 0 || b > 0.6) continue;
      for (let lane = 0; lane < 3; lane++) {
        const j = (hash(s * 3 + lane, 632) * 2 - 1) * W * 0.6, f = b / 0.6, ci = Math.min(5, 1 + Math.floor(f * 5));
        flamePuff(bx + ux * s - uy * j, by + 4 + uy * s + ux * j - b * 10, f < 0.35 ? 2 : 1, ci, (fr + s + lane) % 3 - 1);
      }
    }
    const hk = (LV >= 2 ? 1.3 : 1) * (o.side ? 0.75 : 1), fat = LV >= 2 ? 1 : 0;   // Lv.2〜：火柱が太く・高く。左右の列は低く（扇に見えるように）
    for (let k = 0; k < BLAZE_COLS; k++) {                                // 前へ順に噴き上がる火柱
      const b = t - 0.06 - k * 0.06, [x, y] = blazeCol(o, k);
      flameColumn(x, y, b, (26 + (k & 1) * 8 + (k === BLAZE_COLS - 1 ? 10 : 0)) * hk, fr, k, fat);
    }
    const ne = LV >= 4 ? 64 : 28;                                         // Lv.4〜：火の粉が舞う
    for (let i = 0; i < ne; i++) {                                        // 高く舞う火の粉
      const t0 = 0.05 + hash(i, 633) * (LV >= 4 ? 1.1 : 0.7), a = t - t0; if (a < 0 || a > 0.8) continue;
      const s = L * hash(i, 634), sx = o.x + ux * s + (hash(i, 635) - 0.5) * W * 1.4;
      px(sx + Math.sin(a * 9 + i) * 2, o.y + uy * s - 6 - a * 55, rampAt(RAMP.fire, a / 0.8));
    }
  }

  /* ---------- 大技：守護・鉄壁・号令・生気（支える4つ） ---------- */
  function wardOn(t, p) {                                                  // 守護：体を覆う半球（上から閉じる）＋ 状態異常のかけらが剥がれ落ちる
    if (t < 0 || t > 0.9) return;
    const grow = clamp(t / 0.15), lv = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.3, fr = Math.floor(t * 12), rx = 10, ry = 14, LV = ulv(p);
    ellRing(p.x, p.y + 1, rx, 4, t < 0.12 ? P.W : P.hl1, lv);
    if (LV >= 2) {                                                        // Lv.2〜：光が強い（外にもう一枚、網掛けなしで）
      for (let i = 0; i <= 26; i++) { const a = Math.PI + (i / 26) * Math.PI; if (i / 26 > grow && 1 - i / 26 > grow) continue;
        px(p.x + Math.cos(a) * (rx + 2), p.y + 1 + Math.sin(a) * (ry + 2), t < 0.2 ? P.W : P.hl0, lv * 0.8); }
    }
    if (LV >= 4 && t > 0.12 && t < 0.8) {                                 // Lv.4〜：盾に紋様（菱形の紋が胸の高さに浮かぶ）
      const cy = p.y - 6, a2 = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.2;
      for (let k = -4; k <= 4; k++) { const w = 4 - Math.abs(k); px(p.x - w, cy + k, P.W, a2); px(p.x + w, cy + k, P.W, a2); }
      px(p.x, cy, P.hl0, a2); plus(p.x, cy, P.hl1, 1);
    }
    const n = 22;
    for (let i = 0; i <= n; i++) {
      const a = Math.PI + (i / n) * Math.PI; if (i / n > grow && 1 - i / n > grow) continue;
      const x = p.x + Math.cos(a) * rx, y = p.y + 1 + Math.sin(a) * ry;
      if (((i + fr) % 3) !== 0 || t < 0.2) px(x, y, t < 0.15 ? P.W : (i & 1) ? P.hl0 : P.hl1, lv);
    }
    if (t < 0.15) plus(p.x, p.y + 1 - ry, P.W, 2);
    for (let i = 0; i < 4; i++) {                                        // 剥がれ落ちる黒いかけら
      const b = t - 0.1 - i * 0.05; if (b < 0 || b > 0.4) continue;
      const x = p.x + (hash(i, 642) - 0.5) * 14 + (i & 1 ? 1 : -1) * b * 20, y = p.y - 8 + b * b * 90;
      px(x, y, P.ink, 1 - b / 0.4); px(x + 1, y, P.sm0, 1 - b / 0.4);
    }
  }
  function aegisOn(t, p) {
    if (t < 0 || t > 1.0) return;
    const grow = t < 1 / 12 ? 0.6 : 1, lv = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3, flash = t >= 0.06 && t < 0.14, fr = Math.floor(t * 12), LV = ulv(p);
    ellRing(p.x, p.y - 5, Math.round(9 * grow), Math.round(11 * grow), flash ? P.W : P.ag1, lv);
    ellRing(p.x, p.y - 5, Math.round(8 * grow), Math.round(10 * grow), P.ag3, lv * 0.5);
    for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + fr * 0.4; if ((fr + i) & 1) px(p.x + Math.cos(a) * 9, p.y - 5 + Math.sin(a) * 11, P.W, lv); }
    if (LV >= 4) for (let i = 0; i < 4; i++) {                            // Lv.4〜：体の周りを光の板が回る（奥の板は暗く）
      const a = i * TAU / 4 + t * 7, cx = p.x + Math.cos(a) * 13, cy = p.y - 5 + Math.sin(a) * 5, back = Math.sin(a) < 0;
      for (let yy = -3; yy <= 3; yy++) for (let xx = -1; xx <= 1; xx++) px(cx + xx, cy + yy, back ? P.ag3 : (yy === -3 || xx === 0 ? P.W : P.ag1), lv * (back ? 0.5 : 1));
    }
  }
  function rallyOn(t, p) {
    if (t < 0 || t > 0.9) return;
    const LV = ulv(p);
    for (let i = 0; i < 4; i++) { const b = t - i * 0.07; if (b < 0 || b > 0.7) continue; healCross(p.x + (hash(i, 641) - 0.5) * 12, p.y - 6 - b * 20, b < 0.25 ? P.hl0 : P.hl1, 1 - b / 0.7); }
    if (t < 0.12) plus(p.x, p.y - 6, P.W, 2);
    if (LV >= 4 && t < 0.7) {                                             // Lv.4〜：印が強く光る（頭上の十字と輪）
      const lv = t < 0.45 ? 1 : 1 - (t - 0.45) / 0.25, y = p.y - 16;
      for (let k = -3; k <= 3; k++) { px(p.x + k, y, P.W, lv); px(p.x, y + k, P.W, lv); }
      ellRing(p.x, p.y + 1, 9 + Math.min(t, 0.2) * 20, 4, t < 0.15 ? P.W : P.hl0, lv);
    }
  }
  function bloomOn(t, p) {
    if (t < 0 || t > 1.0) return;
    const nl = ulv(p) >= 2 ? 8 : 4;                                       // Lv.2〜：光の粒が増える
    for (let i = 0; i < nl; i++) {
      const b = t - i * 0.06; if (b < 0 || b > 0.8) continue;
      const a = i * TAU / nl + b * 7, r = 7 - b * 4, x = p.x + Math.cos(a) * r, y = p.y - 2 - b * 18 + Math.sin(a) * r * 0.4;
      px(x, y, P.lf1, 1 - b / 0.8); px(x + 1, y, P.lf2, 1 - b / 0.8); px(x, y - 1, i & 1 ? P.lf4 : P.lf0, 1 - b / 0.8);
    }
  }
  function supportGround(elem, ramp, R, tag) {
    return (t, o) => {
      const LV = ulv(o), big = (elem === 'aegis' && LV >= 2) ? 1.3 : 1;   // 鉄壁 Lv.2〜：陣が大きい
      magicCircle(o.x, o.y + 1, t, 0.8, elem, 1.5 * big, o.charge || 0);
      groundRing(o.x, o.y, t - 0.05, R != null ? R : o.R, 0.45, ramp, 0.5);
      if (tag === 'rally' && LV >= 2) groundRing(o.x, o.y, t - 0.15, (R != null ? R : o.R) * 1.35, 0.45, ramp, 0.5);   // 回帰 Lv.2〜：二重の輪
      if (elem === 'bloom' && LV >= 4) bloomFlower(o.x, o.y, t);          // 命脈 Lv.4〜：花の陣
    };
  }
  function bloomFlower(cx, cy, t) {                                       // 足元に開く6枚の花びら
    if (t < 0 || t > 1.2) return;
    const open = easeOut(clamp(t / 0.3)), lv = t < 0.85 ? 1 : 1 - (t - 0.85) / 0.35;
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6 + t * 0.8, r = 16 * open;
      for (let k = 0; k <= 10; k++) {                                     // 花びら：中心から外へ膨らんでまた細る
        const f = k / 10, w = Math.sin(f * Math.PI) * 4 * open, d = r * f;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.5;
        px(x - Math.sin(a) * w, y + Math.cos(a) * w * 0.5, k > 7 ? P.lf0 : P.lf1, lv);
        px(x + Math.sin(a) * w, y - Math.cos(a) * w * 0.5, k > 7 ? P.lf0 : P.lf2, lv);
      }
    }
    disc(cx, cy, 2, P.lf4, lv);
  }
  const uWardGround = supportGround('heal', RAMP.heal), uAegisGround = supportGround('aegis', RAMP.aegis),
        uRallyGround = supportGround('heal', RAMP.heal, null, 'rally'), uBloomGround = supportGround('bloom', RAMP.leaf);
  function uWardAir(t, o) { wardOn(t, o); onEach(o, t, wardOn); }
  function uAegisAir(t, o) { aegisOn(t, o); onEach(o, t, aegisOn); }
  function uRallyAir(t, o) {
    if (ulv(o) >= 4 && t >= 0.05 && t < 0.8) {                            // Lv.4〜：本人から仲間へ光の筋で結ぶ
      const lk = (o.pts || o.allies || []), lv = t < 0.55 ? 1 : 1 - (t - 0.55) / 0.25, fr = Math.floor(t * 24);
      lk.forEach(([x, y], i) => {
        const n = Math.max(1, Math.round(Math.hypot(x - o.x, y - o.y) / 2)), g = clamp((t - 0.05) / 0.15);
        for (let k = 0; k <= n * g; k++) { const f = k / n; if (((k + fr) % 4) === 0) continue; px(o.x + (x - o.x) * f, o.y - 6 + (y - o.y) * f, (k + fr) % 4 === 1 ? P.W : P.hl0, lv); }
      });
    }
    if (t >= 0 && t < 0.6) {                                             // 頭上の大きな十字
      const b = t, y = o.y - 22 - b * 10, lv = b < 0.4 ? 1 : 1 - (b - 0.4) / 0.2, c = b < 0.1 ? P.W : P.hl1;
      for (let k = -3; k <= 3; k++) { px(o.x + k, y, c, lv); px(o.x, y + k, c, lv); }
      px(o.x, y, P.W, lv);
    }
    rallyOn(t, o); onEach(o, t, rallyOn);
  }
  function uBloomAir(t, o) {
    const nl = ulv(o) >= 2 ? 20 : 10;                                     // Lv.2〜：光の粒（葉）が増える
    if (t >= 0 && t < 0.9) for (let i = 0; i < nl; i++) {                 // 渦を巻いて昇る葉
      const b = t - i * 0.04 * 10 / nl; if (b < 0 || b > 0.7) continue;
      const a = i * TAU / nl + b * 6, r = 12 - b * 8, x = o.x + Math.cos(a) * r, y = o.y - 3 - b * 26 + Math.sin(a) * r * 0.4;
      px(x, y, P.lf1); px(x + 1, y, P.lf2); if (i % 3 === 0) px(x, y - 1, P.lf4);
    }
    bloomOn(t, o); onEach(o, t, bloomOn);
  }

  /* 守護 Lv.5：盾が割れる（破片が散り、周りを押し返す輪） */
  function uWardBreakAir(t, o) {
    if (t < 0 || t > 0.6) return;
    if (t < 0.08) { plus(o.x, o.y - 6, P.W, 6); }
    ring(o.x, o.y - 4, 6 + easeOut(clamp(t / 0.4)) * 30, t < 0.1 ? P.W : P.hl0, 1 - t / 0.5);
    for (let i = 0; i < 12; i++) {                                        // 菱形の破片が飛んで落ちる
      const a = i * TAU / 12 + hash(i, 701), sp = 30 + hash(i, 702) * 30, x = o.x + Math.cos(a) * sp * t, y = o.y - 8 + Math.sin(a) * sp * t * 0.6 + t * t * 120;
      const c = i & 1 ? P.hl0 : P.W, lv = 1 - t / 0.6;
      px(x, y, c, lv); px(x + 1, y, P.hl1, lv); px(x, y - 1, P.hl1, lv);
    }
  }
  function uWardBreakGround(t, o) { if (t >= 0 && t < 0.4) groundRing(o.x, o.y, t, 30, 0.3, RAMP.heal, 0.5); }
  /* 鉄壁 Lv.5：終わりに、受けたぶんを返す爆発（青い板が外へ吹き飛ぶ） */
  function uAegisBurstGround(t, o) {
    if (t < 0 || t > 0.9) return;
    shockBand(o.x, o.y, t, o.R, 0.4, 4, [P.ag0 || P.W, P.ag1, P.ag3]);   // 点線の輪をやめ、太さのある帯1本（2026-11-10 レビュー）
    cracks(o.x, o.y, t, 12, o.R * 0.6, 711, 0.12, 0.9, P.W, P.ag1);
    if (t < 0.5) lightPool(o.x, o.y, o.R, t < 0.1 ? 1 : 0.5 * (1 - t / 0.5), 'frost');
  }
  function uAegisBurstAir(t, o) {
    if (t < 0 || t > 0.8) return;
    if (t < 0.12) { plus(o.x, o.y - 6, P.W, 12); disc(o.x, o.y - 6, 8 - t * 40, P.W); }   // 白い芯：反撃の重さを出す
    for (let i = 0; i < 8; i++) {                                         // 回っていた光の板が外へ吹き飛ぶ
      const a = i * TAU / 8 + 0.2, r = 10 + easeOut(clamp(t / 0.4)) * o.R * 0.9, x = o.x + Math.cos(a) * r, y = o.y - 5 + Math.sin(a) * r * 0.5, lv = t < 0.4 ? 1 : 1 - (t - 0.4) / 0.4;
      for (let yy = -3; yy <= 3; yy++) for (let xx = -1; xx <= 1; xx++) px(x + xx, y + yy, yy === -3 || xx === 0 ? P.W : P.ag1, lv);
    }
    spark(o.x, o.y - 6, t, RAMP.aegis, 712, 16, 1.2);
  }

  /* ---------- 大技：裂天（空が裂け、画面内の敵それぞれへ紫の雷） ---------- */
  function uRuinGround(t, o) {
    magicCircle(o.x, o.y + 1, t, 0.8, 'arcane', 1.9, o.charge || 0);
    for (let k = 0; k < 2; k++) { const b = t - k * 0.1; if (b >= 0 && b < 0.4) ellRing(o.x, o.y, 20 + b * 320, (20 + b * 320) * 0.5, b < 0.08 ? P.W : k ? P.ar2 : P.ar0, 0.8 * (1 - b / 0.4)); }
    if (t >= 0 && t < 0.6) lightPool(o.x, o.y, 44, t < 0.12 ? 1 : 0.5 * (1 - t / 0.6), 'arcane');
    (o.targets || []).forEach(([x, y], i) => ruinHitGround(t - 0.1 - i * 0.05, { x, y }));
  }
  function skyRift(cx, top, t, big = 1, hold = 0) {                        // 空の裂け目（横にぎざぎざに開いて閉じる。hold 秒だけ開いたまま）
    if (t < 0 || t > 0.7 + hold) return;
    const open = t < 0.12 ? t / 0.12 : t < 0.45 + hold ? 1 : 1 - (t - 0.45 - hold) / 0.25, half = 70 * big * easeOut(clamp(t / 0.15));
    let py = top + 6;
    for (let x = -half; x <= half; x += 3) {
      const y = top + 6 + (hash(Math.round(x / 3) + 50, 655) - 0.5) * 6 * big, g = Math.max(0, open * (3 - Math.abs(x) / half * 3) * big);
      line(cx + x - 3, py, cx + x, y, P.W, open);
      for (let k = 1; k <= g; k++) { px(cx + x, y - k, P.ar0, open); px(cx + x, y + k, k > 1 ? P.ar2 : P.ar1, open); }
      py = y;
    }
  }
  function uRuinAir(t, o) {
    const [bx, by] = body(o), top = o.skyY != null ? o.skyY : 0;
    if (t >= 0 && t < 0.3) {                                              // 本人から天へ抜ける太い柱
      const w = t < 0.08 ? 3 : t < 0.18 ? 2 : 1, lv = t < 0.18 ? 1 : 1 - (t - 0.18) / 0.12;
      for (let dx = -w - 1; dx <= w + 1; dx++) line(bx + dx, by - 6, bx + dx, top, Math.abs(dx) <= w - 1 ? P.W : Math.abs(dx) === w ? P.ar0 : P.ar2, lv);
      if (t < 0.1) { plus(bx, by - 8, P.W, 6); disc(bx, by - 8, 3, P.ar0); }
    }
    const LV = ulv(o), big = LV >= 4 ? 1.55 : 1;                          // Lv.4〜：裂け目が大きい
    skyRift(bx, top, t - 0.04, big);
    if (LV >= 4 && t >= 0.04 && t < 0.14) for (let yy = top; yy < by; yy += 2) line(bx - 90, yy, bx + 90, yy, P.W, 0.35 * (1 - (t - 0.04) / 0.1));   // 一瞬白く光る
    for (let i = 0; i < (LV >= 4 ? 30 : 16); i++) {                       // 裂け目から降る光の粒
      const b = t - 0.08 - hash(i, 656) * 0.4; if (b < 0 || b > 0.5) continue;
      px(bx + (hash(i, 657) - 0.5) * 120 * big, top + 8 + b * 140, b < 0.2 ? P.W : P.ar1, 1 - b / 0.5);
    }
    (o.targets || []).forEach(([x, y], i) => ruinHitAir(t - 0.1 - i * 0.05, { x, y, skyY: o.skyY, lv: o.lv }));
  }
  /* 裂天 Lv.3〜：裂け目が開いたまま、本人の頭上に2秒残る（雷は本体が順に落とす） */
  function uRuinRiftAir(t, o) {
    // 裂け目は本人の頭上の見える高さに置く（バッファの天井だと画面の外へ出て、開いたままなのが見えなかった）
    const [bx, by] = body(o), top = Math.max(o.skyY != null ? o.skyY : 0, by - 110), big = ulv(o) >= 4 ? 1.55 : 1;
    skyRift(bx, top, t, big, 1.6);
    for (let i = 0; i < 18; i++) {
      const t0 = 0.2 + hash(i, 721) * 1.9, b = t - t0; if (b < 0 || b > 0.5) continue;
      px(bx + (hash(i, 722) - 0.5) * 120 * big, top + 8 + b * 140, b < 0.2 ? P.W : P.ar1, 1 - b / 0.5);
    }
  }
  function ruinHitGround(t, o) {
    if (t < 0 || t > 1.0) return;
    magicCircle(o.x, o.y + 1, t + 0.3, 0.35, 'arcane', 0.8, 0.3);
    groundRing(o.x, o.y, t, 22, 0.32, RAMP.arcane, 0.5);
    cracks(o.x, o.y, t, 7, 11, 651, 0.14, 1.0, P.ar0, P.ar2);
    if (t < 0.3) lightPool(o.x, o.y, 22, t < 0.08 ? 1 : 0.5, 'arcane');
  }
  function ruinHitAir(t, o) {
    if (t < 0 || t > 0.6) return;
    const top = o.skyY != null ? o.skyY : o.y - 80, x = o.x, y = o.y - 6, fr = Math.floor(t * 24) & 1, seed = Math.round(x * 13 + y), LV = ulv(o);
    const wb = (LV >= 2 ? 1 : 0) + (o.big ? 2 : 0);                       // Lv.2〜：雷が太い（締めの雷はさらに太い）
    if (t < 0.16 + (o.big ? 0.08 : 0)) {                                  // 太い雷（白い芯＋紫の縁2段）と枝
      const core = t < 0.06 ? P.W : P.ar0;
      boltPath(x, y, top, seed, fr, (a, c, d, e) => {
        for (let q = 2 + wb; q >= 1; q--) { const cc = q > 1 + wb ? P.ar3 : q > 1 ? P.ar1 : P.ar0; line(a - q, c, d - q, e, cc); line(a + q, c, d + q, e, cc); }
        line(a, c, d, e, core); if (wb >= 2) { line(a - 1, c, d - 1, e, P.W); line(a + 1, c, d + 1, e, P.W); }
      });
      boltPath(x + 8 - fr * 16, y - 20, top + 30, seed + 7, fr, (a, c, d, e) => line(a, c, d, e, P.ar1, 0.8));
      if (LV >= 2) boltPath(x - 10 + fr * 20, y - 34, top + 20, seed + 13, fr, (a, c, d, e) => line(a, c, d, e, P.ar0, 0.7));   // 枝分かれが増える
    } else if (t < 0.4) {                                                 // 残光の柱（網掛けで薄れる）
      const lv = 0.7 * (1 - (t - 0.16) / 0.24);
      for (let k = y; k > top; k--) { px(x, k, P.ar1, lv); px(x - 1, k, P.ar2, lv * 0.6); px(x + 1, k, P.ar2, lv * 0.6); }
    }
    if (t < 0.1) { plus(x, y, P.W, o.big ? 10 : 6); disc(x, y, (o.big ? 6 : 3) - t * 20, P.W); }
    if (o.big && t < 0.45) { ring(x, y + 4, 8 + t * 130, t < 0.1 ? P.W : P.ar0, 1 - t / 0.45); ellRing(x, y + 6, 10 + t * 160, 5 + t * 70, P.ar1, 1 - t / 0.45); }
    spark(x, y, t, RAMP.arcane, 652, o.big ? 24 : 12, o.big ? 2 : 1.4);
    if (t < 0.35) { ring(x, y, 3 + t * 50, rampAt(RAMP.arcane, t / 0.35), 1 - t / 0.35); ring(x, y, 2 + t * 28, P.W, 0.6 * (1 - t / 0.35)); }
    for (let i = 0; i < 6; i++) {                                         // 跳ね上がる石くず
      const b = t - 0.02; if (b < 0 || b > 0.5) continue;
      const a = hash(i, 658) * Math.PI + Math.PI, sp = 30 + hash(i, 659) * 30;
      px(x + Math.cos(a) * sp * b, o.y - 2 + Math.sin(a) * sp * b + 120 * b * b, i & 1 ? P.st1 : P.ar2);
    }
  }

  /* ============ 仲間の大技（Lv.50） ============ */
  function aSpinGround(t, o) { groundRing(o.x, o.y, t - 0.06, o.R, 0.34, RAMP.dust, 0.5); cracks(o.x, o.y, t - 0.04, 6, 8, 661, 0.08, 0.7, P.ho0, P.ho2); }
  function aSpinAir(t, o) { const [bx, by] = body(o); slash(bx, by, o.R * 0.85, o.ang + 0.5, o.ang + 0.5 - TAU * 1.02, 7, 0.78, [P.W, P.ho1, P.ho3], t, 0.32, 662); }

  function bulwarkOn(t, p) {
    if (t < 0 || t > 1.3) return;
    const lv = t < 1.0 ? 1 : 1 - (t - 1.0) / 0.3, pop = t < 0.1 ? -3 : t < 0.2 ? -1 : 0, ox = p.x - 3, oy = p.y - 24 + pop;
    SHIELD_ICON.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') px(ox + x, oy + y, ch === 'a' ? P.ag3 : ch === 'b' ? P.ag1 : P.W, lv); }));
    if (t < 0.12) plus(p.x, p.y - 21, P.W, 3);
  }
  const aBulwarkGround = supportGround('aegis', RAMP.aegis);
  function aBulwarkAir(t, o) { bulwarkOn(t, o); onEach(o, t, bulwarkOn); }

  function aRainGround(t, o) { bwrainGround(t, o); }
  function aRainAir(t, o) { bwrainAir(t, o); }

  /* 焦土（置き型・6秒）：燃える円 */
  function aFieldGround(t, o) {
    if (t < 0 || t > o.life + 0.3) return;
    const R = o.R, fade = t > o.life ? 1 - (t - o.life) / 0.3 : clamp(t / 0.15), fr = Math.floor(t * 12);
    ellRing(o.x, o.y, R, R * 0.5, (fr & 1) ? P.fi2 : P.fi3, fade);
    ellRing(o.x, o.y, R - 3, (R - 3) * 0.5, P.fi4, 0.7 * fade, 24, t * 3);
    lightPool(o.x, o.y, R * 0.9, 0.55 * fade, 'fire');
    for (let i = 0; i < 24; i++) {                                       // 焦げ跡
      const a = hash(i, 671) * TAU, r = Math.sqrt(hash(i, 672)) * R * 0.9;
      px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r * 0.5, (i & 1) ? P.fi5 : P.sm0, 0.8 * fade);
    }
  }
  function aFieldAir(t, o) {
    if (t < 0 || t > o.life + 0.3) return;
    const R = o.R, k1 = Math.floor(Math.min(t, o.life) * 26), fr = Math.floor(t * 12);
    for (let k = Math.max(0, k1 - 13); k <= k1; k++) {
      const a = t - k / 26; if (a < 0 || a > 0.5) continue;
      const ang = hash(k, 673) * TAU, r = Math.sqrt(hash(k, 674)) * R * 0.85, f = a / 0.5;
      flamePuff(o.x + Math.cos(ang) * r, o.y + Math.sin(ang) * r * 0.5 - 2 - f * 10, f < 0.3 ? 2 : 1, Math.min(5, Math.floor(f * 6)), (fr + k) % 3 - 1);
    }
  }

  function aVanishGround(t, o) { dgmirageGround(t, o); }
  function aVanishAir(t, o) { dgmirageAir(t, o); }

  function graceOn(t, p) { rallyOn(t, p); }
  const aGraceGround = supportGround('heal', RAMP.heal);
  function aGraceAir(t, o) { graceOn(t, o); onEach(o, t, graceOn); }

  /* 聖域（置き型・8秒）：大きな金の陣と光の柱 */
  function aSanctGround(t, o) {
    if (t < 0 || t > o.life + 0.3) return;
    const R = o.R, fade = t > o.life ? 1 - (t - o.life) / 0.3 : clamp(t / 0.2), tq = q12(t), fr = Math.floor(t * 12);
    ellRing(o.x, o.y, R, R * 0.5, t < 0.12 ? P.W : P.ho1, fade);
    ellRing(o.x, o.y, R - 3, (R - 3) * 0.5, P.ho3, 0.8 * fade, 32, tq * 1.5);
    ellRing(o.x, o.y, R * 0.55, R * 0.27, (fr & 1) ? P.ho1 : P.ho2, 0.8 * fade, 16, -tq * 2);
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8 + tq * 0.5, x = Math.round(o.x + Math.cos(a) * (R - 7)), y = Math.round(o.y + Math.sin(a) * (R - 7) * 0.5), g = RUNES[i & 3];
      for (let j = 0; j < 9; j++) if (g[j]) px(x - 1 + (j % 3), y - 1 + Math.floor(j / 3), P.ho0, fade);
    }
    lightPool(o.x, o.y, R, 0.35 * fade, 'holy');
  }
  function aSanctAir(t, o) {
    if (t < 0 || t > o.life + 0.3) return;
    const R = o.R, fade = t > o.life ? 1 - (t - o.life) / 0.3 : 1, fr = Math.floor(t * 12);
    for (let i = 0; i < 4; i++) {                                         // 陣の四方に立つ光の柱
      const a = i * TAU / 4 + Math.PI / 4, x = Math.round(o.x + Math.cos(a) * R), y = Math.round(o.y + Math.sin(a) * R * 0.5), h = 22 + ((fr + i) % 3) * 2;
      for (let k = 0; k < h; k++) px(x, y - k, k < 3 ? P.W : P.ho0, fade * (1 - k / h));
      if ((fr + i) & 1) px(x - 1, y - h * 0.5, P.ho1, fade);
    }
    for (let i = 0; i < 10; i++) {
      const t0 = (i * 0.37) % 1.2, a = (t % 1.2) - t0; if (a < 0 || a > 0.8) continue;
      const ang = hash(i, 681) * TAU, r = Math.sqrt(hash(i, 682)) * R * 0.8;
      px(o.x + Math.cos(ang) * r, o.y + Math.sin(ang) * r * 0.5 - a * 24, a < 0.3 ? P.W : P.ho1, fade * (1 - a / 0.8));
    }
  }

  /* ============ スキル技 ============ */
  /* 衝撃波：前へ広がる弧の波（通常攻撃とは別の形） */
  function sWaveGround(t, o) {
    const half = (o.arc || 1.5) / 2, p = clamp(t / 0.3), d = 10 + (o.R - 10) * easeOut(p);
    if (t >= 0 && t < 0.4) for (let k = -3; k <= 3; k++) { const a = o.ang + k / 3 * half; dust(o.x + Math.cos(a) * d, o.y + Math.sin(a) * d * 0.9, t * 0.8, 1, 690 + k, 3, 0.35); }
    if (t >= 0 && t < 0.5) lightPool(o.x + Math.cos(o.ang) * o.R * 0.5, o.y + Math.sin(o.ang) * o.R * 0.5, o.R * 0.5, 0.4 * (1 - t / 0.5), 'frost');
  }
  function sWaveAir(t, o) {
    if (t < 0 || t > 0.45) return;
    const [bx, by] = body(o), half = (o.arc || 1.5) / 2, p = clamp(t / 0.3), d = 10 + (o.R - 10) * easeOut(p);
    slash(bx, by, 14, o.ang - 1.2, o.ang + 1.1, 5, 0.78, [P.W, P.fr0, P.cy1], t, 0.16, 691);
    const lv = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4 - (t > 0.3 ? (t - 0.3) / 0.15 : 0);
    if (lv <= 0) return;
    const n = Math.round(d * half * 2.2);
    for (let i = 0; i <= n; i++) {
      const a = o.ang - half + (i / n) * half * 2, e = Math.abs(i / n - 0.5) * 2;
      for (let w = 0; w < 3; w++) {
        const r = d - w, x = bx + Math.cos(a) * r, y = by + Math.sin(a) * r * 0.78;
        if (e > 0.85 && w > 0) continue;
        px(x, y, w === 0 ? P.W : w === 1 ? P.fr0 : P.cy1, lv * (e > 0.7 ? 0.6 : 1));
      }
    }
  }
  /* 瞬足：短い踏み込み */
  function sDashGround(t, o) {
    dust(o.x, o.y, t, 4, 701, 6, 0.35);
    if (t >= 0 && t < 0.2) ellRing(o.x, o.y + 1, 4 + t * 30, 2 + t * 12, t < 0.08 ? P.W : P.hl1, 1 - t / 0.2);
  }
  function sDashAir(t, o) {
    const [bx, by] = body(o), [ux, uy] = dirv(o), L = o.R;
    speedLines(bx, by + 2, bx + ux * L, by + uy * L + 2, t, 0.3, 4, 702, [P.W, P.hl0, P.hl1]);
    for (let k = 0; k < 4; k++) {                                          // 通り道に残る足跡の粒
      const s = L * (k + 0.5) / 4, b = t - 0.2 * (s / L); if (b < 0 || b > 0.25) continue;
      px(o.x + ux * s, o.y + uy * s, P.hl1, 1 - b / 0.25); px(o.x + ux * s + 1, o.y + uy * s, P.hl0, 1 - b / 0.25);
    }
  }
  /* 不屈：空から光が降り、立ち上がる */
  function sReviveGround(t, o) {
    magicCircle(o.x, o.y + 1, t, 1.0, 'holy', 1.5, o.charge || 0);
    groundRing(o.x, o.y, t - 0.1, 40, 0.5, RAMP.holy, 0.5);
  }
  function sReviveAir(t, o) {
    if (t < 0 || t > 1.3) return;
    const [bx] = body(o), top = o.skyY != null ? o.skyY : o.y - 90;
    if (t < 0.45) {
      const w = t < 0.1 ? 3 : t < 0.25 ? 2 : 1;
      for (let y = Math.round(o.y - 2); y > top; y--) for (let dx = -w; dx <= w; dx++) px(bx + dx, y, Math.abs(dx) === w ? P.ho1 : P.W, t < 0.25 ? 1 : 0.6);
    }
    if (t < 0.1) { plus(bx, o.y - 8, P.W, 6); disc(bx, o.y - 8, 3, P.ho0); }
    for (let i = 0; i < 10; i++) {                                          // 舞い落ちる羽と、昇る光の粒
      const b = t - 0.1 - hash(i, 711) * 0.4; if (b < 0 || b > 0.8) continue;
      const x = bx + (hash(i, 712) - 0.5) * 30 + Math.sin(b * 8 + i) * 3;
      if (i & 1) { const y = o.y - 40 + b * 40; px(x, y, P.W, 1 - b / 0.8); px(x + 1, y + 1, P.ho0, 1 - b / 0.8); }
      else px(x, o.y - 4 - b * 30, P.ho1, 1 - b / 0.8);
    }
  }
  /* 治癒：回復した瞬間に小さな十字 */
  function sRegenGround(t, o) { if (t >= 0 && t < 0.3) ellRing(o.x, o.y + 1, 6 + t * 12, 2 + t * 5, P.hl1, 1 - t / 0.3); }
  function sRegenAir(t, o) { for (let i = 0; i < 3; i++) { const b = t - i * 0.08; if (b < 0 || b > 0.6) continue; healCross(o.x + (i - 1) * 5, o.y - 8 - b * 16, b < 0.2 ? P.hl0 : P.hl1, 1 - b / 0.6); } }

  /* ============ スキル技 2026-10-13 追加の10種（ショックの仲間） ============
     実機で使う部品（*_idle・*_boom・付いて回る印など）は aux にして図鑑には出さず、
     図鑑の見本（s_chain など）はそれを組み合わせて段取りを見せる。 */
  const SK_SHOCK = [P.W, P.sh1, P.sh3];
  // 稲妻の折れ線。芯は白、脇に黄、外に橙。12fps×2 で形が変わる
  function zap(x0, y0, x1, y1, seed, t, lv = 1, cols = SK_SHOCK) {
    const L = Math.hypot(x1 - x0, y1 - y0) || 1, n = Math.max(2, Math.round(L / 6));
    const nx = -(y1 - y0) / L, ny = (x1 - x0) / L, ph = Math.floor(t * ANIM_FPS * 2);
    let lx = x0, ly = y0;
    for (let i = 1; i <= n; i++) {
      const f = i / n, j = i === n ? 0 : (hash(i + ph * 31, seed) * 2 - 1) * Math.min(5, L * 0.14);
      const x = x0 + (x1 - x0) * f + nx * j, y = y0 + (y1 - y0) * f + ny * j;
      line(lx + nx, ly + ny, x + nx, y + ny, cols[2], lv * 0.8);
      line(lx - nx * 0.6, ly - ny * 0.6, x - nx * 0.6, y - ny * 0.6, cols[1], lv);
      line(lx, ly, x, y, cols[0], lv);
      lx = x; ly = y;
    }
  }
  const CHAIN_HOP = 0.07;
  function chainPts(o) {
    if (o.pts) return o.pts.map(q => [q[0], q[1] - 6]);           // 実機：足元の座標で来るので胸の高さへ
    return [[o.x, o.y - 6], ...(o.targets || []).map(e => [e[0], e[1] - 5])];
  }
  function sChainGround(t, o) {
    const pts = chainPts(o);
    for (let i = 1; i < pts.length; i++) { const b = t - i * CHAIN_HOP; if (b >= 0 && b < 0.3) lightPool(pts[i][0], pts[i][1] + 5, 9, 0.5 * (1 - b / 0.3), 'shock'); }
  }
  function sChainAir(t, o) {
    if (t < 0) return;
    const pts = chainPts(o);
    for (let i = 1; i < pts.length; i++) {
      const b = t - (i - 1) * CHAIN_HOP;
      if (b >= 0 && b < 0.26 && ((Math.floor(b * 24) & 3) !== 3)) zap(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], 800 + i, t, b < 0.16 ? 1 : 0.5);
      spark(pts[i][0], pts[i][1], t - i * CHAIN_HOP, RAMP.shock, 810 + i, 6);
    }
  }

  /* ブーメラン：回る三日月の刃。x,y が刃の今の位置（実機は W.arts の位置） */
  function boomerBlade(x, y, t, big = 1) {
    const a = Math.floor(t * 16) * (TAU / 8), L = Math.round(5 * big);
    for (let k = 0; k < 2; k++) {
      const aa = a + k * 1.9, ux = Math.cos(aa), uy = Math.sin(aa) * 0.8;
      for (let s = 0; s <= L; s++) {
        const c = s === L ? P.W : s > L - 2 ? P.fr0 : P.fl0;
        px(x + ux * s, y + uy * s, c); px(x + ux * s + uy * 0.9, y + uy * s - ux * 0.9, s > 1 ? P.fl1 : P.fl0);
      }
    }
    px(x, y, P.W);
  }
  function sBoomerBladeAir(t, o) {
    boomerBlade(o.x, o.y - 6, t, o.big || 1);
    for (let i = 1; i <= 3; i++) px(o.x - Math.cos(o.ang) * i * 3, o.y - 6 - Math.sin(o.ang) * i * 3, i === 1 ? P.fl0 : P.fl1, 1 - i / 4);
  }
  const BOOMER_T = 0.45;
  function boomerAt(t, o) {
    const p = t < BOOMER_T ? easeOut(t / BOOMER_T) : 1 - easeIn(clamp((t - BOOMER_T) / BOOMER_T));
    return [o.x + Math.cos(o.ang) * o.R * p, o.y + Math.sin(o.ang) * o.R * p * 0.9];
  }
  function sBoomerGround(t, o) { if (t >= 0 && t < BOOMER_T * 2) { const [x, y] = boomerAt(t, o); dust(x, y, (t * 3) % 0.4, 2, 820 + Math.floor(t * 6), 3, 0.4); } }
  function sBoomerAir(t, o) {
    if (t < 0 || t > BOOMER_T * 2) return;
    const [x, y] = boomerAt(t, o);
    boomerBlade(x, y - 6, t);
    for (let i = 1; i <= 4; i++) { const [tx, ty] = boomerAt(Math.max(0, t - i * 0.03), o); px(tx, ty - 6, i < 2 ? P.fr0 : P.fl1, 1 - i / 5); }
  }

  /* フロストノヴァ：足元から氷の輪が広がり、輪の上に氷柱が立つ */
  function sNovaGround(t, o) {
    if (t < 0 || t > 0.8) return;
    groundRing(o.x, o.y, t, o.R, 0.32, RAMP.frost, 0.62);
    groundRing(o.x, o.y, t - 0.06, o.R * 0.7, 0.3, RAMP.frost, 0.62);
    lightPool(o.x, o.y, o.R * 0.9, 0.5 * (1 - t / 0.8), 'frost');
    if (t < 0.6) { const n = 14, lv = t < 0.4 ? 0.8 : 0.8 * (1 - (t - 0.4) / 0.2); for (let i = 0; i < n; i++) { const a = i / n * TAU + 0.2, d = o.R * (0.35 + 0.6 * hash(i, 830)); px(o.x + Math.cos(a) * d, o.y + Math.sin(a) * d * 0.62, P.fr1, lv); } }
  }
  function sNovaAir(t, o) {
    if (t < 0 || t > 0.9) return;
    const n = 12, r = o.R * easeOut(clamp(t / 0.32));
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU + hash(i, 831) * 0.3, b = t - 0.32 * (0.9 + hash(i, 832) * 0.1);
      if (b < -0.25) continue;
      const x = o.x + Math.cos(a) * r, y = o.y + Math.sin(a) * r * 0.62;
      const grow = clamp((t / 0.32 - 0.1) * 1.4), fade = t > 0.6 ? (t - 0.6) / 0.3 : 0;
      if (fade < 1 && !(fade > 0 && ((i + Math.floor(t * 24)) & 1))) iceSpike(x, y, 6 + hash(i, 833) * 4, 1 + (i & 1), grow, P.fr2, P.fr1);
    }
    if (t < 0.12) { plus(o.x, o.y - 6, P.W, 4); disc(o.x, o.y - 6, 2, P.fr0); }
  }
  /* 凍った敵：体を囲む氷の箱（網掛けで中が透ける）＋縁のきらめき。o.R は敵の体の半径（ドット） */
  function sFrozenAir(t, o) {
    const w = Math.max(6, Math.round(o.R * 1.1)), h = Math.round(w * 1.5), x0 = Math.round(o.x - w), y0 = Math.round(o.y - h - 2), x1 = Math.round(o.x + w), y1 = Math.round(o.y + 2);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const edge = x === x0 || x === x1 || y === y0 || y === y1;
      if (edge) px(x, y, (x + y) & 1 ? P.fr1 : P.fr0, 0.95);
      else if (((x + y) & 1) === 0 && ((x * 3 + y * 5) % 7 !== 0)) px(x, y, (y - y0) < 3 ? P.fr0 : P.fr2, 0.42);
    }
    line(x0 + 2, y0 + 2, x0 + 2, y0 + Math.round(h * 0.45), P.W, 0.9); line(x0 + 3, y0 + 2, x0 + 4, y0 + 2, P.W, 0.9);
    const tw = Math.floor(t * 6) % 5; if (tw < 2) plus(x1 - 2, y0 + 2 + tw * 3, P.W, 1);
  }

  /* マイン：足元に置く小さな地雷。点滅は張っている合図（張る前はゆっくり） */
  function sMineIdleGround(t, o) {
    const x = Math.round(o.x), y = Math.round(o.y);
    ellipse(x, y + 1, 4, 2, P.st3); ellipse(x, y, 4, 2, P.st1); hline(x - 3, x + 3, y - 1, P.st0);
    const per = o.armed ? 0.35 : 0.9, on = (t % per) < per * 0.45;
    px(x - 4, y, P.st4); px(x + 4, y, P.st4);
    if (on) { px(x, y - 1, P.fi1); px(x, y - 2, P.W); if (o.armed) { px(x - 1, y - 1, P.fi3); px(x + 1, y - 1, P.fi3); } }
    else px(x, y - 1, P.fi4);
    if (o.armed && on) ellRing(x, y, 7, 3, P.fi3, 0.35, 8, t * 2);
  }
  function sMineBoomGround(t, o) {
    if (t < 0 || t > 0.9) return;
    groundRing(o.x, o.y, t, o.R, 0.3, RAMP.fire, 0.55);
    cracks(o.x, o.y, t, 6, o.R * 0.6, 840, 0.1, 0.8, P.fi1, P.fi3);
    lightPool(o.x, o.y, o.R, 0.7 * (1 - t / 0.9), 'fire');
  }
  function sMineBoomAir(t, o) {
    if (t < 0 || t > 0.9) return;
    const p = clamp(t / 0.5), n = 12;
    for (let i = 0; i < n; i++) {
      const a = hash(i, 841) * TAU, d = o.R * 0.75 * easeOut(p) * (0.4 + 0.6 * hash(i, 842));
      const ci = Math.min(6, Math.floor(p * 5 + hash(i, 843) * 2)), s = Math.max(1, Math.round(4 * (1 - p) + 1));
      if (ci >= 6) continue;
      flamePuff(Math.round(o.x + Math.cos(a) * d), Math.round(o.y + Math.sin(a) * d * 0.6 - 4 - p * 8), s, ci, (i & 1) ? 1 : -1);
    }
    if (t < 0.08) { disc(o.x, o.y - 5, 6, P.W); disc(o.x, o.y - 5, 8, P.fi1, 0.5); }
    dust(o.x, o.y - 2, t - 0.15, 7, 844, o.R * 0.6, 0.7);
    spark(o.x, o.y - 6, t, RAMP.fire, 845, 10, 1.2);
  }
  function sMineGround(t, o) { const m = { x: o.x + 30, y: o.y + 2, R: T16(1.9), armed: t > 0.2 }; if (t < 0.7) sMineIdleGround(t, m); else sMineBoomGround(t - 0.7, m); }
  function sMineAir(t, o) { if (t >= 0.7) sMineBoomAir(t - 0.7, { x: o.x + 30, y: o.y + 2, R: T16(1.9) }); }

  /* 呪印：前方の扇に紫の刻印が走り、当たった敵の頭上に印が付く */
  const MARK_GLYPH = [[0, 1, 1, 1, 0], [1, 0, 1, 0, 1], [1, 1, 1, 1, 1], [1, 0, 1, 0, 1], [0, 1, 1, 1, 0]];
  function markGlyph(x, y, c, lv = 1) { for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) if (MARK_GLYPH[j][i]) px(x - 2 + i, y - 2 + j, c, lv); }
  function sMarkGround(t, o) {
    if (t < 0 || t > 0.5) return;
    const half = (o.arc || 1.75) / 2, d = o.R * easeOut(clamp(t / 0.25)), lv = t < 0.3 ? 0.7 : 0.7 * (1 - (t - 0.3) / 0.2);
    for (let k = -4; k <= 4; k++) { const a = o.ang + k / 4 * half; for (let s = 6; s < d; s += 5) px(o.x + Math.cos(a) * s, o.y + Math.sin(a) * s * 0.7, (s / 5 + k) & 1 ? P.ar1 : P.ar2, lv); }
  }
  function sMarkAir(t, o) {
    if (t < 0) return;
    (o.targets || []).forEach((e, i) => { const b = t - 0.12 - i * 0.03; if (b >= 0) sMarkedAir(b, { x: e[0], y: e[1], R: 6 }); });
  }
  function sMarkedAir(t, o) {
    const y = Math.round(o.y - o.R * 2 - 8 + (Math.floor(t * 4) & 1)), x = Math.round(o.x);
    if (t < 0.12) { markGlyph(x, y, P.W); ring(x, y, 5 - Math.round(t * 20), P.ar0); return; }
    markGlyph(x, y, (Math.floor(t * 6) % 4) ? P.ar1 : P.ar0);
    const a = t * 3; px(x + Math.cos(a) * 5, y + Math.sin(a) * 2, P.ar2); px(x - Math.cos(a) * 5, y - Math.sin(a) * 2, P.ar2);
  }
  function sBurstArcGround(t, o) { groundRing(o.x, o.y, t, o.R, 0.3, RAMP.arcane, 0.6); lightPool(o.x, o.y, o.R, 0.6 * (1 - t / 0.6), 'arcane'); }
  function sBurstArcAir(t, o) {
    if (t < 0 || t > 0.6) return;
    if (t < 0.07) { disc(o.x, o.y - 6, 5, P.W); ring(o.x, o.y - 6, 7, P.ar0); }
    for (let i = 0; i < 10; i++) {                                         // 割れて飛ぶ紫の欠片
      const a = i / 10 * TAU + hash(i, 851), d = o.R * 0.8 * easeOut(clamp(t / 0.35)), lv = 1 - t / 0.6;
      const x = o.x + Math.cos(a) * d, y = o.y - 6 + Math.sin(a) * d * 0.6;
      line(x, y, x - Math.cos(a) * 2, y - Math.sin(a) * 1.4, i & 1 ? P.ar0 : P.ar1, lv);
    }
  }

  /* グラビティ：渦。腕が内へ巻き込み、粒が吸い込まれる。最後に弾ける（sBurstArc） */
  function sVortexGround(t, o) {
    const R = o.R, life = o.life || 2.2, end = clamp((life - t) / 0.3), lv = Math.min(clamp(t / 0.2), end);
    if (lv <= 0) return;
    ellipse(o.x, o.y, 5, 3, P.ar4, lv); ellipse(o.x, o.y, 3, 2, P.ink, lv);
    const tq = q12(t);
    for (let k = 0; k < 4; k++) for (let s = 0; s < 26; s++) {                                  // 4本の腕
      const f = s / 26, r = 4 + f * R * 0.9, a = k * TAU / 4 - tq * 5 + f * 3.2;
      px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r * 0.55, f < 0.3 ? P.ar0 : f < 0.65 ? P.ar1 : P.ar2, lv * (1 - f * 0.6));
    }
    ellRing(o.x, o.y, R, R * 0.55, P.ar2, lv * 0.5, 12, tq);
  }
  function sVortexAir(t, o) {
    const life = o.life || 2.2; if (t < 0 || t > life) return;
    for (let i = 0; i < 14; i++) {                                         // 吸い込まれていく粒
      const per = 0.7, b = (t + hash(i, 861) * per) % per, f = 1 - b / per, a = hash(i, 862) * TAU - b * 6;
      const r = 4 + f * o.R;
      px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r * 0.55 - 3 - f * 4, f > 0.6 ? P.ar2 : P.ar0);
    }
  }
  function sVortexSceneGround(t, o) { if (t < 2.2) sVortexGround(t, { ...o, x: o.x + 44, life: 2.2 }); else sBurstArcGround(t - 2.2, { x: o.x + 44, y: o.y, R: T16(2.2) }); }
  function sVortexSceneAir(t, o) { if (t >= 0 && t < 2.2) sVortexAir(t, { ...o, x: o.x + 44, life: 2.2 }); else sBurstArcAir(t - 2.2, { x: o.x + 44, y: o.y, R: T16(2.2) }); }

  /* タレット：石の台に浮かぶ水色の結晶。撃つたびに強く光る */
  function sTurretGround(t, o) {
    const x = Math.round(o.x), y = Math.round(o.y), up = clamp(t / 0.25), end = o.life ? clamp((o.life - t) / 0.3) : 1;
    if (up <= 0 || end <= 0) return;
    ellipse(x, y + 1, 5, 2, P.st4, end); ellipse(x, y, 5, 2, P.st2, end);
    for (let j = 0; j < Math.round(7 * up); j++) hline(x - 2, x + 2, y - 1 - j, j === 0 ? P.st3 : (j & 1) ? P.st1 : P.st2, end);
    lightPool(x, y, 8, 0.35 * end, 'frost');
  }
  function sTurretAir(t, o) {
    const x = Math.round(o.x), y = Math.round(o.y), up = clamp(t / 0.25), end = o.life ? clamp((o.life - t) / 0.3) : 1;
    if (up < 1 || end <= 0) return;
    const fy = y - 12 + (Math.floor(t * 3) & 1), hot = (o.shotAge != null && o.shotAge < 0.12);
    px(x, fy - 3, P.W, end); hline(x - 1, x + 1, fy - 2, P.cy0, end); hline(x - 2, x + 2, fy - 1, hot ? P.W : P.cy1, end);
    hline(x - 2, x + 2, fy, P.cy1, end); hline(x - 1, x + 1, fy + 1, P.cy2, end); px(x, fy + 2, P.cy2, end);
    if (hot) plus(x, fy - 1, P.W, 3);
  }
  function sTurretShotAir(t, o) {
    if (t < 0 || t > 0.22 || o.tx == null) return;
    const fx = o.x, fy = o.y - 13, p = clamp(t / 0.08);
    const ex = fx + (o.tx - fx) * p, ey = fy + (o.ty - 5 - fy) * p;
    if (t < 0.12) { line(fx, fy, ex, ey, P.cy1, 0.7); line(fx + (ex - fx) * 0.5, fy + (ey - fy) * 0.5, ex, ey, P.W); }
    spark(o.tx, o.ty - 5, t - 0.08, RAMP.cyan, 870, 5, 0.8);
  }
  function sTurretSceneGround(t, o) { sTurretGround(t, { x: o.x + 20, y: o.y + 4 }); }
  function sTurretSceneAir(t, o) {
    const T = { x: o.x + 20, y: o.y + 4 }, e = (o.targets || [])[0];
    const k = t > 0.3 ? Math.floor((t - 0.3) / 0.45) : -1, b = t - 0.3 - k * 0.45;
    sTurretAir(t, { ...T, shotAge: k >= 0 ? b : null });
    if (k >= 0 && e) sTurretShotAir(b, { ...T, tx: (o.targets[k % o.targets.length] || e)[0], ty: (o.targets[k % o.targets.length] || e)[1] });
  }

  /* デコイ：光でできた身代わり。頭上の「！」と広がる輪で、敵の目を引いていると分かる */
  function sDecoyGround(t, o) {
    const end = o.life ? clamp((o.life - t) / 0.25) : 1, lv = Math.min(clamp(t / 0.15), end); if (lv <= 0) return;
    const per = 0.8, b = t % per;
    ellRing(o.x, o.y, 4 + b / per * 16, (4 + b / per * 16) * 0.5, P.ho1, lv * (1 - b / per));
    ellipse(o.x, o.y + 1, 4, 2, P.ho3, lv * 0.6);
  }
  function sDecoyAir(t, o) {
    const end = o.life ? clamp((o.life - t) / 0.25) : 1, lv = Math.min(clamp(t / 0.15), end); if (lv <= 0) return;
    const x = Math.round(o.x), y = Math.round(o.y), fl = Math.floor(t * 12) & 1;
    // 人の形（頭・肩・胴・脚）。網掛けで半分透ける
    disc(x, y - 13, 2, P.ho0, lv * 0.85); hline(x - 3, x + 3, y - 10, P.ho1, lv * 0.8);
    for (let j = 0; j < 6; j++) hline(x - 2, x + 2, y - 9 + j, j & 1 ? P.ho1 : P.ho0, lv * 0.7);
    px(x - 1, y - 3, P.ho1, lv * 0.7); px(x + 1, y - 3, P.ho1, lv * 0.7); px(x - 1, y - 2, P.ho2, lv * 0.7); px(x + 1, y - 2, P.ho2, lv * 0.7);
    if (fl) { px(x - 3, y - 9, P.W, lv); px(x + 3, y - 9, P.W, lv); }
    const by = y - 21 - (Math.floor(t * 3) & 1);                           // 頭上の「！」
    for (let j = 0; j < 4; j++) px(x, by + j, P.W, lv); px(x, by + 5, P.W, lv);
    px(x - 1, by, P.ho1, lv); px(x + 1, by, P.ho1, lv);
  }
  function sBurstHolyGround(t, o) { groundRing(o.x, o.y, t, o.R, 0.3, RAMP.holy, 0.55); lightPool(o.x, o.y, o.R, 0.5 * (1 - t / 0.6), 'holy'); }
  function sBurstHolyAir(t, o) {
    if (t < 0 || t > 0.6) return;
    if (t < 0.1) { disc(o.x, o.y - 8, 6, P.W); }
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, d = o.R * 0.8 * easeOut(clamp(t / 0.3)); px(o.x + Math.cos(a) * d, o.y - 8 + Math.sin(a) * d * 0.6, i & 1 ? P.ho0 : P.W, 1 - t / 0.6); }
    spark(o.x, o.y - 8, t, RAMP.holy, 880, 8, 1);
  }
  function sDecoySceneGround(t, o) { const D = { x: o.x + 26, y: o.y + 2, life: 1.6 }; if (t >= 0 && t < 1.6) sDecoyGround(t, D); else if (t >= 1.6) sBurstHolyGround(t - 1.6, { ...D, R: T16(2.4) }); }
  function sDecoySceneAir(t, o) { const D = { x: o.x + 26, y: o.y + 2, life: 1.6 }; if (t >= 0 && t < 1.6) sDecoyAir(t, D); else if (t >= 1.6) sBurstHolyAir(t - 1.6, { ...D, R: T16(2.4) }); }

  /* メテオ：狙った場所に赤い予兆の円 → 空から燃える岩 → 大きな爆発 */
  function sMeteorFallGround(t, o) {
    const L = o.life || 1.0; if (t < 0 || t > L) return;
    teleCircle(o.x, o.y, o.R, clamp(t / L));
  }
  function sMeteorFallAir(t, o) {
    const L = o.life || 1.0; if (t < L - 0.45 || t > L) return;
    const p = clamp((t - (L - 0.45)) / 0.45), sx = o.x + 46 * (1 - p), sy = o.y - 8 - 110 * (1 - p);
    for (let i = 1; i <= 8; i++) { const q = Math.max(0, p - i * 0.035); const tx = o.x + 46 * (1 - q), ty = o.y - 8 - 110 * (1 - q); flamePuff(Math.round(tx), Math.round(ty), Math.max(1, 4 - (i >> 1)), Math.min(5, i >> 1), 0); }
    disc(sx, sy, 5, P.st2); disc(sx - 1, sy - 1, 3, P.st1); px(sx - 2, sy - 2, P.st0); ring(sx, sy, 5, P.fi3);
  }
  function sMeteorBoomGround(t, o) {
    if (t < 0 || t > 1.2) return;
    groundRing(o.x, o.y, t, o.R * 1.1, 0.35, RAMP.fire, 0.6);
    groundRing(o.x, o.y, t - 0.08, o.R * 0.75, 0.3, RAMP.fire, 0.6);
    cracks(o.x, o.y, t, 9, o.R * 0.8, 890, 0.15, 1.2, P.fi1, P.fi3);
    lightPool(o.x, o.y, o.R * 1.1, 0.9 * (1 - t / 1.2), 'fire');
  }
  function sMeteorBoomAir(t, o) {
    if (t < 0 || t > 1.0) return;
    sMineBoomAir(t, { x: o.x, y: o.y, R: o.R * 1.3 });
    if (t < 0.1) { disc(o.x, o.y - 8, 10, P.W); }
    dust(o.x, o.y - 4, t - 0.1, 10, 891, o.R * 0.9, 0.9, null, 1.4);
  }
  function sEmbersGround(t, o) {
    const L = o.life || 2.5, lv = clamp((L - t) / 0.5) * 0.7; if (lv <= 0) return;
    for (let i = 0; i < 16; i++) { const a = hash(i, 895) * TAU, r = Math.sqrt(hash(i, 896)) * o.R * 0.9, f = (Math.floor(t * 8) + i) % 5;
      px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r * 0.6, f === 0 ? P.fi1 : f < 3 ? P.fi3 : P.fi4, lv); }
  }
  function sEmbersAir(t, o) {
    const L = o.life || 2.5; if (t > L) return;
    for (let i = 0; i < 6; i++) { const b = (t + hash(i, 897)) % 0.8, a = hash(i, 898) * TAU, r = Math.sqrt(hash(i, 899)) * o.R * 0.8;
      px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r * 0.6 - b * 16, b < 0.3 ? P.fi1 : P.fi3, 1 - b / 0.8); }
  }
  function sMeteorSceneGround(t, o) { const M = { x: o.x + 54, y: o.y, R: T16(2.6), life: 1.0 }; if (t < 1.0) sMeteorFallGround(t, M); else { sMeteorBoomGround(t - 1.0, M); sEmbersGround(t - 1.0, { ...M, life: 1.4 }); } }
  function sMeteorSceneAir(t, o) { const M = { x: o.x + 54, y: o.y, R: T16(2.6), life: 1.0 }; if (t < 1.0) sMeteorFallAir(t, M); else sMeteorBoomAir(t - 1.0, M); }

  /* トルネード：前へ進む竜巻。上ほど広い輪が回り、足元に土煙、まわりを砂粒が回る */
  function sTornadoGround(t, o) {
    const end = o.life ? clamp((o.life - t) / 0.3) : 1; if (end <= 0) return;
    dust(o.x, o.y, (t % 0.45), 4, 900 + Math.floor(t / 0.45), 7, 0.45, null, 1, end);
    ellRing(o.x, o.y, 7, 3, P.du1, end * 0.6, 10, q12(t) * 6);
  }
  function sTornadoAir(t, o) {
    const end = o.life ? clamp((o.life - t) / 0.3) : 1, lv = Math.min(clamp(t / 0.15), end); if (lv <= 0) return;
    const R = o.R || 18, tq = q12(t * 2) / 2;
    for (let j = 0; j < 9; j++) {
      const h = j * 3.4, w = 2 + j * (R * 0.06 + 0.9), sway = Math.sin(t * 5 + j * 0.6) * j * 0.35;
      const y = o.y - 2 - h, x = o.x + sway;
      ellRing(x, y, w, Math.max(1, w * 0.3), j < 2 ? P.du0 : (j & 1) ? P.W : P.bw0, lv * (j > 6 ? 0.75 : 1), 6, tq * 3 + j * 0.35);
    }
    for (let i = 0; i < 8; i++) {                                          // 巻き上がる砂粒
      const b = (t * 0.9 + hash(i, 905)) % 1, a = t * 9 + i * 1.7, r = 3 + b * R * 0.55;
      px(o.x + Math.cos(a) * r, o.y - 3 - b * 28 + Math.sin(a) * r * 0.25, b < 0.5 ? P.du0 : P.du1, lv);
    }
  }
  function sTornadoSceneGround(t, o) { const p = clamp(t / 2.0); sTornadoGround(t, { x: o.x + 10 + p * 90, y: o.y, R: T16(1.3), life: 2.0 }); }
  function sTornadoSceneAir(t, o) { const p = clamp(t / 2.0); if (t >= 0) sTornadoAir(t, { x: o.x + 10 + p * 90, y: o.y, R: T16(1.3), life: 2.0 }); }

  /* 疾風の加護：足元から巻き上がる小さなつむじ風（トルネードの小型版）。
     o.lv（0〜1）は走っている速さで、止まると網掛けで薄れて消える。
     輪の奥側は ground（キャラの後ろ）、手前側は air（キャラの前）に分けて描き、体に巻き付いて見えるようにする。 */
  const GRACE_WIND = [P.W, P.fr0, P.fr1, P.fr2];
  function graceWindRings(t, o, front) {
    const lv = clamp(o.lv != null ? o.lv : 1), tq = q12(t * 2) / 2;
    if (lv <= 0.02) return;
    // 足元から腰までの3段。上ほど広く、体より横へはみ出させて「巻き付いている」と読ませる
    for (let j = 0; j < 3; j++) {
      const h = j * 3.2, w = 6 + j * 1.8, ry = Math.max(1.4, w * 0.36), sway = Math.sin(t * 7 + j * 0.9) * j * 0.45;
      const cx = o.x + sway, cy = o.y - h, ph = tq * (9 - j * 2) + j * 1.7, n = Math.round(w * 7);
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU + ph, sn = Math.sin(a);
        if ((sn > 0) !== front) continue;                                  // 手前（下半分）か奥（上半分）か
        const arc = ((i / n * 2 + j * 0.31) % 1);                         // 輪を2つの切れた弧にする
        if (arc > 0.7) continue;
        const c = arc < 0.14 ? GRACE_WIND[0] : arc < 0.4 ? GRACE_WIND[1] : GRACE_WIND[2];
        const x = cx + Math.cos(a) * w, y = cy + sn * ry;
        px(x, y, c, lv * (front ? 1 : 0.75));
        if (front && arc < 0.4) px(x, y + 1, GRACE_WIND[3], lv * 0.6);     // 下に影の1ドット（細い線にしない）
      }
    }
    if (!front) { dust(o.x, o.y + 1, (t % 0.4), 2, 960 + Math.floor(t / 0.4), 6, 0.4, null, 0.8, lv); return; }
    for (let i = 0; i < 5; i++) {                                         // 巻き上がる粒
      const b = (t * 1.3 + hash(i, 951)) % 1, a = t * 11 + i * 1.3, r = 5 + b * 5;
      if (Math.sin(a) < 0) continue;
      px(o.x + Math.cos(a) * r, o.y - b * 12 + Math.sin(a) * r * 0.35, b < 0.4 ? P.W : P.fr1, lv * (1 - b * 0.8));
    }
  }
  function graceWindGround(t, o) { graceWindRings(t, o, false); }
  function graceWindAir(t, o) { graceWindRings(t, o, true); }

  /* ============ 効いている間の足元の輪（守護・鉄壁・生気・聖域・恩寵） ============ */
  const AURA_COL = { ward: [P.hl1, P.hl0], aegis: [P.ag1, P.ag0], bloom: [P.lf2, P.lf1], sanct: [P.ho1, P.ho0], grace: [P.hl0, P.W] };
  function auraGround(t, o) {
    const c = AURA_COL[o.aura] || AURA_COL.ward, tq = q12(t), r = 8 + (o.ring || 0) * 2;
    ellRing(o.x, o.y + 1, r, Math.max(2, Math.round(r * 0.4)), c[0], 0.9, 10, tq * 1.5);
  }
  function auraAir(t, o) {
    const c = AURA_COL[o.aura] || AURA_COL.ward, cyc = t % 0.9, a = hash(Math.floor(t / 0.9), 721) * TAU;
    if (cyc < 0.6) px(o.x + Math.cos(a) * 6, o.y - 2 - cyc * 14, c[1], 1 - cyc / 0.6);
  }

  /* ============================================================
     礫の岩のドット（静止のスプライト）
     ユーザーの参考画像の描き方を学ばせて作った（Image Analogies）。4色：黒（輪郭と割れ目）・暗・中・明。
     作り方の道具は Claude 側の作業場 rocks/（gen_sprites.py）。ここは結果だけ。
     bullet_big / bullet_small：16方向（0＝右向き、時計回り）。光はどの向きでも左上から。
     spike：岩の棘 高さ 18・24・30 × 3種。chunk_l/m/s：岩の塊 大・中・小 × 4種。
     ============================================================ */
  const ROCK_SPR = {"bullet_big":[[".....2222211.............","...224444444111..........","..444444444444411........",".244444444444444411......",".244444444444443444111...","144444444444433343433211.","1444444444222222233442111","1444434422222222333311111","114443322222222333331111.",".144222222222222333111...",".133322222222223311......","..223332222211111........","...112222221111..........",".....1111111............."],["....2222211............","..22444444411..........",".3444444444411.........","134444444444444........","1444444444444444.......","14444444444444444......","144444444433334444.....","1444444443333334444....","14433332333333344441...","11444432333333322441...",".12233322333331222422..","..22333222222212222222.","...22332222222122222222","....1122222222222221112","......11111111111111..."],["....22211...........","..2244444111........",".244444444444.......",".2444444433441......","144444444444411.....","144444444444411.....","144444443334411.....","1444444433344231....","1144444433334231....",".1444433333332231...",".1444433333333231...",".1144441133333331...","..1222112223333211..","...222222222222221..","....111222222222221.",".......112222222221.",".........1112222221.","............11122221","..............111221",".................22."],["...1122211.....","..444444444....",".24444444444...",".244444444444..","14444444444441.","14444444444441.","144444444244441","144444442244441","144444442244411","144444442212211","114433431112111",".14433331122211",".13333332222211","..2233332222311","...223333222311","....22333222111",".....2232222111","......222222111",".......22222111","........1122111","..........2211.","...........111.","............1.."],[".....2211.....","...22444411...","..4444444411..",".244444444441.",".244444444441.","14444444444441","14444444444441","14444434344411","14444433322211","14444333322221","14444333322221","11444333332211",".144433333221.",".143333332221.",".143333332221.","..1222333211..","..1222332211..","...12211111...","...12211211...","....123321....","....122221....","....122221....",".....1221.....",".....1211.....","......11......"],[".....1122211...","....444444444..","...44444444441.","..444444444441.",".24444444444441",".24444444444441","144444444444411","144444444444111","144443434441121","144443332411121","144433322111111","14443332111111.","14443331111111.","1444331111111..","144331111111...","14311112111....","1431112221.....","141112222......","11111111.......","1222111........",".1221..........",".122...........",".11............",".1............."],["...........22211....","........2224444411..",".......444444444411.","......3444444444411.",".....234444444244221",".....244444442241221",".....244444444441221","....2344444344422221","....2344333333312211","...2244433333331221.","...2444333333311221.","...2443333331111211.","..1343333333111121..","..134333311111111...",".222311331111111....",".222311111111.......",".2331111111.........","13331111............","113111..............","111................."],["............2222211....","..........22444444411..",".........4444444444222.","........444444444444241",".......4444444434422341","......44444444431113311",".....444444443321113111","....3444444443222223111","...33444444444331122111","...34424444422332222211","..44422333311333222221.",".44433332231122322222..","14433333331112222111...","1111322222111122211....","...11111111111111......"],[".............2222211.....","..........222444444411...","........224444444444222..","......224444444443444221.","...222444444444443422321.",".224444444444444411133221","1444444444444434111132221","1133333333222232122232221",".111333322222332112222211","...111333222333111222211.","......113332332112222221.","........112222222222111..","..........111222222211...",".............1111111....."],["....22222222222211......","11224444444444444411....",".44444444444444444222...","..22444444444444444222..","...22444444444444222222.","....14444444444422443221","....11444444442224443111",".....1223333223444111111","......223332233311111111",".......22333331111111111","........2233331111111111",".........223321111111111","..........2232222111111.","...........11122221111..",".............1111111...."],["111.................","444111..............","33344411............",".1444444111.........",".114433344411.......",".114444444444111....","..144444443334444...","..1144444444444441..","...1444444444444411.","...1444444444444411.","...1144443444444411.","....1442233322331211","....1143333323111221",".....143333323112221",".....143333331112221",".....143333111112211","......2233311111111.",".......222222211111.","........1111221111..","...........11111...."],[".1.............","..4............",".244...........",".2443..........","1444311........","14443222.......","144334222......","1444444222.....","14444444222....","144444332244...","1444433334444..","14444322444441.","14444444444441.","144444444434441","144444443334441","144444333222411","144422222222211","114222222222111",".14422222222111",".13332222221111","..223322222111.","...22321222221.","....222111222..",".....1111111..."],["......11......",".....4411.....",".....4441.....","....244441....","....244441....","....244441....","...24444231...","...24444231...","..3444432441..","..3444434441..",".234444444441.",".244444444441.",".244444444441.","14444433333221","14444433333321","14443333333221","14432333311221","14432333311221","14333333111121","14333331111121",".122333111111.",".123332111111.","..2233211111..","...11322111...",".....1111....."],["............11.","...........441.","..........4441.","........4444441",".......44444441","......444444411",".....4444444111","....44444441111","...444444422111","..4444444444411",".24444444444111",".24444444432121","144442244132121","144422441122121","144334411122221","144344411122221","144444111222211","14443311122211.","11433311222221.",".144331222222..",".13331122222...","..333112222....","...1111111....."],[".................11.","..............222411","............22444411",".........2224444421.",".......224444444221.","....222444444444221.","...444444443333221..","..3444444443332211..",".2344444444332221...",".2444444433333221...",".2444444433332221...","1444444333112211....","1444422331122211....","144222411112221.....","143244411122221.....","143444111222211.....",".1222211122221......",".123331111122.......","..1122221111........","....11111..........."],["......22222222222111...","....2244444444444441111","...44444444444444444331","..44444444444444441111.",".34444444444442222111..","13444444444441112211...","14444444442221112221...","1444442222222112222....","144442232222222222.....","14422223222222222......","1433443322222222.......","143333222222222........",".2233322222111.........","..11222222211..........","....1111111............"]],"bullet_small":[["..1111.....",".44444111..","24444433211","2133433321.",".11333111..","..1111....."],["..1111....",".444444...","24444442..","213334222.",".113332221","..11133221","......111."],[".1111....","144444...","1444441..","1444441..","1144441..",".1222221.","..111211.",".....1111"],["..11...",".4444..","144441.","144441.","144431.","112231.",".122221","..22221","...2211","....11."],["..11..",".4444.","144441","144441","144411","114211",".1421.",".1421.",".1421.","..11..","..11.."],["...11..","..4444.",".144441",".144441",".144411",".144111","132111.","13211..","1111...",".11....",".1....."],["....1111.","...444411","..2444441","..2444441","..4444441",".1433311.",".113111..","1111.....","1........"],["....1111..","...444441.","..44444411",".444444441","144433222.","11411111..",".111......"],[".....2211..","..22244441.","22444444411","11433344441","..11111222.",".....1111.."],[".111......","44441111..","444444441.",".222344411","..22331111","...222211.","....1111.."],["11.......","4411.....",".144111..",".1334441.","..1444411","..1444411","..1122111","...122211","....1111."],[".3.....",".33....","1333...","11344..","114441.",".144411",".144411",".144111",".111111","..1111.","...11.."],["..11..","..411.",".2441.",".2441.",".2441.","144221","144221","144111","141111",".1111.","..11.."],["....33.","...4441","..44441",".344411","134421.","144121.","141121.","141111.",".2211..","..11..."],[".......1.",".....1111","..222441.",".4444411.","1444411..","1444111..","1441111..","111111...",".1111...."],["......111.","..11114411",".444444441","244444222.","21334122..",".122211...","..1111...."]],"spike":[["......11...",".....4411..",".....4441..","....24431..","....24431..","....244221.","...2244221.","...2442221.","...2442211.","..22442221.","..24444221.","..444422211",".4444322221","14442322221","14442222221","11222233311",".122222111.","..11111...."],[".......11...","......4411..",".....44441..","....3444441.","....3444441.","...34444441.","..2344444221","..2444444221","..2444442221",".22444442221",".24444442221",".24444331221","114444331221","113333112211",".1133311121.","..11311222..","...111111..."],[".......111....","......34411...","......34441...",".....344441...","....23444221..","....24444221..","....24434231..","...1344334321.","...1344434221.","...1344411211.","..12222111121.","..12221111221.",".4444422122221","14444442222221","14444443322211","1133334333221.",".11322231111..","..111111......"],["........11.....",".......4411....","......24441....","......244441...",".....2244441...",".....2444431...",".....2444431...","....224444221..","....244444221..","....244434221..","...1444432211..","...1444322211..","...1443344411..","...1433334211..","..133331122131.","..134411121131.",".44444112214321","144444442444321","144444444441321","114444422441111","11333311333111.",".113331233111..","..11312211.....","...11111......."],[".........111....","........44441...",".......444441...","......24444441..","......24444441..",".....1444444441.",".....1444444441.","....22444444441.","....244444444221","...2244444444221","...2444444443221","..13444444443221","..13444444433421",".113344444334411",".144444444324111",".144444441124111","1144444411111111","1144444111111111",".12231111111111.","..2231111112111.","...22111332221..","....222111122...",".....111..11...."],["..........111.....",".........44441....","........444441....",".......34444441...","......234444441...","......244444431...","......244444431...",".....22444444231..",".....24444442231..",".....244444322211.","....1444443332211.","....1444443333211.","....1444411333211.","....1422111111121.","...444211112212221","..4444221122122221",".44444242222122221","144444444244422221","144444444244422221","114444411244222221","113344111111222211",".1133111111121111.","..11222221111.....","....111111........"],["..........111.....",".........44411....","........444441....",".......2444441....",".......24444221...","......144444221...","......144443221...","......144443221...","......1444332231..",".....11243332231..",".....14223342431..",".....144444444321.","....1144444444221.","....1444344443211.","....1444344333111.","....1433111332211.","....1441111111111.","...34311122221111.","..134311122221211.","..1343411222212211",".44444411233222221","144444442233242221","144444443333442221","144444443344411221","132244443444111111","133444334433111111","11333333333331111.",".113332233311111..","..112222222.......","....111111........"],["............11......","...........4411.....","..........44441.....",".........3444411....",".........3444441....","........444444422...",".......34444444221..","......234444444211..","......244444444121..","......4444444441221.",".....34444444441121.","....234444444441121.","....244444444422121.","...2244444444444331.","...24444444334444331","...44444223333344221","..444222244444432211",".1444233344444432211",".1443344334444444411",".1444444434444444111",".1444444444433331111","13244444422222211111","1322223311112311111.","1124443311112311111.",".123333311112311111.","..2233311111131221..","...22331111111122...","....223221111111....",".....2222111111.....","......1111..11......"],["............1111.......","...........444444......","..........44444441.....",".........344444441.....",".........344444431.....","........3444444431.....",".......234444444231....",".......244444444231....",".......2444444422431...","......14444444334431...","......14444444344431...","......144444444444221..",".....1344444444444221..",".....1334444444443211..","....11333444433333111..","....13333311122231111..","....13333111122231121..","....13333111223311221..","...3333331112231112211.","...43444411222211222221",".4444444422222221223311","14444444442222212233111","14444444443332212333111","12244224443333244333111","12232244443333444133111","1333344433334444212111.","113333133333333222211..",".1133312113221111111...","...2222211222..........","....11111111..........."]],"chunk_l":[["........11...",".......4444..",".....4444441.","....44444441.","...144444411.","...134433111.","..1334331111.","..13333222211",".333333322221","1332223333221","1132233332221",".111111132211",".......11111."],[".......11....","....2224411..","...444444222.","..44444444241",".144444422241",".134444433111","1334444443211","113444441321.","113344411111.",".1132221111..","..11111111..."],[".....111...","...224444..","..44444441.",".344444441.","13444444441","13444444441",".144444441.",".114444421.","..14444221.","..1444121..","..1141121..","..1111221..","...11111..."],[".......1....","......111...",".....4441...","....444422..","...44444241.","..444444441.",".34444344441","234444344441","244443244411","144443244111","11444224111.",".122222211..","..1111111..."]],"chunk_m":[["......4..","....2241.","...44441.","..144441.","..1344221",".13344221","113344111",".11322211","..111111."],["..22111.",".3344411","44444441","44444441","14444441","1133222.",".11111.."],["...11.",".22411","244441","244441","144441","143411","113111",".12211","..111."],["...111..","..34411.",".234441.",".2444441","14444441","14442411","11332211",".111111."]],"chunk_s":[["...111","..4441",".14441","111141",".1111."],[".111.","14411","14441","1222.",".11.."],["...4.",".2241","44441",".1411",".1111","..11."],["..11.",".4411","14441","11141",".111."]]};
  const RS_COL = { '1': P.rs1, '2': P.rs2, '3': P.rs3, '4': P.rs4 };
  /* 結晶の混じった岩：明るい面（4）を結晶の青緑に、中の面（3）の一部を暗い結晶にする（ヴェラの体の鉱石と同じ見え方） */
  const RS_CRY = { '1': P.rs1, '2': P.rs2, '3': P.vc2, '4': P.vc1 };
  /* 中心基準で描く。clipTop>0 なら上から clipTop 行だけ（地面から生えてくる途中）。cry なら結晶の混じった岩 */
  function drawRockSpr(rows, cx, cy, lv = 1, anchorBottom = false, clipRows = 0, cry = false) {
    const h = rows.length, w = rows[0].length, show = clipRows > 0 ? Math.min(h, clipRows) : h, col = cry ? RS_CRY : RS_COL;
    const left = Math.round(cx - w / 2), top = anchorBottom ? Math.round(cy - show + 1) : Math.round(cy - h / 2);
    for (let y = 0; y < show; y++) { const r = rows[y]; for (let x = 0; x < w; x++) { const c = r.charCodeAt(x); if (c !== 46) px(left + x, top + y, col[r[x]], lv); } }
  }

  /* ============================================================
     ボスの攻撃（5F 灰の大蛙 ／ 10F 空引きのヴェラ・礫の狩人ヴェラ）
     **予兆（赤い円・扇・帯）は本編がそのまま描く。** ここで描くのは
     「溜めている間の本体まわり」と「当たった瞬間」だけで、形は当たり判定と同じ
     （円は円のまま。床の遠近でつぶさない）。
     o.x,o.y はボスの中心（本編の e.x,e.y と同じ所）。
     ============================================================ */
  const ASH_DUST = [P.as1, P.as3, P.as4];
  const STONE_DUST = [P.rk0, P.rk2, P.rk3];

  /* 中心基準で絵を描く（ボスは中心が座標。16px の見本キャラは足元基準なので別にする） */
  function drawSprite(key, cx, cy, st = {}) {
    const s = SPR[key], H = s.map.length, Wd = s.map[0].length, face = st.face || 1;
    const left = Math.round(cx - Wd / 2), top = Math.round(cy - H / 2 - (st.z || 0) + (st.dy || 0)), lv = st.ghost || 1;
    const sq = st.squash || 0;                                        // 叩きつけた瞬間に横へつぶす
    for (const [x, y, c] of s.body.concat(s.stf)) {
      const fx = face > 0 ? x : Wd - 1 - x, yy = sq ? Math.round(H - 1 - (H - 1 - y) * (1 - sq * 0.25)) : y;
      const xx = sq ? Math.round(Wd / 2 + (fx - Wd / 2) * (1 + sq * 0.15)) : fx;
      px(left + xx, top + yy, st.flash ? P.W : c, lv);
    }
  }
  const embers = (x, y, b, seed, n, spreadX, spreadY) => {
    for (let i = 0; i < n; i++) {
      const bb = b - hash(i, seed) * 0.2; if (bb < 0 || bb > 0.6) continue;
      const ex = x + (hash(i, seed + 1) - 0.5) * spreadX + Math.sin(bb * 9 + i) * 2, ey = y + (hash(i, seed + 2) - 0.5) * spreadY - bb * 36;
      px(ex, ey, ((Math.floor(bb * 12) + i) & 1) ? P.fi2 : P.fi3, 1 - bb / 0.6);
    }
  };

  /* ---------- 灰の大蛙：溜め（喉がふくらむ間、灰が吸い込まれ、床が震える） ---------- */
  function btChargeGround(t, o) {
    if (t < 0) return;
    for (let k = 0; k < 8; k++) {
      const b = t - k * 0.16; if (b < 0 || b > 0.4) continue;
      const a = hash(k, 801) * TAU, r = 14 + hash(k, 802) * 12;
      dust(o.x + Math.cos(a) * r, o.y + 6 + Math.sin(a) * r * 0.5, b, 2, 803 + k, 5, 0.4, ASH_DUST);
    }
  }
  function btChargeAir(t, o) {
    if (t < 0) return;
    const life = o.life || 0.8, p = clamp(t / life), fr = Math.floor(t * 12);
    for (let i = 0; i < 18; i++) {
      const ph = (t * 1.5 + hash(i, 811)) % 1, r = (38 - 32 * ph) * (0.8 + 0.3 * hash(i, 812)), a = hash(i, 813) * TAU + ph * 1.4;
      const x = o.x + Math.cos(a) * r, y = o.y + Math.sin(a) * r * 0.75, lv = (ph < 0.2 ? ph / 0.2 : 1) * (0.45 + 0.55 * p);
      px(x, y, ph > 0.7 ? P.as0 : P.as2, lv); if (i % 3 === 0) px(x + 1, y, P.as3, lv);
    }
    if (p > 0.7 && (fr & 1)) ring(o.x, o.y, 8 + (1 - p) * 30, P.as1, 0.7);
  }

  /* ---------- 灰の大蛙：叩きつけ（円。灰の輪・ひび・噴き上がる灰の柱・燃えさし） ---------- */
  function ashBurstGround(t, o, R, seed, big) {
    if (t < 0 || t > 1.2) return;
    if (t < 0.32) {
      const r = R * easeOut(clamp(t / 0.1)), lv = 1 - t / 0.32;
      ring(o.x, o.y, r, t < 0.06 ? P.W : P.as0, lv); ring(o.x, o.y, r - 1, P.as2, 0.8 * lv); ring(o.x, o.y, r - 3, P.as3, 0.5 * lv);
    }
    if (t < 0.9) disc(o.x, o.y, R * 0.5, P.as5, 0.35 * (1 - t / 0.9));                   // 焦げ
    cracks(o.x, o.y, t, big > 1 ? 10 : 6, R * 0.7, seed, 0.1, 1.0, P.as0, P.as4);
    const n = big > 1 ? 14 : 7;                                                         // 主人公が隠れないよう、煙は薄め
    for (let i = 0; i < n; i++) {
      const a = i * TAU / n + hash(i, seed + 1) * 0.3, rr = R * (0.72 + 0.28 * hash(i, seed + 2));
      dust(o.x + Math.cos(a) * rr, o.y + Math.sin(a) * rr, t - 0.03 - hash(i, seed + 3) * 0.08, 2, seed + 10 + i, 8 * big, 0.8, ASH_DUST, 1.0 + 0.3 * big, 0.6);
    }
  }
  function ashBurstAir(t, o, R, seed, big) {
    if (t < 0 || t > 1.0) return;
    if (t < 0.08) { plus(o.x, o.y, P.W, 3 + 3 * big); disc(o.x, o.y, 2 + big, P.as0); }
    for (let k = 0; k < 4 + 4 * big; k++) {                                            // 噴き上がる灰の柱
      const b = t - k * 0.03; if (b < 0 || b > 0.7) continue;
      const f = b / 0.7, y = o.y - 3 - k * 5 - f * 12, r = (2.5 + k * 0.4) * (1 + f) * (0.7 + 0.3 * big);
      disc(o.x + (hash(k, seed + 4) - 0.5) * 6, y, r, k < 2 ? P.as2 : P.as3, 0.6 * (1 - f));
      disc(o.x + (hash(k, seed + 4) - 0.5) * 6 - r * 0.3, y - r * 0.4, r * 0.5, P.as1, 0.45 * (1 - f));
    }
    for (let i = 0; i < 8 + 6 * big; i++) {                                             // 飛ぶ小石
      const b = t - 0.02; if (b < 0 || b > 0.5) continue;
      const a = hash(i, seed + 5) * TAU, sp = (40 + hash(i, seed + 6) * 50) * (0.6 + 0.4 * big);
      px(o.x + Math.cos(a) * sp * b, o.y + Math.sin(a) * sp * b * 0.7 - 60 * b + 170 * b * b, (i & 1) ? P.as2 : P.as4);
    }
    embers(o.x, o.y, t - 0.05, seed + 7, 6 + 5 * big, R * 1.3, R * 0.8);
  }
  /* 叩きつけ（2026-09-24 作り直し：実機で「上手く出ていない」＝体の下の灰の柱やひびが大蛙の絵に隠れ、残るのは薄い網の煙だけだった）
     体の縁から外だけで見せる：①体の縁から太い衝撃の輪が一気に広がる（網を掛けずに塗り切る）②体の縁から外へ太いひび
     ③輪に押し出されて床を這う灰の壁 ④飛び散る石くず ⑤体の上に一瞬の閃光。o.wide＝体の半径（ドット） */
  function btSlamGround(t, o) {
    if (t < 0 || t > 1.2) return;
    const R = o.R, B = Math.max(10, Math.min(R * 0.6, o.wide || 16));
    if (t < 0.26) {                                                                    // ① 衝撃の輪（つぶれた楕円・3段の太さ）
      const f = easeOut(clamp(t / 0.2)), r = B + (R - B) * f;
      const w = t < 0.18 ? 3 : 1;
      for (let k = 0; k < w; k++) ellRing(o.x, o.y + 2, r - k, (r - k) * 0.62, k === 0 ? P.as0 : k === 1 ? P.as1 : P.as3, 1);
      if (t < 0.12) ellRing(o.x, o.y + 2, r * 0.8, r * 0.8 * 0.62, P.as2, 1);
    }
    const lv = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.5;                                      // ② 体の縁から外への太いひび
    if (lv > 0) for (let i = 0; i < 11; i++) {
      const a = (i + hash(i, 821) * 0.6) * TAU / 11, L = (R - B) * (0.45 + 0.4 * hash(i, 822)) * easeOut(clamp(t / 0.08));
      let lx = o.x + Math.cos(a) * B, ly = o.y + 2 + Math.sin(a) * B * 0.62;
      for (let sgm = 1; sgm <= 3; sgm++) {
        const f = sgm / 3, jx = (hash(i * 7 + sgm, 823) - 0.5) * 4;
        const nx = o.x + Math.cos(a) * (B + L * f) - Math.sin(a) * jx, ny = o.y + 2 + (Math.sin(a) * (B + L * f) + Math.cos(a) * jx) * 0.62;
        line(lx, ly, nx, ny, P.as5, 1); line(lx + 1, ly, nx + 1, ny, t < 0.12 ? P.as1 : P.as4, 1);
        if (Math.floor(lv * 4 + 0.5) < sgm) break;                                     // 消えるときは網ではなく、先から短くなる
        lx = nx; ly = ny;
      }
    }
    for (let i = 0; i < 10; i++) {                                                     // ③ 床を這う灰の壁（輪のすぐ内側で膨らむ）
      const a = i * TAU / 10 + hash(i, 824) * 0.3, b = t - 0.03;
      if (b < 0 || b > 0.55) continue;
      const f = easeOut(clamp(b / 0.3)), r = B + (R - B) * 0.8 * f;
      dust(o.x + Math.cos(a) * r, o.y + 4 + Math.sin(a) * r * 0.62, b, 2, 830 + i, 4, 0.55, ASH_DUST, 1.2, 0.9);
    }
  }
  function btSlamAir(t, o) {
    if (t < 0 || t > 1.0) return;
    const R = o.R, B = Math.max(10, Math.min(R * 0.6, o.wide || 16));
    if (t < 0.04) {                                                                      // ⑤ 閃光（1コマ。体を隠さないよう小さく、光の筋で）
      disc(o.x, o.y + B * 0.3, B * 0.35, P.as0, 1);
      for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + 0.2; line(o.x + Math.cos(a) * B * 0.5, o.y + B * 0.3 + Math.sin(a) * B * 0.35, o.x + Math.cos(a) * B * 1.1, o.y + B * 0.3 + Math.sin(a) * B * 0.75, P.as0, 1); }
    } else if (t < 0.09) ellRing(o.x, o.y + 2, B * 1.05, B * 0.65, P.as0, 1);
    for (let i = 0; i < 18; i++) {                                                     // ④ 石くず：体の縁から外へ弧を描いて飛ぶ
      const b = t - 0.02 - hash(i, 841) * 0.04; if (b < 0 || b > 0.55) continue;
      const a = hash(i, 842) * TAU, sp = (R - B) * (1.2 + hash(i, 843)) , d = B + sp * b;
      const x = o.x + Math.cos(a) * d, y = o.y + Math.sin(a) * d * 0.62 - 70 * b + 190 * b * b;
      const big = i % 3 === 0;
      px(x, y, big ? P.as2 : P.as3); if (big) { px(x + 1, y, P.as3); px(x, y + 1, P.as4); }
    }
    for (let k = 0; k < 6; k++) {                                                      // 体の上から噴き上がる灰（体の絵の上に出す）
      const b = t - 0.04 - k * 0.03; if (b < 0 || b > 0.6) continue;
      const f = b / 0.6, y = o.y - B * 0.7 - k * 4 - f * 14, r = (3 + k * 0.5) * (1 + f);
      disc(o.x + (hash(k, 844) - 0.5) * B * 0.8, y, r, k < 2 ? P.as1 : P.as2, 0.75 * (1 - f));
    }
    embers(o.x, o.y, t - 0.05, 847, 10, R * 1.2, R * 0.7);
  }

  /* ---------- 灰の大蛙：薙ぎ払い（2026-09-24 作り直し：「舌で薙いでいるように見えない」）
     原点＝口（本編が口の位置を渡す）。舌を伸ばす → 扇の端から端まで振る（先がしなって遅れる）→ 引っ込める。
     振った跡はピンクの帯（舌の色）で残り、すぐ消える。床には灰の土煙と擦り跡。 */
  function tongueCurve(x0, y0, a, L, bend, lv = 1) {
    if (L < 2) return;
    const pts = []; let x = x0, y = y0;
    for (let s = 0; s <= L; s++) { const f = s / L, g = a + bend * f * f; x += Math.cos(g); y += Math.sin(g); pts.push([x, y, g, f]); }
    for (const [x, y, g, f] of pts) { const w = f < 0.15 ? 2.6 : 2.2, nx = -Math.sin(g), ny = Math.cos(g); px(x + nx * w, y + ny * w, P.tg2, lv); px(x - nx * w, y - ny * w, P.tg2, lv); }
    for (const [x, y, g] of pts) { const nx = -Math.sin(g), ny = Math.cos(g); px(x, y, P.tg1, lv); px(x + nx, y + ny, P.tg1, lv); px(x - nx, y - ny, P.tg1, lv); px(x - nx * 1.5, y - ny * 1.5, P.tg1, lv); }
    for (let k = 0; k < pts.length; k += 2) { const [x, y, g] = pts[k], nx = -Math.sin(g), ny = Math.cos(g); px(x + nx * 0.7, y + ny * 0.7, P.tg0, lv); }   // つや
    const [tx, ty] = pts[pts.length - 1];
    disc(tx, ty, 3.6, P.tg2, lv); disc(tx, ty, 2.7, P.tg1, lv); px(tx - 1, ty - 1, P.tg0, lv); px(tx, ty - 1, P.tg0, lv);   // 先の膨らみ
  }
  const TONGUE_EXT = 0.07, TONGUE_SWEEP = 0.2, TONGUE_BACK = 0.1;
  function tongueState(t, o) {
    const h = o.arc || 1.3, a0 = o.ang - h, a1 = o.ang + h, Lm = Math.max(14, o.R * 0.92);
    if (t < 0) return null;
    if (t < TONGUE_EXT) return { a: a0, L: Lm * easeOut(t / TONGUE_EXT), bend: 0, sw: 0 };
    const t2 = t - TONGUE_EXT;
    if (t2 < TONGUE_SWEEP) { const u = t2 / TONGUE_SWEEP, e = u * u * (3 - 2 * u); return { a: a0 + (a1 - a0) * e, L: Lm, bend: -(a1 - a0) * 0.45 * Math.sin(Math.PI * u), sw: e }; }
    const t3 = t2 - TONGUE_SWEEP;
    if (t3 < TONGUE_BACK) return { a: a1, L: Lm * (1 - t3 / TONGUE_BACK), bend: -(a1 - a0) * 0.1 * (1 - t3 / TONGUE_BACK), sw: 1 };
    return { a: a1, L: 0, bend: 0, sw: 1, gone: t3 - TONGUE_BACK };
  }
  function btCleaveGround(t, o) {
    const S = tongueState(t, o); if (!S) return;
    const h = o.arc || 1.3, a0 = o.ang - h, a1 = o.ang + h, R = Math.max(14, o.R * 0.92);
    for (let k = 0; k < 10; k++) {                                                      // 舌の先が通った所から土煙と擦り跡
      const f = (k + 0.5) / 10; if (S.sw < f) break;
      const a = a0 + (a1 - a0) * f, b = t - TONGUE_EXT - TONGUE_SWEEP * f;
      dust(o.x + Math.cos(a) * R, o.y + 4 + Math.sin(a) * R, b, 2, 860 + k, 5, 0.6, ASH_DUST, 1.2, 0.8);
      if (b < 0.5) for (let s = R * 0.6; s < R; s += 1.5) px(o.x + Math.cos(a) * s, o.y + 3 + Math.sin(a) * s, P.as4, 1);
    }
  }
  function btCleaveAir(t, o) {
    const S = tongueState(t, o); if (!S) return;
    const h = o.arc || 1.3, a0 = o.ang - h, a1 = o.ang + h, R = Math.max(14, o.R * 0.92), span = a1 - a0;
    const fade = S.gone != null ? 1 - S.gone / 0.14 : 1;                                // ピンクの振り跡（舌の先の帯）
    if (S.sw > 0 && fade > 0) {
      const cur = a0 + span * S.sw, n = Math.ceil(Math.abs(cur - a0) * R / 1.2);
      for (let k = 0; k <= n; k++) {
        const a = a0 + (cur - a0) * k / Math.max(1, n), behind = Math.abs(cur - a) / Math.abs(span);
        const len = (1 - behind / 0.6) * 0.2 * fade; if (len <= 0.015) continue;         // 新しい所ほど太く、古い所ほど細い（網で薄めない）
        for (let s = R * (1 - len); s <= R + 1; s += 1) px(o.x + Math.cos(a) * s, o.y + Math.sin(a) * s, s > R - 1.5 ? P.tg0 : behind < 0.2 ? P.tg1 : P.tg2, 1);
      }
    }
    if (S.L > 0) tongueCurve(o.x, o.y, S.a, S.L, S.bend, 1);
    if (S.sw > 0.05 && S.sw < 1 && S.L > 0) {                                          // 先に当たる灰の粒
      const cur = a0 + span * S.sw; plus(o.x + Math.cos(cur) * R, o.y + Math.sin(cur) * R, P.as0, 1);
    }
    embers(o.x + Math.cos(o.ang) * R * 0.6, o.y + Math.sin(o.ang) * R * 0.6, t - 0.12, 870, 5, R, R * 0.6);
  }

  /* ---------- 灰の大蛙：落石（＝飲み込んだ灰の塊を吐き出す。溜めの終わりに弧を描いて落ちる） ---------- */
  function btSpitGround(t, o) {                                                         // 着弾点の影
    const L = o.life || 1, f = clamp((t - (L - 0.5)) / 0.5);
    if (f > 0) disc(o.x, o.y, 2 + f * 6, P.as5, 0.25 + 0.45 * f);
  }
  function btSpitAir(t, o) {
    const L = o.life || 1, f = (t - (L - 0.5)) / 0.5; if (f < 0 || f > 1 || o.cx == null) return;
    const pos = g => { const x = o.cx + (o.x - o.cx) * g, y = o.cy - 6 + (o.y + 6 - o.cy) * g - 55 * 4 * g * (1 - g); return [x, y]; };
    for (let k = 3; k >= 1; k--) { const g = f - k * 0.05; if (g < 0) continue; const [x, y] = pos(g); disc(x, y, 2.5 - k * 0.4, P.as3, 0.8 - k * 0.2); }
    const [x, y] = pos(f);
    disc(x, y, 3.5, P.as4); disc(x - 1, y - 1, 2, P.as2); px(x - 1, y - 2, P.as0); px(x + 1, y + 1, (Math.floor(t * 12) & 1) ? P.fi2 : P.fi3);
  }
  const btPillarGround = (t, o) => ashBurstGround(t, o, o.R, 880, 1);
  const btPillarAir = (t, o) => ashBurstAir(t, o, o.R, 890, 1);

  /* ---------- 灰の大蛙：通常攻撃（舌を突き出す） ---------- */
  function btJabAir(t, o) {
    if (t < 0 || t > 0.24) return;
    const L = Math.max(10, o.R) * (t < 0.06 ? easeOut(t / 0.06) : t < 0.1 ? 1 : 1 - (t - 0.1) / 0.14);
    tongueCurve(o.x, o.y, o.ang, L, 0);                                                // 口から（本編が口の位置を渡す）
    if (t >= 0.05 && t < 0.12) plus(o.x + Math.cos(o.ang) * o.R, o.y + Math.sin(o.ang) * o.R, P.W, 2);
  }
  function btJabGround(t, o) { dust(o.x + Math.cos(o.ang) * o.R, o.y + 4 + Math.sin(o.ang) * o.R, t - 0.06, 3, 895, 6, 0.4, ASH_DUST); }

  /* ============================================================
     打ち直しのブレヒト（20F）：鎧・蛸・宿借り・合体の技（2026-11-16）
     色は5体の絵から取った：鉄（bi）・蛸の肉（bo）・宿借りの甲（bc）・火花の金（bg）。
     ============================================================ */
  const BRECHT_DUST = [P.bi2, P.bi3, P.bi4];
  const brechtSparks = (x, y, t, n, sd, sp = 60, dur = 0.35, grav = 160) => {
    for (let i = 0; i < n; i++) {
      const b = t - hash(i, sd) * 0.03; if (b < 0 || b > dur) continue;
      const a = hash(i, sd + 1) * TAU, v = sp * (0.4 + 0.6 * hash(i, sd + 2)), X = x + Math.cos(a) * v * b, Y = y + Math.sin(a) * v * b * 0.7 - 30 * b + grav * b * b;
      px(X, Y, b < dur * 0.4 ? P.W : i & 1 ? P.bg0 : P.bg1, 1 - b / dur); if (i % 3 === 0) px(X - Math.cos(a), Y - Math.sin(a), P.bg1, 0.7 * (1 - b / dur));
    }
  };
  /* 溜め。o.form＝'armor'｜'octo'｜'crab'｜'merge'。体のまわりに粒が立つ（鉄の火花／墨色の粒／泡） */
  function bbChargeAir(t, o) {
    if (t < 0) return;
    const p = clamp(t / (o.life || 1)), f = o.form, n = 10;
    for (let i = 0; i < n; i++) {
      const ph = (t * 1.5 + hash(i, 1201)) % 1, a = hash(i, 1202) * TAU, r = 20 - 12 * ph * p;
      const x = o.x + Math.cos(a) * r, y = o.y - 6 + Math.sin(a) * r * 0.6 - ph * 10;
      const c = f === 'armor' ? (ph > 0.7 ? P.W : i & 1 ? P.bg0 : P.bi1) : f === 'octo' ? (i & 1 ? P.bo1 : P.bo0) : f === 'crab' ? (i & 1 ? P.bc0 : P.W) : (i % 3 === 0 ? P.bo1 : i % 3 === 1 ? P.bc0 : P.bg0);
      px(x, y, c, (ph < 0.2 ? ph / 0.2 : 1) * (0.4 + 0.6 * p));
      if (f === 'crab' && i % 3 === 0) ring(x, y, 1, P.bc0, 0.6 * p);
    }
  }
  /* 触手。帯（o.ang・長さ o.R）に沿って鞭のように伸び、戻る。o.grab は先が巻く */
  function bbTentacleGround(t, o) { if (t < 0 || t > 0.4) return; const cx = Math.cos(o.ang), cy = Math.sin(o.ang); for (let i = 0; i < 5; i++) { const d = o.R * (0.2 + 0.18 * i); dust(o.x + cx * d, o.y + cy * d + 3, t - 0.02 * i, 2, 1211 + i, 5, 0.35, [P.bo3, P.bo4, P.bi4], 0.8, 0.5); } }
  function bbTentacleAir(t, o) {
    if (t < 0 || t > 0.36) return;
    const L = o.R, cx = Math.cos(o.ang), cy = Math.sin(o.ang);
    const ext = t < 0.08 ? easeOut(t / 0.08) : t < 0.2 ? 1 : 1 - (t - 0.2) / 0.16, len = L * ext, wig = (1 - ext) * 6 + 2;
    for (let d = 0; d < len; d += 1) {
      const k = d / L, w = 3.2 * (1 - k * 0.7) + 0.6, wob = Math.sin(d * 0.22 - t * 30) * wig * k, X = o.x + cx * d - cy * wob, Y = o.y + cy * d + cx * wob - 4;
      for (let s = -w; s <= w; s++) { const q = Math.abs(s) / w; px(X - cy * s, Y + cx * s, q > 0.75 ? P.bo4 : s < 0 ? P.bo1 : P.bo2); }
      if ((d | 0) % 5 === 0 && d > 6) px(X - cy * (w - 1), Y + cx * (w - 1), P.bo0);            // 吸盤
    }
    if (ext > 0.9) {                                                                     // 先端：はじける／巻きつく
      const X = o.x + cx * len, Y = o.y + cy * len - 4;
      if (o.grab) { ring(X, Y, 4, P.bo1); ring(X, Y, 3, P.bo0, 0.8); } else { plus(X, Y, P.W, 3); for (let i = 0; i < 6; i++) { const a = o.ang + (hash(i, 1215) - 0.5) * 2.4; px(X + Math.cos(a) * (3 + 14 * (t - 0.08)), Y + Math.sin(a) * (3 + 14 * (t - 0.08)), i & 1 ? P.bo0 : P.W); } }
    }
  }
  /* 鋏。扇（o.ang±o.arc・半径 o.R）を、片側ずつ（o.two：0.18 秒あけて）か両側同時に、三日月の刃が閉じる */
  function bbPinchAir(t, o) {
    if (t < 0 || t > 0.5) return;
    const R = o.R, arc = o.arc || 0.9, gap = o.two ? 0.18 : 0;
    for (let side = -1; side <= 1; side += 2) {
      const b = t - (side > 0 ? gap : 0); if (b < 0 || b > 0.24) continue;
      const k = easeOut(clamp(b / 0.09)), a0 = o.ang + side * arc, a1 = o.ang + side * arc * (1 - k);    // 外から中心線へ閉じる
      const lo = Math.min(a0, a1), hi = Math.max(a0, a1), fade = b < 0.12 ? 1 : 1 - (b - 0.12) / 0.12;
      for (let a = lo; a <= hi; a += 0.02) {
        const edge = Math.abs(a - a1) < 0.12;
        for (let r = R * 0.45; r <= R; r += 1) { const q = (r - R * 0.45) / (R * 0.55); px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r - 3, edge ? (q > 0.8 ? P.W : P.bc0) : q > 0.9 ? P.bc0 : P.bc2, fade * (edge ? 1 : 0.7)); }
      }
      if (b > 0.07 && b < 0.2) { const X = o.x + Math.cos(o.ang) * R * 0.8, Y = o.y + Math.sin(o.ang) * R * 0.8 - 3; plus(X, Y, P.W, 4); brechtSparks(X, Y, b - 0.07, 8, 1221 + side, 50, 0.2); }
    }
  }
  /* 叩きつけ（鎧）。鉄の輪と火花 */

  /* ---------- レジェンド武器の衝撃波（lg_wave）2026-11-19 ----------
     ユーザー提示の動画に合わせた形：
       1. 振った瞬間、足元に白い輪が広がり、琥珀の点線の輪になって消える（ground）
       2. 白く光る三日月の先端が前へ走る。先端のすぐ後ろは明るい塗り、その奥に琥珀の炎のような筋が後ろへ伸びる
       3. 届いた所で白が抜け、琥珀の縁だけが少し進んで、ディザの粒にほどけて消える
     形は「円弧の先端」1つで3つの形をまかなう（当たりの形と同じ広がり方）：
       cone … 振った人が中心。半径＝今の先端までの距離、角度は ±arc
       ring … 同じで全周（ゴルディオン）
       line … 中心が先端と一緒に前へ動く小さな円弧（ハイペリオン。半幅＝wide）
     o.mode＝'cone'|'ring'|'line'、o.elem＝属性（arcane だけ紫、ほかは金） */
  /* 2026-11-19 第2版：動画を1コマずつ測り直した（60fps）。
       0秒       振った瞬間、武器の先に白いトゲの光 → 黄色いトゲの円盤と橙の輪が1コマおきに入れ替わる（0.13秒まで）
       0秒       足元に白い楕円の塗り → 0.1秒で大きな白い輪 → 琥珀の点線になって少し広がり、消える
       0.03秒    武器の先から小さな丸い白い塊が出て、0.16秒で届く（ほぼ一定の速さ）。進みながら縦に広がる
                 白の後ろはディザの霞、その奥に琥珀のジグザグの筋（先端側が太く、出どころ側へ細い）
       半ばから  白が細く暗くなり、届く頃には琥珀の縁になって抜ける（減衰）
       届いたあと 筋が切れ端に崩れて消え（0.35秒まで）、四角い粒が減速しながら漂って消える（0.75秒まで） */
  const LGW = { born: 0.03, travel: 0.16, end: 0.78, fps: 60, tip: 14 };
  /* 属性ごとの色（2026-11-19 ユーザー指定：無属性は白、属性は属性の色）。
     斬撃・刺突・打撃（無属性）＝白、炎＝橙、冷気＝水色、雷＝黄、魔法＝紫。どれも先頭（芯）は白 */
  const LGW_RAMPS = {
    neutral: [P.W, P.nw0, P.nw1, P.nw2, P.nw3, P.nw4],
    fire: [P.W, P.fi1, P.fi2, P.fi3, P.fi4, P.fi5],                 // 雷（黄）と分けるため、炎は1段濃く（橙）
    frost: RAMP.frost, shock: RAMP.shock, arcane: RAMP.arcane
  };
  function lgwRamp(o) { return LGW_RAMPS[o.elem] || LGW_RAMPS.neutral; }
  /* 形ごとの時間（2026-11-19 第8版：ユーザー指定「全方向のやつが一瞬で消え過ぎに見える」）。
     travel＝届くまで、fade＝届いてから消えるまで、fade2＝第2波が消えるまで */
  /* 太さ（2026-11-19 第9版：ユーザー指定「通常武器にも衝撃波付きを考えているのでもっと細いものも作ってみて」）。
     o.w＝1 がレジェンド（今まで）、0.5 が細、0.3 が極細。形・時間・色の作りは同じで、帯・炎・網掛け・光・粒を細く小さくする */
  function lgwW(o) { return Math.max(0.2, Math.min(1, o.w == null ? 1 : o.w)); }
  function lgwTime(o) { return o.mode === 'ring' ? { travel: 0.22, fade: 0.15, fade2: 0.12 } : { travel: LGW.travel, fade: 0.07, fade2: 0.06 }; }
  function lgwQ(t) { return Math.floor(t * LGW.fps) / LGW.fps; }
  /* 先端の位置と形。s＝進み 0→1。d0＝出どころ（cone と line は武器の先、ring は足元） */
  function lgwGeom(t, o) {
    const R = Math.max(8, o.R), mode = o.mode || 'cone', d0 = mode === 'ring' ? 4 : Math.min(LGW.tip, R * 0.4);
    const s = clamp((t - LGW.born) / lgwTime(o).travel), mv = 1 - Math.pow(1 - s, 1.35);
    const dist = d0 + (R * 1.1 - d0) * mv;
    const base = { R, s, mv, dist, d0, mode };
    if (mode === 'ring') return Object.assign(base, { cx: 0, cy: 0, rad: dist, th: Math.PI, full: true, hw: dist });
    const hw = mode === 'line' ? Math.max(5, o.wide || 11) * (0.55 + 0.45 * mv) : Math.max(6, (dist - d0 * 0.4) * Math.sin(Math.max(0.2, o.arc || 0.6)));
    const rc = Math.max(hw * 1.05, mode === 'line' ? hw * 1.25 : dist * 0.62);
    const th = Math.min(1.45, Math.asin(Math.min(1, hw / rc)));
    return Object.assign(base, { cx: Math.cos(o.ang) * (dist - rc), cy: Math.sin(o.ang) * (dist - rc), rad: rc, th, full: false, hw: rc * Math.sin(th) });
  }
  /* 白の残り：出てすぐ満ちて、半ばから細り、届いたら消える */
  function lgwWhite(t, o) {
    if (t < LGW.born) return 0;
    const s = (t - LGW.born) / lgwTime(o).travel, up = clamp(0.35 + s / 0.12);
    return up * (s < 0.55 ? 1 : Math.max(0, 1 - Math.pow((s - 0.55) / 0.45, 1.1)));
  }
  /* 2026-11-19 第3版：ユーザー指定「全部ドットで構成されているのが違和感があるので斬撃エフェクトと同じような作り方に」
     「最後に舞うパーティクルは小さくなって消えて欲しい」。
     斬撃（smear）と同じく、ディザ（網掛け）を使わず、塗った形を段の色（白い縁 → 薄い金 → 金 → 琥珀）で描く。
     消えるときは半透明にせず、形が細って塊ごと欠けていく。粒は 3→2→1 ドットと小さくなって消える。 */
  function lgWaveGround(t, o) {
    if (t < 0 || t > 0.24) return;
    t = lgwQ(t);
    const ramp = lgwRamp(o), mode = o.mode || 'cone';
    const w = lgwW(o), big = Math.max(10, Math.min(o.R, 58) * (mode === 'line' ? 0.34 : mode === 'ring' ? 0.62 : 0.5) * (0.55 + 0.45 * w));
    const cy = o.y + 2;
    if (t < 0.04) {                                                     // 白い楕円の塗り（縁は薄い金）
      const rx = (4 + (t / 0.04) * 7) * (0.6 + 0.4 * w), ry = rx * 0.45;
      for (let y = Math.floor(-ry); y <= Math.ceil(ry); y++) for (let x = Math.floor(-rx); x <= Math.ceil(rx); x++) {
        const q = (x * x) / (rx * rx) + (y * y) / (ry * ry);
        if (q <= 1) px(o.x + x, cy + y, q < 0.6 ? ramp[0] : ramp[1]);
      }
      return;
    }
    const k = t < 0.1 ? (t - 0.04) / 0.06 : 1, late = t < 0.1 ? 0 : (t - 0.1) / 0.14;
    const rx = t < 0.1 ? 11 + easeOut(k) * (big - 11) : big * (1 + 0.1 * late), ry = rx * 0.45;
    const thick = t < 0.08 && w > 0.45 ? 2 : 1, n = Math.ceil(rx * 7);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      if (late > 0) { const back = Math.abs(((a - o.ang + Math.PI * 3) % TAU) - Math.PI); if (back > Math.PI * (1 - late)) continue; }   // つながったまま後ろ側から縮んで消える
      const x = o.x + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
      const c = late === 0 ? ramp[0] : late < 0.4 ? ramp[1] : ramp[2];
      px(x, y, c);
      if (thick > 1) px(x, y + 1, ramp[1]);
    }
  }
  /* 武器の先のトゲの光（cone と line） */
  function lgwBurst(t, o, ramp) {
    if (o.mode === 'ring' || t > 0.13) return;
    const d = Math.min(LGW.tip, o.R * 0.4), bx = o.x + Math.cos(o.ang) * d, by = o.y + Math.sin(o.ang) * d;
    const f = Math.floor(t * 60), spikes = 10;
    const star = (r0, r1, c, rot) => {
      for (let y = -r1 - 1; y <= r1 + 1; y++) for (let x = -r1 - 1; x <= r1 + 1; x++) {
        const dd = Math.hypot(x, y), a = Math.atan2(y, x) + rot;
        if (dd <= r0 + (r1 - r0) * Math.pow(Math.abs(Math.cos(a * spikes / 2)), 6)) px(bx + x, by + y, c);
      }
    };
    const bs = 0.45 + 0.55 * lgwW(o);
    if (t < 0.025) { star(3 * bs, 11 * bs, ramp[0], 0.2); return; }               // 白いトゲの光（1コマ）
    const shrink = clamp((t - 0.07) / 0.06);                             // 最後は小さくなって消える
    if (f % 2 === 0 || bs < 0.75) { star(6 * bs * (1 - shrink * 0.6), 9 * bs * (1 - shrink * 0.5), ramp[2], 0); star(3 * bs * (1 - shrink), 5 * bs * (1 - shrink * 0.6), ramp[0], 0.3); }
    else {
      const rr = 8 * bs * (1 - shrink * 0.4);
      for (let i = 0; i < 56; i++) { const a = i / 56 * TAU; px(bx + Math.cos(a) * rr, by + Math.sin(a) * rr, ramp[3]); }
      star(2 * bs, 4 * bs * (1 - shrink * 0.5), ramp[0], 0);
    }
  }
  function lgWaveAir(t, o) {
    if (t < 0 || t > LGW.end) return;
    t = lgwQ(t);
    const ramp = lgwRamp(o), G = lgwGeom(t, o), seed = (o.seed || 0) * 131 + 7;
    lgwBurst(t, o, ramp);
    if (t < LGW.born) return;
    /* 2026-11-19 第4版：ユーザー指定「それぞれの波が分散しているが、動画では繋がって消えていってる」。
       波は1つにつながった重なりの帯で描く（前から）：白 → クリーム → 金 → 琥珀。琥珀の帯の内側の縁がギザギザ（トゲ）。
       白が先に細って抜け、残りの帯がつながったまま細り、両端から縮んで消える。塊ごと欠けさせない */
    const TM = lgwTime(o), wK = lgwWhite(t, o);
    const after = Math.max(0, t - LGW.born - TM.travel);
    const fadeK = clamp(after / TM.fade);                                   // 届いてからの細り 0→1（第6版：動画は白が抜けてから 0.07 秒ほどで消える）
    const live = 1 - fadeK;
    const sK = clamp((t - LGW.born - 0.01) / 0.06);                      // 帯とトゲの伸び
    const F = G.rad;
    const WW = lgwW(o), Wmax = Math.max(1.2, Math.min(G.full ? 8 : 18, 3 + G.dist * 0.32) * Math.pow(WW, 1.5));
    const toothMax = Math.min(G.full ? 18 : 44, 4 + G.dist * 0.6) * Math.pow(WW, 1.1);      // 第7版：尻尾を長く
    /* 1ドットの色。d＝先端から後ろへの距離、prof＝両端ほど 0、lat＝ギザギザを刻む横の位置 */
    /* 2026-11-19 第5版：ユーザー指定「動画と比べると色の付いている箇所が多いのかも」。
       白を主にする（白を太く）。後ろの炎はクリームで塗り、橙はギザギザの縁取りに1ドットだけ。金の帯は外した */
    const shade = (x, y, d, prof, lat) => {
      if (d < 0 || prof <= 0) return;
      const wW = Wmax * 1.25 * wK * prof;                                // 白
      const wC = Math.max(0.8, (1.5 + 1.8 * prof) * Math.pow(WW, 1.3)) * sK * (wK > 0.05 ? 1 : live);       // クリーム
      const wA = Math.max(0.6, (1.0 + 1.4 * prof) * WW) * sK * live;                          // ギザギザの土台
      let e = wW;
      if (d < e) { px(x, y, d < Math.max(1, wW * 0.7) ? ramp[0] : ramp[1]); return; }
      e += wC; if (d < e) { px(x, y, ramp[1]); return; }
      /* ギザギザ：歯の幅は 7 ドット、長さと傾きは歯ごとにばらつく三角。隣の歯とつながっている。
         中はクリーム → 薄い金、縁の1ドットだけ橙 */
      const P0 = 7, bi = Math.floor(lat / P0), h1 = hash(bi + 700, seed), h2 = hash(bi + 700, seed + 1);
      const ph = (lat / P0 - bi), apex = 0.3 + 0.4 * h2;
      const tri = ph < apex ? ph / apex : (1 - ph) / (1 - apex);
      const tooth = toothMax * prof * sK * live * (0.35 + 0.65 * h1) * tri;
      const da = d - e, lim = wA + tooth;
      if (da < lim) {
        const edge = lim - da < 1.2 && tooth > 1.5;
        px(x, y, edge ? ramp[3] : ramp[2]);
        return;
      }
      /* 第7版：ユーザー指定「動画の方が衝撃波の尻尾が長いのと網掛けがされているのでそこも真似て」。
         炎の奥と炎のすき間に網掛け（くっきりした模様）。手前は市松（1つおき）、奥はまばら（4つに1つ）。
         長さは炎より長く、出どころの近くまで。消えるときは奥から縮む */
      const P1 = 9, bj = Math.floor((lat + 3.5) / P1), g1 = hash(bj + 900, seed), g2 = hash(bj + 900, seed + 1);
      const ph2 = ((lat + 3.5) / P1 - bj), ap2 = 0.3 + 0.4 * g2, tri2 = ph2 < ap2 ? ph2 / ap2 : (1 - ph2) / (1 - ap2);
      const hl = (tooth * 0.55 + toothMax * 0.75 * prof * (0.3 + 0.7 * g1) * tri2) * WW * sK * live;   // 炎の外側のギザギザの縁
      if (da - lim > hl) return;
      const q = (da - lim) / Math.max(1, hl), xi = Math.round(x), yi = Math.round(y);
      if (q < 0.55) { if (((xi + yi) & 1) === 0) px(x, y, ramp[2]); }
      else if ((xi & 1) === 0 && (yi & 1) === 0) px(x, y, ramp[3]);
    };
    /* 第2波：主の波の後ろを遅れて付いてくる細い白い弧（動画のスローの 151〜159 コマ目）。
       主の白が抜け始める頃に出て、主と一緒に細って消える。途中に1〜2か所の切れ目 */
    const lag2 = Math.max(6, (G.dist - G.d0) * 0.42);                    // 主の先端からの遅れ（ドット）
    const w2on = clamp((G.s - 0.4) / 0.15) * (1 - clamp(after / TM.fade2));
    /* d＝主の先端から後ろへの距離、prof＝主の両端ほど 0、lat＝切れ目を刻む横の位置 */
    const wave2 = (x, y, d, prof, lat) => {
      if (w2on <= 0 || prof < 0.35) return false;
      const th2 = Math.max(1, (1.2 + 1.6 * prof) * (0.5 + 0.5 * WW)) * w2on, d2 = d - lag2;
      if (d2 < 0 || d2 > th2) return false;
      const seg = Math.floor((lat + 300) / 7);
      if (Math.abs(lat) > 6 && hash(seg, seed + 77) < 0.16) return false;   // 切れ目（真ん中は切らない）
      px(x, y, d2 < th2 * 0.6 ? ramp[0] : ramp[1]);
      return true;
    };
    if (G.full) {
      const reach = F + 1, inner = Math.max(0, F - Math.max(Wmax * 1.25 + 8 + toothMax * 1.5, lag2 + 4) - 2);
      for (let y = Math.floor(o.y - reach); y <= Math.ceil(o.y + reach); y++) for (let x = Math.floor(o.x - reach); x <= Math.ceil(o.x + reach); x++) {
        const dx = x - o.x, dy = y - o.y, r = Math.hypot(dx, dy);
        if (r > reach || r < inner) continue;
        const lat = (Math.atan2(dy, dx) + Math.PI) * F;
        if (!wave2(x, y, F - r, 1, lat)) shade(x, y, F - r, 1, lat);
      }
    } else {
      const ca = Math.cos(o.ang), sa = Math.sin(o.ang), cu = G.dist - F, hwE = G.hw;
      const hwL = hwE * (1 - 0.55 * fadeK);                              // 消えるときは両端から縮む
      const u0 = Math.max(G.d0 - 2, cu + F * Math.cos(G.th) - Math.max(Wmax * 1.25 + 8 + toothMax * 1.5, lag2 + 4) - 2), u1 = G.dist + 2, v0 = -hwE - 2, v1 = hwE + 2;
      const xs = [u0 * ca - v0 * sa, u0 * ca - v1 * sa, u1 * ca - v0 * sa, u1 * ca - v1 * sa], ys = [u0 * sa + v0 * ca, u0 * sa + v1 * ca, u1 * sa + v0 * ca, u1 * sa + v1 * ca];
      for (let y = Math.floor(o.y + Math.min(...ys)); y <= Math.ceil(o.y + Math.max(...ys)); y++)
        for (let x = Math.floor(o.x + Math.min(...xs)); x <= Math.ceil(o.x + Math.max(...xs)); x++) {
          const dx = x - o.x, dy = y - o.y, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
          if (u < u0 || u > u1 || Math.abs(v) > hwL + 0.5) continue;
          const uf = cu + Math.sqrt(Math.max(0, F * F - v * v));
          if (u > uf + 0.5) continue;
          const av = Math.min(1, Math.abs(v) / hwL), prof = Math.pow(1 - av * av, 0.55);   // 真ん中が太く、両端は細く尖る
          if (!wave2(x, y, uf - u, prof, v)) shade(x, y, uf - u, prof, v + 400);
        }
    }
    /* 速さの線は 第4版で外した（帯を横切る継ぎ目に見えた） */
    /* 四角い粒：先端が通った所から湧き、減速しながら前へ流れ、3→2→1 ドットと小さくなって消える */
    const nP = Math.round((G.full ? 70 : 34 + G.th * 22) * (0.3 + 0.7 * WW));
    for (let i = 0; i < nP; i++) {
      const tb = LGW.born + hash(i, seed + 4) * TM.travel * 0.95;
      if (t < tb) continue;
      const age = t - tb, life = 0.32 + 0.36 * hash(i, seed + 7);
      if (age > life) continue;
      const s0 = WW < 0.6 ? (hash(i, seed + 9) < 0.35 ? 2 : 1) + (WW < 0.4 ? 0 : 0) : (hash(i, seed + 9) < 0.35 ? 3 : 2);
      const size = Math.ceil(s0 * (1 - age / life));                    // 小さくなって消える
      if (size <= 0) continue;
      const Gb = lgwGeom(tb, o), back = 2 + hash(i, seed + 5) * 14;
      const sp = 20 + hash(i, seed + 6) * 50, drift = sp * (1 - Math.exp(-age * 5)) / 5;
      const dark = hash(i, seed + 8) < 0.06, c = dark ? ramp[4] : ramp[1 + Math.floor(hash(i, seed + 8) * 3)];   // まれに濃い色の欠片（1ドット）
      let xx, yy;
      if (G.full) {
        const a = hash(i, seed + 3) * TAU, rr = Gb.dist - back + drift;
        if (rr < 2) continue;
        xx = o.x + Math.cos(a) * rr; yy = o.y + Math.sin(a) * rr;
      } else {
        const v = (hash(i, seed + 3) * 2 - 1) * Gb.hw * 0.95, u = Gb.dist - back + drift;
        if (u < Gb.d0) continue;
        xx = o.x + u * Math.cos(o.ang) - v * Math.sin(o.ang); yy = o.y + u * Math.sin(o.ang) + v * Math.cos(o.ang);
      }
      if (dark) { px(xx, yy, c); continue; }
      const ox = Math.round(xx - (size - 1) / 2), oy = Math.round(yy - (size - 1) / 2);
      for (let a2 = 0; a2 < size; a2++) for (let b2 = 0; b2 < size; b2++) px(ox + a2, oy + b2, c);
    }
  }
  function bbSlamGround(t, o) {
    if (t < 0 || t > 0.7) return; const R = o.R;
    if (t < 0.28) { const r = R * easeOut(clamp(t / 0.16)); for (let k = 0; k < 3; k++) ellRing(o.x, o.y + 3, r - k * 2, (r - k * 2) * 0.62, k === 0 ? (t < 0.05 ? P.W : P.bi0) : k === 1 ? P.bi2 : P.bi4, 1 - t / 0.28); }
    cracks(o.x, o.y + 3, t, 8, R * 0.8, 1231, 0.07, 0.7, P.bi0, P.bi5);
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8; dust(o.x + Math.cos(a) * R * 0.7, o.y + 3 + Math.sin(a) * R * 0.45, t - 0.04, 2, 1232 + i, 8, 0.6, BRECHT_DUST, 1.1, 0.7); }
  }
  function bbSlamAir(t, o) { if (t < 0 || t > 0.45) return; if (t < 0.05) plus(o.x, o.y, P.W, 8); brechtSparks(o.x, o.y, t, 18, 1235, 90, 0.4); }
  /* 薙ぎ払い（鎧）。鉄色の三日月が扇を掃く */
  function bbCleaveAir(t, o) {
    if (t < 0 || t > 0.32) return;
    const R = o.R, arc = o.arc || 1, k = easeOut(clamp(t / 0.12)), a1 = o.ang - arc + 2 * arc * k, fade = t < 0.14 ? 1 : 1 - (t - 0.14) / 0.18;
    for (let a = o.ang - arc; a <= a1; a += 0.02) { const near = (a1 - a) < 0.5 ? 1 - (a1 - a) / 0.5 : 0; for (let r = R * 0.55; r <= R; r += 1) { const q = (r - R * 0.55) / (R * 0.45); px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r - 3, near > 0.7 && q > 0.6 ? P.W : q > 0.85 ? P.bi0 : P.bi2, fade * (0.25 + 0.75 * near)); } }
    brechtSparks(o.x + Math.cos(a1) * R, o.y + Math.sin(a1) * R - 3, t, 6, 1241, 40, 0.25);
  }
  /* 打ち合わせ。帯（o から o.ang へ長さ o.R）の両端から鎚が走り、真ん中でぶつかる */
  function bbAnvilGround(t, o) {
    if (t < 0 || t > 0.7) return; const cx = Math.cos(o.ang), cy = Math.sin(o.ang), L = o.R, lv = t < 0.4 ? 1 : 1 - (t - 0.4) / 0.3;
    for (let d = 4; d < L - 4; d += 3) { px(o.x + cx * d, o.y + cy * d + 2, (d | 0) % 2 ? P.bi4 : P.bi5, lv * 0.8); px(o.x + cx * d - cy * 2, o.y + cy * d + cx * 2 + 2, P.bi5, lv * 0.5); }   // 床の擦り跡
    const mx = o.x + cx * L / 2, my = o.y + cy * L / 2;
    if (t > 0.08) { cracks(mx, my + 2, t - 0.08, 8, 22, 1251, 0.06, 0.6, P.bi0, P.bi5); for (let i = 0; i < 6; i++) dust(mx + (hash(i, 1252) - 0.5) * 20, my + 3, t - 0.1, 2, 1253 + i, 9, 0.5, BRECHT_DUST, 1.1, 0.7); }
  }
  function bbAnvilAir(t, o) {
    if (t < 0 || t > 0.6) return; const cx = Math.cos(o.ang), cy = Math.sin(o.ang), L = o.R, mx = o.x + cx * L / 2, my = o.y + cy * L / 2 - 4;
    if (t < 0.08) { const k = t / 0.08; for (let side = 0; side < 2; side++) { const d = side ? L - (L / 2) * k : (L / 2) * k, X = o.x + cx * d, Y = o.y + cy * d - 4, s = side ? 1 : -1;
        for (let j = 1; j < 12; j++) px(X + s * cx * j * 2, Y + s * cy * j * 2, j < 4 ? P.bi0 : P.bi2, 1 - j / 12);                    // 尾
        for (let u = -3; u <= 3; u++) for (let v = -2; v <= 2; v++) px(X + cx * v - cy * u, Y + cy * v + cx * u, Math.abs(u) === 3 || Math.abs(v) === 2 ? P.bi5 : v < 0 ? P.bi1 : P.bi3); } }   // 鎚の頭
    else { const b = t - 0.08; if (b < 0.06) { disc(mx, my, 7, P.bg0); plus(mx, my, P.W, 11); } else if (b < 0.14) { ring(mx, my, 6 + b * 90, P.bg0, 0.9); ring(mx, my, 4 + b * 90, P.W, 0.7); }
      brechtSparks(mx, my, b, 26, 1255, 110, 0.45);
      for (let i = 0; i < 6; i++) { const q = b - 0.02; if (q < 0 || q > 0.4) continue; const a = hash(i, 1256) * TAU; px(mx + Math.cos(a) * 60 * q, my + Math.sin(a) * 40 * q - 40 * q + 150 * q * q, P.bi1); px(mx + Math.cos(a) * 60 * q + 1, my + Math.sin(a) * 40 * q - 40 * q + 150 * q * q, P.bi4); } }   // 鉄の欠片
  }
  /* 着地（投げられた宿借り／分かれ打ちで合わさる）。o.split は左右から寄る2色の筋が先に走る */
  function bbLandGround(t, o) {
    if (t < 0 || t > 0.8) return; const R = o.R;
    if (t < 0.26) { const r = R * easeOut(clamp(t / 0.14)); for (let k = 0; k < 3; k++) ellRing(o.x, o.y + 2, r - k * 2, (r - k * 2) * 0.62, k === 0 ? (t < 0.05 ? P.W : o.split ? P.bo0 : P.bc0) : k === 1 ? (o.split ? P.bo1 : P.bc1) : P.bi4, 1 - t / 0.26); }
    cracks(o.x, o.y + 2, t, 9, R * 0.85, 1261, 0.07, 0.75, P.bi0, P.bi5);
    for (let i = 0; i < 9; i++) { const a = i * TAU / 9; dust(o.x + Math.cos(a) * R * 0.7, o.y + 3 + Math.sin(a) * R * 0.45, t - 0.03, 2, 1262 + i, 9, 0.65, BRECHT_DUST, 1.2, 0.8); }
  }
  function bbLandAir(t, o) {
    if (t < 0 || t > 0.6) return;
    if (t < 0.06) { disc(o.x, o.y - 3, 8, o.split ? P.bo0 : P.bc0); plus(o.x, o.y - 3, P.W, 10); }
    if (o.split && t < 0.16) for (let side = -1; side <= 1; side += 2) for (let j = 0; j < 14; j++) px(o.x + side * (6 + j * 3 + t * 120), o.y - 3 - j, side < 0 ? P.bo1 : P.bc0, 1 - t / 0.16);   // 左右へ抜ける残像
    brechtSparks(o.x, o.y - 3, t, 16, 1265, 80, 0.4);
    for (let i = 0; i < 10; i++) { const b = t - 0.02; if (b < 0 || b > 0.5) continue; const a = hash(i, 1266) * TAU, sp = 30 + 50 * hash(i, 1267), X = o.x + Math.cos(a) * sp * b, Y = o.y - 3 + Math.sin(a) * sp * b * 0.6 - 70 * b + 190 * b * b; px(X, Y, o.split && (i & 1) ? P.bo2 : P.bc1, 1 - b / 0.5); px(X + 1, Y, P.bi4, 1 - b / 0.5); }
  }
  /* 同士討ち：金物どうしが当たった火花と星 */
  function bbFFAir(t, o) { if (t < 0 || t > 0.4) return; if (t < 0.08) { plus(o.x, o.y, P.W, 7); for (let i = 0; i < 4; i++) { const a = 0.785 + i * 1.571; line(o.x + Math.cos(a) * 3, o.y + Math.sin(a) * 3, o.x + Math.cos(a) * 8, o.y + Math.sin(a) * 8, P.bg0); } } brechtSparks(o.x, o.y, t, 14, 1271, 70, 0.35); }
  /* 巻き転がり：転がる体のまわりで触手が回る（o.R＝届く半径）。t は流れ続ける時間 */
  function bbSpinAir(t, o) {
    const R = o.R;
    for (let i = 0; i < 4; i++) { const a0 = t * 22 + i * 1.571;
      for (let d = 8; d < R; d += 1) { const k = d / R, a = a0 - k * 1.1, w = 2.2 * (1 - k * 0.6); const X = o.x + Math.cos(a) * d, Y = o.y - 4 + Math.sin(a) * d * 0.75; for (let s = -w; s <= w; s++) px(X, Y + s, Math.abs(s) > w * 0.7 ? P.bo4 : s < 0 ? P.bo1 : P.bo2); if ((d | 0) % 5 === 0) px(X, Y + w - 1, P.bo0); } }
    for (let i = 0; i < 6; i++) { const a = t * 22 + i * 1.05; px(o.x + Math.cos(a) * (R + 2), o.y - 4 + Math.sin(a) * (R + 2) * 0.75, i & 1 ? P.bo0 : P.W, 0.8); }
  }
  /* 飛んでいる間の影と風切り（投げられた宿借り／分かれ打ちの本体）。o.k＝進み 0〜1、o.ang＝向き */
  function bbFlyGround(t, o) { ellipse(o.x, o.y + 2, 9 - 4 * Math.sin((o.k || 0) * Math.PI), 4 - 2 * Math.sin((o.k || 0) * Math.PI), P.bi5, 0.5); }
  function bbFlyAir(t, o) { const cx = Math.cos(o.ang), cy = Math.sin(o.ang), z = (o.z || 0) * 22; for (let j = 1; j < 9; j++) { px(o.x - cx * (10 + j * 3), o.y - 8 - z - cy * (10 + j * 3) + (j & 1 ? 3 : -3), o.split ? (j & 1 ? P.bo1 : P.bc0) : P.bc0, 1 - j / 9); px(o.x - cx * (10 + j * 3), o.y - 8 - z - cy * (10 + j * 3), P.W, 0.8 - j / 11); } }

  /* ---------- ブレヒトの場面の演出（2026-11-16）：鎧が砕ける／合体／撃破 ---------- */
  /* 鎧の板。角ばった鉄片。s＝大きさ、rot で回る。lv で薄くなる */
  function armorPlate(x, y, s, rot, sd, lv = 1) {
    x = Math.round(x); y = Math.round(y); const c = Math.cos(rot), n = Math.sin(rot), w = s, h = s * 0.65;
    for (let v = -s - 1; v <= s + 1; v++) for (let u = -s - 1; u <= s + 1; u++) {
      const a = u * c + v * n, b = -u * n + v * c, cut = (a + b) > (w + h) * 0.62;                 // 一隅が欠けた板
      if (Math.abs(a) > w || Math.abs(b) > h || cut) continue;
      const edge = Math.abs(a) > w - 1 || Math.abs(b) > h - 1 || (a + b) > (w + h) * 0.62 - 1.2;
      px(x + u, y + v, edge ? P.bi5 : b < -h * 0.3 ? P.bi0 : (sd & 1) && a > 0 ? P.ba0 : b > h * 0.3 ? P.bi3 : P.bi2, lv);
    }
  }
  /* 鎧が砕ける。光のひび → 白く弾ける → 板が飛び、床で跳ねて転がり、しばらく残る。o.inner＝中身（蛸は墨色の粒、宿借りは泡） */
  function bbPurgeGround(t, o) {
    if (t < 0) return;
    if (t > 0.14 && t < 0.5) { const r = 44 * easeOut(clamp((t - 0.14) / 0.2)); for (let k = 0; k < 3; k++) ellRing(o.x, o.y + 6, r - k * 2, (r - k * 2) * 0.6, k === 0 ? P.bi0 : k === 1 ? P.bi2 : P.bi4, 1 - (t - 0.14) / 0.36); }
    if (t > 0.14) for (let i = 0; i < 10; i++) { const a = i * TAU / 10; dust(o.x + Math.cos(a) * 26, o.y + 6 + Math.sin(a) * 15, t - 0.16, 2, 1301 + i, 10, 0.7, BRECHT_DUST, 1.3, 0.8); }
    for (let i = 0; i < 12; i++) {                                                         // 床に落ちて残る板
      const b = t - 0.14, T = 0.42 + 0.2 * hash(i, 1311); if (b < T) continue;
      const a = hash(i, 1312) * TAU, d = 24 + 34 * hash(i, 1313), lv = clamp((2.6 - t) / 0.6);
      const roll = Math.min(1, (b - T) / 0.3) * 6;
      armorPlate(o.x + Math.cos(a) * (d + roll), o.y + 6 + Math.sin(a) * (d + roll) * 0.6, 2.5 + 2.5 * hash(i, 1314), a + roll * 0.3, i, lv);
    }
  }
  function bbPurgeAir(t, o) {
    if (t < 0 || t > 1.2) return;
    if (t < 0.14) {                                                                      // 鎧に走る光のひび（弾ける前の一瞬）
      for (let i = 0; i < 7; i++) { if (t < i * 0.015) continue; let x = o.x + (hash(i, 1321) - 0.5) * 30, y = o.y - 26 + hash(i, 1322) * 30;
        for (let j = 0; j < 9; j++) { px(x, y, P.W); px(x + 1, y, P.bg0, 0.8); x += Math.round((hash(i * 9 + j, 1323) - 0.5) * 3); y += 1 + (hash(i * 9 + j, 1324) > 0.5 ? 1 : 0); } }
      return;
    }
    const b = t - 0.14;
    if (b < 0.07) { disc(o.x, o.y - 10, 22 - b * 120, P.W); plus(o.x, o.y - 10, P.W, 30); }
    else if (b < 0.2) { ring(o.x, o.y - 10, 16 + b * 150, P.bi0, 1 - b / 0.2); ring(o.x, o.y - 10, 12 + b * 150, P.W, 0.7 * (1 - b / 0.2)); }
    for (let i = 0; i < 12; i++) {                                                         // 飛ぶ板（着地までは宙）
      const T = 0.42 + 0.2 * hash(i, 1311); if (b > T) continue;
      const a = hash(i, 1312) * TAU, d = 24 + 34 * hash(i, 1313), k = b / T, H = 26 + 26 * hash(i, 1315);
      armorPlate(o.x + Math.cos(a) * d * k, o.y + 6 + Math.sin(a) * d * 0.6 * k - 10 * (1 - k) - H * 4 * k * (1 - k), 2.5 + 2.5 * hash(i, 1314), a + b * (10 + 8 * hash(i, 1316)), i);
    }
    brechtSparks(o.x, o.y - 10, b, 26, 1331, 120, 0.5);
    for (let i = 0; i < 12; i++) {                                                         // 中身の気配：蛸は墨の粒、宿借りは泡
      const q = b - 0.05 - hash(i, 1341) * 0.2; if (q < 0 || q > 0.7) continue;
      const x = o.x + (hash(i, 1342) - 0.5) * 34, y = o.y - 4 - q * 40;
      if (o.inner === 'crab') { ring(x, y, 1 + q * 2, P.bc0, 1 - q / 0.7); px(x - 1, y - 1, P.W, 1 - q / 0.7); } else { px(x, y, i & 1 ? P.bo1 : P.bo3, 1 - q / 0.7); px(x + 1, y + 1, P.bo4, 0.8 * (1 - q / 0.7)); }
    }
  }
  /* 合体。倒れた方（o.dx,o.dy＝こちらから見た位置・ドット）がほどけて流れ込み、巻きつき、継ぎ目が縫われて弾ける。o.inner＝倒れた方 */
  function bbMergeGround(t, o) {
    if (t < 0) return;
    if (t > 0.78 && t < 1.2) { const r = 54 * easeOut(clamp((t - 0.78) / 0.22)); for (let k = 0; k < 4; k++) ellRing(o.x, o.y + 6, r - k * 2, (r - k * 2) * 0.6, k === 0 ? P.W : k === 1 ? P.bo0 : k === 2 ? P.bc0 : P.bi4, 1 - (t - 0.78) / 0.42); }
    if (t < 0.6) { const lv = 1 - t / 0.6; ellipse(o.x + (o.dx || 0), o.y + (o.dy || 0) + 6, 16 * lv, 7 * lv, P.bi5, 0.6 * lv); }      // 倒れた方の影が縮む
  }
  function bbMergeAir(t, o) {
    if (t < 0 || t > 1.4) return;
    const dx = o.dx || 0, dy = o.dy || 0, A = o.inner === 'crab' ? [P.bc0, P.bc1, P.bc2] : [P.bo0, P.bo1, P.bo2], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    for (let i = 0; i < 80; i++) {                                                         // ほどけて流れ込む粒（弧を描く）
      const st = hash(i, 1351) * 0.3, b = (t - st) / 0.5; if (b < 0 || b > 1) continue;
      const k = b * b * (3 - 2 * b), bend = (hash(i, 1352) - 0.5) * 60 * Math.sin(k * Math.PI);
      const x = o.x + dx * (1 - k) + nx * bend + (hash(i, 1353) - 0.5) * 16 * (1 - k), y = o.y - 8 + dy * (1 - k) + ny * bend + (hash(i, 1354) - 0.5) * 16 * (1 - k) - 14 * Math.sin(k * Math.PI);
      px(x, y, A[i % 3]); px(x + 1, y, A[i % 3]); px(x, y + 1, A[(i + 1) % 3]); px(x + 1, y + 1, P.bi5, 0.8); if (i % 4 === 0) { px(x, y - 1, P.W); px(x + 1, y - 1, P.W); }
      const k2 = Math.max(0, k - 0.08), bend2 = (hash(i, 1352) - 0.5) * 60 * Math.sin(k2 * Math.PI);                                  // 尾
      px(o.x + dx * (1 - k2) + nx * bend2, o.y - 8 + dy * (1 - k2) + ny * bend2 - 14 * Math.sin(k2 * Math.PI), A[(i + 2) % 3], 0.6);
    }
    if (t > 0.35 && t < 0.85) {                                                          // 巻きつく帯（体のまわりを回りながら締まる）
      const q = (t - 0.35) / 0.5, R = 30 - 14 * q;
      for (let i = 0; i < 40; i++) { const a = t * 16 + i * 0.16, x = o.x + Math.cos(a) * R, y = o.y - 8 + Math.sin(a) * R * 0.5 - (i % 8) * 2 + 8; px(x, y, A[i % 3], 0.5 + 0.5 * q); if (Math.sin(a) > 0) px(x, y + 1, P.bi5, 0.5); }
    }
    if (t > 0.5 && t < 0.9) for (let i = 0; i < 8; i++) {                                   // 継ぎ目：金の縫い目が順に打たれる
      const q = t - 0.5 - i * 0.035; if (q < 0) continue;
      const a = -1.9 + i * 0.55, x = o.x + Math.cos(a) * 18, y = o.y - 10 + Math.sin(a) * 14, c = q < 0.05 ? P.W : P.bg0;
      px(x - 1, y - 1, c); px(x, y, c); px(x + 1, y + 1, c); px(x + 1, y - 1, c); px(x - 1, y + 1, c);
    }
    if (t > 0.78) { const b = t - 0.78;
      if (b < 0.07) { disc(o.x, o.y - 10, 24 - b * 100, P.W); plus(o.x, o.y - 10, P.W, 34); }
      brechtSparks(o.x, o.y - 10, b, 30, 1361, 130, 0.5);
      for (let i = 0; i < 16; i++) { const q = b - 0.02; if (q < 0 || q > 0.5) continue; const a = i * TAU / 16, r = 14 + 90 * q; px(o.x + Math.cos(a) * r, o.y - 10 + Math.sin(a) * r * 0.6, i & 1 ? P.bo1 : P.bc0, 1 - q / 0.5); }
    }
  }
  /* 撃破：泡になって消える（2026-11-16）。体の絵そのものは cave-look.js の bpxDraw が同じ時刻で溶かす（BRECHT_DEATH：0.7 秒で白へ抜け、2.0 秒かけて上から消える）。
     ここは、縫い目が弾ける → 体の形から泡が次々に昇る → 床に泡の輪が残って消える。 */
  const BD_PALE = 1.1, BD_MELT = 2.0;   // cave-look.js の BRECHT_DEATH と同じ値（吠えている 1.1 秒は溶けない）
  function bbBubble(x, y, r, lv, c) { if (r < 1) { px(x, y, c, lv); return; } ring(x, y, r, c, lv); if (r >= 2) { px(x - r + 1, y - r + 1, P.W, lv); if (r >= 3) px(x - r + 2, y - r + 1, P.W, lv * 0.8); } }
  function bbDeathGround(t, o) {
    if (t < 0) return;
    if (t > BD_PALE) {                                                                   // 床の泡だまり：広がって、薄れる
      const q = t - BD_PALE, R = 34 * easeOut(clamp(q / 1.2)), lv = clamp((BD_PALE + BD_MELT + 0.6 - t) / 0.8);
      for (let i = 0; i < 44; i++) { const a = hash(i, 1401) * TAU, d = R * Math.sqrt(hash(i, 1402)), ph = (t * 0.8 + hash(i, 1403)) % 1;
        bbBubble(o.x + Math.cos(a) * d, o.y + 7 + Math.sin(a) * d * 0.5, 1 + (i % 3) * (ph < 0.8 ? 1 : 0.4), lv * (ph < 0.9 ? 0.9 : 0.4), i % 4 === 0 ? P.bc0 : P.lw0); }
      ellRing(o.x, o.y + 7, R + 2, (R + 2) * 0.5, P.lw1, 0.5 * lv, 6, t * 3);
    }
  }
  function bbDeathAir(t, o) {
    if (t < 0 || t > 4.0) return;
    if (t < BD_PALE + 0.2) for (let i = 0; i < 10; i++) {                                   // 縫い目が1つずつ弾ける（震えている間）
      const q = t - i * 0.06; if (q < 0 || q > 0.3) continue;
      const a = -2.2 + i * 0.5, x = o.x + Math.cos(a) * 20, y = o.y - 12 + Math.sin(a) * 16;
      if (q < 0.05) plus(x, y, P.W, 4); brechtSparks(x, y, q, 5, 1371 + i, 50, 0.28);
      const fx = x + Math.cos(a) * q * 60, fy = y + Math.sin(a) * q * 40 - 30 * q + 160 * q * q; px(fx, fy, P.bg0); px(fx + 1, fy, P.bg0); px(fx, fy + 1, P.bg1);
    }
    /* 泡：体の形（横±34・縦 −44〜+4 ドットの楕円）の、溶けていく高さから生まれて昇る。上から順に、最後は足もと */
    for (let i = 0; i < 150; i++) {
      const yn = hash(i, 1411), born = BD_PALE + BD_MELT * (0.15 * hash(i, 1412) + 0.85 * yn) - 0.1, q = t - born; if (q < 0) continue;
      const life = 0.7 + 0.9 * hash(i, 1413); if (q > life) { if (q < life + 0.08) { const X = o.x + (hash(i, 1414) - 0.5) * 68, Y = o.y - 44 + 48 * yn - (22 + 50 * hash(i, 1415)) * life; px(X - 2, Y, P.W); px(X + 2, Y, P.W); px(X, Y - 2, P.W); px(X, Y + 2, P.W); } continue; }   // 弾ける
      const wide = 34 * Math.sqrt(Math.max(0.15, 1 - Math.pow(yn * 2 - 1, 2) * 0.6));
      const x = o.x + (hash(i, 1414) - 0.5) * 2 * wide + Math.sin(q * 7 + i) * 2.5, y = o.y - 44 + 48 * yn - (22 + 50 * hash(i, 1415)) * q * (1 + 0.4 * q);
      const r = (i % 7 === 0 ? 4 : i % 3 === 0 ? 3 : i % 2 ? 2 : 1) * Math.min(1, q / 0.12 + 0.3);
      bbBubble(x, y, r, q > life - 0.15 ? 0.6 : 1, i % 5 === 0 ? P.bo0 : i % 3 === 0 ? P.bc0 : P.lw0);
    }
    for (let i = 0; i < 40; i++) {                                                         // 細かい気泡（速く昇る）
      const born = BD_PALE + BD_MELT * hash(i, 1421), q = t - born; if (q < 0 || q > 0.6) continue;
      px(o.x + (hash(i, 1422) - 0.5) * 60 + Math.sin(q * 12 + i), o.y - 44 + 48 * hash(i, 1421) - 110 * q, i & 1 ? P.W : P.lw1, 1 - q / 0.6);
    }
    const e = t - (BD_PALE + BD_MELT); if (e > 0 && e < 0.5) { ring(o.x, o.y - 6, 4 + e * 90, P.lw0, 1 - e / 0.5); ring(o.x, o.y - 6, 2 + e * 70, P.W, 0.7 * (1 - e / 0.5)); }   // 最後のひと泡
  }

  /* ============================================================
     遺構のヒル（15F）：呑んで、吐く（2026-11-16）
     色はヒルの絵から取った：遺構の石（ls）・苔（lm）・肉（lf）・水面（lw）。毒は苔の緑＋明るい1色（lv0）。
     o.x,o.y は効果の中心（口・着弾点・物の位置）。予兆（赤い円・帯）は本編が描く。
     ============================================================ */
  const LS = [P.ls0, P.ls1, P.ls2, P.ls3, P.ls4, P.ls5];
  const LEECH_DUST = [P.ls1, P.ls2, P.ls3];
  const VENOM_MIST = [P.lv1, P.lv2, P.lv3];
  /* 遺構の石。s＝半径（ドット）。rot で表面の模様（欠け・苔）が回る。暗い縁取り→地→明るい面→光の順 */
  function leechRock(x, y, s, seed, rot = 0, lv = 1) {
    x = Math.round(x); y = Math.round(y);
    const ri = Math.ceil(s) + 1;
    for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) {
      const a = Math.atan2(dy, dx), d = Math.hypot(dx, dy);
      const lump = s * (1 + 0.16 * Math.sin(a * 3 + seed + rot) + 0.10 * Math.sin(a * 5 + seed * 1.7 - rot));   // でこぼこの輪郭
      if (d > lump + 0.9) continue;
      let c;
      if (d > lump - 0.2) c = P.ls5;                                                    // 縁取り
      else {
        const nx = dx / Math.max(1, s), ny = dy / Math.max(1, s), lit = -nx * 0.6 - ny * 0.8;   // 左上から光
        c = lit > 0.45 ? P.ls0 : lit > 0.05 ? P.ls1 : lit > -0.4 ? P.ls2 : P.ls3;
        const m = Math.sin((a + rot) * 2 + seed * 3) + Math.sin((a + rot) * 5 + seed);  // 表面に貼り付いた模様（回る）
        if (s >= 3 && d > lump * 0.45 && m > 1.35) c = P.lm1;                           // 苔
        else if (s >= 3 && d < lump * 0.75 && m < -1.5) c = P.ls4;                      // 欠け
      }
      px(x + dx, y + dy, c, lv);
    }
  }
  const leechShadow = (x, y, rx, lv = 0.5) => ellipse(x, y, rx, Math.max(1, rx * 0.45), P.ls5, lv);
  /* 毒の滴（丸い粒。明るい芯） */
  function venomDrop(x, y, r, lv = 1) {
    disc(x, y, r, P.lv3, lv); if (r >= 1) disc(x, y, r - 1, P.lv1, lv); if (r >= 1.5) px(x - 1, y - 1, P.lv0, lv);
  }

  /* ---------- 溜め（口元）。o.mv＝技。口のまわりの膨らみの色で中身が読める：灰＝石、緑＝毒、白い粒＝卵 ---------- */
  function blChargeGround(t, o) {
    if (t < 0) return;
    const life = o.life || 1, p = clamp(t / life);
    if (o.mv === 'gulp') {
      /* 吸い込み：扇の中の水面が口へ流れる。床の層に長い流れ筋 */
      const R = o.R, half = o.arc || 0.7;
      for (let i = 0; i < 46; i++) {
        const ph = (t * (0.9 + 0.5 * hash(i, 901)) + hash(i, 902)) % 1, a = o.ang + (hash(i, 903) * 2 - 1) * half * 0.96;
        const r1 = R * (1 - ph) * (0.25 + 0.75 * hash(i, 904)) + 5, len = 5 + 9 * ph;
        const lv = (ph < 0.15 ? ph / 0.15 : 1) * (0.5 + 0.5 * p);
        const x0 = o.x + Math.cos(a) * (r1 + len), y0 = o.y + Math.sin(a) * (r1 + len), x1 = o.x + Math.cos(a) * r1, y1 = o.y + Math.sin(a) * r1;
        line(x0, y0, x1, y1, i % 3 ? P.lw1 : P.lw0, lv * 0.8);
        if (i % 4 === 0) px(x1, y1, P.W, lv);
      }
      for (let k = 0; k < 3; k++) { const r = 5 + ((t * 26 + k * 9) % 27); ellRing(o.x, o.y, 32 - r, (32 - r) * 0.6, k ? P.lw1 : P.lw0, 0.55, 10, t * 6 + k); }   // 口元へ縮む渦
      return;
    }
    const col = o.mv === 'venom' ? VENOM_MIST : o.mv === 'spawn' ? [P.lf0, P.lf1, P.lf3] : LEECH_DUST;
    for (let k = 0; k < 6; k++) {                                                        // 口の下に落ちる屑・滴
      const b = (t - k * 0.13) % 0.5; if (t < k * 0.13 || b > 0.4) continue;
      px(o.x + (hash(k, 911) - 0.5) * 10, o.y + 5 + b * 34, col[k % 3], 1 - b / 0.4);
    }
  }
  function blChargeAir(t, o) {
    if (t < 0) return;
    const life = o.life || 1, p = clamp(t / life), fr = Math.floor(t * 12), mv = o.mv;
    if (mv === 'gulp') {
      for (let i = 0; i < 14; i++) {                                                     // 口へ吸われる飛沫と屑
        const ph = (t * 1.6 + hash(i, 921)) % 1, a = o.ang + (hash(i, 922) * 2 - 1) * (o.arc || 0.7) * 0.8, r = 46 * (1 - ph) + 3;
        px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r - 3 * Math.sin(ph * 3.1), i % 3 ? P.lw0 : P.ls1, ph < 0.2 ? ph / 0.2 : 1);
      }
      if (fr & 1) ring(o.x, o.y, 4, P.lw0, 0.8);
      return;
    }
    const cA = mv === 'venom' ? P.lv1 : mv === 'spawn' ? P.lf0 : P.ls1, cB = mv === 'venom' ? P.lv3 : mv === 'spawn' ? P.lf2 : P.ls3, cH = mv === 'venom' ? P.lv0 : mv === 'spawn' ? P.W : P.ls0;
    /* 膨らみ：口のまわりで脈打つ輪。溜めが進むほど大きく、速く */
    const pulse = 0.5 + 0.5 * Math.sin(t * (10 + 14 * p)), rr = (mv === 'boulder' ? 6 : 4) + 4 * p + pulse * 1.5;
    ellRing(o.x, o.y, rr, rr * 0.85, cB, 0.9); if (p > 0.3) ellRing(o.x, o.y, rr - 1, (rr - 1) * 0.85, cA, 0.55 + 0.4 * p);
    for (let i = 0; i < 12; i++) {                                                       // 喉から口へ集まる粒
      const ph = (t * 1.7 + hash(i, 931)) % 1, a = hash(i, 932) * TAU, r = (16 - 13 * ph) * (0.7 + 0.3 * p);
      px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r * 0.8, ph > 0.7 ? cH : cA, (ph < 0.2 ? ph / 0.2 : 1) * (0.5 + 0.5 * p));
    }
    if (mv === 'gravel') { for (let i = 0; i < 3; i++) leechRock(o.x + (i - 1) * 3 + (fr & 1), o.y + ((i + fr) & 1), 1.2 + p, 940 + i, 0, 0.6 + 0.4 * p); }
    else if (mv === 'venom') { venomDrop(o.x, o.y, 1 + 2.5 * p); if (p > 0.6 && (fr & 1)) plus(o.x, o.y, P.lv0, 1); }
    else if (mv === 'spawn') { for (let i = 0; i < 3; i++) { disc(o.x + (i - 1) * 3, o.y + (i & 1), 1 + p, P.lf1, 0.7 + 0.3 * p); px(o.x + (i - 1) * 3 - 1, o.y + (i & 1) - 1, P.W, p); } }
    else if (mv === 'boulder') {                                                         // 大岩：口元で岩がせり出し、震える
      const s = 3 + 9 * easeOut(p), jx = p > 0.6 ? ((fr & 1) ? 1 : -1) : 0;
      leechRock(o.x + Math.cos(o.ang) * s * 0.4 + jx, o.y + Math.sin(o.ang) * s * 0.4, s, 951, 0);
      if (p > 0.5) dust(o.x, o.y + s, (t * 2) % 0.4, 2, 952 + fr, 8, 0.4, LEECH_DUST, 0.8, 0.7);
    }
  }
  /* ---------- 吐いた物が飛ぶ（礫・卵）。溜めの終わりの 0.45 秒で、口（o.cx,o.cy）から着弾点へ山なりに ---------- */
  function blSpitGround(t, o) {
    const L = o.life || 1, f = clamp((t - (L - 0.45)) / 0.45);
    if (f > 0) leechShadow(o.x, o.y + 1, 2 + f * (o.egg ? 3 : 6), 0.25 + 0.4 * f);
  }
  function blSpitAir(t, o) {
    const L = o.life || 1, f = (t - (L - 0.45)) / 0.45; if (f < 0 || f > 1 || o.cx == null) return;
    const H = 46 + 10 * hash(o.seed | 0, 961);
    const pos = g => [o.cx + (o.x - o.cx) * g, o.cy + (o.y - o.cy) * g - H * 4 * g * (1 - g)];
    if (o.egg) {
      const [x, y] = pos(f); disc(x, y, 3, P.lf3); disc(x, y, 2, P.lf1); px(x - 1, y - 1, P.lf0);
      for (let k = 1; k <= 2; k++) { const g = f - k * 0.06; if (g > 0) { const [a, b] = pos(g); px(a, b + 2, P.lf2, 0.7 - k * 0.2); } }   // 糸を引く粘液
      return;
    }
    for (let k = 3; k >= 1; k--) { const g = f - k * 0.05; if (g < 0) continue; const [x, y] = pos(g); px(x, y, P.ls2, 0.8 - k * 0.2); px(x + 1, y + 1, P.ls3, 0.6 - k * 0.15); }
    const [x, y] = pos(f);
    leechRock(x, y, 3.2, 970 + (o.seed | 0), f * 9);
  }
  /* ---------- 礫の着弾：石くずと土煙。瓦礫そのもの（bl_rubble）は本編が同じ所に置く ---------- */
  function blStoneHitGround(t, o) {
    if (t < 0 || t > 0.9) return;
    const R = o.R;
    if (t < 0.22) { const r = R * easeOut(clamp(t / 0.12)); ellRing(o.x, o.y, r, r * 0.62, t < 0.05 ? P.W : P.ls0, 1 - t / 0.22); ellRing(o.x, o.y, r - 2, (r - 2) * 0.62, P.ls2, 0.7 * (1 - t / 0.22)); }
    cracks(o.x, o.y, t, 6, R * 0.8, 981, 0.06, 0.8, P.ls0, P.ls4);
    for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + hash(i, 982); dust(o.x + Math.cos(a) * R * 0.7, o.y + Math.sin(a) * R * 0.45, t - 0.03, 2, 983 + i, 7, 0.6, LEECH_DUST, 1.0, 0.7); }
  }
  function blStoneHitAir(t, o) {
    if (t < 0 || t > 0.6) return;
    if (t < 0.05) plus(o.x, o.y - 2, P.W, 3);
    for (let i = 0; i < 12; i++) {
      const b = t - hash(i, 991) * 0.03; if (b < 0 || b > 0.5) continue;
      const a = hash(i, 992) * TAU, sp = 26 + 40 * hash(i, 993), x = o.x + Math.cos(a) * sp * b, y = o.y + Math.sin(a) * sp * b * 0.6 - 66 * b + 190 * b * b;
      if (i % 4 === 0) leechRock(x, y, 1.3, 994 + i, b * 20); else px(x, y, (i & 1) ? P.ls1 : P.ls3);
    }
    for (let i = 0; i < 4; i++) { const b = t - 0.02; if (b < 0 || b > 0.45) continue; px(o.x + (hash(i, 995) - 0.5) * 14, o.y - 6 - b * 30, P.lw0, 1 - b / 0.45); }   // 水しぶき
  }
  /* ---------- 瓦礫（残る物）。o.born＝置かれてからの秒、o.left＝残り秒。最後の1秒で崩れて消える ---------- */
  function blRubble(t, o) {
    const born = o.born || 0, left = o.left == null ? 9 : o.left, sd = o.seed | 0;
    const lv = left < 1 ? clamp(left / 1) : 1, drop = born < 0.12 ? Math.round(4 * (1 - born / 0.12)) : 0;
    const jx = left < 1 && (Math.floor(left * 20) & 1) ? 1 : 0;
    leechShadow(o.x, o.y + 4, 10, 0.5 * lv);
    const n = 3 + (sd & 1);
    for (let i = n - 1; i >= 1; i--) {                                                   // 小さい石（奥から）
      const a = sd + i * 2.3, rx = 5 + 2 * hash(i, sd + 1), s = 2.2 + 1.4 * hash(i, sd + 2);
      leechRock(o.x + Math.cos(a) * rx + jx, o.y + 2 + Math.sin(a) * rx * 0.4 - drop, s, sd + i * 7, 0, lv);
    }
    leechRock(o.x + jx, o.y - 1 - drop, 5.2, sd + 3, 0, lv);                              // 真ん中の大きい石
    if (lv >= 1) { px(o.x - 3, o.y - 6, P.lm0); px(o.x - 2, o.y - 6, P.lm1); px(o.x + 3, o.y - 5, P.lm1); }   // 苔
    if (born < 0.3) dust(o.x, o.y + 3, born, 4, sd + 9, 9, 0.3, LEECH_DUST, 0.9, 0.7);
  }
  /* ---------- 毒吐き：口から帯（o.ang・長さ o.R・半幅 o.wide）を根元から先へ掃く ---------- */
  function blVenomGround(t, o) {
    if (t < 0 || t > 0.9) return;
    const L = o.R, W2 = Math.max(4, o.wide || 9), cx = Math.cos(o.ang), cy = Math.sin(o.ang), front = L * easeOut(clamp(t / 0.2));
    const lv = t < 0.45 ? 1 : 1 - (t - 0.45) / 0.45;
    for (let d = 3; d < front; d += 3) {                                                 // 床に落ちた毒の筋（溜りになる前の一瞬）
      const w = W2 * (0.45 + 0.4 * hash(d | 0, 1001)) * Math.min(1, d / 12), x = o.x + cx * d, y = o.y + cy * d;
      for (let s = -w; s <= w; s += 2) px(x - cy * s, y + cx * s * 0.9, Math.abs(s) > w * 0.6 ? P.lv3 : P.lv2, lv * 0.75);
    }
  }
  function blVenomAir(t, o) {
    if (t < 0 || t > 0.8) return;
    const L = o.R, W2 = Math.max(4, o.wide || 9), cx = Math.cos(o.ang), cy = Math.sin(o.ang), front = L * easeOut(clamp(t / 0.2));
    if (t < 0.34) {                                                                      // 噴き出す流れ：波打つ太い帯。芯は明るい
      const tail = t < 0.2 ? 0 : L * clamp((t - 0.2) / 0.14);
      for (let d = tail; d < front; d += 1) {
        const wob = Math.sin(d * 0.35 - t * 40) * 1.5, w = W2 * 0.55 * Math.min(1, d / 8) * (0.8 + 0.2 * Math.sin(d * 0.9)), x = o.x + cx * d - cy * wob, y = o.y + cy * d + cx * wob - 3;
        for (let s = -w; s <= w; s++) { const k = Math.abs(s) / Math.max(1, w); px(x - cy * s, y + cx * s, k > 0.8 ? P.lv3 : k > 0.45 ? P.lv2 : k > 0.15 ? P.lv1 : P.lv0); }
      }
      const hx = o.x + cx * front, hy = o.y + cy * front - 3;                              // 先頭の飛沫
      for (let i = 0; i < 8; i++) { const a = o.ang + (hash(i, 1011) - 0.5) * 2.2, r = 3 + 6 * hash(i, 1012 + Math.floor(t * 24)); venomDrop(hx + Math.cos(a) * r, hy + Math.sin(a) * r, i % 3 ? 0.5 : 1.5); }
    }
    for (let i = 0; i < 22; i++) {                                                       // 帯の両脇へ跳ねる滴
      const d = L * hash(i, 1021), b = t - (d / L) * 0.2; if (b < 0 || b > 0.45) continue;
      const side = (i & 1 ? 1 : -1) * (W2 * 0.6 + 26 * b * hash(i, 1022)), x = o.x + cx * d - cy * side, y = o.y + cy * d + cx * side - 30 * b + 110 * b * b;
      venomDrop(x, y, i % 4 ? 0.5 : 1, 1 - b / 0.45);
    }
    for (let i = 0; i < 6; i++) {                                                        // 立ちのぼる毒の気
      const d = L * (0.15 + 0.8 * hash(i, 1031)), b = t - 0.18 - hash(i, 1032) * 0.1; if (b < 0 || b > 0.5) continue;
      dust(o.x + cx * d, o.y + cy * d - 2, b, 1, 1033 + i, 4, 0.5, VENOM_MIST, 0.9, 0.5);
    }
  }
  /* ---------- 毒の溜り（残る物）。o.age＝できてからの秒、o.left＝残り秒 ---------- */
  function blPool(t, o) {
    const age = o.age || 0, left = o.left == null ? 9 : o.left, sd = o.seed | 0, R = o.R * (0.55 + 0.45 * easeOut(clamp(age / 0.25)));
    const lv = left < 1 ? clamp(left) : 1, ry = R * 0.8, ri = Math.ceil(R) + 2;
    for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) {
      const a = Math.atan2(dy / 0.8, dx), d = Math.hypot(dx, dy / 0.8);
      const edge = R * (1 + 0.10 * Math.sin(a * 3 + sd) + 0.07 * Math.sin(a * 5 + sd * 1.7 + age * 1.3));
      if (d > edge) continue;
      const k = d / edge;
      let c = k > 0.86 ? P.lv4 : k > 0.6 ? P.lv3 : P.lv2;
      if (k < 0.55 && Math.sin(dx * 0.9 + age * 2 + sd) + Math.sin(dy * 1.3 - age * 1.6) > 1.3) c = P.lv1;   // ゆっくり動く照り
      px(o.x + dx, o.y + dy, c, lv * (k > 0.86 ? 0.8 : 0.95));
    }
    px(o.x - R * 0.35, o.y - ry * 0.4, P.lv0, lv); px(o.x - R * 0.35 + 1, o.y - ry * 0.4, P.lv0, lv);
    for (let i = 0; i < 3; i++) {                                                        // 泡：ふくらんで弾ける
      const ph = (age * (0.7 + 0.3 * hash(i, sd + 4)) + hash(i, sd + 5)) % 1, bx = o.x + (hash(i, sd + 6) - 0.5) * R * 1.1, by = o.y + (hash(i, sd + 7) - 0.5) * ry * 0.9;
      if (ph < 0.7) { ring(bx, by, 1 + ph * 2, P.lv1, lv); px(bx - 1, by - 1, P.lv0, lv); }
      else if (ph < 0.8) { px(bx - 3, by - 2, P.lv0, lv); px(bx + 3, by - 2, P.lv0, lv); px(bx, by - 4, P.lv0, lv); }
    }
  }
  /* ---------- 吸い込みの終わり：口元を噛む（o.ang・半径 o.R） ---------- */
  function blBiteGround(t, o) { if (t >= 0 && t < 0.5) for (let i = 0; i < 5; i++) dust(o.x + Math.cos(o.ang) * o.R * 0.5, o.y + Math.sin(o.ang) * o.R * 0.5 + 3, t - 0.04, 2, 1041 + i, 12, 0.45, [P.lw0, P.lw1, P.ls2], 1, 0.6); }
  function blBiteAir(t, o) {
    if (t < 0 || t > 0.45) return;
    const R = o.R, cx = Math.cos(o.ang), cy = Math.sin(o.ang), mx = o.x + cx * R * 0.55, my = o.y + cy * R * 0.55;
    const close = easeOut(clamp(t / 0.07)), gap = Math.round(R * 0.5 * (1 - close));
    if (t < 0.2) for (let side = -1; side <= 1; side += 2) {                               // 両の歯列が閉じる（歯は内向き）
      const pxn = -cy * side, pyn = cx * side, step = R * 0.15;
      for (let i = -3; i <= 3; i++) {
        const bx = mx + cx * i * step + pxn * (gap + 4), by = my + cy * i * step + pyn * (gap + 4), len = 4 - Math.abs(i);
        px(bx + pxn, by + pyn, P.lf3); px(bx, by, P.lf1);                                   // 歯ぐき
        for (let k = 1; k <= len; k++) px(bx - pxn * k, by - pyn * k, k === len ? P.W : P.lf0);
      }
    }
    if (t >= 0.06 && t < 0.14) { plus(mx, my, P.W, 5); ring(mx, my, 3 + (t - 0.06) * 80, P.lw0, 0.9); }
    for (let i = 0; i < 12; i++) { const b = t - 0.07; if (b < 0 || b > 0.38) continue; const a = hash(i, 1051) * TAU, sp = 30 + 40 * hash(i, 1052); px(mx + Math.cos(a) * sp * b, my + Math.sin(a) * sp * b * 0.7 - 40 * b + 140 * b * b, i % 3 ? P.lw0 : P.lw1, 1 - b / 0.38); }
  }
  /* ---------- むせる（吸い込みを潰された）：口から唾と屑を咳き出す ---------- */
  function blChokeAir(t, o) {
    if (t < 0 || t > 0.7) return;
    for (let k = 0; k < 3; k++) {
      const b = t - k * 0.16; if (b < 0 || b > 0.35) continue;
      const d = 6 + 30 * easeOut(b / 0.35);
      for (let i = 0; i < 7; i++) { const a = o.ang + (hash(i, 1061 + k) - 0.5) * 1.3, r = d * (0.5 + 0.5 * hash(i, 1062 + k)); px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r * 0.8 + 8 * b, i % 3 === 0 ? P.ls1 : i % 3 === 1 ? P.lw0 : P.lv1, 1 - b / 0.35); }
      dust(o.x + Math.cos(o.ang) * d * 0.5, o.y, b, 2, 1063 + k, 6, 0.35, [P.lw0, P.lw1, P.ls2], 0.9, 0.6);
    }
  }
  /* ---------- 卵（残る物）。t＝置かれてからの秒、o.life＝孵るまで。進むほど揺れ、ひびが入る ---------- */
  function blEgg(t, o) {
    const L = o.life || 1.8, p = clamp(t / L), sd = o.seed | 0;
    const sq = t < 0.12 ? 1 - t / 0.12 : 0, wob = p > 0.35 ? Math.round(Math.sin(t * (14 + 26 * p)) * (0.6 + 1.6 * p)) : 0;
    const rx = 4 + sq * 2, ry = 5 - sq * 2, x = o.x + wob, y = o.y - 3 + sq * 2;
    leechShadow(o.x, o.y + 3, 6, 0.45);
    ellipse(x, y, rx + 1, ry + 1, P.lf4); ellipse(x, y, rx, ry, P.lf2); ellipse(x - 1, y - 1, rx - 1.5, ry - 1.5, P.lf1);
    px(x - 2, y - 3, P.lf0); px(x - 1, y - 3, P.lf0); px(x - 2, y - 2, P.lf0);
    line(x + 1, y - 2, x + 2, y + 1, P.lf3, 0.8); line(x - 3, y + 1, x - 1, y + 3, P.lf3, 0.8);          // 血管
    const pulse = 0.5 + 0.5 * Math.sin(t * (8 + 14 * p));
    if (pulse > 0.6) { px(x, y, P.lm0); px(x + 1, y + 1, P.lm1); }                         // 中で動く仔の影（苔の緑）
    if (p > 0.55) { line(x - 1, y - 4, x, y - 1, P.lf4); if (p > 0.8) { line(x, y - 1, x - 2, y + 2, P.lf4); line(x, y - 1, x + 2, y + 1, P.lf4); } }   // ひび
    if (o.hurt) ellRing(x, y, rx + 1, ry + 1, P.W);                                       // 叩かれた：縁だけ白く（中の絵は潰さない）
    for (let i = 0; i < 3; i++) px(o.x + (i - 1) * 4, o.y + 4, P.lf3, 0.7);                // 垂れた粘液
  }
  function blEggLandAir(t, o) { if (t < 0 || t > 0.35) return; for (let i = 0; i < 8; i++) { const a = hash(i, 1071) * TAU, r = 3 + 30 * t; px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r * 0.5 - 18 * t + 60 * t * t, i & 1 ? P.lf1 : P.lf3, 1 - t / 0.35); } }
  function blHatchAir(t, o) {
    if (t < 0 || t > 0.55) return;
    if (t < 0.06) plus(o.x, o.y - 3, P.W, 4);
    for (let i = 0; i < 12; i++) { const a = hash(i, 1081) * TAU, sp = 28 + 30 * hash(i, 1082), x = o.x + Math.cos(a) * sp * t, y = o.y - 3 + Math.sin(a) * sp * t * 0.6 - 50 * t + 170 * t * t;
      if (i % 3 === 0) { px(x, y, P.lf1, 1 - t / 0.55); px(x + 1, y, P.lf3, 1 - t / 0.55); px(x, y + 1, P.lf4, 1 - t / 0.55); } else px(x, y, i & 1 ? P.lf0 : P.lm1, 1 - t / 0.55); }
    dust(o.x, o.y, t, 3, 1083, 8, 0.5, [P.lf0, P.lf1, P.lf3], 0.9, 0.6);
  }
  /* ---------- 大岩（転がる物）。o.age＝転がり始めてからの秒、o.ang＝進む向き ---------- */
  function blBoulderGround(t, o) {
    const age = o.age || 0, cx = Math.cos(o.ang), cy = Math.sin(o.ang);
    leechShadow(o.x, o.y + 9, 14, 0.55);
    for (let k = 0; k < 5; k++) {                                                        // 後ろに残る土煙と水しぶき
      const b = (age - k * 0.045) % 0.225; if (age < k * 0.045) continue;
      const d = 10 + k * 9;
      dust(o.x - cx * d, o.y - cy * d + 8, b + k * 0.03, 2, 1091 + k, 6, 0.4, LEECH_DUST, 1.1, 0.7);
      px(o.x - cx * d - cy * 8, o.y - cy * d + cx * 8 + 6, P.lw0, 0.8); px(o.x - cx * d + cy * 8, o.y - cy * d - cx * 8 + 6, P.lw0, 0.8);
    }
  }
  function blBoulderAir(t, o) {
    const age = o.age || 0, rot = age * 11 * (Math.cos(o.ang) >= 0 ? 1 : -1), hop = Math.abs(Math.sin(age * 16)) * 1.5;
    leechRock(o.x, o.y - 2 - hop, 12.5, 1101, rot);
    for (let i = 0; i < 4; i++) { const a = rot + i * 1.57; px(o.x + Math.cos(a) * 6, o.y - 2 - hop + Math.sin(a) * 6, i & 1 ? P.ls4 : P.lm0); px(o.x + Math.cos(a) * 6 + 1, o.y - 2 - hop + Math.sin(a) * 6, i & 1 ? P.ls3 : P.lm1); }   // 回っているのが読める印
    for (let i = 0; i < 5; i++) { const b = (age * 3 + hash(i, 1102)) % 1; px(o.x - Math.cos(o.ang) * (12 + b * 10) + (hash(i, 1103) - 0.5) * 14, o.y + 6 - b * 14, i & 1 ? P.ls1 : P.ls3, 1 - b); }   // 跳ねる石くず
  }
  /* ---------- 大岩が砕ける ---------- */
  function blShatterGround(t, o) {
    if (t < 0 || t > 0.9) return;
    const R = o.R;
    if (t < 0.25) { const r = R * easeOut(clamp(t / 0.14)); for (let k = 0; k < 3; k++) ellRing(o.x, o.y + 2, r - k, (r - k) * 0.62, k === 0 ? (t < 0.05 ? P.W : P.ls0) : k === 1 ? P.ls1 : P.ls3, 1 - t / 0.25); }
    cracks(o.x, o.y + 2, t, 9, R * 0.9, 1111, 0.08, 0.85, P.ls0, P.ls4);
    for (let i = 0; i < 9; i++) { const a = i * TAU / 9 + hash(i, 1112) * 0.4; dust(o.x + Math.cos(a) * R * 0.7, o.y + 3 + Math.sin(a) * R * 0.45, t - 0.03, 2, 1113 + i, 9, 0.7, LEECH_DUST, 1.3, 0.8); }
  }
  function blShatterAir(t, o) {
    if (t < 0 || t > 0.7) return;
    if (t < 0.05) { disc(o.x, o.y - 2, 9, P.ls0); plus(o.x, o.y - 2, P.W, 9); }
    for (let i = 0; i < 20; i++) {
      const b = t - hash(i, 1121) * 0.03; if (b < 0 || b > 0.6) continue;
      const a = hash(i, 1122) * TAU, sp = 30 + 60 * hash(i, 1123), x = o.x + Math.cos(a) * sp * b, y = o.y - 2 + Math.sin(a) * sp * b * 0.6 - 80 * b + 200 * b * b;
      if (i % 3 === 0) leechRock(x, y, 2.4 - b * 2, 1124 + i, b * 18); else px(x, y, (i & 1) ? P.ls1 : P.ls3, 1 - b / 0.6);
    }
  }
  /* ---------- 砕けた礫（弾）。o.ang＝飛ぶ向き。t は流れ続ける時間（回る） ---------- */
  function blShardAir(t, o) {
    const cx = Math.cos(o.ang), cy = Math.sin(o.ang);
    for (let k = 1; k <= 3; k++) px(o.x - cx * k * 3, o.y - 3 - cy * k * 3, k === 1 ? P.ls2 : P.ls3, 0.8 - k * 0.2);
    leechShadow(o.x, o.y + 3, 3, 0.35);
    leechRock(o.x, o.y - 3, 2.6, 1131 + (o.seed | 0), t * 14);
  }

  /* ================= ヴェラ ================= */
  const isStone = o => o.kind === 'stone';
  /* 溜め（貫き）：弓を引く。形の無い矢が光で組み上がる／石の槍に礫が集まる */
  function bvChargeGround(t, o) {
    if (t < 0) return;
    if (isStone(o)) return rockChargeGround(t, o);
    const fr = Math.floor(t * 12);
    ellRing(o.x, o.y + 8, 9, 3, isStone(o) ? P.rk2 : ((fr & 1) ? P.vg2 : P.vg3), 0.7, 10, q12(t) * 2);
  }
  function bvChargeAir(t, o) {
    if (t < 0) return;
    if (isStone(o)) return rockChargeAir(t, o);
    const life = o.life || 0.7, p = clamp(t / life), [ux, uy] = dirv(o), nx = -uy, ny = ux, fr = Math.floor(t * 12);
    const bx = o.x + ux * 8, by = o.y - 2 + uy * 8, stone = isStone(o);
    for (let k = -6; k <= 6; k++) {                                                    // 弓
      const bend = (1 - (k / 6) * (k / 6)) * 3;
      px(bx + nx * k + ux * bend, by + ny * k + uy * bend, stone ? P.rk0 : P.vg2);
    }
    const nock = 2 + 6 * easeOut(p), kx = bx - ux * nock, ky = by - uy * nock;
    line(bx + nx * 6, by + ny * 6, kx, ky, stone ? P.rk2 : P.vg1); line(bx - nx * 6, by - ny * 6, kx, ky, stone ? P.rk2 : P.vg1);
    const len = 4 + 12 * p;                                                             // 組み上がる矢
    for (let s = 0; s < len; s++) px(kx + ux * s, ky + uy * s, stone ? (s > len - 3 ? P.rk0 : P.rk2) : (s > len - 3 ? P.W : P.vg0), stone ? 1 : 0.6 + 0.4 * p);
    for (let i = 0; i < 14; i++) {                                                     // 集まる光／礫
      const ph = (t * 1.8 + hash(i, 901)) % 1, r = 26 * (1 - ph), a = hash(i, 902) * TAU + ph;
      const x = kx + Math.cos(a) * r, y = ky + Math.sin(a) * r * 0.8, lv = (ph < 0.25 ? ph / 0.25 : 1) * (0.4 + 0.6 * p);
      if (stone) { px(x, y, P.rk2, lv); px(x + 1, y, P.rk3, lv); px(x, y - 1, P.rk0, lv); } else px(x, y, ph > 0.6 ? P.W : P.vg1, lv);
    }
    if (p > 0.78 && (fr & 1)) plus(kx + ux * len, ky + uy * len, P.W, 2);
  }

  /* 貫き：12マスの帯を一瞬で走る（空引き＝光の矢／礫＝石の槍と砂利） */
  function bvBeamGround(t, o) {
    if (isStone(o)) return boulderGround(t, o);
    const [ux, uy] = dirv(o), L = o.R, stone = isStone(o);
    for (let s = 12; s < L; s += 12) {
      const b = t - 0.1 * (s / L);
      dust(o.x + ux * s, o.y + uy * s + 4, b, stone ? 3 : 2, 910 + s, stone ? 8 : 5, 0.6, stone ? STONE_DUST : null, stone ? 1.3 : 0.9);
    }
  }
  function bvBeamAir(t, o) {
    if (isStone(o)) return boulderAir(t, o);
    if (t < 0 || t > 0.8) return;
    const [ux, uy] = dirv(o), nx = -uy, ny = ux, L = o.R, Wd = Math.max(4, o.wide || 10), stone = isStone(o), hs = L * easeOut(clamp(t / 0.1));
    const ox = o.x + ux * 6, oy = o.y - 2 + uy * 6;
    const core = stone ? P.rk0 : P.W, c1 = stone ? P.rk2 : P.vg0, c2 = stone ? P.rk3 : P.vg1, edge = stone ? P.vg2 : P.vg2;
    for (let s = 0; s <= hs; s++) {
      const as = t - 0.1 * (s / L); if (as > 0.5) continue;
      const lv = as < 0.12 ? 1 : 1 - (as - 0.12) / 0.38, x = ox + ux * s, y = oy + uy * s;
      const cw = as < 0.06 ? 2 : 1, bw = Math.round(Wd * (as < 0.1 ? 1 : 0.55));
      px(x, y, core, lv);
      for (let k = 1; k <= bw; k++) {                                                   // 白い芯から外へ、色も網掛けも薄く
        const f = k / bw, c = k <= cw ? c1 : k === bw ? edge : f < 0.45 ? c2 : stone ? P.rk3 : P.vg2;
        const l2 = k <= cw ? lv : lv * (k === bw ? 0.9 : 0.85 - 0.55 * f);
        if (k === bw && (s + Math.floor(t * 24)) % 3) continue;
        px(x + nx * k, y + ny * k, c, l2); px(x - nx * k, y - ny * k, c, l2);
      }
    }
    if (t < 0.12) {                                                                     // 矢じり
      const hx = ox + ux * hs, hy = oy + uy * hs;
      for (let j = 0; j < 7; j++) { const w = Math.round((7 - j) * 0.7); for (let k = -w; k <= w; k++) px(hx - ux * j + nx * k, hy - uy * j + ny * k, j < 2 ? P.W : stone ? P.rk0 : P.vg0); }
      plus(hx, hy, P.W, 2);
    }
    for (let q = 1; q <= 3; q++) {                                                     // 帯に直交する衝撃の輪
      const f = q / 4, b = t - 0.1 * f; if (b < 0 || b > 0.3) continue;
      const cx = ox + ux * L * f, cy = oy + uy * L * f, ra = 2 + b * 16, rb = Wd + 2 + b * 50, lv = 1 - b / 0.3;
      for (let i = 0; i < 40; i++) {
        const a = i * TAU / 40, u = Math.cos(a) * ra, v = Math.sin(a) * rb;
        px(cx + ux * u + nx * v, cy + uy * u + ny * v, b < 0.08 ? P.W : c2, lv);
      }
    }
    for (let i = 0; i < 20; i++) {                                                     // はがれる羽根／砂利
      const s = L * hash(i, 921), b = t - 0.1 * (s / L); if (b < 0 || b > 0.45) continue;
      const side = hash(i, 922) < 0.5 ? -1 : 1, off = 3 + b * (stone ? 20 : 40);
      const x = ox + ux * (s - b * 30) + nx * off * side, y = oy + uy * (s - b * 30) + ny * off * side + (stone ? 90 * b * b : 0);
      px(x, y, stone ? ((i & 1) ? P.rk2 : P.rk3) : ((i & 1) ? P.vg1 : P.vg0), 1 - b / 0.45);
      if (stone && (i % 3 === 0)) px(x + 1, y, P.rk0, 1 - b / 0.45);
    }
    if (t < 0.12) { plus(ox, oy, P.W, 5); ring(ox, oy, 3 + t * 80, c2, 1 - t / 0.12); }   // 放った瞬間
    const b = t - 0.1;                                                                  // 帯の終わり
    if (b >= 0) { const ex = ox + ux * L, ey = oy + uy * L; spark(ex, ey, b, stone ? RAMP.stone : RAMP.ghost, 930, 12, 1.3); if (b < 0.2) ring(ex, ey, 3 + b * 60, c2, 1 - b / 0.2); }
  }

  /* 散弾：弓を空へ鳴らし、全方位へ形の無い矢（礫）を撒く。1本ずつは bv_arrow */
  function bvReleaseAir(t, o) {
    if (isStone(o)) return rockBurstAir(t, o);
    if (t < 0 || t > 0.22) return;
    /* 弦が鳴る一瞬の光だけ。矢そのもの（向き・本数）は bv_arrow が1本ずつ描くので、ここで放射の線は引かない
       （以前は14本の線を固定の向きに引いていて、実際の矢の向き・本数とずれて崩れて見えた） */
    if (t < 0.1) { plus(o.x, o.y - 2, P.W, 6 - t * 30); disc(o.x, o.y - 2, 3 - t * 15, P.vg0); }
    ring(o.x, o.y - 2, 5 + t * 90, t < 0.1 ? P.W : P.vg1, 1);
  }
  function bvReleaseGround(t, o) { if (isStone(o)) rockBurstGround(t, o); }
  function bvArrowAir(t, o) {
    const a = o.ang, ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux, x = o.x, y = o.y, fr = Math.floor(t * 24);
    if (isStone(o)) {                                                                   // 礫：回りながら飛ぶ岩と砂の尾
      for (let k = 1; k <= 3; k++) px(x - ux * (3 + k * 3), y - uy * (3 + k * 3) + k, P.rk3, 0.7 - k * 0.18);
      rockBullet(x, y, a, 11, 3, fr >> 1, 1, 0.9);
      return;
    }
    /* 光の矢：矢じり・白い軸・羽根。
       ---------------------------------------------------------------
       以前はここを **向きに沿って1ドットずつ置いて** いた（for s=0..10 に P2(-s,0)、
       矢じりも P2(0,±1) / P2(-1,±2) のような決め打ち）。真横・真上なら
       1歩＝1ドットなので矢に見えるが、**斜めでは1歩が 0.71 ドット**しか進まず、
       丸めた先が重なったり飛んだりする。結果、軸は角と角で触れるだけの点線、
       矢じりと羽根は本体から離れた「×」と棒に散っていた。散弾（burst）は
       9〜14本を全方位へ撒くので、**画面に出る矢のほとんどが斜め＝ほとんどが
       崩れた形**で出ていた。報告「ヴェラの放射攻撃の矢の角度がおかしかった」はこれ。

       置き方を変える。線をなぞるのではなく、**矢の形を面として定義して、
       周りのドットが中に入るかどうかで塗る。** 前後を d、左右を s に取れば
       形の定義は向きに依存しないので、どの角度でも同じ矢になる。
       （軸に 0.7 の幅を持たせてあるのは、斜めで角と角しか触れない
         1ドット幅の階段にしないため。） */
    const HEAD = 2, TAIL = -11.6, RB = 14;
    // (d,s) 平面での線分までの距離。羽根のような「斜めの棒」を、向きに関係なく同じ形で出すため
    const segD = (px_, py_, ax, ay, bx_, by_) => {
      const vx = bx_ - ax, vy = by_ - ay, wx = px_ - ax, wy = py_ - ay;
      const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / (vx * vx + vy * vy)));
      return Math.hypot(wx - vx * t, wy - vy * t);
    };
    const bx = Math.round(x), by = Math.round(y);
    for (let j = -RB; j <= RB; j++) for (let i = -RB; i <= RB; i++) {
      const d = i * ux + j * uy, sp = i * nx + j * ny, as = Math.abs(sp);
      if (d > HEAD + 0.5 || d < TAIL - 0.5) continue;
      let c = 0;
      if (d <= 0.5 && d >= -10 && as <= 0.7) c = d > -5 ? P.W : P.vg1;          // 軸
      const hw = (HEAD - d) * 0.45;
      if (d <= HEAD && d >= -1.2 && as <= hw) c = d > -0.2 ? P.W : P.vg0;       // 矢じり（後ろへ広がる）
      // 羽根：後ろへ開く2本の線。左右対称なので |s| 側で1本ぶんだけ測る
      if (!c && segD(d, as, -8.8, 0.4, -11.4, 1.9) <= 0.45) c = P.vg2;
      if (c) px(bx + i, by + j, c);
    }
    if (fr & 1) px(Math.round(x + ux * -14), Math.round(y + uy * -14), P.vg2);   // ちらつく残り光（1点だけ）
  }

  /* 波動（礫の狩人）：輪が通った所から、地面を割って大きな岩の棘が突き出す。
     棘は床の決まった場所に生えて（輪と一緒に動かない）、少し残ってから崩れて沈む。
     当たり判定は輪（円のまま）。棘は輪の少し内側＝もう通った所にだけ立つので、見た目が判定より外へ出ない。 */
  const SPIKE_STEP = 16;                                                            // 棘の列の間隔（ドット）
  function waveSpikes(o, R, fn) {
    const out = [];
    for (let rs = SPIKE_STEP; rs <= R; rs += SPIKE_STEP) {
      const dr = R - rs; if (dr > 34) continue;                                     // 通ってから 34 ドットぶんで消える
      const n = Math.max(4, Math.floor(TAU * rs / 22)), off = hash(rs, 1181) * TAU;
      for (let i = 0; i < n; i++) {
        if (hash(i + rs, 1186) < 0.3) continue;                                        // 抜けがある方が岩らしい
        const a = off + i * TAU / n + (hash(i + rs, 1182) - 0.5) * 0.25, r = rs - hash(i + rs, 1183) * 4;
        const sx = o.x + Math.cos(a) * r, sy = o.y + Math.sin(a) * r;
        if (o.floor && !(o.floor(sx, sy) && o.floor(sx, sy - 12))) continue;             // 壁・奈落の上には生やさない
        out.push([o.x + Math.cos(a) * r, o.y + Math.sin(a) * r, dr, rs * 31 + i]);
      }
    }
    out.sort((p, q) => p[1] - q[1]).forEach(fn);
  }
  function spikeHeight(dr) {                                                         // 突き出す → 残る → 崩れて沈む（0..1）
    return dr < 3 ? easeOut(dr / 3) : dr < 18 ? 1 : 1 - (dr - 18) / 16;
  }
  function bvWaveGround(t, o) {
    const R = o.R, maxR = (o.life || 9) * TILE, fade = clamp(1 - Math.pow(R / maxR, 3));
    if (R <= 0 || fade <= 0) return;
    ring(o.x, o.y, R + 1, P.rk4, 0.8 * fade); ring(o.x, o.y, R + 2, P.rk3, 0.4 * fade);      // 割れていく床の線
    waveSpikes(o, R, ([x, y, dr, seed]) => {                                          // 棘の根元の割れ目と土煙
      if (dr < 20 && fade > 0.3) { line(x - 4, y + 1, x + 4, y + 2, P.rk4, 1); px(x - 3, y + 3, P.rk4, 1); px(x + 4, y - 1, P.rk4, 1); }   // 割れ目（網掛けにすると点線に見えるので塗り切る）
      if (dr > 16) dust(x, y, (dr - 16) / 60, 2, seed, 6, 0.4, STONE_DUST, 1, 0.6 * fade);
    });
    /* 棘は床の層に描く：キャラ（主人公・ボス）は必ず棘より手前に出る＝主人公が岩に隠れない */
    waveSpikes(o, R, ([x, y, dr, seed]) => {
      bigSpike(x, y, spikeHeight(dr) * (0.6 + 0.4 * fade), seed, 1);
    });
  }
  function bvWaveAir(t, o) {
    const R = o.R, maxR = (o.life || 9) * TILE, fade = clamp(1 - Math.pow(R / maxR, 3));
    if (R <= 0 || fade <= 0) return;
    waveSpikes(o, R, ([x, y, dr, seed]) => {
      const h = spikeHeight(dr) * (0.6 + 0.4 * fade) * 24;
      if (dr < 3) for (let k = 0; k < 3; k++) px(x + (hash(seed + k, 1185) - 0.5) * 12, y - 2 - dr * 4 - k * 2, P.rs3);   // 突き出る瞬間の石くず
      if (dr > 18 && dr < 30) for (let k = 0; k < 3; k++) { const b = (dr - 18) / 12; rock(x + (k - 1) * 4 + (k - 1) * b * 8, y - h * 0.6 - 10 * b + 30 * b * b, 1.5, k + seed, 1); }   // 崩れる
    });
  }

  /* 落石（礫の狩人・激昂）：ヴェラが床から岩を引き剥がして投げる。弧を描いて落ち、砕ける */
  function bvRockGround(t, o) {
    const L = o.life || 1, f = clamp((t - (L - 0.55)) / 0.55);
    if (f > 0) { disc(o.x, o.y, 2 + f * 8, P.rk4, 0.25 + 0.45 * f); if (f > 0.7) ring(o.x, o.y, 10 - f * 4, P.rk3, 0.6); }
  }
  function bvRockAir(t, o) {
    const L = o.life || 1, f = (t - (L - 0.55)) / 0.55; if (f < 0 || f > 1) return;
    const sx = o.cx != null ? o.cx : o.x - 60, sy = o.cy != null ? o.cy : o.y;
    const pos = g => [sx + (o.x - sx) * g, sy - 10 + (o.y + 4 - sy + 10) * g - 70 * 4 * g * (1 - g)];
    for (let k = 1; k <= 3; k++) { const g = f - k * 0.06; if (g < 0) continue; const [x, y] = pos(g); px(x, y, P.rk3, 0.8 - k * 0.2); px(x + 1, y + 1, P.rk4, 0.6 - k * 0.15); }
    const [x, y] = pos(f);
    const [xa, ya] = pos(Math.max(0, f - 0.04)), [xb, yb] = pos(Math.min(1, f + 0.04));
    rockBullet(x, y, Math.atan2(yb - ya, xb - xa), 15, 4.5, Math.floor(t * 12), 1, 1);   // 弧の向きに先を向ける
  }
  function bvRockHitGround(t, o) {
    if (t < 0 || t > 1.2) return;
    const R = o.R;
    if (t < 0.3) { const r = R * easeOut(clamp(t / 0.08)), lv = 1 - t / 0.3; ring(o.x, o.y, r, t < 0.06 ? P.rk0 : P.rk1, lv); ring(o.x, o.y, r - 2, P.rk3, 0.6 * lv); }
    if (t < 1.1) disc(o.x, o.y, R * 0.4, P.rk4, 0.45 * (1 - t / 1.1));               // くぼみ
    cracks(o.x, o.y, t, 8, R * 0.85, 970, 0.1, 1.1, P.rk3, P.rk3);
    for (let i = 0; i < 7; i++) {                                                     // 残る岩のかけら
      const a = hash(i, 974) * TAU, r = R * (0.3 + 0.5 * hash(i, 975)), b = t - 0.05; if (b < 0) continue;
      const lv = b < 0.7 ? 1 : 1 - (b - 0.7) / 0.4; if (lv <= 0) continue;
      rock(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r, 1.6 + hash(i, 976) * 1.4, i, lv, 0);
    }
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + hash(i, 971) * 0.3, rr = R * (0.6 + 0.3 * hash(i, 972)); dust(o.x + Math.cos(a) * rr, o.y + Math.sin(a) * rr, t - 0.03, 2, 973 + i, 7, 0.7, STONE_DUST, 1.1, 0.55); }
  }
  function bvRockHitAir(t, o) {
    if (t < 0 || t > 0.8) return;
    if (t < 0.08) { plus(o.x, o.y, P.rk0, 6); disc(o.x, o.y, 3, P.rk1); }
    for (let i = 0; i < 10; i++) {                                                     // 砕けて跳ぶ岩
      const b = t - 0.01; if (b > 0.65) continue;
      const a = hash(i, 981) * TAU, sp = 30 + hash(i, 982) * 45, x = o.x + Math.cos(a) * sp * b, y = o.y + Math.sin(a) * sp * b * 0.7 - 80 * b + 220 * b * b;
      rock(x, y, 1.2 + hash(i, 983) * 1.8, Math.floor(t * 12) + i, 1, 0);
    }
  }

  /* ================= 礫の狩人（第二形態）：岩を投げる ================= */
  /* ---------- 礫の岩（マット）----------
     面を平らに塗り分ける：明るい面 rk1・中 rk2・暗 rk3、面の境目の割れ目 rk4、輪郭 rk5。
     白や青白い照り返しは入れない（添付の参考のような、光らない石の質感）。
     光は左上から固定。 */
  const LX = -0.6, LY = -0.8;
  /* 輪郭線は引かない。明るさ5段（rk0〜rk4）の「段」で形を出す：
     面の向き（平らな面ごとの明暗）＋ 縁に向かう陰影（光の側の縁は一段明るく、影の側の縁は一段〜二段暗く）
     ＋ 下側の接地の暗がり。こうすると線が無くても輪郭が立ち、立体に見える。 */
  const TONE = [P.rk0, P.rk1, P.rk2, P.rk3, P.rk4];
  const toneAt = i => TONE[i < 0 ? 0 : i > 4 ? 4 : i];
  const faceIdx = (nx, ny, bias = 0) => { const l = nx * LX + ny * LY + bias; return l > 0.3 ? 1 : l > -0.25 ? 2 : 3; };
  const faceTone = (nx, ny, bias = 0) => TONE[faceIdx(nx, ny, bias)];
  /* 縁の陰影：e は中心0→縁1、s は光への向き（-1..1） */
  const rimShade = (e, s) => e < 0.55 ? 0 : s > 0.5 ? -1 : s < -0.7 ? 2 : s < -0.3 ? 1 : 0;
  /* 岩の塊：参考の描き方で作ったスプライト（大・中・小 × 4種）。rot で種類を替える＝転がって見える */
  function rock(cx, cy, r, rot, lv = 1) {
    if (r < 1.2) { px(cx, cy, P.rs2, lv); return; }
    const set = r >= 4.5 ? ROCK_SPR.chunk_l : r >= 2.6 ? ROCK_SPR.chunk_m : ROCK_SPR.chunk_s;
    drawRockSpr(set[(rot & 3) % set.length], cx, cy, lv, false, 0, (rot & 3) === 0);   // 転がる間に4コマに1コマ、結晶の面が光る
  }
  /* 岩の弾丸：16方向のスプライト。光はどの向きでも左上から（向きを回しても影が回らない） */
  function rockBullet(cx, cy, ang, len, wid, spin = 0, lv = 1) {
    if (len < 7) return rock(cx, cy, Math.max(1.5, wid), spin, lv);
    const set = len >= 16 ? ROCK_SPR.bullet_big : ROCK_SPR.bullet_small;
    const k = Math.round(norm(ang) / (TAU / 16)) % 16;
    drawRockSpr(set[k], cx, cy, lv, false, 0, len < 16 && k % 3 === 0);   // 大岩は地の岩のまま。小さい礫は向き3つに1つが結晶（飛んでいる間は向きが変わらないので色もちらつかない）
  }

  /* 大きな岩の棘（波動）：高さ 18・24・30 のスプライト。frac（0..1）ぶんだけ上から見せる＝地面から生えてくる／沈む途中 */
  function bigSpike(x, y, frac, seed, lv = 1) {
    if (frac <= 0.05) return;
    const H = 16 + hash(seed, 1184) * 14, cls = H < 21 ? 0 : H < 27 ? 3 : 6;
    const spr = ROCK_SPR.spike[cls + (seed % 3)], hw = Math.round(spr[0].length / 2);
    for (let dx = -hw + 1; dx <= hw; dx++) px(x + dx, y + 1, P.rk4, lv);               // 床に落ちる影（根元の幅だけ・塗り切る）
    drawRockSpr(spr, x, y, lv, true, Math.max(1, Math.round(spr.length * Math.min(1, frac))));
  }
  /* 溜め：床から岩が浮き上がって周りを回り、前に構えた大岩へ寄り集まる */
  function rockChargeGround(t, o) {
    for (let k = 0; k < 6; k++) {                                                     // 岩が抜けた床の穴と土煙
      const b = t - k * 0.1; if (b < 0) continue;
      const a = hash(k, 1001) * TAU, r = 12 + hash(k, 1002) * 10, x = o.x + Math.cos(a) * r, y = o.y + 6 + Math.sin(a) * r * 0.5;
      disc(x, y, 2, P.rk5, 0.6); dust(x, y, b, 2, 1003 + k, 4, 0.4, STONE_DUST, 0.8, 0.6);
    }
  }
  function rockChargeAir(t, o) {
    const life = o.life || 0.7, p = clamp(t / life), [ux, uy] = dirv(o);
    const hx = o.x + ux * 10, hy = o.y - 6 + uy * 10;                                    // 構えた大岩の位置
    for (let k = 0; k < 6; k++) {
      const b = t - k * 0.1; if (b < 0) continue;
      const a0 = hash(k, 1001) * TAU, r0 = 12 + hash(k, 1002) * 10;
      const sx = o.x + Math.cos(a0) * r0, sy = o.y + 6 + Math.sin(a0) * r0 * 0.5;
      const rise = clamp(b / 0.25), orbit = a0 + b * 5, gather = clamp((p - 0.55) / 0.45);
      let x = sx + Math.cos(orbit) * 3 * rise, y = sy - 14 * easeOut(rise);
      x += (hx - x) * gather; y += (hy - y) * gather;
      if (gather < 1) rock(x, y, 1.6 + hash(k, 1004) * 1.2, Math.floor(t * 8) + k, 1, 0.6);
    }
    const g = clamp((p - 0.45) / 0.55);
    if (g > 0) rockBullet(hx, hy, o.ang, 6 + 18 * g, 1.5 + 5.5 * g, Math.floor(t * 6), 1, 1);
    if (p > 0.8 && (Math.floor(t * 12) & 1)) plus(hx - 3, hy - 4, P.rk1, 1);
  }
  /* 貫き：大岩を投げる。回りながら帯をまっすぐ飛び、道の床を削り、小岩が後を追い、終わりで砕ける */
  const BOULDER_T = 0.2;
  function boulderGround(t, o) {
    const [ux, uy] = dirv(o), nx = -uy, ny = ux, L = o.R, Wd = Math.max(4, o.wide || 10);
    for (let s = 10; s < L; s += 3) {                                                 // 削れた床（帯の中だけ）
      const b = t - BOULDER_T * (s / L); if (b < 0 || b > 1.0) continue;
      const lv = b < 0.5 ? 0.8 : 0.8 * (1 - (b - 0.5) / 0.5), j = (hash(s, 1011) - 0.5) * Wd * 0.6;
      px(o.x + ux * s + nx * j, o.y + 4 + uy * s + ny * j, P.rk4, lv); px(o.x + ux * s + nx * (j + 1), o.y + 4 + uy * s + ny * (j + 1), P.rk5, lv * 0.7);
    }
    for (let s = 14; s < L; s += 14) dust(o.x + ux * s, o.y + 6 + uy * s, t - BOULDER_T * (s / L), 3, 1012 + s, 7, 0.6, STONE_DUST, 1.2, 0.55);
    const b = t - BOULDER_T;                                                          // 終わりで砕けた跡
    if (b >= 0) bvRockHitGround(b, { x: o.x + ux * L, y: o.y + uy * L, R: Wd + 6 });
  }
  function boulderAir(t, o) {
    if (t < 0 || t > 1.0) return;
    const [ux, uy] = dirv(o), nx = -uy, ny = ux, L = o.R, Wd = Math.max(4, o.wide || 10), f = clamp(t / BOULDER_T);
    const x0 = o.x + ux * 10, y0 = o.y - 6 + uy * 10;
    if (t < 0.1) ring(x0, y0, 4 + t * 90, P.rk3, 1 - t / 0.1);                           // 放った瞬間（光らせない）
    if (f < 1) {
      const d = L * f, x = x0 + ux * d, y = y0 + uy * d + 6 * f;                      // 大岩（少し沈みながら飛ぶ）
      for (let k = 1; k <= 5; k++) {                                                  // 速さの筋
        const bx = x - ux * k * 5, by = y - uy * k * 5;
        px(bx + nx * 5, by + ny * 5, P.rk3, 0.8 - k * 0.14); px(bx - nx * 5, by - ny * 5, P.rk3, 0.8 - k * 0.14); px(bx, by + 6, P.rk3, 0.6 - k * 0.1);
      }
      rockBullet(x, y, o.ang, 26, 8, Math.floor(t * 30), 1, 1);
    }
    for (let i = 0; i < 6; i++) {                                                     // 後を追う小岩（帯の幅の中）
      const g = clamp((t - 0.03 - i * 0.02) / BOULDER_T); if (g <= 0 || g >= 1) continue;
      const j = (hash(i, 1021) - 0.5) * Wd * 1.4, d = L * g;
      rockBullet(x0 + ux * d + nx * j, y0 + uy * d + ny * j + 6 * g, o.ang, 8 + hash(i, 1022) * 4, 2 + hash(i, 1023) * 1.2, Math.floor(t * 24) + i, 1, 0.5);
    }
    const b = t - BOULDER_T;
    if (b >= 0) bvRockHitAir(b, { x: x0 + ux * L, y: y0 + uy * L + 6 });
  }
  /* 散弾：足元の岩盤を砕いて全方位へ投げる。1個ずつは bv_arrow（kind:'stone'）の岩 */
  function rockBurstGround(t, o) {
    if (t < 0 || t > 0.9) return;
    if (t < 0.18) ring(o.x, o.y + 4, 6 + t * 90, P.rk2, 1);
    cracks(o.x, o.y + 4, t, 8, 14, 1031, 0.08, 0.9, P.rk3, P.rk3);
    dust(o.x, o.y + 6, t, 5, 1032, 12, 0.45, [P.rk0, P.rk1, P.rk2], 1, 0.45);          // 薄く・明るめ（暗い網掛けが四角く残らない）
  }
  function rockBurstAir(t, o) {
    if (t < 0 || t > 0.42) return;
    if (t < 0.08) { plus(o.x, o.y, P.vc1, 5); disc(o.x, o.y, 3, P.rk1); }             // 砕けた瞬間は結晶の青緑が光る
    /* 割れて舞う岩片。薄くして消すと網掛けが四角い点の格子に見えるので、薄めずに小さくなって落ちて消える */
    for (let i = 0; i < 10; i++) {
      const a = hash(i, 1033) * TAU, sp = 20 + hash(i, 1034) * 30, end = 0.26 + hash(i, 1036) * 0.16;
      if (t > end) continue;
      const sz = (1.2 + hash(i, 1035)) * (1 - 0.6 * t / end);
      rock(o.x + Math.cos(a) * sp * t, o.y + Math.sin(a) * sp * t * 0.7 - 50 * t + 150 * t * t, sz, i + Math.floor(t * 12), 1);
    }
  }

  /* ---------- 見本シーン用：予兆（本編の赤い図形の代わりにドットで） ---------- */
  function teleFill(test, x0, y0, x1, y1, p) {
    for (let y = Math.floor(y0); y <= y1; y++) for (let x = Math.floor(x0); x <= x1; x++) {
      const k = test(x, y); if (!k) continue;
      if (k === 2) px(x, y, P.wr0, 0.6 + 0.4 * p); else px(x, y, P.wr1, k > 1 ? 0.45 + 0.3 * p : 0.18 + 0.3 * p);
    }
  }
  function teleCircle(cx, cy, R, p) {
    teleFill((x, y) => { const d = Math.hypot(x - cx, y - cy); return d > R ? 0 : d > R - 1.2 || Math.abs(d - R * p) < 0.7 ? 2 : 1; }, cx - R, cy - R, cx + R, cy + R, p);
  }
  function teleFan(cx, cy, R, a, h, p) {
    teleFill((x, y) => { const d = Math.hypot(x - cx, y - cy), da = Math.abs(norm(Math.atan2(y - cy, x - cx) - a + Math.PI) - Math.PI); if (d > R || da > h) return 0;
      return d > R - 1.2 || da > h - 1.2 / Math.max(d, 1) || Math.abs(d - R * p) < 0.7 ? 2 : 1; }, cx - R, cy - R, cx + R, cy + R, p);
  }
  function teleBand(cx, cy, a, L, Wd, p) {
    const ux = Math.cos(a), uy = Math.sin(a);
    teleFill((x, y) => { const s = (x - cx) * ux + (y - cy) * uy, w = Math.abs(-(x - cx) * uy + (y - cy) * ux); if (s < 0 || s > L || w > Wd) return 0;
      return w > Wd - 1.2 || s > L - 1.2 ? 2 : s < L * p ? 1.5 : 1; }, cx - L - Wd, cy - L - Wd, cx + L + Wd, cy + L + Wd, p);
  }

  /* ============================================================
     技の一覧（見本シーンの配置・段取り・当たりの時刻）
     ============================================================ */
  const T16 = v => Math.round(v * TILE);
  // 当たりの時刻を返す小道具。戻り値は [{t, k:押し返し, z:打ち上げ, src:[x,y]}]
  const H = {
    ring(times, dur, a0Off, sweepSign) {
      return (o, e) => {
        const [bx, by] = body(o), d = Math.hypot(e[0] - bx, (e[1] - 6 - by) / 0.78);
        if (d > o.R + 8) return [];
        const ae = Math.atan2((e[1] - 6 - by) / 0.78, e[0] - bx), k = clamp(norm((ae - (o.ang + a0Off)) * sweepSign) / TAU);
        return times.map(t0 => ({ t: t0 + 0.45 * dur * (1 - Math.sqrt(1 - k)), k: 2 }));
      };
    },
    cone(times, extra = 0.04, k = 1.5) {
      return (o, e) => {
        const d = Math.hypot(e[0] - o.x, e[1] - o.y), a = Math.abs(((Math.atan2(e[1] - o.y, e[0] - o.x) - o.ang + Math.PI * 3) % TAU) - Math.PI);
        return d <= o.R + 8 && a <= 1.1 ? times.map(t0 => ({ t: t0 + extra, k })) : [];
      };
    },
    line(times, T, lin, wide = 8, k = 1.5) {
      return (o, e) => {
        const [ux, uy] = dirv(o), s = (e[0] - o.x) * ux + (e[1] - o.y) * uy, off = Math.abs(-(e[0] - o.x) * uy + (e[1] - o.y) * ux);
        if (s < 0 || s > o.R + 6 || off > wide) return [];
        const f = clamp(s / o.R), dt = lin ? T * f : T * (1 - Math.sqrt(1 - f));
        return times.map(t0 => ({ t: t0 + dt, k }));
      };
    }
  };

  const MAGIC = { collapse: 'arcane', stflame: 'fire', sticicle: 'frost', stbolt: 'shock', mcheal: 'heal', mcshield: 'holy',
                  u_blaze: 'fire', u_ruin: 'arcane', u_ward: 'heal', u_aegis: 'aegis', u_rally: 'heal', u_bloom: 'leaf',
                  a_field: 'fire', a_bulwark: 'aegis', a_grace: 'heal', a_sanct: 'holy', s_revive: 'holy' };
  /* 通常攻撃の見本：振り＋当たり（近接）／放つ＋飛ぶ＋当たり（弓・杖） */
  function nMelee(kind, caster, label, rTiles, enemies) {
    return { group: 'normal', label, who: '通常攻撃（' + kind + '）', caster, kind, castAt: 0.25, span: 0.3, loop: 0.95, charge: 0.08, recover: [0.2, 0.35], pose: 'melee', swings: [0],
      cx: 50, cy: 66, ang: 0, R: T16(rTiles), enemies,
      hits: (o, e) => Math.hypot(e[0] - o.x, e[1] - o.y) <= o.R + 12 ? [{ t: kind === 'dagger' ? 0.04 : 0.06, k: 1.5 }].concat(kind === 'dagger' ? [{ t: 0.11, k: 1 }] : []) : [],
      ground: swingGround,
      air(t, o) { swingAir(t, o); (o.targets || []).forEach((e, i) => { for (const h of this.hits(o, e)) hitAir(t - h.t, { x: e[0], y: e[1] - 6, elem: o.elem, seed: i }); }); } };
  }
  const SHOT_TRAVEL = 0.22;
  function nShot(kind, shot, caster, label, enemies, elems, note) {
    const gap = elems.length > 1 ? 0.28 : 0;
    const d = { group: 'normal', label, who: note || '通常攻撃（' + kind + '）', caster, kind, castAt: 0.3, span: 0.3, loop: 0.7 + gap * elems.length + 0.5, charge: 0.1, recover: [0.25 + gap * elems.length, 0.4 + gap * elems.length],
      pose: kind === 'magicbolt' ? 'thrust' : 'melee', swings: elems.map((_, i) => i * gap), cx: 26, cy: 70, ang: 0, R: T16(6), enemies, ramp: 'arcane', rimCol: P.ar1,
      hits: (o, e, i) => [{ t: i * gap + SHOT_TRAVEL, k: 1 }],
      ground() {},
      air(t, o) {
        const [bx, by] = body(o);
        (o.targets || []).forEach((e, i) => {
          const tt = t - i * gap, elem = elems[i] || elems[0], ang = Math.atan2(e[1] - 6 - by, e[0] - bx);
          swingAir(tt, { ...o, ang, elem });
          if (tt >= 0 && tt < SHOT_TRAVEL) { const f = tt / SHOT_TRAVEL; shotAirN(tt, { x: bx + (e[0] - bx) * f, y: by + (e[1] - 6 - by) * f, ang, kind: shot, elem }); }
          hitAir(tt - SHOT_TRAVEL, { x: e[0], y: e[1] - 6, elem, seed: i });
        });
      } };
    return d;
  }
  /* 支える大技の見本：本人＋仲間2人 */
  function uSupport(label, id, ramp, rimCol, ground, air, who, group = 'ult', caster = 'warrior') {
    return { group, label, who: (group === 'ult' ? '大技・' : '') + who, caster, ramp, rimCol, castAt: 0.5, span: 1.4, loop: 2.4, charge: 0.35, recover: [0.6, 1.0], pose: caster === 'priest' ? 'high' : 'melee', swings: [0],
      cx: 80, cy: 62, ang: 0, R: T16(2.6), enemies: [], allies: [['hunter', 46, 78], ['mage', 116, 80]], hits: () => [], ground, air };
  }

  /* ボスの見本：本体は中心基準で大きく描き、狙われる側（主人公）を置く。t<0 が溜め（予兆） */
  function bossScene(d) {
    return Object.assign({ group: 'boss', boss: true, castAt: d.charge + 0.15, span: 1, recover: [0.6, 1.0], ang: 0, enemies: [], hits: () => [] }, d);
  }
  function burstTele(o, p) {                                   // 散弾の予兆（本編と同じ放射の線）
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8; line(o.x + Math.cos(a) * 12, o.y + Math.sin(a) * 12, o.x + Math.cos(a) * (12 + 35 * p), o.y + Math.sin(a) * (12 + 35 * p), P.wr0, 0.5 + 0.5 * p); }
    bvChargeAir(p * 0.5, { ...o, life: 0.5 });
  }
  function burstArrows(t, o, n) {
    for (let i = 0; i < n; i++) { const a = i / n * TAU + hash(i, 999) * 0.25, d = 10 + t * 90; if (d > 110) continue; bvArrowAir(t, { x: o.x + Math.cos(a) * d, y: o.y - 2 + Math.sin(a) * d, ang: a, kind: o.kind }); }
  }

  /* ---------- 僧侶の「祈り」（全体回復） ----------
     2026-11-20 ユーザー指定「僧侶の回復スキルにサークルが出るだけなので、サークルはなくして全体回復のエフェクトをつけて。
     僧侶から発動したことも分かるように」。
     pr_cast：僧侶の頭上に光の十字が灯り、光が真上へ昇る（ここから出たと分かる印）。
     pr_mend：僧侶の頭上から光の玉が山なりに飛んで、仲間（と主人公・僧侶自身）に届くと、
              胸で小さく光り、体から光の筋と十字が立ち昇る。o.trav＝飛ぶ秒数、o.self＝僧侶自身。
     半透明（ディザ）にはせず、形が細る・小さくなることで消す。 */
  const PR_HEAD = 17;                 // 足もとから頭上の印までの高さ（ドット）
  function prCross(x, y, L, core) {
    for (let i = -L; i <= L; i++) {
      const a = Math.abs(i), c = a === 0 ? P.W : a <= (core ? 2 : 1) ? P.hl0 : a < L ? P.hl1 : P.hl2;
      px(x + i, y, c); px(x, y + i, c);
    }
  }
  function prCastAir(t, o) {
    const hx = o.x, hy = o.y - PR_HEAD;
    // 光の柱：頭上の印から真上へ伸び、根元から細って抜ける（0.02〜0.42）
    if (t >= 0.02 && t < 0.42) {
      const g = easeOut(clamp((t - 0.02) / 0.16)), H = Math.round(10 + 34 * g);
      const fade = t < 0.24 ? 0 : (t - 0.24) / 0.18;                 // 根元から抜ける割合
      const y0 = hy - 3 - Math.round(H * fade), y1 = hy - 3 - H;
      const half = t < 0.24 ? 1 : 0;
      for (let y = y0; y >= y1; y--) {
        const top = (y0 - y) / Math.max(1, y0 - y1);
        px(hx, y, top > 0.85 ? P.hl0 : P.W);
        if (half && top < 0.7) { px(hx - 1, y, P.hl0); px(hx + 1, y, P.hl0); }
        if (half && top < 0.35 && (y & 1)) { px(hx - 2, y, P.hl1); px(hx + 2, y, P.hl1); }
      }
    }
    // 頭上の十字（印）。灯る瞬間は大きく白く、そのあと縮んで消える（0〜0.6）
    if (t < 0.6) {
      if (t < 0.05) { prCross(hx, hy, 6, true); for (let k = 1; k <= 3; k++) { px(hx - k, hy - k, P.hl0); px(hx + k, hy - k, P.hl0); px(hx - k, hy + k, P.hl0); px(hx + k, hy + k, P.hl0); } }
      else { const L = Math.max(1, Math.round(4 - 3 * clamp((t - 0.3) / 0.3))); prCross(hx, hy, L, L >= 3); }
    }
    // 足もとから僧侶の体に沿って昇る粒（0〜0.7）。小さくなって消える
    for (let i = 0; i < 7; i++) {
      const b = t - hash(i, 911) * 0.25; if (b < 0 || b > 0.45) continue;
      const q = b / 0.45, xx = o.x + (hash(i, 912) - 0.5) * 14, yy = o.y - 2 - q * 22;
      const c = q < 0.4 ? P.W : q < 0.75 ? P.hl0 : P.hl1;
      if (q < 0.5) { px(xx, yy, c); px(xx + 1, yy, c); px(xx, yy + 1, c); px(xx + 1, yy + 1, c); } else px(xx, yy, c);
    }
  }
  function prMendAir(t, o) {
    const trav = o.self ? 0 : (o.trav || 0.25), bx = o.x, by = o.y - 7;
    // 飛ぶ光の玉（僧侶の頭上 → 胸）
    if (!o.self && o.cx != null && t < trav) {
      const sx = o.cx, sy = o.cy - PR_HEAD, H = 10 + Math.hypot(bx - sx, by - sy) * 0.18;
      const pos = g => [sx + (bx - sx) * g, sy + (by - sy) * g - H * 4 * g * (1 - g)];
      const g = t / trav;
      for (let k = 5; k >= 1; k--) {                                   // 尾
        const gk = g - k * 0.07; if (gk < 0) continue;
        const [x, y] = pos(gk); px(x, y, k <= 1 ? P.hl0 : k <= 3 ? P.hl1 : P.hl2);
      }
      const [x, y] = pos(g);
      px(x - 1, y, P.hl0); px(x + 1, y, P.hl0); px(x, y - 1, P.hl0); px(x, y + 1, P.hl0); px(x, y, P.W);
      px(x - 1, y - 1, P.hl1, 1); px(x + 1, y + 1, P.hl1);
      return;
    }
    const b = t - trav;
    if (b > 0.85) return;
    // 届いた瞬間の光（胸で）
    if (b < 0.1) {
      const L = b < 0.04 ? 5 : 3;
      prCross(bx, by, L, b < 0.04);
      if (b < 0.06) for (let k = 2; k <= 3; k++) { px(bx - k, by - k, P.hl0); px(bx + k, by - k, P.hl0); px(bx - k, by + k, P.hl0); px(bx + k, by + k, P.hl0); }
    }
    // 体から立ち昇る光の筋（3本。下から上へ走り、短くなって消える）
    for (let i = 0; i < 3; i++) {
      const c0 = b - 0.03 - i * 0.07; if (c0 < 0 || c0 > 0.45) continue;
      const q = c0 / 0.45, x = bx + (i - 1) * 5 + (i === 1 ? 0 : (hash(i, 921) - 0.5) * 2);
      const head = o.y - 1 - q * 26, len = Math.round(9 * (1 - q) + 1);
      for (let k = 0; k < len; k++) px(x, head + k, k === 0 ? P.W : k < len * 0.5 ? P.hl0 : P.hl1);
    }
    // 十字が浮かんで小さくなって消える
    for (let i = 0; i < 3; i++) {
      const c0 = b - 0.08 - i * 0.12; if (c0 < 0 || c0 > 0.6) continue;
      const q = c0 / 0.6, x = bx + [-4, 4, 0][i], y = by - 3 - q * 16;
      if (q < 0.55) healCross(x, y, q < 0.25 ? P.hl0 : P.hl1); else px(x, y, P.hl1);
    }
    // 粒
    for (let i = 0; i < 6; i++) {
      const c0 = b - hash(i, 931) * 0.3; if (c0 < 0 || c0 > 0.5) continue;
      const q = c0 / 0.5, x = bx + (hash(i, 932) - 0.5) * 12 + Math.sin(q * 6 + i) * 1.5, y = o.y - 2 - q * 20;
      px(x, y, q < 0.5 ? P.hl0 : P.hl1);
    }
  }


  /* ---------- 施しのマレット（30F）のワープ ----------
     2026-11-22 ユーザー指定「マレットがワープする時のエフェクトを作って」。
     mw_out（元の場所）：足もとに赤い溜りが広がり、衣がそこへ沈む（沈む絵は cave-look）。縁から波紋としぶき、
                         沈みきった瞬間に真ん中で泡が弾け、瓶の橙が一瞬光って消える。溜りは縮んで乾く。
     mw_in（行き先）：沈んでいるあいだに溜りが広がって泡立ち（ここに来る予告）、底から橙の光が上がり、
                      o.at 秒から o.rise 秒かけて衣が浮かび上がる。体から滴が落ちて跳ね、溜りは縮んで消える。
     半透明は使わず、大きさと形で消す。 */
  function mwPool(x, y, R, k, lip) {
    const rx = R * k, ry = rx * 0.42; if (rx < 1) return;
    const ix = Math.ceil(rx), iy = Math.ceil(ry);
    for (let dy = -iy; dy <= iy; dy++) for (let dx = -ix; dx <= ix; dx++) {
      const d = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry); if (d > 1) continue;
      let c = d > 0.74 ? P.mw2 : P.mw3;
      if (d < 0.3 && lip) c = P.mw4;                                   // 沈んだ所はいちばん深い
      if (dy < 0 && dx < 0 && d > 0.42 && d < 0.6 && dx < -rx * 0.25) c = P.mw1;   // 左上のてかり
      px(x + dx, y + dy, c);
    }
    if (rx > 6) { px(x - rx * 0.5, y - ry * 0.45, P.mw0); px(x - rx * 0.5 + 1, y - ry * 0.45, P.mw1); }
  }
  function mwRing(x, y, rx, c, clipR) {
    if (rx < 1) return; const ry = rx * 0.42, n = Math.ceil(rx * 4);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, X = x + Math.cos(a) * rx, Y = y + Math.sin(a) * ry;
      if (clipR && ((X - x) * (X - x)) / (clipR * clipR) + ((Y - y) * (Y - y)) / (clipR * clipR * 0.1764) > 1) continue;
      px(X, Y, c);
    }
  }
  function mwDrop(x, y, q, big) {                                     // 滴：はじめ2×2、あとで1ドット
    const c = q < 0.5 ? P.mw1 : P.mw2;
    if (big && q < 0.6) { px(x, y, P.mw0); px(x + 1, y, c); px(x, y + 1, c); px(x + 1, y + 1, P.mw2); } else px(x, y, c);
  }
  function mwSplash(x, y, t, seed, n, R, t0, t1, up) {               // 溜りの縁（または真ん中）から跳ねる滴
    for (let i = 0; i < n; i++) {
      const b0 = t0 + hash(i, seed) * (t1 - t0), b = t - b0; if (b < 0) continue;
      const a = hash(i, seed + 1) * TAU, rr = up ? hash(i, seed + 4) * 0.3 : 0.75 + hash(i, seed + 4) * 0.25;
      const sx = x + Math.cos(a) * R * rr, sy = y + Math.sin(a) * R * rr * 0.42;
      const vy = (up ? 70 : 42) + hash(i, seed + 2) * 30, vx = Math.cos(a) * (8 + hash(i, seed + 3) * 16), G = 300;
      const h = vy * b - 0.5 * G * b * b; if (h < 0) continue;            // 落ちたら消える
      const life = (2 * vy) / G; mwDrop(sx + vx * b, sy - h, b / life, hash(i, seed + 5) < 0.5);
    }
  }
  function mwOutGround(t, o) {
    const out = o.out || 0.42, R = o.R;
    const k = t < 0.1 ? 0.85 * easeOut(t / 0.1) : t < out ? 0.85 + 0.15 * ((t - 0.1) / (out - 0.1)) : t < out + 0.15 ? 1 : 1 - clamp((t - out - 0.15) / 0.4);
    if (k <= 0) return;
    mwPool(o.x, o.y, R, k, t > out * 0.5 && t < out + 0.3);
    for (let i = 0; i < 3; i++) {                                    // 衣が沈むと縁へ寄せる波紋
      const b = t - i * 0.13; if (b < 0 || b > 0.32 || t > out + 0.1) continue;
      mwRing(o.x, o.y, R * k * (0.35 + 0.6 * (b / 0.32)), b < 0.16 ? P.mw1 : P.mw2, R * k);
    }
    const g = t - out;                                               // 沈みきった：真ん中で泡が弾ける
    if (g >= 0 && g < 0.22) { const r = 2 + 9 * easeOut(g / 0.22); mwRing(o.x, o.y, r, g < 0.1 ? P.mw0 : P.mw1); if (g < 0.12) mwRing(o.x, o.y, r * 0.55, P.mw1); }
    if (t > out - 0.12 && t < out + 0.1) {                           // 瓶の橙が沈んでいく
      const q = (t - out + 0.12) / 0.22;
      if (q < 0.5) { px(o.x, o.y - 1, P.fi1); px(o.x + 1, o.y - 1, P.fi2); px(o.x, o.y, P.fi2); px(o.x + 1, o.y, P.fi3); } else px(o.x, o.y, P.fi2);
    }
  }
  function mwOutAir(t, o) {
    const out = o.out || 0.42;
    mwSplash(o.x, o.y, t, 951, 9, o.R, 0.02, out, false);
    mwSplash(o.x, o.y, t, 961, 6, o.R, out, out + 0.04, true);
  }
  function mwInGround(t, o) {
    const at = o.at || 0.27, rise = o.rise || 0.5, R = o.R;
    const k = t < at ? easeOut(t / at) : t < at + rise ? 1 : 1 - clamp((t - at - rise) / 0.45);
    if (k <= 0) return;
    mwPool(o.x, o.y, R, k, t < at + rise * 0.5);
    for (let i = 0; i < 7; i++) {                                    // 泡：浮いてきて、ふくらんで弾ける
      const b0 = hash(i, 971) * (at + rise * 0.4), b = t - b0; if (b < 0 || b > 0.16) continue;
      const a = hash(i, 972) * TAU, rr = Math.sqrt(hash(i, 973)) * 0.7 * R * k;
      const bx = o.x + Math.cos(a) * rr, by = o.y + Math.sin(a) * rr * 0.42;
      if (b < 0.11) { const r = 1 + 2.2 * (b / 0.11); mwRing(bx, by - r * 0.4, r, P.mw1); px(bx - 1, by - r * 0.9, P.mw0); }
      else { px(bx - 2, by, P.mw1); px(bx + 2, by, P.mw1); px(bx, by - 2, P.mw0); }
    }
    if (t > at - 0.18 && t < at + 0.08) {                           // 底から瓶の橙が上がってくる
      const q = (t - at + 0.18) / 0.26, s = q < 0.35 ? 1 : q < 0.7 ? 2 : 3;
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) px(o.x - (s >> 1) + dx, o.y - (s >> 1) + dy, dx === 0 && dy === 0 && s > 1 ? P.fi0 : s > 2 ? P.fi1 : P.fi2);
    }
    for (let i = 0; i < 2; i++) {                                    // 浮かぶときに外へ押し出す波紋
      const b = t - at - i * 0.16; if (b < 0 || b > 0.3) continue;
      mwRing(o.x, o.y, R * (0.5 + 0.55 * (b / 0.3)), b < 0.15 ? P.mw1 : P.mw2);
    }
  }
  function mwInAir(t, o) {
    const at = o.at || 0.27, rise = o.rise || 0.5, R = o.R;
    mwSplash(o.x, o.y, t, 981, 7, R, at, at + 0.06, true);             // 浮かび始めのしぶき
    for (let i = 0; i < 9; i++) {                                    // 体から垂れて落ちる滴
      const b0 = at + 0.06 + hash(i, 991) * (rise + 0.15), b = t - b0; if (b < 0) continue;
      const sx = o.x + (hash(i, 992) - 0.5) * R * 1.5, top = o.y - 8 - hash(i, 993) * 30 * (1 - (b0 - at) / (rise + 0.3));
      const y = top + 0.5 * 320 * b * b, land = o.y + (hash(i, 994) - 0.5) * R * 0.3;
      if (y < land) { px(sx, y, P.mw1); if (b > 0.05) px(sx, y - 1, P.mw2); }
      else if (b < Math.sqrt(2 * (land - top) / 320) + 0.08) { px(sx - 1, land, P.mw1); px(sx + 1, land, P.mw1); px(sx, land - 1, P.mw0); }
    }
  }


  /* ============================================================
     武器技 lv4・lv5 と、並びを変えた技（2026-12-02 ユーザー指定）
     「lvが高い=強い技ではない」ので、絵も派手さで段を上げない。技の役割（退く・止める・付ける・呼ぶ）が読めることを優先。
     o = {x,y: 足元, ang: 向き, R: 届く距離(ドット), life, tx,ty: 狙い(あれば)}。体の中心は足元から 6 ドット上。
     見本（SCENE_MODE）では術者が動いても o.x は動かないので、動く技は自分で進んだ分を足す。
     ============================================================ */
  const GHOST = [P.W, P.fl0, P.fl1];                  // 残像の刃（青白い）
  const FIRE3 = [P.fi0, P.fi2, P.fi4];
  const FROST3 = [P.W, P.fr1, P.fr3];
  const HOLY3 = [P.W, P.ho1, P.ho2];

  /* ---------- 剣 lv3 残像剣：術者から残像が走り、映っている敵を一斉に斬る ---------- */
  function zanzoHit(x, y, b, ang, seed) {
    if (b < 0 || b > 0.4) return;
    // 斬る直前：残像の輪郭が寄ってくる（点線の三日月）
    if (b < 0.06) { for (let k = -3; k <= 3; k++) px(x - Math.cos(ang) * (10 - b * 120) + k * Math.sin(ang), y - 6 - Math.sin(ang) * (10 - b * 120) + k, (k & 1) ? P.fl0 : P.fl1); return; }
    const bb = b - 0.06;
    slash(x, y - 6, 12, ang - 1.15, ang + 1.0, 2, 0.78, GHOST, bb, 0.2, seed);
    slash(x, y - 6, 11, ang + 1.3, ang - 0.9, 2, 0.78, GHOST, bb - 0.05, 0.2, seed + 1);
    spark(x, y - 6, bb - 0.02, RAMP.steel, seed + 2, 6, 0.9);
  }
  function swzanzoGround(t, o) {
    if (t >= 0 && t < 0.4) lightPool(o.x, o.y, 22, 0.35 * (1 - t / 0.4), 'steel');
  }
  function swzanzoAir(t, o) {
    if (t < 0) return;
    const [bx, by] = body(o);
    // 刃を掲げた一瞬のきらめき → 残像が四方へ散る線
    if (t < 0.1) { plus(bx + 4, by - 8, P.W, t < 0.05 ? 3 : 2); px(bx + 4, by - 8, P.ac0); }
    if (t < 0.32) for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10 + 0.3, p = clamp((t - 0.04) / 0.26), r0 = 4 + p * 30, r1 = r0 + 6 * (1 - p);
      if (p <= 0) continue;
      line(bx + Math.cos(a) * r0, by + Math.sin(a) * r0 * 0.7, bx + Math.cos(a) * r1, by + Math.sin(a) * r1 * 0.7, (i & 1) ? P.fl0 : P.fr0, 1 - p * 0.5);
    }
    // 見本：映っている敵を順に斬る（実機は敵ごとの swzanzo_hit）
    if (SCENE_MODE && o.targets) o.targets.forEach((e, i) => zanzoHit(e[0], e[1], t - 0.14 - i * 0.04, Math.atan2(e[1] - o.y, e[0] - o.x), 610 + i * 3));
  }
  function swzanzoHitAir(t, o) { zanzoHit(o.x, o.y, t, o.ang, 610); }

  /* ---------- 剣 lv4 残影：前を薙いで、後ろへ跳ぶ。跳んだ跡に残像の筋 ---------- */
  const ZANEI_BACK = 42;                             // 跳ぶ距離（ドット）。実機の 2.6 マス
  function swzaneiGround(t, o) {
    const [ux, uy] = dirv(o);
    dust(o.x, o.y, t - 0.08, 5, 620, 8, 0.4);
    dust(o.x - ux * ZANEI_BACK, o.y - uy * ZANEI_BACK, t - 0.22, 4, 621, 7, 0.35);
  }
  function swzaneiAir(t, o) {
    const [bx, by] = body(o), [ux, uy] = dirv(o);
    slash(bx + ux * 3, by + uy * 3, o.R * 0.7, o.ang - 1.05, o.ang + 1.05, 4, 0.78, STEEL, t, 0.2, 622);
    // 退いた道筋：術者の影が3枚、間を空けて残る（点の輪郭）
    if (t >= 0.08 && t < 0.5) {
      const p = clamp((t - 0.08) / 0.14), fade = t < 0.3 ? 1 : 1 - (t - 0.3) / 0.2;
      for (let k = 1; k <= 3; k++) {
        const f = k / 4; if (f > p) continue;
        const gx = bx - ux * ZANEI_BACK * f, gy = by - uy * ZANEI_BACK * f;
        for (let j = -5; j <= 5; j += 2) px(gx + (j & 2 ? 2 : -2), gy + j, k === 3 ? P.fr0 : P.fl0, fade);
        px(gx, gy - 7, P.fl1, fade);
      }
      speedLines(bx, by, bx - ux * ZANEI_BACK, by - uy * ZANEI_BACK, t - 0.08, 0.2, 5, 623, GHOST);
    }
  }

  /* ---------- 大剣 lv4 ベアクラッシュ：肩から前へ押し出す力の壁。足元に土煙 ---------- */
  const BEAR_T = 0.9;
  function bearOff(o, t) { if (!SCENE_MODE) return [0, 0]; const [ux, uy] = dirv(o), d = o.R * clamp(t / BEAR_T); return [ux * d, uy * d]; }
  function gtbearGround(t, o) {
    if (t < 0) return;
    const [dx, dy] = bearOff(o, t), [ux, uy] = dirv(o);
    for (let k = 0; k < 6; k++) { const t0 = k * 0.15; dust(o.x + dx - ux * 4 + (k & 1 ? -3 : 3), o.y + dy - uy * 4, t - t0, 3, 630 + k, 5, 0.35); }
    if (t < BEAR_T) lightPool(o.x + dx + ux * 10, o.y + dy + uy * 10, 14, 0.3, 'holy');
  }
  function gtbearAir(t, o) {
    if (t < 0 || t > BEAR_T + 0.25) return;
    const [dx, dy] = bearOff(o, t), [bx, by] = body(o), [ux, uy] = dirv(o), nx = -uy, ny = ux;
    const cx = bx + dx + ux * 9, cy = by + dy + uy * 9, fr = Math.floor(t * 12), lv = t < BEAR_T ? 1 : 1 - (t - BEAR_T) / 0.25;
    // 前に張り出す弧（押す面）。1コマおきに少し膨らむ
    const r = 12 + (fr & 1);
    for (let k = -10; k <= 10; k++) {
      const a = k / 10 * 1.1, x = cx + ux * Math.cos(a) * 4 + nx * Math.sin(a) * r, y = cy + uy * Math.cos(a) * 4 + ny * Math.sin(a) * r * 0.9;
      px(x, y, Math.abs(k) < 4 ? P.W : Math.abs(k) < 8 ? P.ho1 : P.ho2, lv);
      px(x - ux, y - uy, Math.abs(k) < 6 ? P.ho1 : P.ho2, lv);
      px(x - ux * 2, y - uy * 2, P.ho3, lv * 0.6);
    }
    speedLines(cx - ux * 20, cy - uy * 20, cx, cy, (t % 0.3), 0.3, 3, 632 + Math.floor(t / 0.3), [P.ho1, P.ho2, P.ho0]);
    // 無敵の縁取り（体の輪郭の金の点）
    if (t < BEAR_T) for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + fr * 0.4; px(bx + dx + Math.cos(a) * 7, by + dy + Math.sin(a) * 9, (i + fr) & 1 ? P.ho0 : P.ho2); }
    // 押しのけた瞬間の火花
    if (SCENE_MODE && o.targets) o.targets.forEach((e, i) => {
      const s = (e[0] - o.x) * ux + (e[1] - o.y) * uy; if (s < 0 || s > o.R + 8) return;
      spark(e[0], e[1] - 6, t - BEAR_T * clamp((s - 9) / o.R), RAMP.holy, 640 + i, 7, 1);
    });
  }
  function gtbearHits(o, e) {
    const [ux, uy] = dirv(o), s = (e[0] - o.x) * ux + (e[1] - o.y) * uy, off = Math.abs(-(e[0] - o.x) * uy + (e[1] - o.y) * ux);
    if (s < 0 || s > o.R + 10 || off > 12) return [];
    const t = BEAR_T * clamp((s - 9) / o.R);
    return [{ t, k: 6 }, { t: t + 0.25, k: 4 }];
  }

  /* ---------- 大剣 lv5 ガードブレイク：重い振り下ろし → 当たった敵の頭に割れた盾 ---------- */
  const CRACKED_SHIELD = ['.aaaaa.', 'abbcbba', 'abbcbba', 'abcbbba', '.abcba.', '..aca..', '...a...'];
  function crackedShield(x, y, lv, col) {
    CRACKED_SHIELD.forEach((row, yy) => [...row].forEach((ch, xx) => { if (ch !== '.') px(x - 3 + xx, y - 3 + yy, ch === 'a' ? P.st2 : ch === 'c' ? P.fi3 : col, lv); }));
  }
  function gtguardGround(t, o) {
    const [ux, uy] = dirv(o), x = o.x + ux * 18, y = o.y + uy * 18;
    cracks(x, y, t - 0.12, 6, 11, 650, 0.08, 0.8, P.W, P.ho2);
    dust(x, y, t - 0.12, 6, 651, 10, 0.45);
    groundRing(x, y, t - 0.12, 20, 0.3, RAMP.holy, 0.45);
  }
  function gtguardAir(t, o) {
    const [bx, by] = body(o), [ux, uy] = dirv(o), x = o.x + ux * 18, y = o.y + uy * 18, sg = ux >= 0 ? 1 : -1;
    slash(bx + sg * 3, by - 4, 16, -Math.PI / 2 - sg * 0.6, Math.atan2(y - 3 - by, x - bx), 8, 0.9, [P.W, P.fr1, P.fl0], t, 0.16, 652);
    spark(x, y - 3, t - 0.12, RAMP.holy, 653, 10, 1.4);
    // 見本：当たった敵の頭の上に割れた盾（実機は gtguard_mark）
    if (SCENE_MODE && o.targets && t > 0.2) o.targets.forEach((e, i) => {
      const d = Math.hypot(e[0] - o.x, e[1] - o.y), a = Math.abs(((Math.atan2(e[1] - o.y, e[0] - o.x) - o.ang + Math.PI * 3) % TAU) - Math.PI);
      if (d <= o.R + 8 && a <= 1.1) crackedShield(e[0], e[1] - 22 - ((Math.floor(t * 4) & 1)), 1, P.ho1);
    });
  }
  /* 頭の上の印（ガードブレイク：割れた盾、アームブレイク：折れた剣）。o.life＝残り秒。消える前の2秒は点滅 */
  const BROKEN_BLADE = ['....a', '...ab', '..ab.', '.c...', 'ac...', 'aa...'];
  function markBlink(o) { return !(o.life < 2 && (Math.floor(o.life * 6) & 1)); }
  function gtguardMarkAir(t, o) { if (!markBlink(o)) return; crackedShield(o.x, o.y - 6 - (Math.floor(t * 2) & 1), 1, P.ho1); }
  function mcarmMarkAir(t, o) {
    if (!markBlink(o)) return;
    const y0 = o.y - 8 - (Math.floor(t * 2) & 1);
    BROKEN_BLADE.forEach((row, yy) => [...row].forEach((ch, xx) => { if (ch !== '.') px(o.x - 2 + xx, y0 + yy, ch === 'a' ? P.st2 : ch === 'c' ? P.fi3 : P.fr0); }));
    px(o.x + 2, y0 + 3, P.fi3); px(o.x + 3, y0 + 4, P.fi4);          // 下向きの小さな矢印（攻撃ダウン）
  }

  /* ---------- 短剣 lv4 剣の雨：投げ上げたきらめき → 狙った辺りへ短剣が刺さる ---------- */
  const DGRAIN_N = 10, DGRAIN_EVERY = 0.06, DGRAIN_FALL = 0.32;
  function dgrainBlades(o) {
    const out = [], cx = o.tx != null ? o.tx : o.x + Math.cos(o.ang) * 40, cy = o.ty != null ? o.ty : o.y + Math.sin(o.ang) * 30;
    for (let i = 0; i < DGRAIN_N; i++) { const a = hash(i, 660) * TAU, r = Math.sqrt(hash(i, 661)) * 26; out.push([0.12 + i * DGRAIN_EVERY, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.75]); }
    return out;
  }
  function dgrainFall(x, y, p, lv = 1) {       // p: 0 → 1 で落ちきる
    if (p < 0) { if (p > -0.4) { const r = 3 - p * 4; ellRing(x, y, r, r * 0.45, P.fl1, 0.6); } return; }
    const h = (1 - p) * 40;
    drawDagger(x, y - h - 4, Math.PI / 2, lv);
    if (p > 0.2) line(x, y - h - 12, x, y - h - 8, P.fl1, 0.5);
    ellRing(x, y, 2 + 3 * (1 - p), (2 + 3 * (1 - p)) * 0.45, P.fl0, 0.7);
  }
  function dgrainHit(x, y, b) {
    if (b < 0 || b > 0.6) return;
    if (b < 0.35) { drawDagger(x, y - 4, Math.PI / 2, b < 0.25 ? 1 : 1 - (b - 0.25) / 0.1); }   // 刺さった短剣
    spark(x, y - 3, b, RAMP.steel, 662, 5, 0.8);
    dust(x, y, b, 3, 663, 5, 0.35);
  }
  function dgrainGround(t, o) {
    if (!SCENE_MODE) return;
    for (const [t0, x, y] of (o._blades || (o._blades = dgrainBlades(o)))) { const b = t - t0 - DGRAIN_FALL; if (b >= 0) dust(x, y, b, 3, 663, 5, 0.35); }
  }
  function dgrainAir(t, o) {
    const [bx, by] = body(o);
    // 投げ上げ：手元から上へ3本の光の筋
    if (t >= 0 && t < 0.3) for (let k = 0; k < 3; k++) { const p = clamp((t - k * 0.04) / 0.18); if (p <= 0) continue; const x = bx + (k - 1) * 3, y = by - 4 - p * 30; line(x, y, x, y + 5, P.W, 1 - p * 0.5); px(x, y - 1, P.ac0); }
    if (!SCENE_MODE) return;
    for (const [t0, x, y] of (o._blades || (o._blades = dgrainBlades(o)))) {
      const p = (t - t0) / DGRAIN_FALL;
      if (p < 1) dgrainFall(x, y, p); else dgrainHit(x, y, t - t0 - DGRAIN_FALL);
    }
  }
  function dgrainBladeAir(t, o) { dgrainFall(o.x, o.y, o.fall == null ? 0 : o.fall); }
  function dgrainHitAir(t, o) { dgrainHit(o.x, o.y, t); }

  /* ---------- 短剣 lv5 ショットダガー：短剣が手元を3回まわる → 10秒間、頭の上に短剣の印 ---------- */
  function dgshotGround() {}
  function dgshotAir(t, o) {
    if (t < 0 || t > 0.8) return;
    const [bx, by] = body(o), p = t / 0.8;
    for (let k = 0; k < 3; k++) {
      const a = t * 14 + k * TAU / 3, r = 9 - p * 4;
      drawDagger(bx + Math.cos(a) * r, by + Math.sin(a) * r * 0.6, a + Math.PI / 2, 1 - Math.max(0, p - 0.7) / 0.3);
    }
    if (t < 0.08) plus(bx, by, P.W, 2);
  }
  function dgshotOnAir(t, o) {
    if (t > o.life) return;
    const [bx, by] = body(o), lv = o.life - t < 1.5 && (Math.floor(t * 6) & 1) ? 0.5 : 1;
    const a = Math.PI * 0.25 + Math.sin(t * 3) * 0.15;
    drawDagger(bx, by - 13 - (Math.floor(t * 3) & 1), a, lv);
  }

  /* ---------- 斧 lv4 フレアエッジ：炎の薙ぎ → 武器に炎が灯る ---------- */
  function axflareGround(t, o) {
    const [ux, uy] = dirv(o);
    if (t >= 0 && t < 0.5) lightPool(o.x + ux * 14, o.y + uy * 14, 22, 0.45 * (1 - t / 0.5), 'fire');
    for (let i = 0; i < 6; i++) {                               // 地面に残る火の舌
      const a = o.ang + (i / 5 - 0.5) * 1.6, r = o.R * (0.55 + 0.3 * hash(i, 670)), b = t - 0.08 - i * 0.02;
      if (b < 0 || b > 0.7) continue;
      const x = o.x + Math.cos(a) * r, y = o.y + Math.sin(a) * r * 0.8, h = Math.round(5 * (1 - b / 0.7)) + ((Math.floor(t * 12) + i) & 1);
      for (let k = 0; k < h; k++) px(x, y - k, k === 0 ? P.fi3 : k < h - 1 ? P.fi2 : P.fi1);
    }
  }
  function axflareAir(t, o) {
    const [bx, by] = body(o), [ux, uy] = dirv(o);
    slash(bx + ux * 2, by + uy * 2, o.R * 0.75, o.ang - 1.0, o.ang + 1.0, 6, 0.78, FIRE3, t, 0.22, 671);
    if (t >= 0.05 && t < 0.6) for (let i = 0; i < 9; i++) {      // 火の粉
      const a = o.ang + (hash(i, 672) - 0.5) * 2, sp = 40 + hash(i, 673) * 40, b = t - 0.05;
      px(bx + Math.cos(a) * sp * b, by + Math.sin(a) * sp * b * 0.7 - 30 * b * b * 4, rampAt(RAMP.fire, b / 0.55));
    }
    if (t > 0.3) enchantAt(bx, by, t - 0.3, 'fire', 1);
  }
  /* 武器に灯る属性（フレアエッジ：炎、稲妻・サンダーショット：雷）。手元のあたりで揺れる */
  function enchantAt(bx, by, t, elem, lv) {
    const fr = Math.floor(t * 12), hx = bx + 5, hy = by - 2;
    if (elem === 'fire') {
      for (let k = 0; k < 3; k++) { const x = hx + (k - 1), h = 2 + ((fr + k) % 3); for (let j = 0; j < h; j++) px(x, hy - j, j === 0 ? P.fi3 : j < h - 1 ? P.fi2 : P.fi1, lv); }
      if (fr % 4 === 0) px(hx + ((fr >> 2) & 1 ? 2 : -2), hy - 6, P.fi1, lv);
    } else if (elem === 'shock') {
      const j = (fr & 1) ? 1 : -1;
      line(hx - 2, hy - 4, hx, hy - 2 + j, P.sh1, lv); line(hx, hy - 2 + j, hx + 2, hy, P.sh0, lv);
      if (fr % 3 === 0) { px(hx + 3, hy - 5, P.W, lv); px(hx - 3, hy + 1, P.sh2, lv); }
    } else {
      plus(hx, hy - 2, P.fr1, 1, lv);
    }
  }
  function artEnchantAir(t, o) {
    if (t > o.life) return;
    const [bx, by] = body(o), lv = o.life - t < 1.5 && (Math.floor(t * 6) & 1) ? 0.5 : 1;
    enchantAt(bx, by, t, o.elem, lv);
  }

  /* ---------- 斧 lv5 巨人狩り：上から叩き割る一撃。狙った1体の頭上に大きな三日月 ---------- */
  function giantAt(o) { const [ux, uy] = dirv(o); return o.tx != null ? [o.tx, o.ty] : [o.x + ux * 20, o.y + uy * 20]; }
  function axgiantGround(t, o) {
    const [x, y] = giantAt(o), b = t - 0.14;
    cracks(x, y, b, 7, 13, 680, 0.1, 0.9, P.W, P.fl1);
    groundRing(x, y, b, 24, 0.32, RAMP.steel, 0.4);
    dust(x, y, b, 8, 681, 12, 0.5);
    if (b >= 0 && b < 0.2) lightPool(x, y, 22, b < 0.06 ? 0.8 : 0.3, 'steel');
  }
  function axgiantAir(t, o) {
    const [x, y] = giantAt(o), [bx, by] = body(o);
    // 振りかぶり：術者の上に斧のきらめき
    if (t >= 0 && t < 0.12) { plus(bx, by - 12 - t * 40, P.W, 2); }
    // 狙いの真上から、太い一筋が振り下ろされる（先が下りきったら根元から細って消える）
    const b0 = t - 0.06;
    if (b0 >= 0 && b0 < 0.3) {
      const top = y - 46, head = top + (y - 6 - top) * easeOut(clamp(b0 / 0.08)), tail = b0 < 0.1 ? top : top + (y - 6 - top) * clamp((b0 - 0.1) / 0.2);
      for (let yy = Math.round(tail); yy <= head; yy++) {
        const w = yy > head - 6 ? 1 : 2;
        px(x, yy, P.W); for (let k = 1; k <= w; k++) { px(x - k, yy, k === 1 ? P.fr0 : P.fl0); px(x + k, yy, k === 1 ? P.fr0 : P.fl0); }
      }
    }
    if (t >= 0.14 && t < 0.2) { plus(x, y - 6, P.W, 4); disc(x, y - 6, 2, P.W); }
    spark(x, y - 6, t - 0.14, RAMP.steel, 683, 12, 1.6);
  }

  /* ---------- 槍 lv4 稲妻：離れた1体へ空から雷 → 槍先に雷が灯る ---------- */
  function thunderAt(o) { return o.tx != null ? [o.tx, o.ty] : [o.x + Math.cos(o.ang) * o.R * 0.8, o.y + Math.sin(o.ang) * o.R * 0.6]; }
  function spthunderGround(t, o) {
    const [x, y] = thunderAt(o), b = t - 0.12;
    if (b >= 0 && b < 0.25) lightPool(x, y, 24, b < 0.06 ? 0.95 : 0.4, 'shock');
    cracks(x, y, b, 5, 9, 690, 0.08, 0.7, P.W, P.sh2);
  }
  function spthunderAir(t, o) {
    const [x, y] = thunderAt(o), [bx, by] = body(o), b = t - 0.12, topY = o.skyY != null ? o.skyY : 0;
    // 槍を掲げた先の予兆
    if (t >= 0 && t < 0.12 && (Math.floor(t * 24) & 1)) { plus(bx + 3, by - 12, P.sh0, 2); }
    if (b >= -0.06 && b < 0) { if ((Math.floor(t * 24) & 1)) ellRing(x, y, 6, 3, P.sh1, 1); }
    if (b >= 0 && b < 0.2) {
      const seed = 691, phase = Math.floor(b * 24) & 1, core = b < 0.05 ? P.W : b < 0.1 ? P.sh0 : P.sh1;
      boltPath(x, y - 2, topY, seed, phase, (a, c, d, e) => { line(a - 1, c, d - 1, e, P.sh2, 0.7); line(a + 1, c, d + 1, e, P.sh2, 0.7); });
      boltPath(x, y - 2, topY, seed, phase, (a, c, d, e) => line(a, c, d, e, core));
    }
    if (b >= 0 && b < 0.08) { plus(x, y - 3, P.W, 3); disc(x, y - 3, 1, P.W); }
    if (b >= 0 && b < 0.35) for (let k = 0; k < 8; k++) {
      const va = k * TAU / 8 + 0.2, sp = 50 + hash(k, 692) * 30;
      px(x + Math.cos(va) * sp * b, y - 3 + Math.sin(va) * sp * b * 0.7 + 60 * b * b, rampAt(RAMP.shock, b / 0.35));
    }
    if (t > 0.35) enchantAt(bx, by, t - 0.35, 'shock', 1);
  }

  /* ---------- 槍 lv5 無双三段：短い突きを3回。そのあいだ体に金の縁取り（無敵） ---------- */
  const MUSOU = [0, 0.22, 0.44];
  function thrust(bx, by, ux, uy, L, t, seed) {
    if (t < 0 || t > 0.22) return;
    const nx = -uy, ny = ux, ext = L * easeOut(clamp(q24(t) / 0.06)), cut = t < 0.08 ? 0 : clamp((t - 0.08) / 0.12) * L;
    for (let s = Math.round(cut); s <= ext; s++) { px(bx + ux * s, by + uy * s, P.W); if (t < 0.1 && s < L * 0.7) { px(bx + ux * s + nx, by + uy * s + ny, P.fr0); px(bx + ux * s - nx, by + uy * s - ny, P.fl0); } }
    if (ext > cut) plus(bx + ux * ext, by + uy * ext, P.W, t < 0.06 ? 2 : 1);
    speedLines(bx, by + 2, bx + ux * L, by + uy * L + 2, t, 0.12, 2, seed, [P.fl0, P.fl1, P.fl0]);
  }
  function spmusouGround(t, o) { const [ux, uy] = dirv(o); MUSOU.forEach((d, i) => dust(o.x - ux * 3, o.y - uy * 3, t - d, 3, 700 + i, 5, 0.3)); }
  function spmusouAir(t, o) {
    const [bx, by] = body(o), [ux, uy] = dirv(o), nx = -uy, ny = ux;
    MUSOU.forEach((d, i) => { const off = [0, -3, 3][i]; thrust(bx + nx * off, by + ny * off, ux, uy, o.R, t - d, 701 + i); });
    if (t >= 0 && t < 0.66 + 0.15) {                                // 無敵の縁取り
      const fr = Math.floor(t * 12);
      for (let i = 0; i < 10; i++) { const a = i * TAU / 10 + fr * 0.5; if ((i + fr) % 3 === 0) continue; px(bx + Math.cos(a) * 6, by + Math.sin(a) * 9, (i & 1) ? P.ho0 : P.ho1); }
    }
  }

  /* ---------- 弓 lv4 サンダーショット：雷の矢を3本 → 弓に雷が灯る ---------- */
  const THUNDER3 = [0, 0.16, 0.32];
  function thunderShot(t, x0, y0, ang, L, seed) {
    if (t < 0 || t > SHOT_T + 0.3) return;
    const ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux, p = clamp(t / SHOT_T), d = L * p;
    if (p < 1) {
      drawArrow(x0 + ux * d, y0 + uy * d, ang);
      for (let s = 0; s < Math.min(d, 26); s += 3) { const j = ((Math.floor(s / 3) + Math.floor(t * 24)) & 1) ? 1 : -1; px(x0 + ux * (d - 8 - s) + nx * j, y0 + uy * (d - 8 - s) + ny * j, s < 9 ? P.sh0 : P.sh2); }
    } else {
      const b = t - SHOT_T, x = x0 + ux * L, y = y0 + uy * L;
      if (b < 0.06) { plus(x, y, P.W, 2); px(x, y, P.sh1); }
      for (let k = 0; k < 4; k++) { const a = k * TAU / 4 + hash(k, seed) * 0.8, r = 3 + b * 40; if (b < 0.16) line(x, y, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.7, (k & 1) ? P.sh1 : P.sh0, 1 - b / 0.16); }
    }
  }
  function bwthunderGround(t, o) {}
  function bwthunderAir(t, o) {
    const [bx, by] = body(o), tg = o.targets;
    if (t >= -0.1 && t < 0.1 && (Math.floor(t * 24) & 1)) plus(bx + Math.cos(o.ang) * 5, by, P.sh0, 1);
    if (SCENE_MODE) THUNDER3.forEach((d, i) => {
      let ang = o.ang, L = o.R * 0.7;
      if (tg && tg.length) { const e = tg[0]; ang = Math.atan2(e[1] - 6 - by, e[0] - bx); L = Math.hypot(e[0] - bx, e[1] - 6 - by); }
      thunderShot(t - d, bx, by, ang, L, 710 + i);
    });
    if (t > 0.5) enchantAt(bx, by, t - 0.5, 'shock', 1);
  }
  function bwthunderShotAir(t, o) { const [bx, by] = body(o); thunderShot(t, bx, by, o.ang, o.R, 715); }

  /* ---------- 弓 lv5 フロストノヴァ：扇に広がる冷気の波と、刺さる氷の欠片 ---------- */
  function bwnovaGround(t, o) {
    const half = (o.arc || 0.7), p = clamp((t - 0.04) / 0.3);
    if (t < 0 || t > 1.1) return;
    // 走った跡の霜（扇の中に点々と残る）
    for (let i = 0; i < 26; i++) {
      const a = o.ang + (hash(i, 720) * 2 - 1) * half, r = o.R * Math.sqrt(hash(i, 721));
      if (r > o.R * p + 2) continue;
      const lv = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.4;
      px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r * 0.85, (i % 3) ? P.fr1 : P.W, lv);
    }
    if (t < 0.4) lightPool(o.x + Math.cos(o.ang) * o.R * 0.5, o.y + Math.sin(o.ang) * o.R * 0.4, o.R * 0.5, 0.4 * (1 - t / 0.4), 'frost');
  }
  function bwnovaAir(t, o) {
    if (t < 0 || t > 0.9) return;
    const [bx, by] = body(o), half = (o.arc || 0.7), p = easeOut(clamp((t - 0.04) / 0.3));
    // 冷気の前線：扇の縁に沿ってぎざぎざの線
    if (t < 0.45) {
      const r = 6 + (o.R - 6) * p, lv = t < 0.3 ? 1 : 1 - (t - 0.3) / 0.15;
      for (let k = -12; k <= 12; k++) {
        const a = o.ang + k / 12 * half, j = ((k + Math.floor(t * 24)) & 1) ? 2 : 0;
        const x = bx + Math.cos(a) * (r + j), y = by + Math.sin(a) * (r + j) * 0.85;
        px(x, y, j ? P.W : P.fr1, lv); px(x - Math.cos(a) * 2, y - Math.sin(a) * 2, P.fr2, lv * 0.7);
      }
    }
    // 氷の欠片が前へ飛ぶ
    for (let i = 0; i < 10; i++) {
      const a = o.ang + (hash(i, 722) * 2 - 1) * half * 0.9, b = t - 0.03 - hash(i, 723) * 0.1;
      if (b < 0 || b > 0.4) continue;
      const r = 6 + (o.R - 4) * easeOut(b / 0.4), x = bx + Math.cos(a) * r, y = by + Math.sin(a) * r * 0.85;
      px(x, y, P.W); px(x - Math.cos(a), y - Math.sin(a), P.fr1); px(x - Math.cos(a) * 2, y - Math.sin(a) * 2, P.fr3, 0.7);
    }
    if (t < 0.08) { plus(bx + Math.cos(o.ang) * 5, by, P.W, 2); }
  }

  /* ---------- 戦鎚 lv1 アームブレイク：腕を狙って打つ → 頭の上に折れた剣 ---------- */
  function mcarmGround(t, o) { smashGround(t, o, 1); }
  function mcarmAir(t, o) {
    smashAir(t, o, 1);
    if (SCENE_MODE && o.targets && t > 0.2) o.targets.forEach((e, i) => {
      const [x, y] = smashPoint(o, 1);
      if (Math.hypot(e[0] - x, e[1] - y) < 18) mcarmMarkAir(t, { x: e[0], y: e[1] - 14, life: 9 });
    });
  }

  /* ---------- 戦鎚 lv4 地ならし：振り上げて足元を叩き、間合いの1.5倍まで地面が波打つ ---------- */
  function mcquakeGround(t, o) {
    const b = t - 0.14;
    groundRing(o.x, o.y, b, o.R, 0.4, RAMP.dust, 0.5);
    groundRing(o.x, o.y, b - 0.08, o.R * 0.75, 0.36, RAMP.holy, 0.5);
    cracks(o.x, o.y, b, 8, o.R * 0.6, 730, 0.1, 0.9, P.W, P.ho2);
    for (let i = 0; i < 12; i++) {                               // 押し出される石
      const a = i * TAU / 12 + 0.2, bb = b - 0.02 - (i & 1) * 0.04; if (bb < 0 || bb > 0.5) continue;
      const r = o.R * (0.5 + 0.5 * easeOut(bb / 0.5)), h = Math.max(0, 7 * Math.sin(bb / 0.5 * Math.PI));
      px(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r * 0.5 - h, (i % 3) ? P.du0 : P.st0);
    }
    if (b >= 0 && b < 0.3) lightPool(o.x, o.y, o.R * 0.8, b < 0.08 ? 0.7 : 0.3, 'holy');
  }
  function mcquakeAir(t, o) {
    const [bx, by] = body(o);
    if (t >= 0 && t < 0.14) { const p = t / 0.14; plus(bx, by - 12 + p * 12, P.W, 2); }      // 振り下ろす鎚のきらめき
    spark(o.x, o.y - 2, t - 0.14, RAMP.holy, 731, 12, 1.4);
  }

  /* ---------- 戦鎚 lv5 ぶちかまし：目の前の1体を打ち、壁まで飛ばす ---------- */
  function slamAt(o) { const [ux, uy] = dirv(o); return o.tx != null ? [o.tx, o.ty] : [o.x + ux * 18, o.y + uy * 18]; }
  const SLAM_FLY = 0.35;
  function mcslamGround(t, o) {
    const [x, y] = slamAt(o);
    dust(x, y, t - 0.1, 5, 740, 8, 0.4);
    if (SCENE_MODE) { const [ux, uy] = dirv(o), wx = SCENE_W - 18; const L = Math.max(0, (wx - x) / Math.max(0.3, ux)); dust(x + ux * L, y + uy * L, t - 0.1 - SLAM_FLY, 6, 741, 8, 0.45); }
  }
  function mcslamAir(t, o) {
    const [x, y] = slamAt(o), [bx, by] = body(o), [ux, uy] = dirv(o);
    slash(bx + ux * 4, by, 14, o.ang - 1.3, o.ang + 0.4, 7, 0.8, HOLY3, t, 0.14, 742);
    if (t >= 0.08 && t < 0.14) { plus(x, y - 6, P.W, 4); disc(x, y - 6, 2, P.W); }
    spark(x, y - 6, t - 0.08, RAMP.holy, 743, 10, 1.5);
    // 飛んでいく向きの太い速さの線
    speedLines(x, y - 6, x + ux * 60, y + uy * 60 - 6, t - 0.1, 0.3, 6, 744, HOLY3);
    if (SCENE_MODE) { const wx = SCENE_W - 18, L = Math.max(0, (wx - x) / Math.max(0.3, ux)); slamWall(x + ux * L, y + uy * L, t - 0.1 - SLAM_FLY, o.ang); }
  }
  function slamWall(x, y, b, ang) {
    if (b < 0 || b > 0.5) return;
    const nx = -Math.sin(ang), ny = Math.cos(ang);
    if (b < 0.06) { plus(x, y - 6, P.W, 3); }
    for (let k = -3; k <= 3; k++) line(x, y - 6 + k * 3, x - Math.cos(ang) * (4 + b * 30), y - 6 + k * 3 - Math.sin(ang) * (4 + b * 30), k & 1 ? P.ho1 : P.W, 1 - b / 0.5);
    cracks(x, y - 6, b, 5, 8, 745, 0.08, 0.5, P.W, P.ho2);
    spark(x, y - 6, b, RAMP.holy, 746, 8, 1.2);
    void nx; void ny;
  }
  function mcslamWallAir(t, o) { slamWall(o.x, o.y, t, o.ang); }
  function mcslamHits(o, e, i) {
    if (i !== 0) return [];
    const [ux] = dirv(o), wx = SCENE_W - 18, L = Math.max(0, (wx - e[0]) / Math.max(0.3, ux));
    return [{ t: 0.1, k: L * 0.9 }, { t: 0.1 + SLAM_FLY, k: 2, z: 4, zt: 0.25 }];
  }

  /* ---------- 杖 lv4 クイック：杖から速さの光がほどけて、味方の足元に風の筋 ---------- */
  function stquickGround(t, o) {
    if (t >= 0 && t < 0.6) lightPool(o.x, o.y, 20, 0.4 * (1 - t / 0.6), 'heal');
    if (SCENE_MODE && o.allies) o.allies.forEach(([ax, ay], i) => quickFeet(ax, ay, t - 0.2 - i * 0.06, 3, 750 + i));
  }
  function quickFeet(x, y, t, life, seed) {
    if (t < 0 || t > life) return;
    const fr = Math.floor(t * 12);
    for (let k = 0; k < 3; k++) {
      const p = ((t * 2.2 + hash(k, seed)) % 1), xx = x - 6 + k * 6 - p * 6, yy = y + 1 - (k & 1);
      line(xx, yy, xx + 3, yy, (k + fr) & 1 ? P.hl1 : P.W, p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3);
    }
  }
  function quickChevrons(bx, by, b, lv = 1) {
    if (b < 0 || b > 0.7) return;
    for (let k = 0; k < 2; k++) {
      const p = clamp((b - k * 0.08) / 0.5); if (p <= 0 || p >= 1) continue;
      const x = bx - 3 + k * 4, y = by - 12 - p * 10, l2 = lv * (p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3);
      line(x, y - 3, x + 3, y, P.hl0, l2); line(x + 3, y, x, y + 3, P.hl0, l2);
    }
  }
  function stquickAir(t, o) {
    const [bx, by] = body(o);
    if (t >= 0 && t < 0.45) for (let i = 0; i < 8; i++) {            // 杖から上へほどける光
      const a = i * TAU / 8 + t * 6, r = 4 + t * 22;
      px(o.gx != null ? o.gx + Math.cos(a) * r * 0.5 : bx + Math.cos(a) * r, (o.gy != null ? o.gy : by - 10) - t * 20 + Math.sin(a) * 2, (i & 1) ? P.hl0 : P.W, 1 - t / 0.45);
    }
    quickChevrons(bx, by, t - 0.15);
    if (SCENE_MODE && o.allies) o.allies.forEach(([ax, ay], i) => quickChevrons(ax, ay - 6, t - 0.3 - i * 0.06));
  }
  function stquickOnGround(t, o) { if (t <= o.life) quickFeet(o.x, o.y, t % 3, 3, 755); }
  function stquickOnAir(t, o) { if (t < 0.8) quickChevrons(o.x, o.y - 6, t); }

  /* ---------- 杖 lv5 サモン：魔法陣から眷属が3体浮かび、術者のまわりを回る ---------- */
  const SUMMON_R = 15;
  function wisp(x, y, t, seed, lv = 1) {
    const fr = Math.floor(t * 12), bob = (fr + seed) % 4 < 2 ? 0 : 1;
    disc(x, y - bob, 1.5, P.ar2, lv);
    px(x, y - bob, P.W, lv); px(x - 1, y - bob - 1, P.ar0, lv); px(x + 1, y - bob, P.ar1, lv);
    px(x, y - bob + 2 + (fr & 1), P.ar2, lv * 0.7); px(x + ((fr >> 1) & 1 ? 1 : -1), y - bob + 4, P.ar3, lv * 0.5);   // 尾
    if (fr % 6 === seed % 6) { px(x - 3, y - bob - 2, P.ar0, lv); }
  }
  function summonPos(o, t, k, n) {
    const a = (o.a != null ? o.a : t * 1.6) + k * TAU / n;
    return [o.x + Math.cos(a) * SUMMON_R, o.y - 8 + Math.sin(a) * SUMMON_R * 0.7];
  }
  function stsummonGround(t, o) { magicCircle(o.x, o.y + 1, t, 0.9, 'arcane', 1.1, o.charge || 0); }
  function stsummonAir(t, o) {
    if (t < 0) return;
    for (let k = 0; k < 3; k++) {
      const b = t - 0.2 - k * 0.12; if (b < 0) continue;
      const rise = clamp(b / 0.3), [x, y] = summonPos({ x: o.x, y: o.y }, t, k, 3);
      const yy = o.y + (y - o.y) * rise, xx = o.x + (x - o.x) * rise;
      if (b < 0.1) plus(xx, yy, P.ar0, 2);
      wisp(xx, yy, t, k);
    }
    // 見本：眷属が敵を撃つ
    if (SCENE_MODE && o.targets && o.targets.length) for (let s = 0; s < 4; s++) {
      const t0 = 0.8 + s * 0.45, b = t - t0; if (b < 0 || b > 0.3) continue;
      const [x, y] = summonPos({ x: o.x, y: o.y }, t0, s % 3, 3), e = o.targets[s % o.targets.length];
      summonShot(x, y, e[0], e[1] - 6, b);
    }
  }
  function summonShot(x0, y0, x1, y1, b) {
    if (b < 0 || b > 0.3) return;
    const p = clamp(b / 0.12), x = x0 + (x1 - x0) * p, y = y0 + (y1 - y0) * p;
    if (p < 1) { line(x0 + (x1 - x0) * Math.max(0, p - 0.3), y0 + (y1 - y0) * Math.max(0, p - 0.3), x, y, P.ar1); px(x, y, P.W); }
    else { const bb = b - 0.12; if (bb < 0.05) plus(x1, y1, P.W, 2); ring(x1, y1, 2 + bb * 30, P.ar1, 1 - bb / 0.18); }
  }
  function stsummonLiveAir(t, o) {
    const n = o.n || 3, end = o.life - t, lv = end < 2 && (Math.floor(t * 6) & 1) ? 0.5 : 1;
    if (t > o.life) return;
    for (let k = 0; k < n; k++) { const [x, y] = summonPos(o, t, k, n); wisp(x, y, t, k, lv); }
  }
  function stsummonShotAir(t, o) { summonShot(o.x, o.y, o.tx != null ? o.tx : o.x + 20, o.ty != null ? o.ty - 6 : o.y, t); }

  /* ---------- ホーリーシールド（味方全員）：仲間それぞれに殻と盾の印 ---------- */
  function mcshieldOnAir(t, o) { mcshieldAir(t, o); }

  const DEFS = {
    /* ---- 大魔導士 ---- */
    collapse: {
      group: 'archmage', label: '崩落', who: '大魔導士 Lv.50 の専用技', caster: 'archmage', ramp: 'cyan', rimCol: P.cy1,
      castAt: 0.75, span: 2.0, loop: 3.1, charge: 0.45, recover: [0.6, 1.3], pose: 'high',
      cx: 24, cy: 84, target: [106, 66], R: T16(3.0), status: 'arcane',
      enemies: [[93, 52], [124, 74], [100, 88], [130, 48]],
      hits: (o, e) => Math.hypot(e[0] - o.x, e[1] - o.y) <= o.R + 6 ? [{ t: COLLAPSE_IMPACT, k: 4, z: 6, zt: 0.32, src: [o.x, o.y] }] : [],
      ground: collapseGround, air: collapseAir
    },
    /* ---- 杖 ---- */
    stflame: {
      group: 'staff', label: 'フレイム', who: '杖 lv1', caster: 'mage', ramp: 'fire', rimCol: P.fi2,
      /* sky … 上に取る余白。火の粉が上空まで舞うので、既定の14ドットでは切れる。
         glow … 炎のまわりの空気がにじむ光（ユーザー要望）。扇の真ん中あたりに置く。 */
      sky: 46,
      glow: {col:'#ff8a3a', a:0.52, at:'gem', along:0.42, rx:0.66, ry:0.38, dy:4, puff:0.06, fade:0.5},
      castAt: 0.55, span: 3.1, loop: 3.9, charge: 0.25, recover: [2.5, 2.8], life: 2.5, pose: 'thrust',
      cx: 30, cy: 70, ang: 0, R: T16(3.6), arc: 35 * Math.PI / 180, status: 'burn',
      enemies: [[76, 56], [92, 70], [80, 86]],
      hits: (o, e) => { const gx = o.x + 6, gy = o.y - 9, a = Math.atan2(e[1] - gy, e[0] - gx);
        if (Math.hypot(e[0] - gx, e[1] - gy) > o.R + 4 || Math.abs(a - o.ang) > o.arc + 0.08) return [];
        const out = []; for (let k = 0; 0.18 + k * 0.4 <= o.life; k++) out.push({ t: 0.18 + k * 0.4, k: 0 }); return out; },
      ground: flameGround, air: flameAir
    },
    sticicle: {
      group: 'staff', label: 'アイシクルエッジ', who: '杖 lv2', caster: 'mage', ramp: 'frost', rimCol: P.fr1,
      castAt: 0.6, span: 1.8, loop: 2.45, charge: 0.3, recover: [0.45, 0.9], pose: 'thrust',
      cx: 22, cy: 74, ang: 0, R: T16(5.5), status: 'chill',
      enemies: [[68, 76], [102, 72]],
      hits: (o, e) => ICE_PASSES.map((tp, n) => ({ t: passTime(tp, e[0] - o.x, o.R), k: n === 2 ? 4 : 2 })),
      ground: iceGround, air: iceAir
    },
    stbolt: {
      group: 'staff', label: 'ライトニング', who: '杖 lv3', caster: 'mage', ramp: 'shock', rimCol: P.sh1,
      castAt: 0.6, span: 3.9, loop: 4.3, charge: 0.3, recover: [3.0, 3.3], life: 3.0, pose: 'high',
      cx: 80, cy: 64, R: T16(3.2), status: 'shock',
      enemies: [[46, 44], [118, 52], [112, 94], [50, 92], [86, 26]],
      hits: (o, e, i) => (o._strikes || []).filter(s => s[3] && s[4] === i).map(s => ({ t: s[0], k: 1 })),
      ground: boltGround, air: boltAir
    },
    /* ---- 剣 ---- */
    iai: {
      group: 'sword', label: '居合', who: '剣 lv1', caster: 'warrior', castAt: 0.35, span: 0.6, loop: 1.8, charge: 0.2, recover: [0.25, 0.6], pose: 'dash',
      cx: 22, cy: 72, ang: 0, R: T16(3.4), enemies: [[52, 70], [66, 76], [118, 56]],
      hits: H.line([0.07], 0.001, true, 9, 3), ground: iaiGround, air: iaiAir
    },
    swspin: {
      group: 'sword', label: '回転斬り', who: '剣 lv2', caster: 'warrior', castAt: 0.35, span: 0.45, loop: 1.8, charge: 0.2, recover: [0.3, 0.55], pose: 'spin', spinEnd: 0.3,
      cx: 80, cy: 64, ang: 0, R: T16(2.7), enemies: [[50, 56], [108, 52], [104, 84], [58, 86]],
      hits: H.ring([0], 0.3, 0.6, -1), ground: swspinGround, air: swspinAir
    },
    swmulti: {
      group: 'sword', label: '多段斬り', who: '剣 lv5（鍛錬Lvで3〜5回）', caster: 'warrior', castAt: 0.35, span: 0.95, loop: 1.9, charge: 0.2, recover: [0.45, 0.75], pose: 'melee', swings: MULTI,
      cx: 50, cy: 68, ang: 0, R: T16(2.0), enemies: [[76, 62], [80, 78]],
      hits: H.cone(MULTI, 0.05, 1.5), ground: swmultiGround, air: swmultiAir
    },
    /* ---- 大剣 ---- */
    gtspin: {
      group: 'great', label: '大回転斬り', who: '大剣 lv1', caster: 'knight', castAt: 0.4, span: 1.0, loop: 2.1, charge: 0.25, recover: [0.55, 0.85], pose: 'spin', spinEnd: 0.54, shake: [[0.05, 1], [0.27, 1]],
      cx: 80, cy: 62, ang: 0, R: T16(3.2), enemies: [[40, 58], [120, 56], [98, 96], [62, 32]],
      hits: (o, e) => [...H.ring([0], 0.32, 0.4, -1)(o, e), ...H.ring([0.22], 0.32, 1.2, -1)(o, e)].map(h => ({ ...h, k: 2.5 })),
      ground: gtspinGround, air: gtspinAir
    },
    gtquake: {
      group: 'great', label: '地走り', who: '大剣 lv2', caster: 'knight', castAt: 0.4, span: 1.1, loop: 2.3, charge: 0.25, recover: [0.2, 0.6], pose: 'melee', swings: [0], shake: [[0.05, 2]],
      cx: 22, cy: 68, ang: 0, R: T16(5.0), enemies: [[70, 58], [96, 76], [90, 46]],
      hits: (o, e) => { const s = Math.hypot(e[0] - o.x, e[1] - o.y); return H.cone([0])(o, e).length ? [{ t: 0.06 + QUAKE_T * (1 - Math.sqrt(Math.max(0, 1 - s / o.R))), k: 4, z: 5, zt: 0.25 }] : []; },
      ground: gtquakeGround, air: gtquakeAir
    },
    gtupper: {
      group: 'great', label: 'レイジングアッパー', who: '大剣 lv3', caster: 'knight', castAt: 0.4, span: 0.8, loop: 2.2, charge: 0.25, recover: [0.25, 0.6], pose: 'melee', swings: [0], shake: [[0.12, 2]],
      cx: 48, cy: 72, ang: 0, R: T16(2.6), target: 0, enemies: [[82, 70], [120, 56]],
      hits: (o, e, i) => i === 0 ? [{ t: 0.12, k: 5, z: 26, zt: 0.6 }] : [],
      ground: gtupperGround, air: gtupperAir
    },
    /* ---- 短剣 ---- */
    dgslash: {
      group: 'dagger', label: '乱斬り', who: '短剣 lv1（鍛錬Lvで3〜5回）', caster: 'rogue', castAt: 0.3, span: 0.8, loop: 1.6, charge: 0.15, recover: [0.35, 0.6], pose: 'melee', swings: DGS,
      cx: 56, cy: 66, ang: 0, R: T16(1.7), enemies: [[80, 62], [82, 74]],
      hits: H.cone(DGS, 0.04, 1), ground: dgslashGround, air: dgslashAir
    },
    dgdance: {
      group: 'dagger', label: 'ダンシングソード', who: '短剣 lv2（実機は6秒）', caster: 'rogue', castAt: 0.3, span: 6.3, loop: 3.4, charge: 0.15, recover: [2.6, 2.8], life: 2.6, pose: 'melee', swings: [0],
      cx: 80, cy: 62, ang: 0, R: T16(1.9), enemies: [[46, 56], [112, 70], [84, 92]],
      hits: (o, e) => { const [bx, by] = body(o), ae = Math.atan2((e[1] - 4 - by) / 0.62, e[0] - bx), out = [];
        if (Math.hypot(e[0] - bx, (e[1] - 4 - by) / 0.62) > o.R + 14) return out;
        for (let n = 0; n < 4; n++) { const t = (norm(ae) + n * TAU) / DANCE_W; if (t < o.life) out.push({ t, k: 1 }); } return out; },
      ground: dgdanceGround, air: dgdanceAir
    },
    dgmirage: {
      group: 'dagger', label: 'ミラージュ', who: '短剣 lv3（実機は5秒）', caster: 'rogue', castAt: 0.3, span: 2.8, loop: 3.3, charge: 0.15, recover: [2.6, 2.8], life: 2.6, pose: 'mirage',
      cx: 80, cy: 66, ang: 0, R: T16(1), enemies: [[52, 62], [108, 70]],
      hits: () => [], ground: dgmirageGround, air: dgmirageAir
    },
    /* ---- 斧 ---- */
    axtoma: {
      group: 'axe', label: 'トマホーク', who: '斧 lv1', caster: 'warrior', castAt: 0.35, span: 0.65, loop: 1.8, charge: 0.2, recover: [0.1, 0.4], pose: 'melee', swings: [0],
      cx: 20, cy: 70, ang: 0, R: T16(6.0), enemies: [[62, 70], [96, 72]],
      hits: H.line([0], TOMA_T, false, 9, 1.5), ground: axtomaGround, air: axtomaAir
    },
    axspin: {
      group: 'axe', label: 'スピンアクス', who: '斧 lv2', caster: 'warrior', castAt: 0.35, span: 0.5, loop: 1.8, charge: 0.2, recover: [0.3, 0.55], pose: 'spin', spinEnd: 0.3, shake: [[0.08, 1]],
      cx: 80, cy: 64, ang: 0, R: T16(3.0), enemies: [[46, 56], [116, 60], [100, 94], [58, 92]],
      hits: (o, e) => H.ring([0], 0.3, -0.3, 1)(o, e).map(h => ({ ...h, k: 3 })), ground: axspinGround, air: axspinAir
    },
    axspiral: {
      group: 'axe', label: 'スパイラルホーク', who: '斧 lv3', caster: 'warrior', castAt: 0.35, span: 1.2, loop: 2.0, charge: 0.2, recover: [0.4, 0.7], pose: 'melee', swings: SPIRAL,
      cx: 20, cy: 70, ang: 0, R: T16(5.0), enemies: [[70, 68], [98, 72]],
      hits: H.line(SPIRAL, SPIRAL_T, false, 10, 2), ground: axspiralGround, air: axspiralAir
    },
    /* ---- 槍 ---- */
    spswing: {
      group: 'spear', label: 'スウィング', who: '槍 lv1', caster: 'warrior', castAt: 0.35, span: 0.75, loop: 1.8, charge: 0.2, recover: [0.42, 0.6], pose: 'spin', spinEnd: 0.42,
      cx: 80, cy: 62, ang: 0, R: T16(2.9), enemies: [[42, 58], [118, 60], [84, 96], [86, 26]],
      hits: (o, e) => [...H.ring([0], 0.24, 0.5, -1)(o, e), ...H.ring([0.2], 0.24, -0.5, 1)(o, e)], ground: spswingGround, air: spswingAir
    },
    splance: {
      group: 'spear', label: 'ショットランス', who: '槍 lv2', caster: 'warrior', castAt: 0.35, span: 0.45, loop: 1.7, charge: 0.2, recover: [0.15, 0.45], pose: 'melee', swings: [0],
      cx: 14, cy: 70, ang: 0, R: T16(7.0), enemies: [[58, 70], [94, 72], [124, 68]],
      hits: H.line([0], 0.1, false, 8, 2.5), ground: splanceGround, air: splanceAir
    },
    spdragoon: {
      group: 'spear', label: 'ドラグーン', who: '槍 lv3', caster: 'warrior', castAt: 0.35, span: 1.6, loop: 2.9, charge: 0.2, recover: [1.0, 1.3], pose: 'dragoon',
      cx: 26, cy: 76, ang: 0, R: T16(6.5), target: 0, enemies: [[110, 58], [132, 74]],
      hits: (o, e, i) => i === 0 ? [{ t: DRAGOON_T, k: 3, z: 8, zt: 0.3 }] : [],
      ground: spdragoonGround, air: spdragoonAir
    },
    /* ---- 弓 ---- */
    bwrain: {
      group: 'bow', label: 'アローレイン', who: '弓 lv1', caster: 'hunter', castAt: 0.35, span: 0.4, loop: 2.6, charge: 0.2, recover: [0.25, 0.5], pose: 'melee', swings: [0],
      cx: 22, cy: 78, ang: 0, R: T16(2.6), rainAt: [104, 62], enemies: [[96, 56], [116, 66], [100, 74], [86, 64]],
      hits: (o, e) => (o._rain || []).filter(a => Math.hypot(a[1] - e[0], a[2] - e[1]) < 10).map(a => ({ t: a[0], k: 1 })),
      ground: bwrainGround, air: bwrainAir
    },
    bwrapid: {
      group: 'bow', label: '連射', who: '弓 lv2', caster: 'hunter', castAt: 0.35, span: 0.15, loop: 1.9, charge: 0.2, recover: [0.6, 0.8], pose: 'melee', swings: RAPID,
      cx: 24, cy: 70, ang: 0, R: T16(6.0), enemies: [[92, 50], [108, 70], [94, 90]],
      hits: (o, e, i) => RAPID.map((d, n) => n % 3 === i ? { t: d + SHOT_T, k: 1 } : null).filter(Boolean),
      ground: bwrapidGround, air: bwrapidAir
    },
    bwburst: {
      // 通り道が燃える一直線。光も同じだけ細長くする
      glow: {col:'#ff8a3a', a:0.34, at:'center', along:0.40, rx:0.50, ry:0.10, dy:-7, puff:0.05, fade:0.3},
      group: 'bow', label: 'バーストショット', who: '弓 lv3', caster: 'hunter', castAt: 0.35, span: 0.9, loop: 1.9, charge: 0.25, recover: [0.2, 0.5], pose: 'melee', swings: [0], status: 'burn',
      cx: 14, cy: 70, ang: 0, R: T16(7.5), enemies: [[70, 68], [110, 72]],
      hits: H.line([0], BURST_T, true, 8, 2), ground: bwburstGround, air: bwburstAir
    },
    /* ---- 戦鎚 ---- */
    mcdouble: {
      group: 'retired', label: 'ダブルアタック', who: '戦鎚（旧 lv1。2026-12-02 にアームブレイクへ差し替え）', caster: 'knight', castAt: 0.35, span: 0.8, loop: 1.9, charge: 0.2, recover: [0.35, 0.6], pose: 'melee', swings: DOUBLE, shake: [[0.07, 1], [0.27, 1]],
      cx: 54, cy: 66, ang: 0, R: T16(2.0), enemies: [[76, 58], [78, 76]],
      hits: (o, e) => DOUBLE.map((d, i) => { const [x, y] = smashPoint(o, i); return Math.hypot(e[0] - x, e[1] - y) < 16 ? { t: d + 0.07, k: 2, z: 3, zt: 0.2 } : null; }).filter(Boolean),
      ground: mcdoubleGround, air: mcdoubleAir
    },
    mcheal: {
      group: 'mace', label: '癒し打ち', who: '戦鎚 lv2', caster: 'knight', ramp: 'heal', castAt: 0.45, span: 1.1, loop: 2.4, charge: 0.3, recover: [0.35, 0.7], pose: 'melee', swings: [0], shake: [[0.07, 1]],
      cx: 64, cy: 66, ang: 0, R: T16(2.2), healR: T16(4.0), enemies: [[84, 72]], allies: [['warrior', 34, 52], ['hunter', 38, 86]],
      hits: (o, e) => { const [x, y] = smashPoint(o, 1); return Math.hypot(e[0] - x, e[1] - y) < 18 ? [{ t: 0.07, k: 2 }] : []; },
      ground: mchealGround, air: mchealAir
    },
    mcshield: {
      group: 'mace', label: 'ホーリーシールド', who: '戦鎚 lv3（味方全員）', caster: 'knight', ramp: 'holy', castAt: 0.45, span: 1.45, loop: 2.4, charge: 0.3, recover: [0.25, 0.6], pose: 'high',
      cx: 80, cy: 68, ang: 0, R: T16(1), enemies: [[112, 66]],
      hits: () => [], ground: mcshieldGround, air: mcshieldAir
    },
    /* ==== 武器技 lv4・lv5 と並びを変えた技（2026-12-02） ==== */
    swzanzo: {
      group: 'sword', label: '残像剣', who: '剣 lv3（画面に映っている敵すべて）', caster: 'warrior', castAt: 0.35, span: 0.9, loop: 2.2, charge: 0.25, recover: [0.5, 0.8], pose: 'high',
      cx: 80, cy: 64, ang: 0, R: T16(3), enemies: [[30, 40], [128, 46], [42, 92], [120, 90], [96, 70]], sky: 20,
      hits: (o, e, i) => [{ t: 0.14 + i * 0.04 + 0.08, k: 2 }], ground: swzanzoGround, air: swzanzoAir
    },
    swzanzo_hit: { aux: true, span: 0.45, pad: 14, ext: 16, ground() {}, air: swzanzoHitAir },
    swzanei: {
      group: 'sword', label: '残影', who: '剣 lv4（跳ぶあいだ無敵。リキャスト5秒）', caster: 'warrior', castAt: 0.35, span: 0.6, loop: 1.9, charge: 0.15, recover: [0.25, 0.6], pose: 'back', backPx: ZANEI_BACK,
      cx: 88, cy: 68, ang: 0, R: T16(2.0), enemies: [[112, 60], [114, 78]], ext: 50,
      hits: H.cone([0], 0.05, 3), ground: swzaneiGround, air: swzaneiAir
    },
    gtbear: {
      group: 'great', label: 'ベアクラッシュ', who: '大剣 lv4（歩くあいだ無敵）', caster: 'knight', castAt: 0.35, span: 1.2, loop: 2.6, charge: 0.25, recover: [0.9, 1.2], pose: 'walk', walkT: BEAR_T, shake: [[0.2, 1], [0.5, 1]],
      cx: 26, cy: 70, ang: 0, R: T16(3.0), enemies: [[62, 66], [82, 76], [130, 56]],
      hits: gtbearHits, ground: gtbearGround, air: gtbearAir
    },
    gtguard: {
      group: 'great', label: 'ガードブレイク', who: '大剣 lv5（10秒間 防御 -25%）', caster: 'knight', castAt: 0.4, span: 0.8, loop: 2.4, charge: 0.25, recover: [0.3, 0.7], pose: 'melee', swings: [0.04], shake: [[0.12, 2]],
      cx: 50, cy: 70, ang: 0, R: T16(2.4), enemies: [[78, 62], [80, 80]],
      hits: (o, e) => H.cone([0.12], 0.02, 3)(o, e), ground: gtguardGround, air: gtguardAir
    },
    gtguard_mark: { aux: true, span: 1e9, pad: 8, ext: 8, sky: 4, ground() {}, air: gtguardMarkAir },
    mcarm_mark: { aux: true, span: 1e9, pad: 8, ext: 8, sky: 4, ground() {}, air: mcarmMarkAir },
    dgrain: {
      group: 'dagger', label: '剣の雨', who: '短剣 lv4（10本）', caster: 'rogue', castAt: 0.3, span: 0.4, loop: 2.4, charge: 0.15, recover: [0.25, 0.5], pose: 'high', sky: 50,
      cx: 30, cy: 76, ang: 0, R: T16(2.4), target: 0, enemies: [[104, 62], [92, 70], [118, 72], [104, 82]],
      hits: (o, e) => (o._blades || (o._blades = dgrainBlades(o))).filter(a => Math.hypot(a[1] - e[0], a[2] - e[1]) < 11).map(a => ({ t: a[0] + DGRAIN_FALL, k: 1 })),
      ground: dgrainGround, air: dgrainAir
    },
    dgrain_blade: { aux: true, span: 1e9, pad: 10, ext: 10, sky: 50, ground() {}, air: dgrainBladeAir },
    dgrain_hit: { aux: true, span: 0.6, pad: 10, ext: 12, ground() {}, air: dgrainHitAir },
    dgshot: {
      group: 'dagger', label: 'ショットダガー', who: '短剣 lv5（10秒間 弓の間合い）', caster: 'rogue', castAt: 0.3, span: 0.9, loop: 2.4, charge: 0.15, recover: [0.6, 0.9], pose: 'high',
      cx: 70, cy: 68, ang: 0, R: T16(1), enemies: [[132, 64]],
      hits: () => [], ground: dgshotGround, air: (t, o) => { dgshotAir(t, o); if (t > 0.6) dgshotOnAir(t - 0.6, Object.assign({}, o, { life: 9 })); }
    },
    dgshot_on: { aux: true, span: 1e9, pad: 8, ext: 10, sky: 14, ground() {}, air: dgshotOnAir },
    axflare: {
      glow: { col: '#ff8a3a', a: 0.34, at: 'center', along: 0.45, rx: 0.5, ry: 0.3, dy: -4, puff: 0.05, fade: 0.3 },
      group: 'axe', label: 'フレアエッジ', who: '斧 lv4（そのあと10秒 炎）', caster: 'warrior', castAt: 0.35, span: 1.4, loop: 2.4, charge: 0.2, recover: [0.4, 0.8], pose: 'melee', swings: [0], status: 'burn', sky: 30,
      cx: 50, cy: 70, ang: 0, R: T16(2.4), enemies: [[78, 62], [82, 80]],
      hits: H.cone([0], 0.05, 1.5), ground: axflareGround, air: axflareAir
    },
    artenchant: { aux: true, span: 1e9, pad: 8, ext: 10, sky: 10, ground() {}, air: artEnchantAir },
    axgiant: {
      group: 'axe', label: '巨人狩り', who: '斧 lv5（大きい敵に +50%）', caster: 'warrior', castAt: 0.4, span: 0.8, loop: 2.3, charge: 0.25, recover: [0.3, 0.7], pose: 'melee', swings: [0.1], shake: [[0.14, 2]], sky: 40,
      cx: 46, cy: 72, ang: 0, R: T16(2.4), target: 0, enemies: [[80, 70], [120, 56]],
      hits: (o, e, i) => i === 0 ? [{ t: 0.14, k: 3, z: 2, zt: 0.2 }] : [], ground: axgiantGround, air: axgiantAir
    },
    spthunder: {
      glow: { col: '#ffe066', a: 0.3, at: 'center', along: 0.8, rx: 0.3, ry: 0.2, dy: -2, puff: 0.06, fade: 0.3 },
      group: 'spear', label: '稲妻', who: '槍 lv4（離れた1体・感電・そのあと5秒 雷）', caster: 'warrior', castAt: 0.35, span: 1.4, loop: 2.4, charge: 0.25, recover: [0.4, 0.8], pose: 'high', status: 'shock', sky: 80,
      cx: 26, cy: 76, ang: 0, R: T16(7.0), target: 0, enemies: [[118, 64], [60, 70]],
      hits: (o, e, i) => i === 0 ? [{ t: 0.12, k: 2 }] : [], ground: spthunderGround, air: spthunderAir
    },
    spmusou: {
      group: 'spear', label: '無双三段', who: '槍 lv5（突き終わるまで無敵）', caster: 'warrior', castAt: 0.35, span: 0.8, loop: 2.0, charge: 0.2, recover: [0.6, 0.85], pose: 'melee', swings: MUSOU,
      cx: 40, cy: 70, ang: 0, R: T16(3.2), enemies: [[70, 70], [86, 68]],
      hits: H.line(MUSOU, 0.05, true, 9, 1.5), ground: spmusouGround, air: spmusouAir
    },
    bwthunder: {
      group: 'bow', label: 'サンダーショット', who: '弓 lv4（そのあと5秒 雷）', caster: 'hunter', castAt: 0.35, span: 1.3, loop: 2.4, charge: 0.25, recover: [0.5, 0.9], pose: 'melee', swings: THUNDER3, status: 'shock',
      cx: 24, cy: 70, ang: 0, R: T16(6.0), enemies: [[110, 66], [124, 80]],
      hits: (o, e, i) => i === 0 ? THUNDER3.map(d => ({ t: d + SHOT_T, k: 1 })) : [], ground: bwthunderGround, air: bwthunderAir
    },
    bwthunder_shot: { aux: true, span: 0.45, ground() {}, air: bwthunderShotAir },
    bwnova: {
      glow: { col: '#7fd8ff', a: 0.3, at: 'center', along: 0.5, rx: 0.5, ry: 0.35, dy: -3, puff: 0.04, fade: 0.4 },
      group: 'bow', label: 'フロストノヴァ', who: '弓 lv5（雑魚は凍る・ボスは短く）', caster: 'hunter', castAt: 0.35, span: 1.1, loop: 2.4, charge: 0.25, recover: [0.4, 0.8], pose: 'melee', swings: [0], status: 'chill',
      cx: 28, cy: 70, ang: 0, R: T16(4.0), arc: 40 * Math.PI / 180, enemies: [[70, 56], [84, 74], [64, 86]],
      hits: (o, e) => { const d = Math.hypot(e[0] - o.x, e[1] - o.y), a = Math.abs(((Math.atan2(e[1] - o.y, e[0] - o.x) - o.ang + Math.PI * 3) % TAU) - Math.PI);
        return d <= o.R + 8 && a <= o.arc + 0.1 ? [{ t: 0.04 + 0.3 * clamp(d / o.R), k: 1 }] : []; },
      ground: bwnovaGround, air: bwnovaAir
    },
    mcarm: {
      group: 'mace', label: 'アームブレイク', who: '戦鎚 lv1（10秒間 攻撃 -25%）', caster: 'knight', castAt: 0.35, span: 0.8, loop: 2.2, charge: 0.2, recover: [0.35, 0.65], pose: 'melee', swings: [0], shake: [[0.07, 1]],
      cx: 56, cy: 66, ang: 0, R: T16(2.0), enemies: [[78, 72], [120, 60]],
      hits: (o, e) => { const [x, y] = smashPoint(o, 1); return Math.hypot(e[0] - x, e[1] - y) < 18 ? [{ t: 0.07, k: 2, z: 3, zt: 0.2 }] : []; },
      ground: mcarmGround, air: mcarmAir
    },
    mcquake: {
      group: 'mace', label: '地ならし', who: '戦鎚 lv4（武器の間合いの1.5倍）', caster: 'knight', castAt: 0.4, span: 0.9, loop: 2.3, charge: 0.25, recover: [0.35, 0.7], pose: 'high', shake: [[0.14, 2]],
      cx: 80, cy: 64, ang: 0, R: T16(2.6), enemies: [[44, 56], [118, 58], [104, 92], [58, 90]],
      hits: (o, e) => { const d = Math.hypot(e[0] - o.x, (e[1] - o.y) / 0.6); return d <= o.R + 10 ? [{ t: 0.14 + 0.2 * clamp(d / o.R), k: 4 }] : []; },
      ground: mcquakeGround, air: mcquakeAir
    },
    mcslam: {
      group: 'mace', label: 'ぶちかまし', who: '戦鎚 lv5（壁まで吹き飛ばす）', caster: 'knight', castAt: 0.35, span: 0.9, loop: 2.4, charge: 0.25, recover: [0.4, 0.8], pose: 'melee', swings: [0], shake: [[0.08, 1], [0.45, 2]],
      cx: 34, cy: 70, ang: 0, R: T16(2.2), target: 0, enemies: [[56, 70], [100, 56]],
      hits: mcslamHits, ground: mcslamGround, air: mcslamAir
    },
    mcslam_wall: { aux: true, span: 0.55, pad: 14, ext: 18, ground() {}, air: mcslamWallAir },
    mcshield_on: { aux: true, span: 1.45, pad: 8, ext: 14, sky: 20, ground() {}, air: mcshieldOnAir },
    stquick: {
      group: 'staff', label: 'クイック', who: '杖 lv4（12秒間 味方全員の攻撃速度 +15%）', caster: 'mage', ramp: 'heal', rimCol: P.hl1, castAt: 0.5, span: 1.2, loop: 2.6, charge: 0.3, recover: [0.5, 0.9], pose: 'high',
      cx: 70, cy: 70, ang: 0, R: T16(1), enemies: [[132, 62]], allies: [['warrior', 104, 56], ['hunter', 40, 52]],
      hits: () => [], ground: stquickGround, air: stquickAir
    },
    stquick_on: { aux: true, span: 1e9, pad: 10, ext: 12, sky: 20, ground: stquickOnGround, air: stquickOnAir },
    stsummon: {
      group: 'staff', label: 'サモン', who: '杖 lv5（30秒・眷属3体）', caster: 'mage', ramp: 'arcane', rimCol: P.ar1, castAt: 0.5, span: 3.0, loop: 3.4, charge: 0.3, recover: [0.5, 0.9], pose: 'high', sky: 20,
      cx: 56, cy: 72, ang: 0, R: T16(5), enemies: [[118, 58], [128, 82]],
      hits: (o, e, i) => [0, 1, 2, 3].filter(s => s % 2 === i).map(s => ({ t: 0.8 + s * 0.45 + 0.12, k: 1 })),
      ground: stsummonGround, air: stsummonAir
    },
    stsummon_live: { aux: true, span: 1e9, pad: 10, ext: 22, sky: 14, ground() {}, air: stsummonLiveAir },
    stsummon_shot: { aux: true, span: 0.35, pad: 10, ground() {}, air: stsummonShotAir },
    /* ==== 通常攻撃（武器7系統・属性5種） ==== */
    n_sword: nMelee('swordaxe', 'warrior', '剣・斧', 1.5, [[74, 64]]),
    n_great: nMelee('greatsword', 'knight', '大剣', 1.8, [[78, 60], [80, 74]]),
    n_dagger: nMelee('dagger', 'rogue', '短剣', 1.1, [[70, 66]]),
    n_hammer: nMelee('hammer', 'knight', '戦鎚', 1.6, [[76, 70]]),
    n_spear: nMelee('spear', 'warrior', '槍', 2.4, [[92, 68]]),
    n_bow: nShot('bow', 'arrow', 'hunter', '弓', [[124, 62]], ['neutral']),
    n_bolt: nShot('magicbolt', 'bolt', 'mage', '杖（魔弾）', [[120, 60]], ['arcane']),
    n_elem: nShot('magicbolt', 'bolt', 'mage', '属性ごとの当たり', [[110, 34], [124, 52], [128, 72], [118, 92], [100, 104]],
                  ['neutral', 'fire', 'shock', 'frost', 'arcane'], '無・炎・雷・氷・魔の順。剣や弓でも当たりの形は属性で決まる'),

    /* ==== 大技（主人公） ==== */
    u_quake: {
      group: 'ult', label: '地脈断', who: '大技・周囲の地脈を断ち割る', caster: 'warrior', castAt: 0.4, span: 1.0, loop: 2.2, charge: 0.3, recover: [0.4, 0.7], pose: 'melee', swings: [0], shake: [[0.02, 2], [0.2, 1]],
      cx: 80, cy: 64, ang: 0, R: T16(3.9), enemies: [[40, 56], [124, 60], [100, 86], [60, 84]],
      hits: (o, e) => { const d = Math.hypot(e[0] - o.x, (e[1] - o.y) / 0.5); return d <= o.R + 8 ? [{ t: 0.36 * (1 - Math.sqrt(Math.max(0, 1 - Math.min(1, d / o.R)))), k: 3, z: 5, zt: 0.3 }] : []; },
      ground: uQuakeGround, air: uQuakeAir
    },
    u_blink: {
      group: 'ult', label: '縮地', who: '大技・走り抜けて斬る', caster: 'warrior', castAt: 0.35, span: 1.0, loop: 2.0, charge: 0.2, recover: [0.4, 0.8], pose: 'blink', dashT: BLINK_T,
      cx: 26, cy: 70, ang: 0, R: T16(4.5), enemies: [[62, 66], [84, 74]],
      hits: H.line([0], BLINK_T, false, 10, 2), ground: uBlinkGround, air: uBlinkAir
    },
    u_blaze: {
      glow: {col:'#ff7a2e', a:0.46, at:'center', along:0.40, rx:0.54, ry:0.26, dy:-14, puff:0.08},   // 炎の大技（前へ伸びる火柱に合わせて横長に）
      group: 'ult', label: '灼髄', who: '大技・前へ火柱が噴き上がる', caster: 'warrior', ramp: 'fire', rimCol: P.fi2, castAt: 0.55, span: 1.6, loop: 2.8, charge: 0.4, recover: [0.5, 0.9], pose: 'melee', swings: [0], status: 'burn',
      cx: 14, cy: 70, ang: 0, R: T16(6.5), wide: T16(1.15), enemies: [[60, 64], [92, 76], [116, 66]],
      hits: H.line([0], 0.25, true, 20, 1.5), ground: uBlazeGround, air: uBlazeAir
    },
    u_ward: uSupport('守護', 'ward', 'heal', P.hl1, uWardGround, uWardAir, '6秒〜・被ダメージを削り、状態異常を消す'),
    u_aegis: uSupport('鉄壁', 'aegis', 'aegis', P.ag1, uAegisGround, uAegisAir, '防御を掛け算する'),
    u_rally: uSupport('回帰', 'rally', 'heal', P.hl1, uRallyGround, uRallyAir, '全員をその場で回復'),
    u_bloom: uSupport('命脈', 'bloom', 'leaf', P.lf1, uBloomGround, uBloomAir, 'しばらく自動回復'),
    u_ruin: {
      group: 'ult', label: '裂天', who: '大技・空を裂き、画面内の敵すべてへ紫の雷', caster: 'warrior', ramp: 'arcane', rimCol: P.ar1, castAt: 0.55, span: 1.1, loop: 2.6, charge: 0.4, recover: [0.5, 0.9], pose: 'melee', swings: [0], status: 'arcane',
      cx: 30, cy: 76, ang: 0, R: T16(1.6), enemies: [[74, 40], [110, 58], [132, 84], [86, 96], [124, 30]],
      hits: (o, e, i) => [{ t: 0.1 + i * 0.05, k: 2 }], ground: uRuinGround, air: uRuinAir
    },
    /* ==== 仲間の大技（Lv.50） ==== */
    a_spin: {
      group: 'ally', label: '回転斬り', who: '戦士 Lv.50', caster: 'warrior', castAt: 0.35, span: 0.6, loop: 1.8, charge: 0.2, recover: [0.35, 0.6], pose: 'spin', spinEnd: 0.32, shake: [[0.06, 1]],
      cx: 80, cy: 64, ang: 0, R: T16(2.4), enemies: [[52, 56], [110, 56], [100, 84], [58, 84]],
      hits: (o, e) => H.ring([0], 0.32, 0.5, -1)(o, e).map(h => ({ ...h, k: 2.5 })), ground: aSpinGround, air: aSpinAir
    },
    a_bulwark: uSupport('守護陣', 'bulwark', 'aegis', P.ag1, aBulwarkGround, aBulwarkAir, '騎士 Lv.50・全員に3発ぶんの盾', 'ally', 'knight'),
    a_rain: {
      group: 'ally', label: '矢の雨', who: '狩人 Lv.50（25本）', caster: 'hunter', castAt: 0.35, span: 0.4, loop: 2.6, charge: 0.2, recover: [0.25, 0.5], pose: 'melee', swings: [0],
      cx: 22, cy: 78, ang: 0, R: T16(2.6), rainAt: [104, 62], enemies: [[96, 56], [116, 66], [100, 74], [86, 64]],
      hits: (o, e) => (o._rain || []).filter(a => Math.hypot(a[1] - e[0], a[2] - e[1]) < 10).map(a => ({ t: a[0], k: 1 })),
      ground: aRainGround, air: aRainAir
    },
    a_field: {
      // 地面に敷く火の輪。向きを持たないので傾けず、上から見た輪の形（横長）に合わせる
      glow: {col:'#ff7a2e', a:0.42, at:'center', rx:0.95, ry:0.50, dy:-8, spin:false, puff:0.05, fade:0.4},
      group: 'ally', label: '焦土', who: '魔法使い Lv.50（実機は6秒）', caster: 'mage', ramp: 'fire', rimCol: P.fi2, castAt: 0.5, span: 6.3, loop: 3.4, charge: 0.3, recover: [2.4, 2.7], life: 2.4, pose: 'thrust', status: 'burn',
      cx: 24, cy: 68, ang: 0, at: [104, 68], R: T16(2.6), enemies: [[96, 60], [116, 74], [134, 58]],
      hits: (o, e) => Math.hypot(e[0] - o.x, (e[1] - o.y) / 0.5) <= o.R ? [0.2, 0.7, 1.2, 1.7, 2.2].map(t => ({ t, k: 0 })) : [],
      ground: aFieldGround, air: aFieldAir
    },
    a_vanish: {
      group: 'ally', label: '幻影', who: '盗賊 Lv.50（3秒無敵）', caster: 'rogue', castAt: 0.3, span: 3.3, loop: 3.8, charge: 0.15, recover: [3.0, 3.2], life: 3.0, pose: 'mirage',
      cx: 80, cy: 66, ang: 0, R: T16(1), enemies: [[52, 62], [108, 70]],
      hits: () => [], ground: aVanishGround, air: aVanishAir
    },
    a_grace: uSupport('恩寵', 'grace', 'heal', P.hl1, aGraceGround, aGraceAir, '僧侶 Lv.50・6秒のあいだ回復し続ける', 'ally', 'priest'),
    a_sanct: {
      group: 'ally', label: '聖域', who: '聖騎士 Lv.50（実機は8秒）', caster: 'knight', ramp: 'holy', rimCol: P.ho1, castAt: 0.5, span: 8.3, loop: 3.6, charge: 0.3, recover: [2.6, 2.9], life: 2.6, pose: 'high',
      cx: 80, cy: 66, ang: 0, R: T16(4.0), enemies: [], allies: [['hunter', 50, 58], ['mage', 108, 74]],
      hits: () => [], ground: aSanctGround, air: aSanctAir
    },
    /* ==== スキル技 ==== */
    s_wave: {
      group: 'skill', label: '衝撃波', who: 'スキル・前へ扇の波', caster: 'warrior', castAt: 0.3, span: 0.5, loop: 1.7, charge: 0.15, recover: [0.3, 0.55], pose: 'melee', swings: [0],
      cx: 34, cy: 68, ang: 0, R: T16(3.4), arc: 1.5, enemies: [[70, 56], [86, 70], [74, 86]],
      hits: (o, e) => { const d = Math.hypot(e[0] - o.x, e[1] - o.y); return d <= o.R + 8 ? [{ t: 0.3 * Math.min(1, (d - 10) / (o.R - 10)) * 0.6, k: 3 }] : []; },
      ground: sWaveGround, air: sWaveAir
    },
    s_dash: {
      group: 'skill', label: '瞬足', who: 'スキル・短い踏み込み', caster: 'warrior', castAt: 0.25, span: 0.45, loop: 1.4, charge: 0.1, recover: [0.25, 0.5], pose: 'blink', dashT: 0.2,
      cx: 40, cy: 70, ang: 0, R: T16(2.6), enemies: [],
      hits: () => [], ground: sDashGround, air: sDashAir
    },
    s_revive: {
      group: 'skill', label: '不屈', who: 'スキル・倒れても一度だけ立つ', caster: 'warrior', ramp: 'holy', rimCol: P.ho1, castAt: 0.6, span: 1.4, loop: 2.6, charge: 0.4, recover: [0.6, 1.2], pose: 'revive',
      cx: 80, cy: 72, ang: 0, R: T16(1), enemies: [[118, 66]],
      hits: () => [], ground: sReviveGround, air: sReviveAir
    },
    s_regen: {
      group: 'skill', label: '治癒', who: 'スキル・一定時間ごとに少し回復', caster: 'warrior', castAt: 0.3, span: 0.7, loop: 1.4, charge: 0.05, recover: [0.5, 0.7], pose: 'idle',
      cx: 80, cy: 68, ang: 0, R: T16(1), enemies: [],
      hits: () => [], ground: sRegenGround, air: sRegenAir
    },
    aura: {
      group: 'skill', label: '効いている間の輪', who: '守護・鉄壁・生気・聖域・恩寵が続くあいだ、各自の足元に', caster: 'knight', castAt: 0.1, span: 1e9, loop: 2.7, charge: 0.05, recover: [2.5, 2.6], pose: 'idle',
      cx: 80, cy: 60, ang: 0, R: T16(1), enemies: [], allies: [['hunter', 44, 70], ['mage', 116, 72], ['priest', 62, 92], ['rogue', 100, 94]],
      hits: () => [],
      ground: (t, o) => { const ts = t + 0.1; auraGround(ts, { x: o.x, y: o.y, aura: 'ward' }); ['aegis', 'bloom', 'sanct', 'grace'].forEach((k, i) => o.allies && o.allies[i] && auraGround(ts + i * 0.2, { x: o.allies[i][0], y: o.allies[i][1], aura: k })); },
      air: (t, o) => { const ts = t + 0.1; auraAir(ts, { x: o.x, y: o.y, aura: 'ward' }); ['aegis', 'bloom', 'sanct', 'grace'].forEach((k, i) => o.allies && o.allies[i] && auraAir(ts + i * 0.2, { x: o.allies[i][0], y: o.allies[i][1], aura: k })); }
    },
    /* ---- スキル技（2026-10-13 追加）。図鑑の見本と、実機の部品（aux） ---- */
    s_chain: {
      group: 'skill', label: 'チェインライトニング', who: 'スキル・敵から敵へ跳ねる雷', caster: 'mage', ramp: 'shock', castAt: 0.3, span: 0.7, loop: 1.6, charge: 0.15, recover: [0.3, 0.6], pose: 'thrust', status: 'shock',
      cx: 22, cy: 70, ang: 0, R: T16(5.5), enemies: [[64, 60], [96, 80], [124, 56], [140, 86]],
      hits: (o, e, i) => [{ t: (i + 1) * CHAIN_HOP, k: 1 }], ground: sChainGround, air: sChainAir
    },
    s_boomer: {
      group: 'skill', label: 'ブーメラン', who: 'スキル・行って戻る刃（往復で2回当たる）', caster: 'warrior', castAt: 0.3, span: 0.95, loop: 1.9, charge: 0.15, recover: [0.85, 1.0], pose: 'melee', swings: [0],
      cx: 24, cy: 70, ang: 0, R: T16(5.0), enemies: [[70, 70], [104, 72]],
      hits: (o, e) => { const f = (e[0] - o.x) / o.R, a = Math.asin(Math.sqrt(clamp(f))) ; const t1 = BOOMER_T * (1 - Math.sqrt(1 - clamp(f))); return [{ t: t1, k: 1 }, { t: BOOMER_T * 2 - t1 * 0.8, k: -1 }]; },
      ground: sBoomerGround, air: sBoomerAir
    },
    s_boomer_blade: { aux: true, span: 9, ground: () => {}, air: sBoomerBladeAir },
    s_nova: {
      group: 'skill', label: 'フロストノヴァ', who: 'スキル・周りを凍らせて止める', caster: 'mage', ramp: 'frost', castAt: 0.35, span: 0.9, loop: 2.0, charge: 0.2, recover: [0.3, 0.6], pose: 'high', status: 'chill',
      cx: 80, cy: 66, ang: 0, R: T16(2.6), enemies: [[48, 58], [114, 62], [96, 86], [60, 84]],
      hits: (o, e) => [{ t: 0.25, k: 0 }], ground: sNovaGround, air: sNovaAir
    },
    s_frozen: { aux: true, span: 1e9, ground: () => {}, air: sFrozenAir },
    s_mine: {
      group: 'skill', label: 'マイン', who: 'スキル・足元に罠を置く（踏んだ敵の周りが爆ぜる）', caster: 'warrior', ramp: 'fire', castAt: 0.3, span: 1.6, loop: 2.4, charge: 0.1, recover: [0.2, 0.4], pose: 'idle', status: 'burn',
      cx: 60, cy: 70, ang: 0, R: T16(1.9), enemies: [[92, 66], [104, 78]],
      hits: () => [{ t: 0.72, k: 2 }], ground: sMineGround, air: sMineAir
    },
    s_mine_idle: { aux: true, span: 1e9, ground: sMineIdleGround, air: () => {} },
    s_mine_boom: { aux: true, span: 0.95, ground: sMineBoomGround, air: sMineBoomAir },
    s_mark: {
      group: 'skill', label: '呪印', who: 'スキル・印の付いた敵は脆くなり、倒れると周りへ爆ぜて印を移す', caster: 'mage', ramp: 'arcane', castAt: 0.3, span: 1.4, loop: 2.2, charge: 0.2, recover: [0.3, 0.6], pose: 'thrust', status: 'arcane',
      cx: 30, cy: 70, ang: 0, R: T16(4.2), arc: 1.75, enemies: [[72, 60], [90, 76], [100, 62]],
      hits: (o, e, i) => [{ t: 0.12 + i * 0.03, k: 0 }], ground: sMarkGround, air: sMarkAir
    },
    s_marked: { aux: true, span: 1e9, ground: () => {}, air: sMarkedAir },
    s_burst_arc: { aux: true, span: 0.65, ground: sBurstArcGround, air: sBurstArcAir },
    s_vortex: {
      group: 'skill', label: 'グラビティ', who: 'スキル・渦で敵を寄せ集め、最後に弾ける', caster: 'mage', ramp: 'arcane', castAt: 0.35, span: 2.9, loop: 3.4, charge: 0.25, recover: [0.3, 0.6], pose: 'high', life: 2.2,
      cx: 30, cy: 68, ang: 0, R: T16(3.6), enemies: [[100, 52], [124, 70], [96, 88]],
      hits: () => [{ t: 2.2, k: 2 }], ground: sVortexSceneGround, air: sVortexSceneAir
    },
    s_vortex_live: { aux: true, span: 1e9, ground: sVortexGround, air: sVortexAir },
    s_turret: {
      group: 'skill', label: 'タレット', who: 'スキル・その場に砲台を置き、近くの敵を撃たせる', caster: 'warrior', ramp: 'cyan', castAt: 0.3, span: 2.5, loop: 2.6, charge: 0.1, recover: [0.2, 0.4], pose: 'idle',
      cx: 40, cy: 70, ang: 0, R: T16(6.0), enemies: [[104, 58], [120, 80]],
      hits: (o, e, i) => [0, 1, 2, 3].filter(k => k % 2 === i).map(k => ({ t: 0.38 + k * 0.45, k: 1 })), ground: sTurretSceneGround, air: sTurretSceneAir
    },
    s_turret_live: { aux: true, span: 1e9, ground: sTurretGround, air: sTurretAir },
    s_turret_shot: { aux: true, span: 0.25, ground: () => {}, air: sTurretShotAir },
    s_decoy: {
      group: 'skill', label: 'デコイ', who: 'スキル・敵の目を引く身代わり。消えるときに弾ける', caster: 'rogue', ramp: 'holy', castAt: 0.3, span: 2.3, loop: 2.8, charge: 0.1, recover: [0.2, 0.4], pose: 'idle',
      cx: 50, cy: 70, ang: 0, R: T16(2.4), enemies: [[102, 62], [110, 82]],
      hits: () => [{ t: 1.62, k: 2 }], ground: sDecoySceneGround, air: sDecoySceneAir
    },
    s_decoy_live: { aux: true, span: 1e9, ground: sDecoyGround, air: sDecoyAir },
    s_burst_holy: { aux: true, span: 0.65, ground: sBurstHolyGround, air: sBurstHolyAir },
    s_meteor: {
      glow: {col:'#ff7a2e', a:0.40, at:'center', along:0, dx:54, rx:0.9, ry:0.5, dy:-6, spin:false, fade:0.6},
      group: 'skill', label: 'メテオ', who: 'スキル・赤い円の所へ岩が落ちる（落ちるまで1秒）', caster: 'mage', ramp: 'fire', castAt: 0.35, span: 2.4, loop: 3.2, charge: 0.25, recover: [0.3, 0.6], pose: 'high', status: 'burn', sky: 120, ext: 80,
      cx: 26, cy: 72, ang: 0, R: T16(2.6), enemies: [[78, 66], [94, 78]],
      hits: () => [{ t: 1.02, k: 3, z: 6, zt: 0.3 }], ground: sMeteorSceneGround, air: sMeteorSceneAir
    },
    s_meteor_fall: { aux: true, span: 1e9, sky: 120, ext: 60, ground: sMeteorFallGround, air: sMeteorFallAir },
    s_meteor_boom: { aux: true, span: 1.25, ground: sMeteorBoomGround, air: sMeteorBoomAir },
    s_embers: { aux: true, span: 1e9, ground: sEmbersGround, air: sEmbersAir },
    s_tornado: {
      group: 'skill', label: 'トルネード', who: 'スキル・前へ進む竜巻。巻き込んだ敵を運びながら刻む', caster: 'warrior', castAt: 0.3, span: 2.3, loop: 2.8, charge: 0.15, recover: [0.3, 0.6], pose: 'melee', swings: [0], sky: 40,
      cx: 20, cy: 72, ang: 0, R: T16(1.3), enemies: [[64, 70], [100, 74]],
      hits: (o, e) => { const t0 = clamp((e[0] - o.x - 10) / 90) * 2.0; return [0, 1, 2].map(k => ({ t: t0 + k * 0.25, k: 1 })); },
      ground: sTornadoSceneGround, air: sTornadoSceneAir
    },
    s_tornado_live: { aux: true, span: 1e9, sky: 40, ground: sTornadoGround, air: sTornadoAir },
    grace_wind: { aux: true, span: 1e9, sky: 24, ext: 20, ground: graceWindGround, air: graceWindAir },


    /* ==== ボス（5F 灰の大蛙・10F ヴェラ） ==== */
    bs_toad_slam: bossScene({ label: '叩きつけ', who: '灰の大蛙（5F）・通常技', caster: 'frog', cx: 80, cy: 56, R: T16(3.55), charge: 0.85, loop: 2.5,
      allies: [['warrior', 118, 90]], pose: t => t < 0 && t > -0.25 ? { z: Math.round(8 * easeOut((t + 0.25) / 0.25)) } : t >= 0 && t < 0.12 ? { squash: 1, flash: t < 0.04 } : {},
      ground(t, o) { if (t < 0) { teleCircle(o.x, o.y, o.R, clamp((t + this.charge) / this.charge)); btChargeGround(t + this.charge, o); } else btSlamGround(t, o); },
      air(t, o) { if (t < 0) btChargeAir(t + this.charge, { ...o, life: this.charge }); else btSlamAir(t, o); } }),
    bs_toad_cleave: bossScene({ label: '薙ぎ払い', who: '灰の大蛙（5F）・通常技', caster: 'frog', cx: 38, cy: 58, R: T16(4.45), arc: 75 * Math.PI / 180, charge: 0.62, loop: 2.1,
      allies: [['warrior', 100, 74]], pose: t => t >= 0 && t < 0.1 ? { squash: 0.6 } : {},
      ground(t, o) { if (t < 0) { teleFan(o.x, o.y, o.R, o.ang, o.arc, clamp((t + this.charge) / this.charge)); btChargeGround(t + this.charge, o); } else btCleaveGround(t, o); },
      air(t, o) { if (t < 0) btChargeAir(t + this.charge, { ...o, life: this.charge }); else btCleaveAir(t, o); } }),
    bs_toad_pillars: bossScene({ label: '落石（吐き出す灰）', who: '灰の大蛙（5F）・激昂で開く', caster: 'frog', cx: 28, cy: 58, R: T16(1.7), charge: 1.05, loop: 2.8,
      spots: [[96, 44], [124, 76], [84, 90], [132, 36]], allies: [['warrior', 100, 70]], pose: t => t < 0 && t > -0.5 ? { squash: 0.3 * Math.sin((t + 0.5) * 30) } : {},
      ground(t, o) { const L = this.charge; this.spots.forEach(([x, y], i) => { if (t < 0) { teleCircle(x, y, o.R, clamp((t + L) / L)); btSpitGround(t + L, { x, y, life: L }); } else btPillarGround(t, { x, y, R: o.R }); }); if (t < 0) btChargeGround(t + L, o); },
      air(t, o) { const L = this.charge; if (t < 0) btChargeAir(t + L, { ...o, life: L }); this.spots.forEach(([x, y], i) => { if (t < 0) btSpitAir(t + L + i * 0.03, { x, y, life: L + i * 0.03, cx: o.x + 10, cy: o.y }); else btPillarAir(t, { x, y, R: o.R }); }); } }),
    bs_toad_jab: bossScene({ label: '舌（通常攻撃）', who: '灰の大蛙（5F）', caster: 'frog', cx: 46, cy: 58, R: 42, charge: 0.4, loop: 1.4,
      allies: [['warrior', 90, 66]],
      ground(t, o) { if (t >= 0) btJabGround(t, o); }, air(t, o) { if (t >= 0) btJabAir(t, o); } }),
    bs_vera_beam: bossScene({ label: '貫き', who: '空引きのヴェラ（10F・第一形態）', caster: 'vera', kind: 'ghost', cx: 18, cy: 64, R: T16(12), wide: T16(0.62), charge: 0.72, loop: 2.2,
      allies: [['warrior', 104, 70]],
      ground(t, o) { if (t < 0) { teleBand(o.x, o.y, o.ang, o.R, o.wide, clamp((t + this.charge) / this.charge)); bvChargeGround(t + this.charge, o); } else bvBeamGround(t, o); },
      air(t, o) { if (t < 0) bvChargeAir(t + this.charge, { ...o, life: this.charge }); else bvBeamAir(t, o); } }),
    bs_vera_burst: bossScene({ label: '散弾', who: '空引きのヴェラ（10F）・形の無い矢を撒く', caster: 'vera', kind: 'ghost', cx: 80, cy: 60, R: T16(1), charge: 0.5, loop: 1.9,
      allies: [['warrior', 124, 86]],
      ground(t, o) { if (t < 0) bvChargeGround(t + this.charge, o); else bvReleaseGround(t, o); },
      air(t, o) { if (t < 0) { burstTele(o, clamp((t + this.charge) / this.charge)); return; } bvReleaseAir(t, o); burstArrows(t, o, 14); } }),
    bs_vera_shot: bossScene({ label: '矢（通常攻撃）', who: '空引きのヴェラ（10F・第一形態）', caster: 'vera', kind: 'ghost', cx: 22, cy: 64, R: T16(1), charge: 0.62, loop: 1.6,
      allies: [['warrior', 132, 66]],
      ground(t, o) { if (t < 0) bvChargeGround(t + this.charge, o); },
      air(t, o) { if (t < 0) { bvChargeAir(t + this.charge, { ...o, life: this.charge }); return; } const f = t * 120; if (f < 104) bvArrowAir(t, { x: o.x + 8 + f, y: o.y - 4, ang: 0, kind: o.kind }); else hitAir(t - 0.87, { x: 132, y: 58, elem: 'frost' }); } }),
    bs_vera2_beam: bossScene({ label: '貫き（礫）', who: '礫の狩人、ヴェラ（10F・第二形態）・大岩を投げる', caster: 'vera2', kind: 'stone', cx: 18, cy: 64, R: T16(12), wide: T16(0.62), charge: 0.72, loop: 2.2, big: 2,
      allies: [['warrior', 104, 70]],
      ground(t, o) { if (t < 0) { teleBand(o.x, o.y, o.ang, o.R, o.wide, clamp((t + this.charge) / this.charge)); bvChargeGround(t + this.charge, o); } else bvBeamGround(t, o); },
      air(t, o) { if (t < 0) bvChargeAir(t + this.charge, { ...o, life: this.charge }); else bvBeamAir(t, o); } }),
    bs_vera2_burst: bossScene({ label: '散弾（礫）', who: '礫の狩人、ヴェラ（10F・第二形態）・岩盤を砕いて投げる', caster: 'vera2', kind: 'stone', cx: 80, cy: 60, R: T16(1), charge: 0.5, loop: 2.0,
      allies: [['warrior', 124, 86]],
      ground(t, o) { if (t < 0) bvChargeGround(t + this.charge, o); else bvReleaseGround(t, o); },
      air(t, o) { if (t < 0) { burstTele(o, clamp((t + this.charge) / this.charge)); return; } bvReleaseAir(t, o); burstArrows(t, o, 14); } }),
    bs_vera2_wave: bossScene({ label: '波動（礫）', who: '礫の狩人、ヴェラ（10F・第二形態）', caster: 'vera2', kind: 'stone', cx: 80, cy: 58, R: T16(4.05), charge: 0.95, loop: 3.0, big: 2,
      allies: [['warrior', 112, 88]],
      ground(t, o) { if (t < 0) { teleCircle(o.x, o.y, o.R, clamp((t + this.charge) / this.charge)); return; } const r = 18 + 83 * t; if (r < 144) bvWaveGround(t, { ...o, R: r, life: 9 }); },
      air(t, o) { if (t < 0) return; const r = 18 + 83 * t; if (t < 0.3) bvReleaseAir(t, o); if (r < 144) bvWaveAir(t, { ...o, R: r, life: 9 }); } }),
    bs_vera2_rocks: bossScene({ label: '落石（礫）', who: '礫の狩人、ヴェラ（10F）・激昂で開く・岩を投げ込む', caster: 'vera2', kind: 'stone', cx: 28, cy: 60, R: T16(1.7), charge: 1.05, loop: 2.8, big: 2,
      spots: [[96, 44], [124, 76], [84, 90], [132, 36]], allies: [['warrior', 100, 70]],
      ground(t, o) { const L = this.charge; if (t < 0) rockChargeGround(t + L, o); this.spots.forEach(([x, y]) => { if (t < 0) { teleCircle(x, y, o.R, clamp((t + L) / L)); bvRockGround(t + L, { x, y, life: L }); } else bvRockHitGround(t, { x, y, R: o.R }); }); },
      air(t, o) { const L = this.charge; if (t < 0) rockChargeAir(t + L, { ...o, life: L }); this.spots.forEach(([x, y], i) => { if (t < 0) bvRockAir(t + L + i * 0.04, { x, y, life: L + i * 0.04, cx: o.x + 8, cy: o.y - 4 }); else bvRockHitAir(t, { x, y, R: o.R }); }); } }),
    /* ---- 実機だけで使う部品（見本シーンなし） ---- */

    dgblade: { aux: true, span: 1e9, pad: 10, sky: 0, ground: () => {}, air: dgbladeAir },
    bt_charge: { aux: true, span: 5, ext: 44, pad: 8, sky: 20, ground: btChargeGround, air: btChargeAir },
    bt_slam: { aux: true, span: 1.2, pad: 20, sky: 60, ground: btSlamGround, air: btSlamAir },
    bt_cleave: { aux: true, span: 0.8, pad: 16, sky: 30, ground: btCleaveGround, air: btCleaveAir },
    bt_spit: { aux: true, span: 5, pad: 12, sky: 80, ground: btSpitGround, air: btSpitAir },
    bt_pillar: { aux: true, span: 1.2, pad: 20, sky: 50, ground: btPillarGround, air: btPillarAir },
    bt_jab: { aux: true, span: 0.4, pad: 12, sky: 14, ground: btJabGround, air: btJabAir },
    /* ==== 打ち直しのブレヒト（20F） ==== */
    bb_charge: { aux: true, span: 5, ext: 26, pad: 6, sky: 20, ground() {}, air: bbChargeAir },
    bb_tentacle: { aux: true, span: 0.4, pad: 16, sky: 16, ground: bbTentacleGround, air: bbTentacleAir },
    bb_pinch: { aux: true, span: 0.5, pad: 14, sky: 16, ground() {}, air: bbPinchAir },
    bb_slam: { aux: true, span: 0.7, pad: 18, sky: 40, ground: bbSlamGround, air: bbSlamAir },
    lg_wave: { aux: true, span: 0.78, pad: 22, sky: 4, ground: lgWaveGround, air: lgWaveAir },
    pr_cast: { aux: true, span: 0.7, ext: 24, pad: 12, sky: 64, ground() {}, air: prCastAir },
    mw_out: { aux: true, span: 1.0, ext: 36, pad: 16, sky: 40, ground: mwOutGround, air: mwOutAir },
    mw_in: { aux: true, span: 1.35, ext: 36, pad: 16, sky: 56, ground: mwInGround, air: mwInAir },
    pr_mend: { aux: true, span: 1.4, pad: 16, sky: 40, ground() {}, air: prMendAir },
    bb_cleave: { aux: true, span: 0.32, pad: 14, sky: 16, ground() {}, air: bbCleaveAir },
    bb_anvil: { aux: true, span: 0.7, pad: 30, sky: 50, ground: bbAnvilGround, air: bbAnvilAir },
    bb_land: { aux: true, span: 0.8, pad: 60, sky: 50, ground: bbLandGround, air: bbLandAir },
    bb_ff: { aux: true, span: 0.4, ext: 40, pad: 6, sky: 30, ground() {}, air: bbFFAir },
    bb_spin: { aux: true, span: 1e9, pad: 8, sky: 10, ground() {}, air: bbSpinAir },
    bb_fly: { aux: true, span: 1e9, ext: 44, pad: 6, sky: 40, ground: bbFlyGround, air: bbFlyAir },
    bb_purge: { aux: true, span: 2.6, ext: 76, pad: 8, sky: 70, ground: bbPurgeGround, air: bbPurgeAir },
    bb_merge: { aux: true, span: 1.4, pad: 40, sky: 60, ground: bbMergeGround, air: bbMergeAir },
    bb_death: { aux: true, span: 4.0, ext: 60, pad: 8, sky: 150, ground: bbDeathGround, air: bbDeathAir },
    /* ==== 遺構のヒル（15F） ==== */
    bl_charge: { aux: true, span: 5, pad: 10, sky: 20, ground: blChargeGround, air: blChargeAir },
    bl_spit: { aux: true, span: 5, ext: 16, pad: 12, sky: 90, ground: blSpitGround, air: blSpitAir },
    bl_stonehit: { aux: true, span: 0.9, pad: 16, sky: 40, ground: blStoneHitGround, air: blStoneHitAir },
    bl_rubble: { aux: true, span: 1e9, ext: 14, pad: 6, sky: 8, ground: blRubble, air() {} },
    bl_venom: { aux: true, span: 0.9, pad: 20, sky: 24, ground: blVenomGround, air: blVenomAir },
    bl_pool: { aux: true, span: 1e9, pad: 6, sky: 6, ground: blPool, air() {} },
    bl_bite: { aux: true, span: 0.5, pad: 20, sky: 24, ground: blBiteGround, air: blBiteAir },
    bl_choke: { aux: true, span: 0.7, ext: 44, pad: 8, sky: 12, ground() {}, air: blChokeAir },
    bl_egg: { aux: true, span: 1e9, ext: 10, pad: 6, sky: 8, ground() {}, air: blEgg },
    bl_eggland: { aux: true, span: 0.35, ext: 20, pad: 6, sky: 12, ground() {}, air: blEggLandAir },
    bl_hatch: { aux: true, span: 0.55, ext: 34, pad: 8, sky: 30, ground() {}, air: blHatchAir },
    bl_boulder: { aux: true, span: 1e9, ext: 60, pad: 8, sky: 12, ground: blBoulderGround, air: blBoulderAir },
    bl_shatter: { aux: true, span: 0.9, pad: 20, sky: 60, ground: blShatterGround, air: blShatterAir },
    bl_shard: { aux: true, span: 1e9, ext: 14, pad: 4, sky: 6, ground() {}, air: blShardAir },
    bv_charge: { aux: true, span: 5, ext: 40, pad: 8, sky: 16, ground: bvChargeGround, air: bvChargeAir },
    bv_beam: { aux: true, span: 1.4, pad: 24, sky: 20, ground: bvBeamGround, air: bvBeamAir },
    bv_release: { aux: true, span: 0.9, ext: 56, pad: 12, sky: 16, ground: bvReleaseGround, air: bvReleaseAir },
    bv_arrow: { aux: true, span: 1e9, ext: 24, pad: 4, sky: 4, ground() {}, air: bvArrowAir },
    bv_wave: { aux: true, span: 1e9, pad: 14, sky: 36, ground: bvWaveGround, air: bvWaveAir },
    bv_rock: { aux: true, span: 5, ext: 20, pad: 10, sky: 90, ground: bvRockGround, air: bvRockAir },
    bv_rockhit: { aux: true, span: 1.1, pad: 16, sky: 40, ground: bvRockHitGround, air: bvRockHitAir },
    n_swing: { aux: true, span: 0.3, ext: 44, pad: 8, ground: swingGround, air: swingAir },
    n_hit: { aux: true, span: 0.5, ext: 12, pad: 8, ground() {}, air: hitAir },
    n_shot: { aux: true, span: 1e9, ext: 12, pad: 6, ground() {}, air: shotAirN },
    u_ward_on: { aux: true, span: 0.8, ext: 16, pad: 8, sky: 24, ground() {}, air: wardOn },
    u_aegis_on: { aux: true, span: 1.0, ext: 16, pad: 8, sky: 20, ground() {}, air: aegisOn },
    u_rally_on: { aux: true, span: 0.9, ext: 16, pad: 8, sky: 24, ground() {}, air: rallyOn },
    u_bloom_on: { aux: true, span: 1.0, ext: 16, pad: 8, sky: 24, ground() {}, air: bloomOn },
    a_bulwark_on: { aux: true, span: 1.3, ext: 16, pad: 8, sky: 28, ground() {}, air: bulwarkOn },
    a_grace_on: { aux: true, span: 0.9, ext: 16, pad: 8, sky: 24, ground() {}, air: graceOn },
    u_ruin_hit: { aux: true, span: 1.0, ext: 24, pad: 10, sky: 110, ground: ruinHitGround, air: ruinHitAir },
    /* 大技のレベルで出る部品（2026-11-07） */
    u_blink_burst: { aux: true, span: 0.6, ext: 40, pad: 10, sky: 20, ground: uBlinkBurstGround, air: uBlinkBurstAir },
    u_ward_break:  { aux: true, span: 0.6, ext: 36, pad: 10, sky: 24, ground: uWardBreakGround, air: uWardBreakAir },
    u_aegis_burst: { aux: true, span: 0.9, ext: 76, pad: 16, sky: 24, R: T16(3.0), ground: uAegisBurstGround, air: uAegisBurstAir },
    u_ruin_fin:    { aux: true, span: 1.0, ext: 84, pad: 12, sky: 110, ground: ruinHitGround, air: (t, o) => { o.big = true; ruinHitAir(t, o); } },   // 裂天 Lv.5 の締め（輪が大きいので枠も大きい）
    u_ruin_rift:   { aux: true, span: 2.4, ext: 110, pad: 10, sky: 140, ground() {}, air: uRuinRiftAir },
    aura_on: { aux: true, span: 1e9, ext: 14, pad: 6, sky: 16, ground: auraGround, air: auraAir },
    bwshot: { aux: true, span: 0.45, ground() {}, air: bwshotAir },
    bwrain_hit: { aux: true, span: 0.5, ground() {}, air: (t, o) => rainHit(o.x, o.y, t) },
    a_rain_hit: { aux: true, span: 0.5, ground() {}, air: (t, o) => rainHit(o.x, o.y, t) },
    bwrain_arrow: { aux: true, span: 1, ground: (t, o) => rainRing(o.x, o.y, o.fall != null ? o.fall : t), air: (t, o) => rainArrow(o.x, o.y, o.fall != null ? o.fall : t) }
  };
  const GROUPS = [['archmage', '大魔導士'], ['staff', '杖'], ['sword', '剣'], ['great', '大剣'], ['dagger', '短剣'], ['axe', '斧'], ['spear', '槍'], ['bow', '弓'], ['mace', '戦鎚'], ['normal', '通常攻撃'], ['ult', '大技'], ['ally', '仲間の大技'], ['skill', 'スキル技'], ['boss', 'ボスの攻撃（5F・10F）']];

  function timeline(key) {
    const d = DEFS[key];
    const cs = d.castAt - d.charge, recS = d.castAt + d.recover[0], recE = d.castAt + d.recover[1];
    return { loop: d.loop, phases: [['IDLE', 0, cs], ['CHARGE', cs, d.castAt], ['CAST', d.castAt, recS], ['RECOVER', recS, recE], ['IDLE', recE, d.loop]] };
  }
  function phaseAt(key, ts) { for (const p of timeline(key).phases) if (ts >= p[1] && ts < p[2]) return p[0]; return 'IDLE'; }

  /* ---------- ポーズ ---------- */
  function poseFor(d, ts, o) {
    const tq = q12(ts), tc = tq - (d.castAt - d.charge), t = tq - d.castAt;
    const pose = { bob: 0, lift: 0, fwd: 0, sway: 0, rim: 0, rimCol: d.rimCol || P.W, gemFlash: 0, dx: 0, dy: 0, z: 0, ghost: 1, hidden: false, face: 1 };
    const recS = d.recover[0], recE = d.recover[1];
    const staff = d.pose === 'thrust' || (d.pose === 'high' && SPR[d.caster].stf.length);
    if (d.pose === 'idle') { pose.bob = Math.floor(tq * 4) & 1; return pose; }
    if (d.pose === 'revive') {                                              // 倒れている → 光で立つ
      if (t < 0.1) { pose.ghost = 0.45; pose.bob = 1; pose.dy = 1; return pose; }
      if (t < 0.3) { pose.z = Math.round(3 * Math.sin(Math.PI * (t - 0.1) / 0.2)); pose.rim = 1; pose.rimCol = P.ho0; return pose; }
      pose.bob = Math.floor(tq * 4) & 1; return pose;
    }
    if (tc < 0 || t > recE) { pose.bob = Math.floor(tq * 4) & 1; if ((d.pose === 'dash' || d.pose === 'blink') && t > recE) pose.dx = Math.round(o.R);
      if (d.pose === 'back' && t > recE) pose.dx = -d.backPx; if (d.pose === 'walk' && t > recE) pose.dx = Math.round(o.R); return pose; }
    if (t < 0) {                                                         // 溜め
      const p = clamp(tc / d.charge);
      if (staff) { pose.lift = Math.round(3 * easeOut(p)); pose.rim = p; pose.gemFlash = (Math.floor(tq * ANIM_FPS) & 1) ? 2 : 1; }
      else { pose.bob = 1; pose.dx = -1; }
      return pose;
    }
    if (d.pose === 'blink') { const p = clamp(t / d.dashT); pose.dx = Math.round(o.R * easeOut(p)); pose.ghost = p < 1 ? ((Math.floor(t * 24) & 1) ? 0.45 : 0.75) : 1; pose.sway = p < 1 ? -1 : 0; return pose; }
    if (d.pose === 'dash') { pose.dx = Math.round(o.R * clamp(t / 0.06)); pose.sway = t < 0.2 ? -1 : 0; if (t > recS) pose.bob = Math.floor(tq * 4) & 1; return pose; }
    /* 残影：前を斬ってから後ろへ跳ぶ（跳ぶあいだは半透明） */
    if (d.pose === 'back') { const p = clamp((t - 0.08) / 0.14); if (t < 0.08) { pose.dx = 2; pose.sway = -1; } else pose.dx = -Math.round(d.backPx * easeOut(p)); pose.ghost = p > 0 && p < 1 ? 0.6 : 1; pose.z = Math.round(3 * Math.sin(Math.PI * p)); return pose; }
    /* ベアクラッシュ：前へ歩く（1歩ごとに上下） */
    if (d.pose === 'walk') { pose.dx = Math.round(o.R * clamp(t / d.walkT)); pose.bob = t < d.walkT ? (Math.floor(t * 8) & 1) : 0; pose.sway = t < d.walkT ? -1 : 0; return pose; }
    if (d.pose === 'spin' && t < d.spinEnd) { pose.face = (Math.floor(t * 16) & 1) ? -1 : 1; pose.bob = 1; return pose; }
    if (d.pose === 'mirage') { pose.ghost = t < d.life ? ((Math.floor(t * 12) & 1) ? 0.45 : 0.7) : 1; return pose; }
    if (d.pose === 'dragoon') {
      if (t < 0.08) { pose.z = Math.round(8 * t / 0.08); return pose; }
      if (t < DRAGOON_T) { pose.hidden = true; return pose; }
      const [lx, ly] = dragoonLanding(o); pose.dx = Math.round(lx - 10 - d.cx); pose.dy = Math.round(ly + 2 - d.cy); pose.bob = t < DRAGOON_T + 0.15 ? 1 : 0; return pose;
    }
    if (t < recS) {                                                      // 放つ
      if (staff) {
        if (d.pose === 'high') { pose.lift = 3; } else { pose.lift = 1; pose.fwd = 1; }
        pose.sway = t < 0.25 ? -1 : 0; pose.rim = (Math.floor(tq * ANIM_FPS) % 3 === 0) ? 0.7 : 1; pose.gemFlash = t < 0.25 ? 2 : 1;
        return pose;
      }
      for (const s of (d.swings || [0])) if (t >= s && t < s + 0.1) { pose.dx = 2; pose.sway = -1; }
      return pose;
    }
    const p = clamp((t - recS) / Math.max(0.01, recE - recS));             // 戻る
    if (staff) { const from = d.pose === 'high' ? 3 : 1; pose.lift = Math.round(from * (1 - p)); pose.fwd = d.pose === 'high' ? 0 : (p < 0.5 ? 1 : 0); pose.rim = 1 - p; }
    if (d.pose === 'dragoon') { const [lx, ly] = dragoonLanding(o); pose.dx = Math.round((lx - 10 - d.cx) * (1 - p)); pose.dy = Math.round((ly + 2 - d.cy) * (1 - p)); pose.ghost = p > 0.2 && p < 0.9 ? 0.5 : 1; }
    return pose;
  }

  /* ---------- 見本の敵の反応（当たりの時刻から） ---------- */
  function enemyState(d, i, e, t, o) {
    const st = { t: Math.max(0, t), flash: 0, kx: 0, ky: 0, z: 0 };
    if (t < 0) return st;
    const hs = d.hits(o, e, i);
    let first = Infinity;
    const [sx0, sy0] = [o.x, o.y];
    for (const h of hs) {
      const b = t - h.t; if (b < 0) continue;
      first = Math.min(first, h.t);
      if (b < 0.045) st.flash = 1;
      const src = h.src || [sx0, sy0], dx = e[0] - src[0], dy = e[1] - src[1], dist = Math.hypot(dx, dy) || 1, k = (h.k || 0) * easeOut(clamp(b / 0.1));
      st.kx += dx / dist * k; st.ky += dy / dist * k * 0.7;
      if (h.z) st.z = Math.max(st.z, h.z * Math.sin(Math.PI * clamp(b / (h.zt || 0.3))));
    }
    const back = clamp((t - d.recover[1] - 0.15) / 0.3);
    st.kx *= 1 - back; st.ky *= 1 - back;
    if (t >= first && t < d.recover[1] + 0.4) {
      if (d.status === 'burn') st.burn = t < (d.life || 0.6) + 0.4;
      if (d.status === 'chill') st.chill = true;
      if (d.status === 'shock') st.shock = t - first < 0.5;
      if (d.status === 'arcane') { st.shock = t - first < 0.9; st.outline = P.ar1; }
    }
    return st;
  }
  function drawSceneFloor() {
    const u = CUR.u32, W = CUR.W;
    for (let y = 0; y < CUR.h; y++) for (let x = 0; x < CUR.w; x++) {
      let c = floorTile[(y & 15) * 16 + (x & 15)];
      if (y < 10) c = FLOOR.wall; else if (y === 10) c = FLOOR.edge;
      u[y * W + x] = c;
    }
  }
  function sceneO(key, d, gx, gy) {
    const o = d._o || (d._o = {});
    Object.assign(o, { x: d.cx, y: d.cy, R: d.R, ang: d.ang || 0, arc: d.arc || 0, life: d.life || 0, gx, gy, skyY: 0, charge: d.charge,
                       targets: d.enemies, healR: d.healR, allies: d.allies ? d.allies.map(a => [a[1], a[2]]) : null, cx: null, cy: null, tx: null, ty: null,
                       kind: d.kind, elem: d.elem, wide: d.wide || 0 });
    if (d.at) { o.x = d.at[0]; o.y = d.at[1]; }
    if (key === 'collapse') Object.assign(o, { x: d.target[0], y: d.target[1], cx: d.cx, cy: d.cy });
    if (d.target === 0) { const e = d.enemies[0]; o.tx = e[0]; o.ty = e[1]; if (key === 'spdragoon') { o.tx = e[0] - 10; o.ty = e[1] + 2; } }
    if (d.rainAt) { o.tx = d.rainAt[0]; o.ty = d.rainAt[1]; if (!o._rain) o._rain = rainArrows(o); }
    if (key === 'stbolt' && !o._strikes) o._strikes = boltStrikes(o);
    return o;
  }
  /* 見本シーンを 160x112 のバッファに描いて ctx にぴったり（整数倍優先）貼る */
  function scene(ctx, key, age) {
    const d = DEFS[key]; if (!d || d.aux) return;
    const ts = ((age % d.loop) + d.loop) % d.loop, t = ts - d.castAt;
    CUR = SCENE_BUF; SCENE_MODE = true; SX = 0; SY = 0;
    prep(SCENE_BUF, SCENE_W, SCENE_H);
    const fr = Math.floor(ts * ANIM_FPS);
    let shake = 0;
    if (key === 'collapse') { const ti = t - COLLAPSE_IMPACT; if (ti >= 0 && ti < 0.3) shake = ti < 0.1 ? 2 : 1; }
    if (key === 'sticicle') { const b = t - 0.4 - ICE_TRAVEL; if (b >= 0 && b < 0.12) shake = 1; }
    for (const [at, amp] of (d.shake || [])) if (t >= at && t < at + 0.16) shake = Math.max(shake, t < at + 0.08 ? amp : 1);
    drawSceneFloor();
    const shx = shake ? ((fr & 1) ? shake : -shake) : 0, shy = shake && fr % 3 === 0 ? shake : 0;
    const o0 = d._o || {};
    const pose = d.boss ? { bob: 0, lift: 0, fwd: 0, sway: 0, rim: 0, dx: 0, dy: 0, z: 0, face: 1 }
                        : poseFor(d, ts, Object.assign(o0, { x: d.cx, y: d.cy, R: d.R, ang: d.ang || 0, tx: o0.tx, ty: o0.ty }));
    const s = SPR[d.caster], face = pose.face || 1;
    const gx = Math.round(d.cx + pose.dx) - 8 + (face > 0 ? s.gem[0] : 15 - s.gem[0]) + pose.fwd, gy = Math.round(d.cy + pose.dy) - 13 - Math.round(pose.z) + s.gem[1] - pose.lift + pose.bob;
    const o = sceneO(key, d, gx, gy);
    d.ground(t, o);
    // キャラと敵を足元の y で並べて描く
    const actors = d.enemies.map((e, i) => [e[1], () => drawEnemy(e[0], e[1], enemyState(d, i, e, t, o))]);
    (d.allies || []).forEach(([k, ax, ay]) => actors.push([ay, () => drawCaster(k, ax, ay, { bob: Math.floor(ts * 4) & 1, lift: 0, fwd: 0, sway: 0, rim: 0, rimCol: P.W, face: 1 })]));
    if (d.boss) actors.push([d.cy + SPR[d.caster].map.length / 2 - 2, () => drawSprite(d.caster, d.cx, d.cy, (d.pose && d.pose(t)) || {})]);
    else actors.push([d.cy + pose.dy, () => {
      if (d.pose === 'mirage' && t >= 0 && t < d.life) {                   // 左右にずれた残像
        const side = (Math.floor(t * 12) & 1) ? 1 : -1;                  // 左右に交互に一枚ずつ
        drawCaster(d.caster, d.cx + side * 6, d.cy, { ...pose, ghost: 0.5 });
      }
      drawCaster(d.caster, d.cx, d.cy, pose);
    }]);
    actors.sort((a, b) => a[0] - b[0]).forEach(a => a[1]());
    if (MAGIC[key]) chargeFx(ts - (d.castAt - d.charge), d.charge + 0.05, gx, gy, RAMP[d.ramp || 'arcane']);
    else if (!d.boss && t < 0 && t > -d.charge && (fr & 1)) { plus(gx, gy, P.W, 2); px(gx, gy, P.ac0); }     // 刃のきらめき
    d.air(t, o);
    blit(ctx, SCENE_BUF, shx, shy, ctx.canvas.width, ctx.canvas.height, true);
  }
  /* fit=true のときは dx,dy を「揺れ（ドット単位）」として扱う */
  /* ---------- 空気ににじむ光（炎系） ----------
     最初は「同じ絵を少し大きく加算で重ねる」で出していたが、それだと
     **炎そのものが二重になって形が濁る**（暗い煙まで明るくなる）。
     光っているのは炎の形ではなく、炎のまわりの空気なので、
     ぼかした丸を1枚、炎の下に薄く置くほうが素直に出る。

     丸は色ごとに1回だけ焼いて使い回す。毎フレームやる仕事は drawImage 1回だけで、
     キャンバスの blur フィルタ（全画面の塗り直し＝端のぼかしで実測した重さ）は使わない。 */
  const glowCache = new Map();
  function glowSprite(col) {
    let cv = glowCache.get(col); if (cv) return cv;
    const N = 96, r = parseInt(col.slice(1, 3), 16), g = parseInt(col.slice(3, 5), 16), b2 = parseInt(col.slice(5, 7), 16);
    cv = document.createElement('canvas'); cv.width = cv.height = N;
    const c = cv.getContext('2d');
    const rg = c.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
    // 中心をベタ白にしない。芯はドット絵側が持っているので、ここは「まわりの空気」だけ
    rg.addColorStop(0.00, `rgba(${r},${g},${b2},0.85)`);
    rg.addColorStop(0.28, `rgba(${r},${g},${b2},0.42)`);
    rg.addColorStop(0.58, `rgba(${r},${g},${b2},0.14)`);
    rg.addColorStop(1.00, `rgba(${r},${g},${b2},0)`);
    c.fillStyle = rg; c.fillRect(0, 0, N, N);
    glowCache.set(col, cv); return cv;
  }
  /* sx,sy … 画面座標、rx,ry … 半径（画面px）、rot … 傾き（ラジアン）。
     **正円にしない。** 炎は扇だったり帯だったり地面の輪だったりで、
     形はどれも横長か平たい。正円を置くと炎の無い所まで光ってしまうので、
     効果の届く範囲に合わせて潰す。焼いた丸を縦横ばらばらに引き伸ばすだけなので、
     楕円にしても仕事は増えない（drawImage 1回のまま）。 */
  function paintGlow(ctx, sx, sy, rx, ry, col, a, rot) {
    if (!(rx > 1) || !(ry > 0.5) || !(a > 0)) return;
    const cv = glowSprite(col);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = a;
    ctx.imageSmoothingEnabled = true;
    ctx.translate(sx, sy);
    if (rot) ctx.rotate(rot);
    ctx.drawImage(cv, 0, 0, cv.width, cv.height, -rx, -ry, rx * 2, ry * 2);
    ctx.restore();
  }
  /* ---------- 貼り付けに使う画用紙は、1フレームの中で使い回さない ----------
     以前は全部の効果が同じ1枚（b.cv）に書いては drawImage で貼っていた。iPhone の Safari では
     drawImage が「その時点の中身」ではなく**後で書き換えた中身**を貼ることがあり、
     同じフレームで後から描いた当たりの火花（n_hit）が、先に貼った振りの絵（n_swing）の
     枠の中にも出ていた——主人公から左上へ2マスほどの何も無い所に、もう1つ火花が出る
     （報告「ヒットエフェクトがズレている」5回目。枠の左上からの位置が
     振りの枠と一致した：(20,34)−(52,66) ドット × 1.875 ≒ 左へ60・上へ60px）。
     貼るたびに別の画用紙へ移してから貼る。画用紙はフレームの頭で先頭から使い直す。 */
  const POOL = [], POOL_MAX = 64; let poolI = 0;
  (function resetPool() { poolI = 0; if (typeof requestAnimationFrame === 'function') requestAnimationFrame(resetPool); })();
  function sheet(w, h) {
    if (poolI >= POOL_MAX) poolI = 0;
    let c = POOL[poolI];
    if (!c) { c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); c._x = c.getContext('2d'); POOL[poolI] = c; }
    poolI++;
    if (c.width < w || c.height < h) { c.width = Math.max(c.width, w); c.height = Math.max(c.height, h); c._x = c.getContext('2d'); }
    return c;
  }
  function blit(ctx, b, dx, dy, dw, dh, fit) {
    const sc = sheet(b.w, b.h);
    sc._x.putImageData(b.img, 0, 0, 0, 0, b.w, b.h);
    b = { w: b.w, h: b.h, cv: sc };
    ctx.save(); ctx.imageSmoothingEnabled = false;
    if (fit) {
      const kf = Math.min(dw / b.w, dh / b.h); let k = Math.floor(kf);
      if (k < 1 || k < kf * 0.8) k = kf;
      const ww = Math.round(b.w * k), hh = Math.round(b.h * k);
      ctx.fillStyle = '#0d0c12'; ctx.fillRect(0, 0, dw, dh);
      ctx.drawImage(b.cv, 0, 0, b.w, b.h, Math.round((dw - ww) / 2 + dx * k), Math.round((dh - hh) / 2 + dy * k), ww, hh);
    } else ctx.drawImage(b.cv, 0, 0, b.w, b.h, dx, dy, dw, dh);
    ctx.restore();
  }

  /* ============================================================
     実機用：効果だけを描く。
     x,y       … 画面座標（術者の足元。崩落は着弾点）
     scale     … TS/48（今の実機と同じ）。1 ドット = 3*scale 画面px
     range     … マス。life … 持続秒（フレイム・ライトニング・ダンシングソード・ミラージュ）
     age       … 発動からの実時間（持続技も周期で割らずに渡す）
     layer     … 'ground'（キャラの下）/'air'（キャラの上）/'all'
     tx,ty     … 狙いの画面座標（アッパー・ドラグーン・アローレイン）
     casterX,casterY … 崩落の術者の画面座標（足元の魔法陣と光の柱）
     orbitA    … ダンシングソードの今の角度（当たり判定と同じ f.a）
     fall      … アローレインの矢1本の落ち具合 0..1
     ============================================================ */
  const GAME_O = {};
  const SKY = { stbolt: 72, collapse: 130, spdragoon: 90, gtupper: 60, bwrain: 60, a_rain: 60, u_ruin: 140, s_revive: 110, u_rally: 40, u_bloom: 40,
                u_ward: 24, u_aegis: 24, a_bulwark: 32, a_grace: 24, a_sanct: 34, a_field: 24, u_quake: 24, u_blaze: 64 };
  function span(id) { const d = DEFS[id]; return d ? d.span : 0; }
  function renderEffect(ctx, p) {
    const id = p.id, d = DEFS[id], age = p.age || 0;
    if (!d || age < 0 || age > d.span) return;
    const k = 3 * (p.scale || 1);
    const R = Math.round((p.range != null ? p.range : (d.R || TILE) / TILE) * TILE);
    const toBuf = (sx, sy, ox, oy) => [ox + (sx - p.x) / k, oy + (sy - p.y) / k];
    let ext = d.ext != null ? (id === 'n_swing' ? Math.max(d.ext, R + 8) : d.ext) : Math.max(R, d.healR || 0, 24);
    if (p.tx != null) ext = Math.max(ext, Math.hypot(p.tx - p.x, p.ty - p.y) / k + 20);
    if (p.casterX != null) ext = Math.max(ext, Math.hypot(p.casterX - p.x, p.casterY - p.y) / k + 20);
    if (p.pts) for (const q of p.pts) ext = Math.max(ext, Math.hypot(q[0] - p.x, q[1] - p.y) / k + 20);
    const pad = d.pad != null ? d.pad : 26, sky = d.sky != null ? d.sky : (SKY[id] || 14);
    const w = Math.ceil(2 * (ext + pad)), h = Math.ceil(2 * (ext + pad) + sky), ox = Math.ceil(ext + pad), oy = Math.ceil(ext + pad + sky);
    CUR = FX_BUF; SCENE_MODE = false; SX = 0; SY = 0;
    prep(FX_BUF, w, h);
    const o = GAME_O;
    for (const key in o) delete o[key];
    const ang = p.angle || 0;
    Object.assign(o, { x: ox, y: oy, R, ang, arc: d.arc || 0, life: p.life != null ? p.life : (d.life || 0), skyY: 4, charge: 0,
                       gx: ox + Math.round(Math.cos(ang) * 6), gy: oy - 9, targets: null, healR: d.healR, orbitA: p.orbitA, fall: p.fall, angles: p.angles,
                       arrows: false, shots: false, kind: p.kind || d.kind, elem: p.elem || d.elem, target: p.target, aura: p.aura, ring: p.ring || 0,
                       wide: p.wide != null ? p.wide * TILE : (d.wide || 0), seed: p.seed || 0,
                       hitR: p.hitR != null && Number.isFinite(p.hitR) ? Math.round(p.hitR * TILE) : null });
    if (p.arc != null) o.arc = p.arc;
    if (p.pts) o.pts = p.pts.map(q => toBuf(q[0], q[1], ox, oy));
    if (p.o) Object.assign(o, p.o);                 // 技ごとの追加の引数（地雷が張れたか・砲台がいつ撃ったか など）
    if (p.isFloor) o.floor = (bx, by) => p.isFloor(p.x + (bx - ox) * k, p.y + (by - oy) * k);   // 床かどうか（画面座標で聞く）
    if (p.tx != null) { const [a, b] = toBuf(p.tx, p.ty, ox, oy); o.tx = a; o.ty = b; }
    if (p.casterX != null && id !== 'collapse') { const [a, b] = toBuf(p.casterX, p.casterY, ox, oy); o.cx = a; o.cy = b; }
    if (id === 'collapse') { o.gx = null; if (p.casterX != null) { const [a, b] = toBuf(p.casterX, p.casterY, ox, oy); o.cx = a; o.cy = b; o.gx = a + 5; o.gy = b - 12; } }
    if (id === 'stbolt') o.gx = null;
    const layer = p.layer || 'all';
    /* にじむ光は**ドット絵より先に**敷く（上に重ねると絵が白く飛ぶ）。
       g.at    … 'gem'（杖先）か 'center'（効果の中心）
       g.along … そこから o.ang へ R の何割進んだ所   g.dx,g.dy … 微調整（ドット）
       g.rx,g.ry … R に対する半径の割合。**進む向きが rx、その横が ry。**
                   正円にしたい時だけ g.r ひとつで済ませられる
       g.spin  … false で傾けない（地面に敷く輪のように、向きに関係なく形が決まる物）
       g.puff  … 呼吸でふくらむ割合   g.fade … 消え際で薄くする秒数 */
    const g = d.glow;
    if (g && layer !== 'air') {
      const life = o.life || d.span;
      const env = g.fade ? Math.min(1, Math.max(0, (life + g.fade - age) / g.fade)) : 1;
      if (env > 0.02) {
        const ax = g.at === 'gem' && o.gx != null ? o.gx : o.x;
        const ay = g.at === 'gem' && o.gy != null ? o.gy : o.y;
        const bx = ax + Math.cos(ang) * R * (g.along || 0) + (g.dx || 0);
        const by = ay + Math.sin(ang) * R * (g.along || 0) * 0.85 + (g.dy || 0);
        const puff = g.puff ? 1 + g.puff * Math.sin(age * 9.1) : 1;
        const grx = R * (g.rx != null ? g.rx : (g.r || 0.8)) * k * puff;
        const gry = R * (g.ry != null ? g.ry : (g.r || 0.8)) * k * puff;
        paintGlow(ctx, p.x + (bx - ox) * k, p.y + (by - oy) * k,
                  grx, gry, g.col, g.a * env, g.spin === false ? 0 : ang);
      }
    }
    if (layer !== 'air') d.ground(age, o);
    if (layer !== 'ground') d.air(age, o);
    blit(ctx, FX_BUF, Math.round(p.x - ox * k), Math.round(p.y - oy * k), Math.round(w * k), Math.round(h * k), false);
  }

  window.PixelArtFx = Object.freeze({
    keys: Object.keys(DEFS).filter(k => !DEFS[k].aux), groups: GROUPS, defs: DEFS, palette: HEX,
    magic: MAGIC, timeline, phaseAt, scene, renderEffect, span,
    impact: { collapse: COLLAPSE_IMPACT }, size: { w: SCENE_W, h: SCENE_H }
  });
})();
