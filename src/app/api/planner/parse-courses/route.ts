import { NextRequest, NextResponse } from "next/server";
import { parseCourseListPdf } from "@/lib/planner/course-list-parser";
import { checkRateLimit, getClientIp } from "@/lib/planner/rate-limit";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`parse-courses:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many uploads. Please wait a minute and try again." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data upload." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing PDF file field." }, { status: 400 });
  }

  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "PDF file must be between 1 byte and 5 MB." },
      { status: 400 }
    );
  }

  if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    return NextResponse.json({ error: "Only PDF files are supported." }, { status: 400 });
  }

  const buffer = new Uint8Array(await file.arrayBuffer());
  const header = String.fromCharCode(...buffer.slice(0, 5));
  if (header !== "%PDF-") {
    return NextResponse.json({ error: "Invalid PDF file signature." }, { status: 400 });
  }

  try {
    const result = await parseCourseListPdf(buffer);
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to parse PDF.";
    return NextResponse.json({ error: msg }, { status: 422 });
  }
}
