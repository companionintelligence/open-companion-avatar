"""Opt-in local Kokoro 0.9.4 worker for calls on ROCm. No model downloads."""
import hashlib
import os
from pathlib import Path


# hexgrad/Kokoro-82M @ f3ff3571791e39611d31c381e3a41a3af07b4987
def _asset(root, name, expected):
    path = root / name
    with path.open("rb") as src:
        if hashlib.file_digest(src, "sha256").hexdigest() != expected:
            raise ValueError(f"Unexpected Kokoro snapshot for {name}")
    return str(path)


def _variable_length_norms(model, torch):
    # MIOpen otherwise compiles InstanceNorm for each new utterance length.
    # For N,C,T with no running statistics, both operations normalize over T
    # with biased variance. Apply the original per-channel affine afterwards.
    class VoiceNorm(torch.nn.Module):
        def __init__(self, norm):
            super().__init__()
            self.register_buffer("gain", norm.weight.detach()[None, :, None])
            self.register_buffer("bias", norm.bias.detach()[None, :, None])
            self.eps = norm.eps

        def forward(self, x):
            y = torch.nn.functional.layer_norm(x, (x.shape[-1],), eps=self.eps)
            return y * self.gain + self.bias

    for parent in list(model.modules()):
        for name, layer in parent.named_children():
            if isinstance(layer, torch.nn.InstanceNorm1d) and layer.affine and not layer.track_running_stats:
                setattr(parent, name, VoiceNorm(layer))


def load(directory, vocab):
    root = Path(directory)
    if not root.is_absolute():
        raise ValueError("Expected an absolute Kokoro snapshot directory")
    config = _asset(root, "config.json", "5abb01e2403b072bf03d04fde160443e209d7a0dad49a423be15196b9b43c17f")
    weights = _asset(root, "kokoro-v1_0.pth", "496dba118d1a58f5f3db2efc88dbdc216e0483fc89fe6e47ee1f2c53f18ad1e4")

    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
    import torch
    from kokoro import KModel
    if not torch.version.hip or not torch.cuda.is_available():
        raise RuntimeError("CALL_KOKORO_ROCM requires a visible AMD GPU and ROCm PyTorch")
    torch.set_num_threads(4)
    torch.backends.cuda.enable_flash_sdp(False)
    torch.backends.cuda.enable_mem_efficient_sdp(False)
    model = KModel(repo_id="hexgrad/Kokoro-82M", config=config, model=weights)
    if {**model.vocab, "$": 0} != vocab:
        raise ValueError("Kokoro tokenizer and local weights disagree")
    _variable_length_norms(model, torch)
    model.eval().to("cuda")

    @torch.inference_mode()
    def predict(ids, style, rate):
        audio, durations = model.forward_with_tokens(
            torch.from_numpy(ids).to(model.device), torch.from_numpy(style).to(model.device), rate)
        return audio.cpu().numpy(), durations.cpu().numpy()

    return predict
