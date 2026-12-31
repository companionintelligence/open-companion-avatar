import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, call, patch
from xml.etree import ElementTree
from zipfile import ZipFile

from benchmark import Simulator, exercise, receive, validate_target, verdict
from build import HERE, PACKAGE, ROOT, external, fixture_files, pack


def timing(pid=11, host=1243, process=1205):
    return dict(pid=pid, hostMs=host, processMs=process, activityMs=88, loadingMs=120,
                nativeDrawMs=1200, webDrawMs=998)


class Startup(unittest.TestCase):
    def test_refuse_physical_and_unverified_devices(self):
        for serial in ('', 'abc123', '192.0.2.1:5555', 'emulator-5554;reboot'):
            with self.assertRaises(ValueError):
                validate_target(serial, 'XR_Glasses')
        sim = Simulator(Path('/sdk'), 'emulator-5554', 'XR_Glasses')
        for responses in (['other'], ['XR_Glasses', '0'], ['XR_Glasses', '1', 'Phone']):
            sim.command = Mock(side_effect=responses)
            with self.assertRaises(RuntimeError):
                sim.verify()
            self.assertTrue(all(c.args[0] != 'install' for c in sim.command.call_args_list))

    def test_exact_installed_package_name(self):
        sim = Simulator(Path('/sdk'), 'emulator-5554', 'XR_Glasses')
        sim.command = Mock(return_value='package:/other=' + PACKAGE + 'extra')
        self.assertEqual(sim.installed(), '')
        sim.command.return_value = 'package:/install/a==/base.apk=' + PACKAGE
        self.assertEqual(sim.installed(), sim.command.return_value)

    def test_no_unattended_overwrite(self):
        sim = Mock()
        sim.installed.return_value = 'package:preexisting'
        with self.assertRaises(RuntimeError):
            exercise(sim, 'qa.apk', 3, 2000, Mock())
        sim.command.assert_not_called()

    def test_strict_budget_and_unique_processes(self):
        self.assertTrue(verdict([timing()], 1, 2000)['ok'])
        for row in (timing(host=2000), timing(process=2000), timing(host=-1)):
            self.assertEqual(verdict([row], 1, 2000)['misses'], 1)
        self.assertEqual(verdict([timing(), timing()], 2, 2000)['misses'], 1)
        self.assertEqual(verdict([timing(), {'error': 'timeout'}], 3, 2000)['misses'], 2)

    def test_attempted_failures_count_and_cleanup(self):
        sim, report = Mock(), Mock()
        sim.installed.side_effect = ['', 'package:ours', 'package:ours']
        sim.command.return_value = 'Success'
        sim.trial.side_effect = [{'setupMs': 8400}, TimeoutError(), timing(), timing(pid=12)]
        with patch('builtins.print'):
            self.assertFalse(exercise(sim, 'qa.apk', 3, 2000, report))
        saved = json.loads(report.write_text.call_args.args[0])
        self.assertEqual((saved['passed'], saved['misses'], saved['setupMs']), (2, 1, 8400))
        self.assertIn(call('uninstall', PACKAGE, timeout=90), sim.command.call_args_list)

    def test_failed_setup_blocks_all_and_preserves_changed_install(self):
        sim, report = Mock(), Mock()
        sim.installed.side_effect = ['', 'package:ours', 'package:other']
        sim.command.return_value = 'Success'
        sim.trial.side_effect = TimeoutError()
        with self.assertRaisesRegex(RuntimeError, 'Package changed'):
            exercise(sim, 'qa.apk', 3, 2000, report)
        self.assertEqual(json.loads(report.write_text.call_args.args[0])['misses'], 3)
        self.assertNotIn(call('uninstall', PACKAGE, timeout=90), sim.command.call_args_list)

    def test_only_new_drawn_then_ready_counts(self):
        def stream(events):
            read, write = os.pipe()
            with os.fdopen(write, 'w') as file:
                for event, elapsed, tag in events:
                    print(json.dumps(dict(event=event, trial=tag, elapsed=elapsed, pid=22, detail='220')), file=file)
            with os.fdopen(read, 'rb') as file:
                return receive(file, 'mine', time.monotonic() - 1)
        events = [('ready', 1200, 'different'), ('start', 215, 'mine'),
                  ('loading', 280, 'mine'), ('drawn', 550, 'mine')]
        with self.assertRaises(RuntimeError):
            stream(events)
        with self.assertRaises(RuntimeError):
            stream(events + [('miss', 565, 'mine'), ('ready', 590, 'mine')])
        result = stream(events + [('ready', 590, 'mine'), ('timeline', 595, 'mine')])
        self.assertTrue(verdict([result], 1, 2000)['ok'])

    def test_network_and_permission_free_manifest(self):
        manifest = ElementTree.parse(HERE / 'AndroidManifest.xml')
        self.assertEqual(manifest.findall('uses-permission'), [])
        self.assertEqual(manifest.getroot().get('package'), PACKAGE)

    def test_only_explicit_external_fixture(self):
        with self.assertRaises(ValueError):
            external(ROOT / 'secret.glb')
        with tempfile.TemporaryDirectory() as folder:
            temp = Path(folder)
            head = temp / 'local.glb'
            head.write_bytes(b'fixture')
            (temp / 'local_hair.glb').write_bytes(b'unselected')
            dist = temp / 'dist'
            dist.mkdir()
            (dist / 'index.html').write_text('<body></body>')
            (dist / 'private.txt').write_text('private')
            (dist / 'assets').mkdir()
            (dist / 'assets' / 'machineReflections-test.png').write_bytes(b'fixture')
            dex = temp / 'test.dex'
            dex.write_bytes(b'classes')
            pack(temp / 'qa.apk', dist, fixture_files(head), dex)
            with ZipFile(temp / 'qa.apk') as archive:
                self.assertEqual(set(archive.namelist()), {'assets/www/index.html', 'classes.dex',
                                 'assets/www/fixture/guide.glb', 'assets/www/assets/machineReflections-test.png'})
                self.assertNotIn(b'__XR_FIXTURE_NAMES__', archive.read('assets/www/index.html'))


if __name__ == '__main__':
    unittest.main()
