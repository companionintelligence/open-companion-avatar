"""Exercise the actual saved portrait on a disposable Android XR emulator."""
import argparse
import getpass
import json
import os
import re
import secrets
import select
import sys
import subprocess
import tempfile
import time
from pathlib import Path

from build import PACKAGE, build, external, fixture_files


def validate_target(serial, name):
    if not re.fullmatch(r'emulator-[0-9]{4,5}', serial) or int(serial[9:]) > 65535:
        raise ValueError('Specify an emulator serial, never a phone, hardware headset or Wi-Fi address')
    if not re.fullmatch(r'[A-Za-z0-9_.-]{1,100}', name):
        raise ValueError('Specify the exact Android XR virtual device name')


class Simulator:
    def __init__(self, sdk, serial, name):
        validate_target(serial, name)
        self.name = name
        self.adb = [str(sdk / 'platform-tools/adb'), '-s', serial]

    def command(self, *args, timeout=20):
        return subprocess.check_output(self.adb + list(args), text=True, timeout=timeout).strip()

    def verify(self):
        # Never call a mutating command based only on the serial string.
        names = self.command('emu', 'avd', 'name').splitlines()
        if not names or names[0].strip() != self.name:
            raise RuntimeError('Unexpected emulator name')
        if self.command('shell', 'getprop', 'ro.kernel.qemu') != '1':
            raise RuntimeError('Target is not an emulator')
        if 'android xr' not in self.command('shell', 'getprop', 'ro.product.model').lower():
            raise RuntimeError('Expected an Android XR system image')
        if self.command('shell', 'getprop', 'sys.boot_completed') != '1':
            raise RuntimeError('Wait for the emulator to boot')

    def installed(self):
        # pm path exits non-zero for an absent app on some Android releases.
        listing = self.command('shell', 'pm', 'list', 'packages', '-f', PACKAGE)
        return next((line for line in listing.splitlines() if line.endswith('=' + PACKAGE)), '')

    def process(self):
        return self.command('shell', 'pidof ' + PACKAGE + ' || true')

    def trial(self, tag):
        self.verify()
        self.command('shell', 'am', 'force-stop', PACKAGE)
        if self.process():
            raise RuntimeError('QA app did not stop')
        with subprocess.Popen(self.adb + ['logcat', '-v', 'raw', '-T', '100', '-s', 'XRPortrait:I'],
                              stdout=subprocess.PIPE, bufsize=0) as log:
            try:
                # Include ADB dispatch, process startup, WebView and the visual draw acknowledgement.
                begin = time.monotonic()
                with subprocess.Popen(self.adb + ['shell', 'am', 'start', '-n', PACKAGE + '/.DemoActivity',
                                                 '--es', 'trial', tag], stdout=subprocess.DEVNULL) as launch:
                    try:
                        result = receive(log.stdout, tag, begin, launch)
                        if self.process() != str(result['pid']):
                            raise RuntimeError('QA app exited or changed process')
                        return result
                    finally:
                        if launch.poll() is None:
                            launch.terminate()
            finally:
                log.terminate()


def receive(stream, trial, begin, launch=None):
    expected = 'pinned' if trial.startswith('pin-') else 'ready'
    events = {}
    result = None
    data = b''
    end = begin + (420 if expected == 'pinned' else 180)
    while time.monotonic() < end:
        if launch and launch.poll() not in (None, 0):
            raise RuntimeError('Activity start failed')
        if not select.select([stream], [], [], 1)[0]:
            continue
        block = os.read(stream.fileno(), 32768)
        if not block:
            raise RuntimeError('Log stream disconnected')
        data += block
        while b'\n' in data:
            row, data = data.split(b'\n', 1)
            try:
                event = json.loads(row)
            except ValueError:
                continue
            if not isinstance(event, dict) or event.get('trial') != trial:
                continue
            kind = event['event']
            if kind in ('miss', 'failed'):
                raise RuntimeError('Activity reported a failure')
            if kind == 'timeline' and result:
                result['timeline'] = json.loads(event['detail'])
                return result
            if kind in ('start', 'loading', 'drawn', 'ready', 'pinned'):
                events[kind] = event
            if kind != expected:
                continue
            host = round((time.monotonic() - begin) * 1000, 2)
            if expected == 'pinned':
                return {'pid': event['pid'], 'setupMs': host}
            if any(events[k]['pid'] != event['pid'] for k in ('start', 'loading', 'drawn')):
                raise RuntimeError('Mixed process events')
            result = {
                'hostMs': host, 'pid': event['pid'], 'processMs': event['elapsed'],
                'activityMs': events['start']['elapsed'], 'loadingMs': events['loading']['elapsed'],
                'webDrawMs': int(events['drawn']['detail']), 'nativeDrawMs': events['drawn']['elapsed']
            }
            # Collect diagnostic marks after the measured interval, if supported.
            end = time.monotonic() + 5
    if result:
        return result
    raise TimeoutError('No visual acknowledgement')


def verdict(rows, planned, limit):
    pids = set()
    for row in rows:
        valid = False
        if 'error' not in row and row.get('pid') and row['pid'] not in pids:
            valid = (0 < row['hostMs'] < limit and
                     0 <= row['activityMs'] <= row['loadingMs'] <= row['nativeDrawMs'] <= row['processMs'] < limit and
                     0 < row['webDrawMs'] <= row['nativeDrawMs'])
            pids.add(row['pid'])
        row['passed'] = valid
    passed = sum(r['passed'] for r in rows)
    return {'passed': passed, 'planned': planned, 'misses': planned - passed,
            'limitMs': limit, 'ok': planned > 0 and len(rows) == passed == planned, 'trials': rows}


def restored(row):
    """Require the saved portrait, not just a fast draw of the default avatar."""
    timeline = row.get('timeline')
    if not isinstance(timeline, dict) or timeline.get('androidXR') is not True:
        return False
    marks = timeline.get('marks')
    if not isinstance(marks, list):
        return False
    names = [entry[0] for entry in marks if isinstance(entry, list) and len(entry) == 2]
    return ('studio:portrait-read' in names and 'studio:portrait-drawn' in names
            and names.index('studio:portrait-read') < names.index('studio:portrait-drawn'))


def exercise(sim, apk, count, limit, report, *, fresh_installs=False):
    sim.verify()
    token = secrets.token_hex(8)
    rows = []
    summary = verdict(rows, count, limit)
    installed = None

    def install_and_save(sequence):
        nonlocal installed
        if sim.installed():
            raise RuntimeError('QA package already installed. Use a fresh disposable AVD.')
        status = sim.command('install', '--no-incremental', str(apk), timeout=180)
        if 'Success' not in status.splitlines():
            raise RuntimeError('Installation failed')
        installed = sim.installed()
        if not installed.startswith('package:'):
            raise RuntimeError('Package was not installed')
        return sim.trial(f'pin-{token}-{sequence}')

    def uninstall():
        nonlocal installed
        if installed:
            owned, installed = installed, None
            sim.verify()
            if owned != sim.installed():
                raise RuntimeError('Package changed during the run. Review the temporary AVD.')
            if 'Success' not in sim.command('uninstall', PACKAGE, timeout=90).splitlines():
                raise RuntimeError('Could not remove the private QA app. Discard the temporary AVD.')

    setup = None
    try:
        for index in range(count):
            if setup is None or fresh_installs:
                setup = install_and_save(index + 1)
                # The very next trial force-stops the process. No settling delay,
                # screenshot, report write or warm-up is allowed between the two.
            tag = f'draw-{token}-{index + 1}'
            try:
                row = sim.trial(tag)
            except (RuntimeError, OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError) as error:
                row = {'error': type(error).__name__}
            if fresh_installs:
                row['setupMs'] = setup['setupMs']
                row['setupPid'] = setup.get('pid')
                if 'error' not in row and (not restored(row) or not row['setupPid']
                                           or row['setupPid'] == row.get('pid')):
                    row['error'] = 'MissingColdRestore'
                uninstall()
            rows.append(row)
            summary = verdict(rows, count, limit)
            if fresh_installs:
                summary['freshInstalls'] = True
                summary['setupPassed'] = sum(0 < r['setupMs'] < limit for r in rows)
                summary['ok'] = summary['ok'] and summary['setupPassed'] == count
            else:
                summary['setupMs'] = setup['setupMs']
            report.write_text(json.dumps(summary, indent=2))
            print(f'{index + 1}/{count}', row, flush=True)
        return summary['ok']
    finally:
        try:
            uninstall()
        finally:
            report.write_text(json.dumps(summary, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('serial', 'avd', 'head', 'dist', 'keystore', 'alias', 'report'):
        parser.add_argument('--' + name, required=True)
    for name in ('hair', 'gain', 'orm'):
        parser.add_argument('--' + name)
    parser.add_argument('--build-tools', default='36.0.0')
    parser.add_argument('--fresh-installs', action='store_true',
                        help='Reinstall, pin and force-stop immediately for each launch. Also gate setup time.')
    parser.add_argument('--trials', type=int, default=5)
    parser.add_argument('--limit-ms', type=int, default=2000)
    parser.add_argument('--confirm-private-qa', action='store_true', required=True)
    args = parser.parse_args()
    if not 1 <= args.trials <= 50 or args.limit_ms <= 0:
        parser.error('Specify 1–50 trials and a positive duration')
    if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', args.build_tools):
        parser.error('Expected a numeric Android build-tools version')
    if not external(args.keystore).is_file():
        parser.error('Provide a dedicated QA keystore outside the checkout')
    sdk = Path(os.environ['ANDROID_HOME'])
    sim = Simulator(sdk, args.serial, args.avd)
    fixtures = fixture_files(args.head, args.hair, args.gain, args.orm)
    report = external(args.report)
    sim.verify()
    if report.exists():
        parser.error('Choose a new report path')
    os.umask(0o077)
    if not sys.stdin.isatty():
        parser.error('Run from an interactive terminal for the QA keystore prompt')
    password = getpass.getpass('QA keystore password: ')
    with tempfile.TemporaryDirectory(prefix='avatar-xr-') as tmp:
        apk = build(Path(tmp), sdk, args, fixtures, password)
        report.touch(exist_ok=False)
        passed = exercise(sim, apk, args.trials, args.limit_ms, report, fresh_installs=args.fresh_installs)
    raise SystemExit(0 if passed else 1)


if __name__ == '__main__':
    main()
