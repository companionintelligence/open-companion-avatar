FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 AS base
ENV OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 HOME=/tmp
WORKDIR /worker
COPY ops/avatar-studio-worker/requirements.txt .
RUN python -m pip install --no-cache-dir --only-binary=:all: -r requirements.txt
COPY --chown=10001:10001 scripts/gsplat/convert.py scripts/gsplat/studio_head.py scripts/gsplat/studio_worker.py ./
USER 10001:10001
ENTRYPOINT ["python", "-IB", "/worker/studio_worker.py"]
CMD ["work", "/queue"]

FROM base AS cpu-test
COPY --chown=10001:10001 scripts/gsplat/test_convert.py scripts/gsplat/test_studio_worker.py ./
ENTRYPOINT ["python", "-IB", "-m", "unittest", "discover", "-s", "/worker", "-p", "test_studio_worker.py", "-v"]

FROM base AS cuda
USER 0
COPY ops/avatar-studio-worker/requirements-cuda.txt .
RUN python -m pip install --no-cache-dir --only-binary=:all: -r requirements-cuda.txt && python -m pip check
ENV CUDA_PATH=/usr/local/lib/python3.12/site-packages/nvidia/cuda_runtime \
    LD_LIBRARY_PATH=/usr/local/lib/python3.12/site-packages/nvidia/cuda_nvrtc/lib:/usr/local/lib/python3.12/site-packages/nvidia/cuda_runtime/lib \
    CUPY_CACHE_DIR=/tmp/compiled CUPY_GPU_MEMORY_LIMIT=134217728
USER 10001:10001
CMD ["work", "/queue", "--backend", "cuda"]

FROM cuda AS cuda-test
COPY --chown=10001:10001 scripts/gsplat/test_convert.py scripts/gsplat/test_studio_worker.py ./
ENV CI_STUDIO_VERIFY_CUDA=1
ENTRYPOINT ["python", "-IB", "-m", "unittest", "discover", "-s", "/worker", "-p", "test_studio_worker.py", "-v"]

FROM base AS cpu
