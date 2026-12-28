#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Small / Medium PP-OCRv6 模型转「FP16 权重存储（保留 FP32 IO 与敏感层）」离线工具链。

用法：
    python scripts/quantize-ocr-fp16.py                 # 转换 small + medium
    python scripts/quantize-ocr-fp16.py --tiers small   # 仅转换指定档位
    python scripts/quantize-ocr-fp16.py --check-only    # 仅校验现有模型，不替换

推荐依赖（可选，缺失时自动启用等效内置 Cast 实现）：
    python -m pip install onnxconverter_common

规范：
  * Tiny (1.5M) 保持原版 FP32，绝不转换；
  * 白名单反向阻塞：仅 {'Conv', 'MatMul', 'Gemm', 'ConvTranspose'} 的初始化器权重允许 FP16，
    其余 BatchNormalization / LayerNormalization / Softmax / Resize / LSTM / ReduceMean /
    Pow / Sqrt 等敏感与归约算子一律列入 op_block_list 保留 FP32；
  * keep_io_types=True，模型输入输出始终 FP32；
  * 转换后立即 onnx.checker.check_model()，并用 onnxruntime CPU 对比 FP32/FP16：
    det 概率图 MSE + 最大绝对误差，rec Top-1 字符序列 100% 一致；
  * 先写临时文件、校验通过再原子替换，任何异常都不破坏现有可用模型。
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from collections import defaultdict
from pathlib import Path
from typing import Iterable

import numpy as np
import onnx
import onnxruntime as ort

ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT / "public" / "ocr" / "models"
WEIGHT_OPS = frozenset({"Conv", "MatMul", "Gemm", "ConvTranspose"})
SENSITIVE_OPS = (
    "BatchNormalization", "LayerNormalization", "Softmax", "Resize", "LSTM",
    "ReduceMean", "Pow", "Sqrt", "Cast", "Sigmoid", "Relu", "Clip", "Concat", "Add", "Mul"
)

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def mib(num_bytes: int) -> str:
    return f"{num_bytes / 1048576:.2f} MiB"


def restore_chunked_model(model_path: Path) -> Path | None:
    """若模型以 .partNN 分片形式存放，按 manifest 拼接还原到临时文件；返回临时路径。"""
    manifest_path = Path(f"{model_path}.manifest.json")
    if not manifest_path.exists():
        return None
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    chunks = [manifest_path.parent / name for name in manifest["chunks"]]
    if not all(p.exists() for p in chunks):
        raise FileNotFoundError(f"分片缺失：{model_path.name}")
    raw = b"".join(p.read_bytes() for p in chunks)
    if len(raw) != manifest["size"]:
        raise ValueError(f"分片大小不符：{model_path.name}")
    import hashlib
    digest = hashlib.sha256(raw).hexdigest()
    if digest != manifest["sha256"]:
        raise ValueError(f"分片 SHA-256 校验失败：{model_path.name}")
    fd, tmp = tempfile.mkstemp(prefix=f"{model_path.name}.restore.", suffix=".onnx")
    with os.fdopen(fd, "wb") as f:
        f.write(raw)
    return Path(tmp)


def convert_with_onnxconverter(input_path: Path, output_path: Path) -> str:
    """标准路径：onnxconverter_common.float16.convert_float_to_float16 + 白名单反向阻塞。"""
    from onnxconverter_common.float16 import convert_float_to_float16

    graph = onnx.load(str(input_path)).graph
    op_block_list = sorted({n.op_type for n in graph.node if n.op_type not in WEIGHT_OPS})
    # 必须传模型文件路径字符串、keep_io_types=True，并采用白名单反向阻塞策略
    model_fp16 = convert_float_to_float16(
        str(input_path),
        keep_io_types=True,
        op_block_list=op_block_list,
    )
    onnx.save(model_fp16, str(output_path))
    return f"onnxconverter_common（blocked {len(op_block_list)} 类算子）"


def convert_with_builtin_cast(input_path: Path, output_path: Path) -> str:
    """内置等效离线实现：仅白名单算子的权重初始化器转 FP16，并插入 Cast(FP16→FP32) 节点。

    所有激活、模型 IO 与敏感层维持 FP32，规避 BatchNormalization 等初始化器类型 mismatch，
    且可被 ORT WebGPU / WASM / Python CPU 直接加载。
    """
    model = onnx.load(str(input_path))
    graph = model.graph
    consumers: dict[str, list[onnx.NodeProto]] = defaultdict(list)
    for node in graph.node:
        for inp in node.input:
            if inp:
                consumers[inp].append(node)

    existing_names: set[str] = set()
    for t in list(graph.input) + list(graph.output) + list(graph.value_info) + list(graph.initializer):
        existing_names.add(t.name)
    for node in graph.node:
        existing_names.update(node.output)
        existing_names.update(node.input)

    cast_map: dict[str, str] = {}
    fp16_count = 0
    for init in graph.initializer:
        if init.data_type != onnx.TensorProto.FLOAT:
            continue
        users = consumers.get(init.name, [])
        if not users or not all(n.op_type in WEIGHT_OPS for n in users):
            continue
        arr = onnx.numpy_helper.to_array(init)
        if arr.dtype != np.float32:
            continue
        fp16_arr = arr.astype(np.float16)
        # 某些极大/极小 FP32 值转 FP16 会溢出为 inf，保留该类初始化器 FP32
        if not np.all(np.isfinite(fp16_arr)):
            continue
        init.data_type = onnx.TensorProto.FLOAT16
        init.raw_data = fp16_arr.tobytes()
        cast_out = f"{init.name}_fp32_cast"
        while cast_out in existing_names:
            cast_out += "_"
        existing_names.add(cast_out)
        cast_map[init.name] = cast_out
        fp16_count += 1

    if not fp16_count:
        raise RuntimeError("未找到可安全转换为 FP16 的白名单权重初始化器")

    cast_nodes = [
        onnx.helper.make_node("Cast", [name], [cast_out], to=onnx.TensorProto.FLOAT)
        for name, cast_out in cast_map.items()
    ]
    for node in graph.node:
        if node.op_type in WEIGHT_OPS:
            for i, inp in enumerate(node.input):
                if inp in cast_map:
                    node.input[i] = cast_map[inp]
    # Cast 节点仅依赖 initializer，置于拓扑最前方保证先于所有消费节点执行
    orig_nodes = list(graph.node)
    del graph.node[:]
    graph.node.extend(cast_nodes)
    graph.node.extend(orig_nodes)
    onnx.save(model, str(output_path))
    return f"内置 Cast 等效实现（{fp16_count} 个权重 FP16 + Cast 回 FP32）"


def check_model(path: Path) -> onnx.ModelProto:
    model = onnx.load(str(path), load_external_data=False)
    onnx.checker.check_model(model)
    return model


def make_inputs(inputs: Iterable, kind: str, seed: int) -> dict[str, np.ndarray]:
    rng = np.random.default_rng(seed)
    feeds: dict[str, np.ndarray] = {}
    for inp in inputs:
        dims = [d if isinstance(d, int) and d > 0 else 1 for d in inp.shape]
        if kind == "det":
            if len(dims) == 4:
                dims[0] = 1
                dims[1] = 3
                dims[2] = 320
                dims[3] = 320
            data = rng.uniform(0.0, 1.0, size=dims).astype(np.float32)
        else:
            if len(dims) == 4:
                dims[0] = 1
                dims[1] = 3
                dims[2] = 48
                dims[3] = 320
            data = rng.uniform(-1.0, 1.0, size=dims).astype(np.float32)
        feeds[inp.name] = data
    return feeds


def top1_sequence(logits: np.ndarray) -> list[int]:
    arr = np.asarray(logits, dtype=np.float32)
    if arr.ndim == 3:
        arr = arr[0]
    if arr.ndim == 2:
        return np.argmax(arr, axis=1).tolist()
    return np.argmax(arr.reshape(-1, arr.shape[-1]), axis=1).tolist()


def validate(fp32_path: Path, fp16_path: Path, kind: str) -> dict:
    opts = ort.SessionOptions()
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    provider = ["CPUExecutionProvider"]
    sess32 = ort.InferenceSession(str(fp32_path), sess_options=opts, providers=provider)
    sess16 = ort.InferenceSession(str(fp16_path), sess_options=opts, providers=provider)
    feeds = make_inputs(sess32.get_inputs(), kind, seed=20261228)
    out32 = sess32.run(None, feeds)
    out16 = sess16.run(None, feeds)
    if len(out32) != len(out16):
        raise ValueError(f"{kind}: 输出数量不一致")

    a = np.asarray(out32[0], dtype=np.float32)
    b = np.asarray(out16[0], dtype=np.float32)
    if a.shape != b.shape:
        raise ValueError(f"{kind}: 输出形状不一致 {a.shape} vs {b.shape}")
    max_abs = float(np.max(np.abs(a - b)))
    mse = float(np.mean((a - b) ** 2))

    result = {"kind": kind, "maxAbsError": max_abs, "mse": mse}
    if kind == "rec":
        seq32 = top1_sequence(a)
        seq16 = top1_sequence(b)
        match = sum(1 for x, y in zip(seq32, seq16) if x == y)
        ratio = match / max(1, len(seq32))
        result["top1Match"] = ratio
        result["top1MatchCount"] = f"{match}/{len(seq32)}"
        if ratio < 1.0:
            raise ValueError(f"rec Top-1 字符序列一致性仅 {ratio:.2%}，未达 100%，拒绝替换模型")
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description="Small / Medium PP-OCRv6 FP16 权重离线转换与精度校验")
    parser.add_argument("--tiers", nargs="+", default=["small", "medium"], choices=["small", "medium"])
    parser.add_argument("--check-only", action="store_true", help="仅校验目录下已有模型，不执行转换")
    args = parser.parse_args()

    try:
        import onnxconverter_common  # noqa: F401
        has_converter = True
    except ImportError:
        has_converter = False
        print("[提示] 未安装 onnxconverter_common，使用内置等效 Cast 实现。")
        print("[提示] 如需标准转换库，可执行：python -m pip install onnxconverter_common")

    report = []
    temp_files: list[Path] = []
    try:
        for tier in args.tiers:
            for kind in ("det", "rec"):
                model_path = MODELS_DIR / tier / f"{kind}.onnx"
                manifest_path = Path(f"{model_path}.manifest.json")
                if not model_path.exists() and not manifest_path.exists():
                    print(f"[跳过] {tier}/{kind}.onnx 不存在")
                    continue
                restored = restore_chunked_model(model_path)
                source = restored or model_path
                if restored:
                    temp_files.append(restored)
                before_size = source.stat().st_size
                if args.check_only:
                    check_model(source)
                    print(f"[校验] {tier}/{kind}.onnx: {mib(before_size)} · onnx.checker 通过")
                    continue

                fd, out_tmp = tempfile.mkstemp(prefix=f"{kind}.fp16.", suffix=".onnx")
                os.close(fd)
                out_path = Path(out_tmp)
                temp_files.append(out_path)
                method = convert_with_onnxconverter(source, out_path) if has_converter else convert_with_builtin_cast(source, out_path)
                check_model(out_path)
                metrics = validate(source, out_path, kind)
                after_size = out_path.stat().st_size
                if after_size >= before_size:
                    raise ValueError(f"{tier}/{kind}.onnx 转换后体积未减小：{mib(before_size)} → {mib(after_size)}")

                # 校验全部通过后再原子替换，并清理旧分片清单（由 split-ocr-models.mjs 重新生成）
                os.replace(out_path, model_path)
                if manifest_path.exists():
                    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                    for part in manifest["chunks"]:
                        (model_path.parent / part).unlink(missing_ok=True)
                    manifest_path.unlink()
                entry = {
                    "model": f"{tier}/{kind}.onnx",
                    "method": method,
                    "before": before_size,
                    "after": after_size,
                    "ratio": round(after_size / before_size, 4),
                    **metrics,
                }
                report.append(entry)
                print(
                    f"[FP16] {tier}/{kind}.onnx: {mib(before_size)} → {mib(after_size)} "
                    f"({entry['ratio']:.1%}) · maxErr={metrics['maxAbsError']:.3e} · MSE={metrics['mse']:.3e}"
                    + (f" · Top-1={metrics['top1Match']:.1%}" if "top1Match" in metrics else "")
                )
    finally:
        for p in temp_files:
            if p.exists():
                p.unlink(missing_ok=True)

    if report:
        print("\n[汇总] 转换完成，请运行：node scripts/split-ocr-models.mjs")
        print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
