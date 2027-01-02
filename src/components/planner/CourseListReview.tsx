"use client";

import { useState } from "react";
import { AlertTriangle, Check, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type { OfferedCourse } from "@/lib/planner/types";

interface CourseListReviewProps {
  courses: OfferedCourse[];
  warnings: string[];
  onConfirm: (courses: OfferedCourse[]) => void;
}

const COLUMNS: Array<{ key: keyof OfferedCourse; label: string; width: string; mono?: boolean }> = [
  { key: "code", label: "Code", width: "w-24", mono: true },
  { key: "name", label: "Name", width: "min-w-[160px]" },
  { key: "creditsRaw", label: "Credits", width: "w-14" },
  { key: "discipline", label: "Disc", width: "w-16" },
  { key: "semester", label: "Sem", width: "w-12" },
  { key: "courseCategory", label: "Cat", width: "w-14" },
  { key: "lectureSlot", label: "Lec", width: "w-16", mono: true },
  { key: "tutorialSlot", label: "Tut", width: "w-16", mono: true },
  { key: "labSlot", label: "Lab", width: "w-20", mono: true },
];

export default function CourseListReview({ courses: initialCourses, warnings, onConfirm }: CourseListReviewProps) {
  const [rows, setRows] = useState<OfferedCourse[]>(initialCourses);
  const [filter, setFilter] = useState("");

  const updateRow = (id: string, field: keyof OfferedCourse, value: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        if (field === "creditsRaw") {
          return { ...r, creditsRaw: value, credits: /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value.trim()) : null };
        }
        return { ...r, [field]: field === "code" ? value.toUpperCase() : value };
      })
    );
  };

  const addEmptyRow = () => {
    setRows((prev) => [
      {
        id: `manual-${Date.now()}`, code: "", rawCode: "", name: "", ltp: "3-0-0",
        creditsRaw: "3", credits: 3, discipline: "", program: "BTech", semester: "",
        courseCategory: "PE", lectureSlot: "NA", tutorialSlot: "", labSlot: "",
      },
      ...prev,
    ]);
  };

  const visible = filter.trim()
    ? rows.filter((r) => `${r.code} ${r.name} ${r.discipline}`.toLowerCase().includes(filter.toLowerCase()))
    : rows;

  return (
    <div className="space-y-4">
      {warnings.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm space-y-1">
          <div className="flex items-center gap-2 font-medium text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4" /> Parser notices ({warnings.length})
          </div>
          <ul className="list-disc pl-5 text-xs space-y-0.5 text-muted-foreground">
            {warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{rows.length} courses parsed</Badge>
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter by code, name, or discipline..."
            className="h-8 w-64 text-xs"
          />
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={addEmptyRow}>
            <Plus className="h-3.5 w-3.5 mr-1" /> Add Row
          </Button>
          <Button size="sm" onClick={() => onConfirm(rows)}>
            <Check className="h-3.5 w-3.5 mr-1" /> Confirm Course List
          </Button>
        </div>
      </div>

      <div className="max-h-96 overflow-auto rounded-lg border">
        <table className="w-full text-xs">
          <thead className="bg-muted/60 sticky top-0">
            <tr className="text-left">
              {COLUMNS.map((c) => <th key={c.key} className="p-2">{c.label}</th>)}
              <th className="p-2 w-8" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {visible.map((r) => (
              <tr key={r.id} className="hover:bg-muted/30">
                {COLUMNS.map((c) => (
                  <td key={c.key} className="p-1.5">
                    <Input
                      value={String(r[c.key] ?? "")}
                      onChange={(e) => updateRow(r.id, c.key, e.target.value)}
                      className={`h-7 ${c.width} text-xs ${c.mono ? "font-mono" : ""}`}
                    />
                  </td>
                ))}
                <td className="p-1.5">
                  <button
                    type="button"
                    aria-label={`Remove ${r.code}`}
                    onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
                    className="p-1 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
