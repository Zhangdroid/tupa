"""Document search using only portable HTTP, PDF and UTF-8 data."""

import hashlib

from wire import Case


def pdf(*pages):
    """A small valid two-level PDF page tree with plain Helvetica text."""
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Count %d /Kids [%s] >>" % (
            len(pages), " ".join(f"{4 + 2 * i} 0 R" for i in range(len(pages)))),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for text in pages:
        content = f"BT /F1 18 Tf 72 700 Td ({text}) Tj ET\n"
        objects.append("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                       "/Resources << /Font << /F1 3 0 R >> >> "
                       f"/Contents {len(objects) + 2} 0 R >>")
        objects.append(f"<< /Length {len(content)} >>\nstream\n{content}endstream")
    output = "%PDF-1.4\n"
    xref = ["0000000000 65535 f "]
    for i, obj in enumerate(objects, 1):
        xref.append(f"{len(output):010d} 00000 n ")
        output += f"{i} 0 obj\n{obj}\nendobj\n"
    offset = len(output)
    output += f"xref\n0 {len(xref)}\n" + "\n".join(xref) + "\n"
    output += f"trailer\n<< /Size {len(xref)} /Root 1 0 R >>\nstartxref\n{offset}\n%%EOF\n"
    return output.encode("ascii")


class Documents(Case):
    def upload(self, data, mime="application/pdf", kind="tupa.document"):
        asset = hashlib.sha256(data).hexdigest()
        self.api.call("PUT", "assets/" + asset, data, 201)
        return self.api.create(kind, {"assetId": asset, "mime": mime, "title": "FieldGuide"})

    def hits(self, q):
        return self.api.post("memory/search", {"q": q})["items"]

    def test_page_specific_evidence_and_isolation(self):
        doc = self.upload(pdf("privateprelude", "ceruleanflower"))
        self.api.settle()
        hit = self.hits("ceruleanflower")[0]
        self.assertEqual(hit["recordId"], doc["id"])
        self.assertEqual((hit["page"], hit["metadata"]["pages"]), (2, 2))
        self.assertEqual(hit["anchor"], "pdf:2:0")
        self.assertFalse(hit["partial"])
        passage = hit["evidence"][0]
        self.assertEqual(passage["ref"]["method"], "text")
        self.assertIn("ceruleanflower", passage["value"])
        self.assertNotIn("privateprelude", str(hit))
        self.assertEqual(self.other.post("memory/search", {"q": "ceruleanflower"})["items"], [])
        grant = self.owner.post("me/app-grants", {
            "zoneId": self.zone, "appId": "example.books", "sources": [passage["ref"]],
        }, 201)
        reader = self.public.as_token(grant["token"])
        self.api.post("memory/reindex", {})
        self.api.settle()
        self.assertEqual(reader.get("memory/evidence")["items"], [passage])
        self.api.delete("records/" + doc["id"], 200)
        self.assertEqual(reader.get("memory/evidence")["items"], [])
        self.assertEqual(self.hits("ceruleanflower"), [])

    def test_unreadable_page_does_not_hide_later_evidence(self):
        record = self.upload(pdf("", "laterpassage"))
        self.api.settle()
        [hit] = self.hits("laterpassage")
        self.assertEqual((hit["page"], hit["anchor"]), (2, "pdf:2:0"))
        self.assertTrue(hit["partial"])
        self.assertIn(hit["metadata"]["skipped"], ["no_text", "ocr_unavailable"])
        self.assertEqual(hit["evidence"][0]["ref"]["method"], "text")
        self.api.delete("records/" + record["id"], 200)
        self.assertFalse(self.hits("laterpassage"))

    def test_long_field_and_markdown(self):
        self.note(content="a " * 636 + "betweenwindows " + "b " * 32000 + "finalsyllable")
        self.upload(b"# Fog\n" * 11000 + "星辰之旅".encode(), "text/markdown; charset=utf-8", "tupa.file")
        self.api.settle()
        for q in ("betweenwindows", "finalsyllable", "星辰之旅"):
            hit = self.hits(q)[0]
            self.assertIn(q, hit["excerpt"])
            self.assertEqual(hit["evidence"][0]["value"], hit["excerpt"])
            self.assertFalse(hit["partial"])

    def test_limited_or_invalid_content_is_partial(self):
        for data, mime, reason in [
            (b"%PDF-1.4\ninvalid", "application/pdf", "unreadable_document"),
            (pdf(*(["earlier"] * 64 + ["beyondlimit"])), "application/pdf", "document_limit"),
            (b"older " * 30000 + b"beyondlimit", "text/plain", "document_limit"),
        ]:
            doc = self.upload(data, mime)
            self.api.settle()
            hit = self.hits("FieldGuide")[0]
            self.assertTrue(hit["partial"])
            self.assertEqual(hit["metadata"]["skipped"], reason)
            self.assertEqual(self.hits("beyondlimit"), [])
            self.api.delete("records/" + doc["id"], 200)
