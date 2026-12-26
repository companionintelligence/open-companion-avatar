"""More to make sounds with, for wide places: air that moves, things that ring, and the space around them.

Like everything in `loop.py` it goes round: the end of what these give back runs into its beginning.
"""

import numpy as np
from loop import RATE, noise, times

TURN = 2 * np.pi


def pitch(name):
    """The hertz of a note such as A4, F#3 or Eb5."""
    step = 'C D EF G A B'.index(name[0]) + name.count('#') - name.count('b')
    return 440 * 2 ** ((step + 12 * int(name[-1]) - 57) / 12)


def whole(f, long):
    """The pitch nearest to `f` that goes round a whole number of times in the loop."""
    return np.round(f * long) / long


def ease(t, rise=0.002, fall=0.01):
    """Out of silence and back into it, in so many seconds, so that nothing clicks."""
    return np.minimum(1, t / rise) * np.minimum(1, (t[-1] - t) / fall)


def band(low, high, tilt=0.5):
    """Noise between two frequencies, with soft edges, and less of it the higher it is."""

    def shape(f):
        f = np.maximum(f, 1)
        return f**-tilt / (1 + (low / f) ** 6) / (1 + (f / high) ** 6)

    return shape


def breath(note, width, low, high, tilt=0.5):
    """Noise in a band, but only close to the overtones of a note, `width` hertz or so: breath that has a pitch."""

    def shape(f):
        beside = (f / note - np.round(f / note)) * note
        return band(low, high, tilt)(f) * np.exp(-((beside / width) ** 2))

    return shape


def hush(long, shape, seed):
    """Noise as in `noise`, but as strong as any other: its mean strength is 1, and not its highest peak."""
    wave = noise(long, shape, seed)
    return wave / wave.std()


def sway(long, slow, fast, seed):
    """A curve that wanders round 0 and seldom leaves -1 to 1, in waves of `slow` to `fast` hertz."""
    return hush(long, lambda f: (f >= slow) * (f <= fast), seed) / 2


def moments(chance, long, often, busy):
    """Irregular moments, about `often` a second, that come in flurries: more of them where the curve `busy` is high."""
    at = chance.uniform(0, long, round(often * long * busy.max() / busy.mean()))
    return at[busy.max() * chance.random(len(at)) < busy[(at * RATE).astype(int)]]


def breeze(long, shape, seed, size=4096):
    """Noise whose colour changes as it goes: `shape(f, i)` gives the strength at each frequency, `i` samples in."""
    count = round(long * RATE)
    steps = round(4 * count / size)
    window = np.hanning(size + 1)[:-1]
    f = np.maximum(np.fft.rfftfreq(size, 1 / RATE), 1)
    chance = np.random.default_rng(seed)
    wave, weight = np.zeros(count), np.zeros(count)
    for i in (np.arange(steps) * count) // steps:
        where = (np.arange(size) + i - size // 2) % count
        wave[where] += window * np.fft.irfft(np.exp(1j * TURN * chance.random(len(f))) * shape(f, i), size)
        weight[where] += window**2
    wave /= np.sqrt(weight)
    return wave / wave.std()


def through(turn, shape):
    """A sound behind a filter: `shape` says how much of it comes through at each frequency."""
    f = np.maximum(np.fft.rfftfreq(len(turn), 1 / RATE), 1)
    return np.fft.irfft(np.fft.rfft(turn) * shape(f), len(turn))


def ring(seconds, partials, soft=0.0008):
    """Something struck: (hertz, strength, seconds it rings) for each way it rings, and how softly it begins."""
    t = times(seconds)
    sound = sum(much * np.sin(TURN * f * t) * np.exp(-t / fade) for f, much, fade in partials)
    return sound * (1 - np.exp(-t / soft)) * np.minimum(1, (seconds - t) / 0.01)


def glass(chance, f, long):
    """A small piece of glass or ice that is touched: a tick, and a clear tone that is there for about `long` seconds.

    Only its lowest tone is `f`. The others lie where its shape puts them, so that it is no bell and no whistle.
    """
    ways = [(f, 1, long), (1.003 * f, 0.5, 0.8 * long)]
    ways += [(chance.uniform(1.6, 2.7) * f, 1.1, 0.45 * long), (chance.uniform(2.9, 4.4) * f, 0.8, 0.22 * long)]
    sound = ring(4 * long + 0.05, [way for way in ways if way[0] < 16000], soft=0.0003)
    t = times(0.012)
    sound[: len(t)] += 0.6 * hush(0.012, band(3000, 13000, 0), int(chance.integers(1 << 30))) * np.exp(-t / 0.0012)
    return sound


def space(turn, seconds, wet, dark=2500, late=0.02, seed=5):
    """A sound in a place that echoes it for `seconds`, high tones above `dark` hertz for a shorter time.

    The echo begins `late` seconds after the sound, and is `wet` times as strong.
    """
    t = times(1.3 * seconds)
    walls = np.zeros(len(t))
    for i, f in enumerate(125 * 2.0 ** np.arange(7)):
        fade = seconds / (1 + (f / dark) ** 1.2)
        walls += f**0.4 * hush(len(t) / RATE, band(0.72 * f, 1.4 * f, 0), seed + i) * np.exp(-6.9 * t / fade)
    walls *= ease(t, 0.015, 0.05)
    round_it = np.zeros(len(turn))
    np.add.at(round_it, (np.arange(len(t)) + round(late * RATE)) % len(turn), walls / np.sqrt((walls**2).sum()))
    return turn + wet * np.fft.irfft(np.fft.rfft(turn) * np.fft.rfft(round_it), len(turn))
