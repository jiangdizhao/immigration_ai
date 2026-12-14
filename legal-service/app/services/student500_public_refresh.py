"""Public-only bounded Student 500 requirement discovery. No matter/session input."""

from __future__ import annotations

import asyncio
from datetime import date
import hashlib
import io
import json
import os
from pathlib import Path
import re
import time
from urllib.parse import urljoin, urlsplit
from uuid import uuid4

import httpx
from bs4 import BeautifulSoup

from app.core.config import get_settings
from app.services.openai_responses_adapter import OpenAIResponsesAdapter
from app.services.request_evidence_registry import RequestEvidenceRegistry

CATALOG = Path(
    os.environ.get(
        "STUDENT500_REQUIREMENTS_CATALOG",
        Path(__file__).resolve().parents[3]
        / "chatbot/lib/student-500/requirements-baseline.json",
    )
)
MAX_BODY = 2_000_000


def published_sources():
    return json.loads(CATALOG.read_text())["sources"]


def current_source_url(url):
    """Resolve legislation by stable title ID; retain the reviewed topic URLs elsewhere."""
    parts = urlsplit(url)
    if parts.hostname == "www.legislation.gov.au":
        match = re.match(r"^/(F[0-9A-Z]+)/", parts.path)
        if not match:
            raise ValueError("source_outside_catalogue")
        ordinal = re.search(r"document_(\d+)/document_\d+\.html$", parts.path)
        fragment = f"#document_{ordinal[1]}" if ordinal and ordinal[1] != "1" else ""
        return f"https://www.legislation.gov.au/{match[1]}/latest/text{fragment}"
    return url


def source_text(url, deadline, *, observed=False):
    """Retrieve official content and return its normalized text and exact content URL."""
    from pypdf import PdfReader

    catalogue = {current_source_url(s["url"]) for s in published_sources().values()}
    origin = urlsplit(url)
    allowed_domains = {"www.legislation.gov.au", "immi.homeaffairs.gov.au", "privatehealth.gov.au"}
    if url not in catalogue and (not observed or origin.hostname not in allowed_domains):
        raise ValueError("source_outside_catalogue")
    if origin.scheme != "https" or origin.username or origin.password or origin.port not in (None, 443):
        raise ValueError("source_outside_catalogue")
    ordinal = origin.fragment.removeprefix("document_") or "1"
    if not ordinal.isdigit() or int(ordinal) > 10:
        raise ValueError("source_outside_catalogue")
    target = url.split("#", 1)[0]

    def fetch(target):
        for _ in range(5):
            if time.monotonic() >= deadline:
                raise ValueError("source_read_limit")
            with httpx.stream(
                "GET", target, follow_redirects=False,
                timeout=min(10, max(0.1, deadline - time.monotonic())),
            ) as response:
                if response.status_code in (301, 302, 303, 307, 308):
                    location = response.headers.get("location")
                    if not location:
                        raise ValueError("official_text_unavailable")
                    target = urljoin(target, location)
                    parsed = urlsplit(target)
                    if (parsed.scheme != "https" or parsed.hostname != origin.hostname
                        or parsed.username or parsed.password or parsed.port not in (None, 443)):
                        raise ValueError("source_outside_catalogue")
                    if origin.hostname == "www.legislation.gov.au" and not parsed.path.startswith(
                        "/" + origin.path.split("/")[1] + "/"
                    ):
                        raise ValueError("source_outside_catalogue")
                    continue
                response.raise_for_status()
                media = response.headers.get("content-type", "").lower()
                if "html" not in media and "pdf" not in media:
                    raise ValueError("official_text_unavailable")
                body = bytearray()
                for chunk in response.iter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_BODY or time.monotonic() >= deadline:
                        raise ValueError("source_read_limit")
                return bytes(body), media, target
        raise ValueError("source_redirect_limit")

    body, media, resolved = fetch(target)
    prefix = ""
    if origin.hostname == "www.legislation.gov.au" and "/latest/text" in origin.path:
        if "html" not in media:
            raise ValueError("official_text_unavailable")
        landing = BeautifulSoup(body, "html.parser")
        heading = " ".join(landing.stripped_strings).split("Legislation text", 1)[0]
        if (not re.search(r"\bIn force\b", heading, re.I)
            or re.search(r"\b(?:not in force|no longer in force|repealed|ceased)\b", heading, re.I)):
            raise ValueError("official_currentness_unavailable")
        title_id = origin.path.split("/")[1]
        pattern = re.compile(
            rf"^/{re.escape(title_id)}/[^?#]+/text/original/epub/OEBPS/document_{ordinal}/document_{ordinal}\.html$",
            re.I,
        )
        links = [a.get("href", "") for a in landing.find_all("a", href=True)]
        links = list(dict.fromkeys(urljoin(resolved, link) for link in links
                                   if pattern.match(urlsplit(urljoin(resolved, link)).path)))
        if len(links) != 1:
            raise ValueError("official_text_unavailable")
        prefix = heading + " "
        body, media, resolved = fetch(links[0])

    if "pdf" in media:
        reader = PdfReader(io.BytesIO(body), strict=True)
        if reader.is_encrypted or len(reader.pages) > 100:
            raise ValueError("official_text_unavailable")
        pages = []
        for page in reader.pages:
            if time.monotonic() >= deadline:
                raise ValueError("source_read_limit")
            pages.append(page.extract_text() or "")
        text = " ".join(" ".join(pages).split())
    else:
        doc = BeautifulSoup(body, "html.parser")
        for tag in doc(["script", "style", "nav", "header", "footer"]):
            tag.decompose()
        text = " ".join((doc.find("main") or doc).stripped_strings)
    if not 120 <= len(text) <= 250_000:
        raise ValueError("official_text_unavailable")
    text = prefix + text
    if len(text) > 250_000:
        raise ValueError("source_read_limit")
    return text, resolved


async def discover(topic: str, today: date, deadline: float):
    source = published_sources()[topic]
    public_url = current_source_url(source["url"])
    cfg = get_settings()
    limit = cfg.default_web_search_max_tool_calls
    if limit is not None and limit < 1:
        raise ValueError("public_search_disabled")
    registry = RequestEvidenceRegistry(request_id=str(uuid4()))
    prompt = (
        f"Public Student visa requirements as of {today.isoformat()}. Consult {public_url}. "
        "Identify applicable requirements, changes and explicit effective dates. Cite supporting official sources. "
        "Do not infer access to any personal checklist."
    )
    try:
        result = await OpenAIResponsesAdapter(
            native_web_max_tool_calls=min(2, limit) if limit is not None else 2
        ).call(
            system_prompt="Research only the specified public official requirement.",
            user_text=prompt,
            messages_history=[{"role": "user", "content": prompt}],
            model=cfg.default_agent_model,
            reasoning_effort=cfg.default_agent_reasoning_effort,
            tools=[
                {
                    "type": "web_search",
                    "filters": {"allowed_domains": [urlsplit(public_url).hostname]},
                    "search_context_size": cfg.default_web_search_context_size,
                }
            ],
            tool_choice="required",
            max_output_tokens=2048,
            timeout_ms=max(1, (deadline - time.monotonic()) * 1000),
            registry=registry,
        )
        # Only URLs actually observed in this public request are retained.
        urls = [
            registry.resolve(ref).url
            for ref in registry.get_refs_by_origin("openai_web_native")
            if registry.resolve(ref).url
        ]
        return result, urls
    finally:
        registry.dispose()


# Parameter candidates are proposals. Extraction never grants publication authority.
def proposed_parameters(topic, body):
    if topic == "S13":
        match = re.search(
            r"(?:limit|maximum)(?: of)?\s+(\d+)\s+words\s+per\s+(?:question|response)",
            body,
            re.I,
        )
        return {"gsWordLimit": int(match[1])} if match else {}
    return {}


def reviewed_parameters(topic, values, quotations, body):
    fields = {
        "S13": {"gsWordLimit"},
        "S11": {"standardIelts"},
        "S12": {
            "studentAnnualAud",
            "partnerAnnualAud",
            "childAnnualAud",
            "schoolAnnualAud",
        },
    }
    if topic not in fields:
        if values or quotations:
            raise ValueError("unmapped_parameters")
        return {}
    if not values or set(values) != fields[topic] or set(quotations) != set(values):
        raise ValueError("incomplete_review")
    for field, value in values.items():
        quote = quotations[field]
        if type(value) not in (int, float) or not 0 < value <= 1_000_000:
            raise ValueError("parameter_outside_template")
        if field == "gsWordLimit" and type(value) is not int:
            raise ValueError("invalid_word_limit")
        if field == "standardIelts" and value > 9:
            raise ValueError("invalid_score")
        if not isinstance(quote, str) or len(quote.strip()) < 15 or quote not in body:
            raise ValueError("support_not_found")
        amounts = re.findall(r"(?<![\d.])\d+(?:,\d{3})*(?:\.\d+)?(?![\d.])", quote)
        if value not in [float(n.replace(",", "")) for n in amounts]:
            raise ValueError("value_not_in_support")
    return values


def supported_update(topic, previous_support, previous_parameters, old_body, new_body):
    """Automatically carry forward only an already reviewed, unchanged template.

    The complete fetched body must be identical after replacing the reviewed
    parameter quotations and one explicit effective-date sentence. Anything
    outside those exact replacements needs human review.
    """
    review = previous_support.get("review")
    if not isinstance(review, dict) or set(previous_parameters) != set(review.get("quotations", {})):
        return None
    if not previous_parameters:
        return None
    old_date_quote = review.get("effectiveDateSupport", "")
    date_pattern = r"(?i)\b(?:effective from|takes effect on)\s+(\d{4}-\d{2}-\d{2})\b"
    date_matches = list(re.finditer(date_pattern, new_body))
    old_date = re.search(date_pattern, old_date_quote)
    if not old_date or len(date_matches) != 1 or old_body.count(old_date_quote) != 1:
        return None
    new_date = date_matches[0]
    try:
        effective = date.fromisoformat(new_date.group(1))
        previous_effective = date.fromisoformat(old_date.group(1))
    except ValueError:
        return None
    if effective <= previous_effective:
        return None
    old_normal = old_body.replace(old_date_quote, "<effective-date>", 1)
    new_normal = new_body.replace(new_date.group(0), "<effective-date>", 1)
    # The reviewed date quotation itself must be precisely the dated statement.
    if old_date.group(0) != old_date_quote:
        return None
    values = {}
    quotations = {}
    for field, previous in sorted(previous_parameters.items()):
        quote = review["quotations"][field]
        if old_normal.count(quote) != 1:
            return None
        numbers = list(re.finditer(r"(?<![\d.])\d+(?:,\d{3})*(?:\.\d+)?(?![\d.])", quote))
        matching = [m for m in numbers if float(m.group().replace(",", "")) == previous]
        if len(matching) != 1:
            return None
        marker = matching[0]
        pattern = re.escape(quote[:marker.start()]) + r"(\d+(?:,\d{3})*(?:\.\d+)?)" + re.escape(quote[marker.end():])
        matches = list(re.finditer(pattern, new_normal))
        if len(matches) != 1:
            return None
        match = matches[0]
        value = float(match.group(1).replace(",", ""))
        if field == "gsWordLimit":
            if not value.is_integer():
                return None
            value = int(value)
        values[field] = value
        quotations[field] = match.group(0)
        old_normal = old_normal.replace(quote, f"<parameter:{field}>", 1)
        new_normal = new_normal.replace(match.group(0), f"<parameter:{field}>", 1)
    if old_normal != new_normal or values == previous_parameters:
        return None
    try:
        reviewed_parameters(topic, values, quotations, new_body)
    except ValueError:
        return None
    return {
        "parameters": values, "quotations": quotations,
        "effectiveDateSupport": new_date.group(0), "effectiveFrom": effective,
    }


def run(db, topic, force=False):
    from psycopg.types.json import Jsonb

    cfg = get_settings()
    deadline = time.monotonic() + min(60, cfg.default_turn_deadline_ms / 1000)
    source = published_sources()[topic]
    source_url = current_source_url(source["url"])
    lease = uuid4()
    with db.transaction():
        claimed = db.execute(
            """insert into "Student500PublicRefresh" (topic,state,"leaseId","leaseUntil","attemptedAt")
          values (%s,'checking',%s,now()+interval '2 minutes',now()) on conflict(topic) do update
          set state='checking',"leaseId"=excluded."leaseId","leaseUntil"=excluded."leaseUntil","attemptedAt"=now()
          where ("Student500PublicRefresh"."leaseUntil" is null or "Student500PublicRefresh"."leaseUntil"<now())
          and (%s or "Student500PublicRefresh".state in ('queued','checking') or "Student500PublicRefresh"."attemptedAt"<now()-interval '24 hours')
          returning topic""",
            (topic, lease, force),
        ).fetchone()
    if not claimed:
        return {
            "state": "cached_or_leased",
            "provider_requests": 0,
            "hosted_searches": 0,
        }
    usage = {
        "provider_requests": 0,
        "hosted_searches": 0,
        "continuations": 0,
        "input_tokens": None,
        "output_tokens": None,
    }
    started = time.monotonic()
    try:
        body, resolved_url = source_text(source_url, deadline)
        digest = hashlib.sha256(body.encode()).hexdigest()
        version = f"{topic}-{digest}"
        known = db.execute(
            'select status from "Student500RuleVersion" where version=%s', (version,)
        ).fetchone()
        # A static PDF can be a historical factsheet or form at a stable URL.
        # Its unchanged bytes alone cannot establish that it is still current;
        # retain the old version and seek public corroboration instead.
        static_pdf = urlsplit(source_url).path.lower().endswith(".pdf")
        if known and not static_pdf:
            state = "checked" if known[0] == "published" else "review_required"
            with db.transaction():
                refreshed = db.execute(
                    """update "Student500PublicRefresh" set state=%s,"sourceHash"=%s,
                  "lastSuccess"=case when %s then now() else "lastSuccess" end,"leaseId"=null,"leaseUntil"=null
                  where topic=%s and "leaseId"=%s returning topic""",
                    (state, digest, state == "checked", topic, lease),
                ).fetchone()
                if not refreshed:
                    raise ValueError("lease_expired")
            return dict(
                usage,
                state=state,
                elapsed_ms=round((time.monotonic() - started) * 1000),
            )
        if time.monotonic() >= deadline or cfg.default_web_search_max_tool_calls == 0:
            raise ValueError("public_discovery_unavailable")
        usage["provider_requests"] = 1
        result, observed_urls = asyncio.run(discover(topic, date.today(), deadline))
        usage.update(
            hosted_searches=result.native_web_search_call_count,
            input_tokens=result.input_tokens,
            output_tokens=result.output_tokens,
        )
        if result.status != "ok" or not result.native_web_search_call_count:
            raise ValueError("public_discovery_incomplete")
        discovered = []
        for url in dict.fromkeys(observed_urls):
            if len(discovered) >= 2:
                break
            parts = urlsplit(url)
            if parts.scheme != "https" or parts.query or parts.fragment:
                continue
            if parts.hostname not in {"www.legislation.gov.au", "immi.homeaffairs.gov.au", "privatehealth.gov.au"}:
                continue
            try:
                candidate_url = current_source_url(url) if parts.hostname == "www.legislation.gov.au" else url
            except ValueError:
                continue
            if candidate_url == source_url or any(item["url"] == candidate_url for item in discovered):
                continue
            try:
                observed_body, observed_resolved = source_text(candidate_url, deadline, observed=True)
            except Exception:
                # An unavailable corroborating page cannot establish an update.
                discovered.append({"url": candidate_url, "unavailable": True})
                continue
            discovered.append({"url": observed_resolved, "body": observed_body,
                               "digest": hashlib.sha256(observed_body.encode()).hexdigest()})
        with db.transaction():
            if not db.execute(
                'select topic from "Student500PublicRefresh" where topic=%s and "leaseId"=%s for update',
                (topic, lease),
            ).fetchone():
                raise ValueError("lease_expired")
            db.execute(
                'insert into "Student500PublicSource"(topic,url,digest,excerpt) values (%s,%s,%s,%s) on conflict do nothing',
                (topic, resolved_url, digest, body),
            )
            for item in discovered:
                if item.get("body"):
                    db.execute(
                        'insert into "Student500PublicSource"(topic,url,digest,excerpt) values (%s,%s,%s,%s) on conflict do nothing',
                        (topic, item["url"], item["digest"], item["body"]),
                    )
            # A domain hit, generated summary or matching number alone cannot publish a rule.
            version = f"{topic}-{digest}"
            parameters = proposed_parameters(topic, body)
            db.execute(
                """insert into "Student500RuleVersion"(version,topic,status,support,parameters)
              values (%s,%s,'candidate',%s,%s) on conflict do nothing""",
                (
                    version,
                    topic,
                    Jsonb(
                        {
                            "url": resolved_url,
                            "currentPointer": source_url,
                            "digest": digest,
                            "publicDiscovery": result.text,
                            "observedSources": [{k: v for k, v in item.items() if k != "body"} for item in discovered],
                        }
                    ),
                    Jsonb(parameters),
                ),
            )
            # A prior human-reviewed source establishes the exact template.
            # Lock and compare full source bodies before publishing a change.
            prior = db.execute(
                """select v.support,v.parameters,s.excerpt
                from "Student500RuleVersion" v
                join "Student500PublicSource" s on s.topic=v.topic and s.digest=v.support->>'digest'
                where v.topic=%s and v.status='published' and v.version<>%s
                order by v."checkedAt" desc nulls last limit 1""",
                (topic, version),
            ).fetchone()
            # Independently observed sources require review for conflict or changed applicability.
            update = supported_update(topic, *prior, body) if prior and not discovered else None
            if update:
                review = {key: value for key, value in update.items() if key != "effectiveFrom"}
                review["automaticFromReviewedTemplate"] = True
                db.execute(
                    """update "Student500RuleVersion" set status='published',parameters=%s,
                    support=support || %s::jsonb,"effectiveFrom"=%s,"checkedAt"=now()
                    where version=%s and status='candidate'""",
                    (Jsonb(update["parameters"]), Jsonb({"review": review}), update["effectiveFrom"], version),
                )
            published = not static_pdf and (
                db.execute(
                    'select status from "Student500RuleVersion" where version=%s',
                    (version,),
                ).fetchone()[0]
                == "published"
            )
            state = "checked" if published else "review_required"
            db.execute(
                """update "Student500PublicRefresh" set state=%s,"lastSuccess"=case when %s then now() else "lastSuccess" end,
              "sourceHash"=%s,"leaseId"=null,"leaseUntil"=null where topic=%s and "leaseId"=%s""",
                (state, published, digest, topic, lease),
            )
    except Exception as exc:
        state = "failed"
        usage["failure"] = (
            str(exc)
            if type(exc) is ValueError
            and str(exc)
            in {
                "lease_expired",
                "source_read_limit",
                "public_discovery_incomplete",
                "official_text_unavailable",
            }
            else type(exc).__name__
        )
        with db.transaction():
            db.execute(
                'update "Student500PublicRefresh" set state=%s,"leaseId"=null,"leaseUntil"=null where topic=%s and "leaseId"=%s',
                (state, topic, lease),
            )
    return dict(
        usage, state=state, elapsed_ms=round((time.monotonic() - started) * 1000)
    )
