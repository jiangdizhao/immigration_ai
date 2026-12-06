"""Convert the licensed official CRICOS ZIP into a deterministic serving snapshot."""

import argparse
import csv
import gzip
import hashlib
import io
import json
import re
import zipfile
from datetime import date
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlsplit

DATASET = "https://data.gov.au/data/dataset/e5ae7059-bfa8-4fa4-a5c0-c13cf3520193"
REGISTER = "https://cricos.education.gov.au/course/coursesearch.aspx"
LICENCE = "https://creativecommons.org/licenses/by/2.5/au/"
PROVIDER = "CRICOS Provider Code"
COURSE = "CRICOS Course Code"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def records(raw):
    return [
        row for row in csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
        if any(row.values())
    ]


def money(raw):
    if not raw or not raw.strip("$,0. "):
        return None
    if not re.fullmatch(r"\$?[\d,]+(?:\.\d{2})?", raw):
        raise ValueError(f"Unknown amount format: {raw!r}")
    return int(Decimal(raw.replace("$", "").replace(",", "")) * 100)


def public_url(text):
    if "://" not in text:
        text = "https://" + text
    try:
        parsed = urlsplit(text.strip())
        if (parsed.scheme in {"http", "https"} and parsed.hostname
                and "." in parsed.hostname and not parsed.username
                and not parsed.password and not re.search(r"\s", text.strip())):
            return text.strip()
    except ValueError:
        pass
    return None


def join_key(row, city, state):
    return tuple(row[column].strip().casefold() for column in (PROVIDER, "Location Name", city, state))


def build(archive, snapshot, source, output):
    date.fromisoformat(snapshot)
    if not source.startswith(DATASET + "/resource/"):
        raise ValueError("Expected the official CRICOS archive")
    with zipfile.ZipFile(archive) as export:
        inputs = {name: export.read(f"CRICOS {name}.csv") for name in (
            "Institutions", "Courses", "Locations", "Course Locations"
        )}
    tables = {name: records(raw) for name, raw in inputs.items()}
    providers = {}
    for row in tables["Institutions"]:
        code = row[PROVIDER]
        if not re.fullmatch(r"\d{5}[A-Z]", code) or code in providers:
            raise ValueError(f"Invalid or duplicate provider {code!r}")
        providers[code] = [
            row["Institution Name"], row["Trading Name"], public_url(row["Website"]),
        ]
    locations = {}
    ambiguous_locations = set()
    for row in tables["Locations"]:
        key = join_key(row, "City", "State")
        if row[PROVIDER] not in providers:
            raise ValueError(f"Location provider absent from snapshot: {key!r}")
        if key in locations:
            ambiguous_locations.add(key)
        locations[key] = [
            row["Location Name"], row["City"], row["State"], row["Location Type"]
        ]
    links = {}
    unmatched = set()
    all_course_codes = {(row[PROVIDER], row[COURSE]) for row in tables["Courses"]}
    for row in tables["Course Locations"]:
        key = row[PROVIDER], row[COURSE]
        location_key = join_key(row, "Location City", "Location State")
        if key not in all_course_codes or location_key not in locations:
            unmatched.add((key, location_key))
            continue
        links.setdefault(key, {})[location_key] = (
            [row["Location Name"], row["Location City"], row["Location State"], None]
            if location_key in ambiguous_locations else locations[location_key]
        )
    courses = {}
    expired = 0
    for row in tables["Courses"]:
        key = row[PROVIDER], row[COURSE]
        if row["Expired"] == "Yes":
            expired += 1
            continue
        if (row["Expired"] != "No" or key[0] not in providers
                or not re.fullmatch(r"\d{6}[A-Z0-9]", key[1]) or key in courses
                or not row["Course Name"] or not row["Course Level"]):
            raise ValueError(f"Invalid or duplicate course {key!r}")
        fields = sorted({
            row[f"Field of Education {number} {level} Field"] for number in (1, 2)
            for level in ("Broad", "Narrow", "Detailed")
        } - {""})
        courses[key] = [
            *key, row["Course Name"], row["Course Level"],
            int(row["Duration (Weeks)"].replace(",", "")) or None if row["Duration (Weeks)"] else None,
            money(row["Tuition Fee"]), money(row["Non Tuition Fee"]),
            money(row["Estimated Total Course Cost"]), fields,
            row["Course Language"] or None, row["Work Component"] == "Yes",
            sorted(links.get(key, {}).values()), row["VET National Code"] or None,
        ]
    doc = {"providers": providers, "courses": [courses[key] for key in sorted(courses)]}
    output.mkdir(parents=True, exist_ok=True)
    converted = gzip.compress(
        json.dumps(doc, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode(),
        mtime=0,
    )
    (output / "cricos.json.gz").write_bytes(converted)
    manifest = {
        "schemaVersion": 1, "snapshotDate": snapshot, "dataset": DATASET,
        "archiveUrl": source, "archiveSha256": digest(archive.read_bytes()),
        "registerUrl": REGISTER, "licence": LICENCE,
        "attribution": "Contains modified data from the Australian Government Department of Education, CRICOS public export (CC BY 2.5 Australia).",
        "inputs": {f"CRICOS {name}.csv": digest(raw) for name, raw in inputs.items()},
        "artifactSha256": digest(converted),
        "counts": {
            **{name: len(rows) for name, rows in tables.items()},
            "includedCourses": len(courses), "expiredCourses": expired,
            "unmatchedCourseLocationRows": len(unmatched),
            "ambiguousLocationKeys": len(ambiguous_locations),
            "includedCoursesWithoutLocations": sum(not row[11] for row in courses.values()),
        },
        "limitations": [
            "Blank input rows and registrations marked expired are excluded.",
            "Delivery joins use provider and course codes plus exact normalized location name, city and state. Ambiguous locations keep the course link's locality without picking a delivery record.",
            "Costs are publisher-reported AUD whole-course amounts. Zero or blank means a comparable positive amount is unavailable.",
            "The snapshot does not establish specialisations absent from the source, current intakes, entry or English requirements, or admissions eligibility.",
        ],
    }
    (output / "cricos-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--snapshot", required=True)
    parser.add_argument("--source", required=True)
    parser.add_argument("--output", type=Path, default=Path("lib/course-catalogue/data"))
    build(**vars(parser.parse_args()))
