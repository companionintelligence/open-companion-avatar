"""The sounds of the old gate: two fires in iron bowls, and what comes through the gate once it is open."""

import numpy as np
from air import TURN, band, breeze, ease, hush, moments, ring, space, sway, whole
from loop import RATE, put, times, write

LONG = 36


def crack(chance, size):
    """Dry wood that splits: a push of air, and the hiss of fibres that tear. A big one is longer and lower."""
    t = times(0.09)
    low = 500 * (0.35 / (size + 0.12)) ** 0.5 * chance.lognormal(0, 0.35)
    high = 9000 * chance.lognormal(0, 0.3)
    fade = 0.004 * (0.4 + 1.6 * size**0.5) * chance.lognormal(0, 0.45)
    torn = hush(0.09, band(low, high, 0.45), int(chance.integers(1 << 30))) * np.exp(-t / fade)
    push = chance.choice((-1.5, 1.5)) * (np.exp(-t / (0.35 * fade)) - np.exp(-t / 0.00008))
    sound = (torn + push) * ease(t, 0.0001)
    return sound / np.abs(sound).max()


def crackle(seed, often):
    """Cracks at irregular moments, about `often` a second, that come in flurries: many small ones, a few loud ones."""
    chance = np.random.default_rng(seed)
    turn = np.zeros(round(LONG * RATE))
    for at in moments(chance, LONG, often, np.exp(1.1 * sway(LONG, 0.05, 1.2, seed + 1))):
        size = min(0.48, 0.04 / chance.random() ** 0.55)
        put(turn, crack(chance, size), at, size)
        # What flies off a big one cracks as it goes.
        if size > 0.3:
            for late in chance.exponential(0.1, chance.integers(2, 7)):
                put(turn, crack(chance, 0.05), at + 0.015 + late, 0.3 * size * chance.uniform(0.2, 1))
    return turn


def roar(seed):
    """The flames themselves: air pulled in from below, and tongues that lap and tear off."""
    wide = sway(LONG, 0.06, 0.7, seed)
    draught = breeze(LONG, lambda f, i: band(80, 220 * 2 ** (0.6 * wide[i]), 0.5)(f), seed + 1)
    lap = np.maximum(0, 0.5 + sway(LONG, 2, 8, seed + 2)) ** 1.4
    tongues = hush(LONG, band(130, 700, 0.5), seed + 3) * lap
    hiss = hush(LONG, band(260, 9000, 0.7), seed + 4) * (0.8 + 0.4 * lap)
    return np.exp(0.4 * wide) * (0.018 * draught + 0.013 * tongues + 0.0065 * hiss)


def settle():
    """A log that has burnt through: it creaks, drops onto the others in the iron bowl, and the fire flares up."""
    chance = np.random.default_rng(7)
    sound = np.zeros(round(6 * RATE))
    for k in range(8):
        put(sound, crack(chance, 0.12), 0.05 + 0.26 * (k / 8) ** 0.7, 0.07 + 0.012 * k)
    wood = ring(0.4, [(84, 1, 0.07), (131, 0.7, 0.05), (222, 0.5, 0.03), (410, 0.25, 0.018)], soft=0.002)
    iron = ring(1.2, [(291, 0.5, 0.22), (655, 0.35, 0.17), (1130, 0.2, 0.1), (1790, 0.1, 0.06)], soft=0.0015)
    for at, much in ((0.36, 1), (0.53, 0.4), (0.61, 0.17)):
        put(sound, wood, at, 0.2 * much)
        put(sound, iron, at, 0.045 * much)
        put(sound, crack(chance, 0.5), at, 0.2 * much)
    for late in chance.exponential(0.55, 70):
        if late < 4:
            put(sound, crack(chance, 0.06), 0.4 + late, 0.13 * chance.random() ** 1.5 + 0.02)
    t = np.maximum(0, times(6) - 0.4)
    flare = (t / 0.45) * np.exp(1 - t / 0.45) + 0.5 * (t / 1.3) * np.exp(1 - t / 1.3)
    sound += flare * (0.017 * hush(6, band(120, 900, 0.6), 71) + 0.006 * hush(6, band(1500, 9000, 0.6), 72))
    return sound * np.minimum(1, (6 - times(6)) / 0.5)


def fire():
    """Two bowls, one nearer than the other, among stones that send a little of it back."""
    near = crackle(31, 19)
    put(near, settle(), 22.3)
    near = roar(20) + space(near, 0.5, 0.16, late=0.011)
    far = 0.7 * roar(40) + 0.45 * space(crackle(51, 15), 0.5, 0.3, late=0.017)
    # The loudest cracks are pressed down a little, so that none of them makes anybody jump.
    return np.tanh(2.4 * (near + far))


# How long the gate's sound is, and the note its stones hum. All the rest are overtones of that note.
OPEN, STONE = 32, 55


def wind(seed):
    """A warm wind that never stops and never howls. Where it is strongest it carries sand over the crest of a dune."""
    gust, wander = np.tanh(1.6 * sway(OPEN, 0.06, 0.2, seed)), sway(OPEN, 0.05, 0.4, seed + 1)

    def colour(f, i):
        # Most of it lies below a voice, and the sand above one, so that it can be talked over.
        low = f**-0.5 / (1 + (75 / f) ** 5) / (1 + (f / (230 * 2 ** (0.35 * gust[i]))) ** 2.1)
        # What it blows through is wide, so this is a breath and not a note.
        middle = 0.017 * np.exp(-((np.log2(f / 430) - 0.45 * wander[i]) ** 2) / 0.25)
        sand = 0.0026 * band(3300, 8500, 0)(f) * np.exp(1.1 * gust[i])
        return low + (middle + sand) * np.exp(0.3 * gust[i])

    return np.exp(0.22 * gust) * breeze(OPEN, colour, seed + 2)


def held(parts):
    """Overtones of the stone's note, each louder and softer in its own time: (which one, how much)."""
    t = times(OPEN)
    sound = np.zeros(len(t))
    for i, (k, much) in enumerate(parts):
        swell = 1 + 0.35 * np.sin(TURN * (i % 4 + 1) * t / OPEN + 2.1 * i)
        # Two of each, so little apart that they take ten seconds and more to drift through each other.
        other = whole(STONE * k + 0.09, OPEN)
        sound += much * swell * (np.sin(TURN * STONE * k * t + i) + 0.5 * np.sin(TURN * other * t))
    return sound / sound.std()


def glasses(seed):
    """Glass that rings by itself, now here, now there. The next one is never beside the last, so that it is no tune."""
    chance = np.random.default_rng(seed)
    turn = np.zeros(round(OPEN * RATE))
    overtones, last, at = (32, 36, 40, 48, 54, 64, 72, 80), 0, 0.9
    while at < OPEN - 0.5:
        last = int(chance.choice([n for n in range(len(overtones)) if abs(n - last) > 1]))
        f, long = STONE * overtones[last], chance.uniform(5, 8)
        t = times(long)
        tone = np.sin(TURN * f * t) + 0.5 * np.sin(TURN * (f + 0.6) * t + 1) + 0.45 * np.sin(TURN * f / 2 * t)
        tone += 0.13 * np.sin(TURN * 2.32 * f * t) * np.exp(-t / 0.8)
        fade = (1 - np.exp(-t / 0.16)) ** 2 * np.exp(-t / (0.24 * long)) * np.minimum(1, (long - t) / 1.5)
        put(turn, tone * fade, at, chance.uniform(0.5, 1) * (32 / overtones[last]) ** 0.6)
        at += chance.uniform(1.7, 3.5)
    turn = space(turn, 3.5, 0.9, dark=5000)
    return turn / turn.std()


def gate():
    """What comes through the gate: the wind of a warm afternoon, stones that hum with it, and far glass."""
    parts = (1, 0.4), (2, 1), (3, 0.5), (4, 0.42), (5, 0.42), (6, 0.18), (8, 0.08), (9, 0.05), (10, 0.08)
    return wind(81) + 0.8 * held(parts) + 0.2 * glasses(4)


if __name__ == '__main__':
    write('old-gate', 'fire', fire(), peak=0.6)
    write('old-gate', 'gate', gate(), peak=0.5)
