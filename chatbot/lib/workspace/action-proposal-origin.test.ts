import assert from "node:assert/strict";
import { test } from "node:test";
import { actionProposalSameOrigin } from "./action-proposal-origin";

test("uses configured public origin behind a proxy and rejects foreign origins", () => {
  const make = (origin?: string) =>
    new Request("http://localhost:3000/api/proposal", {
      headers: origin ? { origin, "x-forwarded-host": "attacker.example" } : {},
    });
  const publicUrl = "https://www.aulawyers.com.au";
  assert.equal(actionProposalSameOrigin(make(publicUrl), publicUrl), true);
  assert.equal(
    actionProposalSameOrigin(make("https://attacker.example"), publicUrl),
    false
  );
  assert.equal(actionProposalSameOrigin(make(), publicUrl), false);
  assert.equal(actionProposalSameOrigin(make("null"), publicUrl), false);
  assert.equal(actionProposalSameOrigin(make(publicUrl), "invalid"), false);
  assert.equal(
    actionProposalSameOrigin(make("http://localhost:3000"), undefined),
    true
  );
  assert.equal(actionProposalSameOrigin(make(publicUrl), undefined), false);
});
