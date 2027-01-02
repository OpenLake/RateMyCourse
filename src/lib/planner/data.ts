import slotsJson from "../../../data/planner/slots.json";
import curriculumJson from "../../../data/planner/curriculum.json";
import coursesJson from "../../../data/planner/courses.json";
import rulesJson from "../../../data/planner/rules.json";
import type { BranchCode, CatalogCourse, Day, PeriodDef, PeriodId } from "./types";

export interface SlotsData {
  version: string;
  periods: PeriodDef[];
  days: Day[];
  slotOccurrences: Record<string, Array<{ day: Day; period: PeriodId; index: number }>>;
  assumptions: string[];
}

export interface CurriculumItem {
  code: string;
  rawCode?: string;
  name: string;
  ltp: string;
  credits: number | null;
  category: "IC" | "PL" | "PC" | "NC" | "LA";
  alternatives?: string[];
  note?: string;
}

export interface CurriculumElective {
  category: "PE" | "OE" | "LA" | "PE/OE";
  credits: number;
  placeholderCode?: string;
}

export interface BranchCurriculum {
  code: BranchCode;
  name: string;
  minCredits: number;
  nonGradedUnits: number;
  categoryRequirements: Record<string, number>;
  semesters: Record<
    string,
    { nominalCredits: number; compulsory: CurriculumItem[]; electives: CurriculumElective[] }
  >;
}

export const SLOTS_DATA = slotsJson as SlotsData;
export const CURRICULUM_DATA = curriculumJson as {
  version: string;
  branches: Record<BranchCode, BranchCurriculum>;
};
export const CATALOG_COURSES = (coursesJson as { courses: CatalogCourse[] }).courses;
export const RULES_DATA = rulesJson as {
  version: string;
  rules: Array<{
    id: string;
    category: string;
    title: string;
    summary: string;
    parameters?: Record<string, number | undefined>;
    citation: { document: string; section: string; page: number | null };
    verified: boolean;
  }>;
};

const CATALOG_BY_CODE = new Map<string, CatalogCourse>(
  CATALOG_COURSES.map((c) => [c.code, c])
);

const TYPO_FIXES: Record<string, string> = {
  SL302: "CSL302",
  DSP353: "DSL353",
  UGP301: "UGQ301",
};

export function normalizeCourseCode(raw: string): string {
  const cleaned = raw.replace(/\s+/g, "").toUpperCase();
  return TYPO_FIXES[cleaned] ?? cleaned;
}

export function getCatalogCourse(code: string): CatalogCourse | undefined {
  return CATALOG_BY_CODE.get(normalizeCourseCode(code));
}

export function getRequirements(branch: BranchCode, semester: number) {
  const branchData = CURRICULUM_DATA.branches[branch];
  if (!branchData) return null;
  const semData = branchData.semesters[String(semester)];
  if (!semData) return null;
  return {
    branch: branchData.code,
    branchName: branchData.name,
    semester,
    nominalCredits: semData.nominalCredits,
    compulsory: semData.compulsory,
    electives: semData.electives,
    categoryRequirements: branchData.categoryRequirements,
  };
}
