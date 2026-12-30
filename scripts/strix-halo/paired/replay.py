# /// script
# requires-python = ">=3.11"
# dependencies = ["av==19.1.0", "websockets==15.0.1"]
# ///
"""Local, receive-only SparkLive paired viewer endpoint. Use one trusted input."""
import argparse
from contextlib import suppress
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import threading
import time

import av
from websockets.exceptions import ConnectionClosed
from websockets.sync.server import serve

ROUTE = "/ws/stream?paired=1"
FPS = 25
SAMPLES = 44100 // FPS
HEADER = struct.Struct("<BIBI")


def ffmpeg():
    binary = shutil.which("ffmpeg")
    if binary:
        return binary
    try:
        # Optional wheel for minimal Linux installations without a system FFmpeg.
        from imageio_ffmpeg import get_ffmpeg_exe
    except ImportError as err:
        raise FileNotFoundError("Install FFmpeg or use uv run --with imageio-ffmpeg") from err
    return get_ffmpeg_exe()


def transcode(source):
    # Normalize both tracks on the same time axis. Use a single local media
    # demuxer. No arbitrary URIs, playlists, external renderers or shell.
    pipe = source == "-"
    return [
        ffmpeg(), "-nostdin", "-v", "error", "-threads", "1",
        *(["-analyzeduration", "50000", "-probesize", "32768"] if pipe else []),
        "-protocol_whitelist", "pipe" if pipe else "file",
        "-copyts", "-start_at_zero", "-f", "matroska" if pipe else "mov",
        "-i", "pipe:0" if pipe else str(Path(source).resolve(strict=True)),
        "-map", "0:v:0", "-map", "0:a:0", "-filter_threads", "1",
        "-vf", "fps=25:start_time=0,scale=512:512:force_original_aspect_ratio=decrease:"
        "force_divisible_by=2,pad=512:512:(ow-iw)/2:(oh-ih)/2,setsar=1",
        "-c:v", "mjpeg", "-threads:v", "1", "-pix_fmt", "yuvj420p", "-q:v", "3",
        "-af", "aresample=44100:async=1:first_pts=0,asetnsamples=n=1764:p=1",
        "-c:a", "pcm_s16le", "-ar", "44100", "-ac", "1", "-shortest",
        "-flush_packets", "1", "-f", "nut", "pipe:1",
    ]


def paired(output):
    """Match by sample clock. Never send orphaned audio or silently shift a frame."""
    pending = {}
    seq = 0
    with av.open(output, format="nut", options={"analyzeduration": "1", "probesize": "2048"}) as container:
        for packet in container.demux():
            if not packet.size:
                continue
            tick = packet.pts * packet.time_base * FPS
            if tick.denominator != 1 or not seq <= tick < seq + FPS:
                raise ValueError("Unexpected media timestamp")
            part = pending.setdefault(int(tick), {})
            kind = packet.stream.type
            if kind in part:
                raise ValueError("Duplicate media timestamp")
            part[kind] = bytes(packet)
            while len(pending.get(seq, {})) == 2:
                frame = pending.pop(seq)
                pcm, jpeg = frame["audio"], frame["video"]
                if len(pcm) != SAMPLES * 2 or not jpeg.startswith(b"\xff\xd8") or not jpeg.endswith(b"\xff\xd9"):
                    raise ValueError("Malformed media pair")
                # This is an activity estimate. A recorded source has no model state.
                active = any(abs(s[0]) > 327 for s in struct.iter_unpack("<h", pcm))
                seq += 1
                yield HEADER.pack(3, seq & 0xffffffff, active, len(pcm)) + pcm + jpeg
    if not seq or len(pending) > 1:
        raise ValueError("Missing media pairs")


def stop_on_close(ws, child):
    # A live input may be stalled in an OS pipe when the viewer disconnects.
    with suppress(ConnectionClosed):
        ws.recv()
        ws.close(1008, "Receive-only viewer")
    if child.poll() is None:
        child.kill()


def replay(ws, source, stdin):
    with subprocess.Popen(transcode(source), stdin=stdin, stdout=subprocess.PIPE) as child:
        threading.Thread(target=stop_on_close, args=(ws, child), daemon=True).start()
        try:
            deadline = time.monotonic()
            for packet in paired(child.stdout):
                now = time.monotonic()
                # Avoid bursts when input pauses or the computer sleeps.
                deadline = max(deadline, now - 0.005)
                time.sleep(max(0, deadline - now))
                ws.send(packet)
                deadline += 1 / FPS
            if child.wait(timeout=3):
                raise ValueError("Transcoder exited unsuccessfully")
        finally:
            if child.poll() is None:
                child.kill()


def gateway(source, port=8790, stdin=None):
    live = source == "-"
    viewer = threading.Lock()

    def guard(ws, req):
        if (req.headers.get_all("Host") != [f"127.0.0.1:{ws.local_address[1]}"]
                or "Origin" in req.headers or req.path != ROUTE):
            return ws.respond(403, "Native loopback paired viewer only\n")

    def handle(ws):
        if not viewer.acquire(blocking=False):
            ws.close(1013, "One viewer per source")
            return
        try:
            replay(ws, source, stdin if live else subprocess.DEVNULL)
        except ConnectionClosed:
            pass
        except (ValueError, OSError, subprocess.SubprocessError):
            ws.close(1011, "Unable to decode media")
        finally:
            if live:
                server.shutdown()
            else:
                viewer.release()

    server = serve(handle, "127.0.0.1", port, process_request=guard, origins=[None],
                   compression=None, max_size=64, max_queue=1, close_timeout=2)
    return server


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", help="Local MP4 with audio or - for WebM/Matroska on stdin")
    parser.add_argument("--port", type=int, default=8790)
    opts = parser.parse_args()
    if opts.source != "-" and not Path(opts.source).is_file():
        parser.error("Choose an existing local MP4")
    try:
        ffmpeg()
    except FileNotFoundError as exc:
        parser.error(str(exc))
    with gateway(opts.source, opts.port) as server:
        print(f"ws://127.0.0.1:{server.socket.getsockname()[1]}{ROUTE}", file=sys.stderr, flush=True)
        with suppress(KeyboardInterrupt):
            server.serve_forever()
