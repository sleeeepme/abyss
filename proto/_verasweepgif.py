# /tmp/vsweep/f*.png → output/vera-sweep.gif（40ms/コマ・ループ。2MB 以下を目安に縮小・減色）
# 使い方: python3 -I proto/_verasweepgif.py
import glob, json, os
SLOW = int(os.environ.get('SLOW', '1'))
D = '/tmp/vsweep-slow' if SLOW > 1 else '/tmp/vsweep'
NAME = 'vera-sweep-slow' if SLOW > 1 else 'vera-sweep'
from PIL import Image
fs = sorted(glob.glob(D + '/f[0-9]*.png'))
states = json.load(open(D + '/states.json'))
S = 248 if SLOW == 1 else 176
fr = []
for f in fs:
    im = Image.open(f).convert('RGB').resize((S, S), Image.LANCZOS)
    fr.append(im)
# 全コマで共通のパレット（コマごとに替えるとちらつく）。光線・予兆の入ったコマから作る
bi = [i for i, st in enumerate(states) if st == 'beam']
fz = [i for i, st in enumerate(states) if st == 'freeze']
bo = [i for i, st in enumerate(states) if st == 'boom']
pick = [fz[len(fz)//2]] + [bi[int(len(bi)*q)] for q in (0.1, 0.3, 0.5, 0.7, 0.9)] + [bo[int(len(bo)*q)] for q in (0.1, 0.3, 0.5, 0.7)]
big = Image.new('RGB', (S, S * len(pick)))
for k, i in enumerate(pick):
    big.paste(fr[i], (0, S * k))
# 火柱の色（白・黄・橙・赤・暗赤・煙）が減色で潰れないよう、色見本を足してからパレットを作る
sw = Image.new('RGB', (S, S // 2))
for k, c in enumerate(['#ffffff', '#ffe27a', '#ff9a2a', '#d6401c', '#7a1c10', '#6a625c']):
    sw.paste(Image.new('RGB', (S, S // 12 + 1), c), (0, k * (S // 12)))
big2 = Image.new('RGB', (S, big.height + sw.height)); big2.paste(big, (0, 0)); big2.paste(sw, (0, big.height))
pal = big2.quantize(colors=40, method=Image.MEDIANCUT)
# 画面停止の白い閃光（freeze のコマ）は共通パレットだと潰れるので、コマごとのパレットにする
out = [(im.quantize(colors=32, method=Image.MEDIANCUT) if states[i] == 'freeze' else im.quantize(palette=pal, dither=Image.Dither.NONE)) for i, im in enumerate(fr)]
out[0].save('/home/claude/wt-vu/output/' + NAME + '.gif', save_all=True, append_images=out[1:], duration=40, loop=0, optimize=True, disposal=1)
print(len(out), 'frames')

# 目のあたりの静止画（光線の根元が目から出ている）：140×120 を 6 倍（最近傍）
eye = Image.open(D + '/eye.png').convert('RGB'); eye = eye.resize((eye.width * 3, eye.height * 3), Image.NEAREST)
eye.save('/home/claude/wt-vu/output/vera-eye.png') if SLOW == 1 else None; print('eye', eye.size)
