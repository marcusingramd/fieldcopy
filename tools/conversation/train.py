"""Trains the conversation reader: python train.py OUT.pt [minutes [START.pt]]. Takes about an hour on four processor cores."""

import random
import sys
import time

import numpy as np
import torch
import torch.nn.functional as F
from torch.utils.data import DataLoader, IterableDataset

from model import Reader
from samples import sample

out, minutes = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 60
BATCH = 32
# Half precision is only faster on processors made for it, and much slower on others.
FAST_HALVES = torch.cpu._is_avx512_bf16_supported()


class Endless(IterableDataset):
    def __iter__(self):
        info = torch.utils.data.get_worker_info()
        random.seed(time.time_ns() + (info.id if info else 0))
        while True:
            yield sample()


def losses(model, ids, x, y):
    with torch.autocast("cpu", torch.bfloat16, enabled=FAST_HALVES):
        start, label, voice = (v.float() for v in model(ids, x))
    used = ids > 0
    # Being one letter out hardly matters, but a missing start does.
    a = F.binary_cross_entropy_with_logits(start[used], y[:, 0][used].float(), pos_weight=torch.tensor(4.0))
    b = F.cross_entropy(label[used], y[:, 1][used], weight=torch.tensor([1.0, 2, 2, 2, 2, 2]))
    pick = torch.randperm(ids.shape[1])[:80]
    v, w, u = voice[:, pick], y[:, 2, pick], used[:, pick]
    same = (w[:, :, None] == w[:, None, :]).float()
    both = u[:, :, None] & u[:, None, :]
    alike = (v @ v.transpose(1, 2)) * model.scale[0] + model.scale[1]
    c = F.binary_cross_entropy_with_logits(alike[both], same[both])
    return a * 3 + b + c, (a.item(), b.item(), c.item())


@torch.no_grad()
def check(model, batches):
    model.eval()
    hit = said = real = right = letters = pairs = agreed = 0
    marked = [0, 0, 0]
    for ids, x, y in batches:
        start, label, voice = model(ids, x)
        used = ids > 0
        s, t = (start > 0.5) & used, (y[:, 0] == 1) & used
        near = F.max_pool1d(t.float()[:, None], 3, 1, 1)[:, 0] > 0
        found = F.max_pool1d(s.float()[:, None], 3, 1, 1)[:, 0] > 0
        hit += (s & near).sum().item()
        said += s.sum().item()
        real += t.sum().item()
        right += (t & found).sum().item()
        guess = label.argmax(-1)
        marked[0] += ((guess == y[:, 1]) & (y[:, 1] > 0)).sum().item()
        marked[1] += ((guess > 0) & used).sum().item()
        marked[2] += (y[:, 1] > 0).sum().item()
        same = y[:, 2, :, None] == y[:, 2, None, :]
        both = used[:, :, None] & used[:, None, :]
        alike = (voice @ voice.transpose(1, 2)) * model.scale[0] + model.scale[1] > 0
        agreed += ((alike == same) & both).sum().item()
        pairs += both.sum().item()
    model.train()
    f = lambda a, b, c: f"{100 * a / max(b, 1):.1f}/{100 * c:.1f}"
    return (f"starts precision/recall {f(hit, said, right / max(real, 1))}  "
            f"labels {f(marked[0], marked[1], marked[0] / max(marked[2], 1))}  same station {100 * agreed / pairs:.1f}")


if __name__ == "__main__":
    torch.set_num_threads(4)
    data = iter(DataLoader(Endless(), BATCH, num_workers=2, prefetch_factor=8))
    held = [next(data) for _ in range(6)]
    model = Reader()
    if len(sys.argv) > 3:
        model.load_state_dict(torch.load(sys.argv[3]))
    print(sum(p.numel() for p in model.parameters()), "parameters", flush=True)
    best = torch.optim.AdamW(model.parameters(), 2e-3, weight_decay=0.01)
    began, step, sums = time.time(), 0, np.zeros(3)
    while (done := (time.time() - began) / 60 / minutes) < 1:
        for g in best.param_groups:
            g["lr"] = 2e-3 * min(1, step / 200) * (0.5 + 0.5 * np.cos(np.pi * done)) + 1e-5
        loss, parts = losses(model, *next(data))
        best.zero_grad()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1)
        best.step()
        step, sums = step + 1, sums + parts
        if step % 200 == 0:
            print(f"{step} {done * minutes:.1f} min", (sums / 200).round(3), check(model, held), flush=True)
            sums[:] = 0
            torch.save(model.state_dict(), out)
    print("end", check(model, held))
    torch.save(model.state_dict(), out)
