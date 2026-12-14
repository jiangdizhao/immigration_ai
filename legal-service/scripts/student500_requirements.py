"""Protected operator CLI. Connect through explicitly configured product storage."""

import argparse
import json
import os
from pathlib import Path
from psycopg.types.json import Jsonb
from datetime import date
import psycopg
from app.services.student500_public_refresh import (
    CATALOG,
    published_sources,
    reviewed_parameters,
    run,
)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["refresh", "due", "publish", "seed"])
    parser.add_argument("--topic", choices=sorted(published_sources()))
    parser.add_argument("--version")
    parser.add_argument(
        "--review-file",
        type=Path,
        help="JSON containing exact source quotations, reviewed parameters and effective-date support",
    )
    parser.add_argument("--effective-from", type=date.fromisoformat)
    parser.add_argument("--effective-to", type=date.fromisoformat)
    parser.add_argument("--reviewed-unchanged-scope", action="store_true")
    args = parser.parse_args()
    with psycopg.connect(
        os.environ["STUDENT500_REQUIREMENTS_DATABASE_URL"], autocommit=True
    ) as db:
        if args.action == "seed":
            baseline = json.loads(CATALOG.read_text())
            with db.transaction():
                for topic, source in baseline["sources"].items():
                    support = {
                        "source": source,
                        "reviewedOn": baseline["reviewedOn"],
                        "origin": "owner_reviewed_baseline",
                        "requirements": [
                            r for r in baseline["requirements"] if topic in r["sources"]
                        ],
                    }
                    db.execute(
                        """insert into "Student500RuleVersion" (version,topic,status,support,parameters)
                      values(%s,%s,'published',%s,%s) on conflict do nothing""",
                        (
                            baseline["version"] + "-" + topic,
                            topic,
                            Jsonb(support),
                            Jsonb(baseline["parameters"]),
                        ),
                    )
            return
        if args.action == "publish":
            if not (
                args.version
                and args.effective_from
                and args.reviewed_unchanged_scope
                and args.topic
                and args.review_file
            ):
                parser.error(
                    "publication requires a reviewed exact candidate, scope and supported effective date"
                )
            with db.transaction():
                source = db.execute(
                    """select s.excerpt from "Student500PublicSource" s join "Student500RuleVersion" v
                    on v.topic=s.topic and v.support->>'digest'=s.digest where v.topic=%s and v.version=%s""",
                    (args.topic, args.version),
                ).fetchone()
                if not source:
                    raise ValueError("source_not_found")
                review = json.loads(args.review_file.read_text())
                effective_quote = review["effectiveDateSupport"]
                if len(effective_quote) < 10 or effective_quote not in source[0]:
                    raise ValueError("effective_date_support_not_found")
                start = args.effective_from
                dates = (
                    start.isoformat(),
                    f"{start.day} {start:%B %Y}",
                    f"{start:%B} {start.day}, {start.year}",
                )
                if not any(d.lower() in effective_quote.lower() for d in dates):
                    raise ValueError("effective_date_not_in_support")
                if args.effective_to:
                    end_quote = review["endDateSupport"]
                    if (
                        args.effective_to < start
                        or end_quote not in source[0]
                        or args.effective_to.isoformat() not in end_quote
                    ):
                        raise ValueError("end_date_not_in_support")
                values = reviewed_parameters(
                    args.topic, review["parameters"], review["quotations"], source[0]
                )
                row = db.execute(
                    """update "Student500RuleVersion" v set status='published',parameters=%s,support=v.support || %s::jsonb,"effectiveFrom"=%s,"effectiveTo"=%s,"checkedAt"=now()
                  from "Student500PublicRefresh" r where v.topic=%s and r.topic=v.topic and v.status='candidate' and v.version=%s
                  and r."sourceHash"=v.support->>'digest' and r.state='review_required' returning v.version""",
                    (
                        Jsonb(values),
                        Jsonb({"review": review}),
                        args.effective_from,
                        args.effective_to,
                        args.topic,
                        args.version,
                    ),
                ).fetchone()
                if not row:
                    raise ValueError("candidate_or_source_changed")
                db.execute(
                    """update "Student500PublicRefresh" set state='checked',"lastSuccess"=now() where topic=%s""",
                    (args.topic,),
                )
            return
        topic = args.topic
        if args.action == "due":
            rows = dict(
                db.execute(
                    'select topic,"attemptedAt" from "Student500PublicRefresh" order by "attemptedAt" nulls first'
                )
            )
            queued = db.execute(
                'select topic from "Student500PublicRefresh" where state=\'queued\' order by "attemptedAt" nulls first limit 1'
            ).fetchone()
            topic = (
                queued[0]
                if queued
                else next(
                    (s for s in published_sources() if s not in rows),
                    next(iter(rows), None),
                )
            )
        if not topic:
            parser.error("--topic is required")
        result = run(db, topic, force=args.action == "refresh")
        print(json.dumps(result))
        if result["state"] == "failed":
            raise SystemExit(1)


if __name__ == "__main__":
    main()
