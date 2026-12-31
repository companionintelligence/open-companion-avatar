"""Build a private Android XR WebView benchmark APK in a temporary directory."""
import json
import os
import subprocess
from pathlib import Path
from zipfile import ZIP_STORED, ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
PACKAGE = 'org.opencompanion.studio.xrqa'
ASSETS = (
    'assets/*.js', 'assets/*.mjs', 'assets/*.css', 'assets/*.woff*',
    'assets/*.png', 'assets/*.webp', 'assets/*.svg', 'assets/*.json',
    'icons/*.*', 'manifest.webmanifest', 'studio/catalog.json', 'assets/avatars/portraits-02/*.webp', 'assets/animations/*.glb',
    'assets/avatars/rocketbox/Female_Adult_07.hd.glb',
    'assets/animations/rocketbox/rocketbox-anims-female.glb',
    'assets/environments/machine-room-02.small.glb', 'assets/environments/studio_small_03_1k.hdr',
)


def external(path):
    path = Path(path).expanduser().resolve()
    if path == ROOT or ROOT in path.parents:
        raise ValueError('Use a private location outside this checkout')
    return path


def fixture_files(head, hair=None, gain=None, orm=None):
    # Only explicitly selected files. Never iterate through the portrait directory.
    files = {'guide.glb': external(head)}
    for name, source in [('guide_hair.glb', hair), ('skin_gain.txt', gain), ('skin_orm.png', orm)]:
        if source:
            files[name] = external(source)
    for name, path in files.items():
        if not path.is_file() or path.suffix.lower() != Path(name).suffix or not path.stat().st_size:
            raise ValueError(f'Expected a nonempty {name} input')
    if sum(path.stat().st_size for path in files.values()) > 24 * 1024 * 1024:
        raise ValueError('The prepared XR pack exceeds 24 MiB')
    return files


def pack(apk, dist, fixtures, dex):
    dist = Path(dist).resolve(strict=True)
    index = dist / 'index.html'
    if index.is_symlink():
        raise ValueError('Use a regular production index')
    page = index.read_text(encoding='utf-8')
    observer = (HERE / 'observe.js').read_text(encoding='utf-8')
    observer = observer.replace('__XR_FIXTURE_NAMES__', json.dumps(list(fixtures)))
    if page.count('</body>') != 1 or '</script>' in observer:
        raise ValueError('Expected a production HTML document')
    page = page.replace('</body>', f'<script>{observer}</script></body>')
    assets = {path for pattern in ASSETS for path in dist.glob(pattern)}
    with ZipFile(apk, 'a', ZIP_STORED) as archive:
        archive.writestr('assets/www/index.html', page)
        for path in sorted(assets):
            if path.is_symlink() or dist not in path.resolve().parents or not path.is_file():
                raise ValueError('Invalid build asset')
            archive.write(path, 'assets/www/' + path.relative_to(dist).as_posix())
        for name, path in fixtures.items():
            archive.write(path, 'assets/www/fixture/' + name)
        archive.write(dex, 'classes.dex')


def build(work, sdk, args, fixtures, password):
    tools = sdk / 'build-tools' / args.build_tools
    android = sdk / 'platforms/android-34/android.jar'
    classes, dex = work / 'classes', work / 'dex'
    classes.mkdir()
    dex.mkdir()
    raw, aligned, apk = (work / name for name in ('raw.apk', 'aligned.apk', 'trial.apk'))
    env = dict(os.environ)
    if env.get('JAVA_HOME'):
        env['PATH'] = str(Path(env['JAVA_HOME']) / 'bin') + os.pathsep + env['PATH']

    def run(*command, **options):
        subprocess.run(command, check=True, env=env, timeout=180, **options)

    run('javac', '--release', '11', '-classpath', android, '-d', classes, HERE / 'DemoActivity.java')
    run(tools / 'd8', '--lib', android, '--min-api', '28', '--output', dex, *classes.rglob('*.class'))
    run(tools / 'aapt2', 'link', '--manifest', HERE / 'AndroidManifest.xml', '-I', android, '-o', raw)
    pack(raw, args.dist, fixtures, dex / 'classes.dex')
    run(tools / 'zipalign', '4', raw, aligned)
    # Dedicated QA key with matching key/store passphrases, supplied on stdin only.
    run(tools / 'apksigner', 'sign', '--ks', external(args.keystore), '--ks-key-alias', args.alias,
        '--ks-pass', 'stdin', '--out', apk, aligned, input=password + '\n', text=True)
    run(tools / 'apksigner', 'verify', apk)
    return apk
