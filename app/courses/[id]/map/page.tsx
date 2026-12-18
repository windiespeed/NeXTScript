"use client";

import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useParams } from "next/navigation";
import Link from "next/link";
import type { Course, ScaffoldLevel } from "@/types/course";
import type { Lesson } from "@/types/lesson";
import {
  lessonStub,
  mapGaps,
  formatMinutes,
  moduleMinutes,
  overlayMap,
  paceGuide,
  paceSummary,
  realismWarnings,
  suggestPaces,
  scaffoldLevelForModule,
  toStoredModule,
  type CourseMap,
  type CourseMapLesson,
  type MapModule,
} from "@/lib/curriculum/courseMap";
import { courseMapFingerprint, courseMapHtml, courseMapMarkdown, courseMapOutline } from "@/lib/curriculum/mapExport";

const inputClass = "w-full rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] transition placeholder:text-[var(--text-muted)]";
const inputStyle = { background: "var(--bg-card-hover)", color: "var(--text-primary)", border: "1px solid var(--border)" };
const sectionHeading = "text-xs font-semibold uppercase tracking-widest text-[var(--accent-text)]";
const card = { background: "var(--bg-card)", border: "1px solid var(--border)" };
const smallButton = "rounded-full px-2.5 py-1 text-[10px] font-semibold transition hover:opacity-80 disabled:opacity-40";
const LEVELS: ScaffoldLevel[] = ["high", "medium", "low"];

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="block text-[11px] font-semibold mb-1" style={{ color: "var(--text-secondary)" }}>
        {label} {hint && <span className="font-normal" style={{ color: "var(--text-muted)" }}>{hint}</span>}
      </span>
      {children}
    </label>
  );
}

/**
 * The course map: Course > Modules > Lessons. Every module's code, outcome, evidence, pass
 * threshold and support level, its lessons and their time; the pace guide; and the Start Here
 * prerequisites and outcomes. Students see all of it on the student view. Everything here is
 * editable by hand. "Draft with AI" lays a draft over the current modules (overlayMap) for review
 * and editing; nothing is stored until Save map.
 */
export default function CourseMapPage() {
  useSession({ required: true });
  const { id: courseId } = useParams<{ id: string }>();

  const [course, setCourse] = useState<Course | null>(null);
  const [lessons, setLessons] = useState<Record<string, Lesson>>({});
  const [hasKey, setHasKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [paceHours, setPaceHours] = useState<number | "">("");
  const [targetWeeks, setTargetWeeks] = useState<number | "">("");
  const [modules, setModules] = useState<MapModule[]>([]);
  const [prerequisites, setPrerequisites] = useState("");
  const [courseOutcomes, setCourseOutcomes] = useState("");
  const [dirty, setDirty] = useState(false);

  const [draftModules, setDraftModules] = useState<number | "">("");
  const [draftLessons, setDraftLessons] = useState<number | "">("");
  const [draftNotes, setDraftNotes] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [draftMsg, setDraftMsg] = useState("");
  const [draftError, setDraftError] = useState("");
  const [draftWarnings, setDraftWarnings] = useState<string[]>([]);

  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [saveMsg, setSaveMsg] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    Promise.all([
      fetch(`/api/courses/${courseId}`).then(r => (r.ok ? r.json() : Promise.reject(new Error("Course not found.")))),
      fetch(`/api/lessons?courseId=${courseId}`).then(r => (r.ok ? r.json() : [])),
      fetch("/api/user/settings").then(r => (r.ok ? r.json() : {})),
    ])
      .then(([c, ls, settings]: [Course, Lesson[], { hasKey?: boolean }]) => {
        setCourse(c);
        setLessons(Object.fromEntries((Array.isArray(ls) ? ls : []).map(l => [l.id, l])));
        setHasKey(!!settings.hasKey);
        setPaceHours(c.settings?.paceHoursPerWeek ?? "");
        setTargetWeeks(c.settings?.targetWeeks ?? "");
        setModules(c.modules ?? []);
        setPrerequisites(c.settings?.prerequisites ?? "");
        setCourseOutcomes((c.settings?.courseOutcomes ?? []).join("\n"));
        if (c.modules?.length) setDraftModules(c.modules.length);
      })
      .catch(err => setLoadError(err instanceof Error ? err.message : "Couldn't load the course."))
      .finally(() => setLoading(false));
  }, [courseId]);

  const issues = useMemo(() => mapGaps(modules.map(toStoredModule)), [modules]);
  const minutesList = useMemo(() => modules.map(m => moduleMinutes(m, lessons)), [modules, lessons]);
  const pace = useMemo(() => paceGuide(minutesList, paceHours || null), [minutesList, paceHours]);
  const summary = paceSummary(minutesList, paceHours || null);
  const mapMinutes = minutesList.reduce((sum, m) => sum + m, 0);
  // With no length set (say the AI sized the draft from scope alone), offer paces that fit the map as it is.
  const paceOptions = paceHours && targetWeeks ? [] : suggestPaces(mapMinutes, paceHours || null);
  // Realism checks run on whatever is on the page, so an AI draft is checked as soon as it's laid over.
  const warnings = useMemo(
    () =>
      realismWarnings({
        modules: modules.map(m => ({
          code: m.code,
          lessons: [
            ...m.lessonIds
              .map(id => lessons[id])
              .filter(Boolean)
              .map(l => ({ code: l.structured?.code, title: l.title, minutes: l.structured?.minutes ?? null })),
            ...(m.plannedLessons ?? []).map(p => ({ code: p.code, title: p.title, minutes: p.minutes })),
          ],
        })),
        paceHoursPerWeek: paceHours || null,
        targetWeeks: targetWeeks || null,
      }),
    [modules, lessons, paceHours, targetWeeks],
  );
  const plannedCount = modules.reduce((n, m) => n + (m.plannedLessons?.length ?? 0), 0);

  function change(fn: () => void) {
    fn();
    setDirty(true);
    setSaveMsg("");
  }

  function patchModule(index: number, patch: Partial<MapModule>) {
    change(() => setModules(prev => prev.map((m, i) => (i === index ? { ...m, ...patch } : m))));
  }

  function moveModule(index: number, by: -1 | 1) {
    change(() =>
      setModules(prev => {
        const next = [...prev];
        const [m] = next.splice(index, 1);
        next.splice(index + by, 0, m);
        return next;
      }),
    );
  }

  function removeModule(index: number) {
    const m = modules[index];
    if (m.lessonIds.length && !confirm(`Remove "${m.title}"? Its ${m.lessonIds.length} lessons stay in the course, unassigned.`)) return;
    change(() => setModules(prev => prev.filter((_, i) => i !== index)));
  }

  function addModule() {
    const n = modules.length + 1;
    change(() =>
      setModules(prev => [...prev, { id: crypto.randomUUID(), title: `Module ${n}`, code: `M${String(n).padStart(2, "0")}`, lessonIds: [], plannedLessons: [] }]),
    );
  }

  function patchPlanned(mi: number, li: number, patch: Partial<CourseMapLesson> | null) {
    const planned = [...(modules[mi].plannedLessons ?? [])];
    if (patch) planned[li] = { ...planned[li], ...patch };
    else planned.splice(li, 1);
    patchModule(mi, { plannedLessons: planned });
  }

  function addPlanned(mi: number) {
    const m = modules[mi];
    const n = m.lessonIds.length + (m.plannedLessons?.length ?? 0) + 1;
    patchModule(mi, { plannedLessons: [...(m.plannedLessons ?? []), { code: `${mi + 1}.${n}`, title: "New lesson", summary: "", minutes: 60 }] });
  }

  /** Step 1's course length: weeks × study hours a week. The AI draft is sized to it and the warnings check against it. */
  const targetHours = paceHours && targetWeeks ? paceHours * targetWeeks : 0;

  async function handleDraft() {
    if (dirty && !confirm("The draft replaces the map fields of matching modules on this page. Unsaved edits to those fields will be lost. Continue?")) return;
    setDrafting(true);
    setDraftError("");
    setDraftMsg("");
    setDraftWarnings([]);
    try {
      const res = await fetch("/api/ai/course-map", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId,
          totalHours: targetHours || undefined,
          modules: draftModules || undefined,
          lessonsPerModule: draftLessons || undefined,
          notes: draftNotes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Drafting failed.");
      const map = data.map as CourseMap;
      const laid = overlayMap(modules, map, () => crypto.randomUUID());
      const kept = laid.length - map.modules.length;
      setModules(laid);
      setPrerequisites(map.prerequisites);
      setCourseOutcomes(map.courseOutcomes.join("\n"));
      setDraftWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      setDirty(true);
      setSaveMsg("");
      setDraftMsg(
        `Draft loaded: ${map.modules.length} modules, ${map.modules.reduce((n, m) => n + m.lessons.length, 0)} lessons.` +
          (kept ? ` ${kept} existing module${kept === 1 ? "" : "s"} the draft didn't match ${kept === 1 ? "is" : "are"} kept at the end.` : "") +
          " Nothing is saved yet: review and edit below, then Save map.",
      );
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : "Drafting failed.");
    } finally {
      setDrafting(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setSaveError("");
    setSaveMsg("");
    try {
      // Create planned lessons first, one at a time, so their ids can go into the modules in order.
      // POST /api/lessons also adds each one to the course's lesson list.
      const saved: MapModule[] = [];
      const created: Lesson[] = [];
      for (const m of modules) {
        const newIds: string[] = [];
        for (const p of m.plannedLessons ?? []) {
          const res = await fetch("/api/lessons", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(lessonStub({ ...p, title: p.title.trim() || "Untitled lesson", summary: p.summary.trim() || p.title.trim() || "Lesson" }, courseId)),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(`Couldn't create lesson "${p.title}": ${data.error || res.status}`);
          newIds.push(data.id);
          created.push(data);
        }
        saved.push({ ...m, lessonIds: [...m.lessonIds, ...newIds], plannedLessons: [] });
      }
      // Keep the lessons made so far even if the course save below fails: a retry then won't duplicate them.
      setModules(saved);
      setLessons(prev => ({ ...prev, ...Object.fromEntries(created.map(l => [l.id, l])) }));

      const outcomesList = courseOutcomes.split("\n").map(o => o.trim()).filter(Boolean);
      const res = await fetch(`/api/courses/${courseId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modules: saved.map(toStoredModule),
          settings: {
            paceHoursPerWeek: paceHours || null,
            targetWeeks: targetWeeks || null,
            prerequisites: prerequisites.trim() || null,
            courseOutcomes: outcomesList.length ? outcomesList : null,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't save the map.");
      setCourse(data);
      setDirty(false);
      setDraftMsg("");
      setSaveMsg(created.length ? `Map saved. ${created.length} lessons created as drafts.` : "Map saved.");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Couldn't save the map.");
    } finally {
      setSaving(false);
    }
  }

  // Exports are built from the saved map, so they match what students see.
  const savedOutline = course ? courseMapOutline(course, lessons) : null;
  const mapDoc = course?.generated?.courseMap;
  const docStale = !!mapDoc && !!savedOutline && mapDoc.fingerprint !== courseMapFingerprint(savedOutline);
  const canExport = !!savedOutline && savedOutline.modules.length > 0 && !dirty;
  const fileBase = (course?.title || "course").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "course";

  async function handleDoc() {
    setExporting(true);
    setExportError("");
    try {
      const res = await fetch(`/api/courses/${courseId}/map-doc`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't make the Doc.");
      setCourse(prev => (prev ? { ...prev, generated: { ...prev.generated, courseMap: data.courseMap } } : prev));
      window.open(data.courseMap.url, "_blank", "noopener");
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Couldn't make the Doc.");
    } finally {
      setExporting(false);
    }
  }

  function handleMarkdown() {
    if (!savedOutline) return;
    const url = URL.createObjectURL(new Blob([courseMapMarkdown(savedOutline)], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileBase}-course-map.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handlePrint() {
    if (!savedOutline) return;
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(courseMapHtml(savedOutline).replace("</head>", "<style>body{font-family:system-ui,sans-serif;max-width:46rem;margin:2rem auto;line-height:1.45}</style></head>"));
    w.document.close();
    w.focus();
    w.print();
  }

  if (loading) return <div className="py-20 text-center text-sm" style={{ color: "var(--accent-text)" }}>Loading…</div>;
  if (loadError || !course) return <div className="py-20 text-center text-sm" style={{ color: "var(--danger-text)" }}>{loadError || "Course not found."}</div>;


  return (
    <div className="space-y-6 pb-24">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <Link href="/courses" className="hover:underline" style={{ color: "var(--accent-text)" }}>Courses</Link>
        <span style={{ color: "var(--border)" }}>/</span>
        <Link href={`/courses/${courseId}`} className="hover:underline" style={{ color: "var(--accent-text)" }}>{course.title}</Link>
        <span style={{ color: "var(--border)" }}>/</span>
        <span className="font-semibold" style={{ color: "var(--text-primary)" }}>Course Map</span>
      </div>

      <div>
        <h1 className="text-2xl font-bold" style={{ color: "var(--text-primary)" }}>Course Map</h1>
        <p className="text-sm mt-1" style={{ color: "var(--text-secondary)" }}>
          A course holds modules, one skill or topic each, and each module holds the lessons that teach it. Every module has an outcome, the evidence that
          proves it, and a pass rule. Students see all of this, with the pace guide, on the student view.
          {modules.length > 0 && ` ${modules.length} modules${summary ? `. ${summary}` : "."}`}
        </p>
        <div className="flex items-center gap-2 flex-wrap mt-3">
          <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>Export outline:</span>
          <button type="button" onClick={handleDoc} disabled={!canExport || exporting} className={smallButton}
            style={{ border: "1px solid var(--border)", color: "var(--accent-text)" }}>
            {exporting ? "Working…" : mapDoc ? (docStale ? "Update Google Doc" : "Google Doc (up to date)") : "Google Doc"}
          </button>
          {mapDoc && (
            <a href={mapDoc.url} target="_blank" rel="noopener noreferrer" className="text-[10px] font-semibold hover:underline" style={{ color: "var(--accent-text)" }}>Open Doc ↗</a>
          )}
          <button type="button" onClick={handleMarkdown} disabled={!canExport} className={smallButton} style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>Markdown</button>
          <button type="button" onClick={handlePrint} disabled={!canExport} className={smallButton} style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>Print / PDF</button>
          <span className="text-[10px]" style={{ color: docStale ? "#ff8c4a" : "var(--text-muted)" }}>
            {dirty
              ? "Save the map first: exports use the saved map."
              : docStale
                ? "The map changed after the Doc was made. Updating rewrites the same Doc, so shared links keep working."
                : mapDoc
                  ? "Updating rewrites the same Doc, so shared links keep working."
                  : "The Doc goes in the course's Drive folder."}
          </span>
        </div>
        {exportError && <p role="alert" className="text-xs mt-1" style={{ color: "var(--danger-text)" }}>{exportError}</p>}
      </div>

      {/* Step 1: course length and pace */}
      <div className="rounded-3xl p-6 space-y-4" style={card}>
        <p className={sectionHeading}>1 · Course length and pace</p>
        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
          How long a student should take, and the study time a week it&apos;s planned around. The AI sizes the draft to this, the timing warnings check against it,
          and students see the pace guide.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Study hours a week">
            <input type="number" min={1} max={80} placeholder="e.g. 10" value={paceHours} onChange={e => change(() => setPaceHours(e.target.value ? Math.max(1, Math.min(80, Number(e.target.value) || 1)) : ""))} className={inputClass} style={inputStyle} />
          </Field>
          <Field label="Finish in about" hint="(weeks)">
            <input type="number" min={1} max={260} placeholder="e.g. 12" value={targetWeeks} onChange={e => change(() => setTargetWeeks(e.target.value ? Math.max(1, Math.min(260, Number(e.target.value) || 1)) : ""))} className={inputClass} style={inputStyle} />
          </Field>
          <div className="text-xs self-end pb-1.5 space-y-0.5" style={{ color: "var(--text-secondary)" }}>
            <p className="font-semibold" style={{ color: "var(--text-primary)" }}>
              {targetHours ? `Course length: about ${targetHours} hours` : "Set both to give the course a length in hours."}
            </p>
            <p>{summary ? `The map now: ${summary.charAt(0).toLowerCase()}${summary.slice(1)}` : "The map has no lesson times yet."}</p>
          </div>
        </div>
        {paceOptions.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap text-xs" style={{ color: "var(--text-secondary)" }}>
            <span>Suggested pace for the map as it is (about {Math.round((mapMinutes / 60) * 10) / 10} hours):</span>
            {paceOptions.map(o => (
              <button key={o.hoursPerWeek} type="button" className={smallButton} style={{ border: "1px solid var(--border)", color: "var(--accent-text)" }}
                onClick={() => change(() => { setPaceHours(o.hoursPerWeek); setTargetWeeks(o.weeks); })}>
                {o.hoursPerWeek} h a week · {o.weeks} {o.weeks === 1 ? "week" : "weeks"}
              </button>
            ))}
            <span style={{ color: "var(--text-muted)" }}>You can change either number after.</span>
          </div>
        )}
        {warnings.some(x => x.module === null) && (
          <ul className="text-[11px] list-disc pl-4" style={{ color: "var(--warning-text, #d97706)" }}>
            {warnings.filter(x => x.module === null).map((x, i) => <li key={i}>⚠ {x.message}</li>)}
          </ul>
        )}
      </div>

      {/* Step 2: AI draft */}
      <div className="rounded-3xl p-6 space-y-4" style={card}>
        <p className={sectionHeading}>2 · Draft with AI <span className="normal-case tracking-normal font-normal" style={{ color: "var(--text-muted)" }}>(optional)</span></p>
        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
          {targetHours
            ? `Drafts about ${targetHours} hours of modules and lessons (step 1)`
            : "With no length in step 1, the AI sizes the course from its scope, and step 1 then suggests a pace. It drafts modules and lessons"}{" "}
          from the course title,
          description, subject, student level and sources in Course Settings, plus your notes. The draft fills step 3 for you to review; nothing is saved until
          Save map. Modules are matched by code, so drafting again updates them instead of adding copies, and a module that already has lessons keeps them.
        </p>
        <Field label="Notes" hint="(optional: topics to cover, tools, final project)">
          <textarea value={draftNotes} onChange={e => setDraftNotes(e.target.value)} rows={4} className={inputClass} style={inputStyle}
            placeholder="e.g. Students build a personal portfolio site across the course. Cover semantic HTML, accessibility, Flexbox, Grid, responsive design, Git and GitHub Pages." />
        </Field>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Modules" hint="(optional)">
            <input type="number" min={1} max={60} placeholder="AI decides" value={draftModules} onChange={e => setDraftModules(e.target.value ? Math.max(1, Math.min(60, Number(e.target.value) || 1)) : "")} className={inputClass} style={inputStyle} />
          </Field>
          <Field label="Lessons per module" hint="(optional)">
            <input type="number" min={1} max={7} placeholder="AI decides" value={draftLessons} onChange={e => setDraftLessons(e.target.value ? Math.max(1, Math.min(7, Number(e.target.value) || 1)) : "")} className={inputClass} style={inputStyle} />
          </Field>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <button type="button" onClick={handleDraft} disabled={drafting || !hasKey}
            className="rounded-full px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
            style={{ background: "var(--accent)" }}>
            {drafting ? "Drafting… (up to a minute or two)" : "Draft course map"}
          </button>
          {!hasKey && (
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
              Uses Claude. Add an Anthropic key in <Link href="/profile" className="underline">Profile</Link>. You can still write the map by hand below.
            </span>
          )}
        </div>
        {draftError && <p className="text-xs" style={{ color: "var(--danger-text)" }}>{draftError}</p>}
        {draftMsg && <p className="text-xs" style={{ color: "var(--accent-text)" }}>{draftMsg}</p>}
        {draftWarnings.length > 0 && (
          <div className="text-xs" style={{ color: "var(--danger-text)" }}>
            <p>The draft still breaks these rules. Fix them below before saving:</p>
            <ul className="list-disc pl-4">{draftWarnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </div>
        )}
      </div>

      {/* Step 3: modules and lessons */}
      <p className={sectionHeading}>3 · Modules and lessons</p>
      {/* Modules */}
      <div className="space-y-4">
        {modules.map((m, mi) => {
          const existing = m.lessonIds.map(id => lessons[id]).filter(Boolean);
          const minutes = minutesList[mi];
          const inherited = scaffoldLevelForModule(modules, mi - 1);
          const moduleIssues = issues.filter(x => x.module === mi);
          const moduleWarnings = warnings.filter(x => x.module === mi);
          return (
            <div key={m.id} className="rounded-3xl p-5 space-y-3" style={card}>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]" style={{ background: "var(--accent-bg)" }}>
                  Module {mi + 1}
                </span>
                <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                  {minutes > 0 ? `about ${formatMinutes(minutes)}` : "no lesson times yet"}
                  {pace[mi] && ` · on pace: done by about week ${pace[mi].byWeek}`}
                </span>
                <div className="ml-auto flex gap-1">
                  <button type="button" disabled={mi === 0} onClick={() => moveModule(mi, -1)} className={smallButton} style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }} aria-label="Move up">↑</button>
                  <button type="button" disabled={mi === modules.length - 1} onClick={() => moveModule(mi, 1)} className={smallButton} style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }} aria-label="Move down">↓</button>
                  <button type="button" onClick={() => removeModule(mi)} className={smallButton} style={{ color: "var(--danger-text)" }}>Remove</button>
                </div>
              </div>

              <div className="grid grid-cols-6 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <Field label="Code"><input value={m.code ?? ""} maxLength={20} onChange={e => patchModule(mi, { code: e.target.value })} placeholder="M01" className={inputClass} style={inputStyle} /></Field>
                </div>
                <div className="col-span-4 sm:col-span-3">
                  <Field label="Title"><input value={m.title} onChange={e => patchModule(mi, { title: e.target.value })} className={inputClass} style={inputStyle} /></Field>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Field label="Support">
                    <select value={m.scaffold ?? ""} onChange={e => patchModule(mi, { scaffold: (e.target.value || undefined) as ScaffoldLevel | undefined })} className={inputClass} style={inputStyle}>
                      <option value="">{mi === 0 ? "high (default)" : `same as before (${inherited})`}</option>
                      {LEVELS.map(l => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </Field>
                </div>
                <div className="col-span-4 sm:col-span-1">
                  <Field label="Phase"><input value={m.phase ?? ""} onChange={e => patchModule(mi, { phase: e.target.value })} placeholder="optional" className={inputClass} style={inputStyle} /></Field>
                </div>
              </div>
              <Field label="Outcome" hint="(By the end of this module, you can …)">
                <textarea value={m.outcome ?? ""} maxLength={300} rows={2} onChange={e => patchModule(mi, { outcome: e.target.value })} className={inputClass} style={inputStyle} />
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Required evidence">
                  <textarea value={m.requiredEvidence ?? ""} maxLength={1000} rows={2} onChange={e => patchModule(mi, { requiredEvidence: e.target.value })} className={inputClass} style={inputStyle} />
                </Field>
                <Field label="Pass rule">
                  <textarea value={m.threshold ?? ""} maxLength={300} rows={2} onChange={e => patchModule(mi, { threshold: e.target.value })} className={inputClass} style={inputStyle} />
                </Field>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>Lessons</p>
                {existing.map(l => (
                  <div key={l.id} className="flex items-center gap-2 text-xs" style={{ color: "var(--text-primary)" }}>
                    {l.structured?.code && <span className="font-mono text-[10px]" style={{ color: "var(--text-muted)" }}>{l.structured.code}</span>}
                    <Link href={`/lessons/${l.id}`} className="hover:underline">{l.title}</Link>
                    {l.structured?.minutes && <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>{l.structured.minutes} min</span>}
                    <Link href={`/courses/${courseId}/draft-lessons?lesson=${l.id}`} className="text-[10px] hover:underline" style={{ color: "var(--accent-text)" }}>
                      {l.structured?.objectives?.length ? "Redraft content" : "Draft content"}
                    </Link>
                  </div>
                ))}
                {(m.plannedLessons ?? []).map((p, li) => (
                  <div key={li} className="flex items-center gap-2">
                    <input value={p.code} aria-label="Lesson code" maxLength={20} onChange={e => patchPlanned(mi, li, { code: e.target.value })} className={`${inputClass} !w-16`} style={inputStyle} />
                    <input value={p.title} aria-label="Lesson title" title={p.summary} maxLength={200} onChange={e => patchPlanned(mi, li, { title: e.target.value })} className={inputClass} style={inputStyle} />
                    <input type="number" aria-label="Minutes" min={5} max={600} value={p.minutes} onChange={e => patchPlanned(mi, li, { minutes: Math.max(5, Math.min(600, Number(e.target.value) || 5)) })} className={`${inputClass} !w-20`} style={inputStyle} />
                    <span className="text-[10px] shrink-0" style={{ color: "var(--text-muted)" }}>min · new</span>
                    <button type="button" onClick={() => patchPlanned(mi, li, null)} className={smallButton} style={{ color: "var(--danger-text)" }} aria-label="Remove planned lesson">✕</button>
                  </div>
                ))}
                <button type="button" onClick={() => addPlanned(mi)} className={smallButton} style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>+ Plan a lesson</button>
                {existing.length > 0 && (
                  <Link href={`/courses/${courseId}/draft-lessons?module=${m.id}`} className={`${smallButton} ml-1 inline-block`} style={{ border: "1px solid var(--border)", color: "var(--accent-text)" }}>
                    Draft this module&apos;s lessons
                  </Link>
                )}
              </div>

              {moduleWarnings.length > 0 && (
                <ul className="text-[11px] list-disc pl-4" style={{ color: "var(--warning-text, #d97706)" }}>
                  {moduleWarnings.map((x, i) => <li key={i}>⚠ {x.message}</li>)}
                </ul>
              )}
              {moduleIssues.length > 0 && (
                <ul className="text-[11px] list-disc pl-4" style={{ color: "var(--text-muted)" }}>
                  {moduleIssues.map((x, i) => <li key={i}>{x.message}</li>)}
                </ul>
              )}
            </div>
          );
        })}
        <button type="button" onClick={addModule} className="rounded-full px-4 py-2 text-xs font-semibold transition hover:opacity-80"
          style={{ border: "1px solid var(--border)", color: "var(--text-secondary)", background: "var(--bg-card)" }}>
          + Add module
        </button>
        {issues.some(x => x.module === null) && (
          <ul className="text-[11px] list-disc pl-4" style={{ color: "var(--text-muted)" }}>
            {issues.filter(x => x.module === null).map((x, i) => <li key={i}>{x.message}</li>)}
          </ul>
        )}
      </div>

      {/* Step 4: Start Here */}
      <div className="rounded-3xl p-6 space-y-4" style={card}>
        <p className={sectionHeading}>4 · Start Here</p>
        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>What students read first, with the pace guide. AI drafts fill these too.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Prerequisites">
            <textarea value={prerequisites} maxLength={2000} rows={3} onChange={e => change(() => setPrerequisites(e.target.value))} className={inputClass} style={inputStyle} />
          </Field>
          <Field label="Course outcomes" hint="(one per line)">
            <textarea value={courseOutcomes} rows={3} onChange={e => change(() => setCourseOutcomes(e.target.value))} className={inputClass} style={inputStyle} />
          </Field>
        </div>
      </div>

      {/* Save bar */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 rounded-full px-4 py-2 flex items-center gap-3 shadow-lg" style={card}>
        <span className="text-xs" style={{ color: saveError ? "var(--danger-text)" : "var(--text-secondary)" }}>
          {saveError || saveMsg || [
            dirty ? `Unsaved changes${plannedCount ? ` · ${plannedCount} lessons to create` : ""}` : issues.length ? `${issues.length} things still missing` : "Map complete",
            warnings.length ? `${warnings.length} timing ${warnings.length === 1 ? "warning" : "warnings"}` : null,
          ].filter(Boolean).join(" · ")}
        </span>
        <button type="button" onClick={handleSave} disabled={saving || !dirty}
          className="rounded-full px-4 py-1.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50" style={{ background: "var(--accent)" }}>
          {saving ? "Saving…" : "Save map"}
        </button>
      </div>
    </div>
  );
}
