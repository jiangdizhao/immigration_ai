import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_STUDENT_500_CONTEXT } from "./contracts";
import {
  evidenceDeclarationLine,
  financeContextFundingLines,
  fundingPreparationLines,
  preparationSourceNotes,
  student500PreparationComparison,
} from "./preparation-comparison";
import {
  buildStarterDraft,
  normalizeEditedSections,
} from "./preparation/gs-draft";
import {
  copyReadyGsText,
  officialGsResponseText,
} from "./preparation/gs-questions";

const account = {
  id: "3c85c8c2-65bd-4acf-a48a-62f2071c817b",
  institution: "",
  notes: "",
};

test("Finance keeps saved expenses with declared, accessible and conditional funds in the same context", () => {
  const details = {
    availableFunds: "44000",
    fundsCurrency: "AUD",
    tuitionDueAud: "17250.50",
    travelAud: "1525",
    fundingContributions: [
      {
        ...account,
        provider: "self",
        sources: ["savings"],
        accountHolder: "applicant",
        amount: "20400",
        currency: "AUD",
        access: "available",
      },
      {
        ...account,
        provider: "parent",
        sources: ["salary"],
        accountHolder: "applicant",
        amount: "14600",
        currency: "AUD",
        access: "available",
      },
      {
        ...account,
        provider: "parent",
        sources: ["business"],
        accountHolder: "contributor",
        amount: "9000",
        currency: "AUD",
        access: "conditional",
        notes: "Awaiting bank confirmation",
      },
      {
        ...account,
        provider: "self",
        sources: ["savings"],
        accountHolder: "applicant",
        amount: "1250",
        currency: "CNY",
        access: "available",
      },
    ] as const,
  };
  const comparison = student500PreparationComparison(
    {
      ...details,
      fundingContributions: details.fundingContributions.map((row) => ({
        ...row,
        sources: [...row.sources],
      })),
    },
    EMPTY_STUDENT_500_CONTEXT
  );
  const text = financeContextFundingLines(comparison, details).join("\n");
  assert.match(text, /Applicant-reported aggregate: AUD 44000/);
  assert.match(text, /Reportedly accessible funding .*AUD 35,000, CNY 1,250/);
  assert.match(text, /Conditional funding .*AUD 9,000/);
  assert.match(
    text,
    /customer-reported expenses: applicable tuition due after evidenced payments AUD 17,250\.5; estimated travel expenses AUD 1,525/
  );
  assert.match(
    text,
    /AUD 9000 · contributor-held account · conditional access.*Awaiting bank confirmation/
  );
  assert.doesNotMatch(
    fundingPreparationLines(comparison).join("\n"),
    /customer-reported expenses|subtotal of recorded contribution amounts/
  );
});

test("Finance distinguishes missing expenses, explicit zero and changed saved amounts", () => {
  const view = student500PreparationComparison({}, EMPTY_STUDENT_500_CONTEXT);
  const text = (expenses: Parameters<typeof financeContextFundingLines>[1]) =>
    financeContextFundingLines(view, expenses).join("\n");
  assert.match(
    text({ tuitionDueAud: "", travelAud: undefined }),
    /tuition due after evidenced payments not recorded; estimated travel expenses not recorded/
  );
  assert.match(
    text({ tuitionDueAud: "0", travelAud: "14.75" }),
    /tuition due after evidenced payments AUD 0; estimated travel expenses AUD 14\.75/
  );
  assert.match(
    text({ tuitionDueAud: "38122", travelAud: "0.00" }),
    /tuition due after evidenced payments AUD 38,122; estimated travel expenses AUD 0/
  );
  assert.doesNotMatch(text({}), /available funding|conditional funding/i);
});

test("reported totals, same-currency rows and source-scoped comparisons stay separate", () => {
  const view = student500PreparationComparison(
    {
      availableFunds: "55000",
      fundsCurrency: "AUD",
      tuitionDueAud: "18000",
      travelAud: "2000",
      stayDays: "365",
      useStandardFundsBasis: true,
      fundingSource: "Bank statement records savings of 30000 AUD.",
      fundingContributions: [
        {
          ...account,
          provider: "parent",
          sources: ["salary"],
          accountHolder: "applicant",
          amount: "25000",
          currency: "AUD",
          access: "available",
        },
        {
          ...account,
          id: "2dbc1c4a-7f80-41f4-b164-2ac2d9b10945",
          provider: "self",
          sources: ["savings"],
          accountHolder: "applicant",
          amount: "60000",
          currency: "CNY",
          access: "unknown",
        },
      ],
    },
    { ...EMPTY_STUDENT_500_CONTEXT, asOfDate: "2026-12-12", dependants: "none" }
  );
  assert.equal(view.comparison?.target, 49_710);
  assert.equal(view.comparison?.difference, 5290);
  assert.equal(view.itemizedDifference, 30_000);
  assert.equal(view.contributions.length, 2);
  const text = fundingPreparationLines(view).join("\n");
  assert.match(
    text,
    /AUD 55000[\s\S]*AUD 49710\.00[\s\S]*AUD 5290\.00[\s\S]*30000 AUD[\s\S]*AUD 25000[\s\S]*CNY 60000/
  );
});

test("future reference date and conditional access do not become a missing date or a quantified shortfall", () => {
  const view = student500PreparationComparison(
    {
      fundingContributions: [
        {
          ...account,
          provider: "parent",
          sources: ["business"],
          accountHolder: "contributor",
          amount: "",
          currency: "",
          access: "conditional",
        },
      ],
    },
    {
      ...EMPTY_STUDENT_500_CONTEXT,
      asOfDate: "2028-01-05",
      financialEvidence: "reported_not_held",
    }
  );
  assert.equal(view.referenceDate, "2028-01-05");
  assert.equal(view.comparison, null);
  assert.match(
    fundingPreparationLines(view).join("\n"),
    /business funds.*amount and currency unknown.*contributor-held account.*conditional access/
  );
  const financial = view.declarations.find(
    (entry) => entry.step === "student500_finance"
  );
  assert.ok(financial);
  assert.match(evidenceDeclarationLine(financial), /reported not held/);
  assert.deepEqual(
    preparationSourceNotes([
      "legal_source_not_verified",
      "as_of_date_outside_declared_coverage",
    ]).length,
    1
  );
});

test("the legacy draft can save additional official answers without changing its existing sections", () => {
  const previous = buildStarterDraft([]).sections;
  const edited = normalizeEditedSections({
    previous,
    edits: [
      {
        sectionKey: "other_relevant_information",
        text: "Additional evidence (transcript).",
      },
      {
        sectionKey: "additional_student_visa_history",
        text: "My recorded visa history.",
      },
    ],
  });
  assert.equal(edited.length, previous.length + 2);
  assert.deepEqual(edited.slice(0, previous.length), previous);
  assert.match(
    officialGsResponseText(edited),
    /Other relevant information.*\nAdditional evidence \(transcript\)\./
  );
  assert.match(
    officialGsResponseText(edited),
    /Additional visa history.*\nMy recorded visa history\./
  );
  assert.equal(
    copyReadyGsText("I studied computing (major in AI) (source: 7)."),
    "I studied computing (major in AI)."
  );
});
