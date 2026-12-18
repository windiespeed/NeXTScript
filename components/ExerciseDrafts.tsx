"use client";

// AI-drafted NeXTBox exercises for one lesson. Each draft is run in the browser the way NeXTBox runs
// it: the solution must pass every test and the starter code must fail at least one. Only drafts the
// teacher ticks are saved, as ordinary exercises linked to the lesson (concept from its module).

import { useState } from "react";
import { v4 as uuidv4 } from "uuid";
import type { ExerciseLanguage } from "@/types/exercise";
import type { ExerciseDraft } from "@/lib/curriculum/generateExercises";
import { runExercise } from "@/lib/runExercise";

interface Checked {
  draft: ExerciseDraft;
  tests: { id: string; description: string; code: string }[];
  /** Solution passes every test. */
  solutionOk: boolean;
  /** Starter code fails at least one test (so there is something to do). */
  starterOk: boolean;
  failing: string[];
  keep: boolean;
  open: boolean;
}

const btn = "inline-flex items-center rounded-lg px-3.5 py-1.5 text-xs font-semibold transition whitespace-nowrap disabled:opacity-50";
const primary = { background: "var(--brand-gradient)", color: "#ffffff" };
const secondary = { color: "var(--text-secondary)", border: "1px solid var(--border)" };

export default function ExerciseDrafts({ courseId, lessonId, nextOrder, onSaved, onClose }: {
  courseId: string;
  lessonId: string;
  /** Order number for the first saved exercise. */
  nextOrder: number;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [count, setCount] = useState(2);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<null | "draft" | "check" | "save">(null);
  const [error, setError] = useState("");
  const [language, setLanguage] = useState<ExerciseLanguage>("html-css");
  const [drafts, setDrafts] = useState<Checked[]>([]);

  async function draft() {
    setBusy("draft");
    setError("");
    setDrafts([]);
    try {
      const res = await fetch("/api/ai/lesson-exercises", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lessonId, count, notes: notes.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || "Drafting failed."); return; }
      setLanguage(data.language);
      setBusy("check");
      const checked: Checked[] = [];
      for (const d of data.exercises as ExerciseDraft[]) {
        const tests = d.tests.map(t => ({ id: uuidv4(), ...t }));
        const [sol, start] = await Promise.all([
          runExercise(data.language, d.solution, tests),
          runExercise(data.language, d.starterCode, tests),
        ]);
        const solutionOk = !sol.error && sol.failed.length === 0 && sol.passed.length === tests.length;
        const starterOk = !!start.error || start.failed.length > 0;
        const failing = sol.error ? [`The solution doesn't run: ${sol.error}`]
          : sol.failed.map(f => `"${tests.find(t => t.id === f.id)?.description}" fails on the solution: ${f.message}`);
        checked.push({ draft: d, tests, solutionOk, starterOk, failing, keep: solutionOk && starterOk, open: false });
      }
      setDrafts(checked);
    } catch {
      setError("Drafting failed. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError("");
    let order = nextOrder;
    for (const c of drafts.filter(d => d.keep)) {
      const res = await fetch("/api/exercises", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: c.draft.title,
          description: c.draft.description,
          language,
          concept: "",
          difficulty: c.draft.difficulty,
          type: "exercise",
          order: order++,
          starterCode: c.draft.starterCode,
          solution: c.draft.solution,
          hints: c.draft.hints,
          tests: c.tests,
          isSeeded: false,
          courseId,
          lessonId,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Couldn't save "${c.draft.title}".`);
        setBusy(null);
        onSaved();
        return;
      }
    }
    setBusy(null);
    onSaved();
    onClose();
  }

  const update = (i: number, patch: Partial<Checked>) => setDrafts(prev => prev.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const kept = drafts.filter(d => d.keep).length;

  return (
    <div className="mt-3 sm:ml-11 rounded-2xl p-3 space-y-3" style={{ background: "var(--bg-card-hover)", border: "1px solid var(--border)" }}>
      {drafts.length === 0 && (
        <div className="space-y-2">
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Drafts exercises from this lesson&apos;s objectives, teaching blocks and lab, at its module&apos;s support level. Each draft is
            run before you see it: its solution must pass every test and its starter code must not.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="exercise-draft-count" className="text-xs" style={{ color: "var(--text-muted)" }}>How many</label>
            <select id="exercise-draft-count" value={count} onChange={e => setCount(Number(e.target.value))}
              className="rounded-lg px-2 py-1 text-xs" style={{ background: "var(--bg-card)", color: "var(--text-primary)", border: "1px solid var(--border)" }}>
              {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <textarea aria-label="Notes for the AI (optional)" value={notes} onChange={e => setNotes(e.target.value)} rows={2}
            placeholder="Optional notes, e.g. focus on the for/id link; no JavaScript"
            className="w-full rounded-lg px-3 py-1.5 text-xs resize-none" style={{ background: "var(--bg-card)", color: "var(--text-primary)", border: "1px solid var(--border)" }} />
          <div className="flex gap-2">
            <button onClick={draft} disabled={busy !== null} className={btn} style={primary}>
              {busy === "draft" ? "Drafting…" : busy === "check" ? "Checking…" : "Draft exercises"}
            </button>
            <button onClick={onClose} disabled={busy !== null} className={btn} style={secondary}>Cancel</button>
          </div>
        </div>
      )}

      {drafts.map((c, i) => (
        <div key={i} className="rounded-xl p-2.5 space-y-1.5" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
          <div className="flex items-start gap-2">
            <input type="checkbox" checked={c.keep} onChange={e => update(i, { keep: e.target.checked })}
              aria-label={`Save "${c.draft.title}"`} className="mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>{c.draft.title}
                <span className="ml-2 font-normal capitalize" style={{ color: "var(--text-muted)" }}>{c.draft.difficulty} · {c.tests.length} tests</span></p>
              <p className="text-[11px]" style={{ color: c.solutionOk && c.starterOk ? "var(--success-text)" : "#ff8c4a" }}>
                {c.solutionOk ? "Solution passes every test." : "Solution fails a test."}{" "}
                {c.starterOk ? "Starter code doesn't pass yet." : "Starter code already passes, so there's nothing to do."}
              </p>
              {c.failing.map((f, k) => <p key={k} className="text-[11px]" style={{ color: "#ff8c4a" }}>{f}</p>)}
              <button onClick={() => update(i, { open: !c.open })} className="text-[11px] font-semibold hover:underline" style={{ color: "var(--accent-text)" }}>
                {c.open ? "Hide details" : "Show details"}
              </button>
              {c.open && (
                <div className="space-y-1.5 pt-1 text-[11px]" style={{ color: "var(--text-secondary)" }}>
                  <p className="whitespace-pre-wrap">{c.draft.description}</p>
                  <p className="font-semibold">Tests</p>
                  <ul className="list-disc pl-4">{c.tests.map(t => <li key={t.id}>{t.description} <code className="break-all" style={{ color: "var(--text-muted)" }}>{t.code}</code></li>)}</ul>
                  <p className="font-semibold">Hints</p>
                  <ol className="list-decimal pl-4">{c.draft.hints.map((h, k) => <li key={k}>{h}</li>)}</ol>
                  <p className="font-semibold">Starter code</p>
                  <pre className="overflow-x-auto rounded-lg p-2" style={{ background: "var(--bg-card-hover)" }}>{c.draft.starterCode}</pre>
                  <p className="font-semibold">Solution</p>
                  <pre className="overflow-x-auto rounded-lg p-2" style={{ background: "var(--bg-card-hover)" }}>{c.draft.solution}</pre>
                </div>
              )}
            </div>
          </div>
        </div>
      ))}

      {drafts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={save} disabled={busy !== null || kept === 0} className={btn} style={primary}>
            {busy === "save" ? "Saving…" : `Save ${kept} exercise${kept === 1 ? "" : "s"}`}
          </button>
          <button onClick={() => setDrafts([])} disabled={busy !== null} className={btn} style={secondary}>Draft again</button>
          <button onClick={onClose} disabled={busy !== null} className={btn} style={secondary}>Cancel</button>
          <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>You can edit any saved exercise afterwards.</span>
        </div>
      )}
      {error && <p role="alert" className="text-xs" style={{ color: "var(--danger-text)" }}>{error}</p>}
    </div>
  );
}
