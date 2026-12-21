"""Scoped annotation values live only in Personal. A projection remains read-only."""

import json
from wire import Case


class ProjectionNotes(Case):
    def test_personal_annotation_is_separate_from_the_source(self):
        key = "a" * 64
        data = {"namespace": "b" * 64, "revision": "c" * 64, "values": {"note": "privateMarker"}}
        note = {"key": key, "annotationV1": data}
        result = self.owner.create("tupa.projectionNote", note)
        self.assertEqual(result["payload"], note)
        self.assertEqual(result["zoneId"], self.personal)
        self.api.create("tupa.projectionNote", note, 403)
        self.other.get("records/" + result["id"], 404)
        self.assertNotIn("privateMarker", json.dumps(self.api.get("sync")))
        for change in [{"revision": "bad"}, {"namespace": "bad"}, {"values": {"place": "source"}}]:
            self.owner.create("tupa.projectionNote", {**note, "annotationV1": {**data, **change}}, 400)
        self.owner.create("tupa.projectionNote", {"key": key, "note": "legacy"})
