import assert from "node:assert/strict";
import test from "node:test";
import { student500CurrentMessage } from "./student500-frontend-history";

test("private provider history contains only the current user message", () => {
  const messages = [
    { role: "user", text: "other application private data" },
    { role: "assistant", text: "withdrawn document information" },
    { role: "user", text: "current question" },
  ];
  assert.deepEqual(student500CurrentMessage(messages), [messages[2]]);
  assert.deepEqual(student500CurrentMessage([]), []);
});
