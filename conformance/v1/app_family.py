"""A separate fresh account for the many-app scenario. Uses only public HTTP."""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wire import Case


def populate(test, owner, zone):
    rows, clients = [], []
    for i in range(100):
        app = "app.family" + str(i)
        kind = app + ".item"
        path = "me/apps/" + app
        owner.call("PUT", path, {
            "version": 2, "appId": app,
            "types": {kind: {
                "title": "title", "shares": ["title"], "memory": "note",
                "fields": {"title": {"type": "text", "required": True}, "count": {"type": "integer"}},
                "creates": {"label": "Journal", "fields": ["title", "count"]},
            }},
        })
        # Issue 30 independent credentials. Use the owner for the remaining
        # synthetic writes to stay within the normal credential issue rate.
        client = owner
        if i < 30:
            grant = owner.post(path + "/credentials", {"zoneId": zone}, 201)
            client = owner.as_token(grant["token"])
            clients.append(client)
        doc = client.create(kind, {"title": "Sample " + str(i), "count": i, "note": "Private"})
        op = {"id": doc["id"], "op": "01890a5d-ac96-774b-bcce-" + str(i).zfill(12),
              "patch": {"count": 1000 + i}}
        one = client.post("sync", {"operations": [op]})
        test.assertEqual(client.post("sync", {"operations": [op]}), one)
        test.assertEqual(one["items"][0]["payload"], {**doc["payload"], "count": 1000 + i})
        rows.append(one["items"][0])
    test.assertEqual(len(owner.get("me/apps")["items"]), 100)
    test.assertEqual(owner.get("me/memory-rules")["items"], [])
    return rows, clients


def verify(test, owner, saved):
    rows, clients = saved
    for i, client in enumerate(clients):
        items = client.get("sync")["items"]
        test.assertEqual(len(items), 2)
        test.assertEqual(items[1]["record"], rows[i])
        test.assertEqual(items[0]["record"]["type"], rows[i]["type"])
        client.get("records/" + rows[i + 1]["id"], 404)
        client.post("memory/search", {"q": "Private"}, 403)
    for row in rows:
        test.assertEqual(owner.get("records/" + row["id"]), row)
    owner.delete("me/apps/app.family0")
    clients[0].get("sync", 401)
    test.assertEqual(owner.get("records/" + rows[0]["id"]), rows[0])
    test.assertEqual(len(owner.get("me/apps")["items"]), 99)


class AppFamily(Case):
    def test_family(self):
        verify(self, self.owner, populate(self, self.owner, self.personal))


if __name__ == "__main__":
    Case.provision()
    unittest.main()
