import { normalizeCourseCode } from "./data";
import type { OfferedCourse } from "./types";

export interface ParseCoursesResult {
  courses: OfferedCourse[];
  warnings: string[];
  stats: { pageCount: number; rowCount: number; columnCount: number };
}

interface TextCell {
  str: string;
  x: number;
  y: number;
}

type ColumnKey =
  | "code" | "name" | "ltp" | "credits" | "discipline" | "program"
  | "semester" | "category" | "lectureSlot" | "tutorialSlot" | "labSlot" | "instructor";

const HEADERS: Array<[RegExp, ColumnKey]> = [
  [/course\s*code/i, "code"],
  [/course\s*name/i, "name"],
  [/l-?t-?p/i, "ltp"],
  [/credits?/i, "credits"],
  [/discipline/i, "discipline"],
  [/program/i, "program"],
  [/semester/i, "semester"],
  [/course\s*category|category/i, "category"],
  [/slot\s*lecture|lecture\s*\\?\s*venue/i, "lectureSlot"],
  [/tutorial\s*slot/i, "tutorialSlot"],
  [/lab\s*slot/i, "labSlot"],
  [/instructor/i, "instructor"],
];

const emptyRow = (): Record<ColumnKey, string> => ({
  code: "", name: "", ltp: "", credits: "", discipline: "", program: "",
  semester: "", category: "", lectureSlot: "", tutorialSlot: "", labSlot: "", instructor: "",
});

function groupLines(items: TextCell[]): TextCell[][] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: TextCell[][] = [];
  for (const item of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last[0].y - item.y) <= 3) last.push(item);
    else lines.push([item]);
  }
  lines.forEach((ln) => ln.sort((a, b) => a.x - b.x));
  return lines;
}

function detectColumns(headerLines: TextCell[][], warnings: string[], page: number) {
  const clusters: Array<{ x: number; text: string }> = [];
  for (const cell of headerLines.flat().sort((a, b) => a.x - b.x)) {
    const prev = clusters[clusters.length - 1];
    if (prev && Math.abs(cell.x - prev.x) < 28) prev.text = `${prev.text} ${cell.str}`.trim();
    else clusters.push({ x: cell.x, text: cell.str.trim() });
  }
  const cols = clusters.map((c, i) => {
    const key = HEADERS.find(([re]) => re.test(c.text))?.[1] ?? null;
    if (!key) warnings.push(`Page ${page}: unrecognised column "${c.text}".`);
    return {
      key,
      minX: i === 0 ? -Infinity : (clusters[i - 1].x + c.x) / 2,
      maxX: i === clusters.length - 1 ? Infinity : (c.x + clusters[i + 1].x) / 2,
    };
  });
  return cols.some((c) => c.key === "code") ? cols : null;
}

function toOfferedCourse(
  row: Record<ColumnKey, string>,
  pageNum: number,
  rowIdx: number,
  warnings: string[]
): OfferedCourse | null {
  const rawCode = row.code.trim();
  if (!rawCode) {
    const text = Object.values(row).join(" ").trim();
    if (text) warnings.push(`Page ${pageNum}: row without course code ("${text.slice(0, 60)}").`);
    return null;
  }
  const code = normalizeCourseCode(rawCode.split("/")[0]);
  const credTrim = row.credits.trim();
  return {
    id: `row-p${pageNum}-${rowIdx}-${code}`,
    code,
    rawCode,
    name: row.name.trim(),
    ltp: row.ltp.trim(),
    creditsRaw: credTrim,
    credits: /^\d+(?:\.\d+)?$/.test(credTrim) ? Number(credTrim) : null,
    discipline: row.discipline.trim(),
    program: row.program.trim(),
    semester: row.semester.trim(),
    courseCategory: row.category.trim(),
    lectureSlot: row.lectureSlot.trim(),
    tutorialSlot: row.tutorialSlot.trim(),
    labSlot: row.labSlot.trim(),
    instructor: row.instructor.trim(),
  };
}

/** Parse a "List of Courses" PDF buffer using (x, y) table column positions. */
export async function parseCourseListPdf(data: Uint8Array): Promise<ParseCoursesResult> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.js");
  pdfjs.GlobalWorkerOptions.workerSrc = "";

  const doc = await pdfjs.getDocument({
    data, useWorkerFetch: false, isEvalSupported: false, disableFontFace: true,
  }).promise;

  const warnings: string[] = [];
  const courses: OfferedCourse[] = [];
  let columnCount = 0;

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const content = await (await doc.getPage(pageNum)).getTextContent();
    const cells: TextCell[] = content.items
      .filter((it): it is typeof it & { str: string; transform: number[] } => "str" in it && Boolean(it.str.trim()))
      .map((it) => ({ str: it.str.trim(), x: it.transform[4], y: it.transform[5] }));

    if (cells.length < 10 || cells.reduce((s, c) => s + c.str.length, 0) < 40) {
      warnings.push(`Page ${pageNum} has little or no extractable text (skipped).`);
      continue;
    }

    const lines = groupLines(cells);
    const hdrIdx = lines.findIndex(
      (ln) => ln.some((c) => /course/i.test(c.str)) && ln.some((c) => /credit|l-?t-?p|slot/i.test(c.str))
    );
    if (hdrIdx === -1) {
      warnings.push(`Page ${pageNum}: could not locate table header row.`);
      continue;
    }

    const span = lines[hdrIdx + 1]?.some((c) => /venue|slot/i.test(c.str)) &&
      !lines[hdrIdx + 1]?.some((c) => /^[A-Z]{2,4}[\dX]{2,3}/i.test(c.str)) ? 2 : 1;
    const cols = detectColumns(lines.slice(hdrIdx, hdrIdx + span), warnings, pageNum);
    if (!cols) {
      warnings.push(`Page ${pageNum}: required "Course code" column not recognised.`);
      continue;
    }
    columnCount = Math.max(columnCount, cols.length);

    let row: Record<ColumnKey, string> | null = null;
    let rowIdx = 0;
    for (const line of lines.slice(hdrIdx + span)) {
      const startsRow = line.some(
        (c) => c.x >= cols[0].minX && c.x < cols[0].maxX && /^[A-Z]{2,4}\s*[\dX]{2,3}/i.test(c.str)
      );
      if (startsRow) {
        if (row) {
          const parsed = toOfferedCourse(row, pageNum, ++rowIdx, warnings);
          if (parsed) courses.push(parsed);
        }
        row = emptyRow();
      } else if (!row) {
        continue;
      }
      for (const cell of line) {
        const col = cols.find((c) => cell.x >= c.minX && cell.x < c.maxX);
        if (col?.key) row[col.key] = `${row[col.key]} ${cell.str}`.trim();
      }
    }
    if (row) {
      const parsed = toOfferedCourse(row, pageNum, ++rowIdx, warnings);
      if (parsed) courses.push(parsed);
    }
  }

  return { courses, warnings, stats: { pageCount: doc.numPages, rowCount: courses.length, columnCount } };
}
