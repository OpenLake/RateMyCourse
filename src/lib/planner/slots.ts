import { SLOTS_DATA } from "./data";
import type {
  CourseComponent,
  ExpandedSchedule,
  OfferedCourse,
  PeriodId,
  TimePoint,
} from "./types";

const PERIOD_MAP = new Map(SLOTS_DATA.periods.map((p) => [p.id, p]));
const LAB_LETTERS = new Set(["N", "O", "P", "Q", "R", "S", "T", "U", "V", "W"]);
const UNSCHEDULED_VALUES = new Set(["", "NA", "N/A", "TBD", "TBA", "-"]);

export interface TokenExpansion {
  points: TimePoint[];
  isUnscheduled: boolean;
  batchLetters?: string[];
  assumptionsUsed: string[];
}

/** Expand a single slot token (e.g. "F", "H1", "V23", "OWQSU", "NA") into concrete periods. */
export function expandSlotToken(
  rawToken: string,
  component: CourseComponent
): TokenExpansion {
  const token = rawToken.trim().toUpperCase();
  if (UNSCHEDULED_VALUES.has(token)) {
    return { points: [], isUnscheduled: true, assumptionsUsed: [] };
  }

  if (token === "OWQSU") {
    return {
      points: [],
      isUnscheduled: false,
      batchLetters: ["O", "W", "Q", "S", "U"],
      assumptionsUsed: [
        "Assumed OWQSU means alternative lab batches (attend one). Confirm your assigned batch with your DUGC.",
      ],
    };
  }

  const m = token.match(/^([A-Z])(\d*)$/);
  if (!m) {
    return { points: [], isUnscheduled: true, assumptionsUsed: [] };
  }

  const [, letter, digits] = m;
  const occs = SLOTS_DATA.slotOccurrences[letter];
  if (!occs || occs.length === 0) {
    return { points: [], isUnscheduled: true, assumptionsUsed: [] };
  }

  const assumptionsUsed: string[] = [];
  if (LAB_LETTERS.has(letter) && digits.length > 0) {
    assumptionsUsed.push(
      `Assumed lab slot ${token} digits select hours inside the 3-hour ${letter} block. Confirm with your DUGC.`
    );
  }

  const selectedIndices = digits
    ? new Set(digits.split("").map((d) => Number(d)))
    : null;

  const points: TimePoint[] = [];
  for (const occ of occs) {
    if (selectedIndices && !selectedIndices.has(occ.index)) continue;
    const pDef = PERIOD_MAP.get(occ.period as PeriodId);
    if (!pDef) continue;
    points.push({
      day: occ.day,
      period: occ.period,
      start: pDef.start,
      end: pDef.end,
      sourceSlot: token,
      component,
    });
  }

  return { points, isUnscheduled: points.length === 0, assumptionsUsed };
}

function splitSlotField(field: string): string[] {
  return field
    .split(/[,&]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Expand all scheduled components (lecture, tutorial, lab) for an offered course. */
export function expandCourseSchedule(
  course: OfferedCourse,
  selectedBatch?: string
): ExpandedSchedule {
  const points: TimePoint[] = [];
  const unscheduledComponents: CourseComponent[] = [];
  const assumptions = new Set<string>();
  let batchOptions: string[] | undefined;

  const fields: Array<[string, CourseComponent]> = [
    [course.lectureSlot, "lecture"],
    [course.tutorialSlot, "tutorial"],
    [course.labSlot, "lab"],
  ];

  for (const [rawField, component] of fields) {
    const tokens = splitSlotField(rawField);
    if (tokens.length === 0) continue;

    let anyUnscheduled = false;
    for (const tok of tokens) {
      const res = expandSlotToken(tok, component);
      res.assumptionsUsed.forEach((a) => assumptions.add(a));

      if (res.batchLetters) {
        batchOptions = res.batchLetters;
        if (selectedBatch && res.batchLetters.includes(selectedBatch)) {
          const batchRes = expandSlotToken(selectedBatch, component);
          points.push(...batchRes.points);
        } else {
          // Leave points empty until a batch is chosen; caller computes non-clashing batches.
          anyUnscheduled = false;
        }
      } else if (res.isUnscheduled) {
        anyUnscheduled = true;
      } else {
        points.push(...res.points);
      }
    }

    if (anyUnscheduled) {
      unscheduledComponents.push(component);
    }
  }

  // Deduplicate identical (day, period, component) points
  const seen = new Set<string>();
  const deduped = points.filter((pt) => {
    const key = `${pt.day}:${pt.period}:${pt.component}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return {
    courseId: course.id,
    code: course.code,
    points: deduped,
    unscheduledComponents,
    batchOptions,
    selectedBatch: batchOptions && selectedBatch ? selectedBatch : undefined,
    assumptionsUsed: Array.from(assumptions),
  };
}
