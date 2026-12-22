"""Owner-approved, additive app upgrades across old and new clients."""

from wire import Case


APP = "example.revision"
KIND = APP + ".item"
PATH = "me/apps/" + APP
LEGACY = {"version": 2, "appId": APP, "types": {KIND: {}}}
COUNT = {"type": "integer", "required": True, "initial": 0}
REVISION = {**LEGACY, "revision": 2, "types": {KIND: {"fields": {"count": COUNT}}}}


class Revision(Case):
    def test_lifecycle(self):
        owner = self.owner
        owner.call("PUT", PATH, LEGACY)
        self.addCleanup(owner.delete, PATH)
        owner.call("PUT", PATH, dict(LEGACY, revision=1))
        grant = owner.post(PATH + "/credentials", {"zoneId": self.zone}, 201)
        app = self.public.as_token(grant["token"])
        first = app.create(KIND, {"text": "Original"})
        preset = app.create(KIND, {"count": 9})
        removed = app.create(KIND, {})
        app.delete("records/" + removed["id"], 200)
        unset = app.create(KIND, {"count": 4})
        app.call("PATCH", "records/" + unset["id"], {"unset": ["count"]})
        owner.call("PUT", PATH, REVISION)
        owner.call("PUT", PATH, REVISION)
        for stale in (LEGACY, dict(LEGACY, revision=1), dict(LEGACY, revision=2)):
            owner.call("PUT", PATH, stale, 409)
        owner.call("PUT", PATH, dict(LEGACY, revision=3), 422)
        owner.call("PUT", PATH, dict(REVISION, revision=0), 400)
        invalid = {KIND: {"fields": {"count": dict(COUNT, initial="0")}}}
        owner.call("PUT", PATH, dict(REVISION, types=invalid), 400)
        self.assertEqual(app.create(KIND, {})["payload"], {"count": 0})
        app.create(KIND, {"count": "one"}, 422)
        request = {"revision": 2, "zoneId": self.zone, "confirm": True}
        path = PATH + "/migrate"
        app.post(path, request, (401, 403))
        owner.post(path, dict(request, confirm=False), 400)
        owner.post(path, dict(request, revision=1), 409)
        owner.post(path, dict(request, zoneId=self.other.get("me")["zoneId"]), 404)
        before = app.get("sync")
        self.assertEqual(owner.post(path, request)["changed"], 1)
        after = app.get("sync")
        self.assertEqual(len(after["items"]), len(before["items"]) + 1)
        self.assertEqual(app.get("records/" + first["id"])["payload"],
                         {"text": "Original", "count": 0})
        self.assertEqual(app.get("records/" + preset["id"]), preset)
        self.assertEqual(app.get("records/" + unset["id"])["payload"], {})
        self.assertEqual(owner.post(path, request)["changed"], 0)
        self.assertEqual(app.get("sync"), after)
