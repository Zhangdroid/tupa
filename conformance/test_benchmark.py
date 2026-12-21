import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import benchmark


def sample():
    return dict(version=1, records=76, workload='a'*64,
                samples=dict(push=8, pull=1, retry=8, get=8),
                metrics=dict.fromkeys(benchmark.MEASURES, 100))


class Comparison(unittest.TestCase):
    def test_directions_and_budget(self):
        base = sample()
        candidate = copy.deepcopy(base)
        candidate['metrics'].update(getP95Ms=125, pushP95Ms=130, writesPerSecond=70)
        result = benchmark.compare(base, candidate, 25)
        self.assertEqual(result['regressions'], ['pushP95Ms', 'writesPerSecond'])
        self.assertEqual(result['changePercent']['writesPerSecond'], -30)

    def test_rejects_mismatched_reports(self):
        for key, value in [('records', 7), ('workload', 'b'*64), ('samples', {}),
                           ('metrics', {}), ('version', True)]:
            with self.assertRaises(ValueError):
                benchmark.compare(sample(), dict(sample(), **{key: value}), 5)
        for value in (0, False, float('nan'), float('inf'), -2, 99):
            other = sample()
            other['metrics']['getP95Ms'] = value
            with self.assertRaises(ValueError):
                benchmark.compare(sample(), other, 0)

    def test_medians_do_not_hide_changes_to_the_workload(self):
        spike = sample()
        spike['metrics']['pushP95Ms'] = 900
        left, right = [sample()] * 3, [sample(), sample(), spike]
        self.assertEqual(benchmark.compare(left, right, 25)['regressions'], [])
        self.assertEqual(benchmark.compare(left, [spike, spike, sample()], 25)['regressions'],
                         ['pushP95Ms'])
        for data in [[], right[:2], right[:2] + [dict(sample(), records=100)]]:
            with self.assertRaises(ValueError):
                benchmark.compare(left, data, 25)

    def test_cli_redacts_untrusted_report_fields(self):
        with tempfile.TemporaryDirectory() as temp:
            p = Path(temp) / 'private.json'
            for data, expected in [(dict(sample(), account='private'), 0), ({'private': True}, 1)]:
                p.write_text(json.dumps(data))
                proc = subprocess.run([sys.executable, '-I', '-B', benchmark.__file__, '--compare', p, p],
                                      capture_output=True)
                self.assertEqual(proc.returncode, expected)
                self.assertNotIn(b'private', proc.stdout + proc.stderr)


if __name__ == '__main__':
    unittest.main()
