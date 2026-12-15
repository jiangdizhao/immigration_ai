# Student 500 cross-task memory repair R2

15 December 2026 (Australia/Sydney)  
**CROSS_TASK_MEMORY_PARTIALLY_IMPLEMENTED · LIVE_PRODUCTION_NO_GO**

The local candidate improves retrieval and context selection, including the recovered CV case. It does **not** establish the lawyer's complete cross-task conversation requirement or safe isolation in a Project with multiple applications. Offline provider-input inspection is not evidence of a live generated answer.

## Starting point and preservation

Branch `phase16-student500-end-to-end-agent`, HEAD `177cec0ea6b668ad0bfcab69afa7dc5560150619`. The starting candidate comprised 43 paths plus the prior investigation report. The pre-R2 binary diff was retained privately at `/tmp/s5-r2/before.patch` (SHA-256 `9cbacf6335f84ee797f5a7edb0915dec9582f6fa5f8ccecf1eb016d607035b4c`). Protected owner changes (57 tracked modifications and 2,065 excluded untracked paths) and the existing Git index were preserved; no Git integration was performed. The isolated synthetic database was identified as `immigration_ai_phase15_product_test`, role `phase15_m1_runner`, Unix socket port 55432, ledger through 0064. The synthetic replay was read-only, with no migration or record changes. No credentials or raw applicant text are included in this report.

## Implemented

- **Multilingual retrieval:** `projectSearchTerms` expands bounded Chinese/English document and topic vocabulary for education, employment, funding, insurance and other materials, and uses word segmentation. It supplies search terms only; it does not route answers or determine legal relevance. Exact authorized version, current clean scan, extraction and grant requirements remain in the document query. Filename and excerpt text contribute to relevance rather than relying on recency alone. The existing candidate bounds remain.
- **Document scope:** For a Student 500 task, document search uses exact saved application evidence links. When the Project has exactly one Student 500 application, it also permits exact versions returned by that application's existing preparation check, including existing automatic associations. When there are multiple applications, newly retrieved document excerpts are limited to explicit saved application bindings. Project application count, version and authorization are rechecked before dispatch. A single-application automatic association remains Project-scoped in origin and is not independent proof of applicant identity.
- **Budget and provider presentation:** The selected task remains the anchor. When the question matches retrieved evidence, lower-priority preparation entries are removed before relevant evidence under the existing 10,500-byte private-packet limit; whole units are removed to respect UTF-8 size limits. The actual Legal Service renderer distinguishes the current task, shared knowledge and limited historical conversation. Legacy task messages lacking trustworthy application and source provenance are excluded from the new cross-task memory bundle. No provider stage or model was added.
- **Preserved paths:** Existing GS review and sufficiency gates, selected task resolution, existing model mode contracts, and private Student 500 research boundary were not intentionally changed. Focused regression checks are described below; these are not a full journey acceptance.

## Before and after evidence

In the retained synthetic acceptance inputs, an Education turn included two CV excerpts, whereas the later CoE provider input contained five document excerpts but no CV. The Chinese query yielded no useful literal English matches in the examined ranking; the exact historical point at which the CV was lost was not established.

The R2 read-only replay used the recovered original synthetic applicant Project, the real selected CoE task, real document access and the actual context assembly and Fast provider-input renderer. The CV was not artificially bound for this replay: existing single-application preparation associations supplied its exact version. Five excerpts were returned; college, employment and project information, the current-task anchor and the question were present in final provider input. The serialized Project context was 9,837 UTF-8 bytes; the full provider input was 20,766 bytes and contains additional non-Project-context material. A second Chinese finance question from the same selected CoE task included relevant savings evidence and the task anchor; its Project context was 10,821 bytes. These are two deterministic input checks, not paid inference, and do not prove universal recall or answer quality.

## Scenarios and remaining limitations

| Scenario | Evidence and status |
| --- | --- |
| A: Education current task | Existing selected-task tests pass; no new complete conversation replay. Partially verified. |
| B: CoE current task after navigation | The actual CoE input included its current-task anchor; a live answer was not generated. Partially verified. |
| C: Cross-task document recall | Original CV content reached actual Fast input as above. Output quality remains unverified. |
| D: Previous Education recommendations | **Not implemented.** Existing task-chat binding and legacy messages do not provide trustworthy application and evidence provenance. No safely attributable assistant-recommendation retrieval was added. |
| E: Return to CoE focus after discussion | Selected-task anchor is preserved, but the full sequential conversational scenario was not demonstrated. |
| F: GS combining tasks | Existing GS tests pass and gates remain; a complete cross-task GS generation was not run. |

**Security limitation:** The new excerpt lookup itself is application-bound on multi-application Projects, but the existing shared preparation-check projection can include Project-level automatic associations and document fields. Existing current-chat/frontend history also has no proven application boundary when bindings are reused; historical text could outlive a source grant. Project facts and other Project-scoped context also need an application-scope assessment. Consequently, do not interpret this work as proving cross-application isolation or safe historical recall, and do not mark the feature ready for owner retest. Cross-user, cross-Project and empty/invalid version negative checks for the new document lookup returned no excerpts; these checks do not resolve the other paths.

The minimum remaining work is to establish server-derived application and evidence provenance for new messages and safe historical reuse, scope or withhold Project-level preparation/fact inputs when multiple applications exist, and ensure existing current-chat history cannot bypass revocation or application scope. Legacy records without sufficient provenance must remain excluded or require appropriate clarification. Whether that requires a schema migration or a policy decision has not been proven; no such change is proposed as already authorized.

## Focused validation

- Focused frontend offline tests: 48 individual tests across search, assistant context, selected step, Project context, task-chat persistence/HTTP and reviewed GS; zero failures or skips in those runs. Additional document semantic-verification and offline integration test files passed using the `react-server` condition; the evidence persistence test file passed. An initial invocation without that required condition failed at the server-only import and was rerun with the condition.
- Legal Service: 5 selected provider-context tests passed, 9 deselected, zero skips. The new test checks the separate task and shared-evidence labels in the provider input.
- A multibyte budget fixture exercises the final serialized payload and current-task/evidence retention. Synthetic read-only negative document lookups covered wrong actor, wrong Project and empty/invalid version sets. Revocation, superseded-version races, reused-chat cross-application isolation and historical assistant advice were not established end to end.
- Working-tree TypeScript check still reports the same 49 pre-existing diagnostics as the captured starting baseline; it is not a clean type-check pass. `git diff --check` passed. The isolated candidate frontend production build passed, generating 96/96 static pages; it ran in a separate local build copy.
- Paid provider requests: **0**. No live customer journey, production/staging/AWS operation, database migration, commit, push or deployment.

## Files changed by R2

- `chatbot/lib/projects/project-search-terms.ts` and `project-search-terms.test.ts` (new).
- `chatbot/lib/projects/student500-knowledge.ts`, `project-assistant-refresh.ts`, `project-assistant-context.test.ts`.
- `chatbot/lib/project-documents/postgres-evidence-persistence.ts`.
- `legal-service/app/services/project_context.py`, `legal-service/tests/test_phase13_project_context_provider.py`.
- This report, `docs/agent-memory/CURRENT_HANDOFF.md` and `docs/agent-memory/DECISIONS.md`.

These are local cumulative candidate edits, not a commit. Existing task and owner work remains separate.

## Manual review procedure

Inspect the synthetic Fast input for an Education question, navigate to CoE and ask about the earlier CV, then ask what is missing in the current step. Check the current-task anchor and source authorization on each turn. Treat this as an input inspection only: do not infer safe previous-advice recall, multi-application isolation or live answer quality. Avoid testing against real applicant information until the limitations above are resolved.
