"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { DEFAULT_COURSE_SETTINGS } from "@/types/course";
import type { CourseSettings } from "@/types/course";
import { resolveSections } from "@/lib/sections";
import SectionsEditor from "@/components/SectionsEditor";
import { clearDraft } from "@/lib/draftStorage";
import { useDraftAutosave, useDraftRestore } from "@/hooks/useDraftAutosave";
import { useDiscardDraftOnLeave } from "@/hooks/useDiscardDraftOnLeave";

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const TERM_YEARS: number[] = Array.from({ length: 21 }, (_, i) => 2040 - i);

const inputClass = "w-full rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] transition placeholder:text-[var(--text-muted)]";
const inputStyle = { background: "var(--bg-card-hover)", color: "var(--text-primary)", border: "1px solid var(--border)" };
const sectionHeading = "text-xs font-semibold uppercase tracking-widest text-[var(--accent-text)] mb-3";

interface NewCourseDraft {
  title: string;
  description: string;
  gradeLevel: string;
  termMonth: string;
  termYear: string;
  semester: string;
  settings: CourseSettings;
}

export default function NewCoursePage() {
  useSession({ required: true });
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [gradeLevel, setGradeLevel] = useState("");
  const [termMonth, setTermMonth] = useState("");
  const [termYear, setTermYear] = useState("");
  const [semester, setSemester] = useState("");
  const [settings, setSettings] = useState<CourseSettings>(DEFAULT_COURSE_SETTINGS);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const draftKey = "course:new";
  useDraftRestore<NewCourseDraft>(draftKey, (draft) => {
    setTitle(draft.title);
    setDescription(draft.description);
    setGradeLevel(draft.gradeLevel);
    setTermMonth(draft.termMonth);
    setTermYear(draft.termYear);
    setSemester(draft.semester);
    setSettings(draft.settings);
  });
  useDraftAutosave<NewCourseDraft>(draftKey, {
    title, description, gradeLevel, termMonth, termYear, semester, settings,
  });
  const isDirty = !!(title.trim() || description.trim() || gradeLevel.trim() || termMonth || termYear || semester.trim())
    || JSON.stringify(settings) !== JSON.stringify(DEFAULT_COURSE_SETTINGS);
  // Leaving the page (Cancel, Back, or any nav link) discards the draft; links and Back ask first.
  const confirmLeave = useDiscardDraftOnLeave(draftKey, isDirty && !saving);

  function patchSettings(patch: Partial<CourseSettings>) {
    setSettings((prev) => ({ ...prev, ...patch }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) { setError("Title is required."); return; }
    if (!termMonth || !termYear) { setError("Term month and year are required."); return; }
    setSaving(true);
    setError("");
    const res = await fetch("/api/courses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: title.trim(), description, gradeLevel, term: `${termMonth} ${termYear}`, semester: semester.trim() || undefined, settings, lessonIds: [] }),
    });
    if (!res.ok) {
      const d = await res.json();
      setError(d.error || "Failed to create course.");
      setSaving(false);
      return;
    }
    const course = await res.json();
    clearDraft(draftKey);
    await fetch(`/api/courses/${course.id}/folder`, { method: "POST" }).catch(() => {});
    router.push(`/courses/${course.id}`);
  }

  return (
    <div>
      <div className="mb-6">
        <button onClick={() => { if (confirmLeave()) router.push("/courses"); }} className="text-sm text-[var(--accent-text)] hover:underline mb-3 block">
          ← Back to Courses
        </button>
        <h1 className="text-2xl font-bold" style={{ color: "var(--text-primary)" }}>New Course</h1>
        <p className="text-sm mt-1" style={{ color: "var(--text-secondary)" }}>
          Set up a course with its own independent generation settings.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">

        <div className="rounded-3xl p-6 space-y-4" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
          <p className={sectionHeading}>Course Info</p>

          <div>
            <label htmlFor="courses-new-title" className="block text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
              Title <span className="text-[var(--danger-text)]">*</span>
            </label>
            <input id="courses-new-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. English 9, Medical Terminology" className={inputClass} style={inputStyle} />
          </div>

          <div>
            <label htmlFor="courses-new-description" className="block text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Description</label>
            <textarea id="courses-new-description" value={description} onChange={(e) => setDescription(e.target.value)}
              rows={3} placeholder="Brief summary of what this course covers…" className={inputClass} style={inputStyle} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="courses-new-grade-level" className="block text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Grade Level</label>
              <input id="courses-new-grade-level" type="text" value={gradeLevel} onChange={(e) => setGradeLevel(e.target.value)}
                placeholder="e.g. 9th Grade, College, Adult Ed" className={inputClass} style={inputStyle} />
            </div>
            <div>
              <label htmlFor="courses-new-term" className="block text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                Term <span style={{ color: "var(--danger-text)" }}>*</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <select id="courses-new-term" value={termMonth} onChange={(e) => setTermMonth(e.target.value)} className={inputClass} style={inputStyle}>
                  <option value="">Month</option>
                  {MONTHS.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
                <select aria-label="Term year" value={termYear} onChange={(e) => setTermYear(e.target.value)} className={inputClass} style={inputStyle}>
                  <option value="">Year</option>
                  {TERM_YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
            </div>
          </div>
          <div>
            <label htmlFor="courses-new-semester-optional" className="block text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
              Semester <span className="font-normal text-xs" style={{ color: "var(--text-muted)" }}>(optional)</span>
            </label>
            <input id="courses-new-semester-optional" type="text" value={semester} onChange={(e) => setSemester(e.target.value)}
              placeholder="e.g. Spring, Fall, Semester 1" className={inputClass} style={inputStyle} />
          </div>
        </div>

        <div className="rounded-3xl p-6 space-y-4" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
          <p className={sectionHeading}>Generation Settings</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="courses-new-industry" className="block text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Industry</label>
              <input id="courses-new-industry" type="text" value={settings.industry} onChange={(e) => patchSettings({ industry: e.target.value })}
                placeholder="e.g. Education, Healthcare, Business" className={inputClass} style={inputStyle} />
            </div>
            <div>
              <label htmlFor="courses-new-subject-area" className="block text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Subject Area</label>
              <input id="courses-new-subject-area" type="text" value={settings.subject} onChange={(e) => patchSettings({ subject: e.target.value })}
                placeholder="e.g. English Literature, Nursing 101" className={inputClass} style={inputStyle} />
            </div>
          </div>

          <div>
            <label htmlFor="courses-new-student-level" className="block text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Student Level</label>
            <select id="courses-new-student-level" value={settings.studentLevel}
              onChange={(e) => patchSettings({ studentLevel: e.target.value as CourseSettings["studentLevel"] })}
              className={inputClass} style={inputStyle}>
              <option value="">— Not specified —</option>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
          </div>

          <div>
            <label htmlFor="courses-new-default-sources" className="block text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Default Sources</label>
            <p className="text-xs mb-1.5" style={{ color: "var(--text-muted)" }}>Pre-filled in every new lesson in this course. One URL per line.</p>
            <textarea id="courses-new-default-sources" value={settings.defaultSources} onChange={(e) => patchSettings({ defaultSources: e.target.value })}
              rows={4} placeholder={"https://www.khanacademy.org/\nhttps://www.britannica.com/"}
              className={`${inputClass} font-mono`} style={inputStyle} />
          </div>

          <div>
            <label htmlFor="courses-new-slides-template-url-optional" className="block text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
              Slides Template URL <span className="font-normal" style={{ color: "var(--text-muted)" }}>(optional)</span>
            </label>
            <input id="courses-new-slides-template-url-optional" type="url" value={settings.defaultTemplateUrl}
              onChange={(e) => patchSettings({ defaultTemplateUrl: e.target.value })}
              placeholder="https://docs.google.com/presentation/d/…" className={inputClass} style={inputStyle} />
          </div>
        </div>

        <div className="rounded-3xl p-6 space-y-4" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
          <p className={sectionHeading}>Lesson sections</p>
          <SectionsEditor
            value={resolveSections({ course: { settings } })}
            onChange={sections => patchSettings({ sections })}
          />
        </div>

        {error && <p role="alert" className="text-sm text-[var(--danger-text)]">{error}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={() => router.push("/courses")}
            className="rounded-full px-5 py-2.5 text-sm font-semibold transition hover:bg-[var(--bg-card-hover)]"
            style={{ border: "1px solid var(--border)", color: "var(--text-primary)" }}>
            Cancel
          </button>
          <button type="submit" disabled={saving}
            className="flex-1 rounded-full bg-gradient-to-r from-[#ff8c4a] to-[#e55a1e] px-5 py-2.5 text-sm font-semibold text-[#0a0b13] hover:opacity-90 disabled:opacity-50 transition shadow">
            {saving ? "Creating…" : "Create Course"}
          </button>
        </div>
      </form>
    </div>
  );
}
