import {
  getCatalogCourse,
  getRequirements,
  normalizeCourseCode,
  SLOTS_DATA,
} from "./data";
import {
  checkCreditLoad,
  checkLevelAndProgram,
  checkOverlap,
  checkPrerequisites,
} from "./rules";
import { expandCourseSchedule, expandSlotToken } from "./slots";
import type {
  BranchCode,
  Clash,
  ElectiveSuggestion,
  OfferedCourse,
  PeriodId,
  StudentProfile,
  TimetableCheckResult,
  Warning,
} from "./types";

const PERIOD_TIME = new Map(SLOTS_DATA.periods.map((p) => [p.id, p.start]));

const BRANCH_TO_DISCIPLINES: Record<BranchCode, string[]> = {
  CSE: ["CSE"],
  DSAI: ["DSAI", "DS"],
  EE: ["EE"],
  ECE: ["ECE", "EC"],
  MSME: ["MSME", "MM"],
  ME: ["ME"],
  MT: ["MT"],
};

export interface CompulsoryMatchResult {
  matched: OfferedCourse[];
  missingCodes: string[];
  alternativeGroups: Array<{ options: OfferedCourse[]; note: string }>;
  warnings: Warning[];
}

/** Match compulsory curriculum courses against offered courses by code (never by offered.discipline). */
export function matchCompulsoryCourses(
  branch: BranchCode,
  semester: number,
  offered: OfferedCourse[]
): CompulsoryMatchResult {
  const reqs = getRequirements(branch, semester);
  if (!reqs) {
    return { matched: [], missingCodes: [], alternativeGroups: [], warnings: [] };
  }

  const byCode = new Map<string, OfferedCourse[]>();
  for (const c of offered) {
    const code = normalizeCourseCode(c.code);
    byCode.set(code, [...(byCode.get(code) ?? []), c]);
  }

  const matched: OfferedCourse[] = [];
  const missingCodes: string[] = [];
  const alternativeGroups: Array<{ options: OfferedCourse[]; note: string }> = [];
  const warnings: Warning[] = [];

  for (const item of reqs.compulsory) {
    if (item.alternatives && item.alternatives.length > 1) {
      const options = item.alternatives.flatMap((alt) => byCode.get(alt) ?? []);
      if (options.length > 0) {
        // Default to first available option; UI/caller can swap between alternatives (e.g. PHP102 vs CYP102).
        matched.push(options[0]);
        alternativeGroups.push({
          options,
          note: `Choose one of: ${item.alternatives.join(" / ")}`,
        });
      } else {
        missingCodes.push(item.alternatives.join(" / "));
      }
      continue;
    }

    const hits = byCode.get(normalizeCourseCode(item.code)) ?? [];
    if (hits.length === 0) {
      missingCodes.push(item.code);
      continue;
    }

    const chosen = hits[0];
    matched.push(chosen);

    // Flag curriculum vs offered list discrepancies (semester or L-T-P)
    if (chosen.semester && Number(chosen.semester) !== semester) {
      warnings.push({
        code: "SEMESTER_CONFLICT",
        severity: "warning",
        courseCode: chosen.code,
        message: `${chosen.code} is in ${branch} Sem ${semester} curriculum, but the course list marks it Sem ${chosen.semester}.`,
      });
    }
    if (item.ltp && chosen.ltp && item.ltp !== "X-X-X" && chosen.ltp !== "X-X-X" && item.ltp !== chosen.ltp) {
      warnings.push({
        code: "LTP_CONFLICT",
        severity: "info",
        courseCode: chosen.code,
        message: `${chosen.code} L-T-P differs: curriculum ${item.ltp} vs course list ${chosen.ltp}.`,
      });
    }
  }

  return { matched, missingCodes, alternativeGroups, warnings };
}

/** Check timetable clashes, batch options, prerequisites, overlaps, levels, and credit load. */
export function checkTimetable(
  selectedCourses: OfferedCourse[],
  profile: StudentProfile,
  options?: {
    compulsoryIds?: Set<string>;
    selectedBatches?: Record<string, string>;
  }
): TimetableCheckResult {
  const compulsoryIds = options?.compulsoryIds ?? new Set<string>();
  const selectedBatches = options?.selectedBatches ?? {};

  const schedules: TimetableCheckResult["schedules"] = {};
  const warnings: Warning[] = [];
  const assumptionSet = new Set<string>();

  // 1. Expand fixed courses first so we can find non-clashing batches for OWQSU courses
  for (const c of selectedCourses) {
    const exp = expandCourseSchedule(c, selectedBatches[c.id]);
    schedules[c.id] = exp;
    exp.assumptionsUsed.forEach((a) => assumptionSet.add(a));
    if (exp.unscheduledComponents.length > 0) {
      warnings.push({
        code: "UNSCHEDULED_SLOT",
        severity: "info",
        courseCode: c.code,
        message: `${c.code} has unscheduled/TBD ${exp.unscheduledComponents.join(", ")} slot(s); cannot verify clash-free.`,
      });
    }
  }

  // 2. Compute non-clashing batch options for OWQSU courses
  const fixedOccupied = new Set<string>();
  for (const c of selectedCourses) {
    if (!schedules[c.id].batchOptions) {
      for (const pt of schedules[c.id].points) {
        fixedOccupied.add(`${pt.day}:${pt.period}`);
      }
    }
  }

  const batchSelections: Record<string, string[]> = {};
  for (const c of selectedCourses) {
    const exp = schedules[c.id];
    if (!exp.batchOptions) continue;
    const valid = exp.batchOptions.filter((letter) => {
      const pts = expandSlotToken(letter, "lab").points;
      return pts.every((pt) => !fixedOccupied.has(`${pt.day}:${pt.period}`));
    });
    batchSelections[c.id] = valid;
    if (valid.length > 0 && !selectedBatches[c.id]) {
      schedules[c.id] = expandCourseSchedule(c, valid[0]);
    } else if (valid.length === 0) {
      warnings.push({
        code: "NO_FREE_BATCH",
        severity: "error",
        courseCode: c.code,
        message: `${c.code} (OWQSU) has no clash-free lab batch against your other courses.`,
      });
    }
  }

  // 3. Detect clashes across all expanded points
  const slotMap = new Map<
    string,
    Array<{ course: OfferedCourse; component: "lecture" | "tutorial" | "lab"; slot: string }>
  >();

  for (const c of selectedCourses) {
    for (const pt of schedules[c.id].points) {
      const key = `${pt.day}:${pt.period}`;
      const list = slotMap.get(key) ?? [];
      if (!list.some((x) => x.course.id === c.id && x.component === pt.component)) {
        list.push({ course: c, component: pt.component, slot: pt.sourceSlot });
      }
      slotMap.set(key, list);
    }
  }

  const clashes: Clash[] = [];
  for (const [key, entries] of slotMap.entries()) {
    const uniqueCourseIds = new Set(entries.map((e) => e.course.id));
    if (uniqueCourseIds.size < 2) continue;

    const [day, period] = key.split(":") as [Clash["day"], PeriodId];
    const time = PERIOD_TIME.get(period) ?? period;
    const isCompulsoryClash = entries.every((e) => compulsoryIds.has(e.course.id));
    const names = entries.map((e) => `${e.course.code} (${e.component})`).join(" & ");

    clashes.push({
      day,
      period,
      time,
      courses: entries.map((e) => ({
        courseId: e.course.id,
        code: e.course.code,
        name: e.course.name,
        component: e.component,
        slot: e.slot,
      })),
      isCompulsoryClash,
      message: isCompulsoryClash
        ? `Compulsory clash on ${day} ${time}: ${names}. Keep both and contact your DUGC.`
        : `Timetable clash on ${day} ${time}: ${names}.`,
    });
  }

  // 4. Prerequisites, overlaps, level/program, and new-course checks
  const currentCodes = new Set(selectedCourses.map((c) => normalizeCourseCode(c.code)));
  const passed = profile.passedCourses ?? [];
  const prereqSummaries: TimetableCheckResult["prereqSummaries"] = [];

  for (const c of selectedCourses) {
    const cat = getCatalogCourse(c.code);
    if (!cat && !/^(NCN|UGQ|ECT|EE371)/i.test(c.code)) {
      warnings.push({
        code: "NEW_OR_UNKNOWN_COURSE",
        severity: "info",
        courseCode: c.code,
        message: `${c.code} (${c.name}) is not in Courses of Study; clarify if it is a newly introduced course.`,
      });
    }

    const prereq = checkPrerequisites(c.code, profile, currentCodes);
    prereqSummaries.push(prereq);
    if (prereq.status === "blocked") {
      warnings.push({
        code: "PREREQ_NOT_CLEARED",
        severity: "error",
        courseCode: c.code,
        message: `${c.code} requires ${prereq.missing?.join(", ")} (not cleared).`,
      });
    } else if (prereq.status === "manual") {
      warnings.push({
        code: "PREREQ_MANUAL",
        severity: "info",
        courseCode: c.code,
        message: `${c.code} pre-requisite must be checked manually: "${prereq.raw}".`,
      });
    }

    if (profile.mode === "personalized") {
      const ov = checkOverlap(c.code, passed);
      if (ov) warnings.push(ov);
    }

    const lvl = checkLevelAndProgram(c, profile.semester);
    if (lvl) warnings.push(lvl);
  }

  // 5. Credit load & assumption warnings
  const load = checkCreditLoad(selectedCourses, profile.semester, profile);
  warnings.push(...load.warnings);
  for (const a of assumptionSet) {
    warnings.push({ code: "SLOT_ASSUMPTION", severity: "info", message: a });
  }

  return {
    courses: selectedCourses,
    schedules,
    clashes,
    warnings,
    totalCredits: load.totalCredits,
    hasVariableCredits: load.hasVariableCredits,
    batchSelections,
    prereqSummaries,
  };
}

/** Find offered elective courses (PE / OE / LA) that fit free slots and pass basic/personalized checks. */
export function findElectives(
  branch: BranchCode,
  semester: number,
  currentCourses: OfferedCourse[],
  offered: OfferedCourse[],
  profile?: StudentProfile
): ElectiveSuggestion[] {
  const occupied = new Set<string>();
  for (const c of currentCourses) {
    for (const pt of expandCourseSchedule(c).points) {
      occupied.add(`${pt.day}:${pt.period}`);
    }
  }

  const currentIds = new Set(currentCourses.map((c) => c.id));
  const currentCodes = new Set(currentCourses.map((c) => normalizeCourseCode(c.code)));
  const ownDisciplines = new Set(BRANCH_TO_DISCIPLINES[branch]);
  const passed = new Set((profile?.passedCourses ?? []).map(normalizeCourseCode));
  const effectiveProfile: StudentProfile = profile ?? { branch, semester, mode: "basic" };

  const suggestions: ElectiveSuggestion[] = [];

  for (const c of offered) {
    if (currentIds.has(c.id)) continue;
    if (/^(TC|NCN|NAN)$/i.test(c.courseCategory)) continue;

    // Never auto-suggest MTech / MSc / PhD-only courses
    const prog = c.program.toUpperCase();
    if (/\b(MTECH|MSC|PHD)\b/.test(prog) && !/\bBTECH\b/.test(prog)) continue;

    // Skip already passed courses
    if (passed.has(normalizeCourseCode(c.code))) continue;

    const exp = expandCourseSchedule(c);
    const fitsWithoutClash =
      exp.unscheduledComponents.length === 0 &&
      (exp.points.length > 0 || Boolean(exp.batchOptions)) &&
      exp.points.every((pt) => !occupied.has(`${pt.day}:${pt.period}`));

    if (!fitsWithoutClash) continue;

    // Morning 8:30 preference filter
    if (effectiveProfile.preferences?.avoidMorning830) {
      if (exp.points.some((pt) => pt.period === "P1")) continue;
    }

    const lvlWarn = checkLevelAndProgram(c, semester);
    const prereq = checkPrerequisites(c.code, effectiveProfile, currentCodes);
    const ovWarn =
      effectiveProfile.mode === "personalized"
        ? checkOverlap(c.code, effectiveProfile.passedCourses ?? [])
        : null;

    const eligible =
      lvlWarn?.severity !== "error" &&
      prereq.status !== "blocked" &&
      ovWarn?.severity !== "error";

    const reasons: string[] = [];
    if (lvlWarn) reasons.push(lvlWarn.message);
    if (prereq.status === "blocked") reasons.push(`Missing prereq: ${prereq.missing?.join(", ")}`);
    if (ovWarn) reasons.push(ovWarn.message);
    if (!getCatalogCourse(c.code)) reasons.push("Not in Courses of Study (clarify if new course).");

    let suggestedCategory: ElectiveSuggestion["suggestedCategory"] = "OE";
    if (c.courseCategory.toUpperCase() === "LA") {
      suggestedCategory = "LA";
    } else if (ownDisciplines.has(c.discipline.toUpperCase())) {
      suggestedCategory = "PE";
    } else if (c.courseCategory.toUpperCase().includes("PE")) {
      suggestedCategory = "PE/OE";
    }

    suggestions.push({ course: c, suggestedCategory, fitsWithoutClash, eligible, reasons });
  }

  return suggestions;
}
