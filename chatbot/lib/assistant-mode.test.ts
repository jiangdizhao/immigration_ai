import assert from "node:assert/strict";
import test from "node:test";
import {
  isAssistantModeAllowed,
  normalizeAssistantMode,
  resolveAllowedAssistantMode,
  widgetRouteForAssistantMode,
} from "./assistant-mode";
import { assistantModeAccessPolicy } from "./assistant-mode-access";
import { canCreateLawyerClarificationRequest } from "./lawyer-requests/authorization";

const guestPolicy = {
  userType: "guest" as const,
  fastAllowed: true,
  slowAllowed: false,
  premiumAllowed: false,
};
const freePolicy = {
  userType: "regular" as const,
  fastAllowed: true,
  slowAllowed: false,
  premiumAllowed: false,
};
const vipPolicy = {
  userType: "regular" as const,
  fastAllowed: true,
  slowAllowed: true,
  premiumAllowed: true,
};

test("normalizes canonical and legacy assistant modes at compatibility boundaries", () => {
  assert.equal(normalizeAssistantMode("fast"), "fast");
  assert.equal(normalizeAssistantMode("default"), "default");
  assert.equal(normalizeAssistantMode("premium"), "premium");
  assert.equal(normalizeAssistantMode("default_legal_pipeline"), "default");
  assert.equal(normalizeAssistantMode("premium_direct_gpt55_high"), "premium");
  assert.equal(normalizeAssistantMode("unknown"), "default");
  assert.equal(normalizeAssistantMode(null), "default");
});

test("selects a route from canonical assistant mode only", () => {
  assert.equal(widgetRouteForAssistantMode("fast"), "/api/widget-chat-fast");
  assert.equal(widgetRouteForAssistantMode("default"), "/api/widget-chat");
  assert.equal(
    widgetRouteForAssistantMode("premium"),
    "/api/widget-chat-direct"
  );
});

test("resolves stored modes to the first permitted lane", () => {
  assert.equal(resolveAllowedAssistantMode(null, guestPolicy), "fast");
  assert.equal(resolveAllowedAssistantMode(null, freePolicy), "fast");
  assert.equal(resolveAllowedAssistantMode("premium", guestPolicy), "fast");
  assert.equal(resolveAllowedAssistantMode("default", guestPolicy), "fast");
  assert.equal(resolveAllowedAssistantMode("premium", freePolicy), "fast");
  assert.equal(resolveAllowedAssistantMode("default", freePolicy), "fast");
  assert.equal(resolveAllowedAssistantMode("premium", vipPolicy), "premium");
});

test("builds the role and entitlement access matrix without exposing identity", () => {
  const free = assistantModeAccessPolicy({
    user: { type: "regular", email: "free@example.com" },
    entitlement: { role: "user", membershipTier: "free", vipExpiresAt: null },
  });
  assert.equal(isAssistantModeAllowed("fast", free), true);
  assert.equal(isAssistantModeAllowed("default", free), false);
  assert.equal(isAssistantModeAllowed("premium", free), false);

  assert.deepEqual(
    assistantModeAccessPolicy({
      user: { type: "guest", email: "guest-123@example.invalid" },
      entitlement: null,
    }),
    {
      userType: "guest",
      fastAllowed: true,
      slowAllowed: false,
      premiumAllowed: false,
    }
  );
  assert.deepEqual(
    assistantModeAccessPolicy({
      user: { type: "regular", email: "free@example.com" },
      entitlement: {
        role: "user",
        membershipTier: "free",
        vipExpiresAt: null,
      },
    }),
    {
      userType: "regular",
      fastAllowed: true,
      slowAllowed: false,
      premiumAllowed: false,
    }
  );
  assert.deepEqual(
    assistantModeAccessPolicy({
      user: { type: "regular", email: "vip@example.com" },
      entitlement: {
        role: "user",
        membershipTier: "vip",
        vipExpiresAt: new Date(Date.now() + 86_400_000),
      },
    }),
    {
      userType: "regular",
      fastAllowed: true,
      slowAllowed: true,
      premiumAllowed: true,
    }
  );
  assert.deepEqual(
    assistantModeAccessPolicy({
      user: { type: "regular", email: "lawyer@example.com" },
      entitlement: {
        role: "lawyer",
        membershipTier: "free",
        vipExpiresAt: null,
      },
    }),
    {
      userType: "regular",
      fastAllowed: true,
      slowAllowed: true,
      premiumAllowed: false,
    }
  );
  assert.deepEqual(
    assistantModeAccessPolicy({
      user: { type: "regular", email: "admin@example.com" },
      entitlement: {
        role: "admin",
        membershipTier: "free",
        vipExpiresAt: null,
      },
    }),
    {
      userType: "regular",
      fastAllowed: true,
      slowAllowed: true,
      premiumAllowed: true,
    }
  );
  const entitledLawyer = assistantModeAccessPolicy({
    user: { type: "regular", email: "lawyer-vip@example.com" },
    entitlement: {
      role: "lawyer",
      membershipTier: "vip",
      vipExpiresAt: new Date(Date.now() + 86_400_000),
    },
  });
  assert.equal(entitledLawyer.slowAllowed, true);
  assert.equal(entitledLawyer.premiumAllowed, true);
});

test("open customer testing grants AI modes only to registered customer entitlements", () => {
  const original = process.env.CUSTOMER_OPEN_TEST_ACCESS;
  try {
    for (const value of [undefined, "false", "TRUE", "1", " true "]) {
      if (value === undefined) {
        Reflect.deleteProperty(process.env, "CUSTOMER_OPEN_TEST_ACCESS");
      } else {
        process.env.CUSTOMER_OPEN_TEST_ACCESS = value;
      }
      const policy = assistantModeAccessPolicy({
        user: { type: "regular", email: "customer@example.test" },
        entitlement: {
          role: "user",
          membershipTier: "free",
          vipExpiresAt: null,
        },
      });
      assert.equal(policy.slowAllowed, false);
      assert.equal(policy.premiumAllowed, false);
    }
    process.env.CUSTOMER_OPEN_TEST_ACCESS = "true";
    for (const entitlement of [
      {
        role: "user" as const,
        membershipTier: "free" as const,
        vipExpiresAt: null,
      },
      {
        role: "user" as const,
        membershipTier: "vip" as const,
        vipExpiresAt: new Date(0),
      },
    ]) {
      const policy = assistantModeAccessPolicy({
        user: { type: "regular", email: "customer@example.test" },
        entitlement,
      });
      assert.deepEqual(policy, {
        userType: "regular",
        fastAllowed: true,
        slowAllowed: true,
        premiumAllowed: true,
        customerOpenTestAccess: true,
      });
      assert.equal(resolveAllowedAssistantMode("premium", policy), "premium");
    }
    for (const user of [
      { type: "guest" as const },
      { type: "regular" as const, email: "guest-123" },
    ]) {
      const policy = assistantModeAccessPolicy({
        user,
        entitlement: {
          role: "user",
          membershipTier: "free",
          vipExpiresAt: null,
        },
      });
      assert.equal(policy.slowAllowed, false);
      assert.equal(policy.premiumAllowed, false);
    }
    assert.equal(
      assistantModeAccessPolicy({
        user: { type: "regular" },
        entitlement: null,
      }).premiumAllowed,
      false
    );
    assert.equal(
      canCreateLawyerClarificationRequest({
        role: "user",
        membershipTier: "free",
        vipExpiresAt: null,
      }),
      false
    );
    assert.equal(
      assistantModeAccessPolicy({
        user: { type: "regular" },
        entitlement: {
          role: "lawyer",
          membershipTier: "free",
          vipExpiresAt: null,
        },
      }).premiumAllowed,
      false
    );
  } finally {
    if (original === undefined) {
      Reflect.deleteProperty(process.env, "CUSTOMER_OPEN_TEST_ACCESS");
    } else {
      process.env.CUSTOMER_OPEN_TEST_ACCESS = original;
    }
  }
});
