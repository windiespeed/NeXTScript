"use client";

import { useState } from "react";
import type { Course } from "@/types/course";
import type { CourseMap } from "@/lib/curriculum/courseMap";

const inputClass = "w-full rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] transition placeholder:text-[var(--text-muted)]";
const inputStyle = { background: "var(--bg-card-hover)", color: "var(--text-primary)", border: "1px solid var(--border)" };
const labelClass = "block text-xs font-semibold mb-1";

interface Props {
  course: Course;
  onClose: () => void;
  /** Called with the updated course after the map is added. */
  onApplied: (course: Course) => void;
}

/**
 * Drafts a course map with AI (weekly modules, each with an outcome, evidence, pass rule and
 * lessons), shows it for review, and adds it to the course on request. Nothing is saved until then,
 * and adding never changes existing modules or lessons.
 */
export default function CourseMapPanel({ course, onClose, onApplied }: Props) {
  const [weeks, setWeeks] = useState(4);
  const [lessonsPerWeek, setLessonsPerWeek] = useState(5);
  const [hoursPerWeek, setHoursPerWeek] = useState<number | "">("");
  const [notes, setNotes] = useState("");
  const [map, setMap] = useState<CourseMap | null>(null);
  const [busy, setBusy] = useState<"draft" | "apply" | null>(null);
  const [error, setError] = useState("");

  async function draft() {
    setBusy("draft");
    setError("");
    try {
      const res = await fetch("/api/ai/course-map", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId: course.id, weeks, lessonsPerWeek, ...(hoursPerWeek ? { hoursPerWeek } : {}), notes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Drafting failed.");
      setMap(data.map as CourseMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Drafting failed.");
    } finally {
      setBusy(null);
    }
  }

  async function apply() {
    if (!map) return;
    setBusy("apply");
    setError("");
    try {
      const res = await fetch(`/api/courses/${course.id}/course-map`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ map }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Adding the map failed.");
      onApplied(data.course as Course);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Adding the map failed.");
    } finally {
      setBusy(null);
    }
  }

  const lessonCount = map?.modules.reduce((n, m) => n + m.lessons.length, 0) ?? 0;
  // First week of each module, counted from week 1.
  const startWeeks = (map?.modules ?? []).reduce<number[]>((acc, m, i) => [...acc, i === 0 ? 1 : acc[i - 1] + map!.modules[i - 1].weeks], []);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4" style={{ background: "rgba(0,0,0,0.5)" }} role="dialog" aria-modal="true" aria-labelledby="course-map-title">
      <div className="w-full max-w-3xl rounded-3xl p-5 space-y-4 my-8" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
        <div className="flex items-center justify-between">
          <h2 id="course-map-title" className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>Draft course map with AI</h2>
          <button onClick={onClose} className="text-xs rounded-full px-3 py-1" style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>Close</button>
        </div>
        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
          One module per week, each with an outcome, evidence of mastery, a pass rule and its lessons. Uses this course&apos;s subject, industry and student level from Course Settings. Nothing is saved until you add it to the course, and existing modules and lessons are left as they are.
        </p>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="cm-weeks" className={labelClass} style={{ color: "var(--text-primary)" }}>Weeks</label>
            <input id="cm-weeks" type="number" min={1} max={52} value={weeks} onChange={e => setWeeks(Math.max(1, Math.min(52, Number(e.target.value) || 1)))} className={inputClass} style={inputStyle} />
          </div>
          <div>
            <label htmlFor="cm-lessons" className={labelClass} style={{ color: "var(--text-primary)" }}>Lessons per week</label>
            <input id="cm-lessons" type="number" min={1} max={7} value={lessonsPerWeek} onChange={e => setLessonsPerWeek(Math.max(1, Math.min(7, Number(e.target.value) || 1)))} className={inputClass} style={inputStyle} />
          </div>
          <div>
            <label htmlFor="cm-hours" className={labelClass} style={{ color: "var(--text-primary)" }}>Hours per week (optional)</label>
            <input id="cm-hours" type="number" min={1} max={60} value={hoursPerWeek} onChange={e => setHoursPerWeek(e.target.value ? Math.max(1, Math.min(60, Number(e.target.value))) : "")} className={inputClass} style={inputStyle} />
          </div>
        </div>
        <div>
          <label htmlFor="cm-notes" className={labelClass} style={{ color: "var(--text-primary)" }}>Notes for the AI (optional)</label>
          <textarea id="cm-notes" rows={4} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Required topics, the final project, source material, what students already know…" className={inputClass} style={inputStyle} />
        </div>

        <div className="flex items-center gap-2">
          <button onClick={draft} disabled={busy !== null} className="rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50" style={{ background: "var(--accent)", color: "var(--accent-contrast, #0a0b13)" }}>
            {busy === "draft" ? "Drafting… (up to a few minutes)" : map ? "Draft again" : "Draft course map"}
          </button>
          {map && (
            <button onClick={apply} disabled={busy !== null} className="rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50" style={{ border: "1px solid var(--border)", color: "var(--text-primary)" }}>
              {busy === "apply" ? "Adding…" : `Add ${map.modules.length} modules and ${lessonCount} lessons to the course`}
            </button>
          )}
        </div>
        {error && <p role="alert" className="text-xs" style={{ color: "var(--danger-text)" }}>{error}</p>}

        {map && (
          <div className="space-y-3">
            <div className="text-xs space-y-1" style={{ color: "var(--text-secondary)" }}>
              <p><span className="font-semibold" style={{ color: "var(--text-primary)" }}>Prerequisites:</span> {map.prerequisites}</p>
              <p className="font-semibold" style={{ color: "var(--text-primary)" }}>Course outcomes:</p>
              <ul className="list-disc pl-5">{map.courseOutcomes.map(o => <li key={o}>{o}</li>)}</ul>
            </div>
            {map.modules.map((m, i) => {
              const from = startWeeks[i];
              const weekLabel = m.weeks > 1 ? `Weeks ${from}–${from + m.weeks - 1}` : `Week ${from}`;
              return (
                <div key={m.code} className="rounded-2xl p-4 space-y-2" style={{ border: "1px solid var(--border)" }}>
                  <p className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
                    {weekLabel} · {m.code} · {m.title}{m.phase ? ` · ${m.phase}` : ""}
                  </p>
                  <p className="text-xs" style={{ color: "var(--text-primary)" }}>{m.outcome}</p>
                  <p className="text-xs" style={{ color: "var(--text-secondary)" }}><span className="font-semibold">Evidence:</span> {m.requiredEvidence} · <span className="font-semibold">Pass rule:</span> {m.threshold}</p>
                  <ol className="text-xs space-y-1 pl-1">
                    {m.lessons.map(l => (
                      <li key={l.code} style={{ color: "var(--text-secondary)" }}>
                        <span className="font-semibold" style={{ color: "var(--text-primary)" }}>{l.code} {l.title}</span> · {l.minutes} min · {l.summary}
                      </li>
                    ))}
                  </ol>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
