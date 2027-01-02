import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { parseCourseListPdf } from "../course-list-parser";

const LOCAL_LIST_PDF = path.resolve(process.cwd(), "data/List of courses V.1.pdf");

describe("parseCourseListPdf", () => {
  it.skipIf(!fs.existsSync(LOCAL_LIST_PDF))(
    "parses all 6 pages, 228 rows, and 12 columns from local List of courses V.1.pdf",
    async () => {
      const buf = new Uint8Array(fs.readFileSync(LOCAL_LIST_PDF));
      const res = await parseCourseListPdf(buf);

      expect(res.stats.pageCount).toBe(6);
      expect(res.stats.columnCount).toBe(12);
      expect(res.courses).toHaveLength(228);

      // Duplicate placeholder codes (ECL5XX) must keep unique IDs
      const ecl5xx = res.courses.filter((c) => c.code === "ECL5XX");
      expect(ecl5xx.length).toBeGreaterThanOrEqual(2);
      expect(new Set(ecl5xx.map((c) => c.id)).size).toBe(ecl5xx.length);

      // Normalized code & rawCode preserved
      const mal513 = res.courses.find((c) => c.code === "MAL513");
      expect(mal513).toBeDefined();
      expect(mal513?.lectureSlot).toBe("H");

      // Multi-slot & lab-digit courses
      const csp352 = res.courses.find((c) => c.code === "CSP352");
      expect(csp352?.lectureSlot).toBe("X");
      expect(csp352?.labSlot).toBe("T12 & R23");
    }
  );

  it("rejects/warns on an empty-text PDF without crashing", async () => {
    // Minimal 1-page blank PDF
    const blankPdf = new TextEncoder().encode(
      "%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n" +
        "2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n" +
        "3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>endobj\n" +
        "xref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n" +
        "0000000058 00000 n \n0000000115 00000 n \n" +
        "trailer<< /Size 4 /Root 1 0 R >>\nstartxref\n190\n%%EOF"
    );
    const res = await parseCourseListPdf(blankPdf);
    expect(res.courses).toHaveLength(0);
    expect(res.warnings.some((w) => w.includes("little or no extractable text"))).toBe(true);
  });
});
