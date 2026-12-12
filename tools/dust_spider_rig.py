#!/usr/bin/env python3
"""Hierarchical Bone & 2-Bone IK Pixel-Art Animation Rig for Dust Spider (v17).

Skeleton hierarchy:
  thorax_root (pivot 18.5, 16.0)
    ├── abdomen (waist pedicel pivot 15.0, 14.0) — exact user-retouched dust-spot orb
    ├── head (attached to thorax_root) — exact user-retouched 4-eye chibi head
    │     ├── eyes (4 gleaming amber eyes: blink / charge-glow / wince states)
    │     ├── fang_L (local +0.5, +2.0) — independent left chelicera
    │     └── fang_R (local +2.5, +2.0) — independent right chelicera
    ├── leg_IV    [2-bone IK/FK] coxa(-3.5,-1.0) -> knee -> foot (rest: 4, 22)
    ├── leg_III   [2-bone IK/FK] coxa(-2.5, 0.0) -> knee -> foot (rest: 9, 22)
    ├── leg_II    [2-bone IK/FK] coxa(-1.5,+1.0) -> knee -> foot (rest: 14, 22)
    ├── leg_I     [2-bone IK/FK] coxa(+3.5,-1.0) -> knee -> foot (rest: 29, 22)
    ├── far_rear  [2-bone IK/FK] coxa(-4.5, 0.0) -> knee -> foot (rest: 8, 21)
    └── far_front [2-bone IK/FK] coxa(+3.5, 0.0) -> knee -> foot (rest: 24, 20)

Generates:
  - Transparent 32x32 sprite sheets (sheet-{idle,walk,attack,damage}-v17.png)
  - 6x animated GIF previews ({idle,walk,attack,damage}_x6.gif)
  - Rig bone-structure diagram + all 4 animation filmstrips (dust_spider_v17_anim_review.png)
  - rig_frames_v17.json (with per-frame bone joint coordinates for live rig overlay inspection)
"""
from __future__ import annotations

import json
import math
import os
import subprocess
import sys
from pathlib import Path
from PIL import Image, ImageDraw

MASTER_PNG = Path("/home/antigravity/sleeeepme/abyss/proto/assets/sprites/enemies/dust-spider/right-idle-tinyrpg-v17.png")
OUT_DIR = Path("/home/antigravity/sleeeepme/abyss/output/dust-spider-v17-anim")
ART_DIR = Path("/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/84e18bb7-8084-4501-b9d0-64328f6dc2b4")
TOOLKIT = Path("/home/antigravity/sleeeepme/abyss/.agents/plugins/pixel-art-forge/skills/pixel-art-forge/scripts/pixel_toolkit.py")

# Exact user-retouched v17 palette + subtle combat FX colors
PAL = {
    ".": (0, 0, 0, 0),
    "k": (16, 13, 21, 255),     # #100d15 outline
    "s": (37, 37, 52, 255),     # #252534 deep slate / far legs
    "c": (58, 57, 69, 255),     # #3a3945 dark slate chitin
    "m": (90, 88, 102, 255),    # #5a5866 mid slate chitin
    "h": (132, 130, 148, 255),  # #848294 knee cap / forehead sheen
    "d": (106, 94, 82, 255),    # #6a5e52 warm ash shadow
    "p": (78, 69, 64, 255),     # #4e4540 ash spot dark
    "a": (152, 140, 118, 255),  # #988c76 ash mid / dusty fangs (F2)
    "l": (198, 186, 158, 255),  # #c6ba9e ash light
    "i": (236, 226, 198, 255),  # #ece2c6 ivory highlight / silk spit core
    "e": (244, 178, 66, 255),   # #f4b242 bright amber eye
    "g": (255, 242, 186, 255),  # #fff2ba eye charge / hit spark bright
    "w": (255, 255, 255, 255),  # #ffffff pure hit-flash white
    "r": (214, 92, 62, 255),    # #d65c3e damage flash warm ember
}
RGB_TO_CH = {v[:3]: k for k, v in PAL.items() if k != "."}

# Exact body-part bitmaps matching user's retouched right-idle-tinyrpg-v17.png pixel-for-pixel!
ABDOMEN_ROWS = [
    (7,  8, "kkkkk"),
    (8,  7, "kiiillk"),
    (9,  6, "kiilpaalk"),
    (10, 5, "kiilppaaaak"),
    (11, 5, "kllllaaapdk"),
    (12, 5, "kllapdaaddk"),
    (13, 5, "kaaaddddddk"),
    (14, 6, "kkddddddk"),
    (15, 8, "kkkkkk"),
]

# User's exact 4-eyed retouched chibi head (outer eyes at (17,15),(22,15); inner eyes at (19,16),(21,16))!
HEAD_ROWS = [
    (12, 17, "kkkkk"),
    (13, 16, "kmhhhmk"),
    (14, 16, "kmmhhmmk"),
    (15, 16, "kemmmmek"),   # outer amber eyes at x=17, 22 (with outline x=16, 23 below!)
    (16, 16, "kccececk"),   # inner amber eyes at x=19, 21!
    (17, 17, "kcccck"),
]
# Exact 4 eye coordinates in head rest space:
EYE_OUTER = [(17, 15), (22, 15)]
EYE_INNER = [(19, 16), (21, 16)]

# Hierarchical Rig Specification (rest coordinates in 32x32 space)
ROOT_REST = (18.5, 16.0)
WAIST_LOCAL = (-3.5, -2.0)  # (15.0, 14.0)

# Leg definitions: local coxa offset from ROOT_REST, rest knee, rest foot, bend side (-1=left/up, +1=right/up)
LEG_SPECS = {
    "far_rear":  {"coxa": (-4.5, -0.5), "rest_knee": (9.0, 16.0),  "rest_foot": (8.0, 21.0),  "far": True,  "side": -1},
    "far_front": {"coxa": (3.5,  -0.5), "rest_knee": (24.0, 16.0), "rest_foot": (24.0, 20.0), "far": True,  "side": 1},
    "leg_IV":    {"coxa": (-3.5, -1.0), "rest_knee": (10.0, 14.0), "rest_foot": (4.0, 22.0),  "far": False, "side": -1},
    "leg_III":   {"coxa": (-2.5,  0.0), "rest_knee": (13.0, 15.0), "rest_foot": (9.0, 22.0),  "far": False, "side": -1},
    "leg_II":    {"coxa": (-1.5,  1.0), "rest_knee": (16.0, 17.0), "rest_foot": (14.0, 22.0), "far": False, "side": -1},
    "leg_I":     {"coxa": (3.5,  -1.0), "rest_knee": (25.0, 14.0), "rest_foot": (29.0, 22.0), "far": False, "side": 1},
}

# Precompute exact rest bone lengths L1 (femur) and L2 (tibia) for analytical 2-bone IK!
for _name, _sp in LEG_SPECS.items():
    cx = ROOT_REST[0] + _sp["coxa"][0]
    cy = ROOT_REST[1] + _sp["coxa"][1]
    kx, ky = _sp["rest_knee"]
    fx, fy = _sp["rest_foot"]
    _sp["L1"] = math.hypot(kx - cx, ky - cy)
    _sp["L2"] = math.hypot(fx - kx, fy - ky)


def solve_2bone_ik(
    coxa: tuple[float, float],
    foot: tuple[float, float],
    L1: float,
    L2: float,
    *,
    knee_lift_bias: float = 0.0,
) -> tuple[float, float]:
    """Analytical 2-bone IK solver returning the upper (arachnid high-knee) joint coordinate."""
    cx, cy = coxa
    fx, fy = foot
    dx, dy = fx - cx, fy - cy
    d = math.hypot(dx, dy)
    min_d = abs(L1 - L2) + 0.15
    max_d = L1 + L2 - 0.05
    d_clamped = max(min_d, min(max_d, d))
    if d < 1e-5:
        return (cx, cy - L1)
    # Law of cosines for angle at coxa between chord and femur
    cos_a = (L1 * L1 + d_clamped * d_clamped - L2 * L2) / (2.0 * L1 * d_clamped)
    cos_a = max(-1.0, min(1.0, cos_a))
    a = math.acos(cos_a)
    base_ang = math.atan2(dy, dx)
    # Two candidate knee positions (+/- a); ALWAYS choose the HIGHER knee (smaller y in screen space!)
    cand1 = (cx + L1 * math.cos(base_ang + a), cy + L1 * math.sin(base_ang + a))
    cand2 = (cx + L1 * math.cos(base_ang - a), cy + L1 * math.sin(base_ang - a))
    kx, ky = cand1 if cand1[1] <= cand2[1] else cand2
    return (kx, ky - knee_lift_bias)


def bresenham(x0: int, y0: int, x1: int, y1: int) -> list[tuple[int, int]]:
    pts = []
    dx, dy = abs(x1 - x0), abs(y1 - y0)
    sx = 1 if x0 < x1 else -1
    sy = 1 if y0 < y1 else -1
    err = dx - dy
    x, y = x0, y0
    while True:
        pts.append((x, y))
        if x == x1 and y == y1:
            break
        e2 = 2 * err
        if e2 > -dy:
            err -= dy
            x += sx
        if e2 < dx:
            err += dx
            y += sy
    return pts


def rasterize_ik_leg(
    g: list[list[str]],
    coxa: tuple[float, float],
    knee: tuple[float, float],
    foot: tuple[float, float],
    *,
    far: bool = False,
    side: int = -1,
) -> None:
    """Rasterize a 2-bone IK spider leg cleanly on the 32x32 grid with smooth taper & zero ankle bulges."""
    def put(x: int, y: int, ch: str) -> None:
        if 0 <= x < 32 and 0 <= y < 32:
            g[y][x] = ch

    cx, cy = int(round(coxa[0])), int(round(coxa[1]))
    kx, ky = int(round(knee[0])), int(round(knee[1]))
    fx, fy = int(round(foot[0])), int(round(foot[1]))
    femur = bresenham(cx, cy, kx, ky)
    tibia = bresenham(kx, ky, fx, fy)

    if far:
        for x, y in femur:
            put(x, y, "s")
        for idx, (x, y) in enumerate(tibia):
            put(x, y, "k" if idx == len(tibia) - 1 else "s")
        return

    # Near leg: clean outlined femur -> bright knee cap -> tapered tibia (zero ankle bulge!)
    core = set(femur + tibia)
    # 1. Femur top & bottom crisp 1px outline
    for x, y in femur:
        for nx, ny in ((x, y - 1), (x, y + 1)):
            if (nx, ny) not in core:
                put(nx, ny, "k")
    # Knee cap full outline
    for nx, ny in ((kx - 1, ky), (kx + 1, ky), (kx, ky - 1), (kx, ky + 1)):
        if (nx, ny) not in core:
            put(nx, ny, "k")

    # 2. Tibia clean tapered outline:
    #    upper 55%: lr outline; next 25%: outer-side-only outline; last 2px: pure 1px sharp claw tip!
    n_t = max(1, len(tibia) - 1)
    out_dir = 1 if fx >= kx else -1
    for idx, (x, y) in enumerate(tibia):
        if idx == 0:
            continue
        frac = idx / n_t
        if idx >= len(tibia) - 2:
            continue  # sharp 1px claw tip (no side bloat!)
        if frac < 0.58:
            for nx in (x - 1, x + 1):
                if (nx, y) not in core:
                    put(nx, y, "k")
        else:
            nx = x + out_dir
            if (nx, y) not in core:
                put(nx, y, "k")

    # 3. Fill core colors on top of outlines
    for idx, (x, y) in enumerate(femur):
        put(x, y, "c" if idx == 0 else "m")
    for idx, (x, y) in enumerate(tibia):
        if idx == 0:
            continue
        frac = idx / n_t
        if idx >= len(tibia) - 2:
            put(x, y, "k")
        elif frac < 0.35:
            put(x, y, "m")
        elif frac < 0.65:
            put(x, y, "c")
        else:
            put(x, y, "s")
    # Crisp bright knee joint cap
    put(kx, ky, "h")


def render_pose(
    *,
    root_off: tuple[float, float] = (0.0, 0.0),
    abd_off: tuple[float, float] = (0.0, 0.0),
    head_off: tuple[float, float] = (0.0, 0.0),
    fang_L_off: tuple[int, int] = (0, 0),
    fang_R_off: tuple[int, int] = (0, 0),
    eye_mode: str = "normal",        # "normal" | "blink" | "charge" | "wince"
    foot_overrides: dict[str, tuple[float, float]] | None = None,
    knee_overrides: dict[str, tuple[float, float]] | None = None,
    fx: list[tuple[int, int, str]] | None = None,
    tint: str | None = None,         # None | "white" | "red"
    exact_rest: bool = False,
) -> tuple[Image.Image, dict]:
    """Evaluate the hierarchical bone rig and render a crisp 32x32 frame + joint telemetry."""
    rx = ROOT_REST[0] + root_off[0]
    ry = ROOT_REST[1] + root_off[1]
    foot_ov = foot_overrides or {}
    knee_ov = knee_overrides or {}

    # Solve ALL 6 leg bones via 2-bone IK (or explicit FK knee override for raised threat poses)
    leg_joints: dict[str, dict] = {}
    for name, sp in LEG_SPECS.items():
        coxa = (rx + sp["coxa"][0], ry + sp["coxa"][1])
        foot = foot_ov.get(name, sp["rest_foot"])
        if name in knee_ov:
            knee = knee_ov[name]
        else:
            knee = solve_2bone_ik(coxa, foot, sp["L1"], sp["L2"])
        leg_joints[name] = {
            "coxa": [round(coxa[0], 2), round(coxa[1], 2)],
            "knee": [round(knee[0], 2), round(knee[1], 2)],
            "foot": [round(foot[0], 2), round(foot[1], 2)],
            "far": sp["far"],
        }

    rig_info = {
        "root": [round(rx, 2), round(ry, 2)],
        "waist": [round(rx + WAIST_LOCAL[0], 2), round(ry + WAIST_LOCAL[1], 2)],
        "abdomen": [round(10.0 + root_off[0] + abd_off[0], 2), round(11.0 + root_off[1] + abd_off[1], 2)],
        "head": [round(19.5 + root_off[0] + head_off[0], 2), round(15.0 + root_off[1] + head_off[1], 2)],
        "legs": leg_joints,
    }

    # Exact bit-identical master sprite for neutral rest pose (guarantees 100% fidelity to user's retouch!)
    if exact_rest and tint is None and not fx:
        return Image.open(MASTER_PNG).convert("RGBA"), rig_info

    g = [["." for _ in range(32)] for _ in range(32)]

    def put(x: int, y: int, ch: str) -> None:
        if 0 <= x < 32 and 0 <= y < 32:
            g[y][x] = ch

    def put_row(y: int, x0: int, s: str) -> None:
        for i, ch in enumerate(s):
            if ch != " ":
                put(x0 + i, y, ch)

    # 1. Far-side legs (behind body)
    for lname in ("far_rear", "far_front"):
        lj = leg_joints[lname]
        rasterize_ik_leg(g, lj["coxa"], lj["knee"], lj["foot"], far=True, side=LEG_SPECS[lname]["side"])

    # 2. Child Bone: Abdomen (follows root + secondary overlap offset)
    adx = int(round(root_off[0] + abd_off[0]))
    ady = int(round(root_off[1] + abd_off[1]))
    for y, x0, s in ABDOMEN_ROWS:
        put_row(y + ady, x0 + adx, s)

    # Flexible waist/pedicel connector bridging abdomen & thorax dynamically!
    wx = int(round(rx + WAIST_LOCAL[0]))
    wy = int(round(ry + WAIST_LOCAL[1]))
    put(wx, wy - 1, "k"); put(wx + 1, wy - 1, "k")
    put(wx, wy, "s");     put(wx + 1, wy, "k")
    put(wx, wy + 1, "s"); put(wx + 1, wy + 1, "k")

    # 3. Child Bone: Head / Cephalothorax (follows root + head_off)
    hdx = int(round(root_off[0] + head_off[0]))
    hdy = int(round(root_off[1] + head_off[1]))
    for y, x0, s in HEAD_ROWS:
        put_row(y + hdy, x0 + hdx, s)
    # Right head outline closure
    put(23 + hdx, 15 + hdy, "k")
    put(23 + hdx, 16 + hdy, "k")
    put(22 + hdx, 17 + hdy, "k")

    # 4. Near-side 2-Bone IK Legs (all 4 radiating from thorax sockets!)
    for lname in ("leg_IV", "leg_III", "leg_II", "leg_I"):
        lj = leg_joints[lname]
        rasterize_ik_leg(g, lj["coxa"], lj["knee"], lj["foot"], far=False, side=LEG_SPECS[lname]["side"])

    # 5. Re-stamp Head Face + Expressive 4 Eyes + Rigged Fangs cleanly on top of leg sockets
    for y, x0, s in HEAD_ROWS[2:]:  # rows y=14..17 face interior
        for i, ch in enumerate(s):
            if ch != " " and not (y == 17 and i == 0):
                put(x0 + i + hdx, y + hdy, ch)
    put(22 + hdx, 14 + hdy, "m")
    put(23 + hdx, 15 + hdy, "k")
    put(23 + hdx, 16 + hdy, "k")

    # Apply eye state (4 eyes!)
    for ex, ey in EYE_OUTER + EYE_INNER:
        px_x, px_y = ex + hdx, ey + hdy
        if eye_mode == "normal":
            put(px_x, px_y, "e")
        elif eye_mode == "blink":
            put(px_x, px_y, "c")
        elif eye_mode == "charge":
            put(px_x, px_y, "g")
        elif eye_mode == "wince":
            put(px_x, px_y, "d" if (ex, ey) in EYE_OUTER else "k")

    # Rigged independent Fangs (fang_L & fang_R, F2 dusty ash color `a`!)
    flx, fly = 19 + hdx + fang_L_off[0], 18 + hdy + fang_L_off[1]
    frx, fry = 21 + hdx + fang_R_off[0], 18 + hdy + fang_R_off[1]
    for fx_p, fy_p in ((flx, fly), (frx, fry)):
        put(fx_p - 1, fy_p, "k")
        put(fx_p + 1, fy_p, "k")
        put(fx_p, fy_p - 1, "k")
        put(fx_p, fy_p + 1, "k")
    put(flx, fly, "a")
    put(frx, fry, "a")

    # Convert grid to RGBA Image
    im = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    px = im.load()
    for y in range(32):
        for x in range(32):
            ch = g[y][x]
            if ch != ".":
                px[x, y] = PAL[ch]

    # Optional Hit-Flash Tint (for combat damage clarity!)
    if tint == "white":
        for y in range(32):
            for x in range(32):
                r, gr, b, a = px[x, y]
                if a:
                    px[x, y] = (16, 13, 21, 255) if (r, gr, b) == (16, 13, 21) else (255, 252, 240, 255)
    elif tint == "red":
        for y in range(32):
            for x in range(32):
                r, gr, b, a = px[x, y]
                if a:
                    if (r, gr, b) == (16, 13, 21):
                        px[x, y] = (54, 16, 20, 255)
                    else:
                        px[x, y] = (min(255, (r + 225) // 2), (gr + 64) // 2, (b + 48) // 2, 255)

    # Optional Pixel FX overlay (silk-dust spit / hit sparks / dust puffs)
    if fx:
        for fx_x, fx_y, fch in fx:
            if 0 <= fx_x < 32 and 0 <= fx_y < 32:
                px[fx_x, fx_y] = PAL[fch]

    return im, rig_info


def build_animations() -> dict[str, list[tuple[Image.Image, int, dict]]]:
    """Author all 4 animations using the hierarchical 2-bone IK rig."""
    anims: dict[str, list[tuple[Image.Image, int, dict]]] = {}

    # ------------------------------------------------------------------
    # 1. IDLE (待機): 6 frames — living breathing crouch (IK knees flex on planted feet!)
    #    + overlapping abdomen lag + cute 4-eye blink + subtle fang twitch
    # ------------------------------------------------------------------
    idle_specs = [
        (dict(exact_rest=True), 220),
        (dict(root_off=(0.0, 0.0), abd_off=(0.0, -1.0)), 160),
        (dict(root_off=(0.0, 1.0), abd_off=(0.0, 0.0)), 180),
        (dict(root_off=(0.0, 1.0), abd_off=(0.0, 0.0), eye_mode="blink"), 110),
        (dict(root_off=(0.0, 0.0), abd_off=(0.0, 0.6), fang_R_off=(0, 1)), 150),
        (dict(root_off=(0.0, 0.0), abd_off=(0.0, 0.0), fang_L_off=(0, 0)), 180),
    ]
    anims["idle"] = [(*render_pose(**kw), dur) for kw, dur in idle_specs]
    anims["idle"] = [(im, dur, rig) for im, rig, dur in anims["idle"]]

    # ------------------------------------------------------------------
    # 2. WALK (移動): 6 frames — authentic Alternating Tetrapod Spider Gait!
    #    Group A [leg_I, leg_III, far_rear] vs Group B [leg_II, leg_IV, far_front]
    # ------------------------------------------------------------------
    walk_specs = [
        # F0: Group A lifts & starts swinging forward; Group B planted & pushing!
        (dict(
            root_off=(0.4, -0.4), abd_off=(-0.4, -0.5),
            foot_overrides={
                "leg_I":     (29.0, 19.5), "leg_III": (10.0, 19.5), "far_rear":  (9.0, 19.0),
                "leg_II":    (13.5, 22.0), "leg_IV":  (3.5, 22.0),  "far_front": (23.5, 20.0),
            },
        ), 90),
        # F1: Group A reaches forward apex; Group B pushes rear
        (dict(
            root_off=(0.8, 0.4), abd_off=(0.0, -0.4),
            foot_overrides={
                "leg_I":     (30.0, 20.5), "leg_III": (11.0, 20.0), "far_rear":  (9.5, 19.5),
                "leg_II":    (12.5, 22.0), "leg_IV":  (3.0, 22.0),  "far_front": (22.5, 20.0),
            },
        ), 90),
        # F2: Group A plants solidly forward; weight transfers!
        (dict(
            root_off=(0.3, 0.7), abd_off=(0.3, 0.4),
            foot_overrides={
                "leg_I":     (29.5, 22.0), "leg_III": (10.5, 22.0), "far_rear":  (9.0, 21.0),
                "leg_II":    (13.0, 21.5), "leg_IV":  (3.5, 21.5),  "far_front": (23.0, 19.5),
            },
        ), 90),
        # F3: Group B lifts & swings forward; Group A planted & pushing!
        (dict(
            root_off=(0.4, -0.4), abd_off=(-0.4, -0.5),
            foot_overrides={
                "leg_II":    (15.0, 19.5), "leg_IV":  (5.0, 19.5),  "far_front": (25.0, 18.5),
                "leg_I":     (28.5, 22.0), "leg_III": (8.5, 22.0),  "far_rear":  (7.5, 21.0),
            },
        ), 90),
        # F4: Group B reaches forward apex; Group A pushes rear
        (dict(
            root_off=(0.8, 0.4), abd_off=(0.0, -0.4),
            foot_overrides={
                "leg_II":    (15.5, 20.0), "leg_IV":  (5.5, 20.0),  "far_front": (25.5, 19.0),
                "leg_I":     (27.5, 22.0), "leg_III": (8.0, 22.0),  "far_rear":  (7.0, 21.0),
            },
        ), 90),
        # F5: Group B plants forward; seamless transfer back to F0!
        (dict(
            root_off=(0.2, 0.6), abd_off=(0.2, 0.3),
            foot_overrides={
                "leg_II":    (14.5, 22.0), "leg_IV":  (4.5, 22.0),  "far_front": (24.5, 20.0),
                "leg_I":     (28.5, 21.5), "leg_III": (8.5, 21.5),  "far_rear":  (7.5, 20.5),
            },
        ), 90),
    ]
    anims["walk"] = [(im, dur, rig) for (im, rig), dur in ((render_pose(**kw), d) for kw, d in walk_specs)]

    # ------------------------------------------------------------------
    # 3. ATTACK (攻撃): 7 frames — Threat Rear-Up (溜め) -> Spit-Lunge (発射) -> Squash Recovery (余韻)
    # ------------------------------------------------------------------
    atk_specs = [
        # F0: Rest ready
        (dict(exact_rest=True), 85),
        # F1: Anticipation 1 — Pull back, crouch, front legs lift into spider threat!
        (dict(
            root_off=(-1.0, 1.0), abd_off=(-0.5, -1.0),
            foot_overrides={"leg_I": (28.0, 18.0), "far_front": (24.5, 17.0)},
            knee_overrides={"leg_I": (24.5, 12.5)},
            fang_L_off=(0, 0), fang_R_off=(1, 0),
        ), 105),
        # F2: Anticipation Peak (溜め) — Deep coil, front legs reared HIGH, eyes charge-glow, silk charge at mouth!
        (dict(
            root_off=(-2.0, 1.0), abd_off=(-1.0, -1.5), head_off=(0.0, -0.5),
            eye_mode="charge",
            foot_overrides={"leg_I": (26.5, 15.0), "far_front": (23.5, 15.0)},
            knee_overrides={"leg_I": (23.5, 10.5), "far_front": (22.0, 13.0)},
            fang_L_off=(-1, 0), fang_R_off=(1, 0),
            fx=[(18, 19, "i"), (19, 19, "g")],
        ), 175),
        # F3: Release / Spit-Lunge! — Snap forward, front legs thrust forward, dust-silk glob fires!
        (dict(
            root_off=(1.5, -0.8), abd_off=(0.5, 0.0), head_off=(0.5, 0.0),
            eye_mode="charge",
            foot_overrides={"leg_I": (29.5, 19.0), "far_front": (26.0, 18.0), "leg_II": (15.5, 22.0)},
            knee_overrides={"leg_I": (26.5, 13.0)},
            fang_L_off=(-1, 1), fang_R_off=(1, 1),
            fx=[
                (23, 18, "i"), (24, 17, "g"), (24, 18, "i"), (25, 18, "l"),
                (23, 19, "l"), (26, 17, "i"), (26, 18, "a"),
            ],
        ), 75),
        # F4: Follow-through — Silk-dust glob travels right, front leg plants hard with squash!
        (dict(
            root_off=(1.0, 1.0), abd_off=(0.8, 0.8),
            foot_overrides={"leg_I": (29.5, 22.0), "far_front": (25.0, 20.0)},
            fang_L_off=(0, 1), fang_R_off=(0, 1),
            fx=[
                (27, 17, "i"), (28, 17, "g"), (28, 18, "l"), (29, 17, "l"), (29, 18, "a"),
                (25, 18, "a"), (30, 17, "i"),
            ],
        ), 90),
        # F5: Weight settle — Knees absorb recoil, faint dust trails fade
        (dict(
            root_off=(0.2, 0.8), abd_off=(0.2, 0.5),
            fx=[(29, 17, "a"), (30, 16, "l"), (30, 18, "d")],
        ), 110),
        # F6: Clean return to rest
        (dict(exact_rest=True), 120),
    ]
    anims["attack"] = [(im, dur, rig) for (im, rig), dur in ((render_pose(**kw), d) for kw, d in atk_specs)]

    # ------------------------------------------------------------------
    # 4. DAMAGE (被ダメ): 5 frames — White Hit-Flash -> Red Recoil Curl -> Landing Squash -> Recovery
    # ------------------------------------------------------------------
    dmg_specs = [
        # F0: Crisp white hit-flash + sudden knockback, front legs jolted off ground!
        (dict(
            root_off=(-1.5, -0.8), abd_off=(-0.5, -0.5), head_off=(-0.5, -0.5),
            eye_mode="wince", tint="white",
            foot_overrides={"leg_I": (27.5, 18.5), "far_front": (23.0, 17.5), "leg_II": (13.0, 20.5)},
            fx=[(22, 14, "g"), (23, 13, "w"), (23, 15, "e"), (24, 14, "g")],
        ), 60),
        # F1: Warm red damage tint + airborne curl, abdomen whips high, ash-dust scatters!
        (dict(
            root_off=(-2.0, -1.8), abd_off=(-0.8, -1.2), head_off=(-0.5, -0.5),
            eye_mode="wince", tint="red",
            foot_overrides={
                "leg_I": (26.5, 17.5), "far_front": (22.5, 17.0),
                "leg_II": (12.5, 19.5), "leg_III": (8.5, 20.5), "leg_IV": (3.5, 20.5),
            },
            fx=[(6, 6, "l"), (13, 6, "i"), (24, 12, "l"), (25, 15, "a")],
        ), 85),
        # F2: Normal color falling back, eyes still wincing, legs reaching back to floor
        (dict(
            root_off=(-1.2, -0.8), abd_off=(-0.5, -0.8),
            eye_mode="wince",
            foot_overrides={"leg_I": (28.0, 20.0), "leg_II": (13.5, 21.0)},
            fx=[(5, 5, "a"), (14, 5, "d"), (25, 11, "d")],
        ), 95),
        # F3: Heavy landing squash on planted feet (2-bone IK flexes knees deeply!)
        (dict(
            root_off=(-0.6, 1.2), abd_off=(0.0, 0.8),
            eye_mode="blink",
        ), 105),
        # F4: Clean recovery back to rest
        (dict(exact_rest=True), 130),
    ]
    anims["damage"] = [(im, dur, rig) for (im, rig), dur in ((render_pose(**kw), d) for kw, d in dmg_specs)]

    return anims


def add_shadow_bg(im: Image.Image, bg_rgb: tuple[int, int, int]) -> Image.Image:
    bg = Image.new("RGBA", (32, 32), (*bg_rgb, 255))
    if bg_rgb == (110, 110, 110):
        # Match TinyRPG oval shadow
        bpx = bg.load()
        for y in range(32):
            for x in range(32):
                dx = (x - 17.0) / 11.4
                dy = (y - 22.4) / 2.4
                if dx * dx + dy * dy <= 1.0:
                    bpx[x, y] = (86, 80, 84, 255)
    bg.alpha_composite(im)
    return bg


def draw_rig_diagram(im: Image.Image, rig: dict, scale: int = 8) -> Image.Image:
    """Draw a high-clarity visual bone/IK joint overlay diagram at 8x scale."""
    base = add_shadow_bg(im, (34, 30, 44)).resize((32 * scale, 32 * scale), Image.NEAREST)
    draw = ImageDraw.Draw(base, "RGBA")

    def pt(xy: list[float]) -> tuple[int, int]:
        return (int((xy[0] + 0.5) * scale), int((xy[1] + 0.5) * scale))

    root = pt(rig["root"])
    waist = pt(rig["waist"])
    abd = pt(rig["abdomen"])
    head = pt(rig["head"])

    # Far legs (cyan-blue dashed-tone)
    for lname, lj in rig["legs"].items():
        if not lj["far"]:
            continue
        c_p, k_p, f_p = pt(lj["coxa"]), pt(lj["knee"]), pt(lj["foot"])
        draw.line([root, c_p, k_p, f_p], fill=(90, 175, 255, 190), width=2)
        for p in (k_p, f_p):
            draw.ellipse([p[0] - 3, p[1] - 3, p[0] + 3, p[1] + 3], fill=(90, 175, 255, 230))

    # Near legs (bright emerald femur + lime tibia + yellow IK knee + coral foot IK target!)
    for lname, lj in rig["legs"].items():
        if lj["far"]:
            continue
        c_p, k_p, f_p = pt(lj["coxa"]), pt(lj["knee"]), pt(lj["foot"])
        draw.line([root, c_p], fill=(120, 235, 170, 160), width=2)
        draw.line([c_p, k_p], fill=(72, 235, 145, 235), width=3)
        draw.line([k_p, f_p], fill=(160, 245, 110, 235), width=2)
        draw.ellipse([k_p[0] - 4, k_p[1] - 4, k_p[0] + 4, k_p[1] + 4], fill=(255, 224, 72, 255), outline=(16, 13, 21, 255))
        draw.rectangle([f_p[0] - 3, f_p[1] - 3, f_p[0] + 3, f_p[1] + 3], fill=(255, 108, 92, 255), outline=(16, 13, 21, 255))

    # Spine chain: abdomen -> waist -> root -> head
    draw.line([abd, waist, root, head], fill=(255, 165, 64, 240), width=3)
    for p, col, rad in ((abd, (240, 200, 120, 255), 5), (waist, (255, 140, 64, 255), 4), (root, (255, 80, 130, 255), 5), (head, (255, 220, 120, 255), 4)):
        draw.ellipse([p[0] - rad, p[1] - rad, p[0] + rad, p[1] + rad], fill=col, outline=(16, 13, 21, 255))

    return base


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    anims = build_animations()

    # Export sprite sheets, GIFs, and JSON metadata
    meta = {"sprite": "dust-spider-v17", "frame_w": 32, "frame_h": 32, "animations": {}}
    for name, frames_data in anims.items():
        frames = [f for f, _, _ in frames_data]
        durs = [d for _, d, _ in frames_data]
        rigs = [r for _, _, r in frames_data]

        # Transparent 32x32 sprite sheet
        sh = Image.new("RGBA", (32 * len(frames), 32), (0, 0, 0, 0))
        for i, fr in enumerate(frames):
            sh.paste(fr, (i * 32, 0))
        sh_path = OUT_DIR / f"sheet-{name}-v17.png"
        sh.save(sh_path)

        # 6x animated GIF on dark dungeon ground
        gif_frames = [
            add_shadow_bg(fr, (30, 27, 38)).resize((192, 192), Image.NEAREST).convert("RGB")
            for fr in frames
        ]
        gif_frames[0].save(
            OUT_DIR / f"{name}_x6.gif",
            save_all=True, append_images=gif_frames[1:], duration=durs, loop=0, disposal=2
        )

        meta["animations"][name] = {
            "count": len(frames),
            "durations_ms": durs,
            "sheet": sh_path.name,
            "rigs": rigs,
        }
        print(f"Exported {name}: {len(frames)} frames, total={sum(durs)}ms -> {sh_path.name}")

    (OUT_DIR / "rig_frames_v17.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    # Build comprehensive visual review sheet
    scale = 4
    cell = 32 * scale
    max_f = max(len(v) for v in anims.values())
    pad = 14
    left_w = 276
    right_w = max_f * (cell + 6) + pad
    row_h = cell + 28
    W = pad + left_w + pad + right_w
    H = pad + 32 + 4 * row_h + pad

    board = Image.new("RGBA", (W, H), (24, 23, 30, 255))
    draw = ImageDraw.Draw(board)
    draw.text((pad, 12), "Dust Spider v17 - Hierarchical Bone & 2-Bone IK Rig + 4 Animations (Idle / Walk / Attack / Damage)", fill=(242, 234, 210, 255))

    rest_im, _, rest_rig = anims["idle"][0]
    coil_im, _, coil_rig = anims["attack"][2]
    diag1 = draw_rig_diagram(rest_im, rest_rig, scale=8)
    diag2 = draw_rig_diagram(coil_im, coil_rig, scale=8)

    draw.text((pad, 44), "Rig Rest Pose (8x Bone/IK Overlay)", fill=(180, 235, 195, 255))
    board.paste(diag1, (pad, 62))
    draw.text((pad, 328), "Rig Attack Coil (IK + FK Threat Lift)", fill=(255, 210, 130, 255))
    board.paste(diag2, (pad, 346))
    ly = 610
    for txt, col in [
        ("Pink: Thorax Root  |  Orange: Spine/Waist/Abdomen", (255, 185, 110, 255)),
        ("Green: Femur/Tibia |  Yellow: 2-Bone IK Knee", (130, 240, 165, 255)),
        ("Red: Foot IK Target |  Blue: Far Background Legs", (255, 145, 135, 255)),
    ]:
        draw.text((pad, ly), txt, fill=col)
        ly += 16

    rx0 = pad + left_w + pad
    titles = [
        ("idle",   "1. IDLE (6f) - Breathing IK Crouch + Abdomen Lag + 4-Eye Blink"),
        ("walk",   "2. WALK (6f) - Alternating Tetrapod 2-Bone IK Spider Gait"),
        ("attack", "3. ATTACK (7f) - Rear-Up Anticipation -> Silk-Dust Spit Lunge -> Squash"),
        ("damage", "4. DAMAGE (5f) - White Flash -> Red Curl Recoil -> Landing IK Squash"),
    ]
    for ri, (aname, label) in enumerate(titles):
        ry = 44 + ri * row_h
        draw.text((rx0, ry), label, fill=(225, 228, 240, 255))
        for fi, (fr, dur, _) in enumerate(anims[aname]):
            fx = rx0 + fi * (cell + 6)
            tile = add_shadow_bg(fr, (32, 29, 41)).resize((cell, cell), Image.NEAREST)
            board.paste(tile, (fx, ry + 18))
            draw.rectangle([fx, ry + 18, fx + cell - 1, ry + 18 + cell - 1], outline=(62, 60, 76, 255))
            draw.text((fx + 4, ry + 21), f"F{fi} ({dur}ms)", fill=(175, 180, 198, 255))

    rev_out = OUT_DIR / "dust_spider_v17_anim_review.png"
    art_out = ART_DIR / "dust_spider_v17_anim_review.png"
    board.save(rev_out)
    board.save(art_out)
    print("Saved review board:", rev_out, "and", art_out)


if __name__ == "__main__":
    main()
