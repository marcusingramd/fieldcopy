"""
Made-up contacts for checking that the site and the apps sort letters alike, with readings such as the model gives.
python cases.py <file> <count> <letters>, then UPDATE=1 TALK=<file> npx vitest run tests/talk.test.ts
"""

import json
import random as r
import sys

import numpy as np

from samples import heard

LABELS = ["other", "from", "to", "name", "place", "report"]


def case(most):
    chars, starts, labels, who = heard()
    a = r.randrange(0, max(1, len(chars) - most + 1))
    part = slice(a, a + r.randrange(most // 3, most))
    chars, starts, labels, who = chars[part], starts[part], labels[part], who[part]
    voices = np.random.normal(size=(max(who) + 1, 16))
    voices /= np.linalg.norm(voices, axis=1, keepdims=True)
    wrong = r.choice([0, 0.02, 0.1])
    utc, letters, readings = 1.7e12, [], []
    for i, (char, gap, hz, level, dit) in enumerate(chars):
        utc += round(gap * 1000 + 100)
        rounded = [None if v is None else round(v, n) for v, n in ((hz and hz + 600, 2), (level and level + 20, 1), (dit, 4))]
        sure = None if char == " " else round(r.choice([1, 1, 1, r.random()]), 2)
        letters.append([char, utc, round(gap, 3), *rounded, sure])
        # Late or missed starts and wrong labels, as the model makes them too.
        start = starts[i] if r.random() > wrong else r.random()
        label = labels[i] if r.random() > wrong else r.randrange(6)
        readings.append([round(start * 0.9 + r.random() * 0.1, 3), LABELS[label], int(who[i])])
    return dict(
        letters=letters,
        readings=readings,
        voices=[[round(float(x), 3) for x in v] for v in voices],
        fresh=r.choice([0, 0, len(letters) // 4]),
    )


if __name__ == "__main__":
    r.seed(5)
    np.random.seed(5)
    with open(sys.argv[1], "w") as f:
        json.dump([case(int(sys.argv[3])) for _ in range(int(sys.argv[2]))], f, separators=(",", ":"))
