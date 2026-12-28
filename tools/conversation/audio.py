"""Turns a contact into sound: every station has its own pitch, speed, loudness and way of keying."""

import re

import numpy as np

RATE = 9600
LETTERS = dict(
    zip(
        "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,?/=",
        ".- -... -.-. -.. . ..-. --. .... .. .--- -.- .-.. -- -. --- .--. --.- .-. ... - ..- ...- .-- -..- -.-- --.. "
        "----- .---- ..--- ...-- ....- ..... -.... --... ---.. ----. .-.-.- --..-- ..--.. -..-. -...-".split(),
    )
)


def codes(word):
    """The signals of a word. Letters in angle brackets are sent as one."""
    return [
        "".join(LETTERS[c] for c in part[1:-1]) if part[0] == "<" else LETTERS[part]
        for part in re.findall(r"<\w+>|.", word)
    ]


def render(turns, stations, rng, noise=0.03, fade=0.0, lead=2.0, tail=3.0):
    """`turns` are (station, text, pause before in seconds). Returns the sound and when each turn starts."""
    on, starts, t = [], [], lead
    for who, text, pause in turns:
        s = stations[who]
        dit = 1.2 / s["wpm"]
        t += pause
        starts.append(t)
        for word in text.split():
            for code in codes(word):
                for symbol in code:
                    length = dit * (s.get("dah", 3) if symbol == "-" else 1) * (1 + s.get("jitter", 0) * rng.normal())
                    on.append((t, max(length, dit * 0.4), s))
                    t += on[-1][1] + dit * max(0.4, 1 + s.get("jitter", 0) * rng.normal())
                t += dit * 2 * max(0.5, 1 + s.get("jitter", 0) * rng.normal())
            t += dit * 4 * max(0.5, 1 + s.get("jitter", 0) * rng.normal())
        t -= dit * 7
    n = int((t + tail) * RATE)
    sound = rng.normal(size=n) * noise
    edge = int(0.005 * RATE)
    shape = 0.5 - 0.5 * np.cos(np.pi * np.arange(edge) / edge)
    for start, length, s in on:
        a, count = int(start * RATE), int(length * RATE)
        time = (a + np.arange(count)) / RATE
        tone = s["level"] * np.sin(2 * np.pi * s["hz"] * time)
        tone *= 1 - fade * (0.5 + 0.5 * np.sin(2 * np.pi * time / s.get("fading", 9) + s["hz"]))
        tone[:edge] *= shape
        tone[-edge:] *= shape[::-1]
        sound[a : a + count] += tone[: max(0, n - a)]
    return sound.astype(np.float32), starts
