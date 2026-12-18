"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import type { Lesson } from "@/types/lesson";
import StructuredEditor from "@/components/structured/StructuredEditor";
import { cleanStructured, describePath } from "@/lib/curriculum/editing";
import { lessonIssues } from "@/lib/curriculum/issues";

type Obj = Record<string, unknown>;

/** Edits a lesson's structured content field by field. */
export default function LessonContentPage() {
  useSession({ required: true });
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Obj>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [errors, setErrors] = useState<{ path: string; message: string }[]>([]);

  useEffect(() => {
    fetch(`/api/lessons/${id}`)
      .then(r => (r.ok ? r.json() : null))
      .then((l: Lesson | null) => {
        setLesson(l);
        setDraft(structuredClone((l?.structured ?? {}) as Obj));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // What the lesson still needs to run self-paced, from what's in the form now.
  const checked = useMemo(() => cleanStructured(draft), [draft]);
  const needs = checked.ok ? lessonIssues(checked.value) : [];

  function change(next: Obj) {
    setDraft(next);
    setDirty(true);
    setMessage(null);
  }

  async function save(andBack: boolean) {
    const result = cleanStructured(draft);
    if (!result.ok) {
      setErrors(result.errors);
      setMessage({ text: "Not saved. Fix the fields listed below first.", ok: false });
      return;
    }
    setErrors([]);
    setSaving(true);
    try {
      const res = await fetch(`/api/lessons/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ structured: result.value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't save.");
      setDirty(false);
      if (andBack) { router.push(`/lessons/${id}`); return; }
      setMessage({ text: "Saved.", ok: true });
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Couldn't save.", ok: false });
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-sm text-[var(--accent-text)] mt-10">Loading…</p>;
  if (!lesson) return <p className="text-sm text-[var(--danger-text)] mt-10">Lesson not found.</p>;

  const draftHref = lesson.courseId ? `/courses/${lesson.courseId}/draft-lessons?lesson=${id}` : undefined;
  const btn = "rounded-full px-4 py-1.5 text-xs font-semibold transition disabled:opacity-50";

  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <Link href={`/lessons/${id}`} className="text-sm text-[var(--accent-text)] hover:underline mb-2 block">← Back to Lesson</Link>
        <h1 className="text-2xl font-bold" style={{ color: "var(--text-primary)" }}>Lesson Content</h1>
        <p className="text-sm mt-1" style={{ color: "var(--text-secondary)" }}>
          {lesson.title}. The student guide and lesson quiz are made from what you write here.
          {draftHref && <> To start from an AI draft instead, <Link href={draftHref} className="font-semibold hover:underline" style={{ color: "var(--accent-text)" }}>draft from the course map</Link>.</>}
        </p>
      </div>

      <StructuredEditor value={draft} onChange={change} />

      <div className="sticky bottom-3 rounded-2xl p-3 space-y-2" style={{ background: "var(--bg-card)", border: "1px solid var(--border)", boxShadow: "var(--shadow-float)" }}>
        {errors.length > 0 && (
          <ul role="alert" className="text-[11px] space-y-0.5 max-h-32 overflow-auto" style={{ color: "var(--danger-text)" }}>
            {errors.map((e, i) => <li key={i}><span className="font-semibold">{describePath(e.path)}:</span> {e.message}</li>)}
          </ul>
        )}
        {needs.length > 0 && (
          <details className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            <summary className="cursor-pointer font-semibold">Still needed to run self-paced ({needs.length})</summary>
            <ul className="mt-1 space-y-0.5">{needs.map((n, i) => <li key={i}>{describePath(n.path)}: {n.message}</li>)}</ul>
          </details>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={saving} onClick={() => save(false)} className={btn} style={{ background: "#0cc0df", color: "#0a0b13" }}>
            {saving ? "Saving…" : "Save"}
          </button>
          <button type="button" disabled={saving} onClick={() => save(true)} className={btn} style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>
            Save and back to lesson
          </button>
          {message && <span role="status" className="text-xs" style={{ color: message.ok ? "var(--success-text)" : "var(--danger-text)" }}>{message.text}</span>}
          {!message && dirty && <span className="text-xs" style={{ color: "var(--text-muted)" }}>Unsaved changes</span>}
        </div>
      </div>
    </div>
  );
}
