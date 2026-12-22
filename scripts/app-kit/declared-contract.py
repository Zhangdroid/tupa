"""Run the generated app's declaration against any fresh disposable Tupa service."""

import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from wire import Case


class DeclaredApplication(Case):
    def test_generated_app(self):
        manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf8"))
        examples = json.loads((ROOT / "examples.json").read_text(encoding="utf8"))
        path = "me/apps/" + manifest["appId"]
        self.owner.call("PUT", path, manifest)
        self.assertEqual(self.owner.get("me/memory-rules")["items"], [])
        grant = self.owner.post(path + "/credentials", {"zoneId": self.zone}, 201)
        app = self.public.as_token(grant["token"])
        self.assertFalse(grant["allowMemory"] or grant["allowMcp"])
        app.post("memory/search", {"q": "Cadenza"}, 403)
        app.rpc(status=403)
        hidden = self.note("Unrelated")
        app.get("records/" + hidden["id"], 404)
        rows = {}
        access = []
        for kind, spec in manifest["types"].items():
            with self.subTest(kind=kind):
                row = app.create(kind, examples[kind])
                rows[kind] = row
                route = "records/" + row["id"]
                self.assertEqual(app.get(route)["payload"], examples[kind])
                self.other.in_zone(self.zone).get(route, 404)
                if spec.get("fields"):
                    key = next(iter(spec["fields"]))
                    app.call("PATCH", route, {"patch": {key: None}}, 422)
                if spec["shares"]:
                    access.append({"type": kind, "fields": spec["shares"]})
        self.assertCountEqual([i["record"]["id"] for i in app.get("sync?limit=100")["items"]],
                              [row["id"] for row in rows.values()])
        if access:
            reader = "me/apps/example.reader"
            self.owner.call("PUT", reader, {"version": 2, "appId": "example.reader",
                                            "access": access})
            token = self.owner.post(reader + "/credentials",
                                    {"zoneId": self.zone, "access": access}, 201)["token"]
            other = self.public.as_token(token)
            for entry in access:
                kind = entry["type"]
                other.get("records/" + rows[kind]["id"], 404)
                item, = other.get("app/shared?type=" + kind)["items"]
                self.assertEqual(item["values"], {k: examples[kind][k] for k in entry["fields"]})
        self.owner.delete(path)
        app.get("sync", 401)
        if access:
            other.get("app/shared?type=" + access[0]["type"], 403)
        for row in rows.values():
            self.assertEqual(self.api.get("records/" + row["id"]), row)


if __name__ == "__main__":
    Case.provision()
    unittest.main()
