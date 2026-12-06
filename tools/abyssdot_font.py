#!/usr/bin/env python3
"""AbyssDot：proto/index.html の DMGFONT（高さ7ドットの手打ちビットマップ）から、
DOM 用のアウトライン TTF を作る。ドットは四角で、隣り合うドットは1つの輪郭にまとめる。

  python3 tools/abyssdot_font.py            # assets/fonts/AbyssDot.ttf を作り、proto/index.html の @font-face を差し替える
  python3 tools/abyssdot_font.py --no-patch # TTF だけ

寸法：unitsPerEm=1000、1ドット=125（8ドット/em。Silkscreen・美咲と同じ割り付け）。
  数字の高さ7ドット＝0.875em で、BestTenDOT の数字（0.9em）と同じくらいに見える。
  字の下端は BestTenDOT の字の下端（-120）にそろえる。縦の寸法（ascent 880 / descent 120）も BestTenDOT と同じ。
  字送り＝字幅＋1ドット。小文字は大文字と同じ字。ASCII だけを持つので、かな・漢字は後ろの BestTenDOT に落ちる。
"""
import re, sys, io, base64, os
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HTML = os.path.join(ROOT, 'proto', 'index.html')
DOT = 125
BOTTOM = -120
UPM = 1000

def read_glyphs():
    src = open(HTML, encoding='utf8').read()
    a = src.index('const DMGFONT={'); b = src.index('\n};', a)
    body = src[a:b]
    g = {}
    for m in re.finditer(r"""(?:'((?:\\\\|[^'\\])+)'|"(.)")\s*:\s*\[([^\]]*)\]""", body):
        key = m.group(1) if m.group(1) is not None else m.group(2)
        key = key.replace('\\\\', '\\')
        rows = re.findall(r"'([.#]+)'", m.group(3))
        if len(rows) == 7 and len(key) == 1 and 0x20 <= ord(key) < 0x7f:
            g[key] = rows
    return g

def outline(rows):
    """'#' の升から外周の閉じた輪郭（左下原点・反時計回りの外周）を作る。"""
    h = len(rows); w = len(rows[0])
    on = lambda i, j: 0 <= i < w and 0 <= j < h and rows[j][i] == '#'
    edges = {}   # 始点 -> [終点...]。y は上向き（行 j は上から数える）
    def add(p, q): edges.setdefault(p, []).append(q)
    for j in range(h):
        for i in range(w):
            if not on(i, j): continue
            y0 = h - j - 1; y1 = h - j
            if not on(i, j + 1): add((i, y0), (i + 1, y0))        # 下辺 →
            if not on(i + 1, j): add((i + 1, y0), (i + 1, y1))    # 右辺 ↑
            if not on(i, j - 1): add((i + 1, y1), (i, y1))        # 上辺 ←
            if not on(i - 1, j): add((i, y1), (i, y0))            # 左辺 ↓
    loops = []
    while edges:
        start = next(iter(edges)); path = [start]; cur = start; prev_dir = None
        while True:
            outs = edges[cur]
            if len(outs) > 1 and prev_dir is not None:       # 斜めに接する点は、左へ曲がる枝を先に（別々の輪郭に分ける）
                def turn(q):
                    d = (q[0] - cur[0], q[1] - cur[1]); return prev_dir[0] * d[1] - prev_dir[1] * d[0]
                outs.sort(key=lambda q: -turn(q))
            nxt = outs.pop(0)
            if not outs: del edges[cur]
            prev_dir = (nxt[0] - cur[0], nxt[1] - cur[1]); cur = nxt
            if cur == start: break
            path.append(cur)
        # 一直線上の点を間引く
        pts = []
        n = len(path)
        for k in range(n):
            a, b, c = path[k - 1], path[k], path[(k + 1) % n]
            if (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) != 0: pts.append(b)
        loops.append(pts)
    return loops

def build(glyphs):
    order = ['.notdef'] + [('uni%04X' % ord(c)) for c in sorted(glyphs)]
    gl = {}; adv = {}
    for c, rows in glyphs.items():
        name = 'uni%04X' % ord(c)
        pen = TTGlyphPen(None)
        for pts in outline(rows):
            sc = [(x * DOT, y * DOT + BOTTOM) for x, y in reversed(pts)]
            # TrueType は外周が時計回り。辿った向き（反時計）を逆にする（穴は外周と逆向きのまま）
            pen.moveTo(sc[0]); [pen.lineTo(p) for p in sc[1:]]; pen.closePath()
        gl[name] = pen.glyph(); adv[name] = (len(rows[0]) + 1) * DOT
    # .notdef は空の箱
    pen = TTGlyphPen(None)
    pen.moveTo((DOT, BOTTOM)); pen.lineTo((DOT, BOTTOM + 7 * DOT)); pen.lineTo((4 * DOT, BOTTOM + 7 * DOT)); pen.lineTo((4 * DOT, BOTTOM)); pen.closePath()
    pen.moveTo((2 * DOT, BOTTOM + DOT)); pen.lineTo((3 * DOT, BOTTOM + DOT)); pen.lineTo((3 * DOT, BOTTOM + 6 * DOT)); pen.lineTo((2 * DOT, BOTTOM + 6 * DOT)); pen.closePath()
    gl['.notdef'] = pen.glyph(); adv['.notdef'] = 5 * DOT
    cmap = {ord(c): 'uni%04X' % ord(c) for c in glyphs}
    for c in glyphs:
        if 'A' <= c <= 'Z': cmap[ord(c.lower())] = 'uni%04X' % ord(c)       # 小文字→大文字の字
    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(gl)
    fb.setupHorizontalMetrics({n: (adv[n], 0) for n in order})
    fb.setupHorizontalHeader(ascent=880, descent=-120, lineGap=0)
    fb.setupNameTable({'familyName': 'AbyssDot', 'styleName': 'Regular'})
    fb.setupOS2(sTypoAscender=880, sTypoDescender=-120, sTypoLineGap=0, usWinAscent=1080, usWinDescent=120,
                fsSelection=0x40, usWeightClass=400)
    fb.setupPost(isFixedPitch=0)
    return fb.font

def main():
    f = build(read_glyphs())
    os.makedirs(os.path.join(ROOT, 'assets', 'fonts'), exist_ok=True)
    ttf = os.path.join(ROOT, 'assets', 'fonts', 'AbyssDot.ttf')
    f.save(ttf)
    f.flavor = 'woff2'; bio = io.BytesIO(); f.save(bio)
    b64 = base64.b64encode(bio.getvalue()).decode()
    print('glyphs', len(f.getGlyphOrder()), 'woff2 bytes', len(bio.getvalue()))
    if '--no-patch' in sys.argv: return
    s = open(HTML, encoding='utf8').read()
    block = ("/* AbyssDot:begin */\n"
             "  /* AbyssDot：ダメージ数字の専用ドット字（DMGFONT）と同じ字形の DOM 用フォント。tools/abyssdot_font.py が作る（ここは自動生成）。\n"
             "     英数字・ASCII の記号だけを持つ。小文字は大文字と同じ字。かな・漢字は後ろの BestTenDOT に落ちる。 */\n"
             "  @font-face{\n    font-family:'AbyssDot';\n    src:url(data:font/woff2;base64," + b64 + ") format('woff2');\n"
             "    font-weight:normal; font-style:normal; font-display:block;\n  }\n  /* AbyssDot:end */")
    if '/* AbyssDot:begin */' in s:
        s = re.sub(r"/\* AbyssDot:begin \*/.*?/\* AbyssDot:end \*/", lambda m: block, s, flags=re.S)
    else:
        a = s.index("  /* Silkscreen。Latin専用の8ドット。"); b = s.index("  :root{", a)
        s = s[:a] + "  " + block + "\n" + s[b:]
    open(HTML, 'w', encoding='utf8').write(s)

if __name__ == '__main__': main()
