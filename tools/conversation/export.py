"""Saves a trained reader for the app: python export.py IN.pt OUT.onnx"""

import sys

import numpy as np
import onnxruntime
import torch

from model import Reader
from samples import CHARS, FEATURES, LENGTH, sample

model = Reader()
model.load_state_dict(torch.load(sys.argv[1]))
model.eval()
ids, x, _ = sample()
example = torch.tensor(ids[None]), torch.tensor(x[None])
torch.onnx.export(model, example, sys.argv[2], input_names=["letters", "signal"], output_names=["start", "label", "voice"],
                  opset_version=17, dynamo=False)
session = onnxruntime.InferenceSession(sys.argv[2])
got = session.run(None, {"letters": ids[None], "signal": x[None]})
with torch.no_grad():
    print("largest difference", max(float(np.abs(a.numpy() - b).max()) for a, b in zip(model(*example), got)))
print("voice scale", model.scale.tolist())
