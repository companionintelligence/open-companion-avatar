#!/usr/bin/env python3
"""Create an isolated sibling Xcode project with Pocket enabled."""
from pathlib import Path
import shutil
import subprocess
import sys

here = Path(__file__).resolve().parent
source, inputs, archive, speech = (Path(arg).resolve() for arg in sys.argv[1:])
project = source.with_name(source.stem + '-Pocket.xcodeproj')
if project.exists():
    raise SystemExit(f'Destination already exists: {project}')
vision = source.stem == 'web-spatial'
if source.stem not in ('App', 'web-spatial'):
    raise SystemExit('Pass App.xcodeproj or the generated web-spatial.xcodeproj')
sdk = ('xros', 'xrsimulator') if vision else ('iphoneos', 'iphonesimulator')
if archive.name not in ['libpocket-' + name + '.a' for name in sdk]:
    raise SystemExit('Mismatched Pocket archive')
sdk_name = archive.stem.removeprefix('libpocket-')
voice_lib = speech / sdk_name / 'libpocket_speech.a'
notices = [speech / item for item in ['FLITE-LICENSE', 'FLITE-ACKNOWLEDGEMENTS']]
if not all(f.is_file() and f.stat().st_size for f in [voice_lib, *notices]):
    raise SystemExit('Build offline speech and include its notices')
output = source.parent / ('Pocket-' + archive.stem)
if output.exists():
    raise SystemExit(f'Output already exists: {output}')
project_text = (source / 'project.pbxproj').read_text()
if vision and 'JuneVoice.swift' not in project_text:
    raise SystemExit('Install the June room first')
items = [
    ('PocketRuntime.swift', 'sourcecode.swift', 'Sources'),
    ('PocketPack', 'folder', 'Resources'),
    (archive.name, 'archive.ar', 'Frameworks'),
    (voice_lib.name, 'archive.ar', 'Frameworks'),
]
def insert(anchor, text):
    global project_text
    if project_text.count(anchor) != 1:
        raise SystemExit('Check the Xcode template for ' + anchor)
    project_text = project_text.replace(anchor, text + anchor)

for i, (name, kind, phase) in enumerate(items):
    ref, build = f'A401{i:020d}', f'A402{i:020d}'
    insert('/* End PBXFileReference section */', f'\t\t{ref} = {{isa = PBXFileReference; lastKnownFileType = {kind}; path = "{output.name}/{name}"; sourceTree = SOURCE_ROOT; }};\n')
    insert('/* End PBXBuildFile section */', f'\t\t{build} = {{isa = PBXBuildFile; fileRef = {ref}; }};\n')
    anchor = f'isa = PBX{phase}BuildPhase;'
    if project_text.count(anchor) != 1:
        raise SystemExit('Expected one ' + phase + ' phase')
    start = project_text.index('files = (', project_text.index(anchor)) + len('files = (')
    project_text = project_text[:start] + f'\n\t\t\t\t{build},' + project_text[start:]
anchor = 'buildSettings = {'
# Preserve the host project, targets and identifiers. Set flags only on the
# application target's build configurations in the generated copy.
chunks = project_text.split(anchor)
found = 0
for index in range(1, len(chunks)):
    settings = chunks[index].split('};', 1)[0]
    if 'PRODUCT_BUNDLE_IDENTIFIER' not in settings:
        continue
    if 'SWIFT_OBJC_BRIDGING_HEADER' in settings or 'OTHER_LDFLAGS' in settings:
        raise SystemExit('Merge existing target flags before staging')
    flags = f'''
                SWIFT_OBJC_BRIDGING_HEADER = "{output.name}/pocket_native.h";
                OTHER_LDFLAGS = "$(inherited) -lc++";
'''
    if 'OTHER_SWIFT_FLAGS' in settings:
        if 'OTHER_SWIFT_FLAGS = "$(inherited)' not in settings:
            raise SystemExit('Check existing Swift flags')
        chunks[index] = chunks[index].replace('OTHER_SWIFT_FLAGS = "$(inherited)', 'OTHER_SWIFT_FLAGS = "$(inherited) -DPOCKET_NATIVE -DPOCKET_SPEECH', 1)
    else:
        flags += '                OTHER_SWIFT_FLAGS = "$(inherited) -DPOCKET_NATIVE -DPOCKET_SPEECH";\n'
    chunks[index] = flags + chunks[index]
    found += 1
if found < 2:
    raise SystemExit('Missing app target configuration')
project_text = anchor.join(chunks).replace('IPHONEOS_DEPLOYMENT_TARGET = 15.0;', 'IPHONEOS_DEPLOYMENT_TARGET = 16.0;')
subprocess.run([sys.executable, here / 'stage-pack.py', inputs, output / 'PocketPack'], check=True)
for notice in notices:
    shutil.copyfile(notice, output / 'PocketPack' / notice.name)
for file in (here / 'apple/PocketRuntime.swift', here / 'pocket_native.h', archive, voice_lib, here / 'speech/pocket_speech.h'):
    shutil.copyfile(file, output / file.name)
with (output / 'pocket_native.h').open('a') as bridge:
    bridge.write('\n#include "pocket_speech.h"\n')
project.mkdir()
(project / 'project.pbxproj').write_text(project_text)
print(project)
