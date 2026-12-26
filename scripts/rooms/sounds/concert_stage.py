"""The sounds of the concert stage: the smoke machine, the spark fountains, and the tune that the lights move to.

The tune was written for this file, and there is no other source of it: the notes stand below, as text.
"""

import numpy as np
from air import TURN, band, breath, breeze, ease, hush, moments, pitch, ring, space, sway, through
from loop import RATE, put, times, write

# The tune has 24 bars of sixteen steps, at 100 beats a minute. Its first beat falls a moment into the loop, because the
# app fades a sound in, and nobody should miss it.
STEP, BARS = 60 / 100 / 4, 24
LONG = BARS * 16 * STEP
FIRST = 0.4

# How many bars each chord is held, the note under it, and the notes of the pad.
VERSE = (
    (2, 'Db2 F3 Ab3 C4 Eb4'),
    (2, 'C2 Eb3 Ab3 Bb3 Eb4'),
    (2, 'F1 Ab3 C4 Eb4 G4'),
    (1, 'Eb2 Ab3 Bb3 Db4 F4'),
    (1, 'Eb2 G3 Bb3 Eb4 F4'),
)
BRIDGE = (
    (1, 'Db2 F3 Ab3 C4 F4'),
    (1, 'Eb2 G3 Bb3 C4 F4'),
    (1, 'C2 G3 Bb3 Eb4 G4'),
    (1, 'F1 Ab3 C4 Eb4 G4'),
    (1, 'Bb1 F3 Ab3 Db4 F4'),
    (1, 'C2 G3 Bb3 Eb4 G4'),
    (1, 'Db2 Ab3 C4 Eb4 F4'),
    (1, 'Eb2 Ab3 Bb3 Db4 F4'),
)
HELD = [(bars, chord.split()) for bars, chord in (*VERSE, *VERSE, *BRIDGE)]
CHORDS = [chord for bars, chord in HELD for _ in range(bars)]

# The theme, a line for each bar, as step:note*steps. The second time round it climbs up to the bridge.
FIGURE = '0:C5*3 3:Eb5*3 6:F5*4 10:Eb5*2 12:C5*4'
OPENING = (
    FIGURE,
    '0:Bb4*8',
    FIGURE,
    '0:Ab4*8',
    '0:Eb5*3 3:G5*3 6:Ab5*4 10:G5*2 12:Eb5*4',
    '0:F5*8',
    '0:Eb5*3 3:F5*3 6:Eb5*4 10:C5*2 12:Bb4*4',
)
THEME = (
    *OPENING,
    '0:Bb4*8',
    *OPENING,
    '0:Bb4*4 4:C5*4 8:Eb5*7',
    '0:Ab5*10 10:G5*2 12:F5*4',
    '0:G5*10 10:F5*2 12:Eb5*4',
    '0:Eb5*10 10:C5*2 12:Bb4*4',
    '0:C5*14',
    '0:Db5*6 6:Eb5*4 10:F5*6',
    '0:G5*10 10:F5*2 12:Eb5*4',
    '0:F5*6 6:Eb5*4 10:C5*6',
    '0:Db5*6 6:Bb4*8',
)
# A second voice joins it on its way up, in the bars counted from 0.
SECOND = {
    12: FIGURE,
    13: '0:Ab4*8',
    14: '0:Bb4*3 3:Db5*3 6:Bb4*4 10:Ab4*2 12:F4*4',
    15: '0:G4*4 4:Ab4*4 8:Bb4*7',
}
# Small bells answer where the theme rests, both times.
ANSWERS = {
    1: '8:Ab5*2 10:C6*2 12:Eb6*4',
    3: '8:Eb6*2 10:C6*2 12:Bb5*4',
    5: '8:C6*2 10:Eb6*2 12:G6*4',
}
BELLS = ANSWERS | {7: '8:Bb5*2 10:G5*2 12:F5*4'} | {bar + 8: text for bar, text in ANSWERS.items()}
# The steps of the kick. It has more to do in the second verse, and leaves before the tune begins again.
KICKS = {bar: (0, 6, 10) if 8 <= bar < 16 else (0, 10) for bar in range(BARS)} | {22: (0,), 23: ()}


def when(bar, step):
    """Seconds from the start. Every second step comes a little late, which makes a machine swing."""
    return FIRST + (16 * bar + step + 0.13 * (int(step) % 2)) * STEP


def notes(bar, text):
    """Where each note of a bar begins, its pitch and how long it lasts, in seconds and hertz."""
    for note in text.split():
        step, name = note.split(':')
        name, steps = name.split('*')
        yield when(bar, int(step)), pitch(name), int(steps) * STEP


def curve(*points):
    """A line through (bar, value) that goes round with the tune, as a hand on a fader would draw it."""
    bars, values = zip(*points)
    return lambda at: np.interp((np.asarray(at) - FIRST) / (16 * STEP) % BARS, bars, values, period=BARS)


def key(t, long, rise, fall):
    """How loud a key is that is pressed for `long` seconds."""
    return ease(t, rise) * np.where(t < long, 1, np.exp(-(t - long) / fall))


def saw(f, t, bright, start=0.0, even=1.0):
    """The wave of an old synthesizer behind its filter: all overtones, and fewer of those above `bright` hertz.

    `f` and `bright` may change as it goes. Less of the even overtones makes it hollow.
    """
    f, bright = np.broadcast_to(f, t.shape), np.broadcast_to(bright, t.shape)
    turn = np.exp(1j * TURN * (np.cumsum(f) / RATE + start))
    wave, sound, k = turn.copy(), np.zeros(len(t)), 1
    while k * f.min() < min(4 * bright.max(), 14000):
        sound += (1 if k % 2 else even) / k / (1 + (k * f / bright) ** 4) ** 0.75 * wave.imag
        wave *= turn
        k += 1
    return sound


def pad():
    """The slow chords: three strings for each note, none quite in tune, behind a filter that opens and closes."""
    chance = np.random.default_rng(2)
    turn = np.zeros(round(LONG * RATE))
    opened = curve((0, 650), (7, 900), (8, 1000), (15, 1700), (17, 2100), (21, 1500), (23, 700))
    much = curve((0, 0.7), (7, 0.8), (8, 1), (21, 1), (23.5, 0.7))
    bar = 0
    for bars, (_, *chord) in HELD:
        long = bars * 16 * STEP
        t = times(long + 1.6)
        bright = opened(when(bar, 0) + t) * (1 + 0.12 * np.sin(TURN * t / 4.8))
        for name in chord:
            strings = [pitch(name) * 2 ** (cents / 1200) for cents in (-7.5, 0.6, 6.9)]
            sound = sum(saw(f, t, bright, chance.random()) for f in strings)
            put(turn, sound * key(t, long - 0.1, 0.4, 0.5), when(bar, 0) - 0.05, much(when(bar, 8)))
        bar += bars
    return turn


def air():
    """The same chords an octave up, and mostly breath: the light that comes on over the second half."""
    chance = np.random.default_rng(3)
    turn = np.zeros(round(LONG * RATE))
    much = curve((0, 0.12), (7, 0.2), (8, 0.7), (15, 1), (19, 1), (22, 0.4), (23.5, 0.12))
    long = 16 * STEP
    t = times(long + 1.8)
    for bar, chord in enumerate(CHORDS):
        for name in chord[2:]:
            f = 2 * pitch(name)
            sound = saw(0.9948 * f, t, 3200, chance.random()) + saw(1.0046 * f, t, 3200, chance.random())
            sound += 0.8 * hush(len(t) / RATE, breath(f, 14, 900, 6000, 1), int(chance.integers(1e6)))
            put(turn, sound * key(t, long - 0.2, 0.7, 0.6), when(bar, 0) - 0.1, much(when(bar, 8)))
    return through(turn, lambda f: 1 / (1 + (1000 / f) ** 3))


def bass():
    """One warm string that plays round the drums. In its lines R is the note of the bar, and O the one an octave up."""
    turn = np.zeros(round(LONG * RATE))
    for bar, (root, *_) in enumerate(CHORDS):
        line = '0R6 6R3 10R3 14O2'
        if 8 <= bar < 16:
            line = '0R3 3R3 6O2 8R2 10R3 14O2' if bar % 2 else '0R6 6R2 8O2 10R3 14O2'
        if bar >= 16:
            line = '0R14' if bar == 23 else '0R9 10R4 14O2'
        for note in line.split():
            high = 'O' in note
            step, steps = map(int, note.split('O' if high else 'R'))
            f, long = pitch(root) * (2 if high else 1), 0.86 * steps * STEP
            t = times(long + 0.12)
            bright = 330 + (450 if high else 650) * np.exp(-t / 0.15)
            sound = np.tanh(1.6 * saw(f, t, bright, 0, 0.7) + 1.1 * np.sin(TURN * f * t))
            # The lowest notes are played harder, because ears and loudspeakers lose them first.
            put(turn, sound * key(t, long, 0.006, 0.03), when(bar, step), 0.8 if high else max(1, 65 / f) ** 0.6)
    return turn


def kick():
    """A soft drum with a short knock on top, which is all of it that a phone can play."""
    t = times(0.42)
    skin = np.sin(TURN * (47 * t + 2.6 * (1 - np.exp(-t / 0.028)))) * np.exp(-t / 0.13)
    knock = np.sin(TURN * (240 * t + 2.2 * (1 - np.exp(-t / 0.009)))) * np.exp(-t / 0.028)
    felt = hush(0.42, band(700, 4000), 1) * np.exp(-t / 0.005)
    return (np.tanh(1.6 * skin) + 0.3 * knock + 0.09 * felt) * ease(t, 0.0015, 0.05)


def clap(seed):
    """Not hands, but nearly: three soft bursts that run into one, over the skin of a small drum."""
    t = times(0.3)
    burst = np.zeros(len(t))
    for at, much, fall in ((0, 0.5, 0.004), (0.011, 0.6, 0.004), (0.022, 1, 0.055)):
        burst += much * np.exp(-np.maximum(0, t - at) / fall) * (t >= at)
    skin = np.sin(TURN * (178 * t + 0.5 * (1 - np.exp(-t / 0.012)))) * np.exp(-t / 0.05)
    return 0.42 * hush(0.3, band(900, 6500, 0.4), seed) * burst * ease(t) + 0.5 * skin * ease(t)


def tom(f):
    t = times(0.4)
    return np.sin(TURN * (f * t + 0.35 * (1 - np.exp(-t / 0.03)))) * np.exp(-t / 0.11) * ease(t, 0.002, 0.05)


def shaker(long, seed):
    t = times(0.13)
    return hush(0.13, band(5200, 11500, 0), seed) * ease(t, 0.011) ** 1.5 * np.exp(-np.maximum(0, t - 0.011) / long)


def drums():
    """A soft kick, a softer clap, and grains in a box. They come in one after the other, and thin out at the end."""
    chance = np.random.default_rng(6)
    low, mid, high = np.zeros((3, round(LONG * RATE)))
    much = curve((0, 0.6), (4, 0.75), (7.9, 0.8), (8, 1), (20, 1), (22, 0.7), (23, 0.45), (23.9, 0.45))
    for bar in range(BARS):
        for step in KICKS[bar]:
            put(low, kick(), when(bar, step), 1 if step == 0 else 0.72)
        for step in (4, 12):
            if 2 <= bar < 23:
                loud = (0.6 if bar < 8 else 1) * chance.uniform(0.9, 1.05)
                put(mid, clap(bar * 16 + step), when(bar, step) + chance.normal(0, 0.002), loud)
        if 8 <= bar < 22:
            put(mid, clap(bar * 16 + 7), when(bar, (7, 15)[bar % 2]), 0.16)
        # Three drums lead from one part into the next.
        if bar in (7, 15):
            for step, name, loud in ((10, 'Ab2', 0.5), (13, 'F2', 0.65), (14, 'Eb2', 0.8)):
                put(mid, tom(pitch(name)), when(bar, step), loud)
        for step in range(0, 16, 1 if 6 <= bar < 22 else 2):
            loud = (0.5, 0.2, 0.95, 0.3)[step % 4] * chance.uniform(0.8, 1.15) * much(when(bar, step))
            grains = shaker(0.05 if step % 4 == 2 else 0.028, int(chance.integers(1e6)))
            put(high, grains, when(bar, step) + chance.normal(0, 0.002), loud)
    # Before each part, and before it all begins again, a breath is drawn in.
    t, long = times(6 * STEP + 1.8), 6 * STEP
    drawn = np.minimum(1, t / long) ** 2.5 * np.exp(-np.maximum(0, t - long) / 0.45) * ease(t, 0.1, 0.1)
    for bar, loud in ((8, 0.55), (16, 0.55), (24, 0.33)):
        put(high, hush(len(t) / RATE, band(2500, 9500, 0.6), bar) * drawn, when(bar, 0) - long, loud)
    return low, mid, high


def tine(f, long, loud):
    """A struck fork with a warm growl, as in an electric piano, and a little glass on top of it."""
    t = times(long + 1)
    growl = (0.2 + 0.9 * loud * np.exp(-4 * t)) * np.sin(TURN * f * t)
    glass = 0.22 * loud * np.exp(-11 * t) * np.sin(TURN * 7 * f * t)
    fades = np.exp(-t / (1.5 * (400 / f) ** 0.4)) * key(t, long, 0.003, 0.12)
    return loud * np.sin(TURN * f * t + growl + glass) * fades


def voice(tune):
    """A warm lead that slides from note to note, and swells and begins to sing when it holds one."""
    turn = np.zeros(round(LONG * RATE))
    last = None
    for at, f, long in tune:
        t = times(long + 0.35)
        rests = np.clip((t - 0.28) / 0.4, 0, 1)
        way = f * ((last or f) / f) ** np.exp(-t / 0.022) * (1 + 0.0065 * rests * np.sin(TURN * 5.1 * t))
        bright = 1200 + 1300 * np.minimum(1, t / 0.05) * np.exp(-t / 0.5)
        sound = saw(0.9977 * way, t, bright, 0.1, 0.6) + saw(1.0023 * way, t, bright, 0.6, 0.6)
        put(turn, sound * (1 + 0.2 * rests) * key(t, 0.96 * long, 0.03, 0.09), at)
        last = f
    return turn


def lead():
    """The theme: on the electric piano, then sung with the piano behind it, and the voice alone over the bridge."""
    chance = np.random.default_rng(8)
    keys = np.zeros(round(LONG * RATE))
    for bar in range(16):
        for at, f, long in notes(bar, THEME[bar]):
            sound = tine(f, long, chance.uniform(0.66, 0.8))
            put(keys, sound, at + chance.uniform(0, 0.006), 1 if bar < 8 else 0.55)
    sung = voice([note for bar in range(8, BARS) for note in notes(bar, THEME[bar])])
    return keys, sung + 0.6 * voice([note for bar, text in SECOND.items() for note in notes(bar, text)])


def chords():
    """The left hand of the electric piano: the chords once more, short and soft, some of them off the beat."""
    chance = np.random.default_rng(4)
    turn = np.zeros(round(LONG * RATE))
    for bar, (_, *chord) in enumerate(CHORDS):
        beats = ((0, 13),) if bar >= 16 else ((0, 5), (7, 2), (10, 4)) if bar % 2 else ((0, 5), (6, 3), (13, 2))
        for step, steps in beats:
            for i, name in enumerate(chord):
                # Four fingers never land at quite the same moment.
                at = when(bar, step) + 0.007 * i + chance.uniform(0, 0.006)
                sound = tine(pitch(name), 0.9 * steps * STEP, chance.uniform(0.4, 0.6))
                put(turn, sound, at, 1 if step == 0 else 0.8)
    return turn


def bells():
    turn = np.zeros(round(LONG * RATE))
    for bar, text in BELLS.items():
        for at, f, _ in notes(bar, text):
            put(turn, ring(1.6, [(f, 1, 0.5), (2 * f, 0.25, 0.25), (3.5 * f, 0.18, 0.09)], soft=0.003), at)
    return turn


def arp():
    """Short notes that run up and down the chord in threes, like the beams: far off at first, then nearer."""
    turn = np.zeros(round(LONG * RATE))
    near = curve((0, 0), (3.9, 0), (8, 0.6), (15, 1), (20, 1), (22.9, 0.1), (23, 0))
    opened = curve((0, 700), (4, 700), (8, 1100), (16, 2600), (20, 2600), (23, 900))
    t = times(0.42)
    for bar in range(4, 23):
        for step, which in enumerate((0, 2, 3, 1, 2, 3, 0, 2, 3, 1, 2, 3, 0, 1, 2, 3)):
            at = when(bar, step)
            bright = 250 + opened(at) * np.exp(-t / 0.07)
            pluck = saw(2 * pitch(CHORDS[bar][1 + which]), t, bright, 0, 0.5) * np.exp(-t / 0.16) * ease(t, 0.003, 0.05)
            # It steps back where the theme moves, and comes forward where that holds a note.
            aside = 0.55 if bar < 16 and bar % 2 == 0 else 1
            put(turn, pluck, at, near(at) * aside * (1 if step % 3 == 0 else 0.7))
    return turn


def echo(turn, seconds, again):
    """The same once more and again, each time `again` as loud and with less below and on top."""

    def shape(f):
        once = again * np.exp(-1j * TURN * f * seconds) / (1 + (f / 2600) ** 2) / (1 + (180 / f) ** 2)
        return once / (1 - once)

    return through(turn, shape)


def room():
    """How far the rest steps back for the kick: 1 right behind each of its beats."""
    turn = np.zeros(round(LONG * RATE))
    t = times(1)
    for bar, steps in KICKS.items():
        for step in steps:
            put(turn, np.minimum(1, t / 0.004) * np.exp(-t / 0.16), when(bar, step), 1 if step == 0 else 0.7)
    return np.minimum(1, turn)


# How strong each part is, how much of it goes into the hall and into the echo, and how far the kick pushes it back.
MIX = {
    'pad': (0.078, 0.12, 0, 0.38),
    'air': (0.011, 0.3, 0, 0.45),
    'bass': (0.08, 0, 0, 0.3),
    'kick': (0.07, 0, 0, 0),
    'clap': (0.018, 0.3, 0, 0),
    'shaker': (0.0062, 0.06, 0, 0),
    'chords': (0.03, 0.25, 0, 0.2),
    'keys': (0.039, 0.32, 0.35, 0),
    'sung': (0.041, 0.32, 0.22, 0),
    'bells': (0.014, 0.7, 0.4, 0),
    'arp': (0.019, 0.3, 0.45, 0.3),
}


def stems():
    """The parts of the tune, each by itself and as strong as it is in the whole."""
    low, mid, high = drums()
    keys, sung = lead()
    parts = {'pad': pad(), 'air': air(), 'bass': bass(), 'kick': low, 'clap': mid, 'shaker': high}
    parts |= {'chords': chords(), 'keys': keys, 'sung': sung, 'bells': bells(), 'arp': arp()}
    pushed = room()
    return {name: part / part.std() * MIX[name][0] * (1 - MIX[name][3] * pushed) for name, part in parts.items()}


def lights():
    """The tune for the moving lights: all parts in one hall, with an echo three steps later, and pressed a little."""
    parts = stems()
    again = echo(sum(MIX[name][2] * part for name, part in parts.items()), 3 * STEP, 0.42)
    far = sum(MIX[name][1] * part for name, part in parts.items()) + 0.3 * again
    tune = sum(parts.values()) + again + space(far, 2.4, 1, dark=3000, late=0.03) - far
    return np.tanh(1.6 * through(tune, lambda f: 1 / (1 + (28 / f) ** 6)))


def smoke():
    """A fan that always runs, a pump that pushes, and a nozzle that hisses, then rests while its kettle heats up."""
    long = 20
    t = times(long)
    chance = np.random.default_rng(3)
    push, puffs, ticks = np.zeros((3, len(t)))
    for at, lasts in ((0.6, 2.3), (4.9, 1.8), (8.5, 2.7), (13.1, 1.9), (16.6, 2.2)):
        # The pressure comes up softly, and the last of it leaves slowly, as somebody breathes out.
        s = times(lasts + 3.5)
        out = (1 - np.exp(-((s / 0.45) ** 1.5))) * np.exp(-((np.maximum(0, s - lasts) / 0.6) ** 1.3))
        put(push, out * np.minimum(1, (s[-1] - s) / 0.2), at, chance.uniform(0.85, 1))
        s = times(1)
        put(puffs, np.sin(np.pi / 2 * np.minimum(1, s / 0.12)) * np.exp(-s / 0.2) * (1 - s), at + 0.05)
        # The metal of the kettle ticks as it cools.
        for _ in range(chance.integers(1, 4)):
            f = chance.uniform(1900, 3400)
            tick = ring(0.12, [(f, 1, 0.012), (1.83 * f, 0.5, 0.006)], 0.0003)
            put(ticks, tick, at + lasts + chance.uniform(0.9, 1.7), chance.uniform(0.3, 1))
    push = np.minimum(1, push)

    def colour(f, i):
        return f**-0.5 / (1 + (1700 / f) ** 4) / (1 + (f / (4000 + 4000 * push[i])) ** 3)

    hiss = breeze(long, colour, 7) * (0.06 + push**1.4) * (1 + 0.1 * sway(long, 1, 6, 5))
    fan = hush(long, band(70, 420, 1), 8)
    # The pump hums on the key of the tune, so that the two never quarrel.
    pump = sum(np.sin(TURN * 51.9 * k * t + k * k) / k for k in (1, 2, 3, 4, 6, 8)) * (0.35 + 0.65 * push)
    dry = hiss + 0.5 * fan + 0.12 * pump + 0.5 * hush(long, band(130, 520, 0.6), 9) * puffs + 0.14 * ticks
    return space(dry, 1.1, 0.35, dark=2200, late=0.012)


def spits(long, often, seed, low, high, fade, spread, flurry):
    """Sparks that burst, about `often` a second, each a hiss somewhere from `low` to `high` that is gone in `fade`.

    `spread` says how far some stand out of the rest, and `flurry` how much they come in flurries.
    """
    chance = np.random.default_rng(seed)
    turn = np.zeros(round(long * RATE))
    t = times(0.05)
    kinds = []
    for _ in range(300):
        f = np.exp(chance.uniform(np.log(low), np.log(high)))
        spit = hush(0.05, band(0.6 * f, 2 * f, 0.3), int(chance.integers(1 << 30))) * np.minimum(1, t / 0.00008)
        spit = spit * np.exp(-t / (fade * chance.lognormal(0, 0.5))) + 0.5 * np.exp(-t / 0.0004)
        kinds.append(spit / np.abs(spit).max())
    for at in moments(chance, long, often, np.exp(flurry * sway(long, 0.3, 4, seed + 1))):
        put(turn, kinds[chance.integers(len(kinds))], at, min(6, chance.lognormal(0, spread)))
    return turn / turn.std()


def sparks():
    """Two fountains of cold sparks: so many that one hears a fine rustle, and some that stand out of it in flurries."""
    long = 18
    rush = 1 + 0.18 * sway(long, 0.1, 0.8, 10) + 0.14 * sway(long, 2, 12, 9)
    fine = spits(long, 2400, 5, 2400, 9500, 0.0007, 1.1, 0.3)
    large = spits(long, 30, 8, 2000, 7000, 0.0009, 0.9, 0.8)
    crackle = through(0.5 * fine + large, lambda f: 1 / (1 + (850 / f) ** 4) / (1 + (f / 9000) ** 2))
    jet = 0.35 * hush(long, band(1800, 8500, 0.9), 11) + 0.15 * hush(long, band(300, 1100, 0.7), 12)
    # The loudest are pressed down, so that it stays a rustle and never bites.
    return np.tanh(space(rush * (crackle + jet), 0.9, 0.1, dark=3500, late=0.012) / 6)


if __name__ == '__main__':
    write('concert-stage', 'smoke', smoke(), peak=0.45)
    write('concert-stage', 'sparks', sparks(), peak=0.5, rate='96k')
    write('concert-stage', 'lights', lights(), peak=0.6)
