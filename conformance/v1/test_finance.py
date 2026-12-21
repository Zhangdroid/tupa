"""Black-box expectations for shared purchases and private, delegated views."""

import json
from concurrent.futures import ThreadPoolExecutor

from wire import Case


PURPOSE = "finance.activity.v1"
GRANTS = "me/projection-grants"
BINDINGS = "me/bindings"


class Finance(Case):
    def setUp(self):
        super().setUp()
        self.people = [self.api.create("tupa.participant", {"name": name})["id"]
                       for name in ("Private payer", "Alex", "Other guest", "Fourth")]

    def split(self, total=12000):
        return {"title": "Confidential dinner", "day": "2026-12-20", "currency": "JPY", "totalMinor": total,
                "payer": self.people[0],
                "shares": [{"participant": person, "minor": total // 4} for person in self.people]}

    def buy(self):
        return self.api.create("tupa.purchase", {"purchase": self.split()})

    def repayment(self, doc, amount=3000, debtor=1):
        return {"day": "2026-12-21", "purchaseId": doc["id"], "currency": "JPY",
                "from": self.people[debtor], "to": self.people[0], "minor": amount}

    def bind(self, index, **extra):
        return self.owner.post(BINDINGS, {"zoneId": self.zone, "participantId": self.people[index],
                                        **extra}, 201)

    def policy(self, enabled=True):
        self.owner.post("me/projection-policy", {"zoneId": self.zone, "purpose": PURPOSE,
                                                "enabled": enabled}, 204)

    def grant(self, client, binding, app="example.money"):
        issued = client.post(GRANTS, {"purpose": PURPOSE, "bindingId": binding["id"],
                                      "appId": app}, 201)
        reader = self.public.as_token(issued.pop("token"))
        self.assertIn(issued, client.get(GRANTS)["items"])
        return reader, issued

    def invite(self, temporary=False):
        invitation = self.owner.post("shares", {"zoneId": self.zone, "label": "Guest",
                                                 "temporary": temporary}, 201)
        claim = self.public.post("shares/claim", {"invitation": invitation["invitation"],
                                                  "name": "Alex"}, 201)
        if not temporary:
            self.owner.post("shares/" + invitation["id"] + "/approve", {"code": claim["code"]}, 204)
        return invitation["id"], claim["accessToken"]

    def participant(self):
        contact, guest = self.invite()
        binding = self.bind(1, contactId=contact)
        path = BINDINGS + "/" + binding["id"] + "/accept"
        prove = "shared/bindings/" + binding["id"] + "/prove"
        visitor = self.public.as_token(guest)
        visitor.post(prove, {"challenge": "0" * 64}, 403)
        params = visitor.post(prove, {"challenge": binding["challenge"]})
        self.assertEqual((params["zoneId"], params["participantId"]), (self.zone, self.people[1]))
        self.other.post(path, {**params, "participantId": self.people[0]}, 403)
        self.other.post(path, params, 204)
        self.other.post(path, params, 403)
        return binding, contact, guest

    def totals(self, reader):
        page = reader.get("projections")
        self.assertEqual(page["purpose"], PURPOSE)
        self.assertEqual(set(page), {"version", "scope", "purpose", "snapshot", "expiresAt", "items"})
        for item in page["items"]:
            self.assertEqual(set(item), {"kind", "key", "revision", "day", "currency",
                                         "spendingMinor", "cashDeltaMinor", "balanceDeltaMinor"})
            self.assertEqual(item["currency"], "JPY")
            self.assertRegex(item["key"], r"^[0-9a-f]{64}$")
            self.assertRegex(item["revision"], r"^[0-9a-f]{64}$")
            self.assertEqual(item["spendingMinor"] + item["cashDeltaMinor"] + item["balanceDeltaMinor"], 0)
        for secret in self.people + [self.zone, "Private payer", "Alex", "Private card", "Confidential dinner"]:
            self.assertNotIn(secret, json.dumps(page))
        return tuple(sum(item[k] for item in page["items"])
                     for k in ("spendingMinor", "cashDeltaMinor", "balanceDeltaMinor"))

    def test_one_dinner_two_personal_ledgers(self):
        owner = self.bind(0)
        alex, _, _ = self.participant()
        self.policy()
        mine, _ = self.grant(self.owner, owner)
        theirs, _ = self.grant(self.other, alex)
        self.assertEqual(mine.get("projections")["items"], [])
        doc = self.buy()
        self.assertEqual(self.totals(mine), (3000, -12000, 9000))
        self.assertEqual(self.totals(theirs), (3000, 0, -3000))
        key = mine.get("projections")["items"][0]["key"]
        self.assertNotEqual(key, theirs.get("projections")["items"][0]["key"])
        self.assertNotIn(doc["id"], json.dumps(theirs.get("projections")))
        note = {"key": key, "note": "Private card", "category": "Food"}
        self.owner.create("tupa.projectionNote", note)
        self.api.create("tupa.projectionNote", note, 403)
        self.assertNotIn("Private card", json.dumps(self.api.get("sync")))
        operation = {"id": "01900000-0000-7000-8000-000000000001",
                     "op": "01900000-0000-7000-8000-000000000002",
                     "type": "tupa.repayment", "patch": {"repayment": self.repayment(doc)}}
        for _ in range(10):
            self.api.post("sync", {"operations": [operation]})
        self.assertEqual(self.totals(theirs), (3000, -3000, 0))
        self.assertEqual(self.totals(mine), (3000, -9000, 6000))
        self.assertEqual(len(mine.get("projections")["items"]), 2)
        for i in (2, 3):
            self.api.create("tupa.repayment", {"repayment": self.repayment(doc, debtor=i)})
        self.assertEqual(self.totals(mine), (3000, -3000, 0))
        self.assertEqual(len(theirs.get("projections")["items"]), 2)
        self.assertEqual(self.api.get("records/" + doc["id"]), doc)

    def test_binding_requires_consent_and_live_delegation(self):
        temp, _ = self.invite(True)
        self.owner.post(BINDINGS, {"zoneId": self.zone, "participantId": self.people[1],
                                   "contactId": temp}, 409)
        member, contact, guest = self.participant()
        self.buy()
        spec = {"bindingId": member["id"], "appId": "example.money", "purpose": PURPOSE}
        self.other.post(GRANTS, spec, 403)
        self.other.post("me/projection-policy", {"zoneId": self.zone, "purpose": PURPOSE,
                                                "enabled": True}, 404)
        self.policy()
        self.owner.post(GRANTS, spec, 403)
        self.public.as_token(guest).post(GRANTS, spec, 401)
        for extra in ({"participantId": self.people[0]}, {"purpose": "*"}, {"allowMcp": True}):
            self.other.post(GRANTS, {**spec, **extra}, 400)
        reader, grant = self.grant(self.other, member)
        self.assertEqual(self.totals(reader), (3000, 0, -3000))
        reader.in_zone(self.personal).get("projections", 403)
        reader.get("projections?participantId=" + self.people[0], 400)
        for path in ["records", "sync", "assets", "memory/evidence", "search", "me", GRANTS]:
            reader.get(path, 401)
        reader.rpc(status=401)
        reader.post("ai/invoke", {}, 401)
        self.policy(False)
        self.policy()
        reader.get("projections", 401)
        renewed, second = self.grant(self.other, member)
        self.assertEqual(grant["scope"], second["scope"])
        self.owner.delete("shares/" + contact + "/grants/" + self.zone)
        renewed.get("projections", 401)
        self.other.post(GRANTS, spec, 403)

    def test_updates_deletion_stale_pages_and_stable_keys(self):
        self.policy()
        bound = self.bind(0)
        reader, grant = self.grant(self.owner, bound)
        doc = self.buy()
        before = reader.get("projections")["items"][0]
        route = "records/" + doc["id"]
        patch = {"patch": {"purchase": self.split(10000)}, "expected": doc["updatedAt"]}
        updated = self.api.call("PATCH", route, patch)
        self.api.call("PATCH", route, patch, 409)
        self.assertEqual(self.totals(reader), (2500, -10000, 7500))
        after = reader.get("projections")["items"][0]
        self.assertEqual(before["key"], after["key"])
        self.assertNotEqual(before["revision"], after["revision"])
        other_app, _ = self.grant(self.owner, bound, "example.home")
        self.assertNotEqual(after["key"], other_app.get("projections")["items"][0]["key"])
        self.buy()
        first = reader.get("projections?limit=1")
        route2 = "projections?after=" + first["next"] + "&snapshot=" + first["snapshot"]
        self.assertEqual(len(reader.get(route2)["items"]), 1)
        self.api.call("PATCH", route, {"deleted": True, "expected": updated["updatedAt"]})
        reader.get(route2, 409)
        self.assertEqual(self.totals(reader), (3000, -12000, 9000))
        self.buy()
        first = reader.get("projections?limit=1")
        current_page = "projections?after=" + first["next"] + "&snapshot=" + first["snapshot"]
        remaining = reader.get("projections")["items"]
        self.owner.delete(GRANTS + "/" + grant["id"])
        reader.get(current_page, 401)
        renewed, _ = self.grant(self.owner, bound)
        self.assertEqual(renewed.get("projections")["items"], remaining)
        self.owner.delete(BINDINGS + "/" + bound["id"])
        renewed.get("projections", 401)

    def test_financial_invariants_and_concurrent_payments(self):
        p = self.split()
        for change in [{"totalMinor": 12001}, {"totalMinor": 12000.1},
                       {"shares": [p["shares"][0]] * 4}, {"totalMinor": -1}]:
            self.api.create("tupa.purchase", {"purchase": {**p, **change}}, 400)
        outsider = self.owner.create("tupa.participant", {"name": "Elsewhere"})["id"]
        self.api.create("tupa.purchase", {"purchase": {**p, "payer": outsider}}, 422)
        doc = self.buy()
        path = "records/" + doc["id"]
        self.api.delete(path, 409)
        self.api.call("PATCH", path, {"patch": {"purchase": self.split(10000)}}, 409)
        self.api.delete("records/" + p["payer"], 409)
        payment = self.repayment(doc, 2000)
        for change in [{"currency": "USD"}, {"from": outsider}, {"to": self.people[2]}]:
            self.api.create("tupa.repayment", {"repayment": {**payment, **change}}, 422)

        def attempt(_):
            return self.api.create("tupa.repayment", {"repayment": payment}, (201, 409))

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(attempt, range(2)))
        accepted = [r for r in results if "id" in r]
        self.assertEqual([r.get("error") for r in results if "error" in r], ["overpayment"])
        self.assertEqual(len(accepted), 1)
        paid = accepted[0]
        self.api.call("PATCH", "records/" + paid["id"], {"deleted": True, "expected": paid["updatedAt"]}, 409)
        self.api.call("PATCH", path, {"deleted": True, "expected": doc["updatedAt"]}, 409)
        self.api.call("PATCH", path, {"patch": {"purchase": self.split(10000)}, "expected": doc["updatedAt"]}, 409)
        self.api.create("tupa.repayment", {"repayment": self.repayment(doc, 1000)})
        self.api.create("tupa.repayment", {"repayment": self.repayment(doc, 1)}, 409)

    def test_import_restore_and_legacy_expenses_cannot_bypass_finance_checks(self):
        self.policy()
        reader, _ = self.grant(self.owner, self.bind(0))
        self.api.create("tupa.expense", {"amount": 12000, "currency": "JPY"})
        self.assertEqual(reader.get("projections")["items"], [])
        doc = self.buy()
        path = "records/" + doc["id"]
        seq = self.api.get(path + "/history")["items"][0]["seq"]
        self.api.post(path + "/restore", {"seq": seq}, 409)
        invalid = {**self.split(), "totalMinor": 5}
        self.api.post("import", {"format": "json", "content": json.dumps({
            "type": "tupa.purchase", "payload": {"purchase": invalid}})}, 400)
        self.api.post("sync", {"operations": [{
            "id": doc["id"], "op": "01900000-0000-7000-8000-000000000010",
            "expected": doc["updatedAt"], "patch": {"purchase": invalid},
        }]}, 400)
        self.api.post("restore", {"record": {**doc,
                      "id": "01900000-0000-7000-8000-000000000011",
                      "payload": {"purchase": invalid}}}, 400)
        # Ordinary records can move. No participant binding or grant follows them.
        target = self.owner.in_zone(self.owner.post("zones", {"name": "Restored purchase"}, 201)["id"])
        target.post("restore", {"record": doc}, 422)
        for person in self.people:
            target.post("restore", {"record": self.api.get("records/" + person)})
        target.post("restore", {"record": doc})
        self.assertEqual(self.totals(reader), (3000, -12000, 9000))
        self.assertEqual(self.api.get(path), doc)

    def test_member_exit_and_stale_offline_retry(self):
        member, _, guest = self.participant()
        self.policy()
        reader, _ = self.grant(self.other, member)
        doc = self.buy()
        updated = self.api.call("PATCH", "records/" + doc["id"], {
            "expected": doc["updatedAt"], "patch": {"purchase": self.split(10000)}})
        stale = {"op": "01900000-0000-7000-8000-000000000012", "id": doc["id"],
                 "expected": doc["updatedAt"], "patch": {"purchase": self.split(8000)}}
        self.api.post("sync", {"operations": [stale]}, 409)
        self.assertEqual(self.api.get("records/" + doc["id"]), updated)
        self.assertEqual(self.totals(reader), (2500, 0, -2500))
        self.public.as_token(guest).delete("shared")
        reader.get("projections", 401)
        self.assertNotIn(member["id"], [b["id"] for b in self.other.get(BINDINGS)["items"]])

    def test_reverse_once_then_replace_an_incorrect_repayment(self):
        self.policy()
        payer, _ = self.grant(self.owner, self.bind(0))
        binding, _, _ = self.participant()
        debtor, _ = self.grant(self.other, binding)
        doc = self.buy()
        r = self.repayment(doc, 2800)
        paid = self.api.create("tupa.repayment", {"repayment": r})
        reversal = {**r, "repaymentId": paid["id"], "day": "2026-12-22"}
        for change in [{"minor": 1}, {"from": self.people[2]}, {"day": "2026-12-19"}]:
            self.api.create("tupa.repaymentReversal", {"reversal": {**reversal, **change}}, 422)
        self.owner.create("tupa.repaymentReversal", {"reversal": reversal}, 422)
        def reverse(_):
            return self.api.create("tupa.repaymentReversal", {"reversal": reversal}, (201, 409))

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(reverse, range(2)))
        self.assertEqual([r["error"] for r in results if "error" in r], ["already_reversed"])
        correction, = [r for r in results if "id" in r]
        self.api.call("PATCH", "records/" + correction["id"],
                      {"deleted": True, "expected": correction["updatedAt"]}, 409)
        self.assertEqual(self.api.get("records/" + paid["id"]), paid)
        self.assertEqual(self.totals(payer), (3000, -12000, 9000))
        self.assertEqual(self.totals(debtor), (3000, 0, -3000))
        self.api.create("tupa.repayment", {"repayment": self.repayment(doc, 3000)})
        self.assertEqual(self.totals(payer), (3000, -9000, 6000))
        self.assertEqual(self.totals(debtor), (3000, -3000, 0))

    def test_multiple_payers_cannot_overpay_a_creditor_or_overdraw_a_debtor(self):
        self.policy()
        mine, _ = self.grant(self.owner, self.bind(0))
        member, _, _ = self.participant()
        alex, _ = self.grant(self.other, member)
        p = self.split()
        p.pop("payer")
        a, b, c, d = self.people
        p["payers"] = [{"participant": a, "minor": 8000}, {"participant": b, "minor": 4000}]
        for invalid in [{"payer": a}, {"payers": []},
                        {"payers": [{"participant": a, "minor": 6000}] * 2},
                        {"payers": [{"participant": a, "minor": 12001}]},
                        {"payers": [{"participant": a, "minor": 12000}, {"participant": b, "minor": 0}]}]:
            self.api.create("tupa.purchase", {"purchase": {**p, **invalid}}, 400)
        purchase = self.api.create("tupa.purchase", {"purchase": p})
        self.assertEqual(self.totals(mine), (3000, -8000, 5000))
        self.assertEqual(self.totals(alex), (3000, -4000, 1000))

        def pay(debtor, creditor, amount, status=201):
            transfer = {**self.repayment(purchase, amount), "from": debtor, "to": creditor}
            return self.api.create("tupa.repayment", {"repayment": transfer}, status)

        pay(b, a, 1000, 422)
        pay(c, d, 1000, 422)
        pay(c, b, 1001, 409)
        pay(c, b, 1000)
        pay(d, b, 1, 409)
        pay(c, a, 2001, 409)
        pay(c, a, 2000)
        pay(d, a, 3000)
        self.assertEqual(self.totals(mine), (3000, -3000, 0))
        self.assertEqual(self.totals(alex), (3000, -3000, 0))
        self.assertEqual(len(alex.get("projections")["items"]), 2)

    def test_home_and_trip_feed_one_ledger_with_independent_consent(self):
        self.policy()
        trip, trip_grant = self.grant(self.owner, self.bind(0))
        self.buy()
        before = trip.get("projections")
        zone = self.owner.post("zones", {"name": "Household bills"}, 201)["id"]
        home = self.owner.in_zone(zone)
        me = home.create("tupa.participant", {"name": "Private payer"})["id"]
        partner = home.create("tupa.participant", {"name": "Alex"})["id"]
        bill = {"day": "2026-12-20", "title": "Private household bill", "currency": "JPY",
                "totalMinor": 6000, "payer": partner, "shares": [
                    {"participant": me, "minor": 3000}, {"participant": partner, "minor": 3000}]}
        home.create("tupa.purchase", {"purchase": bill})
        binding = self.owner.post(BINDINGS, {"zoneId": zone, "participantId": me}, 201)
        self.owner.post(GRANTS, {"purpose": PURPOSE, "bindingId": binding["id"],
                                 "appId": "example.money"}, 403)
        self.assertEqual(trip.get("projections"), before)
        self.owner.post("me/projection-policy", {"zoneId": zone, "purpose": PURPOSE, "enabled": True}, 204)
        bills, home_grant = self.grant(self.owner, binding)
        self.assertNotEqual(home_grant["scope"], trip_grant["scope"])
        household = bills.get("projections")
        self.assertNotEqual(household["items"][0]["key"], before["items"][0]["key"])
        for secret in (zone, me, partner, bill["title"]):
            self.assertNotIn(secret, json.dumps(household))
        self.assertEqual(self.totals(bills), (3000, 0, -3000))
        self.assertEqual(self.totals(trip), (3000, -12000, 9000))
        self.policy(False)
        trip.get("projections", 401)
        self.assertEqual(bills.get("projections"), household)
        self.owner.delete(GRANTS + "/" + home_grant["id"])
        bills.get("projections", 401)

    def test_guest_private_annotation_and_money_revocation_are_issuer_scoped(self):
        app = {"appId": "example.dinner.ledger"}
        payer = self.bind(0)
        member, _, _ = self.participant()
        self.policy()
        self.buy()
        mine, _ = self.grant(self.owner, payer, app["appId"])
        theirs, prior = self.grant(self.other, member, app["appId"])
        [fact] = theirs.get("projections")["items"]
        private = {"key": fact["key"], "annotationV1": {
            "namespace": "a" * 64, "revision": fact["revision"],
            "values": {"category": "Private guest category", "note": "Private guest card"}}}
        note = self.other.create("tupa.projectionNote", private)
        self.owner.get("records/" + note["id"], 404)
        self.assertNotIn("Private guest", json.dumps(self.api.get("sync")))
        self.assertNotIn("Private guest", json.dumps(theirs.get("projections")))
        for issuer in [self.owner, self.other]:
            counts = issuer.post("me/authorizations/impact", app)["credentials"]
            self.assertEqual(counts, {"projection": 1, "proposal": 0, "evidence": 0})
        self.other.post("me/authorizations/revoke", app, 204)
        theirs.post("projections/delta", {"scope": prior["scope"]}, 401)
        self.assertEqual(self.other.post("me/authorizations/impact", app)["credentials"]["projection"], 0)
        self.assertEqual(self.totals(mine), (3000, -12000, 9000))
        self.assertEqual(self.other.get("records/" + note["id"]), note)
        renewed, grant = self.grant(self.other, member, app["appId"])
        self.assertEqual(grant["scope"], prior["scope"])
        self.assertEqual(renewed.get("projections")["items"], [fact])
        self.assertEqual(self.totals(renewed), (3000, 0, -3000))
        theirs.get("projections", 401)
