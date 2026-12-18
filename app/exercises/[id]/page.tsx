"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import type { Exercise, ExerciseDifficulty, ExerciseLanguage, ExerciseType, ExerciseTest } from "@/types/exercise";
import { ExerciseLinkFields, TestHelp, TEST_PLACEHOLDER, useCourseLessons } from "@/components/ExerciseLinkFields";
import type { Concept } from "@/types/concept";
import { v4 as uuidv4 } from "uuid";

const cardClass = "rounded-3xl p-5 space-y-4";
const cardStyle = { background: "var(--bg-card)", border: "1px solid var(--border)" };
const sectionLabel = "text-xs font-semibold uppercase tracking-widest text-[var(--accent-text)]";
const inputClass = "w-full rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] transition placeholder:text-[var(--text-muted)]";
const inputStyle = { background: "var(--bg-card-hover)", color: "var(--text-primary)", border: "1px solid var(--border)" };
const textareaClass = `${inputClass} resize-none font-mono`;

export default function EditExercisePage() {
  useSession({ required: true });
  const router = useRouter();
  const { id } = useParams<{ id: string }>();

  const [loading, setLoading] = useState(true);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [courseId, setCourseId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [concept, setConcept] = useState<string>("");
  const [difficulty, setDifficulty] = useState<ExerciseDifficulty>("beginner");
  const [type, setType] = useState<ExerciseType>("exercise");
  const [order, setOrder] = useState(1);
  const [starterCode, setStarterCode] = useState("");
  const [solution, setSolution] = useState("");
  const [hints, setHints] = useState<string[]>([""]);
  const [tests, setTests] = useState<ExerciseTest[]>([]);
  const [language, setLanguage] = useState<ExerciseLanguage>("javascript");
  const [lessonId, setLessonId] = useState("");
  const { lessons } = useCourseLessons(courseId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const backHref = courseId ? `/courses/${courseId}/exercises` : "/exercises";

  useEffect(() => {
    fetch(`/api/exercises/${id}`).then(r => r.json()).then((ex: Exercise) => {
      setTitle(ex.title);
      setDescription(ex.description);
      setConcept(ex.concept);
      setDifficulty(ex.difficulty);
      setType(ex.type);
      setOrder(ex.order);
      setStarterCode(ex.starterCode);
      setSolution(ex.solution);
      setHints(ex.hints.length ? ex.hints : [""]);
      setTests(ex.tests.length ? ex.tests : [{ id: uuidv4(), description: "", code: "" }]);
      setCourseId(ex.courseId);
      setLanguage(ex.language ?? "javascript");
      setLessonId(ex.lessonId ?? "");
      setLoading(false);

      if (ex.courseId) {
        fetch(`/api/concepts?courseId=${ex.courseId}`).then(r => r.json()).then(data => {
          setConcepts(Array.isArray(data) ? data : []);
        });
      }
    });
  }, [id]);

  function addHint() { setHints(prev => [...prev, ""]); }
  function updateHint(i: number, val: string) { setHints(prev => prev.map((h, idx) => idx === i ? val : h)); }
  function removeHint(i: number) { setHints(prev => prev.filter((_, idx) => idx !== i)); }

  function addTest() { setTests(prev => [...prev, { id: uuidv4(), description: "", code: "" }]); }
  function updateTest(i: number, field: keyof ExerciseTest, val: string) {
    setTests(prev => prev.map((t, idx) => idx === i ? { ...t, [field]: val } : t));
  }
  function removeTest(i: number) { setTests(prev => prev.filter((_, idx) => idx !== i)); }

  async function handleSave() {
    if (!title.trim()) { setError("Title is required."); return; }
    if (!concept && !lessonId) { setError("Pick a concept, or link a lesson so the exercise uses its module."); return; }
    setSaving(true);
    setError("");
    const res = await fetch(`/api/exercises/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        description: description.trim(),
        concept, difficulty, type, order, language,
        lessonId: lessonId || null,
        starterCode, solution,
        hints: hints.filter(h => h.trim()),
        tests: tests.filter(t => t.description.trim() && t.code.trim()),
      }),
    });
    if (res.ok) {
      router.push(backHref);
    } else {
      const data = await res.json();
      setError(data.error || "Failed to save.");
      setSaving(false);
    }
  }

  if (loading) return <p className="text-sm text-[var(--accent-text)]">Loading…</p>;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Link href={backHref} className="text-sm hover:underline" style={{ color: "var(--accent-text)" }}>
          ← Exercises
        </Link>
        <span style={{ color: "var(--border)" }}>/</span>
        <span className="text-sm font-semibold truncate" style={{ color: "var(--text-primary)" }}>{title}</span>
      </div>

      {error && (
        <div role="alert" className="rounded-2xl px-4 py-3 text-xs font-medium" style={{ background: "rgba(239,68,68,0.08)", color: "var(--danger-text)", border: "1px solid rgba(239,68,68,0.2)" }}>
          {error}
        </div>
      )}

      {/* Meta */}
      <div className={cardClass} style={cardStyle}>
        <p className={sectionLabel}>Details</p>
        <div className="space-y-3">
          <div>
            <label htmlFor="exercises-id-title" className="text-xs mb-1 block" style={{ color: "var(--text-muted)" }}>Title</label>
            <input id="exercises-id-title" value={title} onChange={e => setTitle(e.target.value)} className={inputClass} style={inputStyle} />
          </div>
          <div>
            <label htmlFor="exercises-id-description-supports-markdown" className="text-xs mb-1 block" style={{ color: "var(--text-muted)" }}>Description (supports markdown)</label>
            <textarea id="exercises-id-description-supports-markdown" value={description} onChange={e => setDescription(e.target.value)}
              rows={3} className={`${inputClass} resize-none`} style={inputStyle} />
          </div>
          <ExerciseLinkFields language={language} onLanguage={setLanguage} lessonId={lessonId} onLesson={setLessonId} lessons={lessons} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label htmlFor="exercises-id-concept" className="text-xs mb-1 block" style={{ color: "var(--text-muted)" }}>Concept</label>
              <select id="exercises-id-concept" value={concept} onChange={e => setConcept(e.target.value)} className={inputClass} style={inputStyle}>
                {concept && !concepts.some(c => c.slug === concept) && <option value={concept}>{concept}</option>}
                <option value="">{lessonId ? "From the lesson's module" : "From the lesson's module (pick a lesson)"}</option>
                {concepts.map(c => <option key={c.id} value={c.slug}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="exercises-id-difficulty" className="text-xs mb-1 block" style={{ color: "var(--text-muted)" }}>Difficulty</label>
              <select id="exercises-id-difficulty" value={difficulty} onChange={e => setDifficulty(e.target.value as ExerciseDifficulty)} className={inputClass} style={inputStyle}>
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>
            <div>
              <label htmlFor="exercises-id-type" className="text-xs mb-1 block" style={{ color: "var(--text-muted)" }}>Type</label>
              <select id="exercises-id-type" value={type} onChange={e => setType(e.target.value as ExerciseType)} className={inputClass} style={inputStyle}>
                <option value="exercise">Exercise</option>
                <option value="challenge">Challenge</option>
              </select>
            </div>
            <div>
              <label htmlFor="exercises-id-order" className="text-xs mb-1 block" style={{ color: "var(--text-muted)" }}>Order #</label>
              <input id="exercises-id-order" type="number" min={1} value={order} onChange={e => setOrder(Number(e.target.value))} className={inputClass} style={inputStyle} />
            </div>
          </div>
        </div>
      </div>

      {/* Starter Code */}
      <div className={cardClass} style={cardStyle}>
        <p className={sectionLabel}>Starter Code</p>
        <textarea aria-label="Starter code" value={starterCode} onChange={e => setStarterCode(e.target.value)}
          rows={8} className={textareaClass} style={{ ...inputStyle, fontFamily: "monospace", fontSize: "12px", lineHeight: "1.6" }} />
      </div>

      {/* Tests */}
      <div className={cardClass} style={cardStyle}>
        <div className="flex items-center justify-between">
          <p className={sectionLabel}>Test Cases</p>
          <button onClick={addTest} className="text-xs font-semibold transition hover:opacity-80" style={{ color: "var(--accent-text)" }}>+ Add Test</button>
        </div>
        <TestHelp language={language} />
        <div className="space-y-4">
          {tests.map((test, i) => (
            <div key={test.id} className="rounded-2xl p-3 space-y-2" style={{ background: "var(--bg-card-hover)", border: "1px solid var(--border)" }}>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold" style={{ color: "var(--text-muted)" }}>TEST {i + 1}</span>
                {tests.length > 1 && (
                  <button onClick={() => removeTest(i)} className="text-[10px] transition hover:opacity-70" style={{ color: "var(--danger-text)" }}>Remove</button>
                )}
              </div>
              <input aria-label={`Test ${i + 1} description`} value={test.description} onChange={e => updateTest(i, "description", e.target.value)}
                placeholder='Description — e.g. "solution(2, 3) returns 5"'
                className={inputClass} style={{ background: "var(--bg-card)", color: "var(--text-primary)", border: "1px solid var(--border)" }} />
              <textarea aria-label={`Test ${i + 1} code`} value={test.code} onChange={e => updateTest(i, "code", e.target.value)}
                rows={2} placeholder={TEST_PLACEHOLDER[language]}
                className={textareaClass} style={{ background: "var(--bg-card)", color: "var(--text-primary)", border: "1px solid var(--border)", fontFamily: "monospace", fontSize: "11px" }} />
            </div>
          ))}
        </div>
      </div>

      {/* Hints */}
      <div className={cardClass} style={cardStyle}>
        <div className="flex items-center justify-between">
          <p className={sectionLabel}>Hints</p>
          <button onClick={addHint} className="text-xs font-semibold transition hover:opacity-80" style={{ color: "var(--accent-text)" }}>+ Add Hint</button>
        </div>
        <div className="space-y-2">
          {hints.map((hint, i) => (
            <div key={i} className="flex gap-2">
              <input aria-label={`Hint ${i + 1}`} value={hint} onChange={e => updateHint(i, e.target.value)}
                placeholder={`Hint ${i + 1}…`}
                className={`${inputClass} flex-1`} style={inputStyle} />
              {hints.length > 1 && (
                <button aria-label={`Remove hint ${i + 1}`} onClick={() => removeHint(i)} className="text-xs transition hover:opacity-70 shrink-0" style={{ color: "var(--danger-text)" }}>✕</button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Solution */}
      <div className={cardClass} style={cardStyle}>
        <p className={sectionLabel}>Solution (hidden from students)</p>
        <textarea aria-label="Solution code" value={solution} onChange={e => setSolution(e.target.value)}
          rows={8} className={textareaClass} style={{ ...inputStyle, fontFamily: "monospace", fontSize: "12px", lineHeight: "1.6" }} />
      </div>

      {/* Actions */}
      <div className="flex gap-3 pb-8">
        <button onClick={handleSave} disabled={saving}
          className="rounded-full px-6 py-2.5 text-sm font-bold transition hover:opacity-90 disabled:opacity-50"
          style={{ background: "#0cc0df", color: "#0a0b13" }}>
          {saving ? "Saving…" : "Save Changes"}
        </button>
        <Link href={backHref}
          className="rounded-full px-6 py-2.5 text-sm font-semibold transition hover:opacity-80"
          style={{ background: "var(--bg-card-hover)", color: "var(--text-secondary)", border: "1px solid var(--border)" }}>
          Cancel
        </Link>
      </div>
    </div>
  );
}
