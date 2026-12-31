#!/usr/bin/env python3
"""Extract slots, BTech curricula, courses, and core rules into data/planner/*.json."""

import json
import re
from collections import defaultdict
from pathlib import Path
import pdfplumber

ROOT = Path(__file__).resolve().parents[2]
SOURCES = ROOT / "data" / "planner" / "sources"
OUT = ROOT / "data" / "planner"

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
DAY_MAP = {"Monday": "Mon", "Tuesday": "Tue", "Wednesday": "Wed", "Thursday": "Thu", "Friday": "Fri"}
ROMAN_SEM = {"I": "1", "II": "2", "III": "3", "IV": "4", "V": "5", "VI": "6", "VII": "7", "VIII": "8"}
BRANCHES = [
    ("CSE", "Computer Science and Engineering", 21, 22),
    ("DSAI", "Data Science and Artificial Intelligence", 23, 24),
    ("EE", "Electrical Engineering", 25, 26),
    ("ECE", "Electronics and Communication Engineering", 27, 28),
    ("MSME", "Materials Science and Metallurgical Engineering", 29, 30),
    ("ME", "Mechanical Engineering", 31, 32),
    ("MT", "Mechatronics Engineering", 33, 34),
]
TYPO_FIXES = {"SL302": "CSL302", "DSP353": "DSL353", "UGP301": "UGQ301"}
CODE_RE = re.compile(r"\b([A-Z]{2,4})\s*(\d{2,3}[A-Z0-9]*)\b")


def norm_code(raw: str) -> str:
    code = re.sub(r"\s+", "", raw.strip().upper())
    return TYPO_FIXES.get(code, code)


def extract_slots() -> dict:
    with pdfplumber.open(SOURCES / "common_time_table.pdf") as pdf:
        tbl = pdf.pages[0].extract_tables()[1]

    grid, occ = {}, defaultdict(list)
    for i in range(2, len(tbl) - 1, 2):
        lab_r, th_r = tbl[i], tbl[i + 1]
        day = DAY_MAP.get((lab_r[0] or "").strip())
        if not day:
            continue
        cols = [4, 7, 10, 13, 16, 19, 22]
        theory = {"P1": (lab_r[1] or "").strip()}
        for pid, c in zip(["P2", "P3", "P4", "P5", "P6", "P7", "P8"], cols):
            theory[pid] = (th_r[c] or "").strip()

        m_lab, a_lab = (lab_r[4] or "").strip(), (lab_r[16] or "").strip()
        grid[day] = {
            "theory": theory,
            "morningLab": {"slot": m_lab, "periods": ["P2", "P3", "P4"]},
            "afternoonLab": {"slot": a_lab, "periods": ["P6", "P7", "P8"]},
        }

    for day in DAYS:
        for pid in ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"]:
            s = grid[day]["theory"][pid]
            if s:
                occ[s].append({"day": day, "period": pid, "index": len(occ[s]) + 1})
        for k in ("morningLab", "afternoonLab"):
            s = grid[day][k]["slot"]
            if s:
                for idx, pid in enumerate(grid[day][k]["periods"], 1):
                    occ[s].append({"day": day, "period": pid, "index": idx})

    return {
        "version": "2026-10",
        "source": {"document": "common_time_table.pdf", "page": 1},
        "periods": PERIODS,
        "days": DAYS,
        "grid": grid,
        "slotOccurrences": dict(sorted(occ.items())),
        "assumptions": [
            "Lab-slot digits (e.g. O12, V23) select hours inside the 3-hour lab block. Confirm with DUGC.",
            "OWQSU indicates alternative lab batches (attend one). Confirm assigned batch with DUGC.",
            "X is a single 1-hour slot on Tue P4 (11:30-12:25) shown in the timetable grid.",
        ],
    }


def parse_ltp(s: str) -> tuple[str, float | None]:
    parts = re.split(r"[-–]", s.strip())
    if len(parts) != 4:
        return ("X-X-X", 0) if s.strip() in ("", "-") else (s.strip(), None)
    try:
        v = float(parts[3])
        return ("-".join(parts[:3]), int(v) if v.is_integer() else v)
    except ValueError:
        return ("-".join(parts[:3]), None)


def extract_curriculum(notes: list[str]) -> dict:
    branches = {}
    with pdfplumber.open(SOURCES / "courses_of_study.pdf") as pdf:
        for code, name, odd_pg, even_pg in BRANCHES:
            odd_flat = re.sub(r"\s+", " ", pdf.pages[odd_pg - 1].extract_text() or "")
            reqs = {}
            for k in ("IC", "PL", "PC", "PE", "OE", "LA", "NC"):
                m = re.search(rf"\({k}\)\s*courses\s+([\d.]+)", odd_flat, re.I)
                v = float(m.group(1)) if m else 0
                reqs[k] = int(v) if isinstance(v, float) and v.is_integer() else v

            cat_map, cur_cat = {}, None
            for ln in (pdf.pages[odd_pg - 1].extract_text() or "").splitlines():
                if re.search(r"Institute core \(IC\)", ln, re.I) and "Minimum" not in ln:
                    cur_cat = "IC"
                elif re.search(r"Program linked \(PL\)", ln, re.I):
                    cur_cat = "PL"
                elif re.search(r"Program core \(PC\)", ln, re.I):
                    cur_cat = "PC"
                elif cur_cat:
                    for m in re.finditer(r"\b([A-Z]{2,4}\s*\d{3})\b", ln):
                        cat_map[norm_code(m.group(1))] = cur_cat

            tbl = pdf.pages[even_pg - 1].extract_tables()[0]
            sems, i = {}, 1
            while i < len(tbl):
                r0 = tbl[i]
                sem = ROMAN_SEM.get((r0[0] or "").strip())
                if not sem:
                    i += 1
                    continue
                r1 = tbl[i + 1] if i + 1 < len(tbl) else []
                r2 = tbl[i + 2] if i + 2 < len(tbl) else []
                i += 3

                nom = 0
                for r in (r0, r1, r2):
                    if r and r[-1] and re.fullmatch(r"[\d.]+", str(r[-1]).strip()):
                        v = float(str(r[-1]).strip())
                        nom = int(v) if v.is_integer() else v
                        break

                comp, elec = [], []
                for col in range(1, len(r0) - 1):
                    raw_c = (r0[col] or "").replace("\n", " ").strip()
                    raw_n = (r1[col] or "").replace("\n", " ").strip() if col < len(r1) else ""
                    raw_l = (r2[col] or "").replace("\n", " ").strip() if col < len(r2) else ""
                    if not raw_c and not raw_n:
                        continue
                    ltp, cred = parse_ltp(raw_l)
                    uc, un = raw_c.upper(), raw_n.upper()

                    if "XXX" in uc or uc in ("PE", "OE", "PE/OE", "PE OE", "LA", "LA COURSES") or (not raw_c and any(x in un for x in ("LA COURSE", "PE", "OE"))):
                        creds = [int(float(x)) if float(x).is_integer() else float(x) for x in re.findall(r"[Xx\d]+-[Xx\d]+-[Xx\d]+-([\d.]+)", raw_l)]
                        if len(creds) > 1 and "PE" in (uc + un) and "OE" in (uc + un):
                            elec.extend([{"category": "PE", "credits": creds[0]}, {"category": "OE", "credits": creds[1]}])
                        else:
                            cat = "LA" if "LA" in (uc + un) else ("PE/OE" if "PE/OE" in (uc + un) else ("OE" if "OE" in (uc + un) else "PE"))
                            elec.append({"category": cat, "credits": cred or 0, **({"placeholderCode": raw_c} if "XXX" in uc else {})})
                        continue

                    if "/" in raw_c:
                        alts = [norm_code(p) for p in raw_c.split("/")]
                        comp.append({"code": alts[0], "rawCode": raw_c, "name": raw_n, "ltp": ltp, "credits": cred, "category": cat_map.get(alts[0], "PC"), "alternatives": alts})
                        continue

                    c_norm = norm_code(raw_c)
                    if c_norm != re.sub(r"\s+", "", raw_c.upper()):
                        notes.append(f"Curriculum {code} Sem {sem} (p.{even_pg}): `{raw_c}` -> `{c_norm}`")
                    cat = "NC" if c_norm.startswith(("NCN", "LAN102", "LAN103")) else ("IC" if c_norm in ("LAL100", "LAL101") else ("LA" if c_norm.startswith("LAL") else cat_map.get(c_norm, "PC")))
                    item = {"code": c_norm, "name": raw_n, "ltp": ltp, "credits": cred, "category": cat}
                    if c_norm == "CSQ401" and code == "CSE" and sem == "7":
                        item["note"] = "Internship students complete CSQ401 in 8th Sem."
                    comp.append(item)

                sems[sem] = {"nominalCredits": nom, "compulsory": comp, "electives": elec}

            branches[code] = {
                "code": code, "name": name, "minCredits": 144, "nonGradedUnits": 12,
                "sourcePages": [odd_pg, even_pg], "categoryRequirements": reqs, "semesters": sems,
            }

    return {"version": "2026-10", "source": {"document": "courses_of_study.pdf", "applicableFromBatch": "2023 onwards"}, "branches": branches}


def parse_prereq(raw: str) -> dict:
    s = raw.strip().rstrip(".")
    if not s or s.lower() in ("none", "na", "n/a", "nil", "nill", "no"):
        return {"raw": raw, "status": "none", "parsed": None}
    if re.search(r"instructor'?s?\s+consent|consent\s+of\s+(the\s+)?instructor", s, re.I):
        return {"raw": raw, "status": "parsed", "parsed": {"type": "CONSENT", "text": s}}
    if not CODE_RE.findall(s):
        return {"raw": raw, "status": "manual", "parsed": None}

    conc = bool(re.search(r"concurrently", s, re.I))
    cleaned = re.sub(r"\(?\s*or\s+(any\s+)?equivalent(\s+course)?[^,;)]*\)?|(can|may)\s+be\s+taken\s+concurrently", "", s, flags=re.I)
    cleaned = cleaned.replace("(", " ").replace(")", " ")
    leftover = re.sub(r"[,;/&\s]+", "", re.sub(r"\b(and|or|with|consent|instructor)\b", "", CODE_RE.sub("", cleaned), flags=re.I))
    if leftover:
        return {"raw": raw, "status": "manual", "parsed": None}

    and_nodes = []
    for part in re.split(r"\s*,\s*|\s+\band\b\s+", cleaned, flags=re.I):
        or_nodes = [{"type": "COURSE", "code": norm_code(m.group(1) + m.group(2)), "concurrentAllowed": conc}
                    for op in re.split(r"\s+\bor\b\s+|\s*/\s*", part.strip(), flags=re.I) if (m := CODE_RE.search(op))]
        if len(or_nodes) == 1:
            and_nodes.append(or_nodes[0])
        elif len(or_nodes) > 1:
            and_nodes.append({"type": "OR", "children": or_nodes})

    if not and_nodes:
        return {"raw": raw, "status": "manual", "parsed": None}
    return {"raw": raw, "status": "parsed", "parsed": and_nodes[0] if len(and_nodes) == 1 else {"type": "AND", "children": and_nodes}}


def parse_overlaps(raw: str) -> list[dict]:
    s = raw.strip().rstrip(".")
    if not s or s.lower() in ("none", "na", "n/a", "nil", "no"):
        return []
    out = []
    for part in re.split(r"[,;]+", s):
        if m := CODE_RE.search(part):
            pct_m = re.search(r"(\d+(?:\.\d+)?)\s*%", part)
            pct = float(pct_m.group(1)) if pct_m else None
            out.append({"code": norm_code(m.group(1) + m.group(2)), "percentage": int(pct) if pct and pct.is_integer() else pct, "raw": part.strip()})
    return out


def extract_courses(notes: list[str]) -> dict:
    lines = []
    with pdfplumber.open(SOURCES / "courses_of_study.pdf") as pdf:
        for pg in range(61, len(pdf.pages) + 1):
            for ln in (pdf.pages[pg - 1].extract_text() or "").splitlines():
                lines.append((pg, ln.strip()))

    courses = []
    for i, (pg, ln) in enumerate(lines):
        if not ln.startswith("Prerequisite(s):"):
            continue
        cred_idx = next((i - b for b in range(1, 4) if i - b >= 0 and re.search(r"Credits?\s*\(", lines[i - b][1], re.I)), None)
        if cred_idx is None:
            notes.append(f"Course Contents p.{pg}: missing Credits line before `{ln}`")
            continue

        hdr = lines[cred_idx - 1][1]
        if not re.match(r"^[A-Z]{2,4}\s*\d{2,3}", hdr) and cred_idx >= 2:
            hdr = lines[cred_idx - 2][1] + " " + hdr
        m_hdr = re.match(r"^([A-Z]{2,4}\s*\d{2,3}[A-Z0-9]*)\s+(.+)$", hdr)
        if not m_hdr:
            notes.append(f"Course Contents p.{pg}: unparsed header `{hdr}`")
            continue

        code = norm_code(m_hdr.group(1))
        m_cred = re.search(r"([\d.]+)\s*Credits?\s*\(([^)]+)\)", lines[cred_idx][1], re.I)
        cred = float(m_cred.group(1)) if m_cred else None
        m_parts = re.match(r"^([A-Z]{2,4})([A-Z]?)(\d{3})", code)
        ov_raw = lines[i + 1][1][13:].strip() if i + 1 < len(lines) and lines[i + 1][1].startswith("Overlap with:") else ""

        courses.append({
            "code": code, "rawCode": m_hdr.group(1).strip(), "title": m_hdr.group(2).strip(),
            "discipline": m_parts.group(1) if m_parts else code[:2],
            "level": int(m_parts.group(3)[0]) * 100 if m_parts else None,
            "typeLetter": m_parts.group(2) or None if m_parts else None,
            "credits": int(cred) if cred and cred.is_integer() else cred,
            "ltp": m_cred.group(2).strip() if m_cred else None,
            "prerequisites": parse_prereq(ln[16:].strip()),
            "overlaps": parse_overlaps(ov_raw),
            "sourcePage": pg,
        })

    return {"version": "2026-10", "source": {"document": "courses_of_study.pdf"}, "courses": courses}


def core_rules(ug_present: bool) -> dict:
    return {
        "version": "2026-10",
        "rules": [
            {"id": "btech-min-credits", "category": "graduation", "title": "Minimum BTech Credits", "summary": "144 graded credits + 12 non-graded units (IC 40.5, OE 15, LA 10).", "parameters": {"minCredits": 144, "nonGradedUnits": 12}, "citation": {"document": "courses_of_study.pdf", "section": "3.1", "page": 15}, "verified": True},
            {"id": "course-levels", "category": "eligibility", "title": "Course Level Eligibility", "summary": "500/600-level open to 3rd/4th year BTech as electives; 700-level to final year only.", "parameters": {"500_600_minYear": 3, "700_minYear": 4}, "citation": {"document": "courses_of_study.pdf", "section": "2.1.2 Table 4", "page": 10}, "verified": True},
            {"id": "overlap-limit", "category": "overlap", "title": "25% Overlap Limit", "summary": "No credit if >25% overlap with an already-credited course.", "parameters": {"maxOverlapPercent": 25}, "citation": {"document": "courses_of_study.pdf", "section": "2.1.5", "page": 11}, "verified": True},
            {"id": "semester-load", "category": "load", "title": "Semester Credit Load", "summary": "15-21 credits from Sem 3 with DUGC approval (Sem 8 min 9).", "parameters": {"minCredits": 15, "maxCredits": 21, "sem8MinCredits": 9, "allowedFromSem": 3}, "citation": {"document": "ug_manual.pdf", "section": "Credit Load", "page": None}, "verified": ug_present},
            {"id": "mooc-audit-limits", "category": "credits", "title": "MOOC & Audit Limits", "summary": "Max 6 MOOC credits over programme; max 3 audit credits per semester.", "parameters": {"maxMoocCredits": 6, "maxAuditCreditsPerSemester": 3}, "citation": {"document": "courses_of_study.pdf", "section": "2.1.2 Table 3", "page": 10}, "verified": True},
        ],
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    notes: list[str] = []

    slots = extract_slots()
    curriculum = extract_curriculum(notes)
    courses = extract_courses(notes)
    rules = core_rules((SOURCES / "ug_manual.pdf").exists())

    for name, data in [("slots.json", slots), ("curriculum.json", curriculum), ("courses.json", courses), ("rules.json", rules)]:
        (OUT / name).write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")

    manual = [c for c in courses["courses"] if c["prerequisites"]["status"] == "manual"]
    report = [
        "# Planner Data Report",
        f"- Slots: {len(slots['slotOccurrences'])} | Branches: {len(curriculum['branches'])} | Courses: {len(courses['courses'])} | Manual prereqs: {len(manual)}",
        "",
        "## Normalization Notes",
        *(f"- {n}" for n in notes),
        "",
        "## Manual Prerequisites",
        *(f"- `{c['code']}` (p.{c['sourcePage']}): `{c['prerequisites']['raw']}`" for c in manual),
    ]
    (OUT / "DATA_REPORT.md").write_text("\n".join(report) + "\n", encoding="utf-8")
    print(f"Extracted slots, curriculum, courses ({len(courses['courses'])}), rules ({len(rules['rules'])}).")


if __name__ == "__main__":
    main()
