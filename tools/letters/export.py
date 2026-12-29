"""Saves a trained letter model for the app: python export.py IN.pt OUT.onnx [START.onnx SHARE], which blends in that share of the original."""

import sys

import numpy as np
import onnxruntime
import torch

from model import load

model = torch.load(sys.argv[1], weights_only=False).eval()
if len(sys.argv) > 3:
    with torch.no_grad():
        for a, b in zip(model.parameters(), load(sys.argv[3]).parameters()):
            a.lerp_(b, float(sys.argv[4]))
example = torch.rand(1, 1, 801, 3) * 3
names = dict(input_names=["spectrogram"], output_names=["log_probs"])
torch.onnx.export(model, example, sys.argv[2], opset_version=18, dynamo=False, dynamic_axes={"spectrogram": {0: "batch", 2: "time"}}, **names)
session = onnxruntime.InferenceSession(sys.argv[2])
for frames in (801, 401):
    x = torch.rand(1, 1, frames, 3) * 4
    with torch.no_grad():
        print("largest difference", float(np.abs(model(x).numpy() - session.run(None, {"spectrogram": x.numpy()})[0]).max()))
