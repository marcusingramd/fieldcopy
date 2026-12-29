"""The narrow DeepCW model (MIT, https://github.com/e04/web-deep-cw-decoder) in PyTorch, so that it can be trained further."""

import math

import numpy as np
import onnx
import torch
import torch.nn.functional as F
from onnx import numpy_helper
from torch import nn

SIZE, HEADS, LAYERS, CLASSES = 64, 4, 3, 42
MOST_IN, MOST_BETWEEN = 255 * 0.013635747, 255 * 0.04049647


class Conv(nn.Module):
    def __init__(self):
        super().__init__()
        self.norm = nn.LayerNorm(SIZE)
        self.pointwise_in = nn.Conv1d(SIZE, SIZE * 2, 1)
        self.depthwise = nn.Conv1d(SIZE, SIZE, 15, padding=7, groups=SIZE)
        self.pointwise_out = nn.Conv1d(SIZE, SIZE, 1)

    def forward(self, x):
        x = F.glu(self.pointwise_in(self.norm(x).transpose(1, 2)), 1)
        return self.pointwise_out(F.silu(self.depthwise(x))).transpose(1, 2)


class Forward(nn.Module):
    def __init__(self):
        super().__init__()
        self.norm, self.linear1, self.linear2 = nn.LayerNorm(SIZE), nn.Linear(SIZE, SIZE * 2), nn.Linear(SIZE * 2, SIZE)

    def forward(self, x):
        return self.linear2(F.silu(self.linear1(self.norm(x)))) * 0.5


class Block(nn.Module):
    def __init__(self):
        super().__init__()
        self.ffn1, self.ffn2, self.conv_module = Forward(), Forward(), Conv()
        self.attn_norm, self.final_norm = nn.LayerNorm(SIZE), nn.LayerNorm(SIZE)
        self.qkv, self.out_proj = nn.Linear(SIZE, SIZE * 3), nn.Linear(SIZE, SIZE)

    def forward(self, x):
        x = x + self.ffn1(x)
        q, k, v = self.qkv(self.attn_norm(x)).reshape(x.shape[0], -1, 3, HEADS, SIZE // HEADS).permute(2, 0, 3, 1, 4).unbind(0)
        a = F.scaled_dot_product_attention(q, k, v)
        x = x + self.out_proj(a.transpose(1, 2).reshape(x.shape[0], -1, SIZE))
        x = x + self.conv_module(x)
        return self.final_norm(x + self.ffn2(x))


class Letters(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv1, self.norm1 = nn.Conv2d(1, 12, 3, (2, 2), 1, bias=False), nn.GroupNorm(6, 12)
        self.conv2, self.norm2 = nn.Conv2d(12, 24, 3, (1, 2), 1, bias=False), nn.GroupNorm(8, 24)
        self.project, self.input_norm = nn.Linear(24, SIZE), nn.LayerNorm(SIZE)
        self.encoder = nn.ModuleList(Block() for _ in range(LAYERS))
        self.output_norm, self.classifier = nn.LayerNorm(SIZE), nn.Linear(SIZE, CLASSES)
        self.register_buffer("speed", torch.exp(torch.arange(0, SIZE, 2) * (-math.log(10000) / SIZE)))

    def forward(self, x):
        # The published weights are in whole numbers, with nothing above these.
        x = F.relu(self.norm1(self.conv1(x.clamp(0, MOST_IN))))
        x = F.relu(self.norm2(self.conv2(x.clamp(0, MOST_BETWEEN))))
        x = self.input_norm(self.project(x.permute(0, 2, 1, 3).flatten(2)))
        angle = torch.arange(x.shape[1], device=x.device)[:, None].float() * self.speed
        x = x + torch.stack([angle.sin(), angle.cos()], -1).flatten(1)
        for block in self.encoder:
            x = block(x)
        return self.classifier(self.output_norm(x)).log_softmax(-1)


def load(path):
    """Reads the weights from the published model, whose names are partly lost."""
    graph = onnx.load(path).graph
    known = {i.name: numpy_helper.to_array(i) for i in graph.initializer}
    for node in graph.node:
        if node.op_type == "Constant":
            known[node.output[0]] = numpy_helper.to_array(node.attribute[0].t)
    state = {}
    products = [known[n.input[1]].T for n in graph.node if n.op_type == "MatMul" and n.input[1] in known]
    for i in (0, 1):
        w = f"frontend_qdq_{i}_weight_"
        state[f"conv{i + 1}.weight"] = known[w + "int8"].astype(np.float32) * known[w + "scale"][:, None, None, None]
    scales = [n for n in graph.node if n.op_type in ("Mul", "Add") and n.input[1] in known and known[n.input[1]].ndim == 3
              and known[n.input[1]].shape[1:] == (1, 1)]
    for name, node in zip(("norm1.weight", "norm1.bias", "norm2.weight", "norm2.bias"), scales):
        state[name] = known[node.input[1]].reshape(-1)
    products = iter(products)
    state["project.weight"], state["project.bias"] = next(products), known["input_projection.bias"]
    for i in range(LAYERS):
        e = f"encoder.{i}."
        for part in ("ffn1.linear1", "ffn1.linear2", "qkv", "ffn2.linear1", "ffn2.linear2"):
            state[f"{e}{part}.weight"] = next(products)
        state[e + "qkv.bias"] = known[e + "self_attn.in_proj_bias"]
        for part in ("weight", "bias"):
            state[f"{e}out_proj.{part}"] = known[f"{e}self_attn.out_proj.{part}"]
    state["classifier.weight"] = next(products)
    model = Letters()
    for name in model.state_dict():
        if name not in state and name != "speed":
            state[name] = known[name]
    model.load_state_dict({k: torch.tensor(np.array(v), dtype=torch.float32) for k, v in state.items()}, strict=False)
    return model
