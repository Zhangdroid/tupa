"""Locally searchable timed text with single-cue, revision-bound evidence."""

import hashlib

from wire import Case


class Subtitles(Case):
    def upload(self, data, mime, kind="tupa.file"):
        asset = hashlib.sha256(data).hexdigest()
        self.api.call("PUT", "assets/" + asset, data, 201)
        return self.api.create(kind, {"assetId": asset, "mime": mime, "title": "Subtitles"})

    def hits(self, query):
        return self.api.post("memory/search", {"q": query})["items"]

    def test_webvtt_pins_one_cue_and_hides_metadata(self):
        self.zone = self.other.post("zones", {"name": self.id()}, 201)["id"]
        self.api = self.other.in_zone(self.zone)
        data = ("WEBVTT\n\nNOTE hiddenannotation\n\n"
                "first\n00:00.000 --> 00:01.000\notherpassage\n\n"
                "second\n01:02:03.500 --> 01:02:05.000 align:start\n"
                "ceruleanorchid\nsecondline\n")
        file = self.upload(data.replace("\n", "\r\n").encode(), "text/vtt; charset=utf-8")
        self.api.settle()
        [hit] = self.hits("ceruleanorchid")
        self.assertEqual(hit["anchor"], "text:cue:3723500:3725000:1:0")
        self.assertFalse(hit["partial"])
        self.assertEqual(hit["metadata"]["subtitleCues"], 2)
        self.assertEqual(self.hits("hiddenannotation"), [])
        self.assertNotIn("otherpassage", str(hit))
        self.assertEqual(self.owner.post("memory/search", {"q": "ceruleanorchid"})["items"], [])
        [passage] = hit["evidence"]
        self.assertEqual(passage["ref"]["method"], "text")
        self.assertEqual(passage["value"], "ceruleanorchid\nsecondline")
        grant = self.other.post("me/app-grants", {"zoneId": self.zone, "appId": "example.captions",
                                "sources": [passage["ref"]]}, 201)
        reader = self.public.as_token(grant["token"])
        self.assertEqual(reader.get("memory/evidence")["items"], [passage])
        self.api.call("PATCH", "records/" + file["id"], {"patch": {"title": "Revised"}})
        self.assertEqual(reader.get("memory/evidence")["items"], [])
        self.other.delete("me/app-grants/" + grant["id"])

    def test_invalid_subrip_interval_and_late_cue_text(self):
        text = ("1\n00:00:08,000 --> 00:00:04,000\ninvalidinterval\n\n"
                "2\n00:01:00,010 --> 00:01:02,600\n" + "sample " * 200 + "marigolddawn")
        self.upload(text.encode(), "application/x-subrip", "tupa.document")
        self.api.settle()
        [hit] = self.hits("marigolddawn")
        self.assertEqual(hit["anchor"], "text:cue:60010:62600:0:1")
        self.assertTrue(hit["partial"])
        self.assertEqual(hit["metadata"]["skipped"], "invalid_cue")
        self.assertIn("marigolddawn", hit["evidence"][0]["value"])
        self.assertEqual(self.hits("invalidinterval"), [])

    def test_caption_budget(self):
        text = "WEBVTT\n\n" + "\n\n".join(
            "00:00.000 --> 00:01.000\ncaption" + str(i) for i in range(130))
        self.upload(text.encode(), "text/vtt")
        self.api.settle()
        [hit] = self.hits("caption127")
        self.assertTrue(hit["partial"])
        self.assertEqual(hit["metadata"]["skipped"], "document_limit")
        self.assertEqual(hit["metadata"]["subtitleCues"], 128)
        self.assertEqual(self.hits("caption128"), [])
