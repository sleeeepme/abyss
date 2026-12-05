# /tmp/vbolts/f*.png → output/vera-bolts.gif（40ms/コマ・ループ。2MB 以下を目安に減色）
# 使い方: python3 -I proto/_veraboltsgif.py（SLOW=3 で /tmp/vbolts-slow → output/vera-bolts-slow.gif）
import glob, json, os
SLOW = int(os.environ.get('SLOW', '1'))
D = '/tmp/vbolts-slow' if SLOW > 1 else '/tmp/vbolts'
NAME = 'vera-bolts-slow' if SLOW > 1 else 'vera-bolts'
from PIL import Image
fs = sorted(glob.glob(D + '/f[0-9]*.png'))
S = 300 if SLOW == 1 else 200
fr = [Image.open(f).convert('RGB').resize((S, S), Image.LANCZOS) for f in fs]
states = json.load(open(D + '/states.json'))
bi = [i for i, st in enumerate(states) if st == 'bolts']
pick = [bi[int(len(bi) * q)] for q in (0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95)]
big = Image.new('RGB', (S, S * len(pick)))
for k, i in enumerate(pick): big.paste(fr[i], (0, S * k))
pal = big.quantize(colors=40, method=Image.MEDIANCUT)
out = [im.quantize(palette=pal, dither=Image.Dither.NONE) for im in fr]
os.makedirs('output', exist_ok=True)
out[0].save('output/' + NAME + '.gif', save_all=True, append_images=out[1:], duration=40, loop=0, optimize=True, disposal=1)
print(len(out), 'frames', os.path.getsize('output/' + NAME + '.gif') // 1024, 'KB')
