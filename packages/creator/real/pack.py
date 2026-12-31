"""Build the offline data module from the CC0 MakeHuman files. See SOURCES.md."""
from collections import defaultdict
from pathlib import Path
import base64
import gzip
import json
import subprocess
import sys
import zlib

data, system = map(Path, sys.argv[1:3])
out = Path(__file__).parent


def encode(blob):
    return base64.b64encode(blob).decode('ascii')


def packed(obj):
    return encode(zlib.compress(json.dumps(obj, separators=(',', ':')).encode(), 9))


def obj(path, body=False):
    p, uv, faces, cubes = [], [], [], defaultdict(set)
    group = ''
    for line in path.read_text().splitlines():
        if not line.strip():
            continue
        key, *values = line.split()
        if key == 'v':
            p.extend(round(float(c)*10000) for c in values[:3])
        if key == 'vt':
            uv.extend(round(float(c)*65535) for c in values[:2])
        if key == 'g':
            group = values[0]
        if key == 'f':
            corners = [list(map(lambda s: int(s)-1, v.split('/')[:2])) for v in values]
            if not body or group == 'body':
                assert len(corners) in (3, 4)
                faces.extend(i for corner in corners for i in corner)
                if len(corners) == 3:
                    faces.extend(corners[-1])
            elif group.startswith('joint-'):
                cubes[group].update(pair[0] for pair in corners)
    return p, dict(uv=uv, faces=faces), cubes


base, mesh, cubes = obj(data/'3dobjs/base.obj', True)
rigdir = data/'rigs/standard'
rig = json.loads((rigdir/'rig.mixamo.json').read_text())['bones']
weights = json.loads((rigdir/'weights.mixamo.json').read_text())['weights']
joints = []
skin = [[] for _ in range(len(base)//3)]
for name, bone in sorted(rig.items(), key=lambda pair: bool(pair[1].get('parent'))):
    head = bone['head']
    ids = head['vertex_indices'] if 'vertex_indices' in head else sorted(cubes[head['cube_name']])
    for i, w in weights[name]:
        if w > 0.0001:
            skin[i].extend([len(joints), round(w*10000)])
    joints.append([name.split(':')[-1], (bone.get('parent') or '').split(':')[-1], ids])
for side in ('Left', 'Right'):
    suffix = side[0].lower()
    joints.append([side+'Eye', 'Head', sorted(cubes['joint-'+suffix+'-eye'])])
    for i, digit in enumerate(('Thumb','Index','Middle','Ring','Pinky'), 1):
        parent = side+'Hand'+digit
        joints.append([parent+'4', parent+'3', sorted(cubes[f'joint-{suffix}-finger-{i}-4'])])

targets = {}


def target(name, *paths):
    values = defaultdict(lambda: [0, 0, 0])
    for path in paths:
        with gzip.open(data/'targets'/(path+'.target.gz'), 'rt') as src:
            for line in src:
                if not line.strip() or line.startswith('#'):
                    continue
                index, *offset = line.split()
                for i, d in enumerate(offset):
                    values[int(index)][i] += round(float(d)*1000)
    targets[name] = packed([n for i, ds in sorted(values.items()) for n in (i, *ds)])


for sex in ('female', 'male'):
    for age in ('young', 'old'):
        for shape in ('african', 'asian', 'caucasian'):
            target(shape+sex+age, f'macrodetails/{shape}-{sex}-{age}')
    for d, mass in enumerate(['min', 'max']):
        target('build'+sex+str(d), f'macrodetails/universal-{sex}-young-averagemuscle-{mass}weight')
for name, path in {
    'jaw': 'chin/chin-width',
    'cheek': 'cheek/{}-cheek-bones',
    'eyeSize': 'eyes/{}-eye-scale',
    'eyeTilt': 'eyes/{}-eye-corner2',
    'browArch': 'eyebrows/eyebrows-angle',
    'noseSize': 'nose/nose-scale-horiz',
    'bridge': 'nose/nose-scale-depth',
    'earSize': 'ears/{}-ear-scale',
    'lipSize': 'mouth/mouth-{}lip-volume',
    'mouth': 'mouth/mouth-scale-horiz',
    'faceWidth': 'head/head-scale-horiz',
    'shoulders': 'torso/torso-scale-horiz',
    'hips': 'hip/hip-scale-horiz',
}.items():
    for d, suffix in enumerate(['down', 'up'] if name in ['eyeTilt', 'browArch'] else ['decr', 'incr']):
        sides = ['lower', 'upper'] if name == 'lipSize' else ['l', 'r'] if '{}' in path else ['']
        target(name+str(d), *(path.format(s)+'-'+suffix for s in sides))


def texture(path, size, transparent=False):
    # Convert the 3D material inputs for offline use.
    fmt = ['-c:v', 'png'] if transparent else ['-c:v', 'mjpeg', '-q:v', '3']
    data = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path), '-vf',
                                    'scale='+str(size)+':-2', *fmt, '-frames:v', '1', '-f', 'image2pipe', '-'])
    return ('data:image/png;base64,' if transparent else 'data:image/jpeg;base64,') + encode(data)


def garment(name):
    brow = name.startswith('eyebrow')
    folder = system/('eyebrows' if brow else 'clothes')/name
    p, mesh, _ = obj(folder/(name+'.obj'))
    rows = (folder/(name+'.mhclo')).read_text().splitlines()
    scales, fit, mask = {}, [], []
    mode = ''
    for line in rows:
        parts = line.split()
        if not parts or parts[0].startswith('#'):
            continue
        key = parts[0]
        if key.endswith('_scale'):
            scales[key[0]] = list(map(float, parts[1:]))
        if key in ('verts', 'delete_verts'):
            mode = key
        elif mode == 'verts':
            if len(parts) == 1:
                fit.extend([int(key), 0, 0, 100000, 0, 0, 0, 0, 0])
            else:
                assert len(parts) == 9, line
                fit.extend(map(int, parts[:3]))
                fit.extend(round(float(n)*100000) for n in parts[3:])
        elif mode == 'delete_verts':
            mask.extend(-1 if n == '-' else int(n) for n in parts)
    assert len(p)*3 == len(fit), name
    diffuse = folder/(name+('.png' if brow else '_diffuse.png'))
    normal = folder/(name+'_normal.png')
    return dict(mesh=packed(dict(**mesh, fit=fit, scales=[scales[a] for a in 'xyz'], mask=mask)),
                map=texture(diffuse, 512 if brow or name.startswith('shoes') else 1024, brow),
                normal=texture(normal, 768) if normal.exists() and not name.startswith('shoes') else '')


pieces = {name: garment(name) for name in [
    'female_casualsuit01', 'female_elegantsuit01', 'male_casualsuit01',
    'male_casualsuit03', 'male_casualsuit05', 'male_elegantsuit01',
    'shoes04', 'shoes03', 'eyebrow001', 'eyebrow005', 'eyebrow009', 'eyebrow012'
]}
model = dict(body=packed(dict(base=base, skin=skin, joints=joints, **mesh)), targets=targets, pieces=pieces)
(out/'anatomy.json').write_text(json.dumps(model, separators=(',', ':'))+'\n')
