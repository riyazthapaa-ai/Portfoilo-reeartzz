"""Cut a highlight edit from the OoT Remake Day 1 stream.

usage: python3 build_edit.py SOURCE.mp4 SEGMENTS.jsonl MIX.wav GAME.wav OUT_DIR
  SEGMENTS.jsonl  faster-whisper output (word timestamps) of the stream mix
  MIX.wav/GAME.wav  16 kHz mono exports of audio track 1 (mix) and 3 (game only)
"""
import json, subprocess, sys, wave
from pathlib import Path
import numpy as np

SRC, SEGS, MIX, GAME, OUT = sys.argv[1:6]
OUT = Path(OUT); OUT.mkdir(parents=True, exist_ok=True)

def ts(x):
    m, s = x.split(':'); return int(m) * 60 + float(s)

# (start, end, jump_cut) in stream time. jump_cut=False keeps action/emotional beats intact.
CLIPS = [
    ('0:00', '0:26', True),    # hype intro
    ('2:22', '2:35', True),    # "in my bones chat"
    ('4:01', '4:30', True),    # "I'm the hero of Hyrule"
    ('4:39', '4:51', True),    # graphics look crazy
    ('8:31', '8:51', True),    # "damn you're chopped"
    ('10:25', '10:45', True),  # Mido won't let you pass
    ('11:22', '12:06', True),  # Mido football bit
    ('14:11', '14:22', True),  # dive
    ('15:51', '16:11', True),  # shop robbery / inflation
    ('17:55', '18:05', True),  # "do what you gotta do for that bread"
    ('24:06', '24:14', True),  # "just keep going bro"
    ('25:56', '26:01', True),  # "bro's having a blast"
    ('27:02', '27:15', True),  # "I'm the hero"
    ('28:28', '29:12', True),  # Kokiri sword drip
    ('33:01', '33:07', True),  # $50 shield
    ('34:39', '34:51', True),  # first enemy, got a stick
    ('35:15', '35:27', True),  # "I have arrived"
    ('38:25', '38:53', True),  # time-of-day announcers
    ('39:41', '39:58', True),  # tried to drip out, got burnt
    ('40:18', '40:31', True),  # used my one deku nut
    ('41:03', '41:13', True),  # dungeon map
    ('42:03', '42:13', True),  # "he just pissed out a rupee"
    ('44:27', '44:37', True),  # "I'm a sniper"
    ('44:57', '45:30', False), # get boxed / style points
    ('48:37', '48:47', True),  # gold skulltula
    ('54:38', '55:03', True),  # "am I just a bot"
    ('61:29', '61:38', True),  # first boss battle
    ('63:13', '63:53', False), # Gohma
    ('64:14', '64:31', False),
    ('64:50', '65:07', False),
    ('68:38', '68:45', True),  # love the new scenes
    ('70:02', '70:20', False), # aura king
    ('74:47', '75:13', False), # Deku Tree dies
    ('77:04', '77:26', False),
    ('81:41', '82:15', True),  # Saria / ocarina
    ('82:47', '83:21', True),  # "I'm famous"
    ('84:43', '85:13', False), # Hyrule Field
    ('87:09', '87:19', True),  # "that was incredible"
]

words = []
for line in open(SEGS):
    for w in json.loads(line)['w']:
        words.append((w[0], w[1]))

def rms_db(path):
    w = wave.open(path); a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    n = len(a) // 1600; a = a[:n * 1600].reshape(n, 1600)
    return 20 * np.log10(np.sqrt((a ** 2).mean(1)) + 1e-6)  # 10 per second
mix, game = rms_db(MIX), rms_db(GAME)
voice = mix - np.maximum(game + 12, -60)   # how far the mix sits above the game bed

def keep_ranges(s, e, jump):
    if not jump:
        return [(s, e)]
    ws = [w for w in words if w[1] > s and w[0] < e]
    if not ws:
        return [(s, e)]
    out = []
    a, b = max(s, ws[0][0] - .25), ws[0][1]
    for w in ws[1:]:
        if w[0] - b > 1.0:
            out.append((a, min(e, b + .35))); a = w[0] - .25
        b = max(b, w[1])
    out.append((a, min(e, b + .4)))
    return [(x, y) for x, y in out if y - x > .3]

MAX_PUNCH = 20
score = np.convolve(np.where(voice > 8, mix, -60), np.ones(10) / 10, 'same')  # 1 s rolling loudness of voice

def peak(s, e):
    i0, i1 = int(s * 10), int(e * 10)
    i = i0 + int(np.argmax(score[i0:i1]))
    return score[i], i / 10

def reactions(s, e):
    t = PUNCH.get(round(s, 2))
    if t is None or not (s <= t - .5 and t + 1.0 <= e):
        return []
    return [(t - .5, t + 1.0)]

def cam_y(t):
    return 0 if t < 1210 else 284   # facecam moves down at ~20:10

# one punch-in per clip at most, on the clips with the loudest reaction peaks
ranges = [(a, b) for s, e, jump in CLIPS for a, b in keep_ranges(ts(s), ts(e), jump)]
best = {}
for ci, (s, e, jump) in enumerate(CLIPS):
    for a, b in ranges:
        if ts(s) <= a < ts(e) and b - a >= 1.6:
            sc, t = peak(a + .5, b - 1.0)
            if ci not in best or sc > best[ci][0]:
                best[ci] = (sc, t, a)
PUNCH = {round(a, 2): t for sc, t, a in sorted(best.values(), reverse=True)[:MAX_PUNCH]}

parts = []
for a, b in ranges:
    cur = a
    for za, zb in reactions(a, b):
        if za - cur > .15: parts.append((cur, za, False))
        parts.append((za, zb, True)); cur = zb
    if b - cur > .15: parts.append((cur, b, False))

import os
if os.environ.get('DRY'):
    for a, b, z in parts:
        if z: print(f'punch-in at {int(a)//60}:{a%60:04.1f}')
    zoom_files = [f'p{i:04d}.mp4' for i, p in enumerate(parts) if p[2]]
    (OUT / 'zoom_parts.txt').write_text('\n'.join(zoom_files) + '\n')
print(f'{len(parts)} parts, {sum(b - a for a, b, _ in parts):.1f}s, {sum(1 for p in parts if p[2])} punch-ins')

if os.environ.get('DRY'): sys.exit()
lst = []
for i, (a, b, zoom) in enumerate(parts):
    f = OUT / f'p{i:04d}.mp4'; lst.append(f"file '{f.name}'")
    if f.exists(): continue
    d = b - a
    y = cam_y(a)
    if zoom:
        # anchored on the original cam's corner so it fully covers it; white edge on the open sides
        vf = (f"[0:v]split[bg][c];[c]crop=498:295:0:{y},scale=1096:649,"
              f"pad=1102:655:0:0:color=white[cam];[bg][cam]overlay=0:{y}[v]")
    else:
        vf = '[0:v]null[v]'
    fade = min(.02, d / 4)
    cmd = ['ffmpeg', '-loglevel', 'error', '-y', '-ss', f'{a:.3f}', '-t', f'{d:.3f}', '-i', SRC,
           '-filter_complex', vf + f";[0:a:0]afade=t=in:d={fade},afade=t=out:st={d - fade:.3f}:d={fade}[a]",
           '-map', '[v]', '-map', '[a]', '-r', '60', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
           '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', str(f)]
    subprocess.run(cmd, check=True)
(OUT / 'list.txt').write_text('\n'.join(lst) + '\n')
