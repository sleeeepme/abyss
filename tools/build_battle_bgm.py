#!/usr/bin/env python3
"""Generate Symphonic-Rock Battle BGM variants for Abyss zone tracks (v7 = v6 + Natural Unclipped Snare).

Builds a natural rock band arrangement (unclipped woody acoustic rock drums with
independent noise sources & Bessel shell modes, picked bass, warm twin-tracked rhythm
guitar, subtle chord-locked sustain — zero invented lead melodies or electronic synths)
plus a Center-Extracted Rock Main-Melody Re-Amp stage:
- Extracts the original track's own main melody (Center/Mid channel, 480Hz-3.6kHz)
- Drives it through a warm classic-rock electric guitar amp & 4x12 cab EQ
- Blends it naturally back into the battle mix through float32 headroom and a transparent
  lookahead limiter (alimiter) with exact 0.0000s duration parity to the exploration track.
"""

from __future__ import annotations

import math
import subprocess
import tempfile
import wave
from pathlib import Path
import numpy as np

SR = 44100
TAU = math.pi * 2.0
BGM_DIR = Path("/home/antigravity/sleeeepme/abyss/proto/assets/bgm")

ZONE_SPECS = {
    "stone": {
        "src": "stone_the_forgotten_archway.mp3",
        "dst": "stone_the_forgotten_archway_battle.mp3",
        "bpm_range": (88.0, 140.0),
        "style": "stone",
    },
    "sump": {
        "src": "sump_tides_of_the_sunken_hall.mp3",
        "dst": "sump_tides_of_the_sunken_hall_battle.mp3",
        "bpm_range": (92.0, 148.0),
        "style": "sump",
    },
    "root": {
        "src": "root_roots_beneath_the_stone.mp3",
        "dst": "root_roots_beneath_the_stone_battle.mp3",
        "bpm_range": (72.0, 136.0),
        "style": "root",
    },
}


def decode_mp3(path: Path) -> np.ndarray:
    with tempfile.TemporaryDirectory() as td:
        wav = Path(td) / "in.wav"
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", str(path), "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le", str(wav)],
            check=True,
        )
        with wave.open(str(wav), "rb") as wf:
            raw = wf.readframes(wf.getnframes())
    return (np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0).reshape(-1, 2)


def encode_mp3(stereo: np.ndarray, dst: Path, bitrate: str = "192k") -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    pcm = (np.clip(stereo, -0.99, 0.99) * 32767.0).astype(np.int16)
    with tempfile.TemporaryDirectory() as td:
        wav = Path(td) / "out.wav"
        with wave.open(str(wav), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(pcm.tobytes())
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", str(wav), "-c:a", "libmp3lame", "-b:a", bitrate, str(dst)],
            check=True,
        )


def ffmpeg_filter(stereo: np.ndarray, af: str) -> np.ndarray:
    with tempfile.TemporaryDirectory() as td:
        in_f = Path(td) / "in.f32"
        out_f = Path(td) / "out.f32"
        np.ascontiguousarray(stereo, dtype=np.float32).tofile(in_f)
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", str(in_f),
                "-af", af,
                "-f", "f32le", "-ar", str(SR), "-ac", "2", str(out_f),
            ],
            check=True,
        )
        y = np.fromfile(out_f, dtype=np.float32).reshape(-1, 2)
    if len(y) > len(stereo):
        return y[: len(stereo)]
    if len(y) < len(stereo):
        return np.pad(y, ((0, len(stereo) - len(y)), (0, 0)))
    return y


def midi_to_hz(m: float) -> float:
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


def track_beats(mono: np.ndarray, bpm_min: float, bpm_max: float) -> tuple[np.ndarray, float, np.ndarray]:
    hop = 512
    win = 2048
    n_frames = (len(mono) - win) // hop
    window = np.hanning(win).astype(np.float32)
    frames = np.lib.stride_tricks.as_strided(
        mono, shape=(n_frames, win), strides=(mono.strides[0] * hop, mono.strides[0])
    )
    rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-12)
    spec = np.abs(np.fft.rfft(frames * window, axis=1))
    log_spec = np.log1p(spec * 12.0)
    flux = np.maximum(0.0, np.diff(log_spec, axis=0)).sum(axis=1)
    flux = np.concatenate(([0.0], flux))
    onset = np.convolve(flux, np.array([0.15, 0.7, 0.15], dtype=np.float32), mode="same")
    onset = onset / (np.std(onset) + 1e-8)

    fps = SR / hop
    centered = onset - np.mean(onset)
    ac = np.correlate(centered, centered, mode="full")[len(centered) - 1 :]
    lag_min = int(round(fps * 60.0 / bpm_max))
    lag_max = int(round(fps * 60.0 / bpm_min))
    best_lag = lag_min + int(np.argmax(ac[lag_min : lag_max + 1]))
    est_bpm = 60.0 * fps / best_lag

    tightness = 140.0
    score = np.zeros(n_frames, dtype=np.float64)
    prev = np.full(n_frames, -1, dtype=np.int32)
    d_lo = max(1, int(round(best_lag * 0.6)))
    d_hi = int(round(best_lag * 1.45))
    ds = np.arange(d_lo, d_hi + 1, dtype=np.float64)
    penalties = tightness * (np.log(ds / best_lag) ** 2)

    for t in range(n_frames):
        score[t] = onset[t]
        if t >= d_lo:
            hi = min(t, d_hi)
            n_c = hi - d_lo + 1
            cand = score[t - hi : t - d_lo + 1][::-1] - penalties[:n_c]
            j = int(np.argmax(cand))
            if cand[j] > 0:
                score[t] += cand[j]
                prev[t] = t - (d_lo + j)

    tail_start = max(0, n_frames - int(4.0 * fps))
    cur = tail_start + int(np.argmax(score[tail_start:]))
    beats = []
    while cur >= 0:
        beats.append(cur)
        cur = int(prev[cur])
    beats.reverse()
    return (np.array(beats, dtype=np.int64) * hop).astype(np.int64), est_bpm, rms


def extract_bar_root_and_third(mono: np.ndarray, start_s: int, end_s: int) -> tuple[int, int]:
    seg = mono[max(0, start_s) : min(len(mono), max(start_s + 4096, end_s))]
    if len(seg) < 2048:
        return 41, 3
    if len(seg) > 32768:
        seg = seg[:32768]
    w = np.hanning(len(seg))
    spec = np.abs(np.fft.rfft(seg * w)) ** 2
    freqs = np.fft.rfftfreq(len(seg), 1.0 / SR)
    mask = (freqs >= 52.0) & (freqs <= 170.0)
    bf, bs = freqs[mask], spec[mask]
    peak_f = float(bf[int(np.argmax(bs))]) if len(bf) else 87.31
    midi = int(round(69.0 + 12.0 * math.log2(max(20.0, peak_f) / 440.0)))
    while midi < 35:
        midi += 12
    while midi > 48:
        midi -= 12

    cmask = (freqs >= 110.0) & (freqs <= 1100.0)
    cf, cs = freqs[cmask], spec[cmask]
    chroma = np.zeros(12, dtype=np.float64)
    if len(cf):
        midis = np.round(69.0 + 12.0 * np.log2(cf / 440.0)).astype(int) % 12
        np.add.at(chroma, midis, cs)
    rpc = midi % 12
    third_int = 3 if chroma[(rpc + 3) % 12] >= chroma[(rpc + 4) % 12] * 0.9 else 4
    return midi, third_int


def band_shape(x: np.ndarray, lo_hz: float, hi_hz: float) -> np.ndarray:
    spec = np.fft.rfft(x, axis=0)
    freqs = np.fft.rfftfreq(len(x), 1.0 / SR)
    hp = 1.0 / np.sqrt(1.0 + (lo_hz / np.maximum(freqs, 1.0)) ** 4)
    lp = 1.0 / np.sqrt(1.0 + (freqs / hi_hz) ** 4)
    resp = hp * lp
    if x.ndim == 2:
        resp = resp[:, None]
    return np.fft.irfft(spec * resp, n=len(x), axis=0).astype(np.float32)


def one_pole_lp(x: np.ndarray, cutoff_hz: float) -> np.ndarray:
    spec = np.fft.rfft(x, axis=0)
    freqs = np.fft.rfftfreq(len(x), 1.0 / SR)
    resp = 1.0 / np.sqrt(1.0 + (freqs / cutoff_hz) ** 4)
    if x.ndim == 2:
        resp = resp[:, None]
    return np.fft.irfft(spec * resp, n=len(x), axis=0).astype(np.float32)


def make_acoustic_rock_kit(style: str, rng: np.random.Generator) -> dict[str, np.ndarray]:
    kit: dict[str, np.ndarray] = {}
    n = int(0.32 * SR)
    t = np.arange(n, dtype=np.float32) / SR
    f0 = 49.0 if style != "root" else 45.0
    ph = np.cumsum(f0 + 160.0 * np.exp(-t * 52.0)) / SR
    body = np.tanh(np.sin(TAU * ph) * 2.2) * np.exp(-t * 11.5)
    click = band_shape(rng.normal(0, 1, n).astype(np.float32) * np.exp(-t * 210.0), 1100.0, 4400.0) * 0.95
    k = one_pole_lp((body * 0.95 + click) * (1.0 - np.exp(-t * 850.0)), 5200.0)
    kit["kick"] = np.stack([k, k], axis=1)

    # Natural acoustic maple/wood rock snare (independent noise sources, Bessel membrane modes, zero clipping)
    n = int(0.38 * SR)
    t = np.arange(n, dtype=np.float32) / SR
    sf = 190.0 if style == "stone" else (204.0 if style == "sump" else 174.0)
    ph1 = np.cumsum(sf + 42.0 * np.exp(-t * 52.0)) / SR
    ph2 = np.cumsum(sf * 1.59 + 28.0 * np.exp(-t * 46.0)) / SR
    ph3 = np.cumsum(sf * 2.14 + 20.0 * np.exp(-t * 40.0)) / SR
    atk = 1.0 - np.exp(-t * 1400.0)
    shell = (
        np.sin(TAU * ph1) * 0.76 * np.exp(-t * 17.5)
        + np.sin(TAU * ph2) * 0.24 * np.exp(-t * 24.0)
        + np.sin(TAU * ph3) * 0.11 * np.exp(-t * 32.0)
    ) * atk

    def clean_noise(shape: tuple[int, ...]) -> np.ndarray:
        raw = rng.normal(0.0, 1.0, shape).astype(np.float32)
        return np.tanh(raw * 0.45) / 0.45

    # Close-mic stick impact (centered, tight woody snap)
    nz_stick = clean_noise((n,))
    stick_f = band_shape(nz_stick, 750.0, 3600.0)
    stick_f /= float(np.std(stick_f) + 1e-8)
    stick = (stick_f * np.exp(-t * 95.0) * atk * 0.28)[:, None]

    # Silky acoustic snare wires (slight bottom-head delay, smooth top rolloff, stereo width)
    nz_wire_m = clean_noise((n,))
    nz_wire_s = clean_noise((n, 2))
    wire_raw = 0.72 * nz_wire_m[:, None] + 0.28 * nz_wire_s
    wire_f = band_shape(wire_raw, 1300.0, 6800.0)
    wire_f /= float(np.std(wire_f) + 1e-8)
    wire_env = np.exp(-t * 13.5) * (1.0 - np.exp(-t * 480.0))
    wires = wire_f * wire_env[:, None] * 0.26

    # Warm stereo studio room tail
    nz_room = clean_noise((n, 2))
    room_f = band_shape(nz_room, 320.0, 2700.0)
    room_f /= float(np.std(room_f) + 1e-8)
    room_env = np.exp(-t * 6.8) * (1.0 - np.exp(-t * 65.0))
    room = room_f * room_env[:, None] * 0.12

    snare_raw = one_pole_lp(shell[:, None] * 0.68 + stick + wires + room, 7600.0)
    snare_peak = float(np.max(np.abs(snare_raw)) + 1e-8)
    kit["snare"] = (snare_raw * (0.76 / snare_peak)).astype(np.float32)

    n = int(0.11 * SR)
    t = np.arange(n, dtype=np.float32) / SR
    nz = rng.normal(0, 1, (n, 2)).astype(np.float32)
    kit["hat"] = band_shape(nz, 5000.0, 12000.0) * (np.exp(-t * 38.0) * (1.0 - np.exp(-t * 1100.0)))[:, None] * 0.62

    n_oh = int(0.34 * SR)
    t_oh = np.arange(n_oh, dtype=np.float32) / SR
    kit["ohat"] = band_shape(rng.normal(0, 1, (n_oh, 2)).astype(np.float32), 3800.0, 11500.0) * (np.exp(-t_oh * 8.2) * (1.0 - np.exp(-t_oh * 600.0)))[:, None] * 0.58

    n_rd = int(0.52 * SR)
    t_rd = np.arange(n_rd, dtype=np.float32) / SR
    nz_rd = rng.normal(0, 1, (n_rd, 2)).astype(np.float32)
    ping = band_shape(nz_rd, 2400.0, 5600.0) * np.exp(-t_rd * 22.0)[:, None] * 0.52
    wash = band_shape(nz_rd, 4400.0, 11000.0) * np.exp(-t_rd * 5.8)[:, None] * 0.44
    kit["ride"] = (ping + wash) * (1.0 - np.exp(-t_rd * 850.0))[:, None]

    n_cr = int(1.85 * SR)
    t_cr = np.arange(n_cr, dtype=np.float32) / SR
    kit["crash"] = band_shape(rng.normal(0, 1, (n_cr, 2)).astype(np.float32), 2400.0, 11500.0) * (np.exp(-t_cr * 2.1) * (1.0 - np.exp(-t_cr * 85.0)))[:, None] * 0.68

    for key, f_lo, pan_l, pan_r in (("tom_hi", 136.0, 0.85, 0.48), ("tom_mid", 106.0, 0.66, 0.72), ("tom_fl", 74.0, 0.42, 0.94)):
        nt = int(0.40 * SR)
        tt = np.arange(nt, dtype=np.float32) / SR
        tph = np.cumsum(f_lo + 78.0 * np.exp(-tt * 24.0)) / SR
        tb = np.tanh((np.sin(TAU * tph) * 0.88 + np.sin(TAU * tph * 1.58) * 0.22) * 1.7) * np.exp(-tt * 8.2)
        stick = band_shape(rng.normal(0, 1, nt).astype(np.float32) * np.exp(-tt * 140.0), 1200.0, 4800.0) * 0.55
        sig = one_pole_lp((tb + stick) * (1.0 - np.exp(-tt * 550.0)), 4600.0)
        kit[key] = np.stack([sig * pan_l, sig * pan_r], axis=1)
    return kit


def synth_rock_guitar_stroke(dur_samp: int, root_hz: float, gain: float, rng: np.random.Generator, *, open_chord: bool = False) -> np.ndarray:
    """v4 warm twin-tracked rhythm guitar power chord / palm-muted chug."""
    n = max(128, dur_samp)
    t = np.arange(n, dtype=np.float32) / SR
    f1 = root_hz * (2.0 if root_hz < 78.0 else 1.0)
    f5 = f1 * 1.4983
    f8 = f1 * 2.0

    out = np.zeros((n, 2), dtype=np.float32)
    for ch, (detune, delay_s) in enumerate(((0.9978, 0), (1.0023, int(0.0085 * SR)))):
        pick = rng.normal(0, 1, n).astype(np.float32) * np.exp(-t * (95.0 if open_chord else 135.0)) * (0.48 if open_chord else 0.42)
        d_lo = np.exp(-t * (2.6 if open_chord else 10.5))
        d_mid = np.exp(-t * (4.5 if open_chord else 18.0))
        d_hi = np.exp(-t * (7.5 if open_chord else 28.0))
        bend = 1.0 + 0.009 * np.exp(-t * 55.0)
        sig = np.zeros(n, dtype=np.float32)
        for f_raw, w in ((f1, 0.56), (f5, 0.42), (f8, 0.28)):
            ph = np.cumsum(f_raw * detune * bend) / SR
            s = (
                np.sin(TAU * ph) * 0.55 * d_lo
                + np.sin(TAU * ph * 2.0 + 0.25) * 0.36 * d_mid
                + np.sin(TAU * ph * 3.0 + 0.6) * 0.28 * d_mid
                + np.sin(TAU * ph * 4.0 + 1.1) * 0.22 * d_hi
                + np.sin(TAU * ph * 5.0 + 1.5) * 0.16 * d_hi
                + np.sin(TAU * ph * 6.0 + 2.0) * 0.11 * d_hi
            )
            sig += s * w
        stage1 = np.tanh((sig + pick) * (4.8 if open_chord else 4.2))
        stage2 = np.tanh(stage1 * 2.2 + 0.24 * (stage1 ** 2)) - 0.10
        env = (1.0 - np.exp(-t * 420.0)) * np.exp(-t * ((1.5 if open_chord else 4.8) / max(0.14, n / SR)))
        fo = min(220, n // 4)
        env[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)
        track = (stage2 * env * gain).astype(np.float32)
        if delay_s > 0 and delay_s < n:
            track = np.concatenate((np.zeros(delay_s, dtype=np.float32), track[:-delay_s]))
        out[:, ch] = track
    return out


def synth_lead_guitar_accent(dur_samp: int, note_hz: float, gain: float, rng: np.random.Generator, pan: float = 0.0) -> np.ndarray:
    """v4 subtle warm sustained harmonic accent."""
    n = max(256, dur_samp)
    t = np.arange(n, dtype=np.float32) / SR
    slide = 1.0 - 0.032 * np.exp(-t * 28.0)
    vib_env = np.clip((t - 0.12) / 0.18, 0.0, 1.0)
    vib = 1.0 + 0.0085 * vib_env * np.sin(TAU * 5.6 * t)
    ph = np.cumsum(note_hz * slide * vib) / SR
    pick = rng.normal(0, 1, n).astype(np.float32) * np.exp(-t * 140.0) * 0.35
    raw = (
        np.sin(TAU * ph) * 0.56
        + np.sin(TAU * ph * 2.0 + 0.2) * 0.42
        + np.sin(TAU * ph * 3.0 + 0.5) * 0.30
        + np.sin(TAU * ph * 4.0 + 0.9) * 0.18
        + np.sin(TAU * ph * 5.0 + 1.3) * 0.12
    )
    s1 = np.tanh((raw + pick) * 4.4)
    s2 = np.tanh(s1 * 2.4 + 0.20 * (s1 ** 2)) - 0.08
    env = (1.0 - np.exp(-t * 65.0)) * np.exp(-t * (1.4 / max(0.25, n / SR)))
    fo = min(600, n // 3)
    env[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)
    sig = (s2 * env * gain).astype(np.float32)
    lg = math.sqrt((1.0 - pan) * 0.5)
    rg = math.sqrt((1.0 + pan) * 0.5)
    return np.stack([sig * lg, sig * rg], axis=1)


def synth_electric_bass(dur_samp: int, root_hz: float, gain: float, rng: np.random.Generator) -> np.ndarray:
    n = max(128, dur_samp)
    t = np.arange(n, dtype=np.float32) / SR
    br = np.exp(-t * 12.0)
    body = np.sin(TAU * root_hz * t) * 0.65 + np.sin(TAU * root_hz * 2.0 * t) * (0.32 + 0.22 * br) + np.sin(TAU * root_hz * 3.0 * t) * (0.20 * br) + np.sin(TAU * root_hz * 4.0 * t) * (0.10 * br)
    pick = rng.normal(0, 1, n).astype(np.float32) * np.exp(-t * 150.0) * 0.18
    sig = np.tanh((body + pick) * 1.75)
    env = (1.0 - np.exp(-t * 300.0)) * np.exp(-t * (2.2 / max(0.16, n / SR)))
    fo = min(180, n // 4)
    env[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)
    out = (sig * env * gain).astype(np.float32)
    return np.stack([out, out], axis=1)


def add_buf(dst: np.ndarray, pos: int, src: np.ndarray, gain: float) -> None:
    if pos < 0 or pos >= len(dst) or gain <= 1e-4:
        return
    end = min(len(dst), pos + len(src))
    dst[pos:end] += src[: end - pos] * gain


def create_rock_melody_reamp_base(orig: np.ndarray) -> np.ndarray:
    """Shift the ORIGINAL MAIN MELODY's own timbre toward a singing rock electric guitar!

    1. Separates Mid (center-panned main melody) vs Side (wide pads/orchestral room).
    2. Isolates the center melodic band (480Hz-3.6kHz), boosts melodic peaks gently,
       and runs it through a warm Marshall-style tube guitar overdrive + 4x12 cab EQ
       + subtle stereo lead doubling so the original melody itself takes on a crisp,
       singing rock-guitar / rock-lead character without changing a single note!
    """
    mid_mono = 0.5 * (orig[:, 0] + orig[:, 1])
    side_mono = 0.5 * (orig[:, 0] - orig[:, 1])
    mid_st = np.stack([mid_mono, mid_mono], axis=1)
    side_st = np.stack([side_mono, -side_mono], axis=1)

    # Clean orchestral bed (keep full harmony & wide pads natural, slightly trimmed sub)
    clean_bed = ffmpeg_filter(orig, "highpass=f=110,equalizer=f=420:t=q:w=1.1:g=-2.0")

    # Center Main Melody extraction -> Classic Rock Tube Guitar Amp!
    lead_band = ffmpeg_filter(
        mid_st,
        "highpass=f=480,lowpass=f=3600,equalizer=f=1250:t=q:w=0.9:g=3.5,equalizer=f=2400:t=q:w=1.1:g=2.5",
    )
    lead_rms = float(np.sqrt(np.mean(lead_band ** 2) + 1e-9))
    # Gentle envelope emphasis so melodic notes saturate warmly while quiet passages stay clean
    norm = lead_band / (lead_rms * 2.1)
    # Warm two-stage rock guitar tube amp (rich 2nd + 3rd singing guitar harmonics!)
    s1 = np.tanh(norm * 2.8)
    s2 = np.tanh(s1 * 2.2 + 0.24 * (s1 ** 2)) - 0.08
    # Classic 4x12 rock guitar cab speaker resonance & smooth top rolloff
    rock_lead = ffmpeg_filter(
        s2.astype(np.float32),
        "highpass=f=360,lowpass=f=4500,equalizer=f=1500:t=q:w=1.0:g=4.0,equalizer=f=2900:t=q:w=1.2:g=3.2",
    )
    # Subtle rock lead micro-doubling (6ms Haas stereo shimmer + soft short echo)
    d = int(0.006 * SR)
    rock_lead_wide = rock_lead.copy()
    rock_lead_wide[d:, 1] = rock_lead[:-d, 1] * 0.95
    rock_lead_wide = add_guitar_delay(rock_lead_wide, delay_sec=0.19)

    # Blend: natural original track (64%) + wide ambience (12%) + Rock-Amped Main Melody (52% relative RMS)!
    bed_rms = float(np.sqrt(np.mean(clean_bed ** 2) + 1e-9))
    rl_rms = float(np.sqrt(np.mean(rock_lead_wide ** 2) + 1e-9))
    rock_lead_scaled = rock_lead_wide * ((bed_rms * 0.52) / (rl_rms + 1e-9))
    return clean_bed * 0.66 + side_st * 0.14 + rock_lead_scaled


def add_studio_room(buf: np.ndarray, wet: float = 1.0) -> np.ndarray:
    out = buf.copy()
    for sec, g, flip in ((0.017, 0.20, True), (0.031, 0.15, False), (0.051, 0.11, True), (0.077, 0.07, False)):
        d = int(sec * SR)
        gw = g * wet
        if flip:
            out[d:, 0] += buf[:-d, 1] * gw
            out[d:, 1] += buf[:-d, 0] * gw
        else:
            out[d:] += buf[:-d] * gw
    return out


def add_guitar_delay(buf: np.ndarray, delay_sec: float = 0.22) -> np.ndarray:
    out = buf.copy()
    d = int(delay_sec * SR)
    out[d:, 0] += buf[:-d, 1] * 0.18
    out[d:, 1] += buf[:-d, 0] * 0.18
    return out


def build_battle_track(zone_id: str, spec: dict) -> dict:
    src = BGM_DIR / spec["src"]
    dst = BGM_DIR / spec["dst"]
    orig = decode_mp3(src)
    mono = np.mean(orig, axis=1)
    beats, est_bpm, rms = track_beats(mono, *spec["bpm_range"])

    rms_p90 = float(np.percentile(rms, 90))
    hop = 512
    style = spec["style"]
    rng = np.random.default_rng((abs(hash(zone_id)) + 4040) % (2 ** 32))
    kit = make_acoustic_rock_kit(style, rng)

    drums = np.zeros_like(orig, dtype=np.float32)
    bass_bus = np.zeros_like(orig, dtype=np.float32)
    rhythm_gtr = np.zeros_like(orig, dtype=np.float32)
    lead_gtr = np.zeros_like(orig, dtype=np.float32)
    sidechain = np.ones(len(orig), dtype=np.float32)

    def duck(pos: int, depth: float = 0.26, rel: float = 0.11) -> None:
        if pos < 0 or pos >= len(sidechain):
            return
        n = min(int(rel * SR), len(sidechain) - pos)
        t = np.arange(n, dtype=np.float32) / SR
        sidechain[pos : pos + n] = np.minimum(sidechain[pos : pos + n], 1.0 - depth * np.exp(-t * (4.2 / rel)))

    roots: dict[int, tuple[int, int]] = {}
    for bi in range(0, len(beats) - 1, 2):
        s0 = int(beats[bi])
        s1 = int(beats[min(len(beats) - 1, bi + 2)])
        roots[bi // 2] = extract_bar_root_and_third(mono, s0, s1)

    for idx in range(len(beats) - 1):
        b0 = int(beats[idx])
        b1 = int(beats[idx + 1])
        span = b1 - b0
        if span < int(0.22 * SR) or span > int(1.25 * SR):
            continue
        local_rms = float(rms[min(len(rms) - 1, b0 // hop)])
        if local_rms < rms_p90 * 0.12:
            continue

        intensity = min(1.0, max(0.62, local_rms / (rms_p90 * 0.65)))
        beat_in_bar = idx % 4
        bar_idx = (idx // 4) % 4
        half = span // 2
        qtr = span // 4

        root_midi, third_int = roots.get(idx // 2, (41, 3))
        root_hz = midi_to_hz(root_midi)
        lead_root_hz = midi_to_hz(root_midi + 24)
        lead_fifth_hz = midi_to_hz(root_midi + 19)
        lead_third_hz = midi_to_hz(root_midi + 24 + third_int)

        if style == "stone":
            if bar_idx == 0 and beat_in_bar == 0:
                add_buf(drums, b0, kit["crash"], 0.56 * intensity)
            if beat_in_bar == 0:
                add_buf(drums, b0, kit["kick"], 0.80 * intensity); duck(b0, 0.28)
                add_buf(drums, b0 + 3 * qtr, kit["kick"], 0.52 * intensity)
            elif beat_in_bar == 1:
                add_buf(drums, b0, kit["snare"], 0.78 * intensity); duck(b0, 0.20, 0.09)
            elif beat_in_bar == 2:
                add_buf(drums, b0, kit["kick"], 0.74 * intensity); duck(b0, 0.26)
                add_buf(drums, b0 + half, kit["kick"], 0.64 * intensity)
            else:
                add_buf(drums, b0, kit["snare"], 0.80 * intensity); duck(b0, 0.20, 0.09)
                if bar_idx == 3:
                    add_buf(drums, b0 + qtr, kit["snare"], 0.45 * intensity)
                    add_buf(drums, b0 + half, kit["tom_hi"], 0.60 * intensity)
                    add_buf(drums, b0 + 3 * qtr, kit["tom_fl"], 0.68 * intensity)
                else:
                    add_buf(drums, b0 + half, kit["ohat"], 0.45 * intensity)

            cym = kit["ride"] if bar_idx >= 1 else kit["ohat"]
            add_buf(drums, b0, cym, 0.48 * intensity)
            add_buf(drums, b0 + half, kit["hat"], 0.42 * intensity)

            add_buf(bass_bus, b0, synth_electric_bass(half, root_hz, 0.42 * intensity, rng), 1.0)
            add_buf(bass_bus, b0 + half, synth_electric_bass(half, root_hz, 0.34 * intensity, rng), 1.0)

            if beat_in_bar == 0:
                add_buf(rhythm_gtr, b0, synth_rock_guitar_stroke(int(span * 0.95), root_hz, 0.48 * intensity, rng, open_chord=True), 1.0)
            elif beat_in_bar == 1:
                add_buf(rhythm_gtr, b0, synth_rock_guitar_stroke(int(half * 0.9), root_hz, 0.38 * intensity, rng, open_chord=False), 1.0)
                add_buf(rhythm_gtr, b0 + half, synth_rock_guitar_stroke(int(span * 0.72), root_hz, 0.46 * intensity, rng, open_chord=True), 1.0)
            elif beat_in_bar == 2:
                add_buf(rhythm_gtr, b0, synth_rock_guitar_stroke(int(half * 0.95), root_hz, 0.40 * intensity, rng, open_chord=False), 1.0)
                add_buf(rhythm_gtr, b0 + half, synth_rock_guitar_stroke(int(half * 0.95), root_hz, 0.40 * intensity, rng, open_chord=False), 1.0)
            else:
                add_buf(rhythm_gtr, b0, synth_rock_guitar_stroke(int(half * 0.9), root_hz, 0.42 * intensity, rng, open_chord=False), 1.0)
                add_buf(rhythm_gtr, b0 + half, synth_rock_guitar_stroke(int(half * 0.95), root_hz, 0.44 * intensity, rng, open_chord=True), 1.0)

            if beat_in_bar == 0 and bar_idx == 0:
                add_buf(lead_gtr, b0, synth_lead_guitar_accent(int(span * 1.85), lead_root_hz, 0.22 * intensity, rng, pan=0.18), 1.0)
            elif beat_in_bar == 0 and bar_idx == 2:
                add_buf(lead_gtr, b0, synth_lead_guitar_accent(int(span * 1.85), lead_fifth_hz, 0.20 * intensity, rng, pan=-0.18), 1.0)

        elif style == "sump":
            if bar_idx == 0 and beat_in_bar == 0:
                add_buf(drums, b0, kit["crash"], 0.54 * intensity)
            if beat_in_bar == 0:
                add_buf(drums, b0, kit["kick"], 0.78 * intensity); duck(b0, 0.26)
                add_buf(drums, b0 + 3 * qtr, kit["kick"], 0.48 * intensity)
            elif beat_in_bar == 1:
                add_buf(drums, b0, kit["snare"], 0.76 * intensity); duck(b0, 0.18, 0.08)
                add_buf(drums, b0 + half, kit["kick"], 0.58 * intensity)
            elif beat_in_bar == 2:
                add_buf(drums, b0, kit["kick"], 0.72 * intensity); duck(b0, 0.24)
                add_buf(drums, b0 + half, kit["kick"], 0.56 * intensity)
            else:
                add_buf(drums, b0, kit["snare"], 0.78 * intensity); duck(b0, 0.18, 0.08)
                if bar_idx == 3:
                    add_buf(drums, b0 + qtr, kit["tom_hi"], 0.48 * intensity)
                    add_buf(drums, b0 + half, kit["tom_mid"], 0.56 * intensity)
                    add_buf(drums, b0 + 3 * qtr, kit["tom_fl"], 0.64 * intensity)
                else:
                    add_buf(drums, b0 + half, kit["ohat"], 0.44 * intensity)

            cym = kit["ride"] if bar_idx in (1, 3) else kit["hat"]
            add_buf(drums, b0, cym, 0.48 * intensity)
            add_buf(drums, b0 + half, cym, 0.40 * intensity)

            add_buf(bass_bus, b0, synth_electric_bass(half, root_hz, 0.40 * intensity, rng), 1.0)
            add_buf(bass_bus, b0 + half, synth_electric_bass(qtr, root_hz, 0.30 * intensity, rng), 1.0)
            add_buf(bass_bus, b0 + 3 * qtr, synth_electric_bass(qtr, root_hz, 0.28 * intensity, rng), 1.0)

            if beat_in_bar == 0:
                add_buf(rhythm_gtr, b0, synth_rock_guitar_stroke(int(span * 0.90), root_hz, 0.48 * intensity, rng, open_chord=True), 1.0)
            else:
                add_buf(rhythm_gtr, b0, synth_rock_guitar_stroke(int(half * 0.9), root_hz, 0.40 * intensity, rng, open_chord=(beat_in_bar == 2)), 1.0)
                add_buf(rhythm_gtr, b0 + half, synth_rock_guitar_stroke(int(qtr * 1.05), root_hz, 0.34 * intensity, rng, open_chord=False), 1.0)
                add_buf(rhythm_gtr, b0 + 3 * qtr, synth_rock_guitar_stroke(int(qtr * 1.05), root_hz, 0.36 * intensity, rng, open_chord=False), 1.0)

            if beat_in_bar == 0 and bar_idx == 0:
                add_buf(lead_gtr, b0, synth_lead_guitar_accent(int(span * 1.9), lead_root_hz, 0.22 * intensity, rng, pan=-0.22), 1.0)
            elif beat_in_bar == 0 and bar_idx == 2:
                add_buf(lead_gtr, b0, synth_lead_guitar_accent(int(span * 1.6), lead_third_hz, 0.18 * intensity, rng, pan=0.22), 1.0)

        else:
            if bar_idx == 0 and beat_in_bar == 0:
                add_buf(drums, b0, kit["crash"], 0.58 * intensity)
            add_buf(drums, b0, kit["kick"], 0.82 * intensity); duck(b0, 0.30, 0.12)
            add_buf(drums, b0 + half, kit["snare"], 0.78 * intensity); duck(b0 + half, 0.20, 0.09)
            if beat_in_bar in (0, 2):
                add_buf(drums, b0 + qtr, kit["kick"], 0.58 * intensity)
                add_buf(drums, b0 + 3 * qtr, kit["kick"], 0.54 * intensity)
            elif beat_in_bar == 3 and bar_idx == 3:
                add_buf(drums, b0 + qtr, kit["tom_hi"], 0.52 * intensity)
                add_buf(drums, b0 + 3 * qtr, kit["tom_mid"], 0.58 * intensity)
                add_buf(drums, b0 + int(span * 0.875), kit["tom_fl"], 0.68 * intensity)
            else:
                add_buf(drums, b0 + 3 * qtr, kit["kick"], 0.62 * intensity)

            cym = kit["ride"] if bar_idx >= 1 else kit["ohat"]
            for s_i, g in ((0, 0.48), (1, 0.30), (2, 0.44), (3, 0.32)):
                add_buf(drums, b0 + s_i * qtr, cym, g * intensity)

            for s_i, g in ((0, 0.44), (1, 0.30), (2, 0.38), (3, 0.32)):
                add_buf(bass_bus, b0 + s_i * qtr, synth_electric_bass(qtr, root_hz, g * intensity, rng), 1.0)

            if beat_in_bar in (0, 2):
                add_buf(rhythm_gtr, b0, synth_rock_guitar_stroke(int(half * 1.05), root_hz, 0.50 * intensity, rng, open_chord=True), 1.0)
                add_buf(rhythm_gtr, b0 + half, synth_rock_guitar_stroke(int(qtr * 1.05), root_hz, 0.40 * intensity, rng, open_chord=False), 1.0)
                add_buf(rhythm_gtr, b0 + 3 * qtr, synth_rock_guitar_stroke(int(qtr * 1.05), root_hz, 0.42 * intensity, rng, open_chord=False), 1.0)
            else:
                for s_i, oc, g in ((0, False, 0.40), (1, False, 0.36), (2, True, 0.46), (3, False, 0.38)):
                    add_buf(rhythm_gtr, b0 + s_i * qtr, synth_rock_guitar_stroke(int(qtr * 1.15), root_hz, g * intensity, rng, open_chord=oc), 1.0)

            if beat_in_bar == 0 and bar_idx == 0:
                add_buf(lead_gtr, b0, synth_lead_guitar_accent(int(span * 1.6), lead_root_hz, 0.22 * intensity, rng, pan=0.20), 1.0)
            elif beat_in_bar == 0 and bar_idx == 2:
                add_buf(lead_gtr, b0, synth_lead_guitar_accent(int(span * 1.5), lead_fifth_hz, 0.20 * intensity, rng, pan=-0.20), 1.0)

    drums = add_studio_room(drums, wet=0.72)
    drums = ffmpeg_filter(
        drums,
        "highpass=f=32,equalizer=f=195:t=q:w=1.3:g=1.8,equalizer=f=4600:t=q:w=1.1:g=-1.8,acompressor=threshold=-12dB:ratio=2.2:attack=14:release=85:makeup=1",
    )
    bass_bus = ffmpeg_filter(bass_bus, "highpass=f=40,lowpass=f=1200,equalizer=f=95:t=q:w=1.2:g=2.5")
    rhythm_gtr = add_studio_room(
        ffmpeg_filter(rhythm_gtr, "highpass=f=120,lowpass=f=4600,equalizer=f=1600:t=q:w=1.0:g=3.2,equalizer=f=3200:t=q:w=1.3:g=2.0"),
        wet=0.55,
    )
    lead_gtr = add_guitar_delay(
        ffmpeg_filter(lead_gtr, "highpass=f=220,lowpass=f=4800,equalizer=f=1900:t=q:w=1.0:g=3.5"),
        delay_sec=0.22,
    )

    # Blend v4 band + Rock-Amped Main Melody base!
    rock_melody_base = create_rock_melody_reamp_base(orig) * sidechain[:, None]
    mixed = rock_melody_base * 0.82 + drums * 0.86 + bass_bus * 0.70 + rhythm_gtr * 0.88 + lead_gtr * 0.56

    orig_rms = float(np.sqrt(np.mean(orig ** 2) + 1e-12))
    mix_rms = float(np.sqrt(np.mean(mixed ** 2) + 1e-12))
    target_rms = orig_rms * (10.0 ** (1.2 / 20.0))
    mixed *= target_rms / mix_rms
    # Transparent lookahead limiter (zero waveshaping distortion / snare clipping)
    mixed = ffmpeg_filter(mixed, "alimiter=limit=0.92:attack=5:release=60:level=disabled:asc=true")

    encode_mp3(mixed, dst, bitrate="128k")
    diff_rms = float(np.sqrt(np.mean((mixed - orig) ** 2) + 1e-12))
    return {
        "zone": zone_id,
        "dst": dst.name,
        "est_bpm": round(est_bpm, 2),
        "beats_tracked": int(len(beats)),
        "duration_sec": round(len(orig) / SR, 3),
        "orig_rms_dbfs": round(20.0 * math.log10(orig_rms), 2),
        "battle_rms_dbfs": round(20.0 * math.log10(float(np.sqrt(np.mean(mixed ** 2) + 1e-12))), 2),
        "delta_ratio": round(diff_rms / (orig_rms + 1e-9), 2),
    }


def main() -> None:
    for zid, spec in ZONE_SPECS.items():
        info = build_battle_track(zid, spec)
        print(f"Built v6 rock-melody {zid}: {info}")


if __name__ == "__main__":
    main()
