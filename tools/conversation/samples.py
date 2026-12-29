"""Contacts as the decoder would deliver them: with mistakes, and with rough measurements of every letter."""

import math
import random as r

import numpy as np

from audio import LETTERS
from contacts import Station, contact

LENGTH = 320
CHARS = " ,./0123456789?ABCDEFGHIJKLMNOPQRSTUVWXYZ"
FEATURES = 9
CODES = {k: v for k, v in LETTERS.items() if k in CHARS}
UNITS = {k: sum(4 if x == "-" else 2 for x in v) - 1 for k, v in LETTERS.items()}


def distance(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        previous, row = row, [i]
        for j, y in enumerate(b, 1):
            row.append(min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (x != y)))
    return row[-1]


# What each letter is likely to be mistaken for: a signal one element away, or two letters run apart.
ALIKE = {a: [b for b in CODES if b != a and distance(CODES[a], CODES[b]) == 1] for a in CODES}
SPLIT = {a: [x + y for x in CODES for y in CODES if CODES[x] + CODES[y] == CODES[a]] for a in CODES}


def characters(text):
    """(character, joined to the one before) as the decoder reads them. It has no equals sign."""
    out, joined = [], False
    inside = False
    for c in text:
        if c == "<":
            inside, joined = True, False
        elif c == ">":
            inside = joined = False
        elif c == "=":
            out += [("B", False), ("T", True)]
        else:
            out.append((c, joined))
            joined = inside
    return out


def measured(chars):
    """
    The model's input from (char, seconds of silence before, hz, dB, dit), where the last three may be None.
    The app does the same in src/decoder/reader.ts, so change both together.
    """
    n = len(chars)
    x = np.zeros((n, FEATURES), np.float32)
    known = [[c[k] for c in chars if c[k] is not None] for k in (2, 3, 4)]
    middle = [sorted(v)[len(v) // 2] if v else 0 for v in known]
    recent = list(middle)
    last = list(middle)
    for i, (_, gap, hz, level, dit) in enumerate(chars):
        now = [last[k] if v is None else v for k, v in enumerate((hz, level, dit))]
        if not (middle[2] and now[2]):
            now[2] = middle[2] or 0.06
        usual, before = middle[2] or 0.06, recent[2] or 0.06
        x[i] = [
            math.log2(max(gap, 0.02) / 0.2) / 3,
            math.log2(max(gap, 0.02) / (usual * 3)) / 3,
            math.tanh((now[0] - middle[0]) / 30),
            math.tanh((now[0] - recent[0]) / 8),
            math.tanh((now[1] - middle[1]) / 8),
            math.tanh((now[1] - recent[1]) / 5),
            math.tanh(math.log2(now[2] / usual) * 3),
            math.tanh(math.log2(now[2] / before) * 4),
            0.0 if hz is None else 1.0,
        ]
        # The first letter has nothing before it.
        if i == 0:
            recent = list(now)
            x[i][[3, 5, 7]] = 0
        recent = [a + (b - a) * 0.3 for a, b in zip(recent, now)]
        last = now
    return x


def station():
    s = r.random()
    offset = r.gauss(0, 2) if s < 0.35 else r.gauss(0, 35) if s < 0.8 else r.uniform(-250, 250)
    return dict(
        hz=offset,
        level=r.gauss(0, 7),
        jitter=r.choice([0.01, 0.03, 0.08, 0.15]),
        letter=r.choice([3, 3, 3, 3.5, 4.5, 6]),
        fade=r.choice([0, 0, 2, 5, 9]),
        period=r.uniform(4, 40),
    )


def crowded(turns):
    """Others on the same frequency break in with scraps of what they send, which mean nothing."""
    others = [Station() for _ in range(r.choice([1, 1, 2, 3]))]
    out = []
    for turn in turns:
        out.append(turn)
        if r.random() < 0.15:
            s = r.choice(others)
            scrap = "".join(r.choices(CHARS[1:] + "ETINASHR5" * 5 + " " * 12, k=r.choice([1, 2, 4, 7, 12])))
            text = [(" ".join(scrap.split()), 0)] if r.random() < 0.6 else [(s.call, 1)] * r.choice([1, 1, 2])
            if text[0][0]:
                out.append((s, text))
    return out


def heard():
    """A stretch of a busy frequency: characters, starts, labels and who sends each."""
    speed = r.choice([12, 15, 18, 20, 22, 25, 28, 32])
    errors = r.choice([0, 0.01, 0.02, 0.04, 0.08, 0.15])
    spaces = r.choice([0, 0.02, 0.05, 0.12])
    # The faster decoder can lose the second letter of a prosign.
    lost = r.choice([0, 0, 0.1, 0.3])
    missing = r.choice([0.02, 0.1, 0.25])
    patient = r.choice([0.3, 1, 1, 2, 4])
    chars, starts, labels, who = [], [], [], []
    t, count, need = 0.0, 0, r.choice([60, LENGTH + 80, LENGTH + 300, LENGTH + 700])
    base = 0
    busy = r.random() < 0.3
    while len(chars) < need:
        stations = {}
        previous = None
        for k, (s, parts) in enumerate(crowded(contact()) if busy else contact()):
            if s not in stations:
                stations[s] = station() | dict(number=base + len(stations), wpm=speed * 2 ** r.gauss(0, 0.22))
            v = stations[s]
            dit = 1.2 / v["wpm"]
            pause = (r.uniform(4, 30) if k == 0 else 0.15 + r.expovariate(1 / patient)) if s is not previous else r.uniform(1.5, 8)
            new = s is not previous or k == 0
            previous = s
            gap = pause
            skip = r.choice([1, 2, 3, 5]) if new and r.random() < 0.12 else 0
            first = True
            for text, label in parts:
                for w, word in enumerate(text.split(" ")):
                    if not first and chars and chars[-1][0] != " " and r.random() >= spaces:
                        chars.append((" ", gap, None, None, None))
                        starts.append(0)
                        labels.append(label if w else 0)
                        who.append(v["number"])
                    elif first and chars and chars[-1][0] != " " and r.random() < 0.9:
                        chars.append((" ", gap, None, None, None))
                        starts.append(0)
                        labels.append(0)
                        who.append(who[-1])
                    for c, joined in characters(word):
                        first = False
                        if skip:
                            skip -= 1
                            continue
                        if joined and r.random() < lost:
                            continue
                        seen = c
                        e = r.random()
                        if e < errors * 0.2:
                            gap += dit * UNITS[c]
                            continue
                        if e < errors:
                            options = SPLIT[c] if r.random() < 0.3 and SPLIT[c] else ALIKE[c]
                            seen = r.choice(options) if r.random() < 0.9 and options else r.choice(CHARS[1:])
                        elif e < errors * 1.25:
                            seen = c + r.choice("ETIEANT")
                        t += gap + dit * UNITS[c]
                        fading = v["fade"] * math.sin(t / v["period"] * 6.28)
                        short = 0.5 + 1.5 / len(CODES.get(c, "...."))
                        for i, x in enumerate(seen):
                            known = r.random() > (missing if x == c else 0.6)
                            chars.append(
                                (
                                    x,
                                    gap if i == 0 else dit * (0.5 if joined else 2),
                                    v["hz"] + r.gauss(0, 1.5 * short) if known else None,
                                    v["level"] + fading + r.gauss(0, 1) if known else None,
                                    dit * 2 ** (r.gauss(0, 0.05 + v["jitter"] / 2) * short) if known else None,
                                )
                            )
                            starts.append(int(new and i == 0))
                            new = False
                            labels.append(label)
                            who.append(v["number"])
                        gap = max(dit * 0.8, dit * v["letter"] * (1 + r.gauss(0, v["jitter"])))
                        if r.random() < spaces * 0.15:
                            chars.append((" ", gap * 1.7, None, None, None))
                            starts.append(0)
                            labels.append(label)
                            who.append(v["number"])
                        # Prosigns run together.
                    gap = dit * v["letter"] * 7 / 3 * (1 + r.gauss(0, v["jitter"]))
                    gap = max(gap, dit * 3)
        base += len(stations)
    return chars, starts, labels, who


def sample():
    chars, starts, labels, who = heard()
    n = len(chars)
    a = r.randrange(0, max(1, n - LENGTH + 1)) if r.random() < 0.8 else 0
    b = min(n, a + (LENGTH if r.random() < 0.8 else r.randrange(10, LENGTH)))
    part = chars[a:b]
    k = len(part)
    ids = np.zeros(LENGTH, np.int64)
    ids[:k] = [CHARS.index(c[0]) + 1 for c in part]
    x = np.zeros((LENGTH, FEATURES), np.float32)
    x[:k] = measured(part)
    y = np.full((3, LENGTH), -1, np.int64)
    y[0, :k], y[1, :k], y[2, :k] = starts[a:b], labels[a:b], who[a:b]
    return ids, x, y


if __name__ == "__main__":
    chars, starts, labels, who = heard()
    print("".join(("\n%d: " % w if s else "") + c[0] for c, s, w in zip(chars, starts, who)))
