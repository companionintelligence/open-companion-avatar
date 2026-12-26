"""The sounds of the star deck: the ship while it is on its way, and the shield round it.

The engine hums on D and the shield on A and E, so the two together are a stack of fifths.
"""

import numpy as np
from air import TURN, band, breath, breeze, glass, hush, pitch, space, sway, whole
from loop import RATE, put, times, write

FLIGHT, SHELL = 30, 28


def tone(long, f, partials, seed, apart=0.0012):
    """A held note of two generators that are not quite in step: how strong each overtone is, from the first on."""
    t, chance = times(long), np.random.default_rng(seed)
    sound = np.zeros(len(t))
    for off, loud in ((-apart, 1), (apart, 0.45)):
        for k, much in enumerate(partials, 1):
            sound += loud * much * np.sin(TURN * (whole(f * k * (1 + off), long) * t + chance.random()))
    return sound / sound.std()


def jump():
    """An engine that is felt more than heard, and air that rushes past the hull without any hurry."""
    t = times(FLIGHT)
    # Its slow pulse: thirteen to a turn of the loop, never quite as deep as the one before.
    pulse = 1 + 0.12 * np.sin(TURN * 13 * t / FLIGHT) * (1 + 0.5 * sway(FLIGHT, 0.05, 0.2, 3))
    hum = tone(FLIGHT, pitch('D1'), (0.4, 1, 0.7, 0.6, 0.4, 0.35, 0.25, 0.25, 0.16, 0.13, 0.09, 0.09), 1)
    deep = hush(FLIGHT, band(60, 180, 0.4), 2)
    rush, drift = np.tanh(1.5 * sway(FLIGHT, 0.06, 0.16, 5)), sway(FLIGHT, 0.04, 0.3, 6)

    def colour(f, i):
        far = 360 * 2 ** (0.4 * rush[i] + 0.2 * drift[i])
        return f**-0.35 / (1 + (100 / f) ** 4) / (1 + (f / far) ** 2.1)

    return pulse * (0.8 * hum + 0.55 * deep) + 0.62 * np.exp(0.25 * rush) * breeze(FLIGHT, colour, 7)


def touch(chance, f):
    """A grain of dust on the shield: one small ring, and the panes round it that answer one after another."""
    sound = np.zeros(round(4 * RATE))
    at, much = 0.0, 1.0
    for _ in range(9):
        put(sound, glass(chance, f * chance.uniform(0.996, 1.004), 0.2), at, much)
        at += 0.05 + 0.35 * at + chance.uniform(0, 0.02)
        much *= 0.62
    return sound


def shimmer(seed):
    """Silent electricity: breath on the overtones of the hum, high above it, that glows up and fades in patches."""
    glow = np.zeros(round(SHELL * RATE))
    for i, low in enumerate((3000, 4100, 5600, 7600)):
        patch = np.maximum(0, 0.55 + 0.75 * sway(SHELL, 0.07, 0.45, seed + 10 + i)) / 1.35**i
        glow += patch * hush(SHELL, breath(pitch('A2'), 9, low, 1.36 * low), seed + i)
    return glow * (1 + 0.45 * sway(SHELL, 4, 12, seed + 20))


def shield():
    """A low fifth, a shimmer over it, and now and then something that touches it."""
    chance = np.random.default_rng(9)
    t = times(SHELL)
    low = tone(SHELL, pitch('A2'), (1, 0.45, 0.25, 0.14, 0.07, 0.05), 11)
    fifth = tone(SHELL, 1.5 * pitch('A2'), (1, 0.35, 0.16, 0.08, 0.04), 12)
    hum = low * (1 + 0.22 * np.sin(TURN * 3 * t / SHELL)) + 0.7 * fifth * (1 + 0.22 * np.sin(TURN * 4 * t / SHELL + 2))
    touches = np.zeros(len(t))
    for at, note in ((2.7, 'E7'), (8.1, 'A7'), (12.4, 'B6'), (19, 'F#7'), (23.8, 'E7')):
        put(touches, touch(chance, pitch(note)), at, chance.uniform(0.6, 1))
    return hum + 0.25 * shimmer(31) + space(0.45 * touches, 1.6, 0.7, dark=5000)


if __name__ == '__main__':
    write('star-deck', 'jump', jump(), peak=0.5)
    write('star-deck', 'shield', shield(), peak=0.45)
