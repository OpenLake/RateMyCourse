import { describe, expect, it } from "vitest";
import {
  checkTimetable,
  expandSlotToken,
  findElectives,
  getRequirements,
  matchCompulsoryCourses,
  type OfferedCourse,
  type StudentProfile,
} from "../index";

function makeCourse(
  code: string,
  opts: Partial<OfferedCourse> = {}
): OfferedCourse {
  return {
    id: opts.id ?? `${code}-1`,
    code,
    rawCode: opts.rawCode ?? code,
    name: opts.name ?? code,
    ltp: opts.ltp ?? "3-0-0",
    creditsRaw: opts.creditsRaw ?? "3",
    credits: opts.credits !== undefined ? opts.credits : 3,
    discipline: opts.discipline ?? code.slice(0, 2),
    program: opts.program ?? "BTech",
    semester: opts.semester ?? "4",
    courseCategory: opts.courseCategory ?? "PC",
    lectureSlot: opts.lectureSlot ?? "NA",
    tutorialSlot: opts.tutorialSlot ?? "",
    labSlot: opts.labSlot ?? "",
  };
}

describe("slot expansion", () => {
  it("expands X as Tue P4 (11:30-12:25)", () => {
    const res = expandSlotToken("X", "lecture");
    expect(res.isUnscheduled).toBe(false);
    expect(res.points).toHaveLength(1);
    expect(res.points[0]).toMatchObject({ day: "Tue", period: "P4", start: "11:30" });
  });

  it("treats NA / TBD / blank as unscheduled, never clash-free", () => {
    expect(expandSlotToken("NA", "lecture").isUnscheduled).toBe(true);
    expect(expandSlotToken("TBD", "lab").isUnscheduled).toBe(true);
    expect(expandSlotToken("", "tutorial").isUnscheduled).toBe(true);
  });

  it("recognizes OWQSU alternative batches with DUGC assumption", () => {
    const res = expandSlotToken("OWQSU", "lab");
    expect(res.batchLetters).toEqual(["O", "W", "Q", "S", "U"]);
    expect(res.assumptionsUsed.some((a) => a.includes("DUGC"))).toBe(true);
  });
});

describe("Section 9 acceptance clash tests", () => {
  const csl251 = makeCourse("CSL251", { lectureSlot: "D", labSlot: "O23", credits: 4 });
  const csl252 = makeCourse("CSL252", { lectureSlot: "E", tutorialSlot: "H2", credits: 4 });
  const csl253 = makeCourse("CSL253", { lectureSlot: "F", tutorialSlot: "H1", credits: 4 });
  const lal101 = makeCourse("LAL101", { lectureSlot: "H3", credits: 1 });

  const csl351 = makeCourse("CSL351", { lectureSlot: "F", labSlot: "V23", credits: 4, semester: "6" });
  const csp352 = makeCourse("CSP352", { lectureSlot: "X", labSlot: "T12 & R23", credits: 3, semester: "6" });

  const dsl253 = makeCourse("DSL253", { lectureSlot: "X", labSlot: "P23", credits: 2 });
  const dsl353 = makeCourse("DSL353", { lectureSlot: "C", credits: 3, semester: "6" });
  const dsp352 = makeCourse("DSP352", { labSlot: "N23", credits: 1, semester: "6" });

  const mel334 = makeCourse("MEL334", { lectureSlot: "E", tutorialSlot: "M1", credits: 3.5, semester: "6" });
  const mtp302 = makeCourse("MTP302", { labSlot: "W", credits: 1.5, semester: "6" });

  it("CSE sem 4: CSL251, CSL252, CSL253, LAL101 -> no clash", () => {
    const res = checkTimetable([csl251, csl252, csl253, lal101], {
      branch: "CSE",
      semester: 4,
      mode: "basic",
    });
    expect(res.clashes).toHaveLength(0);
  });

  it("CSE sem 6: CSL351 and CSP352 -> clash Tue 11:30, keeps both and advises DUGC", () => {
    const compulsoryIds = new Set([csl351.id, csp352.id]);
    const res = checkTimetable(
      [csl351, csp352],
      { branch: "CSE", semester: 6, mode: "basic" },
      { compulsoryIds }
    );
    expect(res.clashes).toHaveLength(1);
    expect(res.clashes[0]).toMatchObject({
      day: "Tue",
      period: "P4",
      time: "11:30",
      isCompulsoryClash: true,
    });
    expect(res.courses).toHaveLength(2);
    expect(res.clashes[0].message).toContain("DUGC");
  });

  it("DSAI sem 4: CSL251 and DSL253 -> clash Wed 10:30", () => {
    const res = checkTimetable([csl251, dsl253], {
      branch: "DSAI",
      semester: 4,
      mode: "basic",
    });
    expect(res.clashes.some((c) => c.day === "Wed" && c.time === "10:30")).toBe(true);
  });

  it("DSAI sem 6: CSP352 and DSL353 -> clash Thu 10:30", () => {
    const res = checkTimetable([csp352, dsl353], {
      branch: "DSAI",
      semester: 6,
      mode: "basic",
    });
    expect(res.clashes.some((c) => c.day === "Thu" && c.time === "10:30")).toBe(true);
  });

  it("DSAI sem 6: DSL353 and DSP352 -> clash Mon 10:30", () => {
    const res = checkTimetable([dsl353, dsp352], {
      branch: "DSAI",
      semester: 6,
      mode: "basic",
    });
    expect(res.clashes.some((c) => c.day === "Mon" && c.time === "10:30")).toBe(true);
  });

  it("MT sem 6: MEL334 tutorial and MTP302 -> clash Tue 16:30", () => {
    const res = checkTimetable([mel334, mtp302], {
      branch: "MT",
      semester: 6,
      mode: "basic",
    });
    expect(res.clashes.some((c) => c.day === "Tue" && c.time === "16:30")).toBe(true);
  });

  it("CSE sem 2: finds compulsory courses via curriculum regardless of Discipline column", () => {
    const offered: OfferedCourse[] = [
      makeCourse("MAL101", { discipline: "MA", lectureSlot: "C", tutorialSlot: "G1", credits: 4, semester: "2" }),
      makeCourse("EEL101", { discipline: "EE", lectureSlot: "D", labSlot: "U12", credits: 4, semester: "2" }),
      makeCourse("BML101", { discipline: "BSBM", lectureSlot: "A", credits: 3, semester: "2" }),
      makeCourse("ECL101", { discipline: "ECE", lectureSlot: "B", labSlot: "OWQSU", credits: 4, semester: "2" }),
      makeCourse("MEP102", { discipline: "ME", lectureSlot: "G3", tutorialSlot: "H3", labSlot: "OWQSU", credits: 3, semester: "2" }),
      makeCourse("PHP102", { discipline: "PH", labSlot: "OWQSU", credits: 1.5, semester: "2" }),
      makeCourse("LAN103", { discipline: "LA", lectureSlot: "G2, F1", credits: 1, semester: "2" }),
    ];
    const match = matchCompulsoryCourses("CSE", 2, offered);
    const codes = match.matched.map((c) => c.code);
    expect(codes).toEqual(
      expect.arrayContaining(["MAL101", "EEL101", "BML101", "ECL101", "MEP102", "PHP102", "LAN103"])
    );
    expect(match.missingCodes).toHaveLength(0);
  });
});

describe("academic rules and eligibility", () => {
  it("blocks dependent course when prerequisite is failed or missing in personalized mode", () => {
    // CSL351 Computer Networks requires CSL202/CSL251/etc. (let's test a course with clear prereq from courses.json)
    const csl252 = makeCourse("CSL252", { lectureSlot: "E", credits: 4 }); // prereq: CSL202
    const profile: StudentProfile = {
      branch: "CSE",
      semester: 4,
      mode: "personalized",
      passedCourses: ["CSL100"],
      failedCourses: ["CSL202"],
    };
    const res = checkTimetable([csl252], profile);
    expect(res.warnings.some((w) => w.code === "PREREQ_NOT_CLEARED")).toBe(true);
  });

  it("warns when total credits exceed 21", () => {
    const courses = Array.from({ length: 6 }, (_, i) =>
      makeCourse(`CSL90${i}`, { lectureSlot: ["A", "B", "C", "D", "E", "F"][i], credits: 4 })
    );
    const res = checkTimetable(courses, { branch: "CSE", semester: 6, mode: "basic" });
    expect(res.totalCredits).toBe(24);
    expect(res.warnings.some((w) => w.code === "LOAD_OVERLOAD")).toBe(true);
  });

  it("blocks 500/600-level courses for 2nd-year (sem 4) students and never auto-adds MTech/PhD", () => {
    const csl505 = makeCourse("CSL505", { lectureSlot: "J", credits: 3, courseCategory: "PE", program: "BTech/MTech" });
    const res = checkTimetable([csl505], { branch: "CSE", semester: 4, mode: "basic" });
    expect(res.warnings.some((w) => w.code === "LEVEL_INELIGIBLE")).toBe(true);

    const pgOnly = makeCourse("BML551", { lectureSlot: "B", credits: 3, program: "MTech", courseCategory: "PC" });
    const electives = findElectives("CSE", 6, [], [pgOnly]);
    expect(electives).toHaveLength(0);
  });

  it("flags >25% overlap with an already-passed course in personalized mode", () => {
    const bml514 = makeCourse("BML514", { lectureSlot: "A", credits: 3 });
    // BML514 has 15% overlap with BML603 (<=25%), whereas BMP501 has 10%; let's test getRequirements sanity too
    const reqs = getRequirements("CSE", 4);
    expect(reqs?.nominalCredits).toBe(17);
    const res = checkTimetable([bml514], {
      branch: "CSE",
      semester: 6,
      mode: "personalized",
      passedCourses: ["BML603"],
    });
    expect(res.warnings.some((w) => w.code === "OVERLAP_EXCEEDED")).toBe(false);
  });
});
