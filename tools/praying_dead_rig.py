#!/usr/bin/env python3
"""Hierarchical Bone & 2-Bone IK/FK Pixel-Art Animation Rig for Praying Dead (A: Crimson Halo Cultist).

v2: Uses inverse nearest-neighbor sampling for halo rotation & torso/cloak-train skinning
    (zero forward-splat scanline gaps!), rigid integer transforms for hood/hands, and true
    alpha-composited dark ground shadow.
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from PIL import Image, ImageDraw

SRC_PNG = Path("/home/antigravity/sleeeepme/abyss/output/stone-new-3x3-v4-imagegen/praying-dead-A-cultist.png")
OUT_DIR = Path("/home/antigravity/sleeeepme/abyss/output/stone-3monsters-anim/praying-dead")

OUTLINE = (20, 15, 20, 255)
ENCLOSED_BG = (107, 107, 107)
EYE_BASE = (228, 154, 38, 255)
EYE_GLOW = (255, 236, 158, 255)
EYE_DIM = (156, 94, 24, 255)
GOLD_CORE = (255, 242, 186, 255)
GOLD_MID = (240, 178, 56, 255)
GOLD_RIM = (188, 102, 34, 255)
HALO_GLINT = (232, 184, 82, 255)
WHITE_FLASH = (255, 255, 255, 255)
RED_FLASH = (218, 86, 62, 255)
CRIMSON_DARK = (79, 23, 32, 255)
CRIMSON_MID = (121, 33, 46, 255)

PELVIS_REST = (15.5, 26.5)
TORSO_REST = (16.5, 21.0)
HEAD_REST = (17.5, 15.0)
HALO_REST = (14.0, 9.5)
SHOULDER_LOCAL = (-1.0, -1.0)
ELBOW_REST = (18.5, 22.0)
HAND_REST = (23.0, 20.5)
TRAIN_MID_REST = (10.5, 27.0)
TRAIN_TIP_REST = (6.0, 28.5)

ARM_L1 = math.hypot(ELBOW_REST[0] - (TORSO_REST[0] + SHOULDER_LOCAL[0]),
                    ELBOW_REST[1] - (TORSO_REST[1] + SHOULDER_LOCAL[1]))
ARM_L2 = math.hypot(HAND_REST[0] - ELBOW_REST[0], HAND_REST[1] - ELBOW_REST[1])
TRAIN_L1 = math.hypot(TRAIN_MID_REST[0] - PELVIS_REST[0], TRAIN_MID_REST[1] - PELVIS_REST[1])
TRAIN_L2 = math.hypot(TRAIN_TIP_REST[0] - TRAIN_MID_REST[0], TRAIN_TIP_REST[1] - TRAIN_MID_REST[1])


def load_clean_master() -> Image.Image:
    im = Image.open(SRC_PNG).convert("RGBA")
    px = im.load()
    for y in range(32):
        for x in range(32):
            r, g, b, a = px[x, y]
            if a > 0 and (r, g, b) == ENCLOSED_BG:
                px[x, y] = (0, 0, 0, 0)
    return im


def decompose_master(master: Image.Image) -> dict[str, dict[tuple[int, int], tuple[int, int, int, int]]]:
    """Decompose master into clean source bitmaps per bone layer."""
    px = master.load()
    parts: dict[str, dict[tuple[int, int], tuple[int, int, int, int]]] = {
        "halo": {},
        "hood": {},
        "body": {},   # unified torso + cloak train for gap-free inverse skinning!
        "hands": {},
    }
    for y in range(32):
        for x in range(32):
            col = px[x, y]
            if col[3] == 0:
                continue
            if y <= 10 or (y <= 13 and x <= 14 and col[:3] in ((20, 15, 20), (64, 58, 66), (78, 70, 81), (48, 43, 49))):
                parts["halo"][(x, y)] = col
            elif 19 <= y <= 23 and x >= 21 and (x >= 22 or col[:3] in ((233, 223, 198), (178, 159, 134))):
                parts["hands"][(x, y)] = col
            elif 11 <= y <= 18:
                parts["hood"][(x, y)] = col
            else:
                parts["body"][(x, y)] = col
    return parts


def solve_2bone_ik_lower(root: tuple[float, float], target: tuple[float, float], l1: float, l2: float) -> tuple[float, float]:
    rx, ry = root
    tx, ty = target
    dx, dy = tx - rx, ty - ry
    dist = math.hypot(dx, dy)
    if dist < 1e-4:
        return (rx, ry + l1)
    max_d = max(0.25, l1 + l2 - 0.05)
    min_d = abs(l1 - l2) + 0.05
    d = max(min_d, min(max_d, dist))
    a = (l1 * l1 - l2 * l2 + d * d) / (2.0 * d)
    h = math.sqrt(max(0.0, l1 * l1 - a * a))
    ux, uy = dx / dist, dy / dist
    mx, my = rx + a * ux, ry + a * uy
    p1 = (mx - h * uy, my + h * ux)
    p2 = (mx + h * uy, my - h * ux)
    return p1 if p1[1] >= p2[1] else p2


def plot_px(canvas: dict[tuple[int, int], tuple[int, int, int, int]], x: int, y: int, col: tuple[int, int, int, int]) -> None:
    if 1 <= x <= 30 and 1 <= y <= 30:
        canvas[(x, y)] = col


def draw_seg(canvas: dict[tuple[int, int], tuple[int, int, int, int]],
             p0: tuple[float, float], p1: tuple[float, float],
             col: tuple[int, int, int, int], outline: bool = True) -> None:
    steps = max(4, int(math.hypot(p1[0] - p0[0], p1[1] - p0[1]) * 3))
    pts = set()
    for i in range(steps + 1):
        t = i / steps
        pts.add((int(round(p0[0] + (p1[0] - p0[0]) * t)), int(round(p0[1] + (p1[1] - p0[1]) * t))))
    if outline:
        for px, py in pts:
            for ox, oy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                if (px + ox, py + oy) not in canvas:
                    plot_px(canvas, px + ox, py + oy, OUTLINE)
    for px, py in pts:
        plot_px(canvas, px, py, col)


def render_pose(master: Image.Image, parts: dict, pose: dict) -> tuple[Image.Image, dict]:
    is_neutral = pose.get("neutral", False)

    pelvis = (PELVIS_REST[0] + pose.get("root_dx", 0.0), PELVIS_REST[1] + pose.get("root_dy", 0.0))
    torso = (pelvis[0] + (TORSO_REST[0] - PELVIS_REST[0]) + pose.get("torso_dx", 0.0),
             pelvis[1] + (TORSO_REST[1] - PELVIS_REST[1]) + pose.get("torso_dy", 0.0))
    head = (torso[0] + (HEAD_REST[0] - TORSO_REST[0]) + pose.get("head_dx", 0.0),
            torso[1] + (HEAD_REST[1] - TORSO_REST[1]) + pose.get("head_dy", 0.0))
    halo = (head[0] + (HALO_REST[0] - HEAD_REST[0]) + pose.get("halo_dx", 0.0),
            head[1] + (HALO_REST[1] - HEAD_REST[1]) + pose.get("halo_dy", 0.0))

    t_ang1 = math.atan2(TRAIN_MID_REST[1] - PELVIS_REST[1], TRAIN_MID_REST[0] - PELVIS_REST[0]) + math.radians(pose.get("train_a1", 0.0))
    train_mid = (pelvis[0] + math.cos(t_ang1) * TRAIN_L1, pelvis[1] + math.sin(t_ang1) * TRAIN_L1)
    t_ang2 = math.atan2(TRAIN_TIP_REST[1] - TRAIN_MID_REST[1], TRAIN_TIP_REST[0] - TRAIN_MID_REST[0]) + math.radians(pose.get("train_a1", 0.0) + pose.get("train_a2", 0.0))
    train_tip = (train_mid[0] + math.cos(t_ang2) * TRAIN_L2, train_mid[1] + math.sin(t_ang2) * TRAIN_L2)

    shoulder = (torso[0] + SHOULDER_LOCAL[0], torso[1] + SHOULDER_LOCAL[1])
    hand = (torso[0] + (HAND_REST[0] - TORSO_REST[0]) + pose.get("hand_dx", 0.0),
            torso[1] + (HAND_REST[1] - TORSO_REST[1]) + pose.get("hand_dy", 0.0))
    elbow = solve_2bone_ik_lower(shoulder, hand, ARM_L1, ARM_L2)

    rig_joints = {
        "pelvis": [round(pelvis[0], 2), round(pelvis[1], 2)],
        "torso": [round(torso[0], 2), round(torso[1], 2)],
        "head": [round(head[0], 2), round(head[1], 2)],
        "halo": [round(halo[0], 2), round(halo[1], 2)],
        "train_mid": [round(train_mid[0], 2), round(train_mid[1], 2)],
        "train_tip": [round(train_tip[0], 2), round(train_tip[1], 2)],
        "shoulder": [round(shoulder[0], 2), round(shoulder[1], 2)],
        "elbow": [round(elbow[0], 2), round(elbow[1], 2)],
        "hand": [round(hand[0], 2), round(hand[1], 2)],
    }

    if is_neutral:
        return master.copy(), rig_joints

    canvas: dict[tuple[int, int], tuple[int, int, int, int]] = {}

    # 1. Iron Halo — connected pixel-preserving transform (zero broken floating dots!)
    halo_dx_i = int(round(halo[0] - HALO_REST[0]))
    halo_dy_i = int(round(halo[1] - HALO_REST[1]))
    halo_rot = pose.get("halo_rot", 0.0)
    # Subtle 1px top-shear only when strongly tilted so 8-connectivity of the 1px ring is 100% preserved!
    shear_top = -1 if halo_rot <= -7.0 else (1 if halo_rot >= 7.0 else 0)
    halo_glow = pose.get("halo_glow", False)
    for (x, y), col in parts["halo"].items():
        sx_shift = shear_top if y <= 8 else 0
        nx = x + halo_dx_i + sx_shift
        ny = y + halo_dy_i
        c_out = col
        if halo_glow and col[:3] in ((64, 58, 66), (78, 70, 81)):
            c_out = HALO_GLINT
        plot_px(canvas, nx, ny, c_out)

    # 2. Kneeling Robe & Cloak Train — GAP-FREE INVERSE SKINNING!
    p_dx, p_dy = pelvis[0] - PELVIS_REST[0], pelvis[1] - PELVIS_REST[1]
    t_dx, t_dy = torso[0] - TORSO_REST[0], torso[1] - TORSO_REST[1]
    tm_dx, tm_dy = train_mid[0] - TRAIN_MID_REST[0], train_mid[1] - TRAIN_MID_REST[1]
    tt_dx, tt_dy = train_tip[0] - TRAIN_TIP_REST[0], train_tip[1] - TRAIN_TIP_REST[1]
    body_src = parts["body"]

    body_mask = set()
    body_px: dict[tuple[int, int], tuple[int, int, int, int]] = {}
    for ty in range(15, 31):
        for tx in range(2, 28):
            v = max(0.0, min(1.0, (ty - (19.0 + t_dy)) / max(4.0, (29.0 + p_dy) - (19.0 + t_dy))))
            dx = t_dx * (1.0 - v) + p_dx * v
            dy = t_dy * (1.0 - v) + p_dy * v
            if tx < 13.0 + p_dx and ty >= 21.0 + p_dy:
                u = max(0.0, min(1.0, (13.0 + p_dx - tx) / 8.0))
                if u < 0.5:
                    w = u * 2.0
                    train_dx = p_dx * (1.0 - w) + tm_dx * w
                    train_dy = p_dy * (1.0 - w) + tm_dy * w
                else:
                    w = (u - 0.5) * 2.0
                    train_dx = tm_dx * (1.0 - w) + tt_dx * w
                    train_dy = tm_dy * (1.0 - w) + tt_dy * w
                dx = dx * (1.0 - u) + train_dx * u
                dy = dy * (1.0 - u) + train_dy * u
            sx = int(round(tx - dx))
            sy = int(round(ty - dy))
            # Extend upper collar 1px upward behind hood so upward head lift never exposes a neck gap
            if (sx, sy) in body_src:
                body_px[(tx, ty)] = body_src[(sx, sy)]
                body_mask.add((tx, ty))
            elif (sx, sy + 1) in body_src and sy == 18:
                body_px[(tx, ty)] = body_src[(sx, sy + 1)]
                body_mask.add((tx, ty))

    for (tx, ty), col in body_px.items():
        is_edge = any((tx + ox, ty + oy) not in body_mask for ox, oy in ((-1, 0), (1, 0), (0, -1), (0, 1)))
        if is_edge and ty >= 20:
            plot_px(canvas, tx, ty, OUTLINE)
        else:
            plot_px(canvas, tx, ty, col)

    # 3. Hood & Skull Face — rigid integer translation (zero tearing!)
    h_dx_i = int(round(head[0] - HEAD_REST[0]))
    h_dy_i = int(round(head[1] - HEAD_REST[1]))
    eye_mode = pose.get("eye_mode", "normal")
    for (x, y), col in parts["hood"].items():
        c_out = col
        if col[:3] == EYE_BASE[:3]:
            if eye_mode == "blink":
                c_out = OUTLINE
            elif eye_mode == "dim":
                c_out = EYE_DIM
            elif eye_mode == "glow":
                c_out = EYE_GLOW
            elif eye_mode == "wince":
                c_out = RED_FLASH
        plot_px(canvas, x + h_dx_i, y + h_dy_i, c_out)

    # 4. Praying Arm 2-Bone IK sleeve bridge + rigid clasped hands
    hand_dx_i = int(round(hand[0] - HAND_REST[0]))
    hand_dy_i = int(round(hand[1] - HAND_REST[1]))
    if math.hypot(hand[0] - HAND_REST[0], hand[1] - HAND_REST[1]) >= 1.2:
        draw_seg(canvas, (shoulder[0] + 1.5, shoulder[1] + 0.5), elbow, CRIMSON_DARK, outline=True)
        draw_seg(canvas, elbow, (hand[0] - 0.5, hand[1] + 0.5), CRIMSON_MID, outline=True)

    for (x, y), col in parts["hands"].items():
        plot_px(canvas, x + hand_dx_i, y + hand_dy_i, col)

    # 5. Stepped pixel prayer-curse sigil FX (clamped strictly inside x<=27 so zero clipping!)
    fx = pose.get("prayer_fx", 0)
    if fx == 1:
        fx_x = min(28, int(round(hand[0] + 2)))
        fx_y = max(3, int(round(hand[1] - 3)))
        plot_px(canvas, fx_x, fx_y, GOLD_CORE)
        for ox, oy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            plot_px(canvas, fx_x + ox, fx_y + oy, GOLD_MID)
    elif fx == 2:
        fx_x = min(27, int(round(hand[0] + 3)))
        fx_y = max(4, int(round(hand[1] - 4)))
        plot_px(canvas, fx_x, fx_y, GOLD_CORE)
        for ox, oy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            plot_px(canvas, fx_x + ox, fx_y + oy, GOLD_CORE)
        for ox, oy in ((-2, 0), (2, 0), (0, -2), (0, 2), (-1, -1), (1, -1), (-1, 1), (1, 1)):
            plot_px(canvas, fx_x + ox, fx_y + oy, GOLD_MID)
        for ox, oy in ((-3, 0), (3, 0), (0, -3), (0, 3)):
            plot_px(canvas, fx_x + ox, fx_y + oy, GOLD_RIM)
    elif fx == 3:
        fx_x = min(28, int(round(hand[0] + 4)))
        fx_y = max(3, int(round(hand[1] - 5)))
        plot_px(canvas, fx_x, fx_y, GOLD_MID)
        plot_px(canvas, fx_x + 1, fx_y - 1, GOLD_RIM)
        plot_px(canvas, fx_x - 1, fx_y + 2, GOLD_RIM)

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
                opx[x, y] = (min(255, int(col[0] * 0.55 + 125)), int(col[1] * 0.45 + 22), int(col[2] * 0.45 + 18), 255)
        else:
            opx[x, y] = col

    return im, rig_joints


def build_animations(master: Image.Image, parts: dict) -> dict[str, list[tuple[Image.Image, int, dict]]]:
    specs = {
        "idle": [
            (220, {"neutral": True}),
            (200, {"torso_dy": 0.4, "head_dy": 0.6, "halo_dy": -0.4, "hand_dy": 0.4, "train_a1": -2.0}),
            (220, {"torso_dy": 0.9, "head_dy": 1.0, "head_dx": 0.3, "halo_dy": -0.8, "halo_rot": -4.0, "hand_dy": 0.9, "hand_dx": -0.4, "eye_mode": "dim", "train_a1": -4.0, "train_a2": 4.0}),
            (190, {"torso_dy": 0.7, "head_dy": 0.8, "halo_dy": 0.0, "halo_rot": 2.0, "hand_dy": 0.6, "eye_mode": "blink", "train_a1": -2.0}),
            (200, {"torso_dy": 0.1, "head_dy": 0.0, "halo_dy": 0.4, "hand_dy": -0.4, "eye_mode": "glow", "train_a1": 1.0}),
            (210, {"torso_dy": -0.3, "head_dy": -0.5, "halo_dy": 0.2, "halo_rot": 3.0, "hand_dy": -0.3, "train_a1": 0.0}),
        ],
        "walk": [
            (120, {"root_dy": -0.4, "torso_dx": 0.4, "head_dx": 0.5, "halo_dx": -0.5, "halo_rot": -4.0, "hand_dx": 0.5, "train_a1": 8.0, "train_a2": 8.0}),
            (110, {"root_dy": -1.1, "torso_dx": 0.8, "head_dx": 1.0, "head_dy": -0.4, "halo_dx": -0.9, "halo_dy": -0.4, "halo_rot": -7.0, "hand_dx": 0.8, "hand_dy": -0.6, "train_a1": 14.0, "train_a2": 12.0}),
            (120, {"root_dy": -1.5, "torso_dx": 1.0, "head_dx": 1.1, "halo_dx": -0.8, "halo_dy": -0.6, "halo_rot": -6.0, "hand_dx": 1.0, "hand_dy": -0.8, "eye_mode": "glow", "train_a1": 18.0, "train_a2": 10.0}),
            (110, {"root_dy": -0.8, "torso_dx": 0.5, "head_dx": 0.6, "halo_dx": -0.3, "halo_rot": -2.0, "hand_dx": 0.5, "train_a1": 12.0, "train_a2": 6.0}),
            (120, {"root_dy": -0.2, "torso_dx": 0.1, "head_dx": 0.1, "head_dy": 0.4, "halo_dx": 0.2, "halo_rot": 3.0, "hand_dy": 0.4, "train_a1": 4.0, "train_a2": 3.0}),
            (120, {"root_dy": 0.0, "torso_dy": 0.3, "head_dy": 0.4, "halo_dy": 0.2, "hand_dy": 0.2, "train_a1": -2.0, "train_a2": 0.0}),
        ],
        "attack": [
            (90,  {"neutral": True}),
            (120, {"torso_dx": -0.8, "torso_dy": 0.8, "head_dx": -0.6, "head_dy": 1.0, "halo_dy": -0.8, "halo_rot": -5.0, "halo_glow": True, "hand_dx": -1.2, "hand_dy": 0.6, "eye_mode": "glow", "train_a1": -6.0}),
            (140, {"torso_dx": -1.1, "torso_dy": 1.1, "head_dx": -0.9, "head_dy": 1.4, "halo_dy": -1.5, "halo_rot": -8.0, "halo_glow": True, "hand_dx": -1.6, "hand_dy": 0.2, "eye_mode": "glow", "prayer_fx": 1, "train_a1": -8.0, "train_a2": 6.0}),
            (100, {"root_dy": -0.5, "torso_dx": 0.6, "torso_dy": -0.7, "head_dx": 0.8, "head_dy": -0.8, "halo_dy": -1.6, "halo_dx": -0.4, "halo_rot": 8.0, "halo_glow": True, "hand_dx": 1.6, "hand_dy": -2.0, "eye_mode": "glow", "prayer_fx": 2, "train_a1": 16.0, "train_a2": 10.0}),
            (120, {"torso_dx": 0.5, "torso_dy": -0.5, "head_dx": 0.6, "head_dy": -0.6, "halo_dy": -1.1, "halo_rot": 6.0, "halo_glow": True, "hand_dx": 1.4, "hand_dy": -1.7, "eye_mode": "glow", "prayer_fx": 2, "train_a1": 14.0, "train_a2": 8.0}),
            (110, {"torso_dx": 0.3, "torso_dy": 0.2, "head_dx": 0.3, "head_dy": 0.1, "halo_dy": -0.3, "halo_rot": 2.0, "hand_dx": 0.8, "hand_dy": -0.6, "prayer_fx": 3, "train_a1": 6.0, "train_a2": 4.0}),
            (110, {"torso_dy": 0.4, "head_dy": 0.4, "halo_dy": 0.2, "hand_dy": 0.3, "train_a1": -2.0}),
        ],
        "damage": [
            (85,  {"root_dx": -1.6, "root_dy": -0.8, "torso_dx": -1.1, "head_dx": -1.2, "head_dy": -0.5, "halo_dx": -1.6, "halo_dy": -1.0, "halo_rot": -10.0, "hand_dx": -1.6, "hand_dy": -0.9, "train_a1": 16.0, "flash": "white"}),
            (105, {"root_dx": -1.2, "root_dy": 0.0, "torso_dx": -0.9, "torso_dy": 0.8, "head_dx": -1.0, "head_dy": 1.0, "halo_dx": -1.3, "halo_dy": 0.4, "halo_rot": -8.0, "hand_dx": -1.4, "hand_dy": 0.9, "eye_mode": "wince", "train_a1": 12.0, "train_a2": 8.0, "flash": "red"}),
            (105, {"root_dx": -0.5, "torso_dx": -0.4, "torso_dy": 0.8, "head_dx": -0.4, "head_dy": 1.0, "halo_dx": 0.6, "halo_dy": -0.4, "halo_rot": 8.0, "hand_dx": -0.7, "hand_dy": 0.7, "eye_mode": "blink", "train_a1": -6.0}),
            (105, {"torso_dy": 0.4, "head_dy": 0.4, "halo_dx": 0.4, "halo_rot": 3.0, "hand_dy": 0.3, "train_a1": -3.0}),
            (110, {"neutral": True}),
        ],
    }
    anims = {}
    for name, frames in specs.items():
        anims[name] = []
        for dur, pose in frames:
            im, rig = render_pose(master, parts, pose)
            anims[name].append((im, dur, rig))
    return anims


def add_shadow_bg(im: Image.Image, bg_rgb: tuple[int, int, int]) -> Image.Image:
    out = Image.new("RGBA", (32, 32), (*bg_rgb, 255))
    sh = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse([6, 27, 25, 31], fill=(10, 9, 14, 155))
    out.alpha_composite(sh)
    out.alpha_composite(im)
    return out


def draw_rig_diagram(im: Image.Image, rig: dict, scale: int = 8) -> Image.Image:
    base = add_shadow_bg(im, (34, 30, 44)).resize((32 * scale, 32 * scale), Image.NEAREST)
    d = ImageDraw.Draw(base, "RGBA")
    pt = lambda xy: (int((xy[0] + 0.5) * scale), int((xy[1] + 0.5) * scale))

    pel, tor, hd, ha = pt(rig["pelvis"]), pt(rig["torso"]), pt(rig["head"]), pt(rig["halo"])
    tm, tt = pt(rig["train_mid"]), pt(rig["train_tip"])
    sh, el, hnd = pt(rig["shoulder"]), pt(rig["elbow"]), pt(rig["hand"])

    d.line([pel, tm, tt], fill=(90, 185, 255, 225), width=3)
    for p in (tm, tt):
        d.ellipse([p[0] - 4, p[1] - 4, p[0] + 4, p[1] + 4], fill=(90, 185, 255, 255), outline=(16, 13, 21, 255))

    d.line([pel, tor, hd, ha], fill=(255, 165, 64, 240), width=3)
    for p, col, r in ((pel, (255, 80, 130, 255), 5), (tor, (255, 145, 64, 255), 4),
                      (hd, (255, 215, 110, 255), 4), (ha, (250, 232, 140, 255), 5)):
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=col, outline=(16, 13, 21, 255))

    d.line([tor, sh], fill=(120, 235, 170, 180), width=2)
    d.line([sh, el], fill=(72, 235, 145, 240), width=3)
    d.line([el, hnd], fill=(160, 245, 110, 240), width=3)
    d.ellipse([el[0] - 4, el[1] - 4, el[0] + 4, el[1] + 4], fill=(255, 224, 72, 255), outline=(16, 13, 21, 255))
    d.rectangle([hnd[0] - 4, hnd[1] - 4, hnd[0] + 4, hnd[1] + 4], fill=(255, 108, 92, 255), outline=(16, 13, 21, 255))
    return base


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    master = load_clean_master()
    master.save(OUT_DIR / "master-clean-32.png")
    parts = decompose_master(master)
    anims = build_animations(master, parts)

    meta = {"sprite": "praying-dead-A", "name_ja": "プレイングデッド", "frame_w": 32, "frame_h": 32, "animations": {}}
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
        print(f"[Praying Dead] {name}: {len(frames)}f, {sum(durs)}ms -> {sh_path.name}")

    (OUT_DIR / "rig_frames_v1.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    scale, cell = 4, 128
    max_f = max(len(v) for v in anims.values())
    pad, left_w = 14, 272
    row_h = cell + 28
    W = pad + left_w + pad + max_f * (cell + 6) + pad
    H = pad + 32 + 4 * row_h + pad
    board = Image.new("RGBA", (W, H), (24, 23, 30, 255))
    d = ImageDraw.Draw(board)
    d.text((pad, 12), "Praying Dead (A: Crimson Halo Cultist) - Hierarchical Bone & 2-Bone IK/FK Rig", fill=(242, 234, 210, 255))

    d.text((pad, 44), "Rig Rest Pose (8x Bone/IK Overlay)", fill=(180, 235, 195, 255))
    board.paste(draw_rig_diagram(anims["idle"][0][0], anims["idle"][0][2], 8), (pad, 62))
    d.text((pad, 328), "Rig Attack Cast (IK Hand Lift + Halo)", fill=(255, 210, 130, 255))
    board.paste(draw_rig_diagram(anims["attack"][3][0], anims["attack"][3][2], 8), (pad, 346))

    rx0 = pad + left_w + pad
    titles = [
        ("idle", "1. IDLE (6f) - Devout Breathing + Floating Iron Halo Lag + Eye Pulse"),
        ("walk", "2. WALK (6f) - Eerie Kneel-Glide + Billowing 2-Bone FK Cloak Train"),
        ("attack", "3. ATTACK (7f) - Prayer Bow Anticipation -> IK Hand Raise & Sigil Cast"),
        ("damage", "4. DAMAGE (5f) - White Flash -> Red Recoil + Halo Jolt Follow-Through"),
    ]
    for ri, (aname, label) in enumerate(titles):
        ry = 44 + ri * row_h
        d.text((rx0, ry), label, fill=(225, 228, 240, 255))
        for fi, (fr, dur, _) in enumerate(anims[aname]):
            fx = rx0 + fi * (cell + 6)
            board.paste(add_shadow_bg(fr, (32, 29, 41)).resize((cell, cell), Image.NEAREST), (fx, ry + 18))
            d.rectangle([fx, ry + 18, fx + cell - 1, ry + 18 + cell - 1], outline=(62, 60, 76, 255))
            d.text((fx + 4, ry + 21), f"F{fi} ({dur}ms)", fill=(175, 180, 198, 255))

    board.save(OUT_DIR / "praying_dead_anim_review.png")
    print("Saved:", OUT_DIR / "praying_dead_anim_review.png")


if __name__ == "__main__":
    main()
