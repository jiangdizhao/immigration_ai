# Student 500 final four-turn live conversation acceptance

15 December 2026 · Australia/Sydney

**CROSS_TASK_MEMORY_LIVE_ACCEPTANCE_PASS**  
**READY_FOR_GIT_CLOSEOUT_AND_AWS_STAGING_PREPARATION**  
**LIVE_PRODUCTION_NO_GO**

## Starting state

Verified `phase16-student500-end-to-end-agent` at `177cec0ea6b668ad0bfcab69afa7dc5560150619`. The R4 report recorded `CROSS_TASK_MEMORY_READY_FOR_OWNER_RETEST` after offline acceptance. The working-tree check accounted for 71 candidate paths at the start, preserved the binary diff of the 57 protected tracked paths and verified the 2,065 excluded untracked paths. The index was empty. This evidence records the local candidate read by the test harness.

## Synthetic setup and budget

On the existing Unix socket at port 55432, PostgreSQL reported database `immigration_ai_phase15_product_test`, current role `phase15_m1_runner` and a local Unix connection. The ledger contained 65 entries through 0064, with the expected final migration hash. The normal creation services committed one synthetic user, one Student 500 Project, one application and the Education and CoE Task Chats. The test harness supplies the synthetic session identity to the actual widget handler. The handler uses normal Project, application, task and persistence authorization. Each planned turn runs from a separate local process.

The pre-conversation CoE projection selected `study_evidence_coe` for the synthetic application and showed `in_progress`, saved details revision 0. Its summary listed the missing study evidence route and the action “Record the provider, course and dates.” That is the expected next action. There were no uploaded Project or Chat documents in the fixture. The document runtime was disabled in this harness and the application described its availability as unknown.

The configured Fast model is `gpt-5.6-luna` with low reasoning effort, a 38-second provider timeout and a 45-second backend deadline. Fast dispatches before shadow, retrieval and checking services. The private request removes hosted search. The SDK and HTTP transport both have zero retries. An offline test exercised the guard's four slots, duplicate rejection and rejection of alternate model, hosted tools and provider continuation. A test-only transport records each slot before forwarding and permits only the exact planned synthetic turn and the configured Responses endpoint. Credential values are excluded from evidence.

The four exact questions are listed with the results below. Raw capture files are private under `/tmp/s5-final-live/`.

## Four live results

The shared synthetic application ID was `ec1fba1a-e533-47de-9887-c1c23f5626ed`. The two Chats had separate server-issued IDs. All four inputs contained the latest question exactly once. Each turn committed its user and assistant messages and a server-issued version-2 marker with matching actor, Project, application, stage, Chat and message identities. All four snapshots were complete and eligible for recall at the time of the test.

### 1. Education establishes the memory · PASS

The answer gave two distinct recommendations. First, complete the 2019–2022 employment record and describe the visual inspection project and vibration-related false detections. Second, record qualifications and the intended AI course, then explain the connection with the applicant’s automation and visual inspection experience. It presented Blue Wattle as a possible employer or project unit and introduced no additional applicant experience as fact. The two original messages and their server-derived linkage were committed and read from a separate connection.

Zero recalled exchanges. The outgoing input included the Education summary and the synthetic question.

**Exact question**

> 我在2019年至2022年期间担任自动化工程师，曾负责Blue Wattle包装生产线的视觉检测项目，主要解决传送带振动造成的误检问题。现在我计划继续学习人工智能相关课程。请根据这段经历给我两条具体建议，分别编号。

**Actual answer**

> **当前步骤：教育与工作经历**
>
> 1. **补充完整工作经历记录**：注明 2019—2022 年担任自动化工程师、雇主或项目单位（如 Blue Wattle）、职位、工作地点及具体起止月份；将视觉检测项目和解决传送带振动误检问题作为职责或项目成果简要记录。相关证明可考虑雇佣合同、推荐信、工资记录或项目材料，但目前系统显示就业证明尚不可用，不能视为已核实。
>
> 2. **记录教育背景及人工智能学习计划**：列出已取得的学历、专业、学校和就读起止日期；另外说明计划学习的人工智能课程、课程内容，以及它如何衔接你已有的自动化和视觉检测经验。你目前提供的经历可以支持这一逻辑，但尚未提供具体课程、学校或日期，因此教育历史仍待补充。

### 2. Same-task follow-up in Education · PASS

The response identified the actual second recommendation and tied it to the 2019–2022 automation and visual inspection work. It gave concrete steps for recording qualifications, specifying the course and explaining the connection. Its references to possible skills were framed as examples requiring confirmation.

The process reloaded both earlier messages from PostgreSQL. The provider input contained one same-task Education exchange, including the full original question and answer.

**Exact question**

> 你刚才的第二条建议具体针对我的哪段经历？我应该怎样落实这条建议？

**Actual answer**

> **当前步骤：教育与工作经历。**
>
> 你问的“第二条建议”主要针对你提到的这段经历与计划之间的衔接：
>
> > 2019—2022 年担任自动化工程师，负责包装生产线的视觉检测项目，解决传送带振动导致的误检问题；计划继续学习人工智能相关课程。
>
> 这不是说你的工作经历本身已经证明符合要求，而是建议你把**既往工程经验**与**未来人工智能学习目标**解释清楚，供后续 Genuine Student（GS）材料参考。
>
> 你可以这样落实：
>
> 1. **先补充教育历史**  
>    列出每项学历或培训：
>    - 学校/机构名称；
>    - 专业或课程名称；
>    - 学习地点；
>    - 开始和结束年月；
>    - 是否毕业或取得证书。
>
> 2. **补充拟学习课程信息**  
>    待课程和学校确定后，记录：
>    - 学校及课程名称；
>    - 课程起止日期；
>    - 人工智能相关的主要科目；
>    - 课程如何延伸你的自动化、机器视觉或工程经验。
>
> 3. **形成简短的逻辑说明**  
>    例如：你过去从事自动化工程和视觉检测，接触了工业图像处理、误检分析及生产线问题解决；拟学习人工智能，是为了系统提升机器学习、计算机视觉或数据分析能力。这里关于具体技能的表述必须以你的真实经历和课程内容为准，不能臆造。
>
> 目前本步骤**没有显示缺少某一份特定文件**；已知待补充的是教育经历和工作经历信息。就业证明目前显示为 **unknown/unavailable**，不是已确认缺失。你可先保存合同、推荐信、工资记录、项目证明等真实材料，之后再核对是否适用。
>
> 可使用“补充所需申请资料”来记录教育和工作历史：

### 3. Cross-task recall from CoE · PASS

The answer reproduced both original recommendations in order and attributed them to the Education discussion. It preserved the relevant work details and separated the earlier advice from its brief note about the current CoE task.

The CoE Chat started empty. The provider received two cross-task Education exchanges, including the full original question and answer and the follow-up with a shortened recommendation. The selected application and CoE task remained attached.

**Exact question**

> 你之前在Education页面对我的工作经历提出了哪两条建议？请结合当时的讨论回答。

**Actual answer**

> **当前步骤：学习证据（Student 500 Study）。** 你问的是之前 Education 页面关于工作经历的建议；该步骤本身目前没有新增工作经历事项。之前的两条建议是：
>
> 1. **补充完整的工作经历记录**  
>    记录你在 **2019—2022 年担任自动化工程师** 的经历，包括雇主或项目单位（如 Blue Wattle）、职位、工作地点和具体起止月份，并简要写明你负责视觉检测项目、解决传送带振动造成误检的问题。可保留合同、推荐信、工资记录或项目材料作为日后核对的可能证据；当时记录显示就业证明尚未核实，并非已确认缺少某份文件。
>
> 2. **记录教育背景，并说明与人工智能学习计划的衔接**  
>    列出学历、专业、学校及就读日期；同时补充计划学习的人工智能课程、学校、课程内容和日期，解释其如何延伸你已有的自动化、机器视觉或工程经验。这个衔接可作为 GS 材料中的逻辑说明，但具体技能和课程内容必须以你的真实经历及实际课程为准，不能臆造。
>
> 当前学习步骤仍需记录**学校/Provider、课程名称和日期**；此外，学习证据路径（例如 CoE 或适用的替代路径）尚未确定。񎟙

### 4. Implicit follow-up returns to CoE · PASS

The response interpreted “这里” as the CoE step. It identified the missing route, provider, course name and dates, and pointed to the application-information action before checking any CoE. It recognized the customer-reported CoE status and distinguished the unavailable document check from a confirmed missing file. It added a round of conditional questions and general legal context after the relevant action.

The provider received the unchanged CoE missing-route and course-details summary, one CoE exchange and two Education exchanges. The earlier advice was available while CoE stayed the selected task.

**Exact question**

> 那这里还有什么材料要补充？下一步我应该怎么做？

**Actual answer**

> ### 当前步骤：学习证据（Student 500 Study）
>
> 这里目前**没有确认缺少某一份具体文件**，但有几项信息仍未记录或无法核实：
>
> 1. **确认学习证据路径**
>    - 你是否已有学校签发的 **Confirmation of Enrolment（CoE，入学确认）**？
>    - 如果没有，是否属于交换生、政府资助学生或研究项目？  
>    目前记录显示 CoE 状态为“据报尚未持有”，但这不是对资格的法律结论。
>
> 2. **补充课程信息**
>    - Provider/学校名称；
>    - 课程名称；
>    - 课程开始和结束日期；
>    - 如已有 CoE，核对 CoE 上的信息是否一致。
>
> 3. **回答条件问题**
>    - 你是否正在更换课程或研究安排？如果是，需说明原课程和新安排。
>
> **下一步建议：**先选择“补充所需申请资料”，记录学校、课程和日期，并说明你的学习路径；如果已有 CoE，再通过“查看学习证据”核对文件是否可访问或验证。当前项目文件验证功能不可用，因此我不能确认文件真伪或完整性。
>
> 关于 Student 500 的当前官方要求，已记录的公开参考指出通常需要每个拟就读全日制 CRICOS 课程的有效 CoE；但你个人是否适用替代证据，需结合具体情况及当前官方清单确认。一般信息不等于个案法律意见；高风险或特殊路径建议进行 Legal Check 或咨询注册移民代理/律师。

## Provider accounting

| Turn | Model | Attempts | Provider latency | Widget latency | Input tokens | Output tokens | Provider input |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `gpt-5.6-luna` | 1 | 6.57 s | 6.83 s | 4,111 | 203 | 16,323 UTF-8 bytes |
| 2 | `gpt-5.6-luna` | 1 | 7.84 s | 8.11 s | 4,446 | 441 | 17,775 UTF-8 bytes |
| 3 | `gpt-5.6-luna` | 1 | 4.43 s | 4.70 s | 4,911 | 314 | 19,452 UTF-8 bytes |
| 4 | `gpt-5.6-luna` | 1 | 5.49 s | 5.75 s | 5,258 | 361 | 20,833 UTF-8 bytes |

Four attempts reached OpenAI and returned completed responses. Total provider-reported usage was **18,726 input tokens and 1,319 output tokens**. Billing cost was unavailable. The capture showed no hosted tools, continuations, fallback, retries or other paid stages. The initial automatic approval rejection concerned authorization for the OpenAI destination. Explicit owner approval resolved it before the first live request.

## Fixture cleanup and candidate readiness

Removed four test-owned turn records, eight messages, both Task Chats and one preparation-check stamp. The Project is closed and the application is archived. The synthetic account and their append-only audit anchors remain under the database’s existing audit rules. Postflight verified zero Chats and turns for the fixture account and the same migration ledger through 0064.

Read-only Git inspection ran `git status --short`, `git diff --stat` and `git diff --check`. The tracked diff covered 104 paths including owner work. The separate candidate inventory lists 72 paths including this report. The protected 57-path binary diff, 2,065 excluded paths and empty index passed their preservation checks. The tracked working-tree diff hash stayed `def6d9dec1fe4d1e87e68989ada9d217ea85cdb11c132a4db0624790e3bd0d3d`. [Candidate path inventory](/tmp/s5-final-live/candidate-inventory.txt)

All four live scenarios passed. The local candidate is ready for separately authorized Git closeout and AWS staging preparation. This acceptance used one synthetic application, two task Chats and Fast. It covers generated answers for those four prompts, with no new live evidence for Legal Check, Premium or document-backed turns. The actual answers quoted here are test evidence. Legal requirements were outside the scope of validation. `LIVE_PRODUCTION_NO_GO` remains in force.
