"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useParams } from "next/navigation";
import Link from "next/link";
import type { Course } from "@/types/course";
import type { Lesson } from "@/types/lesson";
import type { StructuredLesson } from "@/lib/curriculum/schema";
import {
  DRAFT_PART_LABELS,
  checkStructured,
  courseLessonOrder,
  draftIssues,
  draftToLessonFile,
  mergeDraft,
  pendingFrom,
  presentParts,
  type DraftPart,
  type PendingDraft,
} from "@/lib/curriculum/lessonDraft";
import { loadDraft, saveDraft } from "@/lib/draftStorage";
import LessonDraftPreview from "@/components/LessonDraftPreview";

const inputClass = "w-full rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] transition placeholder:text-[var(--text-muted)]";
const inputStyle = { background: "var(--bg-card-hover)", color: "var(--text-primary)", border: "1px solid var(--border)" };
const sectionHeading = "text-xs font-semibold uppercase tracking-widest text-[var(--accent-text)]";
const card = { background: "var(--bg-card)", border: "1px solid var(--border)" };
const smallButton = "rounded-full px-2.5 py-1 text-[10px] font-semibold transition hover:opacity-80 disabled:opacity-40";
const outline = { border: "1px solid var(--border)", color: "var(--text-secondary)" };

/** One lesson's draft as this page holds it until it is saved or discarded. */
interface DraftEntry {
  /** The draft, possibly edited. Unvalidated until checked. */
  draft: Record<string, unknown>;
  /** Parts the lesson already has that the instructor chose to replace. */
  replace: DraftPart[];
  /** JSON text while editing; absent when not editing. */
  json?: string;
  jsonError?: string;
  showPreview: boolean;
}

type Status = { kind: "drafting" | "saving" } | { kind: "error"; message: string; errors?: string[] } | { kind: "saved"; message: string };

const storageKey = (courseId: string) => `lesson-drafts:${courseId}`;

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Drafts the full content of lessons the course map already created: objectives, teaching blocks,
 * progress checks, troubleshooting, the lab and the quiz. Pick one lesson or a whole module. Each
 * draft is reviewed (and can be edited) here; nothing reaches the lesson until Save, which fills only
 * the parts the lesson lacks unless a part is ticked to replace. Drafts survive a reload.
 */
export default function DraftLessonsPage() {
  useSession({ required: true });
  const { id: courseId } = useParams<{ id: string }>();

  const [course, setCourse] = useState<Course | null>(null);
  const [lessons, setLessons] = useState<Record<string, Lesson>>({});
  const [hasKey, setHasKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [moduleId, setModuleId] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState("");
  const [drafts, setDrafts] = useState<Record<string, DraftEntry>>({});
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [running, setRunning] = useState(false);
  const stopRef = useRef(false);

  useEffect(() => {
    Promise.all([
      fetch(`/api/courses/${courseId}`).then(r => (r.ok ? r.json() : Promise.reject(new Error("Course not found.")))),
      fetch(`/api/lessons?courseId=${courseId}`).then(r => (r.ok ? r.json() : [])),
      fetch("/api/user/settings").then(r => (r.ok ? r.json() : {})),
    ])
      .then(([c, ls, settings]: [Course, Lesson[], { hasKey?: boolean }]) => {
        const byId = Object.fromEntries((Array.isArray(ls) ? ls : []).map(l => [l.id, l]));
        setCourse(c);
        setLessons(byId);
        setHasKey(!!settings.hasKey);
        setDrafts(loadDraft<Record<string, DraftEntry>>(storageKey(courseId)) ?? {});

        // ?lesson=<id> picks one lesson; ?module=<id> picks a module. Otherwise the first module.
        const params = new URLSearchParams(window.location.search);
        const lessonParam = params.get("lesson");
        const modules = c.modules ?? [];
        const mod = lessonParam
          ? modules.find(m => m.lessonIds.includes(lessonParam))
          : modules.find(m => m.id === params.get("module")) ?? modules[0];
        setModuleId(mod?.id ?? "");
        const ids = lessonParam ? [lessonParam] : (mod?.lessonIds ?? []).filter(id => byId[id] && presentParts(byId[id].structured).length === 0);
        setSelected(new Set(ids));
      })
      .catch(err => setLoadError(err instanceof Error ? err.message : "Couldn't load the course."))
      .finally(() => setLoading(false));
  }, [courseId]);

  useEffect(() => {
    if (!loading) saveDraft(storageKey(courseId), drafts);
  }, [drafts, courseId, loading]);

  const order = useMemo(() => (course ? courseLessonOrder(course) : []), [course]);
  const module_ = course?.modules?.find(m => m.id === moduleId);
  const moduleLessons = (module_?.lessonIds ?? []).map(id => lessons[id]).filter(Boolean);

  function patchDraft(id: string, patch: Partial<DraftEntry>) {
    setDrafts(prev => (prev[id] ? { ...prev, [id]: { ...prev[id], ...patch } } : prev));
  }
  function setLessonStatus(id: string, s: Status | null) {
    setStatus(prev => {
      const next = { ...prev };
      if (s) next[id] = s;
      else delete next[id];
      return next;
    });
  }

  /** Unsaved drafts of lessons before `lessonId`, so the next draft builds on them. */
  function pendingBefore(lessonId: string, current: Record<string, DraftEntry>): PendingDraft[] {
    const at = order.indexOf(lessonId);
    return order.slice(0, Math.max(0, at)).flatMap(id => {
      const d = current[id];
      return d ? [pendingFrom(id, d.draft as StructuredLesson)] : [];
    });
  }

  async function handleDraft() {
    const ids = moduleLessons.map(l => l.id).filter(id => selected.has(id));
    const overwrite = ids.filter(id => drafts[id]);
    if (overwrite.length && !confirm(`${overwrite.length} of these lessons already have an unsaved draft here. Draft them again and lose those?`)) return;
    stopRef.current = false;
    setRunning(true);
    let current = drafts;
    for (const id of ids) {
      if (stopRef.current) break;
      setLessonStatus(id, { kind: "drafting" });
      try {
        const res = await fetch("/api/ai/lesson-draft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lessonId: id, notes: notes.trim() || undefined, pending: pendingBefore(id, current) }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Drafting failed.");
        current = { ...current, [id]: { draft: data.draft, replace: [], showPreview: true } };
        setDrafts(current);
        setLessonStatus(id, null);
      } catch (err) {
        setLessonStatus(id, { kind: "error", message: err instanceof Error ? err.message : "Drafting failed." });
      }
    }
    setRunning(false);
  }

  async function handleSave(id: string): Promise<boolean> {
    const entry = drafts[id];
    if (!entry || entry.json !== undefined) return false;
    setLessonStatus(id, { kind: "saving" });
    try {
      const res = await fetch(`/api/lessons/${id}/structured-draft`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft: entry.draft, replace: entry.replace }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLessonStatus(id, { kind: "error", message: data.error || "Couldn't save.", errors: data.errors });
        return false;
      }
      setLessons(prev => ({ ...prev, [id]: data.lesson }));
      setDrafts(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      const label = (parts: DraftPart[]) => parts.map(p => DRAFT_PART_LABELS[p]).join(", ");
      const msg = [
        data.filled?.length ? `Added: ${label(data.filled)}.` : "",
        data.replaced?.length ? `Replaced: ${label(data.replaced)}.` : "",
        data.kept?.length ? `Kept the lesson's own: ${label(data.kept)}.` : "",
        data.warnings?.length ? `${data.warnings.length} things still to fix on the lesson.` : "",
      ].filter(Boolean).join(" ");
      setLessonStatus(id, { kind: "saved", message: `Saved. ${msg}` });
      return true;
    } catch (err) {
      setLessonStatus(id, { kind: "error", message: err instanceof Error ? err.message : "Couldn't save." });
      return false;
    }
  }

  async function handleSaveAll() {
    for (const l of moduleLessons) if (drafts[l.id] && drafts[l.id].json === undefined) await handleSave(l.id);
  }

  function discard(id: string) {
    if (!confirm("Discard this draft? It hasn't been saved to the lesson.")) return;
    setDrafts(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setLessonStatus(id, null);
  }

  if (loading) return <div className="py-20 text-center text-sm" style={{ color: "var(--accent-text)" }}>Loading…</div>;
  if (loadError || !course) return <div className="py-20 text-center text-sm" style={{ color: "var(--danger-text)" }}>{loadError || "Course not found."}</div>;

  const modules = course.modules ?? [];
  const draftCount = moduleLessons.filter(l => drafts[l.id]).length;

  return (
    <div className="space-y-6 pb-24">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <Link href="/courses" className="hover:underline" style={{ color: "var(--accent-text)" }}>Courses</Link>
        <span style={{ color: "var(--border)" }}>/</span>
        <Link href={`/courses/${courseId}`} className="hover:underline" style={{ color: "var(--accent-text)" }}>{course.title}</Link>
        <span style={{ color: "var(--border)" }}>/</span>
        <Link href={`/courses/${courseId}/map`} className="hover:underline" style={{ color: "var(--accent-text)" }}>Course Map</Link>
        <span style={{ color: "var(--border)" }}>/</span>
        <span className="font-semibold" style={{ color: "var(--text-primary)" }}>Draft lessons</span>
      </div>

      <div>
        <h1 className="text-2xl font-bold" style={{ color: "var(--text-primary)" }}>Draft lesson content</h1>
        <p className="text-sm mt-1" style={{ color: "var(--text-secondary)" }}>
          Fills in the lessons your course map created, keeping their titles, codes and modules. Each draft has objectives, teaching blocks,
          progress checks, troubleshooting, a lab with a pass / not yet rubric, and a quiz with an explanation for every option.
          Nothing is saved until you review it and press Save.
        </p>
      </div>

      {modules.length === 0 ? (
        <div className="rounded-3xl p-6 text-sm" style={{ ...card, color: "var(--text-secondary)" }}>
          This course has no modules yet. <Link href={`/courses/${courseId}/map`} className="underline">Build the course map</Link> first.
        </div>
      ) : (
        <div className="rounded-3xl p-6 space-y-4" style={card}>
          <p className={sectionHeading}>What to draft</p>
          <label className="block max-w-md">
            <span className="block text-[11px] font-semibold mb-1" style={{ color: "var(--text-secondary)" }}>Module</span>
            <select value={moduleId} onChange={e => {
              const m = modules.find(x => x.id === e.target.value);
              setModuleId(e.target.value);
              setSelected(new Set((m?.lessonIds ?? []).filter(id => lessons[id] && presentParts(lessons[id].structured).length === 0)));
            }} className={inputClass} style={inputStyle}>
              {modules.map(m => <option key={m.id} value={m.id}>{m.code ? `${m.code} · ` : ""}{m.title}</option>)}
            </select>
          </label>
          {module_?.outcome && <p className="text-xs" style={{ color: "var(--text-secondary)" }}>{module_.outcome}</p>}
          {module_ && (!module_.outcome || !module_.requiredEvidence || !module_.threshold) && (
            <p className="text-xs" style={{ color: "var(--danger-text)" }}>
              This module is missing its outcome, evidence or pass rule. Drafts are better with all three: add them on the <Link href={`/courses/${courseId}/map`} className="underline">Course Map</Link>.
            </p>
          )}

          <div className="space-y-1">
            {moduleLessons.length === 0 && <p className="text-xs" style={{ color: "var(--text-muted)" }}>This module has no lessons. Plan some on the Course Map and save it first.</p>}
            {moduleLessons.map(l => {
              const parts = presentParts(l.structured);
              return (
                <label key={l.id} className="flex items-center gap-2 text-xs" style={{ color: "var(--text-primary)" }}>
                  <input type="checkbox" checked={selected.has(l.id)} disabled={running}
                    onChange={e => setSelected(prev => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(l.id);
                      else next.delete(l.id);
                      return next;
                    })} />
                  {l.structured?.code && <span className="font-mono text-[10px]" style={{ color: "var(--text-muted)" }}>{l.structured.code}</span>}
                  <span>{l.title}</span>
                  {l.structured?.minutes && <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>{l.structured.minutes} min</span>}
                  <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                    · {parts.length ? `has ${parts.length} of 10 parts` : "empty"}{drafts[l.id] ? " · unsaved draft below" : ""}
                  </span>
                </label>
              );
            })}
          </div>

          <label className="block">
            <span className="block text-[11px] font-semibold mb-1" style={{ color: "var(--text-secondary)" }}>
              Notes <span className="font-normal" style={{ color: "var(--text-muted)" }}>(optional: examples to use, tools, things to avoid)</span>
            </span>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} className={inputClass} style={inputStyle}
              placeholder="e.g. Use a local bakery's website as the running example. Students use VS Code and GitHub." />
          </label>

          <div className="flex items-center gap-3 flex-wrap">
            <button type="button" onClick={handleDraft} disabled={running || !hasKey || selected.size === 0}
              className="rounded-full px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50" style={{ background: "var(--accent)" }}>
              {running ? "Drafting… (a minute or two per lesson)" : `Draft ${selected.size} lesson${selected.size === 1 ? "" : "s"}`}
            </button>
            {running && <button type="button" onClick={() => (stopRef.current = true)} className={smallButton} style={outline}>Stop after this lesson</button>}
            {!hasKey && (
              <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                Uses Claude. Add an Anthropic key in <Link href="/profile" className="underline">Profile</Link>.
              </span>
            )}
          </div>
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Lessons are drafted one at a time, in order, so each one builds on the drafts before it (spaced review and skill fade).
          </p>
        </div>
      )}

      {draftCount > 1 && (
        <div className="flex justify-end">
          <button type="button" onClick={handleSaveAll} disabled={running} className="rounded-full px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50" style={{ background: "var(--accent)" }}>
            Save all {draftCount} drafts
          </button>
        </div>
      )}

      {moduleLessons.map(l => {
        const entry = drafts[l.id];
        const st = status[l.id];
        if (!entry && !st) return null;
        const existingParts = presentParts(l.structured);
        let check: ReturnType<typeof checkStructured> | null = null;
        let kept: DraftPart[] = [];
        let merged: StructuredLesson | null = null;
        if (entry && entry.json === undefined) {
          const own = checkStructured(entry.draft);
          if (own.structured) {
            const m = mergeDraft(l.structured, own.structured, entry.replace);
            kept = m.kept;
            check = checkStructured(m.structured);
            merged = check.structured;
          } else check = own;
        }
        const at = order.indexOf(l.id);
        const liveIssues = merged
          ? [...(check?.warnings ?? []), ...draftIssues(merged, { lesson: { title: l.title, minutes: l.structured?.minutes }, previous: at > 0 ? { title: "", objectives: [] } : undefined })]
          : [];
        const shown = check?.structured ?? null;
        return (
          <div key={l.id} className="rounded-3xl p-5 space-y-3" style={card}>
            <div className="flex items-center gap-2 flex-wrap">
              {l.structured?.code && <span className="font-mono text-[11px]" style={{ color: "var(--text-muted)" }}>{l.structured.code}</span>}
              <Link href={`/lessons/${l.id}`} className="text-sm font-semibold hover:underline" style={{ color: "var(--text-primary)" }}>{l.title}</Link>
              {st?.kind === "drafting" && <span className="text-xs" style={{ color: "var(--accent-text)" }}>Drafting…</span>}
              {st?.kind === "saving" && <span className="text-xs" style={{ color: "var(--accent-text)" }}>Saving…</span>}
              {entry && (
                <div className="ml-auto flex gap-1 flex-wrap">
                  <button type="button" className={smallButton} style={outline} onClick={() => patchDraft(l.id, { showPreview: !entry.showPreview })}>
                    {entry.showPreview ? "Hide" : "Show"} draft
                  </button>
                  <button type="button" className={smallButton} style={outline}
                    onClick={() => patchDraft(l.id, entry.json === undefined ? { json: JSON.stringify(entry.draft, null, 2), jsonError: undefined } : { json: undefined, jsonError: undefined })}>
                    {entry.json === undefined ? "Edit JSON" : "Cancel edit"}
                  </button>
                  {merged && (
                    <button type="button" className={smallButton} style={outline}
                      onClick={() => download(`${l.structured?.code || l.id}.json`, draftToLessonFile(l, module_?.code || module_?.title, merged))}
                      title="Download as a lesson file for the import script">
                      Download file
                    </button>
                  )}
                  <button type="button" className={smallButton} style={{ color: "var(--danger-text)" }} onClick={() => discard(l.id)}>Discard</button>
                  <button type="button" className={smallButton} disabled={!merged || running || st?.kind === "saving"} onClick={() => handleSave(l.id)}
                    style={{ background: "var(--accent)", color: "white" }}>
                    Save to lesson
                  </button>
                </div>
              )}
            </div>

            {st?.kind === "error" && (
              <div className="text-xs" style={{ color: "var(--danger-text)" }}>
                <p>{st.message}</p>
                {st.errors?.length ? <ul className="list-disc pl-4">{st.errors.map((e, i) => <li key={i}>{e}</li>)}</ul> : null}
              </div>
            )}
            {st?.kind === "saved" && <p className="text-xs" style={{ color: "var(--accent-text)" }}>{st.message}</p>}

            {entry && existingParts.length > 0 && (
              <div className="text-xs space-y-1 rounded-xl p-3" style={{ background: "var(--bg-card-hover)", color: "var(--text-secondary)" }}>
                <p>This lesson already has some content. Saving keeps it unless you tick a part to replace it with the draft:</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {existingParts.map(p => (
                    <label key={p} className="flex items-center gap-1">
                      <input type="checkbox" checked={entry.replace.includes(p)}
                        onChange={e => patchDraft(l.id, { replace: e.target.checked ? [...entry.replace, p] : entry.replace.filter(x => x !== p) })} />
                      Replace {DRAFT_PART_LABELS[p]}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {entry?.json !== undefined && (
              <div className="space-y-2">
                <textarea value={entry.json} rows={24} spellCheck={false} className={`${inputClass} font-mono`} style={inputStyle}
                  onChange={e => patchDraft(l.id, { json: e.target.value, jsonError: undefined })} />
                {entry.jsonError && <p className="text-xs" style={{ color: "var(--danger-text)" }}>{entry.jsonError}</p>}
                <button type="button" className={smallButton} style={outline}
                  onClick={() => {
                    try {
                      const parsed = JSON.parse(entry.json!);
                      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("The draft must be a JSON object.");
                      patchDraft(l.id, { draft: parsed, json: undefined, jsonError: undefined });
                    } catch (err) {
                      patchDraft(l.id, { jsonError: err instanceof Error ? err.message : "Not valid JSON." });
                    }
                  }}>
                  Apply edit
                </button>
              </div>
            )}

            {entry && entry.json === undefined && check && check.errors.length > 0 && (
              <div className="text-xs" style={{ color: "var(--danger-text)" }}>
                <p>This draft can&apos;t be saved until these are fixed (Edit JSON):</p>
                <ul className="list-disc pl-4">{check.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
              </div>
            )}
            {entry && entry.json === undefined && liveIssues.length > 0 && (
              <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                <p>Still to fix (you can save first and fix later):</p>
                <ul className="list-disc pl-4">{liveIssues.map((x, i) => <li key={i}>{x.path}: {x.message}</li>)}</ul>
              </div>
            )}

            {entry?.showPreview && entry.json === undefined && shown && <LessonDraftPreview lesson={shown} keptParts={kept} />}
          </div>
        );
      })}
    </div>
  );
}
