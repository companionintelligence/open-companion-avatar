"""Linux-only, isolated cold gate for the staged ROCm 512 Q8 bundle."""

import os
import re
import shutil
import subprocess
from pathlib import Path

from disk_cold import evict
from prefetch import CK, private_libraries


def mapped(pid):
    files = set()
    for row in Path(f"/proc/{pid}/maps").read_text().splitlines():
        fields = row.split(maxsplit=5)
        if len(fields) == 6 and fields[5].startswith("/"):
            path = Path(fields[5])
            if ".so" in path.name and not path.name.endswith(".hsaco"):
                files.add(path)
    return files


def dependency(path):
    return str(path).startswith("/opt/rocm") or "/torch/lib/" in str(path)


def copy(source, target):
    if not source.is_file() or target.exists():
        raise ValueError(f"Unexpected source or target {source.name}")
    subprocess.run(["cp", "-L", "--reflink=auto", "--", source, target], check=True)
    target.chmod(0o700 if target.name == "halo-staged" else 0o600)
    if target.samefile(source) or target.stat().st_nlink != 1:
        raise ValueError("Private copies required")
    return target


def aliases(source):
    # The loader can request a SONAME or one of a wheel's alternate symlinks.
    elf = subprocess.check_output(["readelf", "-d", source], text=True)
    names = set(re.findall(r"\(SONAME\).*?\[(lib[^/\]]+)\]", elf))
    for link in source.parent.glob(source.name.split(".so")[0] + ".so*"):
        if link.is_symlink() and link.exists() and link.samefile(source):
            names.add(link.name)
    return names - {source.name}


def private_kernels(root):
    """Direct discovery and timed processes to new scratch-only kernel caches."""
    cache, config = root / "cache", root / "config"
    for folder in (cache, config, cache / "miopen", config / "miopen"):
        folder.mkdir(mode=0o700)
    return {
        "XDG_CACHE_HOME": str(cache),
        "XDG_CONFIG_HOME": str(config),
        "MIOPEN_CUSTOM_CACHE_DIR": str(cache / "miopen"),
        "MIOPEN_USER_DB_PATH": str(config / "miopen"),
    }


def kernel_files(root):
    """Only count precompiled artifacts beneath this run's isolated cache."""
    cache = root / "cache"

    def check_directory(folder):
        stat = folder.lstat()
        if (
            not folder.is_dir()
            or folder.resolve() != folder
            or stat.st_uid != os.geteuid()
            or stat.st_mode & 0o077
        ):
            raise ValueError("Unsafe compiler cache directory")

    check_directory(root)
    check_directory(cache)
    paths = []
    total = 0
    for path in cache.rglob("*"):
        if path.is_symlink() or cache not in path.resolve().parents:
            raise ValueError("Non-private compiler cache entry")
        if path.is_dir():
            check_directory(path)
            continue
        stat = path.stat()
        if (
            not path.is_file()
            or stat.st_nlink != 1
            or stat.st_uid != os.geteuid()
            or stat.st_mode & 0o077
        ):
            raise ValueError("Unsafe compiler cache file")
        if stat.st_size:
            total += stat.st_size
            paths.append(path)
            if len(paths) > 256 or total > (256 << 20):
                raise ValueError("Compiler cache exceeds budget")
    if not any(
        p.parent == cache / "comgr" and p.name.startswith("llvmcache-") for p in paths
    ):
        raise ValueError("Missing compiled kernels")
    return sorted(paths)


class ColdBundle:
    """Only ever evict files copied into a fresh private directory for this run."""

    def __init__(self, root, binary, model, observed):
        libs = sorted(x for x in observed if dependency(x))
        names = {x.name for x in libs}
        if (
            len(libs) != len(names)
            or not {CK, "libtorch_cpu.so", "libtorch_hip.so"} <= names
        ):
            raise ValueError("Expected unambiguous ROCm, CK and LibTorch mappings")
        sources = [
            model / (name + suffix)
            for name in ("encoder", "audio", "dit", "decoder")
            for suffix in (".q8", ".pt", ".tsv")
        ] + [model / "portrait.rgb"]
        engine, plan = (
            binary.with_name("halo-engine.so"),
            binary.with_name("prefetch.tsv"),
        )
        size = sum(x.stat().st_size for x in [*libs, *sources, binary, engine, plan])
        if size > 12 << 30 or shutil.disk_usage(root).free < size + (10 << 30):
            raise RuntimeError("Private cold bundle exceeds disk budget")
        lib = root / "lib"
        self.model = root / "profile"
        lib.mkdir(mode=0o700)
        self.model.mkdir(mode=0o700)
        self.files = [copy(x, self.model / x.name) for x in sources]
        self.binary = copy(binary, root / binary.name)
        self.engine = copy(engine, root / engine.name)
        self.files.extend([self.binary, self.engine, copy(plan, root / plan.name)])
        for source in libs:
            copy(source, lib / source.name)
            for alias in aliases(source):
                (lib / alias).symlink_to(source.name)
        # The driver's kernel databases are outside this gate.
        for name in ("hipblaslt", "rocblas", "rocfft", "hip", "rocm"):
            source = Path("/opt/rocm/lib") / name
            if source.is_dir():
                (lib / name).symlink_to(source)
        self.libs = set(private_libraries(lib))
        if {x.name for x in self.libs} != names:
            raise ValueError("Library discovery and copies differ")
        self.files.extend(self.libs)
        self.env = dict(
            os.environ,
            HALO_STAGED="1",
            HALO_PREFETCH="1",
            HALO_CK_LIBRARY=str(lib / CK),
            LD_LIBRARY_PATH=f"{lib}:/opt/rocm/lib",
        )

    def prepare(self):
        return evict(self.files)

    def verify(self, paths):
        names = {x.name for x in self.libs}
        if (
            not self.libs <= paths
            or self.engine not in paths
            or any(
                (x.name in names or dependency(x)) and x not in self.libs for x in paths
            )
        ):
            raise RuntimeError(
                "Missing, duplicate or non-private ROCm/LibTorch mapping"
            )
        return {"verified_libraries": len(self.libs)}
