"""The sounds of the frozen lake: the bell that wakes the sky, the northern lights, as if light could be heard, and ice
that grows.

All keep to five notes, D E F# A B, so that they sound well together at any moment.
"""

import numpy as np
from air import TURN, breeze, ease, glass, hush, pitch, ring, space, sway, through, whole
from loop import RATE, put, times, write

SKY, LAKE = 40, 30
# The pad leans from one chord into the next, ten seconds each: D, B minor, A, and D over its third.
CHORDS = (
    'D2 0.7, A2 0.7, E3 0.5, F#3 0.42, A3 0.3, E4 0.12',
    'B1 0.65, F#2 0.65, D3 0.5, A3 0.34, B3 0.24, F#4 0.1',
    'A1 0.55, E2 0.75, B2 0.6, E3 0.45, F#3 0.34, B3 0.22, E4 0.1',
    'F#2 0.7, D3 0.7, E3 0.45, A3 0.3, B3 0.22, D4 0.16, A4 0.06',
)


def pad():
    """Slow chords on strings that are not quite in tune, breathing in and out as calmly as somebody asleep."""
    chance = np.random.default_rng(12)
    t = times(SKY)
    turn = np.zeros(len(t))
    for i, chord in enumerate(CHORDS):
        for note in chord.split(', '):
            name, much = note.split()
            f = pitch(name)
            # High notes lean into the next chord. Low ones make room first, or the two would growl at each other.
            lean = chance.uniform(1.4, 2.6) if f > 140 else -0.5
            away = np.abs((t - 10 * i - 5 + SKY / 2) % SKY - SKY / 2)
            swell = 0.5 + 0.5 * np.cos(np.pi * np.clip((away - 4 - lean / 2) / 2 + 0.5, 0, 1))
            for off in (-0.0019, 0.0002, 0.0017):
                g = whole(f * (1 + off), SKY)
                for k, share in ((1, 1), (2, 0.3), (3, 0.13), (4, 0.05)):
                    turn += float(much) * share * swell * np.sin(TURN * (g * k * t + chance.random()))
    turn *= 0.6 + 0.4 * (0.5 - 0.5 * np.cos(TURN * t / 5)) ** 1.2
    return turn / turn.std()


def glimmer(seed):
    """Far above every voice, soft tones of the same five notes, each a ray that comes and goes."""
    turn = np.zeros(len(times(SKY)))
    for i, name in enumerate('E7 F#7 A7 B7 D8 E8 F#8 A8 B8 D9'.split()):
        ray = np.maximum(0, sway(SKY, 0.05, 0.35, seed + i)) ** 1.4
        turn += 0.8**i * ray * hush(SKY, lambda f: np.exp(-(((f - pitch(name)) / 1.6) ** 2)), seed + 50 + i)
    return turn / turn.std()


def silk(seed):
    """The rustle that people say they hear on very still nights, like silk drawn over snow."""
    where, rub = sway(SKY, 0.03, 0.2, seed), sway(SKY, 3, 11, seed + 1)
    slow = np.maximum(0, 0.35 + sway(SKY, 0.04, 0.2, seed + 2))
    turn = breeze(SKY, lambda f, i: np.exp(-((np.log2(f / 5200) - 0.6 * where[i]) ** 2) / 0.4), seed + 3)
    return turn * slow**1.6 * (1 + 0.5 * rub)


def aurora():
    """Pad, glimmer and silk, and one bell a long way off, which the mountains give back twice."""
    f = pitch('B4')
    ways = (f, 1, 2.6), (1.0028 * f, 0.4, 2), (2.01 * f, 0.3, 1.1), (3.02 * f, 0.16, 0.5), (4.7 * f, 0.04, 0.2)
    bell = np.zeros(len(times(SKY)))
    for later, much in ((0, 1), (1.3, 0.3), (2.35, 0.15)):
        put(bell, ring(8, ways, soft=0.02), 13.6 + later, much)
    return pad() + space(0.065 * glimmer(7) + 0.3 * bell, 5, 1.3, dark=4500, late=0.06) + 0.04 * silk(3)


def bell():
    """One pull at the brass bell on its post. It swings, so its clapper strikes at each end of the way, softer each time,
    and the hills across the lake answer."""
    f = pitch('D6')
    ways = (f, 1, 1.3), (1.0031 * f, 0.5, 1.0), (0.5 * f, 0.12, 1.5), (2.003 * f, 0.5, 0.7), (3.01 * f, 0.36, 0.45)
    ways += (4.16 * f, 0.2, 0.25), (5.43 * f, 0.12, 0.14), (6.8 * f, 0.06, 0.08)
    near = np.zeros(len(times(9)))
    for i, much in enumerate((1, 0.55, 0.3, 0.15)):
        put(near, ring(6, ways, soft=0.0005), 0.05 + 0.403 * i, much)
    hills = through(near, lambda f: 1 / (1 + (f / 2000) ** 2))
    turn = near.copy()
    for later, much in ((1.3, 0.14), (2.35, 0.07)):
        put(turn, hills, later, much)
    # Only the first of it is kept. The circle is so long that nothing comes round to the beginning.
    t = times(3.6)
    return space(turn, 1.4, 0.14, dark=4000, late=0.05)[: len(t)] * np.clip((t[-1] - t) / 1.2, 0, 1) ** 1.5


def ping(chance, name):
    """A small crystal that has just found its shape, and is quiet again almost at once."""
    f = pitch(name) * chance.uniform(0.999, 1.001)
    return glass(chance, f, 0.22 * (3500 / f) ** 0.8 * chance.uniform(0.6, 1.6))


def creak(chance):
    """Ice that gives way to more ice: it sticks and slips, faster and then slower."""
    long = chance.uniform(0.35, 0.8)
    sound = np.zeros(round((long + 0.3) * RATE))
    body = chance.uniform(620, 1050)
    at = 0.0
    while at < long:
        p = at / long
        ways = (body * (1 + 0.25 * p), 1, 0.005), (2.3 * body, 0.6, 0.003), (4.1 * body, 0.2, 0.002)
        put(sound, ring(0.05, ways, soft=0.0004), at, np.sin(np.pi * p) ** 0.8 * chance.uniform(0.5, 1))
        at += 0.03 - 0.02 * np.sin(np.pi * p) + chance.uniform(0, 0.006)
    return sound


def song(high):
    """A lake that cracks far away. High tones run through ice faster than low ones, so they are here first."""
    t = times(0.5)
    begin = 0.05
    turns = high * begin**2 * (1 / begin - 1 / (begin + t))
    return np.sin(TURN * turns) * ease(t, 0.004, 0.05) * np.exp(-t / 0.11)


def crystals():
    """Crystals that shoot up in little runs, single ones between, frost that ticks, and the ice under all of it."""
    chance = np.random.default_rng(21)
    turn = np.zeros(len(times(LAKE)))
    names = 'A6 B6 D7 E7 F#7 A7 B7 D8 E8 F#8'.split()

    def loud(n):
        """The lowest and the highest are the softest."""
        return chance.uniform(0.3, 1) * min(1, 0.45 + 0.14 * n) * 0.92 ** max(0, n - 4)

    begin = 0.7
    while begin < LAKE - 1:
        n, at = int(chance.integers(0, 6)), begin
        for _ in range(chance.integers(3, 8)):
            put(turn, ping(chance, names[n]), at, loud(n))
            n = int(np.clip(n + chance.choice((-2, -1, 1, 2, 3)), 0, len(names) - 1))
            at += chance.uniform(0.07, 0.34)
        begin += chance.uniform(2.6, 4.6)
    for i in range(26):
        n = int(chance.integers(1, len(names)))
        put(turn, ping(chance, names[n]), (i + chance.random()) * LAKE / 26, 0.6 * loud(n))
    under = np.zeros(len(turn))
    for at in (5.2, 13.9, 22.4):
        put(under, creak(chance), at, 0.13)
    for at, high in ((9.7, 5200), (26.3, 4200)):
        put(under, song(high), at, 0.09)
    t = times(0.004)
    busy = np.maximum(0, 0.4 + sway(LAKE, 0.06, 0.5, 23)) ** 1.5
    for at in chance.uniform(0, LAKE, LAKE * 45):
        tick = np.sin(TURN * chance.uniform(6000, 11000) * t) * np.exp(-t / 0.0007)
        put(turn, tick, at, 0.08 * chance.random() ** 2 * busy[int(at * RATE)])
    return space(turn, 2.6, 0.55, dark=6000, late=0.03) + space(under, 2.6, 1.2, dark=2500, late=0.05)


if __name__ == '__main__':
    write('northern-lights', 'bell', bell(), rate='64k', once=True)
    write('northern-lights', 'aurora', aurora(), peak=0.45, rate='64k')
    write('northern-lights', 'crystals', crystals(), peak=0.45)
