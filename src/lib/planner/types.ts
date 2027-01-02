export type BranchCode = "CSE" | "DSAI" | "EE" | "ECE" | "MSME" | "ME" | "MT";
export type Day = "Mon" | "Tue" | "Wed" | "Thu" | "Fri";
export type PeriodId = "P1" | "P2" | "P3" | "P4" | "P5" | "P6" | "P7" | "P8";
export type CourseComponent = "lecture" | "tutorial" | "lab";
export type PlannerMode = "basic" | "personalized";

export interface PeriodDef {
  id: PeriodId;
  start: string;
  end: string;
  minutes: number;
}

export interface TimePoint {
  day: Day;
  period: PeriodId;
  start: string;
  end: string;
  sourceSlot: string;
  component: CourseComponent;
}

export interface OfferedCourse {
  id: string; // Unique row id (not code alone, since ECL5XX / LALXXX repeat)
  code: string; // Normalized primary code
  rawCode: string;
  name: string;
  ltp: string;
  creditsRaw: string;
  credits: number | null;
  discipline: string;
  program: string;
  semester: string;
  courseCategory: string;
  lectureSlot: string;
  tutorialSlot: string;
  labSlot: string;
  instructor?: string;
}

export type PrereqAst =
  | { type: "COURSE"; code: string; concurrentAllowed?: boolean }
  | { type: "AND"; children: PrereqAst[] }
  | { type: "OR"; children: PrereqAst[] }
  | { type: "CONSENT"; text: string };

export interface CatalogCourse {
  code: string;
  rawCode: string;
  title: string;
  discipline: string;
  level: number | null;
  typeLetter: string | null;
  credits: number | null;
  ltp: string | null;
  prerequisites: {
    raw: string;
    status: "none" | "parsed" | "manual";
    parsed: PrereqAst | null;
  };
  overlaps: Array<{ code: string; percentage: number | null; raw: string }>;
  sourcePage: number;
}

export interface StudentProfile {
  branch: BranchCode;
  semester: number;
  mode: PlannerMode;
  passedCourses?: string[];
  failedCourses?: string[];
  completedCredits?: number;
  creditsByCategory?: Partial<Record<"IC" | "PL" | "PC" | "PE" | "OE" | "LA" | "NC", number>>;
  auditCreditsThisSem?: number;
  moocCreditsCompleted?: number;
  preferences?: {
    avoidMorning830?: boolean;
    interests?: string[];
  };
}

export interface ExpandedSchedule {
  courseId: string;
  code: string;
  points: TimePoint[];
  unscheduledComponents: CourseComponent[];
  batchOptions?: string[];
  selectedBatch?: string;
  assumptionsUsed: string[];
}

export interface Clash {
  day: Day;
  period: PeriodId;
  time: string;
  courses: Array<{
    courseId: string;
    code: string;
    name: string;
    component: CourseComponent;
    slot: string;
  }>;
  isCompulsoryClash: boolean;
  message: string;
}

export interface Warning {
  code: string;
  severity: "info" | "warning" | "error";
  courseCode?: string;
  message: string;
  citation?: string;
}

export interface TimetableCheckResult {
  courses: OfferedCourse[];
  schedules: Record<string, ExpandedSchedule>;
  clashes: Clash[];
  warnings: Warning[];
  totalCredits: number;
  hasVariableCredits: boolean;
  batchSelections: Record<string, string[]>; // courseId -> non-clashing batches
  prereqSummaries: Array<{
    code: string;
    raw: string;
    status: "none" | "cleared" | "blocked" | "manual" | "assumed_cleared";
    missing?: string[];
  }>;
}

export interface ElectiveSuggestion {
  course: OfferedCourse;
  suggestedCategory: "PE" | "OE" | "LA" | "PE/OE" | "CHECK";
  fitsWithoutClash: boolean;
  eligible: boolean;
  reasons: string[];
}
