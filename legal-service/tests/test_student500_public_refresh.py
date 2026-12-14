import asyncio
from datetime import date
from time import monotonic
from types import SimpleNamespace

import pytest
from app.services import student500_public_refresh as refresh


def test_fresh_registry_and_public_only_envelope(monkeypatch):
    calls = []

    class Adapter:
        def __init__(self, *, native_web_max_tool_calls):
            assert native_web_max_tool_calls <= 2

        async def call(self, **kwargs):
            calls.append(kwargs)
            return SimpleNamespace(status="ok")

    monkeypatch.setattr(refresh, "OpenAIResponsesAdapter", Adapter)
    for _ in range(2):
        assert (
            asyncio.run(
                refresh.discover("S13", date(2026, 12, 14), monotonic() + 1)
            )[0].status
            == "ok"
        )
    assert calls[0]["registry"] is not calls[1]["registry"]
    for call in calls:
        assert call["max_output_tokens"] == 2048
        assert "previous_response_id" not in call
        assert call["messages_history"] == [
            {"role": "user", "content": call["user_text"]}
        ]
        assert refresh.published_sources()["S13"]["url"] in call["user_text"]
        assert call["registry"].is_disposed


def test_candidate_parameter_needs_matching_support_and_closed_template():
    body = "There is a maximum of 150 words per question."
    values = refresh.proposed_parameters("S13", body)
    assert values == {"gsWordLimit": 150}
    assert (
        refresh.reviewed_parameters("S13", values, {"gsWordLimit": body}, body)
        == values
    )
    for invalid in [{"gsWordLimit": 151}, {"newPath": 150}, {}]:
        with pytest.raises(ValueError):
            refresh.reviewed_parameters("S13", invalid, {"gsWordLimit": body}, body)
    with pytest.raises(ValueError):
        refresh.source_text("https://example.invalid", monotonic() + 2)


def test_isolated_refresh_cache_failure_lease_and_dated_publication(
    monkeypatch, tmp_path
):
    import hashlib
    import json
    import os
    import sys
    from contextlib import nullcontext
    from pathlib import Path

    import psycopg
    from scripts import student500_requirements as cli

    if os.environ.get("STUDENT500_TEST_ISOLATED") != "1":
        pytest.skip("explicit isolated product-test database required")
    with psycopg.connect(
        os.environ["STUDENT500_REQUIREMENTS_DATABASE_URL"], autocommit=True
    ) as db:
        assert db.execute(
            "select current_database(),current_user,current_setting('port'),inet_server_addr() is null"
        ).fetchone() == (
            "immigration_ai_phase15_product_test",
            "phase15_m1_runner",
            "55432",
            True,
        )
        base = Path(__file__).resolve().parents[2] / "chatbot/lib/db/migrations"
        journal = json.loads((base / "meta/_journal.json").read_text())["entries"]
        assert db.execute(
            "select created_at,hash from drizzle.__drizzle_migrations order by created_at"
        ).fetchall() == [
            (
                v["when"],
                hashlib.sha256((base / (v["tag"] + ".sql")).read_bytes()).hexdigest(),
            )
            for v in journal
        ]
        for table in (
            "Student500PublicSource",
            "Student500RuleVersion",
            "Student500PublicRefresh",
        ):
            db.execute(
                psycopg.sql.SQL(
                    "create temp table {} (like public.{} including all)"
                ).format(psycopg.sql.Identifier(table), psycopg.sql.Identifier(table))
            )
        quote = "There is a maximum of 100 words per question."
        body = [quote + " effective from 2027-01-01"]
        monkeypatch.setattr(refresh, "source_text", lambda url, *_, **kwargs: (body[0], url))
        discoveries = []
        observed = []

        async def fake_discover(*args):
            discoveries.append(args[0])
            return SimpleNamespace(
                status="ok",
                text="Synthetic public fixture",
                native_web_search_call_count=1,
                input_tokens=1,
                output_tokens=1,
            ), observed

        monkeypatch.setattr(refresh, "discover", fake_discover)
        assert refresh.run(db, "S13")["state"] == "review_required"
        assert refresh.run(db, "S13")["state"] == "cached_or_leased"
        assert refresh.run(db, "S13", force=True)["provider_requests"] == 0
        version, status = db.execute(
            'select version,status from "Student500RuleVersion"'
        ).fetchone()
        assert status == "candidate"
        review = tmp_path / "review.json"
        review.write_text(
            json.dumps(
                {
                    "effectiveDateSupport": "effective from 2027-01-01",
                    "parameters": {"gsWordLimit": 100},
                    "quotations": {"gsWordLimit": quote},
                }
            )
        )
        monkeypatch.setattr(
            cli.psycopg, "connect", lambda *args, **kwargs: nullcontext(db)
        )
        monkeypatch.setattr(
            sys,
            "argv",
            [
                "requirements",
                "publish",
                "--topic",
                "S13",
                "--version",
                version,
                "--review-file",
                str(review),
                "--reviewed-unchanged-scope",
                "--effective-from",
                "2027-01-01",
            ],
        )
        cli.main()
        assert db.execute(
            'select parameters,"effectiveFrom" from "Student500RuleVersion" where status=\'published\''
        ).fetchone() == ({"gsWordLimit": 100}, date(2027, 1, 1))
        assert refresh.run(db, "S13", force=True)["state"] == "checked"
        body[0] = "There is a maximum of 125 words per question. effective from 2028-01-01"
        assert refresh.run(db, "S13", force=True)["state"] == "checked"
        published = db.execute(
            'select parameters,"effectiveFrom" from "Student500RuleVersion" where status=\'published\' order by "effectiveFrom"'
        ).fetchall()
        assert published == [({"gsWordLimit": 100}, date(2027, 1, 1)),
                             ({"gsWordLimit": 125}, date(2028, 1, 1))]
        for relevant_date, expected in [(date(2027, 12, 31), 100), (date(2028, 1, 1), 125)]:
            selected = db.execute(
                'select parameters from "Student500RuleVersion" where topic=%s and status=\'published\' and "effectiveFrom" <= %s and ("effectiveTo" is null or "effectiveTo">=%s) order by "effectiveFrom" desc,"checkedAt" desc limit 1',
                ("S13", relevant_date, relevant_date),
            ).fetchone()
            assert selected[0]["gsWordLimit"] == expected
        db.execute(
            """update "Student500PublicRefresh" set state='checking',"leaseUntil"=now()+interval '1 minute'"""
        )
        assert refresh.run(db, "S13", force=True)["state"] == "cached_or_leased"
        db.execute(
            """update "Student500PublicRefresh" set "leaseUntil"=now()-interval '1 minute'"""
        )
        body[0] = "Different applicability. A new branch requires review."
        observed.append("https://immi.homeaffairs.gov.au/synthetic-observed-page")
        assert refresh.run(db, "S13")["state"] == "review_required"
        assert db.execute(
            'select count(*) from "Student500PublicSource" where url=%s',
            ("https://immi.homeaffairs.gov.au/synthetic-observed-page",),
        ).fetchone() == (1,)
        assert db.execute(
            'select count(*) from "Student500RuleVersion"'
        ).fetchone() == (3,)
        success = db.execute(
            'select "lastSuccess" from "Student500PublicRefresh"'
        ).fetchone()

        def timeout(*_):
            raise TimeoutError()

        monkeypatch.setattr(refresh, "source_text", timeout)
        failure = refresh.run(db, "S13", force=True)
        assert (failure["state"], failure["provider_requests"]) == ("failed", 0)
        assert (
            db.execute('select "lastSuccess" from "Student500PublicRefresh"').fetchone()
            == success
        )
        assert discoveries == ["S13", "S13", "S13"]

        # An unchanged historical PDF is not a currentness signal, even if a
        # previous version was published after manual review. Discovery still
        # runs and the historical published record is retained for provenance.
        body[0] = "Synthetic historical official factsheet."
        observed.clear()
        monkeypatch.setattr(refresh, "source_text", lambda url, *_, **kwargs: (body[0], url))
        assert refresh.run(db, "S04")["state"] == "review_required"
        db.execute(
            'update "Student500RuleVersion" set status=\'published\' where topic=\'S04\''
        )
        same_pdf = refresh.run(db, "S04", force=True)
        assert (same_pdf["state"], same_pdf["provider_requests"]) == ("review_required", 1)
        assert discoveries[-2:] == ["S04", "S04"]
        assert db.execute(
            'select status from "Student500RuleVersion" where topic=\'S04\''
        ).fetchone() == ("published",)
        assert db.execute(
            'select "lastSuccess" from "Student500PublicRefresh" where topic=\'S04\''
        ).fetchone() == (None,)


def test_latest_legislation_pointer_and_exact_reviewed_template_update():
    assert refresh.current_source_url(
        "https://www.legislation.gov.au/F2025L00906/asmade/2025-08-06/text"
    ) == "https://www.legislation.gov.au/F2025L00906/latest/text"
    old = "Genuine Student maximum of 150 words per question. effective from 2026-01-01"
    new = "Genuine Student maximum of 175 words per question. effective from 2027-01-01"
    review = {"review": {
        "quotations": {"gsWordLimit": "maximum of 150 words per question"},
        "effectiveDateSupport": "effective from 2026-01-01",
    }}
    updated = refresh.supported_update("S13", review, {"gsWordLimit": 150}, old, new)
    assert updated["parameters"] == {"gsWordLimit": 175}
    assert updated["effectiveFrom"] == date(2027, 1, 1)
    assert refresh.supported_update("S13", review, {"gsWordLimit": 150}, old, new + " Another branch applies.") is None
    assert refresh.supported_update("S13", review, {"gsWordLimit": 150}, old, new.replace("effective from", "probably from")) is None


def test_pdf_extraction_and_redirect_origin_are_bounded(monkeypatch):
    from io import BytesIO

    from pypdf import PdfWriter
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

    stream = BytesIO()
    writer = PdfWriter()
    page = writer.add_blank_page(width=612, height=792)
    font = DictionaryObject({
        NameObject("/Type"): NameObject("/Font"),
        NameObject("/Subtype"): NameObject("/Type1"),
        NameObject("/BaseFont"): NameObject("/Helvetica"),
    })
    page[NameObject("/Resources")] = DictionaryObject({
        NameObject("/Font"): DictionaryObject({NameObject("/F1"): writer._add_object(font)})
    })
    content = DecodedStreamObject()
    content.set_data(b"BT /F1 12 Tf 72 700 Td (" + b"Synthetic official source " * 8 + b") Tj ET")
    page[NameObject("/Contents")] = writer._add_object(content)
    writer.write(stream)
    body = stream.getvalue()

    class Response:
        status_code = 200
        headers = {"content-type": "application/pdf"}
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def raise_for_status(self): pass
        def iter_bytes(self): yield body

    monkeypatch.setattr(refresh.httpx, "stream", lambda *args, **kwargs: Response())
    url = refresh.published_sources()["S04"]["url"]
    assert "Synthetic official source" in refresh.source_text(url, monotonic() + 10)[0]

    class Redirect(Response):
        status_code = 302
        headers = {"location": "https://example.invalid/wrong.pdf"}

    monkeypatch.setattr(refresh.httpx, "stream", lambda *args, **kwargs: Redirect())
    with pytest.raises(ValueError, match="source_outside_catalogue"):
        refresh.source_text(url, monotonic() + 10)


def test_legislation_latest_follows_official_current_document_and_rejects_repealed(monkeypatch):
    landing = (
        '<h1>Synthetic instrument</h1><p>In force</p><p>Latest version</p>'
        '<a href="/F2019L01366/2028-01-01/text/original/epub/OEBPS/document_1/document_1.html">Document</a>'
        '<h2>Legislation text</h2>'
    )
    document = "<main>" + "Synthetic law text and requirement. " * 8 + "</main>"
    responses = [landing, document]

    class Response:
        status_code = 200
        headers = {"content-type": "text/html"}
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def raise_for_status(self): pass
        def iter_bytes(self): yield responses.pop(0).encode()

    monkeypatch.setattr(refresh.httpx, "stream", lambda *args, **kwargs: Response())
    source = refresh.current_source_url(refresh.published_sources()["S12"]["url"])
    body, content_url = refresh.source_text(source, monotonic() + 10)
    assert "Synthetic law text" in body
    assert content_url.endswith("/document_1/document_1.html")

    responses[:] = [landing.replace("In force", "No longer in force")]
    with pytest.raises(ValueError, match="official_currentness_unavailable"):
        refresh.source_text(source, monotonic() + 10)
