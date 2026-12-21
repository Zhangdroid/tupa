"""Select existing v1 HTTP assertions without importing the implementation under test."""

from pathlib import Path
import secrets
import sys
import threading
import unittest
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[1] / 'conformance/v1')]
from service import experiment
from wire import Case, Client
from sync_scenario import simulate

PROFILE = [
    'test_wire_profile.WireProfile',
    'test_data.Records.test_envelope_and_payload',
    'test_data.Sync',
    'test_data.Portability.test_operation_and_record_ids_are_local_to_a_zone',
    'test_data.Portability.test_simultaneous_duplicate_submission_produces_one_change',
    'test_data.Portability.test_rejected_operation_does_not_replace_a_receipt',
    'test_data.Portability.test_source_identity_and_type_are_immutable',
    'test_expected.ConditionalWrites',
    'test_sync_faults.SyncFaults',
]


class Isolation(Case):
    def test_long_trace(self):
        report = simulate(self.api, seed=1729, rounds=512)
        self.assertEqual(report['events'], 4104)
        self.assertEqual(report['partialFailures'], 128)
        self.assertEqual(report['traceSha256'],
                         'e54737a8ef9cf3881ac2bfe63d9f9ed51ee2039b36a709eb6e3e8117b38f5720')

    def test_credential_cannot_cross_accounts(self):
        record = self.note()
        for path in ('sync', 'records', 'records/' + record['id']):
            self.other.in_zone(self.zone).get(path, 404)
            self.public.in_zone(self.zone).get(path, 401)
        self.other.in_zone(self.zone).delete('records/' + record['id'], 404)
        self.assertEqual(self.api.get('records/' + record['id']), record)


if __name__ == '__main__':
    keys = [secrets.token_hex(32) for _ in range(2)]
    with experiment(keys) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            Case.public = Client(urlsplit('http://127.0.0.1:' + str(server.server_port)))
            Case.owner, Case.other = (Case.public.as_token(key) for key in keys)
            tests = unittest.defaultTestLoader.loadTestsFromNames(PROFILE)
            tests.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(Isolation))
            result = unittest.TextTestRunner(verbosity=2).run(tests)
            if not result.wasSuccessful() or result.skipped or result.testsRun < 20:
                raise SystemExit(1)
        finally:
            server.shutdown()
            thread.join()
