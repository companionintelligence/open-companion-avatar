"""Single-GPU SoulX-FlashHead Lite. Use a pinned, trusted local source checkout."""

import importlib.util
import io
import json
import os
import stat
import sys
import tempfile
from contextlib import suppress
from hashlib import sha256
from pathlib import Path

import numpy as np
import torch
from PIL import Image
from safetensors.torch import load, load_file, save

MODEL_SHA = "7108450952d36cc6f0bd50e5b83edd7a69fdc173c17368f192bbb4d90946c284"
FUSED_SHA = "e1483909dbe6a150e9b2096bbec53cb2d0398e61c17b9747b1d31173ff13f8f4"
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


def single_gpu_model(fused_rope=False):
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
    if fused_rope:
        # Use the same upstream Triton operator on HIP. Import only when requested,
        # so the portable profile does not depend on Triton or a host C compiler.
        kernel = source.with_name("fused_rmsnorm_rope.py")
        if sha256(kernel.read_bytes()).hexdigest() != FUSED_SHA:
            raise RuntimeError("Expected the pinned RMSNorm/RoPE implementation")
        from flash_head.src.modules.fused_rmsnorm_rope import rmsnorm_rope

        mod.rmsnorm_rope = rmsnorm_rope
        mod.USE_FUSED_RMSNORM_ROPE = mod.FUSED_RMSNORM_ROPE_AVAILABLE = mod.USE_LOSSY_ACCEL = True
    return mod


def load_dit(folder, dtype, fused_rope=False, *, staged=None):
    mod = single_gpu_model(fused_rope)
    cls = mod.WanModelAudioProject
    config = cls.load_config(str(folder))
    # Avoid materializing random 1.3B weights before opening the local safetensors.
    with torch.device("meta"):
        model = cls.from_config(config)
    model.freqs = mod.precompute_freqs_cis_3d(model.dim // config["num_heads"])
    if staged:
        from slabs import load as load_slabs

        weights = load_slabs(staged.result(), device="cuda")
    else:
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


def _private_directory(folder):
    path = Path(folder).absolute()
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = os.open(path.anchor, flags)
    try:
        for component in path.parts[1:]:
            child = os.open(component, flags, dir_fd=fd)
            os.close(fd)
            fd = child
        info = os.fstat(fd)
        if stat.S_IMODE(info.st_mode) != 0o700 or info.st_uid != os.getuid():
            raise PermissionError("Reference cache must be a private, owner-only 0700 directory")
        return fd
    except BaseException:
        os.close(fd)
        raise


def _model_identity(base):
    files = []
    for component in ("VAE_LTX", "Model_Lite"):
        for name in ("config.json", "diffusion_pytorch_model.safetensors"):
            info = (base / component / name).stat()
            files.append((info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns))
    return files


def cached_reference(folder, identity, portrait, side, block, steps, seed, crop, dtype, encode):
    """Store only the reference portrait. No generated motion or audio enters this helper."""
    key = [
        "halo-ref-v1",
        MODEL_SHA,
        identity,
        sha256(portrait).hexdigest(),
        side,
        block,
        steps,
        seed,
        crop,
        str(dtype),
        str(torch.__version__),
    ]
    name = sha256(json.dumps(key, sort_keys=True).encode()).hexdigest() + ".safetensors"
    expected = (128, block // 8 + 2, side // 32, side // 32)

    def validate(x):
        if tuple(x.shape) != expected or x.dtype != dtype or not torch.isfinite(x).all().item():
            raise ValueError("Invalid portrait latent")

    directory = _private_directory(folder)
    try:
        try:
            fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
        except FileNotFoundError:
            result = encode()
            validate(result)
            data = save({"portrait": result.detach().cpu().contiguous()})
            temporary = ".new-" + os.urandom(12).hex()
            tmp = os.open(temporary, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600, dir_fd=directory)
            try:
                with os.fdopen(tmp, "wb") as stream:
                    stream.write(data)
                os.replace(temporary, name, src_dir_fd=directory, dst_dir_fd=directory)
            finally:
                with suppress(FileNotFoundError):
                    os.unlink(temporary, dir_fd=directory)
            return result, False
        with os.fdopen(fd, "rb") as stream:
            info = os.fstat(stream.fileno())
            if (
                not stat.S_ISREG(info.st_mode)
                or stat.S_IMODE(info.st_mode) != 0o600
                or info.st_uid != os.getuid()
                or info.st_nlink != 1
                or not 0 < info.st_size <= 2**21
            ):
                raise PermissionError("Invalid reference cache file")
            latent = load(stream.read(2**21))
        if set(latent) != {"portrait"}:
            raise ValueError("Expected one portrait latent")
        validate(latent["portrait"])
        return latent["portrait"], True
    finally:
        os.close(directory)


class Lite:
    def __init__(
        self,
        root,
        dtype,
        cpu_audio=True,
        *,
        reuse_motion=False,
        fused_rope=False,
        trim_decode=False,
        reference_cache=None,
        pending=None,
    ):
        from flash_head.audio_analysis.wav2vec2 import Wav2Vec2Model

        self.dtype = dtype
        self.reuse_motion = reuse_motion
        self.trim_decode = trim_decode
        base = root / "SoulX-FlashHead-1_3B"
        self.reference_cache = reference_cache
        self.reference_cache_hit = False
        self.identity = _model_identity(base) if reference_cache is not None else None
        if pending is None:
            self.vae = load_vae(base / "VAE_LTX", dtype)
        else:
            import fastload

            if dtype != torch.bfloat16:
                raise ValueError("Expected BF16")
            self.vae = fastload.load_vae(base / "VAE_LTX", pending[1])
        self.audio = (
            Wav2Vec2Model.from_pretrained(
                str(root / "wav2vec2-base-960h"), local_files_only=True, use_safetensors=True
            )
            .eval()
            .requires_grad_(False)
            .to("cpu" if cpu_audio else "cuda")
        )
        self.dit = load_dit(base / "Model_Lite", dtype, fused_rope, staged=pending[0] if pending else None)
        if tuple(self.dit.config.vae_stride) != (8, 32, 32):
            raise ValueError("Expected the Lite latent stride")

    def prepare(self, image, side, block, steps, seed, crop_pct=100):
        self.block = block
        self.frames = block + PREFIX
        self.steps = steps
        self.seed = seed
        self.side = side
        torch.manual_seed(seed)
        raw = Path(image).read_bytes()

        def encode():
            with Image.open(io.BytesIO(raw)) as src:
                # A closer reference retains enough lip pixels on smaller grids.
                portrait = src.convert("RGB")
                dim = min(portrait.size) * crop_pct / 100
                x0, y0 = (portrait.width - dim) / 2, (portrait.height - dim) / 2
                crop = portrait.resize(
                    (side, side), Image.Resampling.LANCZOS, box=(x0, y0, x0 + dim, y0 + dim)
                )
                rgb = torch.from_numpy(np.array(crop)).permute(2, 0, 1)
            x = rgb.to("cuda", self.dtype)[None, :, None] / 127.5 - 1
            return self.vae.encode(x.repeat(1, 1, self.frames, 1, 1))

        if self.reference_cache is None:
            self.prepared = encode()
        else:
            prepared, self.reference_cache_hit = cached_reference(
                self.reference_cache,
                self.identity,
                raw,
                side,
                block,
                steps,
                seed,
                crop_pct,
                self.dtype,
                encode,
            )
            self.prepared = prepared.to("cuda")
        self.select_block(block)
        self.times = []
        for i in range(steps):
            a, b = (1 - i / steps), (1 - (i + 1) / steps)
            a, b = 5 * a / (1 + 4 * a), 5 * b / (1 + 4 * b)
            self.times.append((torch.tensor([a * 1000], device="cuda"), a, b))
        self.reset()

    def select_block(self, block):
        # Keep the original conditioning prefix and motion when switching
        # from a short opening burst to the sustained shape in one turn.
        if block not in (8, 16, 24, 32) or block // 8 + 2 > self.prepared.shape[1]:
            raise ValueError("Prepare the largest requested multiple of eight first")
        self.block = block
        self.frames = block + PREFIX
        self.reference = self.prepared[:, : block // 8 + 2]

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
        # The first latent represents one frame. Each later latent adds eight.
        # Preserve both conditioning latents during diffusion, then optionally
        # decode only the final context latent and the new video. This discards
        # eight prefix frames and changes boundary context, never output count.
        decoded = self.vae.decode(x[:, 1:].contiguous() if self.trim_decode else x)
        clock("decode")
        y = decoded[0, :, -self.block :].permute(1, 2, 3, 0)
        if not torch.isfinite(y).all().item():
            raise FloatingPointError("Nonfinite image")
        rgb = y.add(1).mul_(127.5).clamp_(0, 255).to(torch.uint8).contiguous().cpu().numpy()
        if rgb.shape != (self.block, self.side, self.side, 3):
            raise ValueError("Unexpected output shape")
        clock("rgb")
        # Only the next block needs the re-encoded motion prefix. Deliver
        # this one immediately, and skip that GPU work on cancellation or EOF.
        if publish is None or publish(rgb):
            # Carry the two temporal latents directly, avoiding a lossy second
            # encode of the nine trailing frames. Keep the reference blend at
            # each block boundary and reset between unrelated answers.
            self.motion = (
                x[:, -2:].clone()
                if self.reuse_motion
                else self.vae.encode(decoded[:, :, -PREFIX:].contiguous())
            )
            clock("motion")
        return rgb
