"""Calendar days are interpreted in the requested timezone."""

from datetime import datetime, timedelta, timezone
from wire import Case


class Relative(Case):
    def test_day_selection(self):
        def results(q, **options):
            return self.api.post("memory/search", {"q": q, "timeZone": "UTC", **options})

        self.api.create("tupa.event", {"title": "Road test", "start": "2027-03-07T10:30:00Z"})
        self.api.settle()
        for question in ("2027年3月7日驾照考试几点", "Road test 2027-03-07"):
            reply = results(question)
            self.assertEqual(reply["day"], "2027-03-07")
            self.assertEqual(reply["answer"]["localTime"], "10:30")
        for q, offset in (("后天", 2), ("day before yesterday", -2), ("昨日", -1)):
            before = datetime.now(timezone.utc).date()
            result = results(q)
            after = datetime.now(timezone.utc).date()
            self.assertIn(result["day"], [(d + timedelta(days=offset)).isoformat()
                                          for d in (before, after)])
        mixed = results("road test today or tomorrow")
        self.assertNotIn("answer", mixed)
        self.assertNotIn("day", mixed)
        explicit = results("road test today or tomorrow", day="2027-03-07")
        self.assertEqual(explicit["answer"]["state"], "match")
