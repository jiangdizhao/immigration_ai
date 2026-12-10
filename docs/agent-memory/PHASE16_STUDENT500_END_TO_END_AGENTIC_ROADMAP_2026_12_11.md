# Phase 16 — Student 500 End-to-End Application Preparation & Progressive Agentic Automation

Date: 2026-12-11 (Australia/Sydney)  
Status: `PHASE16_ROADMAP_OWNER_APPROVED / PHASE16_1_PLANNED / IMPLEMENTATION_NOT_STARTED / LIVE_PRODUCTION_NO_GO`  
Authority: owner feedback following the 9 December 2026 lawyer trial, the 10 December document-intelligence and Project-awareness audit, the owner's revised Student 500 requirements and discussion on 10–11 December, including the explicit flexible sequencing decision of 11 December. This is the product/engineering roadmap, not a dispatched implementation task, migration approval, or release authorization.

## 1. Objective and verified starting point

Deliver a complete, usable Student 500 application-preparation journey on top of the existing Phase 13–15 platform within the owner's fixed **3–5 day delivery window for Phase 16-1**. Establish functioning business operations, full authorized Project information reachability, and a clear customer workflow first. Convert these operations into progressively more autonomous Agent actions later. Make it work first; make it intelligent progressively.

- Repository: `jiangdizhao/immigration_ai`.
- New implementation branch: `phase16-student500-end-to-end-agent`.
- Verified Phase 15 parent: `phase15-guided-project-workflows` at `86e381f046a64a3c1f641ad8e9e13229a9190f0a`, identical to the audit checkpoint as confirmed on GitHub on 11 December.
- Last documented AWS deployment: source `db502440fffc9d430d3bd548599377723f691149`, ECS `immigration-ai-staging-web:55`, rollback `:54`. These are recorded deployment facts, not fresh AWS readback. Existing application schema source ends at migration 0060; no Phase 16 migration has been approved or applied.
- Phase 15 remains closed with limitations; restricted synthetic Project Document rollout is not full live E2E acceptance. `LIVE_PRODUCTION_NO_GO` continues.
- The 10 December audit was performed against the above parent. Owner report: `~/immigration_ai_document_intelligence_project_awareness_audit_2026_12_10.md`; reported SHA-256 `2c93eae930bd4dbb2ad3a55a88feedd86e642361cb4437541d1aff59d456b432`. The report is external review evidence, not a repository file added by this checkpoint. Product references: owner discussion draft “草稿 lawai.docx” and lawyer reference “总的框架law ai.docx”, including the planning, course discovery, funding, and document-centre screenshots. The owner's later clarifications control where they differ from these drafts. Mock prototype content is not verified law, actual customer data, or runtime acceptance.
- The audit records 57 pre-existing tracked modifications plus unrelated untracked data in the owner's checkout and an unavailable isolated PostgreSQL socket. This is historical evidence, not a claim that the checkout or socket still has that state. Check before switching or implementing; do not absorb, stash, reset, overwrite or discard existing work.

### 1.1 Why this is a product correction rather than another infrastructure milestone

The lawyer/customer test was unsatisfactory. A CV could be uploaded but not automatically scanned or extracted; even manually adding it to the Project library did not make its contents available to ordinary Project Chat. The Student 500 journey was not satisfactorily completed. The exact AWS incident was not reproduced.

The audit independently establishes significant architectural reachability and orchestration gaps:

- 19 findings: 0 P0, 9 P1, 8 P2, 2 P3. The severity classification is not commercial readiness; combined major gaps block the intended AI-assisted experience.
- 17 scoped document transitions: four automatic, eight manual, three conditional, two unavailable. A controlled browser check found no automatic scan after upload or automatic extraction after scan.
- A synthetic 16-item CV retained 16/16 native text items in PDF and DOCX. A controlled interpretation represented 13/16, two supported Fact candidates could reach another Chat after simulated approval/grant, and seven were eligible in the separate GS selector. Ordinary Project document excerpts had no wired consumer. These are contract/reachability counts, not real-model semantic accuracy or durable database acceptance.
- All three modes have the same core Project document/review access gaps. Saved preparation prose, older and other authorized own-Chat narratives, and detailed application artifacts are not generally retrievable. Business status is not equivalent to substantive content.
- Project scans/raster documents lack integrated OCR/vision; reviewed finance/English values can collapse into coarse status. Hosted native research has the documented D07 privacy limitation.
- Audit validation: 92 Node and 12 Legal Service tests, plus one mounted file-panel check passed; actual local ClamAV/native parsers with controlled interpretation. Four older Guide fixtures failed before upload; isolated database socket unavailable. AWS incident, authenticated durable E2E and real model quality remain unverified.

Use these findings directly. No second comprehensive audit before delivery. Verify only actual integration points and environment needed for the work.

## 2. Roadmap and sequencing — owner decision

| Workstream | Objective | Status / sequencing |
|---|---|---|
| **Phase 16-1** | Full Student 500 customer preparation workflow, automated document handling, unified authorized knowledge, step Chats and requirement-focused workspace, package export and official handoff | First and only fixed-priority workstream; target 3–5 days; planned, not started |
| **Phase 16-2** | Action-enabled Agent: natural-language execution of existing business operations | Planned direction; order and scope selected after 16-1 |
| **Phase 16-3** | Workflow Agent: coordinated planning, multi-step execution, feedback and change impact | Planned direction; actual task-level dependencies on available tools, not a mandatory whole-phase sequence |
| **Phase 16-4** | Professional/staff collaboration, review, feedback learning | Planned direction; can become the next priority immediately after 16-1 when lawyer requirements arrive |

**16-2, 16-3 and 16-4 are identifiers, not a chronological commitment.** Once 16-1 is accepted, review actual lawyer/customer feedback, product blockers and real technical dependencies with the owner and select the next workstream(s). A professional-facing feature may be delivered before Agent automation; independent work can proceed in parallel if boundaries are clear. Do not wait for lawyer UI specifications before delivering 16-1, do not reserve professional work for last, and do not assume any of the three subsequent workstreams has implementation approval merely from this roadmap.

## 3. Phase 16-1 — minimum complete product contract

The target is an authenticated customer who can prepare a Student 500 application end to end on the platform, then download a usable application package and proceed to ImmiAccount manually. This is preparation, not an assertion of eligibility, professional approval or government submission. Full autonomous conversational execution is deliberately **not** required for 16-1. Buttons, editable forms, explicit save/confirm and existing workflow operations are acceptable if the underlying operation actually works. The AI must nevertheless know the relevant authorized information; do not postpone knowledge reachability to an Agent phase.

### A. Automatic document intelligence and shared material

1. From an authorized Project upload, obtain clear informed authorization for the intended processing and Project AI use (separate purposes where required). Automatically initiate trusted exact-version security scanning, automatically trigger extraction after clean verification, and automatically initiate appropriate semantic interpretation when authorized. No mandatory separate customer clicks for internal scan/extract/interpret stages. Storage completion alone is not processing success.
2. Reuse existing Project storage, ClamAV, exact object/version/hash and proof validation, native parsers, worker packaging, grants and version persistence. Prefer a small reliable orchestration change over a new platform. Make pending/processing/ready/partial/failed/rejected states and useful retry/recovery visible. Handle refresh/reopen and interrupted work without duplicate versions or false completion; use the simplest reliable existing mechanisms. Failed, rejected, untrusted or withdrawn content must not enter ordinary AI use.
3. Cover common application documents: text PDF, DOCX, scanned/image PDF, JPEG and PNG. Reuse existing legacy OCR/vision capability where safe and compatible; verify actual Project-route processing, not merely supported extensions. Other formats are not a scope-expansion exercise. For incomplete/unreadable/unsupported content report limitations and allow user correction or a supported replacement. Do not label incomplete OCR complete.
4. Preserve original content, useful extracted text and locators independently from typed interpretation/Fact fields. No narrow schema is allowed to be the only route to relevant authorized material. Recognize common application information, surface important extracted values for review and correction, and allow reuse in relevant forms/GS without manual re-entry where compatible. Separate customer-reported, extracted, confirmed, independently verified, conflicting and unknown information. General authorized document reading must not require converting every sentence to a separately confirmed and published Fact. Existing explicit fact authority remains for authoritative structured uses; any revised consent/grant integration must preserve actual authorization and auditability.
5. One document may support several steps and remain in one Project library, with step associations/relevance for display. Do not duplicate bytes or restrict AI access by display placement. Refresh information when versions are corrected/replaced/withdrawn or permission changes; do not silently retain obsolete source values in current AI context. Historical user-authored/confirmed outputs retain provenance and need appropriate stale/review indicators where dependent.

### B. Unified authorized Project information and public knowledge

Reuse the existing PostgreSQL/pgvector, source repositories and shared context resolver where possible. The simplest effective combination of structured queries, bounded excerpts and relevant retrieval is sufficient; no new external vector service, universal ontology, or mandatory multi-model orchestration.

Provide substantive access (direct bounded context and/or authorized on-demand retrieval) to relevant:

- Current and older own conversation content and authorized cross-step/other same-Project own-Chat information; shared facts and relevant durable memory.
- Current clean, authorized Project document text, interpretation and corrected/reviewed information, including details beyond predefined Fact keys.
- Saved applicant data, selected school/course, School/Admissions/Student 500 records, application fields, evidence, current GS/other draft prose and relevant versions/preparation summaries, not just status/counts.
- Project purpose, current task, missing information, available actions and workflow progress.
- Appropriate official public legal/policy/education information with honest source provenance/currentness.

A shared Project knowledge layer is distinct from a public knowledge layer. Private customer data stays within authorized Project/actor/source scope; public official sources and public course/policy knowledge can be reused between Projects. Never infer member access to another person's private Chat, document or professional message. Never access another Project to answer a question. Do not treat private material as public knowledge, public-law authority, or training data. Do not indiscriminately inject entire projects each turn; use relevant content with provenance, bounds, and honest unavailable/omitted indications. Preserve context isolation, current permission rechecks and document trust.

**Mode parity:** Fast, Legal Check and Premium expose the same authorized substantive Project sources and workflow capabilities for eligible actors. Existing mode-choice entitlements, models and distinct legal reasoning/checker/evidence contracts are retained; a missing information source is not solved by charging for another mode. Preserve ordinary Standalone chat. Any material change to mode budgets/continuations, frozen serving contracts or legal retrieval behavior must be explicitly identified in the implementation contract and approved, not silently introduced.

**Privacy prerequisite (audit D07):** expanding private context does not authorize external disclosure. Do not send expanded private Project material to an uncontrolled hosted external research path. Use existing vetted public knowledge and independent public-only research boundaries wherever possible; a normal private turn must have a preventive boundary against unapproved external queries (including no native hosted research capability on that turn if necessary, subject to an explicit Project-specific serving decision). No silent fallback to hosted search with private data, no reliance on post-hoc inspection or a prompt alone, and no new broad public acquisition programme merely to meet the schedule. If current authoritative evidence is unavailable, say so. D-P15-003 synthetic-use limitations are not broad real-customer privacy approval. Preserve request-scoped evidence identity and legal quality constraints.

### C. Step-specific persistent conversations and shared knowledge

Replace the F01 product preference for a single ordinary Project Chat across all business focus changes with persistent, authorized step-specific Chats in the Student 500 workflow. Reuse ProjectConversation, stage-chat binding, history, idempotency and active-step machinery where possible. Each step restores its own conversation/history and unsent/editor state safely when switching or reopening. Do not auto-send model requests on navigation. General Project Chat and explicit existing chat/history access may remain; preserve existing transcripts, deep links and scope, without silently merging/deleting or moving legacy conversations.

Each step is a focused interaction surface, not an independent knowledge silo or separate required Agent runtime. Authorized information from one step remains discoverable and reusable in others. Preserve same-Project isolation, existing actor/Chat ownership rules and distinct conversation histories. Where appropriate, persist or retrieve relevant information provided through conversation without forcing the customer to restate it.

Steps have intelligible completion conditions and dependency-aware progress. Independent preparation tasks can run in parallel; existing satisfied or non-applicable steps can be skipped with an honest recorded reason. Users can revisit and correct previous steps. Do not impose a universally serial gate, and distinguish the ability to prepare work from the ability to mark it complete or externally submit. A changed prerequisite may require rechecking dependent outcomes.

### D. Official requirements, applicant comparison and step readiness

Every relevant step shows a concise, legible comparison between the currently applicable official requirements and the applicant's actual recorded information, supporting evidence, gaps/conflicts/unknowns and actionable preparation steps. Show source link, source role and as-of/verification date; where applicability, date or source is unresolved, label it rather than inventing a rule. Use existing legal/policy knowledge and targeted verified official requirements; do not rebuild policy acquisition. Keep a small maintainable, source-grounded requirement set for the scoped Student 500 workflow. Do not hard-code universal legal eligibility or use prototype amounts/dates as real thresholds.

Reference entry points for implementation-time verification (not a claim of today's exact rule values):
- https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/student-500
- https://immi.homeaffairs.gov.au/visas/web-evidentiary-tool
- Applicable current legislation/instruments and official guidance, including date/stream/exemption distinctions as necessary.

Financial workspace example: show applicable financial requirement and calculation basis (where verified), recorded tuition/fees, dependants and relevant sponsor/funds information, amounts/currencies/dates/source status, missing documents, access to funds and other relevant uncertainties. Use deterministic arithmetic for a verified applicable rule; a comparison of stated funds with a threshold is not a legal eligibility assessment. English workspace shows actual test/score/date/evidence and applicable standard/exemption, not merely 'held'. CoE/OSHC and other conditions receive corresponding appropriate displays. GS and other qualitative requirements cannot be reduced to fake scores or approval probabilities. Distinguish readiness to continue preparation, AI check, customer confirmation, professional review and external receipt. Never create an artificial legal PASS.

### E. Customer workspace and document centre

Use the existing bilingual responsive Project Workbench as the base. Follow the lawyer's prototypes as functional/visual reference, not fake data or exact immutable mock layout.

- Left: actual applicant journey steps, current stage and genuine progress, global Project files and final package entry. Show actionable/parallel/blocked/not-applicable states without inventing records or dead-end actions.
- Centre: selected step's own persistent Chat. Related document attachment and natural-language questions; existing mode selection retained. When opening the global file centre, use a coherent document-list/preview presentation rather than forcing repeated switching between disconnected current-workspace and Project-file tabs.
- Right: selected step's official standards, applicant values, evidence and relevant files, existing editable forms, specific gaps and available actions. One file may appear in more than one related step; its placement never limits authorized knowledge access. Results and progress reflect actual persisted operations, not the text of a Chatbot claim.
- Global document centre: actual original materials and generated artifacts, current and historical versions, preview/download where authorized, processing/review state and relevant-step links; make clear what is draft, confirmed, AI-checked or professionally reviewed. Preserve customer wording and version history. Existing review/confirmation controls may be reused; new professional-facing UI is outside 16-1.
- Keep school search, course selection/comparison and admissions capability where already implemented. Preserve the existing School-only and Combined paths and valid entry from them; do not turn this sprint into a new education-intelligence build. Preserve existing customer auth, VIP, payments, legal serving and staff access boundaries.

### F. Complete Student 500 application-preparation journey

Priority is Student 500-only, including an applicant arriving with an existing CoE. No mandatory repetition of school choice/admissions for that applicant. Reuse the existing Student 500 and linked School/Admissions services and extend only the missing business inputs/operations necessary for the working journey. The following are product coverage groups, not a frozen statutory checklist, migration schema or mandatory sequential flow.

| Step / coverage group | Minimum working outcome |
|---|---|
| Planning and applicant background | Record and edit goal, personal background, application location, relevant visa history, relevant circumstances and education/employment information; reuse CV and other available material. Identify unknowns and actual starting point. |
| Study evidence / CoE | Record course, provider, study dates, Offer/CoE evidence or applicable alternative where supported; associate existing school/admissions outcomes or supplied materials. |
| English | Record test, dates, scores and available supporting material; show applicable requirement or uncertainty/exemption. |
| Financial capacity | Record tuition, funds, source/sponsors and relevant evidence; compare against verified applicable requirement and show missing items. Support preparing/editing any needed financial explanation as a real artifact rather than a status-only label. |
| Genuine Student | Generate substantive source-grounded draft using authorized background, intentions, relevant documents and current study plan; use current verified official question/response constraints where applicable. Support manual edit, regenerate safely, confirm and save versions. Existing generated/edited wording is preserved. |
| Other applicable matters | OSHC, health, character, dependants and other necessary application questions/evidence, with applicant-specific applicability, unknowns and actions. Do not fabricate health/character evidence or professional decisions. |
| Final preparation check | Review current saved data, actual documents, draft versions, missing/conflicting/unverified evidence and applicable requirements. Distinguish complete preparation from unresolved issues and external/professional authority. |
| Package and manual handoff | Preview and download a real usable package and open official ImmiAccount. |

16-1 permits manual form updates, explicit reviewed-value adoption, user-triggered drafting/editing and checks. It does not require the Chatbot to execute arbitrary business actions automatically. The AI must be able to advise from the actual Project information and guide the user to the working operation. Reuse existing supported agent/navigation actions without regressing them. Do not invent a fake completed step merely because a control was clicked.

### G. Application package and minimum ImmiAccount handoff

Mandatory:
- Produce a real downloadable package (e.g. ZIP), containing authorized current relevant originals and generated current versions selected for handoff, organized in meaningful applicant/evidence categories.
- Provide a clear manifest/checklist of included documents, versions/status and outstanding matters. Differentiate intended application files from supporting/internal review material and unconfirmed/superseded drafts; never indiscriminately export all Project contents. Partial preparation export may be labelled incomplete, not ready.
- Check known current official upload constraints at implementation time; explain unsupported/oversized/locked files and permit corrective action. ZIP is for the user to unpack and upload the individual appropriate files, not a claim that ImmiAccount accepts the ZIP.
- Provide a direct official link to https://online.immi.gov.au/lusc/login and a concise manual handoff instruction. The user or authorized professional logs in, reviews the official application, enters information, uploads materials, makes declarations, pays and submits manually.

Optional only if core delivery is on track: applicant information summary aligned to verified available official form fields for manual copy/paste. A basic manifest/preparation summary is required; a comprehensive exact form-mapping summary is optional. Do not claim full correspondence to uninspected dynamic official forms.

**Owner rejected Chrome/browser extensions.** No browser-extension dependency, embedded credential collection, automated login, account binding, browser automation, direct API application creation, automatic upload, payment, submission or status synchronization in 16-1. The product must not rely on extension distribution/installation and should remain usable as a normal browser-based service for the intended Chinese-speaking market, including potential future Mainland China deployment. No assumption about official API access or future deployment feasibility. Any reconsideration of deep ImmiAccount integration requires a new explicit owner decision; do not include Chrome extensions in the default long-term backlog.

## 4. 3–5 day execution target (time-boxed; not a cost estimate or guarantee)

Do not repeat the previous many-round audit/design/implementation process. Prioritize customer-visible outcomes, working data flow and reuse. Three coherent implementation packages are enough; days are target ordering, not independent acceptance gates.

| Window / package | Work and observable result |
|---|---|
| Day 1 — **P16-1-A Document Automation & Unified Project Knowledge** | Brief branch/worktree and test environment preflight. Connect auto scan/extract/interpret; enable authorized text, reviewed material, conversation and substantive business data access in all selectable modes; establish stable step Chat identity. Demonstrate an uploaded synthetic CV with relevant content accessible from more than one step, with actual source access. |
| Day 2 — **P16-1-B Student 500 Workflow, Requirements & Workspace UX** | Step Chats, three-region workspace and file centre; applicable official standards vs actual applicant conditions, editable inputs, evidence association, GS and other necessary preparation operations. Reuse existing workflow and service contracts. Demonstrate that users can navigate and carry out the substantive work, including independent parallel steps. |
| Day 3 — **P16-1-C Application Package, ImmiAccount Handoff & Integrated Acceptance** | Finish final checks, real package/download/manifest, official manual handoff; integrate A/B and run a concentrated local end-to-end workflow. Only add exact official-form-aligned summary if mandatory functionality is on track. Target an actual working journey from new Project through package and official link. |
| Day 4–5 — integration/acceptance buffer | Real authenticated synthetic browser and database exercise; owner-authorized actual model checks, correction of primary-flow/security/data failures, one consolidated independently reviewed release batch if separately approved; real website synthetic acceptance before lawyer retest. No broad new capability or unrelated historical gate expansion. |

A/B may overlap only with explicit shared data contracts and disjoint edits, or be executed sequentially in the same checkout; C is integrated delivery. Do not create additional milestone IDs for every parser, field, UI pane or test. Owner may adjust ordering inside the sprint to remove real blockers. If scope proves too broad within the timebox, report concrete unfinished mandatory features and seek an explicit owner decision; never silently drop them, classify partial as full acceptance, or allow the optional form mapping to delay mandatory delivery.

## 5. Consolidated acceptance and stopping criteria

Use the actual product and synthetic documents. Two primary customer journeys, plus compact essential negatives/regressions, not dozens of fragmented micro-milestones:

**A — substantially complete synthetic applicant:** start Student 500-only with appropriate study evidence, upload CV and representative application evidence (including scan/image), observe automatic safe processing, check extracted/reviewed material, move between persistent step Chats, reuse concrete details in all eligible modes, compare actual recorded values against sourced requirements, complete/edit forms, produce and save substantive GS and other required preparation outputs, run final check, download and inspect actual package, open official login. Refresh/reopen and verify persisted results. Where applicable verify existing Combined/School-only path still works without rebuilding it.

**B — incomplete/conflicting synthetic applicant:** missing and inconsistent evidence, user correction/replacement, parallel work while another item is unresolved, clear applicable/unknown/blocked/partial status, ability to resume. No fake legal approval or final readiness. Verify old material is not presented as current, and correct package/draft version selection.

| ID | Mandatory product check |
|---|---|
| V01 | New Project supports applicant's actual start, especially existing CoE. |
| V02 | Authorized upload automatically proceeds to safe extraction and appropriate interpretation; common text and raster formats demonstrated or honestly identified as a remaining blocker. |
| V03 | Main Chat can answer substantive CV questions (education, employment, skills, research detail beyond narrow Fact keys) using actual authorized content. |
| V04 | Other step Chats retrieve relevant prior provided data and current documents, reviewed values and actual business/GS content; all three selectable modes have equivalent authorized reachability. |
| V05 | Step workspaces present sourced applicable standards, actual values/evidence and gaps, including useful English and finance comparisons. |
| V06 | Necessary preparation actions are executable, editable and persist; no loop into a generic dead-end checklist. |
| V07 | GS uses substantive applicant data; save/reopen/current and historical versions work. |
| V08 | Global file centre and step-related files are coherent; preview/processing/current version/access state accurate. |
| V09 | Final check distinguishes missing/conflicting/unverified and current/non-current items; no invented professional/eligibility/submission status. |
| V10 | Download actual authorized files and manifest; inspect resulting package; official ImmiAccount link is correct. |
| V11 | Refresh, step switch, reopening and mode switch do not lose relevant information, unsaved input protection or persisted artifacts. |
| V12 | Essential negative controls: pending/rejected/untrusted/withdrawn documents excluded; cross-Project/cross-actor isolation; consent/revocation enforced; no unauthorized external private research disclosure; unchanged core Standalone/legal mode/payment permissions. |

Use a real guarded local product DB and actual authenticated application route for end-to-end evidence; controlled adapters are useful for mechanical behavior but cannot establish real model understanding. Obtain owner authorization for live/paid synthetic calls, any necessary migration or actual AWS deployment; no real customer data or unapproved environment changes. Audit-reported prior socket failure and dirty worktree require a short current preflight, not broad forensic investigation. Distinguish actual runtime, source, mock, skipped and unverified results. Restore or correct only genuinely affected test fixtures, not change tests to mask failures. Run focused relevant regressions, build/diff checks and one meaningful consolidated browser journey. No mandatory historical full-scope retesting merely because this is a new phase.

One concentrated implementation/review cycle per coherent package, a consolidated integration and correction batch for actual workflow blockers; no infinite R1/R2/R3 loops. Critical security/privacy/data-integrity and main-path failures remain blockers. Owner controls acceptance and release. A local synthetic pass, AWS restricted test deployment and unrestricted commercial readiness are distinct statuses. No document, audit finding, or roadmap grants migration, provider, production, payment, professional or external submission authority.

## 6. Later workstreams (priority determined after 16-1)

### Phase 16-2 — Action-enabled Agent

Expose working manual operations through bounded, authenticated business tools, reusing the same authoritative services and state as the UI. Examples: retrieve Project information, propose/update applicant details, fill drafts, generate/revise GS and financial explanations, check preparation, generate package. Use one principal conversational Agent with optional tools; no mandatory additional classifier or complex Multi-Agent system. Model understands intention and chooses actions; deterministic services validate actor, current target/version, arguments, required confirmation, idempotency and actual persistence. Report success only from executed receipts; UI reflects committed results. Preserve manual fallback, author/review distinctions, evidence, per-mode entitlements and necessary confirmation/authority. Start with highest-value actions from actual trial feedback, not an exhaustive new tool catalogue. Do not require a new LLM training programme.

### Phase 16-3 — Workflow Agent

Progressively extend explicit single-task actions into goal-driven multi-step planning: observation of actual Project state and authorized evidence → reasoning about gaps/dependencies → bounded tool execution → verify actual result → update current state → reassess. Discover missing materials, propose parallel tasks, react to corrections, identify affected artifacts and stop on required human decisions. Separate preparation work from legal decisions and external submission. Build on whichever 16-2 tools already exist; only actual tool dependencies constrain scheduling. No need to finish every 16-2 action before beginning useful coordination. Plan reliability, cost, latency and stopping behavior when this workstream is commissioned.

### Phase 16-4 — Professional/staff collaboration, review and controlled feedback learning

Pending concrete lawyer and third-party intermediary requirements. Can be prioritized immediately after 16-1, independently of completing 16-2/16-3. Reuse existing professional/assignment/review, customer engagement, exact-version package and staff Copilot foundations. Determine user roles, authorized client/Project views, scope of document and conversation access, editing/revision and exact-version review, communication/assignment and withdrawal semantics with the owner/lawyer. No automatic broad Project access merely from a staff label or contract. Keep professional approval distinct from AI and customer confirmation. When warranted, use lawyer-reviewed feedback to produce regression cases and approved procedural learning in the existing governance framework; no automatic incorporation of customer personal data or unreviewed feedback into runtime memory. Detailed scope and order await business feedback, not a prerequisite for 16-1.

## 7. Change control and immediate next action

Read AGENTS.md and this roadmap, current top-of-file state records and the relevant existing contracts. Historical Phase 13–15 evidence remains valid within its recorded scope. This plan supersedes the F01 single-Chat presentation preference for Student 500 step Chats and the previous 'wait for lawyer feedback before further development' instruction on the new branch. It directs changes to information reachability and processing automation; it does not silently weaken trust, purpose consent, privacy, authorization, serving/entitlement or professional rules. Document exact necessary exceptions in a bounded owner-approved implementation packet. No new broad RAG infrastructure, fine-tuning, Multi-Agent architecture, unrelated visa categories, entire legal engine rewrite, or new lawyer/intermediary UI in 16-1.

Next: owner syncs the new branch safely, confirms current clean/intentional working state and local test environment, then dispatches the Phase 16-1 implementation work under the agreed scope. English Codex prompts; concise repository-backed task packets referencing this roadmap. This document alone does not dispatch Codex or modify source, DB, flags, AWS or deployment. Keep original Phase 15 branch and protected stable/recovery branches unchanged. On 16-1 closeout, record evidence, unresolved gaps and owner decision on next workstream priority before dispatching any 16-2/3/4 work.
