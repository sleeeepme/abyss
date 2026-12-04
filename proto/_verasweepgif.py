# /tmp/vsweep/f*.png → output/vera-sweep.gif（40ms/コマ・ループ。2MB 以下を目安に縮小・減色）
# 使い方: python3 -I proto/_verasweepgif.py
import glob, json
from PIL import Image
fs = sorted(glob.glob('/tmp/vsweep/f[0-9]*.png'))
states = json.load(open('/tmp/vsweep/states.json'))
S = 256
COLORS = 48
fr = []
for f in fs:
    im = Image.open(f).convert('RGB').resize((S, S), Image.LANCZOS)
    fr.append(im)
# 全コマで共通のパレット（コマごとに替えるとちらつく）。光線・予兆の入ったコマから作る
bi = [i for i, st in enumerate(states) if st == 'beam']
fz = [i for i, st in enumerate(states) if st == 'freeze']
pick = [fz[len(fz)//2]] + [bi[int(len(bi)*q)] for q in (0.1, 0.3, 0.5, 0.7, 0.9)]
big = Image.new('RGB', (S, S * len(pick)))
for k, i in enumerate(pick):
    big.paste(fr[i], (0, S * k))
pal = big.quantize(colors=32, method=Image.MEDIANCUT)
# 画面停止の白い閃光（freeze のコマ）は共通パレットだと潰れるので、コマごとのパレットにする
out = [(im.quantize(colors=32, method=Image.MEDIANCUT) if states[i] == 'freeze' else im.quantize(palette=pal, dither=Image.Dither.NONE)) for i, im in enumerate(fr)]
out[0].save('/home/claude/wt-vu/output/vera-sweep.gif', save_all=True, append_images=out[1:], duration=40, loop=0, optimize=True, disposal=1)
print(len(out), 'frames')

# 目のあたりの静止画（光線の根元が目から出ている）：140×120 を 6 倍（最近傍）
eye = Image.open('/tmp/vsweep/eye.png').convert('RGB'); eye = eye.resize((eye.width * 3, eye.height * 3), Image.NEAREST)
eye.save('/home/claude/wt-vu/output/vera-eye.png'); print('eye', eye.size)
