"""Export UI-DETR-1 (RF-DETR-Medium, https://huggingface.co/racineai/UI-DETR-1, MIT) to ONNX.

Usage:
    pip install rfdetr onnx
    mkdir -p ckpt && curl -L -o ckpt/model.pth \
        https://huggingface.co/racineai/UI-DETR-1/resolve/main/model.pth
    python export_onnx.py 576
    # -> onnx576/inference_model.onnx ; copy to
    #    ~/.cache/desirepath/models/ui-detr-1-576.onnx (or set DESIREPATH_UIDETR_MODEL)

The model takes input `input` [1,3,R,R] and returns `dets` [1,300,4] (cx,cy,w,h normalized)
and `labels` [1,300,1] (logits). R=576 is the tested resolution.
"""
import sys

from rfdetr import RFDETRMedium

res = int(sys.argv[1]) if len(sys.argv) > 1 else 576
model = RFDETRMedium(pretrain_weights="ckpt/model.pth", resolution=res)
path = model.export(output_dir=f"onnx{res}", shape=(res, res))
print("EXPORTED", path)
