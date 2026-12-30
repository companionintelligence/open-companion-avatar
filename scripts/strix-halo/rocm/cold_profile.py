"""Opt-in fresh-process measurements for render.py. Uses only the standard library."""

import os
import subprocess
import sys
import time

_START = "_HALO_RENDER_LAUNCH_NS"
_LIMIT_NS = 2_000_000_000


def clock_ns():
    # The OS clock shares a time base across processes, including older macOS Python.
    return time.clock_gettime_ns(time.CLOCK_MONOTONIC)


class ColdProfile:
    def __init__(self, launch_ns):
        self.launch_ns = self.previous_ns = launch_ns
        self.stages = {}

    @classmethod
    def launch(cls):
        """Start the clock in the lightweight parent, before Python loads the renderer."""
        launch = os.environ.pop(_START, None)
        if launch is None:
            env = os.environ.copy()
            args = sys.orig_argv[1:] if hasattr(sys, "orig_argv") else sys.argv
            command = [sys.executable, *args]
            env[_START] = str(clock_ns())
            child = subprocess.run(command, env=env, check=False)
            raise SystemExit(child.returncode)
        profile = cls(int(launch))
        profile.mark("python")
        return profile

    def mark(self, stage):
        now = clock_ns()
        if now < self.previous_ns or stage in self.stages or "rgb" in self.stages:
            raise ValueError("Invalid cold-start stage or timestamp")
        self.stages[stage] = (now - self.previous_ns) / 1e6
        self.previous_ns = now

    def report(self, side, block, reference_cache_hit):
        if "rgb" not in self.stages:
            raise ValueError("No generated RGB block measured")
        elapsed = self.previous_ns - self.launch_ns
        return {
            "scope": "fresh_renderer_process",
            "host_cache": "uncontrolled",
            "reference_cache_hit": reference_cache_hit,
            "side": side,
            "block": block,
            "stages_ms": self.stages,
            "launch_to_rgb_ms": elapsed / 1e6,
            "limit_ms": _LIMIT_NS // 1_000_000,
            "uncached_512_pass": side == 512 and not reference_cache_hit and elapsed < _LIMIT_NS,
        }
