import json
from types import SimpleNamespace

import pytest

from app.schemas.query import CourseTurnPacket, QueryRequest
from app.services import fast_direct_luna_service
from app.services.agent_observability_service import AbsoluteTurnDeadline
from app.services.direct_project_output import FRAME, FRAME_END, project_output_instructions, split_project_output
from test_fast_direct_luna_service import _settings
from test_phase15_m3_e3_r3_course_research_bridge import CHAT_ID, CRICOS_URL, PROJECT_ID, _suggestion
from test_premium_direct_answer_service import _service


def _payload(mode: str, chat_id: str) -> QueryRequest:
    matters = dict.fromkeys(
        ["schoolApplications", "standaloneAdmissions", "unresolvedLinkedAdmissions", "student500Applications"], []
    )
    indexes = {**matters, "linkedAdmissions": []}
    return QueryRequest(
        question="Research public courses for a master's in AI and computing in NSW.",
        response_language="en",
        assistant_mode=mode,
        frontend_chat_id=chat_id,
        project_assistant_context={
            "schemaVersion": "phase15.project-assistant-context.v1",
            "contextOrigin": "project_chat",
            "availability": "available",
            "consistency": "live_per_source_revision",
            "project": {"id": PROJECT_ID, "status": "active", "revision": 4},
            "factContext": {},
            "indexes": indexes,
            "matters": matters,
            "unresolvedIssues": [],
            "nextActions": [],
            "omissions": dict.fromkeys([*indexes, "unresolvedIssues", "nextActions", "admissionsCases"], 0),
            "activeStep": {
                "schemaVersion": "phase15.active-step-context.v1",
                "projectId": PROJECT_ID,
                "chatId": CHAT_ID,
                "definitionVersion": "phase15.project-workflows.v1",
                "taskId": f"phase15.project-workflows.v1:project_planning:school_discovery:project:{PROJECT_ID}",
                "workflowKind": "project_planning",
                "stepKey": "school_discovery",
                "targetKind": "project",
                "targetId": PROJECT_ID,
                "sourceCoverage": "complete",
                "sourceRevisions": [{"targetKind": "project", "targetId": PROJECT_ID, "revision": 4}],
                "task": {
                    "applicability": "applicable",
                    "progress": "not_started",
                    "reasonCodes": [],
                    "dependencies": [],
                    "actionability": "read_only",
                },
            },
        },
    )


@pytest.mark.parametrize("mode", ["fast", "premium"])
def test_saved_course_comparison_uses_one_call_without_web_search(monkeypatch, mode):
    payload = _payload(mode, CHAT_ID).model_copy(update={
        "question": "Which selected course reports lower annual tuition?",
        "course_turn": CourseTurnPacket(
            operation="analyze", selection='{"candidates":[{"course":"Synthetic MSc","fields":[]}]}'
        ),
    })
    calls = []
    answer = "The selected data does not establish annual tuition."

    def create(**kwargs):
        calls.append(kwargs)
        return SimpleNamespace(id="fixture-answer", output_text=answer, output=[])

    client = SimpleNamespace(responses=SimpleNamespace(create=create))
    if mode == "fast":
        monkeypatch.setattr(fast_direct_luna_service, "get_settings", _settings)
        monkeypatch.setattr(fast_direct_luna_service, "OpenAI", lambda **_: client)
        result = fast_direct_luna_service.FastDirectLunaService().answer(
            payload=payload, deadline=AbsoluteTurnDeadline(started_at=0, turn_deadline_ms=45_000, clock=lambda: 1)
        )
    else:
        service = _service(monkeypatch)
        monkeypatch.setattr(service, "_client", lambda **_: client)
        result = service.answer(
            payload=payload, original_question=payload.question, effective_question=payload.question,
            response_language="en", matter_id=None
        )
    assert len(calls) == 1
    assert not calls[0].get("tools")
    assert "Synthetic MSc" in str(calls[0]["input"])
    assert "state counts can sum to more" in str(calls[0]["input"])
    assert result.course_research_result is None
    assert result.answer.endswith(answer)


def test_fast_course_instructions_prioritise_finishing_with_comparable_cards():
    fast = project_output_instructions(_payload("fast", CHAT_ID))
    premium = project_output_instructions(_payload("premium", CHAT_ID))
    assert "put the course details in the cards only" in fast
    assert "Do not delay a useful result" in fast
    assert "put the course details in the cards only" not in premium


@pytest.mark.parametrize("mode", ["fast", "premium"])
@pytest.mark.parametrize("case", ["cited", "observed", "unseen", "malformed", "foreign"])
def test_direct_project_research_uses_one_actual_mode_call(monkeypatch, mode, case):
    payload = _payload(mode, "foreign-chat" if case == "foreign" else CHAT_ID)
    calls = []
    answer = "One possible course is listed in the registry."
    suggestion = _suggestion("https://unseen.edu.au/programme" if case == "unseen" else CRICOS_URL)
    answer += "\n[[project-action:2]]"
    frame = {"answer": answer, "course_research_suggestion": suggestion, "ai_action_suggestion": None}
    answer_with_frame = json.dumps(frame) if case != "foreign" else answer
    if case == "malformed":
        answer_with_frame = answer_with_frame[:-1]
    start = answer_with_frame.index("One possible")
    annotations = [{
        "type": "url_citation", "url": CRICOS_URL, "title": "Public course registry",
        "start_index": start, "end_index": start + 12,
    }] if case == "cited" else []
    response = SimpleNamespace(id="test-responses", output_text=answer_with_frame, output=[
        {
            "type": "web_search_call", "id": "test-search",
            "action": {"type": "search", "sources": [{"url": CRICOS_URL, "title": "Public course registry"}]},
        },
        {
            "type": "message",
            "content": [{"type": "output_text", "text": answer_with_frame, "annotations": annotations}],
        },
    ])

    class Responses:
        def create(self, **kwargs):
            calls.append(kwargs)
            return response

    client = SimpleNamespace(responses=Responses())
    if mode == "fast":
        monkeypatch.setattr(fast_direct_luna_service, "get_settings", _settings)
        monkeypatch.setattr(fast_direct_luna_service, "OpenAI", lambda **_: client)
        result = fast_direct_luna_service.FastDirectLunaService().answer(
            payload=payload, deadline=AbsoluteTurnDeadline(started_at=0, turn_deadline_ms=45_000, clock=lambda: 1)
        )
        expected_model = _settings().fast_luna_model
    else:
        service = _service(monkeypatch)
        monkeypatch.setattr(service, "_client", lambda **_: client)
        result = service.answer(
            payload=payload, original_question=payload.question, effective_question=payload.question,
            response_language="en", matter_id=None
        )
        expected_model = service.primary_model
    assert len(calls) == 1 and calls[0]["model"] == expected_model
    assert calls[0]["tools"] == [{"type": "web_search", "search_context_size": calls[0]["tools"][0]["search_context_size"]}]
    assert result.ai_action_suggestion is None
    assert answer.splitlines()[0] in result.answer
    assert "course_research_suggestion" not in result.answer
    if case != "foreign":
        format_ = calls[0]["text"]["format"]
        assert format_["type"] == "json_schema" and format_["strict"] is True
        assert result.answer.endswith("[[project-action:2]]")
        schema = format_["schema"]
        assert schema["required"] == ["answer", "course_research_suggestion", "ai_action_suggestion"]
        assert schema["$defs"]["CourseResearchSuggestionV1"]["properties"]["candidates"]["maxItems"] == 6
    if case in {"malformed", "foreign"}:
        assert result.course_research_result is None
        if case == "malformed":
            assert result.retrieval_debug["course_research"]["python_binding_status"] == "omitted"
            assert result.retrieval_debug["course_research"]["direct_output_status"] == "malformed"
        else:
            assert "text" not in calls[0]
        return
    result_packet = result.course_research_result
    assert result_packet is not None and result_packet["targetId"] == PROJECT_ID
    candidate = result_packet["candidates"][0]
    assert candidate["fields"][0]["evidenceLevel"] == (
        "official_source_referenced" if case == "cited" else "model_research_lead"
    )
    assert [item["url"] for item in candidate["sources"]] == ([] if case == "unseen" else [CRICOS_URL])
    assert result.retrieval_debug["course_research"]["provider_schema_status"] == "required"


@pytest.mark.parametrize("foreign", [False, True])
def test_direct_suggestion_is_available_only_for_the_exact_selected_application(foreign):
    from app.services.direct_project_output import bind_direct_project_output

    payload = _payload("fast", CHAT_ID)
    context = payload.project_assistant_context.model_dump(mode="json")
    application_id = "33333333-3333-4333-8333-333333333333"
    context["activeStep"].update(
        taskId=f"phase15.project-workflows.v1:student_500:visa_planning:student500_application:{application_id}",
        workflowKind="student_500",
        stepKey="visa_planning",
        targetKind="student500_application",
        targetId=application_id,
        sourceRevisions=[{"targetKind": "student500_application", "targetId": application_id, "revision": 3}],
    )
    row = {
        "applicationId": application_id,
        "status": "draft",
        "provenanceRevision": 3,
        "commercial": {"sourceState": "unavailable", "reasonCode": None},
    }
    context["indexes"]["student500Applications"] = [row]
    context["matters"]["student500Applications"] = [row]
    payload = QueryRequest.model_validate({
        **payload.model_dump(mode="json"),
        "project_assistant_context": context,
        "frontend_chat_id": "foreign-chat" if foreign else CHAT_ID,
    })
    _, suggestion, _ = bind_direct_project_output(
        payload,
        {"ai_action_suggestion": {
            "schema_version": "phase15.ai-action-suggestion.v1",
            "operation": "set_customer_reported_field",
            "field_path": "student500.applicationPlace",
            "proposed_value": "offshore",
            "target_reference": None,
            "source_or_assumption": "Customer declaration",
            "explanation": "Record the place supplied by the customer.",
        }},
        None,
    )
    if foreign:
        assert suggestion is None
    else:
        assert suggestion is not None and suggestion.proposed_value == "offshore"

def test_legacy_project_marker_and_framed_proposal_coexist():
    prose = "Review the saved information."
    marker = "[[project-action:2]]"
    frame = {"ai_action_suggestion": None}
    assert split_project_output(prose + FRAME + json.dumps(frame) + FRAME_END + "\n" + marker) == (
        prose + "\n" + marker, frame
    )
    assert split_project_output(prose + "\n" + marker + FRAME + json.dumps(frame) + FRAME_END) == (
        prose + "\n" + marker, frame
    )


def test_native_evidence_keeps_its_own_search_call():
    from app.services.request_evidence_registry import RequestEvidenceRegistry
    from app.services.web_evidence_normalizer import WebEvidenceNormalizer

    registry = RequestEvidenceRegistry("test-two-searches")
    try:
        results = WebEvidenceNormalizer().normalize_search_output(
            search_output={"sources": [
                {"url": CRICOS_URL, "search_call_id": "ws_first"},
                {"url": "https://example.edu.au/course", "search_call_id": "ws_second"},
            ]},
            search_call_id="ws_first",
            tool_call_id="ws_first",
            registry=registry,
        )
        assert [ref.search_call_id for ref, _ in results] == ["ws_first", "ws_second"]
    finally:
        registry.dispose()
