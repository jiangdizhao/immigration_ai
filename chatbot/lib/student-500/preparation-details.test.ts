import assert from "node:assert/strict";
import { test } from "node:test";
import {
  student500FundsComparison,
  student500PreparationDetailsSchema,
} from "./preparation-details";
import { compareStandardIelts } from "./workspace-requirements";

const funds = {
  useStandardFundsBasis: true,
  tuitionDueAud: "18000",
  travelAud: "2000",
  availableFunds: "55000",
  fundsCurrency: "AUD",
  stayDays: "365",
};

test("standard funds arithmetic keeps date, currency, route and accompanying-family gates", () => {
  assert.deepEqual(student500FundsComparison(funds, "none", "2026-12-12"), {
    living: 29_710,
    target: 49_710,
    difference: 5290,
  });
  assert.equal(student500FundsComparison(funds, "none", "2028-01-05"), null);
  assert.equal(
    student500FundsComparison(
      { ...funds, fundsCurrency: "CNY" },
      "none",
      "2026-12-12"
    ),
    null
  );
  assert.equal(
    student500FundsComparison(
      { ...funds, fundingPath: "annual_income" },
      "none",
      "2026-12-12"
    ),
    null
  );
  assert.equal(
    student500FundsComparison(funds, "one_or_more", "2026-12-12"),
    null
  );
  assert.deepEqual(
    student500FundsComparison(
      {
        ...funds,
        accompanyingPartners: "1",
        accompanyingChildren: "1",
        schoolCostsAud: "13502",
        standardFamilySharesStay: true,
      },
      "one_or_more",
      "2026-12-12"
    ),
    {
      living: 44_553,
      target: 78_055,
      difference: -23_055,
    }
  );
});

test("IELTS comparison uses a known test date and a recorded standard score", () => {
  const result = {
    englishTest: "IELTS Academic",
    englishScore: "Overall 7.5; L 8.0",
    englishDate: "2026-10-10",
  };
  assert.deepEqual(compareStandardIelts(result, "2026-12-12"), {
    score: 7.5,
    withinTwoYears: true,
  });
  assert.equal(compareStandardIelts(result, null), null);
  assert.equal(compareStandardIelts(result, "2028-02-01"), null);
  assert.equal(
    compareStandardIelts(
      { ...result, englishTest: "Unspecified test" },
      "2026-12-12"
    ),
    null
  );
});

test("existing details still parse and structured funding retains provider separate from account holder", () => {
  const old = {
    background: "Saved qualification",
    sponsor: "Parent contribution",
  };
  assert.deepEqual(student500PreparationDetailsSchema.parse(old), old);
  const contribution = {
    id: "165368ae-5085-45eb-8da6-33a051fc6a28",
    provider: "parent",
    sources: ["business", "savings"],
    accountHolder: "applicant",
    institution: "Fictional Bank",
    amount: "5000",
    currency: "AUD",
    access: "conditional",
    notes: "Pending transfer confirmation",
  };
  const result = student500PreparationDetailsSchema.parse({
    ...old,
    fundingContributions: [contribution],
  });
  assert.deepEqual(result.fundingContributions?.[0], contribution);
});
