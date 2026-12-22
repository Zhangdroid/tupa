"""An app needs owner approval, verified bytes and a live reference."""

from hashlib import sha256
from wire import Case


APP = "example.asset"
KIND = APP + ".file"
OTHER = APP + ".alternate"
PATH = "me/apps/" + APP
DECLARED = {"version": 2, "appId": APP,
            "types": {KIND: {"attachments": True}, OTHER: {"attachments": True}}}


class AppAssets(Case):
    def test_scoped_uploads(self):
        self.owner.call("PUT", PATH, DECLARED)
        self.addCleanup(self.owner.delete, PATH)

        def issue(**desired):
            grant = self.owner.post(PATH + "/credentials", {"zoneId": self.zone, **desired}, 201)
            return self.public.as_token(grant["token"])

        token = issue(assetTypes=[KIND])
        old = issue()
        other = issue(assetTypes=[OTHER])
        self.owner.post(PATH + "/credentials", {
            "zoneId": self.zone, "assetTypes": ["tupa.photo"],
        }, 422)
        for data, mime in ((b"photo", "image/jpeg"), (b"audio", "audio/mpeg"),
                           (b"document", "application/pdf")):
            digest = sha256(data).hexdigest()
            path = "assets/" + digest
            payload = {"assetId": digest, "mime": mime}
            self.api.call("PUT", path, data, 201)
            old.get(path, 403)
            old.call("PUT", path, data, 403)
            old.create(KIND, payload, 403)
            token.create(KIND, payload, 403)
            token.call("PUT", path, b"wrong", 422)
            token.get(path, 404)
            token.call("PUT", path, data, 201)
            token.call("PUT", path, data, 201)
            token.get(path, 404)
            record = token.create(KIND, payload)
            self.assertEqual(token.get(path), data)
            token.in_zone(self.personal).get(path, 403)
            self.assertEqual(issue(assetTypes=[KIND]).get(path), data)
            other.get(path, 404)
            other.create(OTHER, payload, 403)
            token.get("assets", 403)
            token.delete(path, 403)
            token.post("assets/uploads", {"hash": digest, "size": len(data)}, 403)
            token.delete("records/" + record["id"], 200)
            token.get(path, 404)
            self.assertEqual(self.api.get(path), data)
        self.owner.call("PUT", PATH, {**DECLARED, "types": {KIND: {}, OTHER: {}}})
        token.call("PUT", path, data, 403)
        self.owner.call("PUT", PATH, DECLARED)
        token.create(KIND, payload, 403)
