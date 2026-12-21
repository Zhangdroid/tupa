"""Collections use ordinary records and direct, same-zone member links."""

from wire import Case

MEMBER = "tupa.entity.v1.collectionMember"


class Collections(Case):
    def setUp(self):
        super().setUp()
        self.group = self.api.create("tupa.collection", {
            "title": "Field research", "tags": ["临时", "Spring"],
            "collectionV1": {"favorite": True, "position": 4},
        })
        self.book = self.api.create("tupa.book", {"title": "Local flowers"})

    def membership(self, target, group=None, **changes):
        return {"kind": MEMBER, "origin": "manual", "from": (group or self.group)["id"],
                "to": target["id"], "tags": ["Review"],
                "collectionV1": {"favorite": False, "position": 1}, **changes}

    def test_member_order_membership_scope_and_restore(self):
        place = self.api.create("tupa.place", {"name": "Park"})
        note = self.note()
        path = "records/" + self.group["id"]

        def listed():
            return {row["record"]["id"]: row["relation"] for row in self.api.get(path + "/related")["items"]}

        links = {}
        for record in (self.book, place, note):
            link = self.membership(record)
            source = MEMBER + ":" + link["from"] + ":" + link["to"]
            links[record["id"]] = self.api.create("tupa.relation", link, source=source)
            self.api.create("tupa.relation", link, source=source, status=409)
        self.assertEqual(listed(), links)
        book = self.book["id"]
        link_path = "records/" + links[book]["id"]
        style = {"favorite": True, "position": 0}
        self.api.call("PATCH", link_path, {"patch": {"collectionV1": style, "tags": ["New"]}})
        self.assertEqual(listed()[book]["payload"]["collectionV1"], style)
        self.assertEqual(listed()[book]["payload"]["tags"], ["New"])
        self.assertEqual(self.api.get("records/" + book), self.book)
        self.api.delete(link_path, 200)
        self.assertNotIn(book, listed())
        self.api.call("PATCH", link_path, {"deleted": False})
        self.assertIn(book, listed())
        self.api.delete("records/" + book, 200)
        self.assertNotIn(book, listed())
        self.api.call("PATCH", "records/" + book, {"deleted": False})
        self.assertIn(book, listed())
        self.api.delete(path, 200)
        self.assertEqual(self.api.get("records/" + book + "/related")["items"], [])
        self.assertEqual(self.api.get("records/" + note["id"]), note)
        self.api.call("PATCH", path, {"deleted": False})
        self.assertEqual(set(listed()), set(links))

    def test_reserved_member_validation_preserves_custom_relations(self):
        old = self.api.create("tupa.collection", {"title": "Old folder", "custom": True})
        person = self.api.create("tupa.person", {"name": "Not a supported item"})
        outside = self.owner.create("tupa.book", {"title": "Elsewhere"})
        for link in (self.membership(old), self.membership(person), self.membership(outside),
                     self.membership(self.book, group=person), self.membership(self.group)):
            self.api.create("tupa.relation", link, 422)
        for style in ({"favorite": "yes"}, {"position": 1.5}, {"position": -1}, {"script": "X"}):
            self.api.create("tupa.collection", {"title": "Invalid", "collectionV1": style}, 400)
            self.api.create("tupa.relation", self.membership(self.book, collectionV1=style), 400)
        self.api.create("tupa.relation", self.membership(self.book, tags=[" "]), 400)
        self.api.create("tupa.relation", self.membership(self.book, origin="ai", evidence="X",
                        confidence=1), 400)
        custom = self.membership(person, group=old, kind="example.member", collectionV1={"other": 7})
        self.assertEqual(self.api.create("tupa.relation", custom)["payload"], custom)
        self.other.in_zone(self.zone).create("tupa.relation", self.membership(self.book), 404)
