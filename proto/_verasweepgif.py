# /tmp/vsweep/f*.png → output/vera-sweep.gif（50ms/コマ・ループ。2MB 以下を目安に縮小・減色）
# 使い方: python3 -I proto/_verasweepgif.py
import glob
from PIL import Image
fs = sorted(glob.glob('/tmp/vsweep/f*.png'))
S = 320
COLORS = 48
fr = []
for f in fs:
    im = Image.open(f).convert('RGB').resize((S, S), Image.LANCZOS)
    fr.append(im)
# 全コマで共通のパレット（コマごとに替えるとちらつく）。光線・予兆の入ったコマから作る
big = Image.new('RGB', (S, S * 4))
for k, i in enumerate((20, 30, 45, 60)):
    big.paste(fr[i], (0, S * k))
pal = big.quantize(colors=40, method=Image.MEDIANCUT)
# 画面停止の白い閃光（19〜27コマ）は共通パレットだと潰れるので、コマごとのパレットにする
out = [(im.quantize(colors=64, method=Image.MEDIANCUT) if 19 <= i <= 27 else im.quantize(palette=pal, dither=Image.Dither.NONE)) for i, im in enumerate(fr)]
out[0].save('/home/claude/wt-vu/output/vera-sweep.gif', save_all=True, append_images=out[1:], duration=50, loop=0, optimize=True, disposal=1)
print(len(out), 'frames')
