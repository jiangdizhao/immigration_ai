import assert from "node:assert/strict";
import test from "node:test";
import { gsQuestions } from "./gs-questions";
import { REVIEWED_GS_NOTICE } from "./reviewed-gs";
import { buildPreparationCheck } from "../preparation-check";
import { EMPTY_STUDENT_500_CONTEXT } from "../contracts";
import { baselineParameters } from "../requirement-parameters";

test("direct GS POST enforces the saved gate before generation and rechecks authorization after it", async () => {
  const id = "123e4567-e89b-42d3-a456-426614174000";
  const original = process.env.OPENAI_API_KEY;
  const previous = new Map<string, NodeModule | undefined>();
  function fake(name: string, exports: unknown) {
    const key = require.resolve(name);
    previous.set(key, require.cache[key]);
    require.cache[key] = {
      id: key,
      filename: key,
      loaded: true,
      exports,
    } as NodeModule;
  }
  let details = {};
  let calls = 0;
  let revoked = false;
  try {
    process.env.OPENAI_API_KEY = "offline";
    fake("@/app/(auth)/auth", {
      auth: async () => ({ user: { id, type: "regular", role: "user" } }),
    });
    fake("@/lib/project-documents/configured-runtime", {
      isProjectDocumentActorAllowed: () => true,
      projectDocuments: {
        application: { reviewedInformation: async () => [] },
      },
    });
    fake("@/lib/ratelimit", { checkIpRateLimit: async () => {} });
    fake("@/lib/projects/student500-knowledge", {
      projectStudent500DocumentExcerpts: async () => [],
    });
    const context = {
      ...EMPTY_STUDENT_500_CONTEXT,
      applicationPlace: "offshore" as const,
    };
    fake("@/lib/student-500/postgres-repository", {
      student500PreparationDetailsForOwner: async () => ({
        applicationRevision: 1,
        versions: [{ revision: 2, details }],
        context,
      }),
    });
    fake("@/lib/student-500/preparation/runtime", {
      student500PreparationService: {
        get: async () => ({
          latestDraft: { draftId: id, stale: false },
          applicationRevision: 1,
          preparationDetailsRevision: 2,
        }),
      },
    });
    fake("@/lib/student-500/current-preparation-check", {
      currentPreparationCheck: async () => ({
        ...buildPreparationCheck(
          {
            applicationRevision: 1,
            detailsRevision: 2,
            context,
            details,
            evidence: [],
            rules: {
              version: "fixture",
              state: "checked",
              wordLimit: 150,
              checkedThrough: "2026-12-14",
              topics: {},
              parameters: baselineParameters,
            },
            gsVersion: id,
            gsReviewed: true,
          },
          "2026-12-15"
        ),
        wordLimit: 150,
        identity: revoked ? "changed" : "initial",
      }),
    });
    fake("@ai-sdk/openai", {
      openai: {
        chat: (model: string) => {
          assert.equal(model, "gpt-5.6-luna");
          return "offline";
        },
      },
    });
    fake("ai", {
      Output: { object: () => ({}) },
      generateText: async ({ prompt }: { prompt: string }) => {
        calls++;
        assert.match(prompt, calls === 3 ? /苹果/ : /家乡/);
        assert.match(prompt, /信息系统/);
        if (calls === 2) revoked = true;
        return {
          output: {
            result:
              calls === 3
                ? {
                    status: "insufficient",
                    section: "future_plans",
                    action: "请说明毕业后如何使用所学。",
                  }
                : {
                    status: "complete",
                    sections: Object.fromEntries(
                      gsQuestions
                        .slice(0, 4)
                        .flatMap((q) => [...q.sections])
                        .map((sectionKey) => [
                          sectionKey,
                          {
                            text:
                              calls === 4
                                ? "非英文"
                                : "My proposed course is in information systems.",
                            translation: "我计划学习信息系统。",
                            sources: [2, 3],
                            question: null,
                          },
                        ])
                    ),
                  },
          },
        };
      },
    });
    const route = require("@/app/api/projects/[projectId]/student-500-applications/[applicationId]/reviewed-gs/route");
    const post = () =>
      route.POST(
        new Request("http://localhost/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            draftId: id,
            sources: [],
            locale: "zh-CN",
            consent: REVIEWED_GS_NOTICE,
            includeProjectSources: true,
          }),
        }),
        { params: Promise.resolve({ projectId: id, applicationId: id }) }
      );
    assert.equal((await post()).status, 422);
    assert.equal(calls, 0);
    details = {
      background: "我刚毕业，目前和家人同住",
      educationHistory: "计算机本科",
      employmentStatus: "no_work",
      course: "信息系统",
      provider: "Test College",
      studyObjective: "该校的软件项目符合我的技术兴趣",
      gsUnderstanding: "课程包含实习和研究",
      gsBenefits: "提升开发能力",
      gsFuture: "回家乡开发软件",
      gsFutureUse: "work",
      gsOtherStatus: "none",
      previousStudentVisa: "no",
      gsNotesConfirmed: "confirmed",
    };
    assert.equal((await post()).status, 200);
    assert.equal(calls, 1);
    assert.equal((await post()).status, 409);
    assert.equal(calls, 2);
    revoked = false;
    details = {
      ...details,
      gsFuture: "我昨天吃了一个苹果，今天早上喝了牛奶。",
    };
    const negative = await post();
    assert.equal(negative.status, 422);
    assert.deepEqual(await negative.json(), {
      status: "information_required",
      section: "future_plans",
      action: "请说明毕业后如何使用所学。",
    });
    assert.equal(calls, 3);
    details = { ...details, gsFuture: "回家乡开发软件" };
    assert.deepEqual(await (await post()).json(), {
      status: "incomplete_generation",
    });
    assert.equal(calls, 4);
  } finally {
    if (original === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = original;
    for (const [key, entry] of previous) {
      if (entry) require.cache[key] = entry;
      else delete require.cache[key];
    }
  }
});
