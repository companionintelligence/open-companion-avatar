"""Regenerate the CC0 geometry data. See README.md for upstream versions."""
from base64 import b64encode
from decimal import Decimal
from json import dumps
from pathlib import Path
from struct import pack
from sys import argv
from zipfile import ZipFile

here = Path(__file__).parent
targets, system = map(ZipFile, argv[1:])


def encode(data):
    return b64encode(data).decode()


def shapes():
    for path in sorted(targets.namelist()):
        if not path.endswith('.target') or not ('/faceunits01/' in path or '/visemes02/' in path):
            continue
        data = bytearray()
        for line in targets.read(path).splitlines():
            key, *offset = line.decode().split()
            # Keep skin, tongue and mandible. Gaze and lash attachments
            # are fitted to each new character from their eyelid contour.
            if int(key) < 13606 or 14992 <= int(key) < 15060:
                delta = [round(Decimal(x)*1000) for x in offset]
                if any(delta):
                    data.extend(pack('<hhhh', int(key), *delta))
        if data:
            yield Path(path).stem, encode(data)


def mesh(path):
    return (line.split()[1:] for line in system.read(path).decode().splitlines() if line.startswith('f '))


def triangles(faces, lookup):
    data = bytearray()
    for face in faces:
        polygon = [int(token.split('/')[0])-1 for token in face]
        if all(i in lookup for i in polygon):
            for i in range(2, len(polygon)):
                data.extend(pack('<hhh', lookup[polygon[0]], lookup[polygon[i-1]], lookup[polygon[i]]))
    return encode(data)


def oral():
    # The authored HM08 tooth topology places the gums first, followed
    # by 32 individual crowns. The tongue is an exact helper mesh.
    teeth = 'teeth/teeth_base/teeth_base'
    mapping = system.read(teeth+'.mhclo').decode().split('verts 0\n')[1].splitlines()
    vertex = bytearray()
    indices = {}
    for i, line in enumerate(mapping[:3868]):
        if i < 1852:
            continue
        indices[i] = len(indices)
        a, b, c, u, v, w, x, y, z = line.split()
        vertex.extend(pack('<hhhhhhh', int(a), int(b), int(c),
                           round(float(u)*10000), round(float(v)*10000),
                           round(float(y)*10000), round(float(z)*10000)))
        assert float(x) == 0 and abs(float(u)+float(v)+float(w)-1) < 0.00002
    assert len(indices) == 32*63
    return dict(teeth=encode(vertex), enamel=triangles(mesh(teeth+'.obj'), indices),
                tongue=triangles(mesh('tongue/tongue01/tongue01.obj'), {i: i for i in range(226)}))


obj = dict(shapes=dict(shapes()), **oral())
assert len(obj['shapes']) == 66
(here/'face.json').write_text(dumps(obj, indent=2)+'\n')
