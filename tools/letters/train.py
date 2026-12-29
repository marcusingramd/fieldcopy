"""
Trains the letter model further. First, for every processor core: python train.py make SIGNALS.npz COUNT [RECORDINGS.npz]
Then: python train.py START.onnx OUT.pt MINUTES SIGNALS.npz...
The recordings hold `sound` (rows of 12 s), `bins` (the followed bin at every frame) and `text`.
"""

import copy
import os
import random
import sys
import time

import numpy as np
import torch
import torch.nn.functional as F

from model import load
from signals import CHARS, FRAMES, features, noise, sample

BATCH = 32
OWN = 0.15


def recording(own, rng):
    """A real recording, mostly with more noise than it had."""
    i = random.randrange(len(own["text"]))
    sound = own["sound"][i].astype(np.float32) / 32768
    if random.random() < 0.8:
        sound = sound + noise(rng)[0] * np.sqrt((sound**2).mean()) * 10 ** (random.uniform(-25, 12) / 20)
    return features(sound, own["bins"][i]), str(own["text"][i])


def make(out, count, own):
    """Making the signals takes longer than training on them, so they are made first and used a few times."""
    seed = time.time_ns() % 2**31 + os.getpid() * 7919
    random.seed(seed)
    rng = np.random.default_rng(seed)
    x, texts = np.empty((count, FRAMES, 3), np.float16), []
    for k in range(count):
        x[k], text = recording(own, rng) if own and random.random() < OWN else sample(rng)
        texts.append(text)
    np.savez(out, x=x, text=np.array(texts))


def endless(paths):
    """Batches from all the files, in a new order every time."""
    sets = [np.load(p) for p in paths]
    x, texts = np.concatenate([s["x"] for s in sets]), np.concatenate([s["text"] for s in sets])
    print(len(texts), "signals", flush=True)
    while True:
        order = np.random.permutation(len(texts))
        for k in range(0, len(order) - BATCH + 1, BATCH):
            pick = np.sort(order[k : k + BATCH])
            codes = [[CHARS.index(c) for c in str(t) if c in CHARS] for t in texts[pick]]
            # Louder or quieter noise in the estimate, so that the same signal is never quite the same.
            yield (
                torch.tensor(x[pick].astype(np.float32) * np.random.uniform(0.93, 1.07, (BATCH, 1, 1)).astype(np.float32))[:, None],
                torch.tensor([c for t in codes for c in t]),
                torch.tensor([len(t) for t in codes]),
            )


if __name__ == "__main__":
    if sys.argv[1] == "make":
        make(sys.argv[2], int(sys.argv[3]), dict(np.load(sys.argv[4])) if len(sys.argv) > 4 else None)
        sys.exit()
    start, out, minutes = sys.argv[1], sys.argv[2], float(sys.argv[3])
    data = endless(sys.argv[4:])
    model = load(start) if start.endswith(".onnx") else torch.load(start, weights_only=False)
    # The average of the weights over time does better than the last ones.
    steady = copy.deepcopy(model)
    best = torch.optim.AdamW(model.parameters(), 1e-3, weight_decay=0.01)
    began, step, total = time.time(), 0, 0.0
    while (done := (time.time() - began) / 60 / minutes) < 1:
        for g in best.param_groups:
            g["lr"] = 8e-4 * min(1, (step + 1) / 200) * (0.5 + 0.5 * np.cos(np.pi * done)) + 5e-6
        x, y, n = next(data)
        p = model(x).transpose(0, 1)
        loss = F.ctc_loss(p, y, torch.full((len(n),), p.shape[0]), n, blank=len(CHARS), zero_infinity=True)
        best.zero_grad()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1)
        best.step()
        step, total = step + 1, total + loss.item()
        with torch.no_grad():
            keep = min(0.999, step / (step + 20))
            for a, b in zip(steady.parameters(), model.parameters()):
                a.lerp_(b, 1 - keep)
        if step % 100 == 0:
            print(f"{step} {done * minutes:.1f} min loss {total / 100:.3f}", flush=True)
            total = 0.0
            torch.save(steady, out)
    torch.save(steady, out)
