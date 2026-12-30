"""Overlap trusted FlashHead Lite checkpoint reads with Python and HIP initialization."""

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import slabs


def prepare(root):
    base = Path(root) / "SoulX-FlashHead-1_3B"

    def checkpoint(component):
        return base / component / "diffusion_pytorch_model.safetensors"

    executor = ThreadPoolExecutor(max_workers=2)
    dit = executor.submit(slabs.stage, checkpoint("Model_Lite"), 2)
    vae = executor.submit(slabs.stage, checkpoint("VAE_LTX"), 1)
    executor.shutdown(wait=False)
    return dit, vae


def rename_vae(state, rules):
    """Apply the pinned LTX conversion once to each key and reject ambiguous mappings."""
    converted = {}
    for key, value in state.items():
        for pattern, replacement in rules.items():
            key = key.replace(pattern, replacement)
        if key in converted:
            raise ValueError("Duplicate key after VAE conversion")
        converted[key] = value
    return converted


def load_vae(folder, pending, device="cuda"):
    import torch
    from flash_head.ltx_video.ltx_vae import LtxVAE
    from flash_head.ltx_video.models.autoencoders.causal_video_autoencoder import (
        CausalVideoAutoencoder,
    )
    from flash_head.ltx_video.utils.diffusers_config_mapping import (
        VAE_KEYS_RENAME_DICT,
        diffusers_and_ours_config_mapping,
        make_hashable_key,
    )

    if (folder / "autoencoder.pth").exists():
        raise ValueError("Use the safetensors directory only")
    config = diffusers_and_ours_config_mapping[
        make_hashable_key(json.loads((folder / "config.json").read_text()))
    ]
    with torch.device("meta"):
        model = CausalVideoAutoencoder.from_config(config)
    model = model.to(dtype=torch.bfloat16).to_empty(device=device)
    state = rename_vae(slabs.load(pending.result()), VAE_KEYS_RENAME_DICT)
    model.load_state_dict(state, strict=True)

    class LocalLTX(LtxVAE):
        def __init__(self):
            self.model = model.eval().requires_grad_(False).to(device=device, dtype=torch.bfloat16)

    return LocalLTX()
