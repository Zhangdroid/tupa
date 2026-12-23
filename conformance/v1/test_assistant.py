"""The assistant is private to one signed-in person. No case here contacts a model."""

import uuid

from wire import Case


class Assistant(Case):
    def test_off_until_the_person_adds_a_model(self):
        state = self.other.get("assistant")
        self.assertIsNone(state["settings"])
        self.assertFalse(state["ownAddress"])
        self.assertTrue(self.owner.get("assistant")["ownAddress"])
        self.other.get("assistant/models", 409)
        # A server may bring a model of its own along. It names who receives the words, and sends
        # nothing there before this person agreed.
        self.assertIsNone(state.get("server"))
        offer = state.get("offer")
        if offer:
            self.assertLessEqual({"model", "host", "company", "terms"}, set(offer))
            self.assertFalse(offer["refused"])
        self.other.post("assistant/questions", {"text": "Hello"}, 409)
        self.other.call("PUT", "assistant/agreement",
                        {"host": "another.invalid", "agreed": True}, 409)
        for invalid in ({}, {"agreed": True}, {"host": "another.invalid", "agreed": "yes"}):
            self.other.call("PUT", "assistant/agreement", invalid, 400)
        self.assertEqual(self.other.get("assistant/conversations"), {"items": []})
        self.other.get("assistant/conversations/" + str(uuid.uuid4()), 404)
        self.other.delete("assistant/conversations/" + str(uuid.uuid4()), 404)
        self.other.delete("assistant/settings")

    def test_invalid_settings_and_questions_are_rejected(self):
        for invalid in ({}, {"provider": "unknown", "key": "disposable"},
                        {"provider": "openai", "key": ""},
                        {"provider": "openai", "key": "disposable", "extra": True}):
            self.other.call("PUT", "assistant/settings", invalid, 400)
        # A hosted provider needs a key.
        self.other.call("PUT", "assistant/settings", {"provider": "openai"}, 422)
        # Only the owner of the server may point it at an address of their own.
        self.other.call("PUT", "assistant/settings",
                        {"provider": "own", "endpoint": "https://example.invalid"}, 403)
        # A key must not travel to another machine without encryption.
        self.owner.call("PUT", "assistant/settings",
                        {"provider": "own", "endpoint": "http://example.invalid"}, 422)
        for invalid in ({}, {"text": " "}, {"text": "a" * 20001},
                        {"text": "Hello", "conversationId": "bad"}):
            self.other.post("assistant/questions", invalid, 400)
        self.assertIsNone(self.owner.get("assistant")["settings"])

    def test_tokens_of_programs_have_no_assistant(self):
        issued = self.owner.post("me/tokens", {"scope": "write"}, 201)
        program = self.public.as_token(issued["token"])
        for path in ("assistant", "assistant/models", "assistant/conversations",
                     "assistant/understanding"):
            program.get(path, 403)
            self.public.get(path, 401)
        program.delete("assistant/settings", 403)
        program.post("assistant/questions", {"text": "Hello"}, 403)
        program.call("PUT", "assistant/settings", {"provider": "openai", "key": "disposable"}, 403)
        program.post("assistant/understanding", {}, 403)
        program.call("PUT", "assistant/agreement", {"host": "a.invalid", "agreed": True}, 403)

    def test_reading_a_line_needs_a_model(self):
        line = {"text": "Dinner on day two", "instructions": "Say which day.",
                "schema": {"type": "object", "properties": {"day": {"type": "integer"}}}}
        self.assertIsNone(self.other.get("assistant/understanding")["reader"])
        self.other.post("assistant/understanding", line, 409)
        self.other.post("assistant/understanding", {**line, "text": " "}, 400)
        self.public.post("assistant/understanding", line, 401)
