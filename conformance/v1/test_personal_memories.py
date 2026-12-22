"""Account boundaries for private, durable AI inferences. No provider is required."""

from wire import Case


class PersonalMemories(Case):
    def test_private_scope(self):
        query = "me/personal-memories/query"
        rules = "me/memory-rules"
        self.public.get(rules, 401)
        for scope in ("read", "write"):
            key = self.other.post("me/tokens", {"scope": scope}, 201)
            scoped = self.public.as_token(key["token"])
            scoped.get(rules, 403)
            scoped.post(query, {"ruleId": self.zone}, 403)
            scoped.delete("me/personal-memories/" + self.zone, 403)
            scoped.delete(rules + "/" + self.zone, 403)
            scoped.post(rules, {}, 403)
            scoped.post(rules + "/" + self.zone + "/retry", {}, 403)
            self.other.delete("me/tokens/" + key["id"])
        self.assertEqual(self.other.post(query, {"ruleId": self.zone}), {"items": []})
        self.owner.post(query, {"ruleId": self.zone, "limit": 51}, 400)
        self.owner.post(query, {"ruleId": self.zone, "zoneId": self.zone}, 400)

    def test_explicit_binding(self):
        body = {"zoneId": self.zone, "type": "tupa.note", "confirm": True,
                "model": {"id": "absent", "protocol": "fixture", "model": "none"},
                "includeExisting": False}
        for change in ({"type": "tupa.expense"}, {"confirm": False}, {"model": "default"},
                       {"includeExisting": 1}, {"autoApprove": True}):
            self.owner.post("me/memory-rules", dict(body, **change), 400)
        custom = dict(body, type="example.garden.entry", field="reflection")
        for invalid in (dict(body, field="content"), dict(body, type=custom["type"]),
                        dict(custom, field="details.secret"), dict(custom, type="tupa.task")):
            self.owner.post("me/memory-rules", invalid, 400)
        self.owner.post("me/memory-rules", custom, 422)
        self.owner.post("me/memory-rules", body, 422)
        self.assertFalse(any(rule["zoneId"] == self.zone
                             for rule in self.owner.get("me/memory-rules")["items"]))
