"""Explicit selection is never widened to all owned zones or guest access."""
from wire import Case


class SelectedSearch(Case):
    def test_selected_sources_only_and_no_silent_fallback(self):
        zones = [self.owner.post("zones", {"name": "Selected " + n}, 201)["id"]
                 for n in ["one", "two", "excluded"]]
        for zone in zones:
            api = self.owner.in_zone(zone)
            api.create("tupa.note", {"title": "pulsartrace", "content": "Archive"})
            if zone != zones[-1]:
                api.settle()
        path = "memory/search"
        query = {"scope": "selected", "q": "pulsartrace", "zoneIds": zones[:2]}
        for _ in range(2):
            result = self.owner.post(path, query)
            self.assertCountEqual([r["zoneId"] for r in result["items"]], zones[:2])
            self.assertEqual(result["coverage"]["pending"], 0)
            self.owner.in_zone(zones[-1]).settle()
        for subset in [[], zones * 3, [zones[0], zones[0]]]:
            self.owner.post(path, {**query, "zoneIds": subset}, 400)
        self.owner.post(path, {"scope": "selected", "q": query["q"]}, 400)
        self.owner.post(path, {**query, "scope": "all"}, 400)
        self.other.post(path, query, 404)
        for target in [{}, {"zoneId": zones[0]}]:
            grant = self.owner.post("me/tokens", {"label": "Reader", "scope": "read", **target}, 201)
            self.public.as_token(grant["token"]).post(path, query, 403)
