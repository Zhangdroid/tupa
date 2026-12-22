"""Small, labeled, synthetic workloads for automatic identity and graph reads."""

import json

from wire import Case


def link(api, source, target, kind, origin="manual"):
    payload = {"from": source, "to": target, "kind": "tupa.entity.v1." + kind,
               "origin": origin}
    if origin == "ai":
        payload.update(confidence=0.99, evidence="Synthetic prediction")
    return api.create("tupa.relation", payload)["id"]


def person(api, name, email, origin="manual"):
    key = api.create("tupa.person", {"name": name})["id"]
    contact = api.create("tupa.contact", {"name": name, "email": email})["id"]
    edge = link(api, contact, key, "identity", origin) if origin else None
    return key, contact, edge


class EntityQuality(Case):
    def score(self, metric, observations, *, diagnostic=False):
        tp = fp = fn = empty = abstained = 0
        errors = []
        for case, expected, actual in observations:
            found = set(actual)
            hits = len(expected & found)
            tp += hits
            # Extra copies are false positives too.
            fp += len(actual) - hits
            fn += len(expected) - hits
            if not expected:
                empty += 1
                abstained += int(not actual)
            if expected != found or len(actual) != len(found):
                errors.append(case)
        self.metrics[metric] = {
            "cases": len(observations), "emptyCases": empty, "correctEmpty": abstained,
            "tp": tp, "fp": fp, "fn": fn,
            "precision": tp / (tp + fp) if tp + fp else 0,
            "recall": tp / (tp + fn) if tp + fn else 0,
            "f1": 2 * tp / (2 * tp + fp + fn) if tp else 0,
        }
        self.assertGreater(tp + fn, 0)
        self.assertGreater(empty, 0)
        if diagnostic:
            self.metrics[metric]["mismatches"] = errors
        else:
            self.assertEqual(errors, [], metric)

    def test_identity_quality(self):
        a = self.api
        b, c = [self.owner.in_zone(self.owner.post(
            "zones", {"name": self.id() + suffix}, 201)["id"]) for suffix in ("-b", "-c")]
        observations = []

        def observe(case, root, zones, *expected):
            page = self.owner.post("me/people/graph", {
                "zoneId": root[0], "personId": root[1], "zoneIds": zones,
            })
            self.assertNotIn("@example.test", json.dumps(page))
            members = page["members"]
            actual = [(row["graph"]["entity"]["zoneId"], row["graph"]["entity"]["id"])
                      for row in members]
            self.assertEqual(actual[0], root)
            observations.append((case, set(expected), actual[1:]))

        # Labels are explicit policy decisions, independent of the host's normalizer.
        pairs = [
            ("ascii", "Ada", "ADA", True),
            ("compatibility", "Lin", "ＬＩＮ", True),
            ("whitespace", "Mei Lin", "Mei   Lin", True),
            ("canonical", "René", "Rene\u0301", True),
            ("han", "林雨", "林雨", True),
            ("accent", "René", "Rene", False),
            ("punctuation", "Min-Ji", "Min Ji", False),
            ("order", "Lin Hui", "Hui Lin", False),
            ("lookalike", "Alex", "\u0410lex", False),  # Cyrillic first letter
        ]
        both = [a.zone, b.zone]
        for label, left, right, match in pairs:
            email = label + "@example.test"
            first = (a.zone, person(a, left, email)[0])
            second = (b.zone, person(b, right, email)[0])
            observe(label, first, both, *([second] if match else []))
            observe(label + "-reverse", second, both, *([first] if match else []))

        for label, origin, other_email in [
            ("different-address", "manual", "other@example.test"),
            ("address-case", "manual", "ADDRESS-CASE@example.test"),
            ("unlinked", None, None),
            ("imported", "import", None),
            ("inferred", "ai", None),
        ]:
            email = label + "@example.test"
            first = (a.zone, person(a, "Lee", email)[0])
            person(b, "Lee", other_email or email, origin)
            observe(label, first, both)

        email = "same@example.test"
        first = (a.zone, person(a, "Kim", email)[0])
        key, contact, edge = person(b, "Kim", email)
        second = (b.zone, key)
        third = (c.zone, person(c, "Kim", email)[0])
        all_zones = [a.zone, b.zone, c.zone]
        observe("all", first, all_zones, second, third)
        observe("unselected", first, both, second)
        isolation = {"zoneId": b.zone, "personId": key}
        self.owner.post("me/people/isolation", dict(isolation, isolated=True), 204)
        observe("isolation", first, all_zones, third)
        observe("isolated-root", second, all_zones)
        self.owner.post("me/people/isolation", dict(isolation, isolated=False), 204)
        observe("rejoined", second, all_zones, first, third)
        extra = b.create("tupa.contact", {"name": "Kim", "email": "alias@example.test"})
        extra_link = link(b, extra["id"], key, "identity")
        observe("multiple-manual", first, both)
        observe("multiple-manual-reverse", second, both)
        b.delete("records/" + extra_link, 200)
        observe("withdrawn-conflict", first, both, second)
        b.call("PATCH", "records/" + contact, {"patch": {"email": "moved@example.test"}})
        observe("changed-email", first, both)
        b.call("PATCH", "records/" + contact, {"patch": {"email": email}})
        observe("corrected-email", first, both, second)
        b.delete("records/" + edge, 200)
        observe("revoked-proof", first, both)
        link(b, contact, key, "identity")
        person(b, "Kim", email)
        observe("collision", first, all_zones)
        self.score("automaticIdentity", observations)

    def test_synthetic_people(self):
        # Ground truth is assigned before choosing what evidence the host sees.
        # A shared household inbox can make two namesakes indistinguishable.
        pairs = [
            ("same", True, "Joon", "Joon", True),
            ("name-case", True, "Mia", "MIA", True),
            ("script-width", True, "サラ", "ｻﾗ", True),
            ("same-han", True, "杨云", "杨云", True),
            ("spacing", True, "Inês Li", "Inês  Li", True),
            ("nickname", True, "Christopher", "Chris", True),
            ("new-inbox", True, "Toni", "Toni", False),
            ("namesakes", False, "Ren", "Ren", False),
            ("different", False, "Eli", "Eve", False),
            ("siblings", False, "Jo Sun", "Ja Sun", True),
            ("shared-inbox", False, "Sam Kim", "Sam Kim", True),
            ("different-accents", False, "José", "Jose", True),
        ]
        other = self.owner.in_zone(self.owner.post("zones", {"name": self.id() + "-b"}, 201)["id"])
        observations = []
        for case, same_person, left, right, shared_email in pairs:
            email = case + "@example.test"
            first = person(self.api, left, email)[0]
            second = person(other, right, email if shared_email else "alt-" + email)[0]
            page = self.owner.post("me/people/graph", {
                "zoneId": self.zone, "personId": first, "zoneIds": [self.zone, other.zone],
            })
            members = [m["graph"]["entity"]["id"] for m in page["members"]]
            self.assertIn(members, ([first], [first, second]))
            observations.append((case, {second} if same_person else set(), members[1:]))
        self.score("syntheticPeople", observations, diagnostic=True)

    def test_graph_quality(self):
        api = self.api
        root, peer = [api.create("tupa.person", {"name": "Kai"})["id"] for _ in range(2)]
        org = api.create("tupa.organization", {"name": "Studio"})["id"]
        place = api.create("tupa.place", {"name": "Harbor"})["id"]
        note = self.note("Agenda", "hidden-marker")["id"]
        other = self.note("Unconnected", "hidden-marker")["id"]
        # Each label includes the traversal direction, hop, provenance and neighbor.
        direct = (link(api, note, root, "mentions"), root, note, "in", 1, "asserted")
        shared = (link(api, note, org, "mentions", "import"), note, org, "out", 2, "imported")
        parallel = (link(api, note, org, "mentions"), note, org, "out", 2, "asserted")
        guess = (link(api, note, place, "mentions", "ai"), note, place, "out", 2, "inferred")
        beyond = (link(api, other, place, "mentions"), place, other, "in", 3, "asserted")
        bridge = (link(api, peer, org, "member"), org, peer, "in", 3, "asserted")
        observations = []

        def observe(case, depth, *expected, inferred=False):
            path = "entities/" + root + "/graph?depth=" + str(depth)
            page = api.get(path + ("&includeInferred=yes" if inferred else ""))
            self.assertFalse(page["truncated"])
            self.assertNotIn("hidden-marker", json.dumps(page))
            actual = [(item["relationId"], item["parentId"], item["record"]["id"],
                       item["direction"], item["depth"], item["assessment"])
                      for item in page["items"]]
            observations.append((case, set(expected), actual))

        observe("one-hop", 1, direct)
        observe("parallel", 2, direct, shared, parallel)
        observe("default-no-ai", 3, direct, shared, parallel, bridge)
        observe("inference-enabled", 3, direct, shared, parallel, bridge, guess, beyond,
                inferred=True)
        api.delete("records/" + direct[0], 200)
        observe("withdrawn-only-path", 3, inferred=True)
        path = "entities/" + root + "/duplicates"
        hint, = api.get(path)["items"]
        review = api.post(path, {"confirm": True, "otherId": peer, "revision": hint["revision"],
                                 "otherRevision": hint["otherRevision"]})
        reviewed = (review["id"], root, peer,
                    "out" if review["payload"]["from"] == root else "in", 1, "confirmed")
        via_peer = (bridge[0], peer, org, "out", 2, "asserted")
        observe("reviewed-bridge", 2, reviewed, via_peer)
        api.call("PATCH", "records/" + peer, {"patch": {"name": "Changed"}})
        observe("stale-review", 3, inferred=True)
        link(api, note, root, "mentions")
        api.delete("records/" + note, 200)
        observe("deleted-intermediate", 3, inferred=True)
        self.score("knowledgeGraph", observations)
