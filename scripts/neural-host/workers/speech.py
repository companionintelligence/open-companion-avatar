"""Speech in on stdin, pictures out on stdout, for one portrait worker.

Each request is a JSON line, {"op": "speech", "id", "rate": 24000, "samples"}, then PCM16 mono.
{"op": "stop", "id"} drops a turn, and a new turn replaces the one before it. Each answer is a JSON
line with "bytes", then that many bytes. Nothing here opens a network port.
"""
import json
import math
import os
import re
import sys
import threading

MAX_SECONDS = 30
FPS = 25


class Turn:
    def __init__(self, key, samples):
        self.key = key
        self.samples = samples
        self.frames = math.ceil(len(samples) / 640)
        self.stopped = False


class Wire:
    """Create it before importing a model. Libraries print to stdout, which carries pictures."""

    def __init__(self):
        self.out = os.fdopen(os.dup(1), "wb", buffering=0)
        os.dup2(2, 1)
        self.changed = threading.Condition()
        self.waiting = self.active = None
        self.closed = False

    def send(self, op, payload=b"", **fields):
        header = json.dumps({"op": op, "bytes": len(payload), **fields}, separators=(",", ":"))
        data = memoryview(header.encode() + b"\n" + payload)
        while data:
            data = data[self.out.write(data):]

    def ready(self, side, still):
        """The still is the resting portrait, shown between lines."""
        self.send("ready", still, side=side)
        threading.Thread(target=self._read, daemon=True).start()

    def turns(self):
        while True:
            with self.changed:
                self.changed.wait_for(lambda: self.closed or self.waiting)
                if self.closed:
                    return
                self.active, self.waiting = self.waiting, None
            yield self.active
            if not self.active.stopped:
                self.send("done", id=self.active.key)

    def frame(self, turn, index, picture):
        if not turn.stopped:
            self.send("frame", picture, id=turn.key, index=index)

    def _replace(self, turn):
        with self.changed:
            for old in (self.active, self.waiting):
                if old:
                    old.stopped = True
            self.waiting = turn
            self.changed.notify_all()

    def _stop(self, key):
        with self.changed:
            for turn in (self.active, self.waiting):
                if turn and turn.key == key:
                    turn.stopped = True
            if self.waiting and self.waiting.stopped:
                self.waiting = None

    def _read(self):
        import numpy as np
        import soxr

        source = sys.stdin.buffer
        try:
            while line := source.readline(513):
                request = json.loads(line)
                key = request["id"]
                if not isinstance(key, str) or not re.fullmatch(r"[\w-]{1,64}", key):
                    raise ValueError("bad id")
                if request["op"] == "stop":
                    self._stop(key)
                    continue
                rate, count = request["rate"], request["samples"]
                if request["op"] != "speech" or rate not in (16000, 24000, 48000):
                    raise ValueError("bad request")
                if type(count) is not int or not 1 <= count <= rate * MAX_SECONDS:
                    raise ValueError("bad length")
                pcm = source.read(2 * count)
                if len(pcm) != 2 * count:
                    break
                wave = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
                self._replace(Turn(key, soxr.resample(wave, rate, 16000)))
        except (ValueError, KeyError) as error:
            print("Rejected input:", error, file=sys.stderr)
        finally:
            with self.changed:
                self.closed = True
                for turn in (self.active, self.waiting):
                    if turn:
                        turn.stopped = True
                self.changed.notify_all()
