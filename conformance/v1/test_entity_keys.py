"""Multi-key candidate selection must agree with explicit pair reviews."""

from wire import Case

PATH = "entities/duplicates/preview"


class EntityKeys(Case):
    def test_duplicate_aliases_updates_and_restoration(self):
        labels = {"aliases": ["old office", "Old   OFFICE", "前台"]}
        records = [self.api.create("tupa.place", {"name": "Gate" if index < 2 else "Gates",
                   "entityV1": labels}) for index in range(3)]
        ids = [row["id"] for row in records]

        def check(count):
            expected = self.api.post(PATH, {"ids": ids})["items"]
            observed = self.api.post(PATH, {"type": "tupa.place"})["items"]
            order = lambda pair: (pair["id"], pair["otherId"])
            self.assertEqual(sorted(observed, key=order), sorted(expected, key=order))
            self.assertEqual(len(observed), count)
            return observed

        first = check(3)
        self.assertCountEqual([entry["basis"] for entry in first], ["name", "alias", "alias"])
        item = first[0]
        self.api.post("entities/" + item["id"] + "/duplicates",
                      {**item["confirmation"], "confirm": True})
        self.assertCountEqual([row["status"] for row in check(3)], ["current", "candidate", "candidate"])
        path = "records/" + ids[2]
        self.api.call("PATCH", path, {"patch": {"entityV1": {"aliases": []}}})
        check(1)
        self.api.call("PATCH", path, {"patch": {"entityV1": labels}})
        check(3)
        self.api.delete(path, 200)
        self.assertEqual(len(self.api.post(PATH, {"type": "tupa.place"})["items"]), 1)
        self.api.call("PATCH", path, {"deleted": False})
        check(3)
