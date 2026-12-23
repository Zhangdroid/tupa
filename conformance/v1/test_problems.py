"""Apps say what broke, without a word of a person. The administrator reads it, counted together."""

import time

from wire import Case

REPORT = {
    "app": "garden", "platform": "web", "version": "1.0", "system": "Firefox 140, Linux",
    "kind": "error", "name": "TypeError", "message": "is not a function",
    "frames": ["apps/garden/src/plant.tsx:20:8"], "count": 2,
}


class Problems(Case):
    def report(self, **change):
        return {"items": [{**REPORT, "at": int(time.time() * 1000), **change}]}

    def found(self):
        return [one for one in self.owner.get("me/problems")["items"]
                if one["report"]["app"] == "garden"]

    def test_the_same_problem_is_counted(self):
        self.owner.post("me/problems", self.report(), 204)
        self.other.post("me/problems", self.report(version="1.1"), 204)
        (one,) = self.found()
        self.assertEqual(one["count"], 4)
        self.assertEqual(one["report"]["version"], "1.1")
        self.assertLessEqual(one["firstAt"], one["lastAt"])
        self.assertNotIn("other", str(one))
        self.api.call("DELETE", "me/problems/" + one["id"], None, 204)
        self.assertEqual(self.found(), [])

    def test_it_takes_no_words_and_no_addresses(self):
        for change in ({"message": 'Unexpected "Dinner with Mia"'}, {"note": "Dinner"},
                       {"frames": ["https://home.example/?token=a%20b"]}, {"app": "server"}):
            self.owner.post("me/problems", self.report(**change), 400)
        self.assertEqual(self.found(), [])

    def test_only_the_administrator_reads(self):
        self.public.get("me/problems", 401)
        self.other.get("me/problems", 403)
