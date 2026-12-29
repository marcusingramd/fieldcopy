"""Made-up signals with the faults of real ones, as the letter model hears them."""

import os
import random as r
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "../conversation"))
from audio import LETTERS  # noqa: E402
from contacts import contact  # noqa: E402

RATE, WINDOW, HOP, BIN_HZ = 9600, 768, 144, 12.5
SECONDS = 12
LENGTH = RATE * SECONDS
FRAMES = LENGTH // HOP + 1
CHARS = ",./0123456789?ABCDEFGHIJKLMNOPQRSTUVWXYZ "
HANN = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(WINDOW) / WINDOW)
MAKES = {"=": "BT", "<": "", ">": ""}
AT = np.arange(FRAMES)[:, None] * HOP + np.arange(WINDOW)


def features(sound, bins):
    """The same as `spectrogram` in src/decoder/signal.ts. `bins` is the followed bin at every frame."""
    pad = WINDOW // 2
    padded = np.concatenate([sound[pad:0:-1], sound, sound[-2 : -pad - 2 : -1]])
    windows = padded[AT] * HANN
    out = np.empty((FRAMES, 3), np.float32)
    n = np.arange(WINDOW)
    for b in np.unique(bins):
        rows = np.flatnonzero(bins == b)
        waves = np.exp(-2j * np.pi * np.outer(n, [b - 1, b, b + 1]) / WINDOW)
        out[rows] = np.abs(windows[rows] @ waves)
    ordered = np.sort(out.ravel())
    noise = max(ordered[int(0.9 * (len(ordered) - 1))] / np.sqrt(-2 * np.log(0.1)), ordered[-1] * 1e-3, 1e-5)
    return np.log1p(out / noise).astype(np.float32)


def words():
    """Something to send: contacts, callsigns, and letters in no order, so that it reads letters and not only words."""
    kind = r.random()
    if kind < 0.45:
        turn = r.choice(contact())
        text = " ".join(t for t, _ in turn[1])
    elif kind < 0.6:
        text = " ".join("".join(r.choices(CHARS[13 + 1 : -1], k=r.choice([1, 2])) + r.choices("0123456789", k=1)
                        + r.choices(CHARS[14:-1], k=r.choice([1, 2, 3]))) for _ in range(12))
    elif kind < 0.75:
        text = " ".join("".join(r.choices("0123456789", k=r.randint(2, 5))) for _ in range(12))
    else:
        text = " ".join("".join(r.choices(CHARS[:-1] + CHARS[14:-1] * 3, k=r.randint(1, 7))) for _ in range(14))
    return text


def key(text, start, end, wpm):
    """When the key is down, and when each letter ends, for one station's way of sending."""
    dit = 1.2 / wpm
    hand = r.choice([0, 0.02, 0.05, 0.1, 0.16])
    dah = r.choice([3, 3, 3, r.uniform(2.5, 4.2)])
    heavy = r.choice([0, 0, r.uniform(-0.25, 0.35)])
    letter = r.choice([3, 3, 3, r.uniform(2.4, 5)])
    word = letter * r.choice([7 / 3, 7 / 3, r.uniform(1.7, 3)])
    drift = r.choice([0, 0, r.uniform(-0.15, 0.15)])
    marks, ends = [], []
    t = start
    joined = False
    for c in text:
        if c == "<":
            joined = True
            continue
        if c == ">":
            joined = False
            t += dit * (letter - 1)
            continue
        if c == " ":
            t += dit * max(1, (word - letter) * (1 + r.gauss(0, hand)))
            ends.append((" ", t))
            continue
        for part in MAKES.get(c, c):
            if part not in LETTERS:
                continue
            whole = len(marks)
            speed = dit * (1 + drift * (t - start) / SECONDS)
            for x in LETTERS[part]:
                long = max(0.3, (dah if x == "-" else 1) * (1 + r.gauss(0, hand)) + heavy)
                marks.append((t, t + speed * long))
                t += speed * (long + max(0.3, 1 - heavy + r.gauss(0, hand)))
            if t > end:
                # A letter that is cut off has no right answer.
                return marks[:whole], ends
            ends.append((part, t))
            t += 0 if joined or (c == "=" and part == "B") else speed * max(0.6, (letter - 1) * (1 + r.gauss(0, hand)))
    return marks, ends


def tone(marks, hz, chirp=0.0):
    """The sound of the keyed marks, with soft edges."""
    level = np.zeros(LENGTH + 1)
    for a, b in marks:
        a, b = int(max(0, a) * RATE), int(max(0, b) * RATE)
        if b > a and a < LENGTH:
            level[a] += 1
            level[min(b, LENGTH)] -= 1
    level = np.cumsum(level[:LENGTH])
    rise = int(RATE * r.choice([0.002, 0.005, 0.008]))
    shape = np.hanning(rise * 2 + 1)
    level = np.convolve(level, shape / shape.sum(), "same")
    phase = 2 * np.pi * np.cumsum(hz + chirp * level) / RATE
    return level * np.sin(phase + r.random() * 6.28)


T = np.arange(LENGTH) / RATE


def fading():
    """Slow and fast fading, in decibels."""
    out = np.zeros(LENGTH)
    if r.random() < 0.5:
        out += r.uniform(1, 8) * np.sin(2 * np.pi * T / r.uniform(3, 20) + r.random() * 6.28)
    if r.random() < 0.15:
        out += r.uniform(2, 9) * np.sin(2 * np.pi * T * r.uniform(0.5, 3) + r.random() * 6.28)
    return 10 ** (out / 20)


def noise(rng):
    """Noise through a receiver, with a deviation of 1 inside what it lets through."""
    if r.random() < 0.5:
        low, high = 0, 4800
    else:
        middle, width = r.uniform(450, 900), r.choice([250, 400, 500, 1000, 2400])
        low, high = max(50, middle - width / 2), middle + width / 2
    x = np.fft.rfft(rng.standard_normal(LENGTH))
    f = np.fft.rfftfreq(LENGTH, 1 / RATE)
    x *= 1 / (1 + np.exp(-(f - low) / 15)) / (1 + np.exp((f - high) / 15)) + 1e-3
    x = np.fft.irfft(x, LENGTH)
    if r.random() < 0.2:
        for _ in range(r.randint(1, 25)):
            a, n = r.randrange(LENGTH), int(RATE * r.choice([0.003, 0.01, 0.05, 0.3]))
            x[a : a + n] *= r.uniform(2, 9)
    return x, low, high


def sample(rng):
    """What the model hears, and the text in it."""
    background, low, high = noise(rng)
    top = min(1800, high - 60) if high < 4800 else 1800
    hz = r.uniform(max(300, low + 60), max(low + 61, top))
    if r.random() < 0.6 and low < 500 and high > 750:
        hz = r.uniform(450, 800)
    # Decibels above the noise in 250 Hz while the key is down, as measured on recordings.
    loud = r.uniform(-1, 8) if r.random() < 0.55 else r.uniform(8, 35)
    amplitude = np.sqrt(2 * 250 / (RATE / 2)) * 10 ** (loud / 20)
    sound, text = background, []
    bins = np.empty(FRAMES, int)
    # One station all the time, or two that take turns.
    turns = [(0, SECONDS)]
    if r.random() < 0.2:
        change = r.uniform(3, 9)
        turns = [(0, change), (change, SECONDS)]
    for k, (a, b) in enumerate(turns):
        start = a - r.uniform(0, 0.3) if k == 0 and r.random() < 0.6 else a + r.uniform(0.2, 3)
        end = b if r.random() < 0.7 else r.uniform(start + 1, b)
        here = hz if k == 0 else hz + r.choice([0, r.gauss(0, 15)])
        wpm = min(48, max(9, r.gauss(24, 7)))
        sent = " ".join(words() for _ in range(2))
        skip = r.randrange(len(sent) // 2)
        marks, ends = key(sent[skip:].strip(), start, min(end, b - 0.1), wpm)
        wave = tone(marks, here, r.gauss(0, 6) if r.random() < 0.1 else 0) * fading()
        sound = sound + wave * amplitude * (1 if k == 0 else 10 ** (r.uniform(-6, 6) / 20))
        # A letter cut off at the end of the window, or just before it, is not asked for.
        text += [c for c, t in ends if t < SECONDS - 0.05] + [" "]
        # The followed pitch is the nearest bin, and sometimes the one beside it.
        frames = slice(int(a * RATE / HOP), FRAMES)
        bins[frames] = round(here / BIN_HZ) + (r.choice([-1, 1]) if r.random() < 0.06 else 0)
    # Other signals nearby.
    if r.random() < 0.3:
        away = r.choice([-1, 1]) * r.uniform(45, 300)
        marks, _ = key(words(), r.uniform(-1, 4), SECONDS, r.uniform(12, 35))
        sound = sound + tone(marks, hz + away) * fading() * amplitude * 10 ** (r.uniform(-12, 8) / 20)
    if r.random() < 0.2:
        # The receiver turns itself down for loud sounds and slowly up again.
        level, gain, out = 0.0, np.empty(LENGTH // 48), None
        power = np.abs(sound[: len(gain) * 48]).reshape(-1, 48).max(1)
        fall = 1 - 0.005 / r.uniform(0.1, 1.5)
        for i, x in enumerate(power):
            level = max(x, level * fall)
            gain[i] = level
        sound = sound / np.interp(np.arange(LENGTH), np.arange(len(gain)) * 48, gain + np.median(gain) * r.uniform(0.1, 1))
    if r.random() < 0.06:
        # Nothing but noise.
        sound = background
        text = []
    return features(sound, bins), " ".join("".join(text).split())


if __name__ == "__main__":
    import time

    rng = np.random.default_rng(1)
    began = time.time()
    for k in range(60):
        got = sample(rng)
        if got and k < 12:
            print(got[0].shape, round(float(got[0].max()), 1), got[1])
    print((time.time() - began) / 60, "s each")
