# Student 500 conversation memory closure R4

15 December 2026 (Australia/Sydney)

**CROSS_TASK_MEMORY_READY_FOR_OWNER_RETEST · LIVE_PRODUCTION_NO_GO**

The [final offline acceptance](#final-r4-offline-acceptance) below supersedes the initial checkpoint. The initial evidence is preserved for comparison.

## Initial implementation checkpoint

**CROSS_TASK_MEMORY_CLOSURE_BLOCKED · LIVE_PRODUCTION_NO_GO**

R4 is incomplete. The candidate records more durable turn identities and includes a bounded persisted-pair reader and preliminary snapshot validation, but it does **not** restore customer-facing conversation memory. The reader is deliberately not connected to serving and the existing production marker remains ineligible. Complete source capture, real authorization revalidation and the required end-to-end acceptance remain unfinished. This is an implementation gap, not an established need for an additional owner policy decision or database migration.

## Baseline and protection

Branch `phase16-student500-end-to-end-agent`, HEAD `177cec0ea6b668ad0bfcab69afa7dc5560150619`. Starting tracked binary diff is saved at `/tmp/s5-r4/start.patch`, SHA-256 `6655abfb5caf334dd24068ef45a2078204ded387dccc3ef8eed3253779b9e97d`. The 57 protected owner tracked modifications match their recorded binary diff; the 2,065 excluded untracked paths remain. Git index remains unchanged and empty. No prior report was overwritten.

Before synthetic database writes, the designated socket was checked: database `immigration_ai_phase15_product_test`, role `phase15_m1_runner`, port 55432, ledger 65 entries, latest timestamp `1797292800000`, matching local journal migration `0064_student500_task_chats`. The sandbox cannot reach the socket; the authorized fixture tests ran outside it. No migration, production/staging/AWS access, paid model call, commit, push or deployment occurred.

## Implemented

- `beginWidgetTurn` now returns the durable ledger-assigned user-message identity on executable turns. Fast and Direct attach that identity, the server-issued turn ID and deterministic assistant-message ID to the existing R3 server-derived assistant scope marker. It remains version 1, `dependenciesComplete: false` and `recallEligible: false`. This strengthens pair attribution after completion but does not itself establish a reusable authorization snapshot, nor does it make failed or legacy turns eligible.
- A new server-only reader queries at most 60 completed `ConversationTurn` records joined to the owning Chat, Project stage binding and both persisted messages. A separate selector requires exact actor, Project, application, Chat, turn, message and stage identity, a version-2 complete/eligible marker, and successful caller-supplied source validation. It prefers current-task pairs, requires relevance for other tasks, deduplicates text and returns at most six pairs. **The existing producer does not emit version 2, the reader has no production caller, and it is not sent to Legal Service.** The source validator callback is an integration boundary, not itself evidence of authorization.
- A narrow, bounded snapshot-validation primitive checks supplied Project evidence and fact references using caller-supplied verifiers. It does not yet capture or validate source-backed preparation, inherited conversation, attachments, intake or Legal Check backend state, nor is it wired to real grant/Fact verifiers. It must not be treated as complete source provenance.
- Existing R2 document retrieval, source selection and private research separation were not intentionally changed. R3's latest-user-only serving behavior remains; ordinary same-task continuity therefore remains impaired.

## Synthetic persistence evidence and limitations

Three uniquely identified synthetic fixtures were created and cleaned up, each containing one new user, Project, application, Chat, Project Chat binding, stage binding and completed turn with a user/assistant message pair. Each run rechecked database identity and ledger before writing and deleted only records bearing its newly generated IDs. No existing synthetic Project, source or historical records were changed.

Two probes used the real `beginWidgetTurn` and `completeWidgetTurn` persistence services, then the new database reader. A **manually constructed synthetic version-2 marker and fake source verifier** yielded one paired read, zero for a different application and zero when the fake verifier denied the source. One of those probes closed the runtime pool before reading, demonstrating a fresh database connection. These are useful persistence and filter tests, not actual product turn attribution, genuine source authorization or provider-input acceptance.

The third probe used the actual R4 provenance function with ledger-assigned turn/message IDs, an intentionally constructed synthetic task-context object and real turn persistence. After reconnecting, the marker's incomplete status correctly yielded zero eligible pairs. This confirms the important failure: newly produced ordinary markers are still not reusable. No real grant revocation, withdrawal, supersession, re-grant, multi-application journey or actual route/provider capture of recalled history was performed.

## Required acceptance results

| Test | Result |
| --- | --- |
| 1 Same-task continuity | **Fail / not implemented:** serving still keeps only the latest user message. |
| 2 Cross-task recall | **Fail / not implemented:** no production marker eligible and no serving integration. |
| 3 Persistence and reload | Actual synthetic pair persisted and a reader test reconnected, but its eligible marker and validator were test constructs. Not an end-to-end product pass. |
| 4 Current-task focus restoration | No cross-task conversation lifecycle available; not demonstrated. |
| 5 Original R2 CV | Read-only replay of the recovered original synthetic Project returned five excerpts including the CV; actual Fast renderer included synthetic college, employment, project, selected-task anchor and question. Input-only pass, not a generated-answer test. |
| 6 Revocation and inherited history | Not implemented/tested against actual grants or source lifecycles. Fake denial is not a revocation test. |
| 7 Unrelated additions/progress | Not tested; complete per-source snapshot capture is missing. |
| 8 Multi-application isolation | Selector rejects a constructed mismatched application, but no real multi-application Project/provider journey or full input-channel isolation test. Not passed. |
| 9 Legacy handling | Version-1/incomplete markers and absent metadata are excluded by the new disconnected reader; actual mixed old/new serving and history display were not tested. |
| 10 Lifecycle/regressions | Existing ledger, route-contract and selected-step tests pass; GS and multilingual unit tests pass. Full controlled-provider context and cross-user/Project acceptance not run. |

## Focused verification

The new selection tests passed 3/3; source-snapshot tests 1/1; provenance test 1/1. Existing turn-ledger tests passed 32/32, widget-route contracts 12/12, active-step contracts 3/3, multilingual terms 2/2, reviewed GS 4/4 and reviewed-GS route 1/1; zero skips in these runs. Seven directly affected history/provenance files passed the targeted Biome check. The isolated candidate frontend build compiled and generated 96/96 pages. The working-tree TypeScript check with incremental writes disabled reported the same 49 baseline diagnostics, byte-for-byte identical to the R3 baseline; it was not a clean type-check pass. `git diff --check` passed.

The test fixtures and diagnostic scripts remain under `/tmp/s5-r4/`; raw applicant content and credentials are not included in this report. No provider request was made.

## Remaining work and exact blocker

The approved R4 functionality cannot be declared complete because the current implementation still lacks: (1) a server-issued complete version-2 snapshot covering the actual private inputs sent to the model, including preparation/check provenance, document grants and versions, facts, Chat attachments, intake, Legal Check state and inherited history; (2) real pre-dispatch revalidation of each relevant source; and (3) integration of verified same-task and cross-task pairs into the final provider input without duplicating the current question. Selected application validation must be bound to the admitted turn and replay/fencing semantics must be preserved. The disconnected reader's current tests cannot substitute for those requirements.

Implement and validate those connections, then run the real isolated revocation/withdrawal/supersession, unrelated-addition and multi-application scenarios specified in R4. The remaining work is within the already approved architecture and synthetic-test authorization; no additional owner decision has been shown necessary. Do not enable the reader on the strength of fabricated or incomplete snapshots.

## Exact R4 files

- `chatbot/lib/conversations/widget-turn.ts`.
- `chatbot/app/api/widget-chat-fast/route.ts` and `chatbot/app/api/widget-chat-direct/route.ts`.
- `chatbot/lib/projects/student500-turn-provenance.ts` and `student500-turn-provenance.test.ts`.
- New `chatbot/lib/projects/student500-paired-history.ts`, `student500-paired-history-selection.ts`, `student500-paired-history-selection.test.ts`, `student500-source-snapshot.ts` and `student500-source-snapshot.test.ts`.
- This report and the current handoff/decision notes.

## Manual retest after completion

Use a new synthetic Project only. Persist an Education question and answer, ask a follow-up in Education, then ask for the Education advice from CoE. Inspect final provider inputs and task identity. Revoke the actual source grant and confirm both direct and inherited recall are withheld, then add an unrelated document and verify unrelated memory survives. Repeat with a second application and all three modes. This is a future procedure, not evidence of acceptance.

## Final R4 offline acceptance

15 December 2026 · **CROSS_TASK_MEMORY_READY_FOR_OWNER_RETEST** · **LIVE_PRODUCTION_NO_GO**

The original four gaps are closed. All three private widget routes now persist usable version-2 provenance on covered turns. The production assembler reads paired history and verifies its sources before including it. This result covers offline serving, persistence and provider inputs. No live response quality, owner acceptance or release determination is inferred.

### Serving and authorization

- The existing turn ledger still admits the user before generation. Task identity partitions the request hash to prevent a client turn ID from replaying another application's result. The client selection is only a hint. The server checks fresh workflow revisions, the owner application and stage binding. Successful leased completion binds the validated actor, Project, application, task, stage, Chat, turn, client turn and both message IDs to the assistant metadata. A partial or unpaired record cannot establish eligibility.
- The server reads at most 60 completed turns joining the owner, Project conversation, stage and both messages. It checks the identities and snapshot before reuse. It deduplicates pairs and selects recent local and relevant other-task exchanges using R2 terms. Up to three labeled pairs enter the existing eight-record private preparation channel after the leading task records. Customer questions and earlier recommendations retain their roles and source task. The current question travels separately. The existing 10,500-byte selection and 12,000-byte backend packet limits still apply. Lower-ranked history can be omitted. The renderer gives current confirmed information and the selected task precedence.
- The bounded snapshot records references only. It covers up to 32 exact document versions, 20 facts and eight Chat attachments. It collects retained excerpts, document-backed preparation checks and fields, confirmed facts and the flattened dependencies of retained historical pairs. It uses the existing authenticated scan, latest version, owned current extraction, AI notice grant, interpretation/review/verification revision and current application associations. Fact checks use the fresh authorized stable projection and independent reference verification, plus the exact publication and AI-use grant. Changed or missing dependencies exclude the pair. General workflow revisions and unrelated uploads do not expire history.
- In a multi-application Project, provider preparation checks and excerpts use the selected application's explicit version associations. The same version can be associated with both. Unattributed Project indexes and facts are withheld. Chat-only attachments are excluded by the existing Project conversation query, with an additional ambiguous-scope guard. Raw browser history, unscoped intake and Chat-wide Legal Check compact state are excluded from private task inputs. All three modes use the same server packet. Public research and ordinary non-private matter behavior retain their existing paths.
- A retained draft, admissions detail or saved-summary passage without a complete reusable source chain makes that answer ineligible. Unsupported or oversized snapshots never become partially eligible. Older unmarked, version-1, incomplete, failed or mismatched turns stay outside model memory. Authorized Chat display is unchanged. No backfill, schema change, new provider stage or model change was used.

### Actual lifecycle and provider evidence

The final run invoked the three actual widget POST handlers with a controlled synthetic session and transport responses. It used real PostgreSQL admission, application lookup, task projection, grant checks, message completion and subsequent reads. The harness checked server-produced markers against both persisted message IDs and their text. It supplied neither a version-2 marker nor a source-validation callback. The captured request bodies went through Python QueryRequest validation and the actual Fast and Premium client request builders with offline clients. Legal Check used the serving adapter, a synthetic matter containing foreign state and the real AgentRuntime user-message builder with controlled execution.

The final sequence had **28 completed synthetic turns** (26 Fast, one Premium, one Legal Check), plus replay and rejected requests. The recovered CV was a separate read-only capture. Every final turn input had its question once and excluded forged earlier messages and intake. Fast and Premium private client requests omitted hosted tools. Legal Check passed private scope and empty legacy compact state. No live Legal Service database or paid provider was used.

| Test | Final result and evidence |
| --- | --- |
| 1. Education continuity | Pass. Turns 1–2 persisted the question and recommendation, closed the application pool and recalled both into the next Fast request. One pair, one current question. |
| 2. Education to CoE | Pass. Turn 3 contained both Education messages, the source stage, historical recommendation label and the selected CoE application. The final input measured 16,412 UTF-8 bytes including the separate business-state section. |
| 3. Reload | Pass. Fresh database connections before turns 2, 3 and 4. Repeating the cross-task question as a new turn still returned the persisted Education exchange. The original idempotent replay made no further transport call. |
| 4. Focus | Pass. Turn 5 used the implicit Chinese follow-up and retained the selected CoE task and step summary after the Education discussion. |
| 5. R2 CV | Pass. The unchanged recovered synthetic application returned five excerpts. The final Fast input contained the original college, employer, technical project, question and CoE anchor, 20,766 UTF-8 bytes. |
| 6. Authorization | Pass. Turns 6–13 used scanned, extracted evidence. Under multilingual text pressure, turn 9 contained the prior recommendation without the original excerpt, yet its snapshot still included that version and grant. Revocation removed direct and inherited recommendations from both chats. A new grant allowed fresh evidence while the old advice remained excluded. A higher version on the same synthetic asset suppressed the old version and renewed advice. Withdrawal later removed a shared version and affected history. Turns 17–19 also demonstrated current fact reuse followed by removal of the fact and dependent history on grant revocation. |
| 7. Unrelated additions | Pass. A second authorized document and an unrelated health preparation save did not remove the earlier Education recommendation. The initial supersession probe exposed overbroad invalidation. Restricting captured dependencies to retained content fixed it, and the fresh answer after supersession remained eligible. |
| 8. Scope isolation | Pass. Two actual applications reused both stage Chats. Turns 20–24 separated saved employment, single-application evidence and prior answers in both directions. The exact shared version was visible to both until withdrawal. Changing application on a used client turn returned 409. Foreign user access returned 404 and a foreign Project selection was rejected. A seeded Chat attachment and its filename stayed excluded, consistent with the existing Project query. Actor-only Project fact content did not cross applications. |
| 9. Legacy | Pass. The owner history reader displayed a new synthetic unpaired legacy row. Its text was absent from model requests while new eligible pairs continued to work. No legacy record was altered. |
| 10. Lifecycle and regressions | Pass. Turns 25–28 carried an Education recommendation into Premium, Premium advice into Legal Check and Legal Check advice back into Fast. The controlled Legal Check matter's foreign text was absent. Focused tests also covered failed turns, lease and concurrent ownership, replay, independent stage Chats, bilingual retrieval, UTF-8 limits, document authorization and GS gates. |

### Fixture accounting and verification

The designated local Unix socket, role, database and ledger were checked before writes. The ledger remained at 65 entries through 0064, including the expected last hash. The continuation used six uniquely owned base fixtures across the Fast proof, setup checks and consolidated lifecycle runs. Each had one synthetic user, Project and initial application, two stage Chats and five durably completed base turns. The final run used a rollback-only outer transaction with database savepoints for the additional 23 turns, a second application, four actual local uploads with ClamAV scans and extraction, a higher-version fixture, preparation revisions, grants, a synthetic fact, a Chat attachment and an unpaired message. This allowed append-only rows to roll back without disabling guards. Cross-connection evidence comes from the committed base turns. Only the task's base rows and temporary files were cleaned. Postflight counted zero R4 fixture users and zero fixture-titled Chats.

During harness setup the original temporary directory failed the existing storage permissions check. A private temporary directory under the local synthetic state root passed. The first attachment expectation incorrectly assumed Project Chats could use standalone Chat files. The test was corrected to verify the actual exclusion and allow the customer's independent same-application statements. These probes do not count as acceptance passes.

- **120 TypeScript tests passed, zero failed, zero remaining skips** across 19 focused files. This includes 32 turn-ledger, 15 widget contracts, 13 stage Chat, five reviewed-GS and 17 document tests. The server-only suite ran with the React server condition. The initially skipped frozen DIRE test passed with both preserved fixture directories supplied.
- **19 Python tests passed** across the Project context provider and Default serving suites. The new regression exercises all three historical labels and Legal Check matter-state exclusion.
- Biome checked all 19 affected TypeScript files. The isolated Next build compiled and generated 96/96 pages. The non-incremental TypeScript check returned 49 existing diagnostics, byte-identical to the R3 baseline (SHA-256 `914e2473b34bb2a3157d45486c1fc53f294feb3ff6ed28491d1381faf8809727`). No new diagnostics. The full repository type check remains non-green.
- Private local evidence in `/tmp/s5-r4/` includes `run.py`, `lifecycle.cjs`, `capture.py`, `provider.log`, `focused-final.log`, `semantic-replay.log`, `python-final.log`, `lint-final.log`, `final-tsc.log` and `final-build.log`. Final captured route inputs SHA-256 `b4000608570abff623b3f19acaff4d176f3ddb38ad8e625aa311e636406af270`. Final rendered inputs SHA-256 `5ab36783acaf54e0f053283ceaeab5a06ecfc42167f84bf410da7388b92781e8`. No private input text or credentials are reproduced here.
- Branch and HEAD unchanged. The protected 57-path binary diff and 2,065 previously excluded paths passed the existing preservation check. The index stayed empty and `git diff --check` passed. No paid calls, migrations, AWS actions, commits, pushes or deployment.

### Exact cumulative R4 inventory

- `STUDENT500_CONVERSATION_MEMORY_CLOSURE_R4_REPORT.md`
- `chatbot/app/api/widget-chat-direct/route.ts`
- `chatbot/app/api/widget-chat-fast/route.ts`
- `chatbot/app/api/widget-chat/route.ts`
- `chatbot/lib/conversations/turn-ledger.ts`
- `chatbot/lib/conversations/widget-turn.ts`
- `chatbot/lib/project-documents/postgres-evidence-persistence.ts`
- `chatbot/lib/projects/project-assistant-refresh.ts`
- `chatbot/lib/projects/project-context.ts`
- `chatbot/lib/projects/student500-frontend-history.ts`
- `chatbot/lib/projects/student500-knowledge.ts`
- `chatbot/lib/projects/student500-memory.ts`
- `chatbot/lib/projects/student500-paired-history-selection.test.ts`
- `chatbot/lib/projects/student500-paired-history-selection.ts`
- `chatbot/lib/projects/student500-paired-history.ts`
- `chatbot/lib/projects/student500-source-snapshot.test.ts`
- `chatbot/lib/projects/student500-source-snapshot.ts`
- `chatbot/lib/projects/student500-turn-provenance.test.ts`
- `chatbot/lib/projects/student500-turn-provenance.ts`
- `chatbot/lib/workspace/context-resolver.ts`
- `docs/agent-memory/CURRENT_HANDOFF.md`
- `docs/agent-memory/DECISIONS.md`
- `legal-service/app/services/default_agent_serving_service.py`
- `legal-service/app/services/project_context.py`
- `legal-service/tests/test_phase13_project_context_provider.py`

### Remaining limits and owner retest

No mandatory offline blocker remains. Retrieval is bounded and lexical. Long conversations or quoted passages can be omitted or shortened. Cross-application sharing requires established scope. Historical answer quality and live latency remain untested.

1. In a fresh synthetic Education Chat, describe distinctive work experience, request advice and ask a short follow-up after reloading.
2. Switch to CoE and ask “你之前在Education页面对我的工作经历有什么建议？” Then ask “那这里还有什么材料要补充？” Check the source task, advice and return to CoE focus.
3. With synthetic evidence only, revoke its AI grant and confirm dependent advice disappears. Switch applications on the same task and check private details remain separate.
4. Conduct live retesting only under separate authorization. Keep `LIVE_PRODUCTION_NO_GO` in effect.
