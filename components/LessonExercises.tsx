"use client";

// The lesson page's NeXTBox row: the coding exercises linked to this lesson (Exercise.lessonId), which
// students practise in NeXTBox, and whether the lab rubric counts them as evidence.

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Exercise } from "@/types/exercise";
import type { RubricCriterion } from "@/lib/curriculum/schema";
import { criterionExercises, isNextboxCriterion } from "@/lib/curriculum/nextboxEvidence";
import ExerciseDrafts from "@/components/ExerciseDrafts";

export default function LessonExercises({ courseId, lessonId, rubric }: {
  courseId: string;
  lessonId: string;
  rubric?: RubricCriterion[];
}) {
  const [all, setAll] = useState<Exercise[] | null>(null);
  const [reload, setReload] = useState(0);
  const [drafting, setDrafting] = useState(false);
  useEffect(() => {
    fetch(`/api/exercises?courseId=${encodeURIComponent(courseId)}`)
      .then(r => r.json()).then(d => setAll(Array.isArray(d) ? d : []))
      .catch(() => setAll([]));
  }, [courseId, reload]);

  const mine = (all ?? []).filter(e => e.lessonId === lessonId).sort((a, b) => a.order - b.order);
  const evidence = (rubric ?? []).filter(isNextboxCriterion);
  const counted = new Set(evidence.flatMap(c => criterionExercises(c, lessonId, all ?? []).map(e => e.id)));

  const hint = all === null ? "Loading…"
    : !mine.length ? "Coding practice students do in NeXTBox, with instant test feedback."
    : evidence.length ? `Counts as lab evidence: ${evidence.map(c => c.text).join("; ")}.`
    : "Practice only. To count it as lab evidence, add a rubric criterion checked auto with the checker nextbox.";

  return (
    <div className="py-4 first:pt-1 last:pb-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex items-center justify-center w-8 h-8 rounded-lg shrink-0" style={{ background: "var(--bg-card-hover)", color: "#2dd4a0" }}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8" /><path d="M12 17v4" /><path d="M9 8l3 3-3 3" /><path d="M15 14h-3" />
          </svg>
        </span>
        <div className="flex-1 min-w-[110px]">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <p className="text-sm font-semibold whitespace-nowrap" style={{ color: "var(--text-primary)" }}>NeXTBox Exercises</p>
            <span className="text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap"
              style={{ color: mine.length ? "var(--success-text)" : "var(--text-muted)" }}>
              {all === null ? "" : mine.length ? `${mine.length} linked` : "None yet"}
            </span>
          </div>
          <p className="hidden sm:block text-[11px]" style={{ color: "var(--text-muted)" }}>{hint}</p>
        </div>
        <div className="shrink-0 flex items-center gap-2">
          <button onClick={() => setDrafting(v => !v)} aria-expanded={drafting}
            className="inline-flex items-center rounded-lg px-3.5 py-1.5 text-xs font-semibold transition hover:bg-[var(--bg-card-hover)] whitespace-nowrap"
            style={{ color: "var(--text-secondary)", border: "1px solid var(--border)" }}>
            Draft with AI
          </button>
          <Link href={`/courses/${courseId}/exercises/new?lessonId=${lessonId}`}
            className="inline-flex items-center rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white transition hover:opacity-90 whitespace-nowrap"
            style={{ background: "var(--brand-gradient)" }}>
            + Exercise
          </Link>
        </div>
      </div>
      {drafting && (
        <ExerciseDrafts courseId={courseId} lessonId={lessonId}
          nextOrder={mine.reduce((m, e) => Math.max(m, e.order), 0) + 1}
          onSaved={() => setReload(n => n + 1)} onClose={() => setDrafting(false)} />
      )}
      {mine.length > 0 && (
        <ul className="mt-3 space-y-1.5 sm:pl-11">
          {mine.map(e => (
            <li key={e.id} className="flex items-center gap-2 text-xs">
              <Link href={`/exercises/${e.id}`} className="hover:underline truncate" style={{ color: "var(--accent-text)" }}>{e.title}</Link>
              <span style={{ color: "var(--text-muted)" }}>{e.tests.length} test{e.tests.length === 1 ? "" : "s"}</span>
              {counted.has(e.id) && <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: "var(--success-text)" }}>Evidence</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
