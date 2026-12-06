#!/usr/bin/env python3
"""爆発エフェクトのドット絵（大爆発 / 小さな炸裂 / 火柱の根元）を決定的に生成する。

出力:
  assets/sprites/fx/explosion-{big,small,pillar}.png/.json   横一列のコマ送りシート（透明背景）
  output/explosion-preview.gif / explosion-preview-slow.gif  見本（6倍・nearest）
  output/explosion-frames.png                                 全コマ一覧
手続きで形を作る。乱数は固定シード。アンチエイリアスなし・半透明なし・色の境目は 2x2 の整列ディザか段。
  python3 tools/explosion_px.py
"""
import json, math, os, random
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_SPR = os.path.join(ROOT, 'assets/sprites/fx')
OUT = os.path.join(ROOT, 'output')

# パレット（index.html の #fff7dc #ffe08a #ffc24a #ff9a5a #ff6a5a と BREAK 火花の金に合わせた）
PAL = {
    'W': (255, 247, 220),   # 白い閃光
    'Y': (255, 224, 138),   # 黄
    'Z': (255, 194, 74),    # 濃い黄
    'O': (255, 154, 90),    # 橙
    'o': (240, 112, 60),    # 濃い橙
    'R': (214, 70, 58),     # 赤
    'D': (150, 40, 52),     # 暗赤
    'd': (92, 28, 48),      # 暗赤（最暗）
    's1': (122, 108, 134),  # 煙（明）紫がかった灰
    's2': (88, 76, 104),
    's3': (58, 50, 74),
    's4': (40, 34, 54),
    'k1': (38, 30, 36),     # 焦げ跡
    'k2': (24, 20, 28),
}
FIRE = ['W', 'Y', 'Z', 'O', 'o', 'R', 'D', 'd']      # 熱い→冷たい
SMOKE = ['s1', 's2', 's3', 's4']

B4 = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
def bayer(x, y):
    return (B4[y & 3][x & 3] + 0.5) / 16.0


class Canvas:
    def __init__(s, w, h):
        s.w, s.h = w, h
        s.p = {}
    def put(s, x, y, k):
        if 0 <= x < s.w and 0 <= y < s.h:
            s.p[(x, y)] = k
    def image(s):
        im = Image.new('RGBA', (s.w, s.h), (0, 0, 0, 0))
        px = im.load()
        for (x, y), k in s.p.items():
            px[x, y] = PAL[k] + (255,)
        return im
    def despeckle(s, keep=()):
        """上下左右に隣のない孤立ドットを消す（火の粉 keep は残す）"""
        for xy in [q for q in s.p if q not in keep]:
            x, y = xy
            if not any((x + dx, y + dy) in s.p for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, 1), (1, -1), (-1, -1))):
                del s.p[xy]


def lobes(rng, n=5):
    return [(rng.uniform(0.4, 1.0) / (i + 1) ** 0.5, rng.uniform(1.0, 4.0) * (i + 1) * 0.7, rng.uniform(0, 6.28))
            for i in range(n)]
def radial(lb, th):
    return 1.0 + sum(a * math.sin(f * th + p) for a, f, p in lb) * 0.28


def fire_blob(cv, cx, cy, R, heat, lb, erode=0.0, nz=None, sy=1.0, band=0.1, floor_cut=None):
    """cx,cy 中心 / R 半径 / heat 中心の熱さ(0..1) / erode 外周を千切る量"""
    r = int(R * 1.6) + 2
    for y in range(int(cy) - r, int(cy) + r + 1):
        for x in range(int(cx) - r, int(cx) + r + 1):
            if floor_cut is not None and y > floor_cut:
                continue
            dx, dy = x + 0.5 - cx, (y + 0.5 - cy) / sy
            d = math.hypot(dx, dy)
            Rl = R * radial(lb, math.atan2(dy, dx))
            if d >= Rl:
                continue
            u = d / Rl                              # 0 中心 .. 1 縁
            if erode and nz is not None and u > 0.45:
                # 縁ほど千切れる。ノイズ＋整列ディザで塊ごと欠ける
                if nz(x, y) + bayer(x, y) * 0.35 < erode * (u - 0.2) * 1.8:
                    continue
            h = heat - u * 0.95 + (bayer(x, y) - 0.5) * band
            idx = 0
            for i, t in enumerate((0.88, 0.7, 0.54, 0.4, 0.28, 0.16, 0.05)):
                if h >= t:
                    idx = i; break
            else:
                idx = 7
            cv.put(x, y, FIRE[idx])


def smoke_blob(cv, cx, cy, R, dens, lb, shade=0, sy=1.0, above=None):
    r = int(R * 1.5) + 2
    for y in range(int(cy) - r, int(cy) + r + 1):
        for x in range(int(cx) - r, int(cx) + r + 1):
            dx, dy = x + 0.5 - cx, (y + 0.5 - cy) / sy
            d = math.hypot(dx, dy)
            Rl = R * radial(lb, math.atan2(dy, dx))
            if d >= Rl:
                continue
            u = d / Rl
            # 縁ほど間引く（密度 dens が下がるほど全体が薄れる）
            if bayer(x, y) > dens * (1.35 - 0.6 * u):
                continue
            # 上寄りが明るい（火に照らされた側は下だが、洞窟の暗さに合わせ上を少し明るく）
            k = shade + (1 if u > 0.55 else 0) + (1 if dy > R * 0.2 else 0)
            cv.put(x, y, SMOKE[min(3, k)])


def sparks(cv, rng, n, cx, cy, t, speed, grav, cols, tmax, size_until=2):
    keep = set()
    for i in range(n):
        a = rng.uniform(0, 6.283)
        v = rng.uniform(0.5, 1.0) * speed
        life = rng.uniform(0.55, 1.0) * tmax
        if t > life:
            continue
        x = cx + math.cos(a) * v * t
        y = cy + math.sin(a) * v * t * 0.8 + grav * t * t - 1.2 * t
        k = cols[min(len(cols) - 1, int(t / life * len(cols)))]
        px, py = int(x), int(y)
        cv.put(px, py, k); keep.add((px, py))
        if t < size_until and v > speed * 0.7:
            cv.put(px + 1, py, k); keep.add((px + 1, py))
    return keep


# ------------------------------------------------------------------ 大爆発 32x32 x12
def make_big():
    rng = random.Random(20261204)
    lb = lobes(rng, 5)
    lb2 = lobes(rng, 4)
    NZ = {}
    def nz(x, y):
        if (x, y) not in NZ:
            NZ[(x, y)] = random.Random(x * 977 + y * 131 + 7).random()
        return NZ[(x, y)]
    CX, CY = 15.5, 19.0
    #       R   中心の熱  崩れ  中心のずれ
    FR = [(3.5, 1.30, 0, (0, 1)),
          (7.0, 1.25, 0, (0, 0)),
          (9.5, 1.15, 0, (0, -1)),
          (11.5, 1.05, 0, (-0.5, -1.5)),
          (12.5, 0.92, 0.0, (-0.5, -2)),
          (13.0, 0.80, 0.25, (0, -2.5)),
          (13.0, 0.64, 0.5, (0.5, -3.5)),
          (11.5, 0.46, 0.8, (0.5, -4.5)),
          (9.5, 0.32, 1.0, (0, -5)),
          (7.0, 0.20, 1.2, (0, -6.5)),
          (4.0, 0.10, 1.5, (-0.5, -8)),
          None]
    # 煙：(cx, cy, R, 密度, 明るさ段) のリスト
    SM = {
        5: [(15.5, 13, 7, 0.75, 1)],
        6: [(15, 11, 8, 0.85, 1), (19, 14, 5, 0.7, 1)],
        7: [(15, 8.5, 8.5, 0.85, 1), (11.5, 12, 5, 0.7, 2), (19.5, 12, 5, 0.7, 1)],
        8: [(15, 7, 9, 0.9, 1), (11, 10, 5.5, 0.6, 2), (19.5, 9.5, 5, 0.6, 1)],
        9: [(15, 5.5, 9, 0.8, 1), (11, 8, 5, 0.5, 2), (19.5, 7, 4.5, 0.45, 2)],
        10: [(15, 3.5, 9, 0.65, 1), (11, 6, 4, 0.3, 2), (19.5, 5, 4, 0.3, 2)],
        11: [(15, 2.5, 8.5, 0.4, 2), (12, 4, 3.5, 0.18, 3)],
    }
    frames = []
    for t, spec in enumerate(FR):
        cv = Canvas(32, 32)
        if t in SM:
            for i, (sx, sy_, sr, sd, sh) in enumerate(SM[t]):
                smoke_blob(cv, sx, sy_, sr, sd, lb2 if i % 2 else lb, shade=sh, sy=0.85)
        if spec:
            R, heat, er, (ox, oy) = spec
            fire_blob(cv, CX + ox, CY + oy, R, heat, lb, erode=er, nz=nz, sy=0.92, floor_cut=29)
        # 閃光コマは核を白で固める
        if t == 0:
            for (x, y) in [(15, 19), (16, 19), (15, 20), (16, 20)]:
                cv.put(x, y, 'W')
        cv.despeckle()
        # 火の粉（despeckle の後で足す＝孤立していてよい）
        if t >= 2:
            sparks(cv, random.Random(11), 7, CX, CY - 1, (t - 2) * 1.0, 3.4, 0.22, ['W', 'Y', 'Z', 'O', 'R', 'D'], 8.5)
        frames.append(cv.image())
    return frames, 70


# ------------------------------------------------------------------ 小さな炸裂 16x16 x6
def make_small():
    cx, cy = 8, 8
    frames = []
    def disc(cv, r, k):
        for y in range(16):
            for x in range(16):
                if math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r:
                    cv.put(x, y, k)
    def ray(cv, ang, length, k, w=1):
        for s in range(int(length * 2)):
            d = s / 2
            x = int(cx + math.cos(ang) * d + (0 if math.cos(ang) >= 0 else 0))
            y = int(cy + math.sin(ang) * d)
            cv.put(x, y, k)
    # 手で決めたコマ
    for t in range(6):
        cv = Canvas(16, 16)
        if t == 0:
            for x, y in [(7, 7), (8, 7), (7, 8), (8, 8)]:
                cv.put(x, y, 'W')
        elif t == 1:   # 星形（十字＋斜め）
            disc(cv, 1.6, 'W')
            for d in range(2, 5):
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    cv.put(7 + (dx > 0) + dx * d + (0 if dx > 0 else 0), 7 + (dy > 0) + dy * d, 'W' if d < 4 else 'Y')
            for dx, dy in ((2, 2), (-2, 2), (2, -2), (-2, -2)):
                cv.put(7 + (dx > 0) + dx, 7 + (dy > 0) + dy, 'Y')
        elif t == 2:   # 星が最大・橙の縁
            disc(cv, 3.2, 'O'); disc(cv, 2.4, 'Y'); disc(cv, 1.4, 'W')
            for d in range(4, 7):
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    cv.put(7 + (dx > 0) + dx * d, 7 + (dy > 0) + dy * d, 'Z' if d < 6 else 'O')
            for dx, dy in ((3, 3), (-3, 3), (3, -3), (-3, -3)):
                cv.put(7 + (dx > 0) + dx, 7 + (dy > 0) + dy, 'O')
                cv.put(7 + (dx > 0) + dx * 2 - (1 if dx > 0 else -1) * 0, 7 + (dy > 0) + dy * 2, 'o')
        elif t == 3:   # 中は橙、粒が離れ始める
            disc(cv, 3.0, 'o'); disc(cv, 2.0, 'O'); disc(cv, 1.0, 'Y')
            for (x, y, k) in [(7, 1, 'Z'), (8, 1, 'O'), (7, 14, 'Z'), (1, 7, 'Z'), (1, 8, 'O'), (14, 8, 'Z'), (14, 7, 'O'),
                              (3, 3, 'O'), (12, 3, 'O'), (3, 12, 'O'), (12, 12, 'O'), (2, 2, 'R'), (13, 13, 'R')]:
                cv.put(x, y, k)
        elif t == 4:
            for x, y in [(7, 7), (8, 8), (7, 8)]:
                cv.put(x, y, 'o')
            for (x, y, k) in [(7, 0, 'O'), (7, 15, 'o'), (0, 8, 'O'), (15, 7, 'O'), (2, 2, 'o'), (13, 2, 'o'), (2, 13, 'R'),
                              (13, 13, 'o'), (4, 4, 'R'), (11, 4, 'R'), (4, 11, 'R'), (11, 11, 'R'),
                              (12, 4, 'o'), (3, 4, 'o'), (3, 5, 'R'), (11, 12, 'R')]:
                cv.put(x, y, k)
        elif t == 5:
            for (x, y, k) in [(7, 0, 'R'), (15, 7, 'R'), (0, 8, 'D'), (2, 1, 'D'), (13, 1, 'R'), (1, 14, 'D'), (14, 14, 'D'),
                              (4, 3, 'D'), (11, 3, 'D'), (3, 11, 'D'), (12, 12, 'R'), (7, 7, 'D'), (8, 8, 'd')]:
                cv.put(x, y, k)
        else:
            for (x, y, k) in [(1, 0, 'd'), (14, 1, 'd'), (0, 14, 'd'), (15, 13, 'd'), (7, 7, 'd')]:
                cv.put(x, y, k)
        frames.append(cv.image())
    return frames, 60


# ------------------------------------------------------------------ 火柱の根元 24x40 x9
def make_pillar():
    W, H, GY = 24, 40, 37          # 地面の高さ（根元）
    CXP = 11.5
    rng = random.Random(77)
    ph = [rng.uniform(0, 6.28) for _ in range(6)]
    # 高さ・幅・熱さ（0..1）
    FR = [(6, 6.5, 1.00), (14, 6.0, 1.00), (22, 5.8, 0.98), (29, 5.4, 0.92),
          (29, 4.9, 0.80), (24, 4.2, 0.62), (16, 3.4, 0.46), (9, 2.4, 0.30), (4, 1.6, 0.18)]
    # 焦げ跡（楕円）の濃さ：残って薄れる
    SCORCH = [0.9, 1.0, 1.0, 1.0, 0.95, 0.85, 0.65, 0.42, 0.22]
    frames = []
    for t, (h, w0, heat) in enumerate(FR):
        cv = Canvas(W, H)
        # 焦げ跡
        dens = SCORCH[t]
        for y in range(GY - 1, GY + 3):
            for x in range(W):
                dx, dy = (x + 0.5 - CXP - 0.5) / 10.5, (y + 0.5 - (GY + 1.2)) / 2.4
                if dx * dx + dy * dy < 1.0 and bayer(x, y) < dens * (1.1 - 0.5 * (dx * dx + dy * dy)):
                    cv.put(x, y, 'k2' if dx * dx + dy * dy < 0.45 else 'k1')
        # 煙（後半）：柱の上へ抜ける
        if t >= 5:
            top = GY - FR[t][0]
            for i, (ox, dy, r, dn) in enumerate([(0, 0, 5.5, .8), (-3, 5, 3.5, .6), (3, 3, 3.5, .6)]):
                dens_s = max(0.15, dn * (1 - (t - 5) * 0.2))
                smoke_blob(cv, CXP + ox + math.sin(t + i) * 1.2, top - 3 - (t - 5) * 3 + dy, r, dens_s,
                           lobes(random.Random(5 + i), 4), shade=1 if t < 7 else 2, sy=0.9)
        if t >= 3:
            for i, (ox, dy, r, dn) in enumerate([(1, -2, 4.5, .55)]):
                pass
        # 炎の柱：行ごとに幅を決める
        fh = h
        for y in range(GY, GY - int(fh) - 1, -1):
            f = (GY - y) / max(1.0, fh)           # 0 根元 .. 1 先端
            wob = math.sin(f * 7 + t * 1.7 + ph[0]) * 1.3 * f + math.sin(f * 13 + t * 2.9 + ph[1]) * 0.5 * f
            wid = w0 * (1 - f ** 1.9) * (1 - 0.35 * f) * (1 + 0.18 * math.sin(f * 9 + t + ph[2]))
            if f < 0.08:
                wid = w0 * 1.5          # 根元は地面に広がる
            elif f < 0.2:
                wid = w0 * (1.5 - (f - 0.08) * 3.5) if wid < w0 * 1.5 else wid
            wid = max(wid, 0.0)
            cx = CXP + wob
            for x in range(int(cx - wid - 2), int(cx + wid + 3)):
                d = abs(x + 0.5 - cx - 0.5)
                if d > wid + 0.3:
                    continue
                u = d / max(wid, 0.8)            # 中心 0 .. 縁 1
                # 熱さ：根元ほど・中心ほど高い
                hv = heat * (1.15 - 0.95 * f) - u * 0.30 + (bayer(x, y) - 0.5) * 0.12
                # 縁の千切れ
                if u > 0.75 and bayer(x + 2, y) < (f * 0.55 + (1 - heat) * 0.5):
                    continue
                idx = 7
                for i, th in enumerate((0.9, 0.74, 0.6, 0.47, 0.34, 0.22, 0.1)):
                    if hv >= th:
                        idx = i; break
                cv.put(x, y, FIRE[idx])
        # 根元の爆ぜ（地面に沿って広がる白黄の閃光）
        if t <= 3:
            wr = [10, 11, 9, 6][t]
            for x in range(W):
                d = abs(x + 0.5 - CXP - 0.5)
                if d < wr:
                    for yy, (k0, k1) in ((GY, ('W', 'Y')), (GY + 1, ('Y', 'Z')), (GY - 1, ('Y', 'Z'))):
                        if yy == GY - 1 and d > wr * 0.6:
                            continue
                        if yy == GY + 1 and d > wr * 0.85:
                            continue
                        cv.put(x, yy, k0 if d < wr * 0.55 else k1)
        elif t <= 6:
            wr = [4, 3, 2][t - 4]
            for x in range(W):
                d = abs(x + 0.5 - CXP - 0.5)
                if d < wr:
                    cv.put(x, GY, 'o' if d < wr * 0.5 else 'R')
        cv.despeckle()
        # 火の粉（柱の周りに少し）
        if t <= 6:
            r2 = random.Random(31)
            for i in range(5):
                sx = CXP + r2.uniform(-5, 5)
                v = r2.uniform(1.2, 2.2)
                life = r2.uniform(4, 7)
                if t < life:
                    sy_ = GY - 4 - v * t * 2.2 + 0.25 * t * t
                    k = ['W', 'Z', 'O', 'R', 'D', 'd', 'd'][min(6, t)]
                    cv.put(int(sx + math.sin(t + i)), int(sy_), k)
        frames.append(cv.image())
    return frames, 70


# ------------------------------------------------------------------ 出力
def sheet(frames):
    w, h = frames[0].size
    im = Image.new('RGBA', (w * len(frames), h), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        im.paste(f, (i * w, 0))
    return im


def on_bg(frame, bg):
    im = Image.new('RGB', frame.size, bg)
    im.paste(frame, (0, 0), frame)
    return im


def main():
    os.makedirs(OUT_SPR, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    sets = {'big': make_big(), 'small': make_small(), 'pillar': make_pillar()}
    for name, (frames, ms) in sets.items():
        sheet(frames).save(os.path.join(OUT_SPR, f'explosion-{name}.png'))
        w, h = frames[0].size
        with open(os.path.join(OUT_SPR, f'explosion-{name}.json'), 'w') as fp:
            json.dump({'frameW': w, 'frameH': h, 'frames': len(frames), 'frameMs': ms, 'loop': False,
                       'layout': 'horizontal', 'scale': 'integer-only, nearest'}, fp, ensure_ascii=False, indent=1)

    # 見本 GIF
    S = 6
    bg = (26, 32, 44)                 # 暗い洞窟の床
    names = ['big', 'small', 'pillar']
    sz = {n: sets[n][0][0].size for n in names}
    pad = 12 * S // 3
    PW = sum(sz[n][0] * S for n in names) + pad * 4
    PH = max(sz[n][1] for n in names) * S + pad * 2
    N = 36                            # 12, 6, 9 の最小公倍数
    def render(i):
        im = Image.new('RGB', (PW, PH), bg)
        x = pad
        for n in names:
            fr = sets[n][0]
            f = fr[i % len(fr)]
            big = f.resize((f.width * S, f.height * S), Image.NEAREST)
            im.paste(big, (x, PH - pad - big.height), big)
            x += big.width + pad
        return im
    gf = [render(i) for i in range(N)]
    for fn, ms in (('explosion-preview.gif', 70), ('explosion-preview-slow.gif', 140)):
        gf[0].save(os.path.join(OUT, fn), save_all=True, append_images=gf[1:], duration=ms, loop=0, optimize=False)

    # 全コマ一覧（3段・各コマに少し余白・4倍）
    Z = 4
    gap = 4
    rows = []
    for n in names:
        fr = sets[n][0]
        w, h = fr[0].size
        row = Image.new('RGB', (len(fr) * (w * Z + gap) + gap, h * Z + gap * 2), bg)
        for i, f in enumerate(fr):
            b = f.resize((w * Z, h * Z), Image.NEAREST)
            row.paste(b, (gap + i * (w * Z + gap), gap), b)
        rows.append(row)
    W = max(r.width for r in rows)
    sheet_im = Image.new('RGB', (W, sum(r.height for r in rows) + 6 * 2), (14, 16, 22))
    y = 0
    for r in rows:
        sheet_im.paste(r, (0, y)); y += r.height + 6
    sheet_im.save(os.path.join(OUT, 'explosion-frames.png'))
    for n in names:
        print(n, len(sets[n][0]), sz[n])


if __name__ == '__main__':
    main()
