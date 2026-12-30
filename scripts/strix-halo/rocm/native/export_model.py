"""Offline HIP export of fixed-shape, two-step FlashHead Lite and a private replay fixture.

Run only on a trusted installation. The output includes model weights, a portrait and
derived speech. Keep it private. The default DiT requires flash_head::rmsnorm_rope.
"""

import argparse
import gc
import math
import os
import sys
import tempfile
import wave
from collections import defaultdict
from itertools import chain
from pathlib import Path

import numpy as np
import torch
from PIL import Image

SIDE, BLOCK, PREFIX, LOOK, HISTORY, HOP, SEED = 512, 16, 9, 4, 200, 640, 71


def portrait_pixels(path):
    # Match Lite.prepare's centered 78% Lanczos crop exactly.
    with Image.open(path) as src:
        image = src.convert("RGB")
        size = min(image.size) * 78 / 100
        x, y = (image.width - size) / 2, (image.height - size) / 2
        box = (x, y, x + size, y + size)
        return np.array(image.resize((SIDE, SIDE), Image.Resampling.LANCZOS, box=box))


def audio_windows(path=None):
    count = (2 * BLOCK + LOOK) * HOP
    if path is None:
        samples = np.random.default_rng(SEED).normal(size=count).astype(np.float32)
    else:
        with wave.open(str(path)) as source:
            if (source.getnchannels(), source.getsampwidth(), source.getframerate()) != (1, 2, 16000):
                raise ValueError("Expected mono 16 kHz PCM16")
            samples = np.frombuffer(source.readframes(count), dtype="<i2").astype(np.float32) / 32768
            if len(samples) != count:
                raise ValueError("Supply at least 1.44 s of synthesized speech")
    padded = np.pad(samples, ((HISTORY - BLOCK - LOOK) * HOP, 0))
    windows = [padded[i * HOP : (i + HISTORY) * HOP] for i in (0, BLOCK)]
    normalized = np.stack([((x - x.mean()) / np.sqrt(x.var() + 1e-7)).astype("<f4") for x in windows])
    return windows, normalized


class Audio(torch.nn.Module):
    """One normalized, 128000-sample float32 window to 25 frames of five feature vectors."""

    def __init__(self, audio):
        super().__init__()
        self.audio = audio
        end = HISTORY - LOOK
        indices = torch.arange(end - BLOCK - PREFIX, end)[:, None] + torch.arange(-2, 3)
        self.register_buffer("indices", indices.flatten())

    def forward(self, x):
        hidden = self.audio(x[None], seq_len=HISTORY, output_hidden_states=True).hidden_states
        features = torch.stack(hidden[1:], dim=2)
        return features.index_select(1, self.indices).view(1, BLOCK + PREFIX, 5, 12, 768).bfloat16()


class Diffusion(torch.nn.Module):
    def __init__(self, dit):
        super().__init__()
        self.dit = dit

    def forward(self, x, t, context, reference):
        return self.dit(x=x[None], timestep=t, context=context, y=reference[None])[0]


class Encoder(torch.nn.Module):
    def __init__(self, vae):
        super().__init__()
        # The wrapper is a plain Python object. Register just the half of the VAE used here.
        self.encoder = vae.model.encoder
        self.vae = vae

    def forward(self, rgb):
        x = rgb.permute(2, 0, 1).bfloat16()[None, :, None] / 127.5 - 1
        return self.vae.encode(x.repeat(1, 1, BLOCK + PREFIX, 1, 1)).contiguous()


class Decoder(torch.nn.Module):
    def __init__(self, vae):
        super().__init__()
        self.decoder = vae.model.decoder
        self.vae = vae

    def forward(self, x):
        y = self.vae.decode(x[:, 1:].contiguous())[0, :, -BLOCK:].permute(1, 2, 3, 0)
        return y.add(1).mul(127.5).clamp(0, 255).to(torch.uint8).contiguous()


def pack_state(module):
    """Serialize one aligned storage per device and dtype. Never serialize uninitialized padding."""
    groups = defaultdict(list)
    for tensor in chain(module.parameters(), module.buffers()):
        if tensor.numel():
            groups[tensor.device, tensor.dtype].append(tensor)
    for (device, dtype), group in groups.items():
        alignment = 256 // group[0].element_size()
        sizes = [((t.numel() + alignment - 1) // alignment) * alignment for t in group]
        storage = torch.zeros(sum(sizes), device=device, dtype=dtype)
        offset = 0
        for tensor, size in zip(group, sizes, strict=True):
            view = storage.narrow(0, offset, tensor.numel()).view(tensor.shape)
            view.copy_(tensor)
            tensor.data = view
            offset += size


WEIGHT_TYPES = {torch.bfloat16: "bf16", torch.float32: "f32", torch.int64: "i64"}


def strip_state(module, path):
    """Save qualified names and byte offsets as consumed by native/weights.h."""
    placeholders = {}
    with path.with_suffix(".tsv").open("x") as table, path.with_suffix(".raw").open("xb") as raw:
        for name, tensor in chain(module.named_parameters(), module.named_buffers()):
            if not tensor.is_contiguous() or not tensor.numel() or any(c.isspace() for c in name):
                raise ValueError("Expected dense, named FlashHead weights")
            kind = WEIGHT_TYPES[tensor.dtype]
            raw.write(bytes(-raw.tell() % 256))
            print(name, kind, raw.tell(), *tensor.shape, sep="\t", file=table)
            raw.write(memoryview(tensor.detach().flatten().cpu().view(torch.uint8).numpy()))
            key = (tensor.device, tensor.dtype)
            if key not in placeholders:
                placeholders[key] = tensor.new_zeros(1)
            tensor.data = placeholders[key]


def restore_state(module, path):
    """Read only the just-exported private files to verify the native sidecar layout."""
    slots = dict(chain(module.named_parameters(), module.named_buffers()))
    raw = path.with_suffix(".raw")
    size = raw.stat().st_size
    data = torch.from_file(str(raw), size=size, dtype=torch.uint8).to(next(iter(slots.values())).device)
    end = 0
    for line in path.with_suffix(".tsv").read_text().splitlines():
        name, kind, start, *dims = line.split("\t")
        tensor = slots.pop(name)
        shape = tuple(map(int, dims))
        offset = int(start)
        length = math.prod(shape) * tensor.element_size()
        if (
            kind != WEIGHT_TYPES[tensor.dtype]
            or offset != end + (-end % 256)
            or any(d <= 0 for d in shape)
            or offset + length > size
        ):
            raise ValueError("Invalid exported weight layout")
        tensor.data = data.narrow(0, offset, length).view(tensor.dtype).view(shape)
        end = offset + length
    if slots or end != size:
        raise ValueError("Incomplete exported weights")


def trace(path, module, inputs, layout):
    module.eval()
    torch.manual_seed(SEED)
    expected = module(*inputs)
    # Encoder sampling consumes RNG. Check manually with the exact seed and replay the saved pipeline.
    result = torch.jit.trace(module, inputs, check_trace=False)
    if layout == "packed":
        pack_state(result)
    torch.manual_seed(SEED)
    torch.testing.assert_close(result(*inputs), expected, rtol=0, atol=0)
    if layout == "stripped":
        strip_state(result, path)
    result.save(str(path))


def build(args, output):
    from lite import Lite

    model = Lite(
        args.models,
        torch.bfloat16,
        cpu_audio=False,
        reuse_motion=True,
        trim_decode=True,
        fused_rope=not args.portable,
    )
    model.prepare(args.portrait, SIDE, BLOCK, 2, SEED, 78)
    ref = model.reference
    rgb = portrait_pixels(args.portrait)
    windows, normalized = audio_windows(args.sample)
    rgb.tofile(output / "portrait.rgb")
    ref.contiguous().cpu().view(torch.uint16).numpy().tofile(output / "reference.bf16")
    normalized.tofile(output / "input.f32")
    expected = np.concatenate([model.infer(x, LOOK, lambda _: None) for x in windows])
    expected.tofile(output / "expected.rgb")
    model.reset()
    context = model.embed(windows[0], LOOK)
    x = torch.randn_like(ref)
    x[:, :2] = model.motion
    trace(output / "encoder.pt", Encoder(model.vae), (torch.from_numpy(rgb).cuda(),), args.layout)
    trace(
        output / "audio.pt", Audio(model.audio).cuda(), (torch.from_numpy(normalized[0]).cuda(),), args.layout
    )
    trace(output / "decoder.pt", Decoder(model.vae), (x,), args.layout)
    trace(output / "dit.pt", Diffusion(model.dit), (x, model.times[0][0], context, ref), args.layout)


def verify(output, layout):
    # Keep the saved device placement. JIT shape calculations depend on scalar CPU constants.
    def read(name):
        module = torch.jit.load(str(output / name)).eval()
        if layout == "stripped":
            restore_state(module, output / name)
        return module

    rgb = np.fromfile(output / "portrait.rgb", dtype=np.uint8).reshape(SIDE, SIDE, 3)
    encoder = read("encoder.pt")
    torch.manual_seed(SEED)
    ref = encoder(torch.from_numpy(rgb).cuda())
    if ref.shape != (128, 4, 16, 16) or ref.dtype != torch.bfloat16 or not ref.is_contiguous():
        raise ValueError("Invalid encoder output")
    np.testing.assert_array_equal(
        ref.cpu().view(torch.uint16).numpy().flatten(), np.fromfile(output / "reference.bf16", dtype="<u2")
    )
    del encoder
    audio, dit, decoder = read("audio.pt"), read("dit.pt"), read("decoder.pt")
    inputs = np.fromfile(output / "input.f32", dtype="<f4").reshape(2, HISTORY * HOP)
    expected = np.fromfile(output / "expected.rgb", dtype=np.uint8).reshape(2, BLOCK, SIDE, SIDE, 3)
    torch.manual_seed(SEED)
    motion = ref[:, :2].clone()
    for samples, want in zip(inputs, expected, strict=True):
        context = audio(torch.from_numpy(samples).cuda())
        motion[:, 0].lerp_(ref[:, 0], 0.05)
        motion[:, 1].lerp_(ref[:, 1], 0.60)
        x = torch.randn_like(ref)
        for current, following in ((1.0, 5 / 6), (5 / 6, 0.0)):
            x[:, :2] = motion
            flow = dit(x, torch.tensor([1000 * current], device="cuda"), context, ref)
            x = torch.add(x, flow, alpha=-current)
            if following:
                x = x.lerp(torch.randn_like(x), following)
        x[:, :2] = motion
        actual = decoder(x)
        if actual.dtype != torch.uint8 or not actual.is_contiguous():
            raise ValueError("Invalid decoder output")
        np.testing.assert_array_equal(actual.cpu().numpy(), want)
        motion = x[:, -2:].clone()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", type=Path, default=Path("models"))
    parser.add_argument("--portrait", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True, help="New private directory")
    parser.add_argument("--sample", type=Path, help="Authorized synthesized WAV. Defaults to seeded noise")
    parser.add_argument(
        "--portable", action="store_true", help="Use torch RMSNorm and RoPE without a custom op"
    )
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--packed",
        dest="layout",
        action="store_const",
        const="packed",
        help="Share aligned weight storage within each archive",
    )
    group.add_argument(
        "--stripped",
        dest="layout",
        action="store_const",
        const="stripped",
        help="Separate the TorchScript graphs from aligned raw weights and TSV offsets",
    )
    args = parser.parse_args()
    if os.path.lexists(args.output):
        parser.error("Output must be a new directory")
    os.umask(0o077)
    os.environ.update(HF_HUB_OFFLINE="1", TOKENIZERS_PARALLELISM="false")
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from lite import gpu

    gpu()
    torch.set_num_threads(4)
    torch.backends.cuda.enable_flash_sdp(False)
    torch.backends.cuda.enable_mem_efficient_sdp(False)
    torch.backends.cuda.allow_fp16_bf16_reduction_math_sdp(True)
    # The legacy JIT GPU fuser emits CUDA-only BF16 kernels on this HIP toolchain.
    with (
        torch.inference_mode(),
        torch.jit.optimized_execution(False),
        tempfile.TemporaryDirectory(dir=args.output.parent) as tmp,
    ):
        output = Path(tmp) / "verified"
        output.mkdir(mode=0o700)
        build(args, output)
        gc.collect()
        torch.cuda.empty_cache()
        verify(output, args.layout)
        output.rename(args.output)
    print("Verified portrait and both 16-frame blocks against eager inference")


if __name__ == "__main__":
    main()
