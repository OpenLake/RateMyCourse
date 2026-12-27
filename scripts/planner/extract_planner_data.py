#!/usr/bin/env python3
"""
Extract structured, versioned JSON data for the /planner feature from:
  - data/planner/sources/common_time_table.pdf
  - data/planner/sources/courses_of_study.pdf
  - data/planner/sources/ug_manual.pdf (optional; rules marked unverified if absent)
And cross-check against data/List of courses V.1.pdf (if present locally, git-ignored)
to produce data/planner/DATA_REPORT.md.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path
from typing import Any

import pdfplumber

ROOT = Path(__file__).resolve().parents[2]
SOURCES_DIR = ROOT / "data" / "planner" / "sources"
OUT_DIR = ROOT / "data" / "planner"
LIST_PDF_PATH = ROOT / "data" / "List of courses V.1.pdf"

PERIODS = [
    {"id": "P1", "start": "08:30", "end": "09:25", "minutes": 55},
    {"id": "P2", "start": "09:30", "end": "10:25", "minutes": 55},
    {"id": "P3", "start": "10:30", "end": "11:25", "minutes": 55},
    {"id": "P4", "start": "11:30", "end": "12:25", "minutes": 55},
    {"id": "P5", "start": "12:30", "end": "13:25", "minutes": 55},
    {"id": "P6", "start": "14:30", "end": "15:25", "minutes": 55},
    {"id": "P7", "start": "15:30", "end": "16:25", "minutes": 55},
    {"id": "P8", "start": "16:30", "end": "17:25", "minutes": 55},
]

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"]
DAY_FULL_TO_SHORT = {
    "Monday": "Mon",
    "Tuesday": "Tue",
    "Wednesday": "Wed",
    "Thursday": "Thu",
    "Friday": "Fri",
}

BRANCH_PAGES = [
    ("CSE", "Computer Science and Engineering", 21, 22),
    ("DSAI", "Data Science and Artificial Intelligence", 23, 24),
    ("EE", "Electrical Engineering", 25, 26),
    ("ECE", "Electronics and Communication Engineering", 27, 28),
    ("MSME", "Materials Science and Metallurgical Engineering", 29, 30),
    ("ME", "Mechanical Engineering", 31, 32),
    ("MT", "Mechatronics Engineering", 33, 34),
]

CODE_TYPO_FIXES = {
    "SL302": "CSL302",
    "DSP353": "DSL353",
    "UGP301": "UGQ301",
}

COURSE_CODE_RE = re.compile(r"\b([A-Z]{2,4})\s*(\d{2,3}[A-Z0-9]*)\b")


def normalize_code(raw: str) -> str:
    cleaned = re.sub(r"\s+", "", raw.strip().upper())
    return CODE_TYPO_FIXES.get(cleaned, cleaned)


# ---------------------------------------------------------------------------
# 1. Slots extraction
# ---------------------------------------------------------------------------
def extract_slots(pdf_path: Path) -> dict[str, Any]:
    with pdfplumber.open(pdf_path) as pdf:
        tables = pdf.pages[0].extract_tables()
        if len(tables) < 2:
            raise RuntimeError(f"Expected >= 2 tables in {pdf_path}, got {len(tables)}")
        grid_table = tables[1]

    grid: dict[str, Any] = {}
    row_idx = 2  # skip 2 header rows
    while row_idx + 1 < len(grid_table):
        lab_row = grid_table[row_idx]
        theory_row = grid_table[row_idx + 1]
        row_idx += 2

        day_full = (lab_row[0] or "").strip()
        day = DAY_FULL_TO_SHORT.get(day_full)
        if not day:
            continue

        # Lab row has P1 theory slot in col 1, morningLab in col 4, afternoonLab in col 16
        p1 = (lab_row[1] or "").strip()
        morning_lab = (lab_row[4] or "").strip()
        afternoon_lab = (lab_row[16] or "").strip()

        # Theory row has P2..P8 at indices 4, 7, 10, 13, 16, 19, 22
        p2_p8 = [(theory_row[idx] or "").strip() for idx in (4, 7, 10, 13, 16, 19, 22)]
        theory = {
            "P1": p1,
            "P2": p2_p8[0],
            "P3": p2_p8[1],
            "P4": p2_p8[2],
            "P5": p2_p8[3],
            "P6": p2_p8[4],
            "P7": p2_p8[5],
            "P8": p2_p8[6],
        }
        grid[day] = {
            "theory": theory,
            "morningLab": {"slot": morning_lab, "periods": ["P2", "P3", "P4"]},
            "afternoonLab": {"slot": afternoon_lab, "periods": ["P6", "P7", "P8"]},
        }

    slot_occurrences: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for day in DAYS:
        day_data = grid[day]
        for p_id in ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"]:
            letter = day_data["theory"][p_id]
            if letter:
                idx = len(slot_occurrences[letter]) + 1
                slot_occurrences[letter].append({"day": day, "period": p_id, "index": idx})
        for lab_key in ("morningLab", "afternoonLab"):
            lab_letter = day_data[lab_key]["slot"]
            if lab_letter:
                for idx, p_id in enumerate(day_data[lab_key]["periods"], start=1):
                    slot_occurrences[lab_letter].append({"day": day, "period": p_id, "index": idx})

    return {
        "version": "2026-10",
        "source": {"document": "common_time_table.pdf", "page": 1},
        "periods": PERIODS,
        "days": DAYS,
        "grid": grid,
        "slotOccurrences": dict(sorted(slot_occurrences.items())),
        "assumptions": [
            "For lab slots N-W, trailing digits (e.g., O12, V23) select the 1-hour periods inside the 3-hour lab block (1=first hour, 2=second hour, 3=third hour). Confirm with DUGC.",
            "OWQSU indicates alternative lab batches (attend one). Non-clashing options are offered; confirm assigned batch with DUGC/department.",
            "X is a single 1-hour slot on Tue P4 (11:30-12:25) shown in the timetable grid even though the guideline text only mentions A-M.",
        ],
    }


# ---------------------------------------------------------------------------
# 2. Curriculum extraction (BTech 7 branches)
# ---------------------------------------------------------------------------
ROMAN_TO_SEM = {
    "I": "1",
    "II": "2",
    "III": "3",
    "IV": "4",
    "V": "5",
    "VI": "6",
    "VII": "7",
    "VIII": "8",
}


def parse_ltp_credits(ltp_str: str) -> tuple[str, float | None]:
    s = ltp_str.strip()
    if not s or s == "-":
        return ("X-X-X", 0.0)
    parts = re.split(r"[-–]", s)
    if len(parts) == 4:
        ltp = "-".join(parts[:3])
        try:
            cred = float(parts[3])
            if cred.is_integer():
                cred = int(cred)
            return (ltp, cred)
        except ValueError:
            return (ltp, None)
    return (s, None)


def parse_category_requirements(page_text: str) -> dict[str, float]:
    reqs: dict[str, float] = {}
    patterns = {
        "IC": r"Institute core \(IC\) courses\s+([\d.]+)",
        "PL": r"Program linked \(PL\) courses\s+([\d.]+)",
        "PC": r"Program core \(PC\) courses\s+([\d.]+)",
        "PE": r"Program elective \(PE\) courses\s+([\d.]+)",
        "OE": r"Open elective \(OE\) Courses\s+([\d.]+)",
        "LA": r"Liberal art \(LA\) courses\s+([\d.]+)",
        "NC": r"Non-graded core \(NC\)\s+courses\s+([\d.]+)",
    }
    flat = re.sub(r"\s+", " ", page_text)
    for key, pat in patterns.items():
        m = re.search(pat, flat, re.IGNORECASE)
        if m:
            val = float(m.group(1))
            reqs[key] = int(val) if val.is_integer() else val
        else:
            reqs[key] = 0
    return reqs


def parse_course_categories_from_odd_page(page_text: str) -> dict[str, str]:
    """Map normalized course code -> IC | PL | PC from the odd curriculum page."""
    mapping: dict[str, str] = {}
    current_cat: str | None = None
    for raw_line in page_text.splitlines():
        line = raw_line.strip()
        if re.search(r"Institute core \(IC\) courses", line, re.I) and "Minimum" not in line:
            current_cat = "IC"
            continue
        if re.search(r"Program linked \(PL\) Courses", line, re.I):
            current_cat = "PL"
            continue
        if re.search(r"Program core \(PC\) courses", line, re.I):
            current_cat = "PC"
            continue
        if current_cat:
            # Handle lines like "SL302" or "EEL201/" or "BML101 Biology for Engineers 3-0-0-3"
            for m in re.finditer(r"\b([A-Z]{2,4}\s*\d{3})\b", line):
                mapping[normalize_code(m.group(1))] = current_cat
    return mapping


def extract_curriculum(pdf_path: Path, report_notes: list[str]) -> dict[str, Any]:
    branches: dict[str, Any] = {}
    with pdfplumber.open(pdf_path) as pdf:
        for branch_code, branch_name, odd_pg, even_pg in BRANCH_PAGES:
            odd_text = pdf.pages[odd_pg - 1].extract_text() or ""
            cat_reqs = parse_category_requirements(odd_text)
            code_to_cat = parse_course_categories_from_odd_page(odd_text)

            even_tables = pdf.pages[even_pg - 1].extract_tables()
            if not even_tables:
                raise RuntimeError(f"No table found on page {even_pg} for {branch_code}")
            tbl = even_tables[0]

            semesters: dict[str, Any] = {}
            idx = 1  # skip header row
            while idx < len(tbl):
                row0 = tbl[idx]
                sem_roman = (row0[0] or "").strip()
                if sem_roman not in ROMAN_TO_SEM:
                    idx += 1
                    continue
                sem_num = ROMAN_TO_SEM[sem_roman]
                row1 = tbl[idx + 1] if idx + 1 < len(tbl) else []
                row2 = tbl[idx + 2] if idx + 2 < len(tbl) else []
                idx += 3

                # Nominal credits can appear in the last column of any of the 3 rows
                nominal_credits: float = 0
                for r in (row0, row1, row2):
                    if r and r[-1]:
                        val_str = str(r[-1]).strip()
                        if re.fullmatch(r"[\d.]+", val_str):
                            v = float(val_str)
                            nominal_credits = int(v) if v.is_integer() else v
                            break

                compulsory: list[dict[str, Any]] = []
                electives: list[dict[str, Any]] = []

                num_cols = len(row0) - 1  # last col is credits
                for col in range(1, num_cols):
                    c_code_raw = (row0[col] or "").replace("\n", " ").strip()
                    c_name_raw = (row1[col] or "").replace("\n", " ").strip() if col < len(row1) else ""
                    c_ltp_raw = (row2[col] or "").replace("\n", " ").strip() if col < len(row2) else ""

                    if not c_code_raw and not c_name_raw:
                        continue

                    ltp, credits = parse_ltp_credits(c_ltp_raw)

                    # Detect elective placeholders: PE, OE, LA Courses, PE/OE, CSLXXX, EELXXX, LALXXX
                    upper_code = c_code_raw.upper()
                    upper_name = c_name_raw.upper()
                    is_placeholder = (
                        "XXX" in upper_code
                        or upper_code in ("PE", "OE", "PE/OE", "LA", "LA COURSES")
                        or (not c_code_raw and any(k in upper_name for k in ("LA COURSE", "PE", "OE")))
                    )
                    # Special case: "PE OE" merged in one cell (e.g., CSE Sem 6/7/8, DSAI Sem 7/8)
                    if upper_code in ("PE OE", "PE  OE") or (
                        upper_name in ("PE OE", "PE/OE") and not c_code_raw
                    ):
                        # Split by tokens if ltp has multiple X-X-X-N
                        ltp_matches = re.findall(r"[Xx\d]+-[Xx\d]+-[Xx\d]+-([\d.]+)", c_ltp_raw)
                        cats = ["PE", "OE"]
                        for i_m, m_cred in enumerate(ltp_matches):
                            v = float(m_cred)
                            electives.append({
                                "category": cats[i_m] if i_m < len(cats) else "PE/OE",
                                "credits": int(v) if v.is_integer() else v,
                            })
                        continue

                    if is_placeholder:
                        # Determine category
                        if "LA" in upper_code or "LA COURSE" in upper_name:
                            cat = "LA"
                        elif "PE/OE" in upper_code or "PE/OE" in upper_name:
                            cat = "PE/OE"
                        elif "OE" in upper_code or "OE" in upper_name:
                            cat = "OE"
                        else:
                            cat = "PE"

                        # Handle multi-line like "PE\nOE" or "CSLXXX" with "PE OE" in name
                        ltp_matches = re.findall(r"[Xx\d]+-[Xx\d]+-[Xx\d]+-([\d.]+)", c_ltp_raw)
                        if len(ltp_matches) > 1 and ("PE" in upper_name and "OE" in upper_name):
                            for i_m, m_cred in enumerate(ltp_matches):
                                v = float(m_cred)
                                electives.append({
                                    "category": "PE" if i_m == 0 else "OE",
                                    "credits": int(v) if v.is_integer() else v,
                                    "placeholderCode": c_code_raw if i_m == 0 and c_code_raw else "",
                                })
                        else:
                            item: dict[str, Any] = {
                                "category": cat,
                                "credits": credits if credits is not None else 0,
                            }
                            if c_code_raw and c_code_raw not in ("PE", "OE", "PE/OE"):
                                item["placeholderCode"] = c_code_raw
                            electives.append(item)
                        continue

                    # Handle alternatives like "CYP102 / PHP102" or "EEL201/MTL203"
                    if "/" in c_code_raw:
                        parts = [normalize_code(p) for p in c_code_raw.split("/")]
                        primary = parts[0]
                        cat = code_to_cat.get(primary, "PC")
                        compulsory.append({
                            "code": primary,
                            "rawCode": c_code_raw,
                            "name": c_name_raw,
                            "ltp": ltp,
                            "credits": credits,
                            "category": cat,
                            "alternatives": parts,
                        })
                        continue

                    norm = normalize_code(c_code_raw)
                    if norm != re.sub(r"\s+", "", c_code_raw.upper()):
                        report_notes.append(
                            f"Curriculum {branch_code} Sem {sem_num} (p.{even_pg}): normalized `{c_code_raw}` -> `{norm}`"
                        )
                    if norm.startswith(("NCN", "LAN102", "LAN103")):
                        cat = "NC"
                    elif norm.startswith("LAL"):
                        cat = "IC" if norm in ("LAL100", "LAL101") else "LA"
                    else:
                        cat = code_to_cat.get(norm, "PC")

                    entry: dict[str, Any] = {
                        "code": norm,
                        "name": c_name_raw,
                        "ltp": ltp,
                        "credits": credits,
                        "category": cat,
                    }
                    if norm != c_code_raw:
                        entry["rawCode"] = c_code_raw
                    compulsory.append(entry)

                # Special check for CSE Sem 7 note about CSQ401*
                if branch_code == "CSE" and sem_num == "7":
                    for c in compulsory:
                        if c["code"].startswith("CSQ401"):
                            c["code"] = "CSQ401"
                            c["rawCode"] = "CSQ401*"
                            c["note"] = "Students going for Internship in 7th Sem must complete CSQ401 in 8th Sem."

                semesters[sem_num] = {
                    "nominalCredits": nominal_credits,
                    "compulsory": compulsory,
                    "electives": electives,
                }

            branches[branch_code] = {
                "code": branch_code,
                "name": branch_name,
                "minCredits": 144,
                "nonGradedUnits": 12,
                "sourcePages": [odd_pg, even_pg],
                "categoryRequirements": cat_reqs,
                "semesters": semesters,
            }

    return {
        "version": "2026-10",
        "source": {
            "document": "courses_of_study.pdf",
            "applicableFromBatch": "2023 onwards",
        },
        "branches": branches,
    }


# ---------------------------------------------------------------------------
# 3. Course catalogue + prerequisites + overlaps
# ---------------------------------------------------------------------------
def parse_prerequisites(raw: str) -> dict[str, Any]:
    s = raw.strip().rstrip(".")
    if not s or s.lower() in ("none", "na", "n/a", "nil", "nill", "no"):
        return {"raw": raw, "status": "none", "parsed": None}

    if re.search(r"instructor'?s?\s+consent|consent\s+of\s+(the\s+)?instructor", s, re.I):
        return {"raw": raw, "status": "parsed", "parsed": {"type": "CONSENT", "text": s}}

    # Check if there's any prose that doesn't contain a course code
    codes_found = COURSE_CODE_RE.findall(s)
    if not codes_found:
        return {"raw": raw, "status": "manual", "parsed": None}

    # Check for "can/may be taken concurrently"
    concurrent = bool(re.search(r"concurrently", s, re.I))

    # Strip boilerplate like "or equivalent", "or any equivalent course...", "(or equivalent)"
    cleaned = re.sub(r"\(?\s*or\s+(any\s+)?equivalent(\s+course)?[^,;)]*\)?", "", s, flags=re.I)
    cleaned = re.sub(r"(can|may)\s+be\s+taken\s+concurrently", "", cleaned, flags=re.I)
    cleaned = cleaned.replace("(", " ").replace(")", " ")

    # If leftover text has unknown words besides and/or/course codes/commas/slashes, mark manual
    leftover = COURSE_CODE_RE.sub("", cleaned)
    leftover = re.sub(r"\b(and|or|with|consent|instructor)\b", "", leftover, flags=re.I)
    leftover = re.sub(r"[,;/&\s]+", "", leftover)
    if leftover:
        return {"raw": raw, "status": "manual", "parsed": None}

    # Split top-level by comma or "and" -> AND groups; within each group split by "or" or "/" -> OR
    and_parts = re.split(r"\s*,\s*|\s+\band\b\s+", cleaned, flags=re.I)
    and_nodes: list[dict[str, Any]] = []
    for part in and_parts:
        part = part.strip()
        if not part:
            continue
        or_parts = re.split(r"\s+\bor\b\s+|\s*/\s*", part, flags=re.I)
        or_nodes: list[dict[str, Any]] = []
        for op in or_parts:
            m = COURSE_CODE_RE.search(op)
            if m:
                code = normalize_code(m.group(1) + m.group(2))
                or_nodes.append({"type": "COURSE", "code": code, "concurrentAllowed": concurrent})
        if len(or_nodes) == 1:
            and_nodes.append(or_nodes[0])
        elif len(or_nodes) > 1:
            and_nodes.append({"type": "OR", "children": or_nodes})

    if not and_nodes:
        return {"raw": raw, "status": "manual", "parsed": None}
    if len(and_nodes) == 1:
        return {"raw": raw, "status": "parsed", "parsed": and_nodes[0]}
    return {"raw": raw, "status": "parsed", "parsed": {"type": "AND", "children": and_nodes}}


def parse_overlaps(raw: str) -> list[dict[str, Any]]:
    s = raw.strip().rstrip(".")
    if not s or s.lower() in ("none", "na", "n/a", "nil", "no"):
        return []
    overlaps: list[dict[str, Any]] = []
    for part in re.split(r"[,;]+", s):
        part = part.strip()
        if not part:
            continue
        m_code = COURSE_CODE_RE.search(part)
        m_pct = re.search(r"(\d+(?:\.\d+)?)\s*%", part)
        if m_code:
            code = normalize_code(m_code.group(1) + m_code.group(2))
            pct = float(m_pct.group(1)) if m_pct else None
            if pct is not None and pct.is_integer():
                pct = int(pct)
            overlaps.append({"code": code, "percentage": pct, "raw": part})
    return overlaps


def extract_courses(pdf_path: Path, report_notes: list[str]) -> dict[str, Any]:
    courses: list[dict[str, Any]] = []
    seen_codes: set[str] = set()

    with pdfplumber.open(pdf_path) as pdf:
        lines: list[tuple[int, str]] = []
        for pg_num in range(61, len(pdf.pages) + 1):
            txt = pdf.pages[pg_num - 1].extract_text() or ""
            for ln in txt.splitlines():
                lines.append((pg_num, ln.strip()))

    i = 0
    while i < len(lines):
        pg, ln = lines[i]
        if ln.startswith("Prerequisite(s):"):
            # Look backwards 1-3 lines for Credits line and Header line
            cred_idx = None
            for back in range(1, 4):
                if i - back >= 0 and re.search(r"Credits?\s*\(", lines[i - back][1], re.I):
                    cred_idx = i - back
                    break
            if cred_idx is None:
                report_notes.append(f"Course Contents p.{pg}: could not find Credits line before `{ln}`")
                i += 1
                continue

            header_line = lines[cred_idx - 1][1] if cred_idx - 1 >= 0 else ""
            # Handle 2-line titles if header_line doesn't start with a course code
            if not re.match(r"^[A-Z]{2,4}\s*\d{2,3}", header_line) and cred_idx - 2 >= 0:
                header_line = lines[cred_idx - 2][1] + " " + header_line

            m_hdr = re.match(r"^([A-Z]{2,4}\s*\d{2,3}[A-Z0-9]*)\s+(.+)$", header_line)
            if not m_hdr:
                report_notes.append(f"Course Contents p.{pg}: could not parse header `{header_line}`")
                i += 1
                continue

            raw_code = m_hdr.group(1).strip()
            code = normalize_code(raw_code)
            title = m_hdr.group(2).strip()

            cred_line = lines[cred_idx][1]
            m_cred = re.search(r"([\d.]+)\s*Credits?\s*\(([^)]+)\)", cred_line, re.I)
            credits: float | None = None
            ltp: str | None = None
            if m_cred:
                v = float(m_cred.group(1))
                credits = int(v) if v.is_integer() else v
                ltp = m_cred.group(2).strip()

            prereq_raw = ln[len("Prerequisite(s):"):].strip()
            overlap_raw = ""
            if i + 1 < len(lines) and lines[i + 1][1].startswith("Overlap with:"):
                overlap_raw = lines[i + 1][1][len("Overlap with:"):].strip()

            m_parts = re.match(r"^([A-Z]{2,4})([A-Z]?)(\d{3})", code)
            discipline = m_parts.group(1) if m_parts else code[:2]
            type_letter = m_parts.group(2) if m_parts and m_parts.group(2) else None
            level = int(m_parts.group(3)[0]) * 100 if m_parts else None

            if code in seen_codes:
                report_notes.append(f"Course Contents p.{pg}: duplicate course code `{code}`")
            seen_codes.add(code)

            courses.append({
                "code": code,
                "rawCode": raw_code,
                "title": title,
                "discipline": discipline,
                "level": level,
                "typeLetter": type_letter,
                "credits": credits,
                "ltp": ltp,
                "prerequisites": parse_prerequisites(prereq_raw),
                "overlaps": parse_overlaps(overlap_raw),
                "sourcePage": pg,
            })
        i += 1

    return {
        "version": "2026-10",
        "source": {"document": "courses_of_study.pdf"},
        "courses": courses,
    }


# ---------------------------------------------------------------------------
# 4. Rules with citations
# ---------------------------------------------------------------------------
def build_rules(ug_manual_present: bool) -> dict[str, Any]:
    rules = [
        {
            "id": "btech-min-credits",
            "category": "graduation",
            "title": "Minimum BTech Credit Requirements",
            "summary": "Minimum 144 graded credits plus 12 non-graded core (NC) units: IC 40.5, PL 3-7, PC 46.5-57.5, PE 21-25, OE 15, LA 10, NC 12 units.",
            "parameters": {"minCredits": 144, "nonGradedUnits": 12, "IC": 40.5, "OE": 15, "LA": 10},
            "citation": {"document": "courses_of_study.pdf", "section": "3.1 BTech Program", "page": 15},
            "verified": True,
        },
        {
            "id": "course-levels",
            "category": "eligibility",
            "title": "Course Level Eligibility",
            "summary": "100-400 are UG courses. 500-600 level courses may be opened to 3rd and final year BTech students as electives only. 700-level courses may be opened to final year BTech students as electives only.",
            "parameters": {"500_600_minYear": 3, "700_minYear": 4},
            "citation": {"document": "courses_of_study.pdf", "section": "2.1.2 Course numbering scheme (Table 4)", "page": 10},
            "verified": True,
        },
        {
            "id": "mooc-limit",
            "category": "credits",
            "title": "MOOC / NPTEL Credit Limit",
            "summary": "V-type special topics / NPTEL courses (1-2 credits, >= 1 month) can be taken by BTech students up to a maximum of 6 credits during the entire program.",
            "parameters": {"maxMoocCredits": 6},
            "citation": {"document": "courses_of_study.pdf", "section": "2.1.2 Course numbering scheme (Table 3)", "page": 10},
            "verified": True,
        },
        {
            "id": "prerequisite-rule",
            "category": "prerequisites",
            "title": "Pre-requisite Clearance",
            "summary": "A pre-requisite must be cleared before registering for the dependent course; an F grade does not clear it. Equivalent courses or concurrent registration apply only where explicitly stated.",
            "citation": {"document": "courses_of_study.pdf", "section": "2.1.4 Pre-requisite(s)", "page": 11},
            "verified": True,
        },
        {
            "id": "overlap-limit",
            "category": "overlap",
            "title": "Course Overlap Limit (25%)",
            "summary": "No credit is awarded for a course having more than 25% content overlap with a course already credited.",
            "parameters": {"maxOverlapPercent": 25},
            "citation": {"document": "courses_of_study.pdf", "section": "2.1.5 Overlapping/Equivalent Courses", "page": 11},
            "verified": True,
        },
        {
            "id": "semester-load",
            "category": "load",
            "title": "Semester Credit Load & Overload/Underload",
            "summary": "Nominal load as per curriculum. Overload or underload permitted only from semester 3 onwards (15-21 credits with DUGC permission case by case; semester 8 may go down to 9 credits).",
            "parameters": {"minCredits": 15, "maxCredits": 21, "sem8MinCredits": 9, "allowedFromSem": 3},
            "citation": {"document": "ug_manual.pdf", "section": "Registration / Credit Load", "page": None},
            "verified": ug_manual_present,
            "note": None if ug_manual_present else "Pending verification against ug_manual.pdf once added to data/planner/sources/.",
        },
        {
            "id": "backlog-repeat",
            "category": "backlog",
            "title": "Failed Course Repeat / Replacement",
            "summary": "A failed core (IC/PL/PC) course must be repeated. A failed PE or OE may be replaced by another course in the same category.",
            "citation": {"document": "ug_manual.pdf", "section": "Backlog / Repeat Rules", "page": None},
            "verified": ug_manual_present,
            "note": None if ug_manual_present else "Pending verification against ug_manual.pdf once added to data/planner/sources/.",
        },
        {
            "id": "no-clash",
            "category": "timetable",
            "title": "No Timetable Clash",
            "summary": "Student registration must have zero timetable clashes across lecture, tutorial, and lab slots.",
            "citation": {"document": "ug_manual.pdf", "section": "Course Registration", "page": None},
            "verified": ug_manual_present,
            "note": None if ug_manual_present else "Pending verification against ug_manual.pdf once added to data/planner/sources/.",
        },
        {
            "id": "audit-limit",
            "category": "credits",
            "title": "Audit Credit Limit",
            "summary": "At most 3 audit credits may be taken per semester.",
            "parameters": {"maxAuditCreditsPerSemester": 3},
            "citation": {"document": "ug_manual.pdf", "section": "Audit Courses", "page": None},
            "verified": ug_manual_present,
            "note": None if ug_manual_present else "Pending verification against ug_manual.pdf once added to data/planner/sources/.",
        },
    ]
    for r in rules:
        if r.get("note") is None:
            r.pop("note", None)
    return {"version": "2026-10", "rules": rules}


# ---------------------------------------------------------------------------
# 5. Cross-check with List of Courses V.1.pdf (if present locally)
# ---------------------------------------------------------------------------
def cross_check_list_of_courses(
    courses_data: dict[str, Any],
    curriculum_data: dict[str, Any],
    slots_data: dict[str, Any],
) -> list[str]:
    lines: list[str] = []
    if not LIST_PDF_PATH.exists():
        lines.append("- `data/List of courses V.1.pdf` not found locally; skipped cross-check.")
        return lines

    cos_codes = {c["code"]: c for c in courses_data["courses"]}
    list_rows: list[dict[str, str]] = []

    with pdfplumber.open(LIST_PDF_PATH) as pdf:
        for pg in pdf.pages:
            for tbl in pg.extract_tables():
                for row in tbl:
                    if not row or (row[0] or "").strip().lower() == "course code":
                        continue
                    code_raw = (row[0] or "").replace("\n", " ").strip()
                    if not code_raw:
                        continue
                    list_rows.append({
                        "rawCode": code_raw,
                        "code": normalize_code(code_raw),
                        "name": (row[1] or "").replace("\n", " ").strip(),
                        "ltp": (row[2] or "").replace("\n", " ").strip(),
                        "credits": (row[3] or "").replace("\n", " ").strip(),
                        "discipline": (row[4] or "").replace("\n", " ").strip(),
                        "program": (row[5] or "").replace("\n", " ").strip(),
                        "semester": (row[6] or "").replace("\n", " ").strip(),
                        "category": (row[7] or "").replace("\n", " ").strip(),
                        "lecSlot": (row[8] or "").replace("\n", " ").strip(),
                        "tutSlot": (row[9] or "").replace("\n", " ").strip(),
                        "labSlot": (row[10] or "").replace("\n", " ").strip(),
                    })

    lines.append(f"- Parsed **{len(list_rows)}** rows from local `List of courses V.1.pdf`.")

    # Courses in List but not in Courses of Study
    missing_in_cos = [
        r for r in list_rows
        if r["code"] not in cos_codes and "XX" not in r["code"] and not r["code"].endswith(("799", "895", "899"))
    ]
    lines.append(f"- Courses in List of Courses not found in `courses_of_study.pdf` ({len(missing_in_cos)}):")
    for r in missing_in_cos[:30]:
        lines.append(f"  - `{r['rawCode']}` ({r['name']}, {r['program']} {r['discipline']})")
    if len(missing_in_cos) > 30:
        lines.append(f"  - ... and {len(missing_in_cos) - 30} more")

    # L-T-P differences between List and Courses of Study
    ltp_diffs = []
    for r in list_rows:
        c = cos_codes.get(r["code"])
        if c and c.get("ltp") and r["ltp"] and r["ltp"] not in ("X-X-X", "TBD", "NA"):
            if c["ltp"] != r["ltp"]:
                ltp_diffs.append((r["code"], c["ltp"], r["ltp"]))
    lines.append(f"- L-T-P differences between `courses_of_study.pdf` and `List of courses V.1.pdf` ({len(ltp_diffs)}):")
    for code, cos_ltp, list_ltp in ltp_diffs:
        lines.append(f"  - `{code}`: Courses of Study `{cos_ltp}` vs List `{list_ltp}`")

    # Verify Section 9 clash cases
    by_code = {r["code"]: r for r in list_rows}
    slot_occ = slots_data["slotOccurrences"]

    def expand_token(tok: str) -> list[tuple[str, str]]:
        tok = tok.strip()
        if not tok or tok in ("NA", "TBD", "OWQSU"):
            return []
        m = re.match(r"^([A-Z])(\d*)$", tok)
        if not m:
            return []
        letter, digits = m.group(1), m.group(2)
        occs = slot_occ.get(letter, [])
        if not digits:
            return [(o["day"], o["period"]) for o in occs]
        idxs = {int(d) for d in digits}
        return [(o["day"], o["period"]) for o in occs if o["index"] in idxs]

    def expand_course(code: str) -> list[tuple[str, str]]:
        r = by_code.get(code)
        if not r:
            return []
        pts: list[tuple[str, str]] = []
        for field in (r["lecSlot"], r["tutSlot"], r["labSlot"]):
            for part in re.split(r"[,&]", field):
                pts.extend(expand_token(part))
        return pts

    lines.append("\n### Section 9 Clash Verification against `List of courses V.1.pdf` + `common_time_table.pdf`")
    p_to_time = {p["id"]: p["start"] for p in PERIODS}
    cases = [
        ("CSE Sem 4", ["CSL251", "CSL252", "CSL253", "LAL101"]),
        ("CSE Sem 6", ["CSL351", "CSP352"]),
        ("DSAI Sem 4", ["CSL251", "DSL253"]),
        ("DSAI Sem 6 (CSP352 vs DSL353)", ["CSP352", "DSL353"]),
        ("DSAI Sem 6 (DSL353 vs DSP352)", ["DSL353", "DSP352"]),
        ("MT Sem 6 (MEL334 vs MTP302)", ["MEL334", "MTP302"]),
    ]
    for label, codes in cases:
        seen: dict[tuple[str, str], list[str]] = defaultdict(list)
        for c in codes:
            for dp in set(expand_course(c)):
                seen[dp].append(c)
        clashes = {dp: cs for dp, cs in seen.items() if len(cs) > 1}
        if clashes:
            desc = ", ".join(f"{dp[0]} {dp[1]} ({p_to_time[dp[1]]}): {' & '.join(cs)}" for dp, cs in clashes.items())
            lines.append(f"- **{label}**: CLASH -> {desc}")
        else:
            lines.append(f"- **{label}**: No clash")

    return lines


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    report_notes: list[str] = []

    slots_pdf = SOURCES_DIR / "common_time_table.pdf"
    cos_pdf = SOURCES_DIR / "courses_of_study.pdf"
    ug_pdf = SOURCES_DIR / "ug_manual.pdf"

    slots_data = extract_slots(slots_pdf)
    with open(OUT_DIR / "slots.json", "w", encoding="utf-8") as f:
        json.dump(slots_data, f, indent=2)

    curriculum_data = extract_curriculum(cos_pdf, report_notes)
    with open(OUT_DIR / "curriculum.json", "w", encoding="utf-8") as f:
        json.dump(curriculum_data, f, indent=2)

    courses_data = extract_courses(cos_pdf, report_notes)
    with open(OUT_DIR / "courses.json", "w", encoding="utf-8") as f:
        json.dump(courses_data, f, indent=2)

    rules_data = build_rules(ug_pdf.exists())
    with open(OUT_DIR / "rules.json", "w", encoding="utf-8") as f:
        json.dump(rules_data, f, indent=2)

    manual_prereqs = [c for c in courses_data["courses"] if c["prerequisites"]["status"] == "manual"]
    cross_lines = cross_check_list_of_courses(courses_data, curriculum_data, slots_data)

    report = [
        "# Planner Data Extraction Report",
        "",
        "## Summary",
        f"- **Slots**: {len(slots_data['slotOccurrences'])} slot letters extracted from `common_time_table.pdf`.",
        f"- **Curriculum**: {len(curriculum_data['branches'])} BTech branches extracted from `courses_of_study.pdf` (Oct 2026, 2023 batch onwards).",
        f"- **Courses**: {len(courses_data['courses'])} courses extracted from Course Contents.",
        f"- **Manual prerequisites** (unparseable free text): {len(manual_prereqs)} courses.",
        f"- **Rules**: {len(rules_data['rules'])} rules (`ug_manual.pdf` present: `{ug_pdf.exists()}`).",
        "",
        "## Normalization & Source Ambiguities",
    ]
    report.extend(f"- {n}" for n in report_notes)
    report.append("")
    report.append("## Manual Prerequisites (Flagged for Human Check)")
    for c in manual_prereqs[:40]:
        report.append(f"- `{c['code']}` (p.{c['sourcePage']}): `{c['prerequisites']['raw']}`")
    if len(manual_prereqs) > 40:
        report.append(f"- ... and {len(manual_prereqs) - 40} more")
    report.append("")
    report.append("## Cross-Check with Local `List of courses V.1.pdf`")
    report.extend(cross_lines)

    with open(OUT_DIR / "DATA_REPORT.md", "w", encoding="utf-8") as f:
        f.write("\n".join(report) + "\n")

    print("Extraction complete. Wrote slots.json, curriculum.json, courses.json, rules.json, DATA_REPORT.md")


if __name__ == "__main__":
    main()
