#!/usr/bin/env python3
"""Hierarchical Bone & 2-Bone FK Tentacle Pixel-Art Animation Rig for Silt Jelly (A: Luminous Lagoon Dome).

Skeleton hierarchy:
  bell_root (15.5, 11.5) — floating translucent dome center
    ├── dome_cap (elastic bell squash/stretch around bell_root)
    ├── silt_core (15.5, 12.5) — damped inertial bioluminescent amber-silt nucleus
    ├── tentacle_0 [2-bone FK] socket (10.5, 16.5) -> mid (9.5, 19.5) -> tip (7.5, 20.5)
    ├── tentacle_1 [2-bone FK] socket (12.5, 17.0) -> mid (12.0, 21.0) -> tip (12.0, 24.5)
    ├── tentacle_2 [2-bone FK] socket (16.5, 17.0) -> mid (16.5, 20.5) -> tip (16.5, 23.5)
    └── tentacle_3 [2-bone FK] socket (20.5, 16.5) -> mid (21.5, 19.5) -> tip (20.5, 22.5)

Generates:
  - Cleaned master PNG (enclosed tentacle gap grey cleared to transparent)
  - Transparent 32x32 sprite sheets: sheet-{idle,walk,attack,damage}-v1.png
  - 6x animated GIF previews & rig_frames_v1.json
  - Rig bone-overlay + 4-animation filmstrip review PNG
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from PIL import Image, ImageDraw

SRC_PNG = Path("/home/antigravity/sleeeepme/abyss/output/stone-new-3x3-v4-imagegen/silt-jelly-A-lagoon.png")
OUT_DIR = Path("/home/antigravity/sleeeepme/abyss/output/stone-3monsters-anim/silt-jelly")

OUTLINE = (20, 15, 20, 255)
ENCLOSED_BG = (110, 109, 109)
TEAL_DEEP = (32, 66, 72, 255)
TEAL_MID = (46, 88, 87, 255)
JADE_MID = (68, 111, 91, 255)
OLIVE_TIP = (112, 134, 89, 255)
AMBER_CORE = (250, 229, 142, 255)
AMBER_MID = (240, 191, 79, 255)
AMBER_DARK = (196, 144, 61, 255)
SILT_DARK = (129, 114, 68, 255)
WHITE_FLASH = (255, 255, 255, 255)

BELL_REST = (15.5, 11.5)
CORE_REST = (15.5, 12.5)

# 4 articulated 2-bone FK tentacles (root socket relative to BELL_REST, rest mid, rest tip)
TENT_SPECS = [
    {"name": "tent_0", "socket": (-4.5, 4.2), "mid": (9.5, 19.5),  "tip": (7.5, 20.0)},
    {"name": "tent_1", "socket": (-2.8, 4.6), "mid": (12.0, 21.0), "tip": (12.0, 24.5)},
    {"name": "tent_2", "socket": (1.0,  4.6), "mid": (16.5, 20.5), "tip": (16.5, 23.5)},
    {"name": "tent_3", "socket": (4.6,  4.2), "mid": (21.5, 19.5), "tip": (20.5, 22.5)},
]
for _sp in TENT_SPECS:
    sx = BELL_REST[0] + _sp["socket"][0]
    sy = BELL_REST[1] + _sp["socket"][1]
    mx, my = _sp["mid"]
    tx, ty = _sp["tip"]
    _sp["L1"] = math.hypot(mx - sx, my - sy)
    _sp["L2"] = math.hypot(tx - mx, ty - my)
    _sp["a1_rest"] = math.atan2(my - sy, mx - sx)
    _sp["a2_rest"] = math.atan2(ty - my, tx - mx)


CORE_COLORS = {
    (250, 229, 142),
    (240, 191, 79),
    (196, 144, 61),
    (157, 116, 53),
    (129, 114, 68),
}


def load_clean_master() -> Image.Image:
    im = Image.open(SRC_PNG).convert("RGBA")
    px = im.load()
    # Clear the 5 enclosed #6e6d6d pixels trapped between tentacles
    for y in range(32):
        for x in range(32):
            r, g, b, a = px[x, y]
            if a > 0 and (r, g, b) == ENCLOSED_BG:
                px[x, y] = (0, 0, 0, 0)
    return im


def decompose_master(master: Image.Image) -> tuple[dict[tuple[int, int], tuple[int, int, int, int]], dict[tuple[int, int], tuple[int, int, int, int]]]:
    """Separate bell shell (y<=17) and luminous inner silt core."""
    px = master.load()
    bell = {}
    core = {}
    for y in range(5, 18):
        for x in range(7, 25):
            col = px[x, y]
            if col[3] == 0:
                continue
            if col[:3] in CORE_COLORS and 10 <= y <= 15 and 9 <= x <= 23:
                core[(x, y)] = col
                # Fill underneath in bell with translucent bog-teal so core can slosh cleanly!
                bell[(x, y)] = TEAL_MID if y <= 13 else TEAL_DEEP
            else:
                bell[(x, y)] = col
    return bell, core


def plot_px(canvas: dict[tuple[int, int], tuple[int, int, int, int]], x: int, y: int, col: tuple[int, int, int, int]) -> None:
    if 1 <= x <= 30 and 1 <= y <= 30:
        canvas[(x, y)] = col


def draw_tentacle_2bone(canvas: dict[tuple[int, int], tuple[int, int, int, int]],
                        p0: tuple[float, float], p1: tuple[float, float], p2: tuple[float, float]) -> None:
    """Render an articulated 2-bone FK aquatic tentacle with crisp 1px #140f14 silhouette."""
    pts: list[tuple[int, int, float]] = []
    for seg_idx, (a, b) in enumerate(((p0, p1), (p1, p2))):
        steps = max(4, int(math.hypot(b[0] - a[0], b[1] - a[1]) * 3))
        for i in range(steps + 1):
            t = i / steps
            u = (seg_idx + t) * 0.5
            pts.append((int(round(a[0] + (b[0] - a[0]) * t)), int(round(a[1] + (b[1] - a[1]) * t)), u))
    seen = {}
    for x, y, u in pts:
        seen[(x, y)] = u
    # Outer 1px outline around tentacle spine
    for (x, y) in list(seen.keys()):
        for ox, oy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            if (x + ox, y + oy) not in seen and (x + ox, y + oy) not in canvas:
                plot_px(canvas, x + ox, y + oy, OUTLINE)
    # Gradient interior (deep teal root -> jade mid -> olive-lime tip)
    for (x, y), u in seen.items():
        if u < 0.28:
            col = TEAL_DEEP
        elif u < 0.58:
            col = TEAL_MID
        elif u < 0.82:
            col = JADE_MID
        else:
            col = OLIVE_TIP
        plot_px(canvas, x, y, col)


def render_pose(master: Image.Image, bell_src: dict, core_src: dict, pose: dict) -> tuple[Image.Image, dict]:
    is_neutral = pose.get("neutral", False)
    bx = BELL_REST[0] + pose.get("bell_dx", 0.0)
    by = BELL_REST[1] + pose.get("bell_dy", 0.0)
    sx = pose.get("sx", 1.0)
    sy = pose.get("sy", 1.0)
    cx = bx + (CORE_REST[0] - BELL_REST[0]) + pose.get("core_dx", 0.0)
    cy = by + (CORE_REST[1] - BELL_REST[1]) + pose.get("core_dy", 0.0)

    tent_angles = pose.get("tents", [(0.0, 0.0)] * 4)
    rig_tents = {}
    tent_coords = []
    for i, sp in enumerate(TENT_SPECS):
        da1, da2 = tent_angles[i]
        sock = (bx + sp["socket"][0] * sx, by + sp["socket"][1] * sy)
        a1 = sp["a1_rest"] + math.radians(da1)
        mid = (sock[0] + math.cos(a1) * sp["L1"], sock[1] + math.sin(a1) * sp["L1"])
        a2 = sp["a2_rest"] + math.radians(da1 + da2)
        tip = (mid[0] + math.cos(a2) * sp["L2"], mid[1] + math.sin(a2) * sp["L2"])
        rig_tents[sp["name"]] = {
            "socket": [round(sock[0], 2), round(sock[1], 2)],
            "mid": [round(mid[0], 2), round(mid[1], 2)],
            "tip": [round(tip[0], 2), round(tip[1], 2)],
        }
        tent_coords.append((sock, mid, tip))

    rig_joints = {
        "bell": [round(bx, 2), round(by, 2)],
        "core": [round(cx, 2), round(cy, 2)],
        "tentacles": rig_tents,
    }

    if is_neutral:
        return master.copy(), rig_joints

    canvas: dict[tuple[int, int], tuple[int, int, int, int]] = {}

    # 1. Draw articulated 2-bone FK tentacles behind/under bell rim
    for sock, mid, tip in tent_coords:
        draw_tentacle_2bone(canvas, sock, mid, tip)

    # 2. Draw elastic warped bell dome via inverse nearest-neighbor sampling (zero holes!)
    bell_mask = set()
    bell_pixels: dict[tuple[int, int], tuple[int, int, int, int]] = {}
    for ty in range(2, 23):
        for tx in range(2, 30):
            src_x = int(round((tx - bx) / sx + BELL_REST[0]))
            src_y = int(round((ty - by) / sy + BELL_REST[1]))
            if (src_x, src_y) in bell_src:
                col = bell_src[(src_x, src_y)]
                bell_pixels[(tx, ty)] = col
                bell_mask.add((tx, ty))

    # Re-enforce crisp 1px outer silhouette contour around warped bell
    for (tx, ty), col in bell_pixels.items():
        is_edge = any((tx + ox, ty + oy) not in bell_mask for ox, oy in ((-1, 0), (1, 0), (0, -1), (0, 1)))
        if is_edge and ty < int(round(by + 5.5 * sy)):
            plot_px(canvas, tx, ty, OUTLINE)
        else:
            plot_px(canvas, tx, ty, col)

    # 3. Composite sloshing bioluminescent amber-silt core inside the bell
    core_dx = cx - CORE_REST[0]
    core_dy = cy - CORE_REST[1]
    core_pulse = pose.get("core_pulse", 0)  # -1 dim, 0 normal, +1 bright charge
    for (ox, oy), col in core_src.items():
        nx = int(round(ox + core_dx))
        ny = int(round(oy + core_dy))
        # Stay inside the bell silhouette
        if (nx, ny) not in bell_mask or canvas.get((nx, ny)) == OUTLINE:
            continue
        c_out = col
        if core_pulse > 0:
            if col[:3] == AMBER_MID[:3]:
                c_out = AMBER_CORE
            elif col[:3] == AMBER_DARK[:3]:
                c_out = AMBER_MID
            elif col[:3] == SILT_DARK[:3]:
                c_out = AMBER_DARK
        elif core_pulse < 0:
            if col[:3] == AMBER_CORE[:3]:
                c_out = AMBER_MID
        plot_px(canvas, nx, ny, c_out)

    # 4. Stepped pixel silt-glob spit projectile (attack frames)
    spit = pose.get("spit_fx", 0)
    if spit == 1:
        px0, py0 = int(round(bx + 9)), int(round(by + 3))
        plot_px(canvas, px0, py0, AMBER_CORE)
        for ox, oy in ((1, 0), (0, 1), (-1, 0), (0, -1)):
            plot_px(canvas, px0 + ox, py0 + oy, AMBER_MID)
        for ox, oy in ((2, 0), (1, 1), (1, -1)):
            plot_px(canvas, px0 + ox, py0 + oy, OUTLINE)
    elif spit == 2:
        px0, py0 = int(round(bx + 12)), int(round(by + 2))
        plot_px(canvas, px0, py0, AMBER_CORE)
        plot_px(canvas, px0 - 1, py0, AMBER_MID)
        plot_px(canvas, px0, py0 + 1, AMBER_DARK)
        plot_px(canvas, px0 - 3, py0 + 1, SILT_DARK)
        for ox, oy in ((1, 0), (0, -1), (0, 2), (-2, 0)):
            plot_px(canvas, px0 + ox, py0 + oy, OUTLINE)
    elif spit == 3:
        px0, py0 = int(round(bx + 13)), int(round(by + 4))
        plot_px(canvas, px0, py0, AMBER_MID)
        plot_px(canvas, px0 - 2, py0 + 1, SILT_DARK)

    im = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    opx = im.load()
    flash = pose.get("flash")
    for (x, y), col in canvas.items():
        if flash == "white":
            opx[x, y] = OUTLINE if col == OUTLINE else WHITE_FLASH
        elif flash == "red":
            if col == OUTLINE:
                opx[x, y] = OUTLINE
            else:
                opx[x, y] = (min(255, int(col[0] * 0.5 + 130)), int(col[1] * 0.45 + 18), int(col[2] * 0.45 + 18), 255)
        else:
            opx[x, y] = col

    return im, rig_joints


def build_animations(master: Image.Image, bell_src: dict, core_src: dict) -> dict[str, list[tuple[Image.Image, int, dict]]]:
    specs = {
        "idle": [
            (200, {"neutral": True}),
            (190, {"bell_dy": -0.8, "sx": 0.96, "sy": 1.05, "core_dy": 0.5, "core_pulse": 1, "tents": [(6, 10), (4, 8), (-4, 8), (-6, 10)]}),
            (200, {"bell_dy": -1.4, "sx": 0.93, "sy": 1.08, "core_dy": 0.7, "core_pulse": 1, "tents": [(12, 16), (8, 12), (-8, 12), (-12, 16)]}),
            (190, {"bell_dy": -0.6, "sx": 1.03, "sy": 0.97, "core_dy": -0.3, "core_pulse": 0, "tents": [(4, -10), (2, -8), (-2, -8), (-4, -10)]}),
            (200, {"bell_dy": 0.6,  "sx": 1.06, "sy": 0.93, "core_dy": -0.6, "core_pulse": -1, "tents": [(-8, -14), (-6, -12), (6, -12), (8, -14)]}),
            (190, {"bell_dy": 0.3,  "sx": 1.02, "sy": 0.98, "core_dy": -0.2, "core_pulse": 0, "tents": [(-4, -6), (-2, -4), (2, -4), (4, -6)]}),
        ],
        "walk": [
            # Medusa jet-pulse propulsion stroke drifting right!
            (120, {"bell_dx": -0.6, "bell_dy": 0.4,  "sx": 1.10, "sy": 0.90, "core_dx": -0.6, "tents": [(10, 14), (12, 16), (10, 14), (8, 12)]}),
            (110, {"bell_dx": 0.6,  "bell_dy": -0.8, "sx": 0.90, "sy": 1.12, "core_dx": -0.8, "core_pulse": 1, "tents": [(24, 24), (26, 26), (22, 22), (18, 20)]}),
            (120, {"bell_dx": 1.4,  "bell_dy": -1.4, "sx": 0.92, "sy": 1.08, "core_dx": 0.4,  "core_pulse": 1, "tents": [(30, 18), (32, 20), (28, 18), (24, 16)]}),
            (120, {"bell_dx": 1.2,  "bell_dy": -0.8, "sx": 1.00, "sy": 1.00, "core_dx": 0.8,  "tents": [(22, -8), (24, -6), (20, -6), (16, -8)]}),
            (120, {"bell_dx": 0.4,  "bell_dy": 0.2,  "sx": 1.06, "sy": 0.94, "core_dx": 0.3,  "tents": [(12, -12), (14, -10), (10, -10), (8, -12)]}),
            (120, {"bell_dx": -0.2, "bell_dy": 0.6,  "sx": 1.08, "sy": 0.92, "core_dx": -0.2, "tents": [(6, 4), (6, 4), (4, 4), (4, 4)]}),
        ],
        "attack": [
            # F0 rest -> F1-F2 pressurized inward squeeze & glowing core charge -> F3-F4 spit lunge -> F5-F6 wobble
            (85,  {"neutral": True}),
            (115, {"bell_dx": -1.2, "bell_dy": 0.6,  "sx": 1.10, "sy": 0.90, "core_dx": -0.4, "core_pulse": 1, "tents": [(-16, -12), (-10, -8), (10, -8), (16, -12)]}),
            (135, {"bell_dx": -1.8, "bell_dy": 1.0,  "sx": 1.15, "sy": 0.86, "core_dx": 0.2,  "core_pulse": 1, "tents": [(-24, -18), (-16, -12), (16, -12), (24, -18)]}),
            (95,  {"bell_dx": 1.6,  "bell_dy": -0.8, "sx": 0.90, "sy": 1.12, "core_dx": 1.2,  "core_pulse": 1, "spit_fx": 1, "tents": [(32, 26), (34, 24), (28, 22), (24, 18)]}),
            (115, {"bell_dx": 1.2,  "bell_dy": -0.4, "sx": 0.95, "sy": 1.05, "core_dx": 0.8,  "core_pulse": 1, "spit_fx": 2, "tents": [(28, 14), (30, 14), (24, 12), (20, 10)]}),
            (110, {"bell_dx": 0.2,  "bell_dy": 0.4,  "sx": 1.06, "sy": 0.94, "core_dx": -0.3, "spit_fx": 3, "tents": [(10, -10), (8, -10), (4, -8), (2, -8)]}),
            (110, {"bell_dy": 0.1,  "sx": 0.98, "sy": 1.02, "tents": [(-4, -4), (-2, -4), (2, -4), (4, -4)]}),
        ],
        "damage": [
            (85,  {"bell_dx": -2.2, "bell_dy": -0.6, "sx": 0.86, "sy": 1.16, "core_dx": 1.2, "tents": [(-28, -24), (-30, -24), (-26, -20), (-22, -18)], "flash": "white"}),
            (105, {"bell_dx": -1.5, "bell_dy": 0.8,  "sx": 1.14, "sy": 0.86, "core_dx": -0.8, "core_dy": 0.6, "tents": [(-18, 12), (-16, 14), (-12, 12), (-10, 10)], "flash": "red"}),
            (105, {"bell_dx": 0.6,  "bell_dy": -0.4, "sx": 0.94, "sy": 1.08, "core_dx": 0.5, "tents": [(14, 14), (16, 12), (12, 12), (10, 10)]}),
            (105, {"bell_dx": -0.2, "bell_dy": 0.3,  "sx": 1.04, "sy": 0.96, "tents": [(-6, -6), (-4, -6), (4, -6), (6, -6)]}),
            (110, {"neutral": True}),
        ],
    }
    anims = {}
    for name, frames in specs.items():
        anims[name] = []
        for dur, pose in frames:
            im, rig = render_pose(master, bell_src, core_src, pose)
            anims[name].append((im, dur, rig))
    return anims


def add_shadow_bg(im: Image.Image, bg_rgb: tuple[int, int, int]) -> Image.Image:
    out = Image.new("RGBA", (32, 32), (*bg_rgb, 255))
    sh = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse([8, 27, 23, 31], fill=(10, 9, 14, 150))
    out.alpha_composite(sh)
    out.alpha_composite(im)
    return out


def draw_rig_diagram(im: Image.Image, rig: dict, scale: int = 8) -> Image.Image:
    base = add_shadow_bg(im, (34, 30, 44)).resize((32 * scale, 32 * scale), Image.NEAREST)
    d = ImageDraw.Draw(base, "RGBA")
    pt = lambda xy: (int((xy[0] + 0.5) * scale), int((xy[1] + 0.5) * scale))

    bell = pt(rig["bell"])
    core = pt(rig["core"])

    # 4 Articulated 2-Bone FK Tentacles
    for tname, tj in rig["tentacles"].items():
        s_p, m_p, t_p = pt(tj["socket"]), pt(tj["mid"]), pt(tj["tip"])
        d.line([bell, s_p], fill=(120, 235, 170, 140), width=2)
        d.line([s_p, m_p], fill=(72, 235, 145, 240), width=3)
        d.line([m_p, t_p], fill=(160, 245, 110, 240), width=2)
        d.ellipse([m_p[0] - 4, m_p[1] - 4, m_p[0] + 4, m_p[1] + 4], fill=(255, 224, 72, 255), outline=(16, 13, 21, 255))
        d.rectangle([t_p[0] - 3, t_p[1] - 3, t_p[0] + 3, t_p[1] + 3], fill=(255, 108, 92, 255), outline=(16, 13, 21, 255))

    # Bell Root -> Inertial Silt Core
    d.line([bell, core], fill=(255, 165, 64, 240), width=3)
    d.ellipse([bell[0] - 5, bell[1] - 5, bell[0] + 5, bell[1] + 5], fill=(255, 80, 130, 255), outline=(16, 13, 21, 255))
    d.ellipse([core[0] - 5, core[1] - 5, core[0] + 5, core[1] + 5], fill=(255, 224, 110, 255), outline=(16, 13, 21, 255))
    return base


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    master = load_clean_master()
    master.save(OUT_DIR / "master-clean-32.png")
    bell_src, core_src = decompose_master(master)
    anims = build_animations(master, bell_src, core_src)

    meta = {"sprite": "silt-jelly-A", "name_ja": "シルトジェリー", "frame_w": 32, "frame_h": 32, "animations": {}}
    for name, frames_data in anims.items():
        frames = [f for f, _, _ in frames_data]
        durs = [d for _, d, _ in frames_data]
        rigs = [r for _, _, r in frames_data]
        sh = Image.new("RGBA", (32 * len(frames), 32), (0, 0, 0, 0))
        for i, fr in enumerate(frames):
            sh.paste(fr, (i * 32, 0))
        sh_path = OUT_DIR / f"sheet-{name}-v1.png"
        sh.save(sh_path)
        gif_frames = [add_shadow_bg(fr, (30, 27, 38)).resize((192, 192), Image.NEAREST).convert("RGB") for fr in frames]
        gif_frames[0].save(OUT_DIR / f"{name}_x6.gif", save_all=True, append_images=gif_frames[1:], duration=durs, loop=0, disposal=2)
        meta["animations"][name] = {"count": len(frames), "durations_ms": durs, "sheet": sh_path.name, "rigs": rigs}
        print(f"[Silt Jelly] {name}: {len(frames)}f, {sum(durs)}ms -> {sh_path.name}")

    (OUT_DIR / "rig_frames_v1.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    scale, cell = 4, 128
    max_f = max(len(v) for v in anims.values())
    pad, left_w = 14, 272
    row_h = cell + 28
    W = pad + left_w + pad + max_f * (cell + 6) + pad
    H = pad + 32 + 4 * row_h + pad
    board = Image.new("RGBA", (W, H), (24, 23, 30, 255))
    d = ImageDraw.Draw(board)
    d.text((pad, 12), "Silt Jelly (A: Luminous Lagoon Dome) - Hierarchical Bell/Core & 4x 2-Bone FK Tentacle Rig", fill=(242, 234, 210, 255))

    d.text((pad, 44), "Rig Rest Hover (8x Bone/FK Overlay)", fill=(180, 235, 195, 255))
    board.paste(draw_rig_diagram(anims["idle"][0][0], anims["idle"][0][2], 8), (pad, 62))
    d.text((pad, 328), "Rig Attack Spit (Bell Squeeze + Whip)", fill=(255, 210, 130, 255))
    board.paste(draw_rig_diagram(anims["attack"][3][0], anims["attack"][3][2], 8), (pad, 346))

    rx0 = pad + left_w + pad
    titles = [
        ("idle", "1. IDLE (6f) - Weightless Bell Pulse + Inertial Silt Core Slosh + FK Wave"),
        ("walk", "2. WALK (6f) - Medusa Jet-Pulse Propulsion Stroke & Trailing Tentacles"),
        ("attack", "3. ATTACK (7f) - Pressurized Core Charge -> Silt Glob Spit Lunge"),
        ("damage", "4. DAMAGE (5f) - White Flash -> Squishy Recoil & Whipping Tentacles"),
    ]
    for ri, (aname, label) in enumerate(titles):
        ry = 44 + ri * row_h
        d.text((rx0, ry), label, fill=(225, 228, 240, 255))
        for fi, (fr, dur, _) in enumerate(anims[aname]):
            fx = rx0 + fi * (cell + 6)
            board.paste(add_shadow_bg(fr, (32, 29, 41)).resize((cell, cell), Image.NEAREST), (fx, ry + 18))
            d.rectangle([fx, ry + 18, fx + cell - 1, ry + 18 + cell - 1], outline=(62, 60, 76, 255))
            d.text((fx + 4, ry + 21), f"F{fi} ({dur}ms)", fill=(175, 180, 198, 255))

    board.save(OUT_DIR / "silt_jelly_anim_review.png")
    print("Saved:", OUT_DIR / "silt_jelly_anim_review.png")


if __name__ == "__main__":
    main()
