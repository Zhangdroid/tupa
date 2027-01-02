"""The inventory belongs to the source account. Backup runners have separate credentials."""

from wire import Case


class Copies(Case):
    def test_storage_is_private_and_never_enabled_by_discovery(self):
        record = self.note("Stored on the source")
        path = "copies?zone=" + self.zone + "&id=" + record["id"]
        self.public.get(path, 401)
        self.other.get(path, 404)
        page = self.owner.get(path)
        self.assertEqual(page["zone"], self.zone)
        self.assertEqual([item["id"] for item in page["items"]], [record["id"]])
        self.assertTrue(page["records"])
        self.assertEqual(self.owner.get(path)["revision"], page["revision"])
        self.owner.get("copy-run", 401)
        self.owner.as_token("copy_" + "0" * 64).get("copy-run", 401)
        self.owner.post("copies", {
            "revision": page["revision"], "target": "unregistered-" + self.zone[-8:],
            "enabled": True, "rule": {"scope": "all"},
        }, 404)

    def test_drive_choices_belong_to_the_runner(self):
        api = self.public.get("/openapi.json")
        inventory = api["paths"]["/v1/copies"]["get"]
        self.assertTrue(inventory["security"])
        schema = inventory["responses"]["2XX"]["content"]["application/json"]["schema"]
        if "$ref" in schema:
            schema = api["components"]["schemas"][schema["$ref"].split("/")[-1]]
        fields = schema["properties"]["targets"]["items"]["properties"]
        self.assertTrue({"google-drive", "icloud-drive", "local", "b2"} <= set(fields["kind"]["enum"]))
        self.assertFalse({"tokenHash", "password", "credentials", "repository"} & set(fields))
        for kind in ("google-drive", "icloud-drive"):
            self.owner.post("copies", {
                "target": "drive", "revision": 0, "kind": kind, "enabled": True,
                "rule": {"scope": "all"},
            }, 400)
