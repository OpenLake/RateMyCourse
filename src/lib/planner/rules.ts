import { getCatalogCourse, normalizeCourseCode } from "./data";
import type { OfferedCourse, PrereqAst, StudentProfile, Warning } from "./types";

function evalAst(
  node: PrereqAst,
  passed: Set<string>,
  current: Set<string>,
  failed: Set<string>
): { ok: boolean; missing: string[] } {
  if (node.type === "CONSENT") {
    return { ok: false, missing: ["Instructor's consent"] };
  }
  if (node.type === "COURSE") {
    const code = normalizeCourseCode(node.code);
    if (passed.has(code) && !failed.has(code)) return { ok: true, missing: [] };
    if (node.concurrentAllowed && current.has(code)) return { ok: true, missing: [] };
    return { ok: false, missing: [code] };
  }
  if (node.type === "AND") {
    const missing: string[] = [];
    for (const child of node.children) {
      const res = evalAst(child, passed, current, failed);
      if (!res.ok) missing.push(...res.missing);
    }
    return { ok: missing.length === 0, missing };
  }
  // OR
  const branchMissing: string[] = [];
  for (const child of node.children) {
    const res = evalAst(child, passed, current, failed);
    if (res.ok) return { ok: true, missing: [] };
    branchMissing.push(res.missing.join(" & "));
  }
  return { ok: false, missing: [`(${branchMissing.join(" OR ")})`] };
}

export function checkPrerequisites(
  courseCode: string,
  profile: StudentProfile,
  currentCodes: Set<string>
): {
  code: string;
  raw: string;
  status: "none" | "cleared" | "blocked" | "manual" | "assumed_cleared";
  missing?: string[];
} {
  const cat = getCatalogCourse(courseCode);
  if (!cat || cat.prerequisites.status === "none") {
    return { code: courseCode, raw: cat?.prerequisites.raw ?? "None", status: "none" };
  }
  if (cat.prerequisites.status === "manual" || !cat.prerequisites.parsed) {
    return { code: courseCode, raw: cat.prerequisites.raw, status: "manual" };
  }
  if (profile.mode === "basic") {
    return { code: courseCode, raw: cat.prerequisites.raw, status: "assumed_cleared" };
  }

  const passed = new Set((profile.passedCourses ?? []).map(normalizeCourseCode));
  const failed = new Set((profile.failedCourses ?? []).map(normalizeCourseCode));
  const res = evalAst(cat.prerequisites.parsed, passed, currentCodes, failed);
  return res.ok
    ? { code: courseCode, raw: cat.prerequisites.raw, status: "cleared" }
    : { code: courseCode, raw: cat.prerequisites.raw, status: "blocked", missing: res.missing };
}

export function checkOverlap(courseCode: string, passedCourses: string[]): Warning | null {
  const cat = getCatalogCourse(courseCode);
  if (!cat || cat.overlaps.length === 0) return null;
  const passed = new Set(passedCourses.map(normalizeCourseCode));

  for (const ov of cat.overlaps) {
    if (!passed.has(ov.code)) continue;
    if (ov.percentage !== null && ov.percentage > 25) {
      return {
        code: "OVERLAP_EXCEEDED",
        severity: "error",
        courseCode,
        message: `${courseCode} has ${ov.percentage}% overlap with already-credited ${ov.code} (>25% limit; no credit awarded).`,
        citation: "Courses of Study §2.1.5 (p.11)",
      };
    }
    if (ov.percentage === null) {
      return {
        code: "OVERLAP_CHECK",
        severity: "warning",
        courseCode,
        message: `${courseCode} lists overlap with ${ov.code} ("${ov.raw}"); verify <=25%.`,
        citation: "Courses of Study §2.1.5 (p.11)",
      };
    }
  }
  return null;
}

export function checkLevelAndProgram(course: OfferedCourse, semester: number): Warning | null {
  const prog = course.program.toUpperCase();
  if (/\b(MTECH|MSC|PHD)\b/.test(prog) && !/\bBTECH\b/.test(prog)) {
    return {
      code: "PG_COURSE_PERMISSION",
      severity: "warning",
      courseCode: course.code,
      message: `${course.code} is listed for ${course.program}; needs permission/check before adding.`,
    };
  }

  const year = Math.ceil(semester / 2);
  const m = course.code.match(/^[A-Z]{2,4}(\d{3})/);
  const level = m ? Math.floor(Number(m[1]) / 100) * 100 : null;
  if (!level) return null;

  if ((level === 500 || level === 600) && year < 3) {
    return {
      code: "LEVEL_INELIGIBLE",
      severity: "error",
      courseCode: course.code,
      message: `${course.code} (${level}-level) is open only to 3rd and 4th year BTech students as an elective.`,
      citation: "Courses of Study §2.1.2 Table 4 (p.10)",
    };
  }
  if (level === 700 && year < 4) {
    return {
      code: "LEVEL_INELIGIBLE",
      severity: "error",
      courseCode: course.code,
      message: `${course.code} (700-level) is open only to final-year (4th year) BTech students as an elective.`,
      citation: "Courses of Study §2.1.2 Table 4 (p.10)",
    };
  }
  return null;
}

export function checkCreditLoad(
  courses: OfferedCourse[],
  semester: number,
  profile?: StudentProfile
): { totalCredits: number; hasVariableCredits: boolean; warnings: Warning[] } {
  let totalCredits = 0;
  let hasVariableCredits = false;
  const warnings: Warning[] = [];

  for (const c of courses) {
    if (c.credits !== null && !Number.isNaN(c.credits)) {
      totalCredits += c.credits;
    } else if (c.creditsRaw && !/^(0|NA|-)$/i.test(c.creditsRaw.trim())) {
      hasVariableCredits = true;
      warnings.push({
        code: "VARIABLE_CREDITS",
        severity: "info",
        courseCode: c.code,
        message: `${c.code} has variable/non-numeric credits ("${c.creditsRaw}").`,
      });
    }
  }

  const minCredits = semester === 8 ? 9 : 15;
  if (totalCredits > 21) {
    warnings.push({
      code: semester < 3 ? "LOAD_OVERLOAD_SEM12" : "LOAD_OVERLOAD",
      severity: "warning",
      message:
        semester < 3
          ? `Total ${totalCredits} credits exceeds 21; overload/underload is only permitted from Semester 3 onwards.`
          : `Total ${totalCredits} credits exceeds the 21-credit limit; requires DUGC/IUGC approval.`,
      citation: "UG Manual (Credit Load)",
    });
  } else if (semester >= 3 && totalCredits > 0 && totalCredits < minCredits) {
    warnings.push({
      code: "LOAD_UNDERLOAD",
      severity: "warning",
      message: `Total ${totalCredits} credits is below the ${minCredits}-credit minimum for Semester ${semester}; requires DUGC approval.`,
      citation: "UG Manual (Credit Load)",
    });
  }

  if ((profile?.auditCreditsThisSem ?? 0) > 3) {
    warnings.push({
      code: "AUDIT_LIMIT",
      severity: "warning",
      message: `Audit credits (${profile?.auditCreditsThisSem}) exceed the 3 credits/semester limit.`,
    });
  }

  const moocThisSem = courses
    .filter((c) => /^[A-Z]{2}V\d{3}/.test(c.code))
    .reduce((sum, c) => sum + (c.credits ?? 0), 0);
  if ((profile?.moocCreditsCompleted ?? 0) + moocThisSem > 6) {
    warnings.push({
      code: "MOOC_LIMIT",
      severity: "warning",
      message: `Total MOOC/NPTEL credits exceed the 6-credit programme limit.`,
      citation: "Courses of Study §2.1.2 Table 3 (p.10)",
    });
  }

  return { totalCredits, hasVariableCredits, warnings };
}
