"""Single-GPU SoulX-FlashHead Lite. Use a pinned, trusted local source checkout."""

import importlib.util
import sys
import tempfile
from hashlib import sha256
from pathlib import Path

import numpy as np
import torch
from PIL import Image
from safetensors.torch import load_file

MODEL_SHA = "7108450952d36cc6f0bd50e5b83edd7a69fdc173c17368f192bbb4d90946c284"
PREFIX = 9
RATE = 16000
FPS = 25
HOP = RATE // FPS


def gpu():
    if not torch.version.hip or not torch.cuda.is_available():
        raise RuntimeError("Requires a ROCm build of PyTorch and an accessible AMD GPU")
    info = torch.cuda.get_device_properties(0)
    if info.gcnArchName.split(":")[0] != "gfx1151":
        raise RuntimeError("This profile is for Strix Halo (gfx1151)")
    return info.name


def single_gpu_model():
    """Omit the distributed and vendor-specific imports in a disposable copy."""
    from flash_head.src import modules

    source = Path(next(iter(modules.__path__))) / "flash_head_model.py"
    raw = source.read_bytes()
    if sha256(raw).hexdigest() != MODEL_SHA or torch.distributed.is_initialized():
        raise RuntimeError("Expected pinned FlashHead source and a single process")
    code = raw.decode()
    start = code.index("from xfuser.core.distributed import")
    end = code.index("def flash_attention(")
    code = (
        code[:start] + "FLASH_ATTN_2_AVAILABLE = FLASH_ATTN_3_AVAILABLE = SAGE_ATTN_AVAILABLE = False\n"
        "USE_FUSED_RMSNORM_ROPE = FUSED_RMSNORM_ROPE_AVAILABLE = False\n" + code[end:]
    )
    # A consumer APU is much faster at FP32. Retain FP64 table construction.
    code = code.replace("x[0, :s].to(torch.float64)", "x[0, :s].float()")
    code = code.replace(
        "rope = None if self.use_usp else rope_cos_sin(self.freqs, grid_sizes)",
        "rope = tuple(t.float() for t in rope_cos_sin(self.freqs, grid_sizes))",
    )
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp) / "halo_lite.py"
        path.write_text(code)
        spec = importlib.util.spec_from_file_location("halo_lite", path)
        mod = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = mod
        spec.loader.exec_module(mod)
    return mod


def load_dit(folder, dtype):
    mod = single_gpu_model()
    cls = mod.WanModelAudioProject
    config = cls.load_config(str(folder))
    # Avoid materializing random 1.3B weights before opening the local safetensors.
    with torch.device("meta"):
        model = cls.from_config(config)
    model.freqs = mod.precompute_freqs_cis_3d(model.dim // config["num_heads"])
    weights = load_file(folder / "diffusion_pytorch_model.safetensors")
    model.load_state_dict(weights, strict=True, assign=True)
    del weights
    return model.eval().requires_grad_(False).to(device="cuda", dtype=dtype)


def load_vae(folder, dtype):
    from flash_head.ltx_video.ltx_vae import LtxVAE
    from flash_head.ltx_video.models.autoencoders.causal_video_autoencoder import (
        CausalVideoAutoencoder,
    )

    class EmptyVAE(CausalVideoAutoencoder):
        @staticmethod
        def from_config(config):
            # The pinned loader strictly copies its own converted checkpoint. Skip
            # initializing random 3D kernels that will immediately be overwritten.
            with torch.device("meta"):
                net = CausalVideoAutoencoder.from_config(config)
            return net.to_empty(device="cpu")

    class LocalLTX(LtxVAE):
        def __init__(self):
            model = EmptyVAE.from_pretrained(folder)
            self.model = model.eval().requires_grad_(False).to(device="cuda", dtype=dtype)

    if (folder / "autoencoder.pth").exists():
        raise ValueError("Use the safetensors directory only")
    return LocalLTX()


class Lite:
    def __init__(self, root, dtype, cpu_audio=True):
        from flash_head.audio_analysis.wav2vec2 import Wav2Vec2Model

        self.dtype = dtype
        base = root / "SoulX-FlashHead-1_3B"
        self.vae = load_vae(base / "VAE_LTX", dtype)
        self.audio = (
            Wav2Vec2Model.from_pretrained(
                str(root / "wav2vec2-base-960h"), local_files_only=True, use_safetensors=True
            )
            .eval()
            .requires_grad_(False)
            .to("cpu" if cpu_audio else "cuda")
        )
        self.dit = load_dit(base / "Model_Lite", dtype)
        if tuple(self.dit.config.vae_stride) != (8, 32, 32):
            raise ValueError("Expected the Lite latent stride")

    def prepare(self, image, side, block, steps, seed, crop_pct=100):
        self.block = block
        self.frames = block + PREFIX
        self.steps = steps
        self.seed = seed
        self.side = side
        torch.manual_seed(seed)
        with Image.open(image) as src:
            # A closer reference retains enough lip pixels on smaller grids.
            portrait = src.convert("RGB")
            dim = min(portrait.size) * crop_pct / 100
            x0, y0 = (portrait.width - dim) / 2, (portrait.height - dim) / 2
            crop = portrait.resize((side, side), Image.Resampling.LANCZOS, box=(x0, y0, x0 + dim, y0 + dim))
            rgb = torch.from_numpy(np.array(crop)).permute(2, 0, 1)
        x = rgb.to("cuda", self.dtype)[None, :, None] / 127.5 - 1
        self.reference = self.vae.encode(x.repeat(1, 1, self.frames, 1, 1))
        self.times = []
        for i in range(steps):
            a, b = (1 - i / steps), (1 - (i + 1) / steps)
            a, b = 5 * a / (1 + 4 * a), 5 * b / (1 + 4 * b)
            self.times.append((torch.tensor([a * 1000], device="cuda"), a, b))
        self.reset()

    def reset(self):
        torch.manual_seed(self.seed)
        self.motion = self.reference[:, :2].clone()

    def embed(self, samples, look):
        # Match Wav2Vec2FeatureExtractor's zero mean/unit variance normalization.
        frames = len(samples) // HOP
        x = ((samples - samples.mean()) / np.sqrt(samples.var() + 1e-7)).astype(np.float32)
        x = torch.from_numpy(x).to(self.audio.device)
        hidden = self.audio(x[None], seq_len=frames, output_hidden_states=True).hidden_states
        features = torch.stack(hidden[1:], dim=2)
        ix = torch.arange(frames - look - self.frames, frames - look)[:, None] + torch.arange(-2, 3)
        return features[:, ix.clamp(0, frames - 1)].contiguous().to("cuda", self.dtype)

    def denoise(self, context):
        ref = self.reference
        self.motion[:, 0].lerp_(ref[:, 0], 0.05)
        self.motion[:, 1].lerp_(ref[:, 1], 0.60)
        x = torch.randn_like(ref)
        for t, current, following in self.times:
            x[:, :2] = self.motion
            flow = self.dit(x=x[None], timestep=t, context=context, y=ref[None])[0]
            x = torch.add(x, flow, alpha=-current)
            if following:
                x = x.lerp(torch.randn_like(x), following)
        x[:, :2] = self.motion
        return x

    def infer(self, audio, look, clock, publish=None):
        embedding = self.embed(audio, look)
        clock("audio")
        x = self.denoise(embedding)
        clock("dit")
        decoded = self.vae.decode(x)
        clock("decode")
        frames = decoded[0, :, PREFIX:].permute(1, 0, 2, 3)
        if self.side == 384 and self.steps >= 4:
            # The small portrait is enlarged in the client. Recover a little
            # local contrast before JPEG compression, bounded to six RGB levels.
            # Never feed enhanced edges back into the next motion prefix.
            frames = frames.float()
            smooth = torch.nn.functional.avg_pool2d(frames, 3, stride=1, padding=1, count_include_pad=False)
            frames = frames + (frames - smooth).clamp_(-0.06, 0.06).mul_(0.75)
        y = frames.permute(0, 2, 3, 1)
        if not torch.isfinite(y).all().item():
            raise FloatingPointError("Nonfinite image")
        rgb = y.add(1).mul_(127.5).clamp_(0, 255).to(torch.uint8).contiguous().cpu().numpy()
        if rgb.shape != (self.block, self.side, self.side, 3):
            raise ValueError("Unexpected output shape")
        clock("rgb")
        # Only the next block needs the re-encoded motion prefix. Deliver
        # this one immediately, and skip that GPU work on cancellation or EOF.
        if publish is None or publish(rgb):
            self.motion = self.vae.encode(decoded[:, :, -PREFIX:].contiguous())
            clock("motion")
        return rgb
