#!/usr/bin/env python3
"""Hierarchical Peristaltic Spine & 2-Bone IK Proleg Pixel-Art Animation Rig for Bloat Grub (A: Glistening Slug-Grub).

Skeleton hierarchy:
  spine_mid (16.0, 20.0) — hugely swollen chartreuse-olive midsection
    ├── tail_chain [2-bone FK] spine_mid -> rear_joint (10.0, 21.5) -> tail_tip (4.0, 23.0)
    ├── front_seg (21.5, 20.5)
    │     └── head (26.0, 22.0) — cute tucked dark-chitin head + 2 glowing amber eyes + mandibles
    ├── leg_rear  [2-bone IK] hip (14.0, 23.5) -> knee -> foot (14.5, 26.0)
    ├── leg_mid   [2-bone IK] hip (18.5, 23.5) -> knee -> foot (19.0, 26.0)
    └── leg_front [2-bone IK] hip (22.5, 23.5) -> knee -> foot (23.0, 26.0)

Generates:
  - Cleaned master PNG (restores symmetric 2nd glowing amber eye cleanly)
  - Transparent 32x32 sprite sheets: sheet-{idle,walk,attack,damage}-v1.png
  - 6x animated GIF previews & rig_frames_v1.json
  - Rig bone-overlay + 4-animation filmstrip review PNG
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from PIL import Image, ImageDraw

SRC_PNG = Path("/home/antigravity/sleeeepme/abyss/output/stone-new-3x3-v4-imagegen/bloat-grub-A-slug.png")
OUT_DIR = Path("/home/antigravity/sleeeepme/abyss/output/stone-3monsters-anim/bloat-grub")

OUTLINE = (20, 15, 20, 255)
EYE_BASE = (243, 162, 29, 255)
EYE_GLOW = (255, 240, 168, 255)
EYE_DIM = (164, 96, 20, 255)
LIME_MID = (156, 186, 56, 255)
LIME_HI = (206, 229, 93, 255)
LIME_PEAK = (246, 250, 186, 255)
OLIVE_DARK = (96, 116, 42, 255)
OLIVE_DEEP = (50, 54, 29, 255)
CHITIN_DARK = (46, 47, 52, 255)
CHITIN_MID = (66, 71, 78, 255)
WHITE_FLASH = (255, 255, 255, 255)
RED_FLASH = (218, 86, 62, 255)

SPINE_REST = (16.0, 20.0)
REAR_REST = (10.0, 21.5)
TAIL_REST = (4.0, 23.0)
FRONT_REST = (21.5, 20.5)
HEAD_REST = (26.0, 22.0)

TAIL_L1 = math.hypot(REAR_REST[0] - SPINE_REST[0], REAR_REST[1] - SPINE_REST[1])
TAIL_L2 = math.hypot(TAIL_REST[0] - REAR_REST[0], TAIL_REST[1] - REAR_REST[1])
TAIL_A1_REST = math.atan2(REAR_REST[1] - SPINE_REST[1], REAR_REST[0] - SPINE_REST[0])
TAIL_A2_REST = math.atan2(TAIL_REST[1] - REAR_REST[1], TAIL_REST[0] - REAR_REST[0])

LEG_SPECS = {
    "leg_rear":  {"hip": (-2.0, 3.5), "rest_knee": (14.2, 24.8), "rest_foot": (14.5, 26.0)},
    "leg_mid":   {"hip": (2.5,  3.5), "rest_knee": (18.7, 24.8), "rest_foot": (19.0, 26.0)},
    "leg_front": {"hip": (6.5,  3.5), "rest_knee": (22.7, 24.8), "rest_foot": (23.0, 26.0)},
}
for _lname, _sp in LEG_SPECS.items():
    hx = SPINE_REST[0] + _sp["hip"][0]
    hy = SPINE_REST[1] + _sp["hip"][1]
    kx, ky = _sp["rest_knee"]
    fx, fy = _sp["rest_foot"]
    _sp["L1"] = math.hypot(kx - hx, ky - hy)
    _sp["L2"] = math.hypot(fx - kx, fy - ky)


def load_clean_master() -> Image.Image:
    im = Image.open(SRC_PNG).convert("RGBA")
    px = im.load()
    # Restore cute symmetric 2nd glowing amber eye cleanly on the tucked dark-slate face
    px[28, 22] = EYE_BASE
    px[29, 22] = OUTLINE
    return im


def decompose_master(master: Image.Image) -> tuple[dict, dict]:
    """Split master into soft body (spine/tail/abdomen, y<=25) and tucked dark-chitin head."""
    px = master.load()
    body = {}
    head = {}
    head_cols = {CHITIN_DARK[:3], CHITIN_MID[:3], EYE_BASE[:3]}
    for y in range(12, 26):
        for x in range(2, 30):
            col = px[x, y]
            if col[3] == 0:
                continue
            if x >= 23 and y >= 19 and (col[:3] in head_cols or x >= 24):
                head[(x, y)] = col
                # Backfill organic green shoulder tucked behind head so upward swell never shows a cutout notch!
                if 23 <= x <= 25 and 19 <= y <= 24:
                    body[(x, y)] = LIME_MID if y <= 21 else OLIVE_DARK
            else:
                body[(x, y)] = col
    return body, head


def solve_2bone_ik_proleg(hip: tuple[float, float], foot: tuple[float, float], l1: float, l2: float) -> tuple[float, float]:
    hx, hy = hip
    fx, fy = foot
    dx, dy = fx - hx, fy - hy
    dist = math.hypot(dx, dy)
    if dist < 1e-4:
        return (hx, hy + l1)
    max_d = max(0.2, l1 + l2 - 0.04)
    min_d = abs(l1 - l2) + 0.04
    d = max(min_d, min(max_d, dist))
    a = (l1 * l1 - l2 * l2 + d * d) / (2.0 * d)
    h = math.sqrt(max(0.0, l1 * l1 - a * a))
    ux, uy = dx / dist, dy / dist
    mx, my = hx + a * ux, hy + a * uy
    p1 = (mx - h * uy, my + h * ux)
    p2 = (mx + h * uy, my - h * ux)
    # Forward-bent proleg knee (slightly larger x)
    return p1 if p1[0] >= p2[0] else p2


def plot_px(canvas: dict[tuple[int, int], tuple[int, int, int, int]], x: int, y: int, col: tuple[int, int, int, int]) -> None:
    if 1 <= x <= 30 and 1 <= y <= 30:
        canvas[(x, y)] = col


def render_pose(master: Image.Image, body_src: dict, head_src: dict, pose: dict) -> tuple[Image.Image, dict]:
    is_neutral = pose.get("neutral", False)

    sx_pos = SPINE_REST[0] + pose.get("spine_dx", 0.0)
    sy_pos = SPINE_REST[1] + pose.get("spine_dy", 0.0)
    swell_x = pose.get("swell_x", 1.0)
    swell_y = pose.get("swell_y", 1.0)

    # 2-bone FK rear spine & tail
    ta1 = TAIL_A1_REST + math.radians(pose.get("tail_a1", 0.0))
    rear_j = (sx_pos + math.cos(ta1) * TAIL_L1 * swell_x, sy_pos + math.sin(ta1) * TAIL_L1)
    ta2 = TAIL_A2_REST + math.radians(pose.get("tail_a1", 0.0) + pose.get("tail_a2", 0.0))
    tail_j = (rear_j[0] + math.cos(ta2) * TAIL_L2, rear_j[1] + math.sin(ta2) * TAIL_L2)

    # Front segment & head bone
    front_j = (sx_pos + (FRONT_REST[0] - SPINE_REST[0]) * swell_x + pose.get("front_dx", 0.0),
               sy_pos + (FRONT_REST[1] - SPINE_REST[1]) + pose.get("front_dy", 0.0))
    head_j = (front_j[0] + (HEAD_REST[0] - FRONT_REST[0]) + pose.get("head_dx", 0.0),
              front_j[1] + (HEAD_REST[1] - FRONT_REST[1]) + pose.get("head_dy", 0.0))

    # 3 Analytical 2-Bone IK Prolegs
    foot_overrides = pose.get("feet", {})
    rig_legs = {}
    leg_coords = []
    for lname, sp in LEG_SPECS.items():
        hip = (sx_pos + sp["hip"][0] * swell_x, sy_pos + sp["hip"][1])
        fdx, fdy = foot_overrides.get(lname, (0.0, 0.0))
        foot = (sp["rest_foot"][0] + fdx, sp["rest_foot"][1] + fdy)
        knee = solve_2bone_ik_proleg(hip, foot, sp["L1"], sp["L2"])
        rig_legs[lname] = {
            "hip": [round(hip[0], 2), round(hip[1], 2)],
            "knee": [round(knee[0], 2), round(knee[1], 2)],
            "foot": [round(foot[0], 2), round(foot[1], 2)],
        }
        leg_coords.append((hip, knee, foot))

    rig_joints = {
        "spine_mid": [round(sx_pos, 2), round(sy_pos, 2)],
        "rear": [round(rear_j[0], 2), round(rear_j[1], 2)],
        "tail": [round(tail_j[0], 2), round(tail_j[1], 2)],
        "front": [round(front_j[0], 2), round(front_j[1], 2)],
        "head": [round(head_j[0], 2), round(head_j[1], 2)],
        "legs": rig_legs,
    }

    if is_neutral:
        return master.copy(), rig_joints

    canvas: dict[tuple[int, int], tuple[int, int, int, int]] = {}

    # 1. Draw 2-bone IK prolegs anchored smoothly from hip down to ground foot (zero detached dots!)
    for hip, knee, foot in leg_coords:
        hx, hy = int(round(hip[0])), int(round(hip[1]))
        kx, ky = int(round(knee[0])), int(round(knee[1]))
        fx, fy = int(round(foot[0])), int(round(foot[1]))
        # Connect leg cleanly from hip -> knee -> foot so lifted feet never float detached!
        for ly in range(min(hy, ky, fy - 1), fy):
            plot_px(canvas, kx, ly, OLIVE_DARK)
            plot_px(canvas, kx - 1, ly, OUTLINE)
            plot_px(canvas, kx + 1, ly, OUTLINE)
        plot_px(canvas, fx, fy - 1, OLIVE_DARK)
        plot_px(canvas, fx, fy, OUTLINE)
        plot_px(canvas, fx + 1, fy, OUTLINE)
        plot_px(canvas, fx - 1, fy - 1, OUTLINE)
        plot_px(canvas, fx + 1, fy - 1, OUTLINE)

    # 2. Inverse-sample peristaltic body (swollen dome + FK tail curl + belly arch)
    rear_dx, rear_dy = rear_j[0] - REAR_REST[0], rear_j[1] - REAR_REST[1]
    tail_dx, tail_dy = tail_j[0] - TAIL_REST[0], tail_j[1] - TAIL_REST[1]
    mid_dx, mid_dy = sx_pos - SPINE_REST[0], sy_pos - SPINE_REST[1]
    front_dx, front_dy = front_j[0] - FRONT_REST[0], front_j[1] - FRONT_REST[1]
    belly_arch = pose.get("belly_arch", 0.0)
    pressure_glow = pose.get("pressure_glow", 0)

    body_mask = set()
    body_pixels: dict[tuple[int, int], tuple[int, int, int, int]] = {}
    for ty in range(6, 27):
        for tx in range(1, 29):
            rx_f = (tx - sx_pos) / swell_x + SPINE_REST[0]
            if rx_f < 10.0:
                u = max(0.0, min(1.0, (10.0 - rx_f) / 6.0))
                dy_local = rear_dy * (1.0 - u) + tail_dy * u
                dx_local = rear_dx * (1.0 - u) + tail_dx * u - mid_dx
            elif rx_f > 18.0:
                u = max(0.0, min(1.0, (rx_f - 18.0) / 5.0))
                dy_local = mid_dy * (1.0 - u) + front_dy * u
                dx_local = (front_dx - mid_dx) * u
            else:
                dy_local = mid_dy
                dx_local = 0.0

            arch_w = max(0.0, 1.0 - abs(rx_f - 15.5) / 8.5)
            arch_shift = -belly_arch * arch_w

            base_y = 25.0 + dy_local + arch_shift
            ry_f = 25.0 + (ty - base_y) / swell_y
            sx_i = int(round(rx_f - dx_local * 0.4))
            sy_i = int(round(ry_f))
            if (sx_i, sy_i) in body_src:
                col = body_src[(sx_i, sy_i)]
                if pressure_glow >= 1 and col[:3] == LIME_HI[:3]:
                    col = LIME_PEAK
                elif pressure_glow >= 2 and col[:3] == LIME_MID[:3] and sy_i <= 16:
                    col = LIME_HI
                body_pixels[(tx, ty)] = col
                body_mask.add((tx, ty))

    for (tx, ty), col in body_pixels.items():
        is_edge = any((tx + ox, ty + oy) not in body_mask for ox, oy in ((-1, 0), (1, 0), (0, -1), (0, 1)))
        plot_px(canvas, tx, ty, OUTLINE if is_edge else col)

    # 3. Composite cute tucked dark-chitin head locked cleanly to body right collar & clamped x<=30!
    # Find actual right-most body x around collar rows y=20..23 so head NEVER tears away from body!
    collar_xs = [tx for (tx, ty) in body_mask if 20 <= ty <= 23]
    collar_right = max(collar_xs) if collar_xs else 23
    # In neutral rest, collar_right=23 and head left-most x=23 -> keep 1px overlap (head_dx <= collar_right - 23)
    raw_h_dx = int(round(head_j[0] - HEAD_REST[0]))
    # Clamp rightward shift so max head pixel (29 + h_dx_i) <= 30 (ZERO right-edge clipping!)
    h_dx_i = max(collar_right - 24, min(collar_right - 22, raw_h_dx))
    h_dx_i = min(1, h_dx_i)
    h_dy_i = int(round(head_j[1] - HEAD_REST[1]))
    eye_mode = pose.get("eye_mode", "normal")
    jaw_open = pose.get("jaw_open", 0)
    eye_coords = set()
    for (hx, hy), col in head_src.items():
        c_out = col
        is_eye = (col[:3] == EYE_BASE[:3])
        if is_eye:
            if eye_mode == "blink":
                c_out = CHITIN_DARK
            elif eye_mode == "dim":
                c_out = EYE_DIM
            elif eye_mode == "glow":
                c_out = EYE_GLOW
            elif eye_mode == "wince":
                c_out = RED_FLASH
        nx = hx + h_dx_i
        ny = hy + h_dy_i
        if jaw_open and hy >= 24 and hx >= 27:
            ny = min(26, ny + jaw_open)
        if is_eye:
            eye_coords.add((nx, ny))
        plot_px(canvas, nx, ny, c_out)

    # 4. Stepped pixel pressure-puff droplets during attack burst
    puff = pose.get("puff_fx", 0)
    if puff == 1:
        for px0, py0, c in ((14, 10, LIME_PEAK), (18, 9, EYE_GLOW), (21, 11, LIME_HI)):
            plot_px(canvas, px0, py0, c)
    elif puff == 2:
        for px0, py0, c in ((12, 8, LIME_HI), (16, 7, LIME_PEAK), (21, 8, EYE_GLOW), (27, 18, LIME_PEAK), (28, 19, LIME_HI)):
            plot_px(canvas, px0, py0, c)
    elif puff == 3:
        for px0, py0, c in ((11, 7, OLIVE_DARK), (17, 6, LIME_MID), (28, 17, LIME_MID)):
            plot_px(canvas, px0, py0, c)

    im = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    opx = im.load()
    flash = pose.get("flash")
    for (x, y), col in canvas.items():
        if flash == "white":
            opx[x, y] = OUTLINE if (col == OUTLINE or (x, y) in eye_coords) else WHITE_FLASH
        elif flash == "red":
            if col == OUTLINE:
                opx[x, y] = OUTLINE
            else:
                opx[x, y] = (min(255, int(col[0] * 0.52 + 128)), int(col[1] * 0.45 + 18), int(col[2] * 0.45 + 18), 255)
        else:
            opx[x, y] = col

    return im, rig_joints


def build_animations(master: Image.Image, body_src: dict, head_src: dict) -> dict[str, list[tuple[Image.Image, int, dict]]]:
    specs = {
        "idle": [
            (220, {"neutral": True}),
            (200, {"swell_x": 0.98, "swell_y": 1.06, "spine_dy": -0.3, "head_dx": 0.0, "pressure_glow": 1}),
            (220, {"swell_x": 0.96, "swell_y": 1.11, "spine_dy": -0.5, "head_dx": 0.0, "head_dy": -0.2, "tail_a1": 4.0, "pressure_glow": 1, "eye_mode": "glow"}),
            (200, {"swell_x": 0.99, "swell_y": 1.04, "spine_dy": -0.2, "eye_mode": "blink"}),
            (210, {"swell_x": 1.03, "swell_y": 0.95, "spine_dy": 0.3,  "head_dx": 0.0, "tail_a1": -3.0}),
            (210, {"swell_x": 1.01, "swell_y": 0.98, "spine_dy": 0.1}),
        ],
        "walk": [
            (115, {"swell_x": 0.95, "swell_y": 1.06, "spine_dx": -0.6, "tail_a1": 10.0, "tail_a2": -8.0, "belly_arch": 0.7,
                   "feet": {"leg_rear": (1.0, -0.8), "leg_mid": (0.0, 0.0), "leg_front": (0.0, 0.0)}}),
            (110, {"swell_x": 0.90, "swell_y": 1.15, "spine_dx": -0.2, "spine_dy": -0.3, "tail_a1": 13.0, "tail_a2": -9.0, "belly_arch": 1.3, "head_dx": 0.0,
                   "feet": {"leg_rear": (1.2, 0.0), "leg_mid": (0.8, -0.9), "leg_front": (0.0, 0.0)}}),
            (115, {"swell_x": 0.93, "swell_y": 1.11, "spine_dx": 0.3,  "spine_dy": -0.2, "tail_a1": 6.0, "belly_arch": 0.9, "front_dx": 0.4, "head_dx": 0.2,
                   "feet": {"leg_rear": (0.5, 0.0), "leg_mid": (1.0, 0.0), "leg_front": (1.0, -0.9)}}),
            (115, {"swell_x": 1.03, "swell_y": 0.96, "spine_dx": 0.4,  "front_dx": 0.4, "head_dx": 0.2, "tail_a1": -4.0, "belly_arch": 0.2,
                   "feet": {"leg_rear": (-0.5, 0.0), "leg_mid": (0.4, 0.0), "leg_front": (1.0, 0.0)}}),
            (115, {"swell_x": 1.04, "swell_y": 0.94, "spine_dx": 0.1,  "front_dx": 0.2, "head_dx": 0.0, "tail_a1": -5.0,
                   "feet": {"leg_rear": (-0.8, -0.6), "leg_mid": (-0.3, 0.0), "leg_front": (0.4, 0.0)}}),
            (115, {"swell_x": 1.01, "swell_y": 0.99, "spine_dx": -0.2, "tail_a1": 2.0,
                   "feet": {"leg_rear": (0.0, 0.0), "leg_mid": (-0.2, 0.0), "leg_front": (0.0, 0.0)}}),
        ],
        "attack": [
            (85,  {"neutral": True}),
            (120, {"swell_x": 0.92, "swell_y": 1.18, "spine_dx": -0.7, "spine_dy": -0.3, "tail_a1": 10.0, "head_dx": 0.0, "pressure_glow": 1, "eye_mode": "glow"}),
            (145, {"swell_x": 0.88, "swell_y": 1.26, "spine_dx": -0.9, "spine_dy": -0.5, "tail_a1": 14.0, "head_dx": 0.0, "head_dy": -0.2, "pressure_glow": 2, "eye_mode": "glow", "jaw_open": 1, "puff_fx": 1}),
            (95,  {"swell_x": 1.04, "swell_y": 0.98, "spine_dx": 0.5,  "front_dx": 0.4, "head_dx": 0.4, "head_dy": -0.4, "tail_a1": -9.0, "pressure_glow": 2, "eye_mode": "glow", "jaw_open": 1, "puff_fx": 2,
                   "feet": {"leg_rear": (-0.6, 0.0), "leg_mid": (0.6, -0.8), "leg_front": (1.0, -0.9)}}),
            (110, {"swell_x": 1.03, "swell_y": 0.95, "spine_dx": 0.3,  "front_dx": 0.3, "head_dx": 0.2, "tail_a1": -7.0, "pressure_glow": 1, "puff_fx": 3}),
            (110, {"swell_x": 0.97, "swell_y": 1.05, "spine_dx": 0.1,  "tail_a1": 3.0}),
            (110, {"swell_x": 1.02, "swell_y": 0.98}),
        ],
        "damage": [
            (85,  {"spine_dx": -1.5, "spine_dy": -0.4, "swell_x": 0.90, "swell_y": 1.15, "tail_a1": 18.0, "tail_a2": 10.0, "head_dx": -0.4, "head_dy": -0.5,
                   "feet": {"leg_rear": (-0.8, -1.0), "leg_mid": (-0.5, -1.0), "leg_front": (-0.6, -1.0)}, "flash": "white"}),
            (105, {"spine_dx": -1.0, "spine_dy": 0.3,  "swell_x": 1.05, "swell_y": 0.88, "tail_a1": 11.0, "head_dx": -0.3, "head_dy": 0.3, "eye_mode": "wince", "flash": "red"}),
            (105, {"spine_dx": -0.3, "swell_x": 0.95, "swell_y": 1.08, "tail_a1": -5.0, "eye_mode": "blink"}),
            (105, {"swell_x": 1.02, "swell_y": 0.96, "tail_a1": 2.0}),
            (110, {"neutral": True}),
        ],
    }
    anims = {}
    for name, frames in specs.items():
        anims[name] = []
        for dur, pose in frames:
            im, rig = render_pose(master, body_src, head_src, pose)
            anims[name].append((im, dur, rig))
    return anims


def add_shadow_bg(im: Image.Image, bg_rgb: tuple[int, int, int]) -> Image.Image:
    out = Image.new("RGBA", (32, 32), (*bg_rgb, 255))
    sh = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse([3, 24, 29, 29], fill=(10, 9, 14, 155))
    out.alpha_composite(sh)
    out.alpha_composite(im)
    return out


def draw_rig_diagram(im: Image.Image, rig: dict, scale: int = 8) -> Image.Image:
    base = add_shadow_bg(im, (34, 30, 44)).resize((32 * scale, 32 * scale), Image.NEAREST)
    d = ImageDraw.Draw(base, "RGBA")
    pt = lambda xy: (int((xy[0] + 0.5) * scale), int((xy[1] + 0.5) * scale))

    mid, rear, tail = pt(rig["spine_mid"]), pt(rig["rear"]), pt(rig["tail"])
    front, head = pt(rig["front"]), pt(rig["head"])

    # 3x 2-Bone IK Prolegs
    for lname, lj in rig["legs"].items():
        h_p, k_p, f_p = pt(lj["hip"]), pt(lj["knee"]), pt(lj["foot"])
        d.line([mid, h_p], fill=(120, 235, 170, 150), width=2)
        d.line([h_p, k_p], fill=(72, 235, 145, 240), width=3)
        d.line([k_p, f_p], fill=(160, 245, 110, 240), width=2)
        d.ellipse([k_p[0] - 4, k_p[1] - 4, k_p[0] + 4, k_p[1] + 4], fill=(255, 224, 72, 255), outline=(16, 13, 21, 255))
        d.rectangle([f_p[0] - 3, f_p[1] - 3, f_p[0] + 3, f_p[1] + 3], fill=(255, 108, 92, 255), outline=(16, 13, 21, 255))

    # Peristaltic Spine Chain: tail -> rear -> spine_mid -> front -> head
    d.line([tail, rear, mid, front, head], fill=(255, 165, 64, 240), width=3)
    for p, col, r in ((tail, (90, 185, 255, 255), 4), (rear, (130, 210, 255, 255), 4),
                      (mid, (255, 80, 130, 255), 5), (front, (255, 150, 64, 255), 4), (head, (255, 224, 110, 255), 5)):
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=col, outline=(16, 13, 21, 255))
    return base


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    master = load_clean_master()
    master.save(OUT_DIR / "master-clean-32.png")
    body_src, head_src = decompose_master(master)
    anims = build_animations(master, body_src, head_src)

    meta = {"sprite": "bloat-grub-A", "name_ja": "ブロートグラブ", "frame_w": 32, "frame_h": 32, "animations": {}}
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
        print(f"[Bloat Grub] {name}: {len(frames)}f, {sum(durs)}ms -> {sh_path.name}")

    (OUT_DIR / "rig_frames_v1.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    scale, cell = 4, 128
    max_f = max(len(v) for v in anims.values())
    pad, left_w = 14, 272
    row_h = cell + 28
    W = pad + left_w + pad + max_f * (cell + 6) + pad
    H = pad + 32 + 4 * row_h + pad
    board = Image.new("RGBA", (W, H), (24, 23, 30, 255))
    d = ImageDraw.Draw(board)
    d.text((pad, 12), "Bloat Grub (A: Glistening Slug-Grub) - Peristaltic Spine & 3x 2-Bone IK Proleg Rig", fill=(242, 234, 210, 255))

    d.text((pad, 44), "Rig Rest Pose (8x Bone/IK Overlay)", fill=(180, 235, 195, 255))
    board.paste(draw_rig_diagram(anims["idle"][0][0], anims["idle"][0][2], 8), (pad, 62))
    d.text((pad, 328), "Rig Attack Swell (Inflation + IK)", fill=(255, 210, 130, 255))
    board.paste(draw_rig_diagram(anims["attack"][2][0], anims["attack"][2][2], 8), (pad, 346))

    rx0 = pad + left_w + pad
    titles = [
        ("idle", "1. IDLE (6f) - Heavy Taut Breathing Swell + IK Planted Prolegs"),
        ("walk", "2. WALK (6f) - Peristaltic Caterpillar Inch-Crawl + Staggered IK Feet"),
        ("attack", "3. ATTACK (7f) - Ballooning Pressure Anticipation -> Tackle & Puff"),
        ("damage", "4. DAMAGE (5f) - White Flash -> Squishy Recoil & Tail Curl"),
    ]
    for ri, (aname, label) in enumerate(titles):
        ry = 44 + ri * row_h
        d.text((rx0, ry), label, fill=(225, 228, 240, 255))
        for fi, (fr, dur, _) in enumerate(anims[aname]):
            fx = rx0 + fi * (cell + 6)
            board.paste(add_shadow_bg(fr, (32, 29, 41)).resize((cell, cell), Image.NEAREST), (fx, ry + 18))
            d.rectangle([fx, ry + 18, fx + cell - 1, ry + 18 + cell - 1], outline=(62, 60, 76, 255))
            d.text((fx + 4, ry + 21), f"F{fi} ({dur}ms)", fill=(175, 180, 198, 255))

    board.save(OUT_DIR / "bloat_grub_anim_review.png")
    print("Saved:", OUT_DIR / "bloat_grub_anim_review.png")


if __name__ == "__main__":
    main()
