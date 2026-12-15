# Student 500 cross-task memory repair R3

15 December 2026 (Australia/Sydney)

**CROSS_TASK_MEMORY_PARTIALLY_IMPLEMENTED · LIVE_PRODUCTION_NO_GO**

R3 improves several concrete isolation paths and records a limited server-derived provenance marker. It does not complete safe conversation recall or the mandatory multi-application and revocation scenarios. It is not ready for owner acceptance or live conversation retest.

## Starting state and preservation

Actual branch `phase16-student500-end-to-end-agent`, HEAD `177cec0ea6b668ad0bfcab69afa7dc5560150619`; the R2 candidate and two earlier reports were present. Starting full binary diff: `/tmp/s5-r3/before.patch`, SHA-256 `78f3f377b0571457528817f3cf275f88b3cdc6aa24a2aada4936baa66ff21562`. The 57 protected tracked owner modifications match their recorded binary diff, and the 2,065 excluded untracked paths remain present. The Git index remains unchanged and empty. TypeScript regenerated the protected `tsconfig.tsbuildinfo` during checking; its exact pre-R3 contents were restored and the protected binary-diff comparison passed again.

The existing synthetic PostgreSQL instance was verified read-only as database `immigration_ai_phase15_product_test`, role `phase15_m1_runner`, Unix socket port 55432. The local sandbox could not reach the socket; the verified identity and the read-only replay ran outside the sandbox. No data was written, no migration was applied, and no production, staging or AWS resource was accessed.

## Implemented and verified

- **Browser history containment:** Fast and the shared Legal Check/Premium widget route send only the current user message in a private Student 500 turn, instead of browser-supplied earlier user messages. This prevents that particular path from carrying an earlier application's or withdrawn-source text into the provider input. It also temporarily removes normal same-chat conversational continuity: this is a material limitation, not a completed memory solution. Other intake, attachment and backend-state paths have not all been proven application-scoped.
- **Preparation projection:** `currentPreparationCheck` accepts an optional server-derived exact-document-version scope. For a multi-application selected task, `readStudent500Knowledge` uses the selected application's explicit version bindings to scope both combined evidence and supported extracted fields, and uses the same scope when rechecking identity before dispatch. Existing ordinary check callers remain unscoped. Unit tests cover the version filter; a complete database-backed multi-application attack test was not run.
- **Project-wide projection:** For a selected Student 500 application when the server count is not exactly one or is unavailable, the provider projection withholds unattributed Project facts, the Project-wide matter index and navigation candidates. The selected task and scoped preparation remain. A synthetic context fixture verifies the other application's identifier and a Project-fact sentinel are absent. This conservative restriction can withhold legitimate shared information.
- **Partial provenance:** After a response, the existing assistant metadata path receives server-derived actor, Project, selected application, task, Chat and turn identity, plus the Project-document version/run/evidence and Project-fact version identifiers actually present in the packet. This record is explicitly `dependenciesComplete: false` and `recallEligible: false`. It contains no document excerpt or fact value. It is not a complete record of preparation, chat attachments, backend state, source authorization or indirect dependencies. The existing message-part construction preserves the marker in a deterministic test; actual database persistence and retrieval of this new marker were not tested.
- **R2 regression:** The verified isolated original synthetic Project was replayed read-only through the existing context assembly. CoE remained selected; five excerpts included the CV and its synthetic education/employment/project details. The actual Fast provider-input renderer retained the selected-task anchor, relevant CV content and question (20,766 UTF-8 bytes total). This establishes input inclusion only, not model-answer quality.

## Remaining blockers and minimum work

New customer statements and assistant recommendations are **not** safely retrievable across tasks. Legacy messages lack reliable application/source attribution. The partial assistant marker cannot be admitted to recall: it omits source dependencies of preparation summaries, intake, conversation attachments and indirect historical inputs, as well as complete grant/revision validation. The current user message is persisted before the selected task and full provider inputs are resolved. Reused stage bindings are Project-and-step scoped, not application-scoped. Shared-check scoping and withholding facts alone do not prove isolation of all provider channels or withdrawal/supersession handling. R2's existing single-application automatic document association remains Project-scoped and a single application count does not prove individual historical document ownership.

The smallest next engineering step is to establish a server-validated turn-to-application binding and a complete dependency manifest for all actual private provider inputs, including indirect conversation dependencies, and revalidate those dependencies before both same-chat and cross-task reuse. Scope existing attachments, intake and backend state to that binding or withhold them when attribution is unavailable. Preserve explicitly valid shared sources, and exclude ambiguous legacy material. This may be possible using existing turn/message metadata; a migration or policy change has not been established as necessary. The current partial marker must not be promoted into a recall authorization.

## Acceptance scenarios

| Scenario | Result |
| --- | --- |
| A current CoE focus | Selected CoE anchor present in the actual captured Fast input; exact question and generated answer not exercised. Partial. |
| B original CV | Recovered original synthetic case reaches actual Fast input without a new artificial CV binding. Pass for input inclusion; no live answer. |
| C new conversation | Not implemented. No actual persist-and-retrieve Education recommendation test. |
| D focus restoration | No sequential cross-task conversation; not demonstrated. |
| E revocation | Exact version filter tested in isolation; no real revocation/supersession and subsequent historical-memory test. Not demonstrated. |
| F multiple applications | Synthetic provider projection withholds Project facts and other application index; exact-version check filter tested. Reused chats, current attachments, backend state and legitimately shared data were not exercised end to end. Not demonstrated. |
| G legacy | Existing cross-task Student 500 legacy retrieval remains disabled; no paired safe-new/unsafe-legacy persistence test. Not demonstrated. |
| H regressions | Selected-task and UTF-8 budget fixture, multilingual term tests, GS unit/route tests, document-version filter and mode provider-context tests passed as below. Full independent-chat, live authorization and all-mode application isolation were not demonstrated. |

## Validation

- Project assistant context: 20 tests passed. Conversation turn ledger: 32; message parts: 11; widget route contracts: 12; widget selected-step contracts: 3. New browser-history, partial-provenance and exact-version-scope tests: one each. Existing multilingual retrieval: 2; reviewed GS: 4; GS route: 1. No skips in these runs.
- Legal Service provider context: 5 passed, 9 deselected, zero skipped. This does not constitute end-to-end mode acceptance.
- The isolated candidate frontend production build passed, including 96/96 generated pages. Working-tree TypeScript reports the same 49 diagnostics as the R2 baseline, byte-for-byte identical diagnostic output; it is not a clean TypeScript pass. `git diff --check` passed. A targeted Biome check/write reported 22 lint errors, including existing candidate style findings; it was not a lint pass.
- Zero paid provider calls. No live model output, migration, commit, push or deployment.

## R3 changed files

- `chatbot/app/api/widget-chat-fast/route.ts`, `chatbot/app/api/widget-chat-direct/route.ts`.
- `chatbot/lib/projects/student500-knowledge.ts`, `project-assistant-refresh.ts`, `project-assistant-context.test.ts`.
- `chatbot/lib/projects/student500-frontend-history.ts` and its test; `student500-turn-provenance.ts` and its test (new).
- `chatbot/lib/student-500/current-preparation-check.ts`, `document-version-scope.ts` and its test (the last two new).
- This report, `docs/agent-memory/CURRENT_HANDOFF.md` and `docs/agent-memory/DECISIONS.md`.

## Manual inspection after remaining work

Use only synthetic data. On Education, persist a user statement and an assistant recommendation, then switch to CoE and inspect the actual provider input for the attributable pair and its historical label. Ask an implicit current-step question and confirm CoE priority. Repeat after document revocation and with a second application, including reused chats and genuinely shared documents. Confirm restricted data never appears and same-application continuity remains useful. This procedure is future acceptance work, not a claim that the present candidate passes it.
