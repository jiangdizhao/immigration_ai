// biome-ignore-all lint/suspicious/noMisplacedAssertion: Node's test runner supplies the assertion boundary.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { projectPreparationPrefill } from "@/lib/student-500/preparation-prefill-projector";
import {
  type DocumentInterpretation,
  type InterpretationSection,
  validateInterpretation,
} from "./interpretation";
import {
  applyDocumentVerdicts,
  reviewedInterpretationFields,
  verificationInput,
  verifierResponse,
} from "./semantic-verification";
import {
  verificationInstructions,
  verificationJsonSchema,
} from "./semantic-verification-contract";
import { verifyDocumentCandidates } from "./semantic-verification-provider";

const sections = [
  {
    ordinal: 1,
    excerpt:
      "North Institute. Junior designer. Plans to study design and use personal savings.",
  },
];
const ref = (quote: string, ordinal = 1) => ({ ordinal, quote });
const proposal = validateInterpretation(
  {
    documentType: "resume",
    subject: "applicant",
    fields: [
      {
        key: "education_institution",
        value: "North Institute",
        sources: [ref("North Institute")],
      },
      {
        key: "employment_role",
        value: "Junior designer",
        sources: [ref("Junior designer")],
      },
      {
        key: "intended_course",
        value: "design",
        sources: [ref("Plans to study design")],
      },
      {
        key: "funding_intentions",
        value: "personal savings",
        sources: [ref("personal savings")],
      },
    ],
    uncertainFields: [],
  },
  sections,
  false
);

type Response = ReturnType<typeof verifierResponse.parse>;
const decision = (
  claim_id: string,
  verdict: Response["verdicts"][number]["verdict"],
  quote: string,
  ordinal = 1
) => ({
  claim_id,
  verdict,
  evidence: [ref(quote, ordinal)],
  reason: "Controlled evidence.",
});
const additionalClaim = {
  subject: "Applicant",
  role: "applicant",
  predicate: "study_reason",
  value: "Plans to study design",
  record_label: null,
  state: "planned",
  currency: null,
  evidence: [ref("Plans to study design")],
  reason: "Stated by the source.",
} as const;

test("supported original claims pass while unsupported, ambiguous and contradicted claims stay out", () => {
  const result = applyDocumentVerdicts(
    proposal,
    sections,
    verifierResponse.parse({
      verdicts: [
        decision("c01", "supported", "North Institute"),
        decision("c02", "contradicted", "Junior designer"),
        decision("c03", "ambiguous", "Plans to study design"),
        decision("c04", "not_supported", "personal savings"),
      ],
      additional_claims: [
        additionalClaim,
        { ...additionalClaim, evidence: [ref("missing source")] },
      ],
    })
  );
  assert.deepEqual(result.outcomes, [
    "supported",
    "contradicted",
    "ambiguous",
    "not_supported",
  ]);
  assert.equal(result.incomplete, false);
  assert.equal(result.additions.length, 1);
  assert.deepEqual(
    reviewedInterpretationFields(
      proposal,
      [],
      { ...result, status: "completed" },
      true
    ),
    [
      {
        key: "education_institution",
        value: "North Institute",
        ordinal: 1,
        corrected: false,
        extracted: true,
      },
    ]
  );
});

test("duplicate, unknown, missing and invalid exact-version references give no unsupported admission", () => {
  const verified = applyDocumentVerdicts(proposal, sections, {
    verdicts: [
      decision("c01", "supported", "North Institute"),
      decision("c01", "supported", "North Institute"),
      decision("c02", "supported", "Junior designer", 2),
      decision("different-run", "supported", "personal savings"),
      decision("c04", "supported", "personal savings"),
    ],
    additional_claims: [],
  });
  assert.equal(verified.incomplete, true);
  assert.deepEqual(verified.outcomes, [
    "unverified",
    "unverified",
    "unverified",
    "supported",
  ]);
  assert.equal(
    reviewedInterpretationFields(
      proposal,
      [],
      { ...verified, status: "incomplete" },
      true
    ).length,
    1
  );
  assert.equal(
    verifierResponse.safeParse({
      verdicts: [{ verdict: "supported" }],
      additional_claims: [],
    }).success,
    false
  );
  assert.equal(
    verifierResponse.safeParse({
      verdicts: [
        { claim_id: 1, verdict: "supported", evidence: [], reason: "x" },
      ],
      additional_claims: [],
    }).success,
    false
  );
});

const fixtureDoc = {
  assetId: "test",
  versionId: "test",
  versionNumber: 1,
  runId: "test",
  displayName: "Fixture",
  ordinal: 1,
};

test("historical and unavailable suggestions require source checking or explicit customer review", () => {
  for (const status of [
    "required",
    "pending",
    "interrupted",
    "unavailable",
    "not_authorized",
  ] as const) {
    assert.deepEqual(
      reviewedInterpretationFields(proposal, [], { status }, true),
      []
    );
  }
  assert.deepEqual(
    reviewedInterpretationFields(proposal, [], undefined, true),
    []
  );
  const customer = reviewedInterpretationFields(
    proposal,
    [{ index: 0, decision: "accept", value: "Manually confirmed institution" }],
    undefined,
    true
  );
  assert.equal(customer[0].value, "Manually confirmed institution");
  assert.equal(customer[0].extracted, undefined);
  const fields = customer.map((field) => ({ ...field, document: fixtureDoc }));
  assert.equal(
    projectPreparationPrefill(
      "actor",
      { background: "Already saved" },
      fields,
      null
    ).background,
    undefined
  );
  assert.equal(
    projectPreparationPrefill(
      "actor",
      {},
      [
        ...fields,
        {
          ...fields[0],
          document: { ...fixtureDoc, versionNumber: 2 },
          value: "Conflicting candidate",
        },
      ],
      null
    ).background?.value,
    undefined
  );

  assert.equal(
    reviewedInterpretationFields(
      { ...proposal, uncertainFields: ["education_institution"] },
      [],
      {
        status: "completed",
        outcomes: ["supported"],
      },
      true
    ).length,
    0
  );
});

test("verification times out without a retry", async (t) => {
  const timeout = t.mock.method(AbortSignal, "timeout", () =>
    AbortSignal.abort()
  );
  const fetch = t.mock.method(globalThis, "fetch", () => {
    throw new DOMException("Aborted", "AbortError");
  });
  process.env.OPENAI_API_KEY = "controlled-provider-fixture";
  try {
    assert.deepEqual(
      await verifyDocumentCandidates(verificationInput(proposal, sections)),
      { failure: "timeout" }
    );
    assert.deepEqual(timeout.mock.calls[0].arguments, [45_000]);
    assert.ok(fetch.mock.callCount() <= 1);
  } finally {
    delete process.env.OPENAI_API_KEY;
  }
});

const old = process.env.DIRE01_REPLAY_DIR;
const frozen = process.env.DIRE02_REPLAY_DIR;

test(
  "all eight original A bundles preserve frozen wire inputs, admission and production prefill",
  {
    skip:
      !(old && frozen) &&
      "Set the two preserved DIRE fixture directories for offline replay",
  },
  () => {
    assert.ok(old && frozen);
    function json(directory: string, ...path: string[]) {
      return JSON.parse(readFileSync(join(directory, ...path), "utf8"));
    }
    const truth = json(old, "ground_truth.json");
    const trials = json(frozen, "verification-metrics.json").filter(
      (trial: { group: string }) => trial.group === "A"
    );
    const scoring = json(frozen, "calibrated.json");
    const inventory = [];
    for (const trial of trials) {
      const doc = truth[trial.document] as {
        sections: InterpretationSection[];
      };
      const original = json(
        old,
        "trials",
        trial.id,
        "validated.json"
      ) as DocumentInterpretation;
      const deterministic = validateInterpretation(
        json(old, "trials", trial.id, "parsed.json"),
        doc.sections,
        original.truncated
      );
      assert.deepEqual(deterministic, original, trial.id);
      const input = json(frozen, "verification", trial.bundle, "input.json");
      assert.equal(input.messages[0].content, verificationInstructions);
      assert.deepEqual(
        input.response_format.json_schema.schema,
        verificationJsonSchema
      );
      const wire = verificationInput(original, doc.sections);
      assert.deepEqual(
        JSON.parse(JSON.stringify(wire)),
        JSON.parse(input.messages[1].content),
        trial.id
      );
      const raw = json(frozen, "verification", trial.bundle, "raw-output.json");
      const parsed = verifierResponse.parse(
        JSON.parse(raw.choices[0].message.content)
      );
      const result = applyDocumentVerdicts(original, doc.sections, parsed);
      const admitted = wire.candidate_claims
        .filter((_, index) => result.outcomes[index] === "supported")
        .map(({ claim_id }) => claim_id);
      assert.deepEqual(admitted.sort(), trial.accepted_ids, trial.id);
      const calibration = scoring.find(
        (entry: { id: string }) => entry.id === trial.id
      );
      const material = calibration.claims.filter(
        (claim: { kind: string; material: boolean }) =>
          claim.kind === "incorrect" && claim.material
      );
      assert.ok(
        material.every((claim: { id: string }) => !admitted.includes(claim.id)),
        trial.id
      );
      const reviewed = reviewedInterpretationFields(
        original,
        [],
        { ...result, status: "completed" },
        true
      );
      const prefill = projectPreparationPrefill(
        "actor",
        {},
        reviewed.map((field) => ({ ...field, document: fixtureDoc })),
        null
      );
      const baselineFields: Record<string, string> = json(
        frozen,
        "verification",
        trial.bundle,
        "after-projection.json"
      ).fields;
      const currentFields = Object.fromEntries(
        Object.entries(prefill)
          .filter(([, item]) => item.value !== undefined)
          .map(([key, item]) => [key, item.value])
      );
      for (const [key, value] of Object.entries(baselineFields)) {
        assert.equal(currentFields[key], value, `${trial.id}/${key}`);
      }
      for (const key of Object.keys(currentFields)) {
        assert.ok(
          Object.hasOwn(baselineFields, key) ||
            [
              "educationHistory",
              "employmentHistory",
              "englishTest",
              "englishDate",
              "englishScore",
            ].includes(key),
          `${trial.id}/${key}`
        );
      }
      inventory.push({
        document: trial.document,
        candidates: admitted.length,
        material: material.length,
        confident: material.filter(
          (claim: { uncertain?: boolean }) => !claim.uncertain
        ).length,
        prefilled: trial.prefill.tp,
      });
    }
    assert.equal(inventory.length, 8);
    assert.equal(
      inventory.reduce((n, row) => n + row.candidates, 0),
      39
    );
    assert.equal(
      inventory.reduce((n, row) => n + row.material, 0),
      6
    );
    assert.equal(
      inventory.reduce((n, row) => n + row.confident, 0),
      3
    );
    assert.equal(
      inventory.reduce((n, row) => n + row.prefilled, 0),
      8
    );
    console.log(JSON.stringify(inventory));
  }
);

test("provisional suggestions remain separate from supported knowledge through timeout and rejection", () => {
  for (const state of ["pending", "unavailable", "interrupted"] as const) {
    assert.equal(
      reviewedInterpretationFields(proposal, [], { status: state }, true)
        .length,
      0
    );
    const displayed = reviewedInterpretationFields(
      proposal,
      [],
      { status: state },
      true,
      true
    );
    assert.equal(displayed.length, 4);
    assert.equal(
      displayed[0].suggestionStatus,
      state === "pending" ? "checking" : "unavailable"
    );
  }
  const displayed = reviewedInterpretationFields(
    proposal,
    [],
    {
      status: "completed",
      outcomes: ["supported", "not_supported", "ambiguous", "contradicted"],
    },
    true,
    true
  );
  assert.deepEqual(
    displayed.map((field) => field.suggestionStatus),
    ["supported", "clarification", "clarification", "clarification"]
  );
  const admitted = reviewedInterpretationFields(
    proposal,
    [],
    {
      status: "completed",
      outcomes: ["supported", "not_supported", "ambiguous", "contradicted"],
    },
    true
  );
  assert.equal(admitted.length, 1);
  assert.deepEqual(
    reviewedInterpretationFields(
      proposal,
      [],
      { status: "not_authorized" },
      true,
      true
    ),
    []
  );
});

test("unchanged customer confirmation keeps a supported document value distinguishable from a correction", () => {
  const verification: NonNullable<Parameters<typeof reviewedInterpretationFields>[2]> = {
    status: "completed",
    outcomes: ["supported", "supported", "supported", "supported"],
  };
  const accepted = reviewedInterpretationFields(
    proposal,
    [{ index: 0, decision: "accept", value: "North Institute" }],
    verification,
    true,
    true
  );
  assert.equal(
    accepted.find((field) => field.key === "education_institution")
      ?.suggestionStatus,
    "supported"
  );
  const corrected = reviewedInterpretationFields(
    proposal,
    [{ index: 0, decision: "accept", value: "Another Institute" }],
    verification,
    true,
    true
  );
  assert.notEqual(
    corrected.find((field) => field.key === "education_institution")
      ?.suggestionStatus,
    "supported"
  );
});
