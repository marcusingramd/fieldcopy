import torch
from torch import nn

from samples import CHARS, FEATURES, LENGTH

SIZE, HEADS, LAYERS, LABELS, VOICE = 128, 4, 4, 6, 16


def rotate(x, cos, sin):
    a, b = x[..., ::2], x[..., 1::2]
    return torch.cat([a * cos - b * sin, a * sin + b * cos], -1)


class Block(nn.Module):
    def __init__(self):
        super().__init__()
        self.n1, self.n2, self.n3 = nn.LayerNorm(SIZE), nn.LayerNorm(SIZE), nn.LayerNorm(SIZE)
        self.near = nn.Conv1d(SIZE, SIZE, 9, padding=4, groups=SIZE)
        self.mix = nn.Linear(SIZE, SIZE)
        self.qkv, self.out = nn.Linear(SIZE, SIZE * 3), nn.Linear(SIZE, SIZE)
        self.up, self.down = nn.Linear(SIZE, SIZE * 3), nn.Linear(SIZE * 3, SIZE)
        self.drop = nn.Dropout(0.05)

    def forward(self, x, hide, cos, sin):
        x = x + self.drop(self.mix(torch.relu(self.near(self.n1(x).transpose(1, 2)).transpose(1, 2))))
        q, k, v = self.qkv(self.n2(x)).reshape(-1, LENGTH, 3, HEADS, SIZE // HEADS).permute(2, 0, 3, 1, 4).unbind(0)
        q, k = rotate(q, cos, sin), rotate(k, cos, sin)
        v = nn.functional.scaled_dot_product_attention(q, k, v, hide)
        x = x + self.drop(self.out(v.transpose(1, 2).reshape(-1, LENGTH, SIZE)))
        return x + self.drop(self.down(torch.relu(self.up(self.n3(x)))))


class Reader(nn.Module):
    """Reads decoded letters with their measurements. Says where a new station starts, what each letter is
    part of, and gives a vector for each letter that is alike for letters from the same station."""

    def __init__(self):
        super().__init__()
        self.letter = nn.Embedding(len(CHARS) + 1, SIZE, padding_idx=0)
        self.signal = nn.Sequential(nn.Linear(FEATURES, SIZE), nn.ReLU(), nn.Linear(SIZE, SIZE))
        self.blocks = nn.ModuleList(Block() for _ in range(LAYERS))
        self.norm = nn.LayerNorm(SIZE)
        self.start, self.label, self.voice = nn.Linear(SIZE, 1), nn.Linear(SIZE, LABELS), nn.Linear(SIZE, VOICE)
        self.scale = nn.Parameter(torch.tensor([6.0, 0.0]))
        speed = 1 / 1000 ** (torch.arange(0, SIZE // HEADS, 2) / (SIZE // HEADS))
        angle = torch.arange(LENGTH)[:, None] * speed
        self.register_buffer("cos", angle.cos(), persistent=False)
        self.register_buffer("sin", angle.sin(), persistent=False)

    def forward(self, letters, signal):
        used = (letters > 0).float()
        x = (self.letter(letters) + self.signal(signal)) * used[..., None]
        hide = (1 - used)[:, None, None, :] * -1e4
        for block in self.blocks:
            x = block(x, hide, self.cos, self.sin) * used[..., None]
        x = self.norm(x)
        voice = self.voice(x)
        voice = voice / (voice.pow(2).sum(-1, keepdim=True) + 1e-6).sqrt()
        return self.start(x)[..., 0].sigmoid() if not self.training else self.start(x)[..., 0], self.label(x), voice
