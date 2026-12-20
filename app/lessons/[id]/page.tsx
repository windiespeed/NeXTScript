"use client";

import LessonExercises from "@/components/LessonExercises";
import LessonDemoVideos from "@/components/LessonDemoVideos";
import { useCallback, useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import Link from "next/link";
import type { Lesson, LessonResource } from "@/types/lesson";
import type { SavedProject } from "@/types/project";
import { requiredDocs, statusFromDocs, docsSummary, type LessonStatus } from "@/lib/lessonStatus";
import type { Course, CourseModule } from "@/types/course";
import Dialog from "@/components/ui/Dialog";
import { guideFingerprint, quizFingerprint } from "@/lib/curriculum/guide";
import { lessonToAst } from "@/lib/curriculum/deck";
import { presentParts } from "@/lib/curriculum/lessonDraft";
import LessonDraftPreview from "@/components/LessonDraftPreview";

const cardClass = "rounded-3xl p-5 space-y-4";
const cardStyle = { background: "var(--bg-card)", border: "1px solid var(--border)" };
const sectionLabel = "text-xs font-semibold uppercase tracking-widest text-[var(--accent-text)]";
const inputClass = "w-full rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] transition placeholder:text-[var(--text-muted)]";
const inputStyle = { background: "var(--bg-card-hover)", color: "var(--text-primary)", border: "1px solid var(--border)" };

const TYPE_COLORS: Record<string, { bg: string; text: string }> = {
  lesson:     { bg: "rgba(12,192,223,0.12)",  text: "var(--accent-text)" },
  practice:   { bg: "var(--accent-purple-bg)", text: "var(--accent-purple)" },
  project:    { bg: "rgba(255,140,74,0.12)",  text: "var(--warning-text)" },
  assessment: { bg: "rgba(45,212,160,0.12)",  text: "var(--success-text)" },
  review:     { bg: "var(--bg-card-hover)",   text: "var(--text-muted)" },
};

const RESOURCE_ICON: Record<LessonResource["type"], React.ReactNode> = {
  doc: <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>,
  sheet: <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/></svg>,
  slides: <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>,
  form: <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>,
  link: <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>,
  pdf: <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>,
  image: <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>,
  other: <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>,
};

const RESOURCE_COLOR: Record<LessonResource["type"], string> = {
  doc: "#0cc0df", sheet: "#2dd4a0", slides: "var(--accent-purple)",
  form: "#ff8c4a", link: "var(--text-secondary)", pdf: "#ef4444",
  image: "#ff8c4a", other: "var(--text-muted)",
};

export default function LessonHubPage() {
  useSession({ required: true });
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [lesson, setLesson] = useState<Lesson | null>(null);
  // Stable, so the Demo Videos row's polling effect doesn't restart on every render.
  const setDemoVideos = useCallback((demoVideos: Lesson["demoVideos"]) => {
    setLesson(prev => (prev ? { ...prev, demoVideos } : prev));
  }, []);
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [course, setCourse] = useState<Course | null>(null);
  const [courseModules, setCourseModules] = useState<CourseModule[]>([]);
  const [allCourses, setAllCourses] = useState<Course[]>([]);
  const [assigningCourse, setAssigningCourse] = useState(false);
  const [loading, setLoading] = useState(true);

  const [hasAiKey, setHasAiKey] = useState(false);

  // Add resource state
  const [addingLink, setAddingLink] = useState(false);
  const [linkLabel, setLinkLabel] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkType, setLinkType] = useState<LessonResource["type"]>("link");
  const [savingLink, setSavingLink] = useState(false);

  // Add resource dropdown
  const [addResourceOpen, setAddResourceOpen] = useState(false);

  // Add blank doc state
  const [addingBlankDoc, setAddingBlankDoc] = useState(false);
  const [blankDocName, setBlankDocName] = useState("");
  const [blankDocType, setBlankDocType] = useState<"doc" | "sheet" | "slides">("doc");
  const [savingBlankDoc, setSavingBlankDoc] = useState(false);

  // Edit metadata state
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaTitle, setMetaTitle] = useState("");
  const [metaSubtitle, setMetaSubtitle] = useState("");
  const [metaTopics, setMetaTopics] = useState("");
  const [metaDeadline, setMetaDeadline] = useState("");
  const [metaType, setMetaType] = useState("lesson");
  const [savingMeta, setSavingMeta] = useState(false);

  // Overview Doc generation — always single-instance (deleted + replaced), built from
  // whichever decks/quizzes are selected here rather than the lesson's own content fields.
  const [overviewModalOpen, setOverviewModalOpen] = useState(false);
  const [selectedDeckIds, setSelectedDeckIds] = useState<Set<string>>(new Set());
  const [selectedQuizIds, setSelectedQuizIds] = useState<Set<string>>(new Set());
  const [generatingOverview, setGeneratingOverview] = useState(false);
  const [overviewError, setOverviewError] = useState("");

  // Header actions
  const [editMenuOpen, setEditMenuOpen] = useState(false);
  const [publishMenuOpen, setPublishMenuOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishMsg, setPublishMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [savingRelease, setSavingRelease] = useState(false);

  // The course's lessons, for Previous / Next navigation.
  const [courseLessons, setCourseLessons] = useState<Pick<Lesson, "id" | "title">[]>([]);
  const [makingOutput, setMakingOutput] = useState<"guide" | "quiz" | "deck" | null>(null);
  const [outputError, setOutputError] = useState("");
  const [showContent, setShowContent] = useState(false);

  useEffect(() => {
    // Moving to another lesson (Previous / Next) reuses this page, so clear per-lesson UI state.
    setLoading(true);
    setPublishMsg(null);
    setEditMenuOpen(false);
    setPublishMenuOpen(false);
    setAddingLink(false);
    setAddingBlankDoc(false);
    Promise.all([
      fetch(`/api/lessons/${id}`).then(r => r.ok ? r.json() : null),
      fetch("/api/projects").then(r => r.json()),
      fetch("/api/courses").then(r => r.json()),
      fetch("/api/user/settings").then(r => r.json()),
      // This lesson's decks (drafts included), from the route that also moves an older lesson's
      // single deck into the several-decks model, so they win over the copies in /api/projects.
      fetch(`/api/lessons/${id}/decks`).then(r => r.ok ? r.json() : null).catch(() => null),
    ]).then(([lessonData, projectData, coursesData, settings, deckData]) => {
      setAllCourses(Array.isArray(coursesData) ? coursesData : []);
      setHasAiKey(settings.hasKey ?? false);
      setLesson(lessonData);
      const all: SavedProject[] = Array.isArray(projectData) ? projectData : [];
      setProjects(Array.isArray(deckData)
        ? [...(deckData as SavedProject[]), ...all.filter(p => !(p.type === "deck" && (p.lessonId === id || p.lessonIds?.includes(id))))]
        : all);

      if (lessonData?.courseId) {
        fetch(`/api/courses/${lessonData.courseId}`).then(r => r.json()).then(c => {
          setCourse(c);
          setCourseModules(Array.isArray(c?.modules) ? c.modules : []);
        }).catch(() => {});
      } else {
        setCourse(null);
        setCourseModules([]);
      }
      setLoading(false);
    });
  }, [id]);

  const lessonCourseId = lesson?.courseId;
  useEffect(() => {
    if (!lessonCourseId) { setCourseLessons([]); return; }
    fetch(`/api/lessons?courseId=${lessonCourseId}`)
      .then(r => r.ok ? r.json() : [])
      .then(data => setCourseLessons(Array.isArray(data) ? data.map((l: Lesson) => ({ id: l.id, title: l.title })) : []))
      .catch(() => setCourseLessons([]));
  }, [lessonCourseId]);

  function startEditMeta() {
    if (!lesson) return;
    setMetaTitle(lesson.title);
    setMetaSubtitle(lesson.subtitle ?? "");
    setMetaTopics(lesson.topics ?? "");
    setMetaDeadline(lesson.deadline ?? "");
    setMetaType(lesson.lessonType ?? "lesson");
    setEditingMeta(true);
  }

  async function saveMeta() {
    setSavingMeta(true);
    try {
      const res = await fetch(`/api/lessons/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: metaTitle, subtitle: metaSubtitle, topics: metaTopics, deadline: metaDeadline, lessonType: metaType }),
      });
      if (!res.ok) throw new Error("Save failed");
      const updated = await res.json();
      setLesson(updated);
      setEditingMeta(false);
    } catch {
      alert("Failed to save changes.");
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleAddLink() {
    if (!linkLabel.trim() || !linkUrl.trim()) return;
    setSavingLink(true);
    try {
      const res = await fetch(`/api/lessons/${id}/resources`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: linkLabel, url: linkUrl, type: linkType }),
      });
      const resource = await res.json();
      setLesson(prev => prev ? { ...prev, resources: [...(prev.resources ?? []), resource] } : prev);
      setLinkLabel(""); setLinkUrl(""); setLinkType("link"); setAddingLink(false);
    } catch {
      alert("Failed to add link.");
    } finally {
      setSavingLink(false);
    }
  }

  async function handleCreateBlankDoc() {
    if (!blankDocName.trim()) return;
    setSavingBlankDoc(true);
    try {
      const res = await fetch(`/api/lessons/${id}/blank-doc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: blankDocName, docType: blankDocType }),
      });
      const resource = await res.json();
      setLesson(prev => prev ? { ...prev, resources: [...(prev.resources ?? []), resource] } : prev);
      setBlankDocName(""); setAddingBlankDoc(false);
    } catch {
      alert("Failed to create document.");
    } finally {
      setSavingBlankDoc(false);
    }
  }

  async function handleAssignCourse(newCourseId: string | null) {
    setAssigningCourse(false);
    if (!lesson) return;
    const oldCourseId = lesson.courseId;
    if (oldCourseId === (newCourseId ?? undefined)) return;

    await fetch(`/api/lessons/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId: newCourseId ?? null, released: false }),
    });

    if (oldCourseId) {
      const oldCourse = allCourses.find(c => c.id === oldCourseId);
      if (oldCourse) {
        await fetch(`/api/courses/${oldCourseId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lessonIds: oldCourse.lessonIds.filter(lid => lid !== id) }),
        });
      }
    }

    if (newCourseId) {
      const newCourse = allCourses.find(c => c.id === newCourseId);
      if (newCourse && !newCourse.lessonIds.includes(id)) {
        await fetch(`/api/courses/${newCourseId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lessonIds: [...newCourse.lessonIds, id] }),
        });
      }
      const fetchedCourse = await fetch(`/api/courses/${newCourseId}`).then(r => r.json());
      setCourse(fetchedCourse);
      setCourseModules(Array.isArray(fetchedCourse?.modules) ? fetchedCourse.modules : []);
    } else {
      setCourse(null);
      setCourseModules([]);
    }

    setLesson(prev => prev ? { ...prev, courseId: newCourseId ?? undefined, released: false } : prev);
  }

  async function handleDeleteResource(rid: string) {
    await fetch(`/api/lessons/${id}/resources/${rid}`, { method: "DELETE" });
    setLesson(prev => prev ? { ...prev, resources: (prev.resources ?? []).filter(r => r.id !== rid) } : prev);
  }

  async function handleDeleteProject(projectId: string, label: string) {
    if (!confirm(`Delete "${label}"? This also removes the file from Google Drive.`)) return;
    const res = await fetch(`/api/projects/${projectId}`, { method: "DELETE" });
    if (res.ok) setProjects(prev => prev.filter(p => p.id !== projectId));
  }

  async function handleRenameProject(projectId: string, newTitle: string): Promise<boolean> {
    const trimmed = newTitle.trim();
    if (!trimmed) return false;
    const res = await fetch(`/api/projects/${projectId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: trimmed }),
    });
    if (!res.ok) return false;
    setProjects(prev => prev.map(p => p.id === projectId ? { ...p, title: trimmed } : p));
    return true;
  }

  // Publish to Google Classroom: same route and messages as the course page's Publish button.
  async function handlePublish() {
    setPublishMenuOpen(false);
    if (!lesson?.courseId || !course?.googleClassroomId) {
      setPublishMsg({ text: lesson?.courseId ? "Link a Google Classroom in Course Settings first." : "Add this lesson to a course with a linked Google Classroom first.", ok: false });
      return;
    }
    setPublishing(true);
    setPublishMsg(null);
    try {
      const moduleName = courseModules.find(m => m.lessonIds.includes(id))?.title;
      const res = await fetch("/api/classroom/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lessonIds: [id], courseId: lesson.courseId, moduleName }),
      });
      const data = await res.json();
      const result = Array.isArray(data.results) ? data.results.find((r: { lessonId: string }) => r.lessonId === id) : undefined;
      if (!res.ok || (result && !result.ok)) throw new Error(result?.error || data.error || "Publish failed.");
      await setLessonFlags({ publishedToClassroom: true });
      const skipped: string[] = result?.skipped ?? [];
      setPublishMsg(skipped.length
        ? { text: `Posted to Classroom as a draft without its ${skipped.join(" and ")} (not found in your Google Drive, or you don't have access).`, ok: false }
        : { text: "Posted to Classroom as a draft.", ok: true });
    } catch (e: any) {
      setPublishMsg({ text: e.message || "Publish failed.", ok: false });
    } finally {
      setPublishing(false);
    }
  }

  async function setLessonFlags(patch: Partial<Pick<Lesson, "released" | "publishedToClassroom">>) {
    const before = lesson;
    setLesson(prev => prev ? { ...prev, ...patch } : prev);
    const res = await fetch(`/api/lessons/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      setLesson(before);
      alert("Couldn't save that change. Try again.");
    }
  }

  async function toggleReleased() {
    if (!lesson) return;
    setSavingRelease(true);
    await setLessonFlags({ released: !lesson.released });
    setSavingRelease(false);
  }

  if (loading) return <p className="text-sm text-[var(--accent-text)] mt-10">Loading…</p>;
  if (!lesson) return <p className="text-sm text-[var(--danger-text)] mt-10">Lesson not found.</p>;

  const currentModule = courseModules.find(m => m.lessonIds.includes(id));
  const backHref = lesson.courseId ? `/courses/${lesson.courseId}` : "/courses";

  // A lesson can have several decks, each opened in Notes to Slides on its own (lib/lessonDecks.ts).
  // Older exports of a lesson's former single deck are kept, but listed apart as earlier versions.
  const allDecks = projects.filter(p => p.type === "deck" && (p.lessonId === id || p.lessonIds?.includes(id)));
  const decks = allDecks.filter(d => !d.earlierVersion);
  const earlierDecks = allDecks.filter(d => d.earlierVersion);
  const exportedDecks = decks.filter(d => d.url && d.status !== "draft");
  const quizProjects = projects.filter(p => p.type === "form" && p.isQuiz && (p.lessonId === id || p.lessonIds?.includes(id)));
  const quizDrafts = quizProjects.filter(p => p.status === "draft");
  const quizGenerated = quizProjects.filter(p => p.status === "generated" || (!p.status && p.url));
  // A lesson with structured content works from it: its content is drafted from the course map, and
  // its guide and quiz are made from that content. The prose-era rows step aside.
  const isStructured = !!lesson.structured;
  // Quizzes made on the Quizzes page (including ones covering several lessons).
  const quizList = () => (
    <>
      {[...quizDrafts, ...quizGenerated].map(q => (
        <DocRow key={q.id} icon={RESOURCE_ICON.form} color="#ff8c4a"
          label={q.title}
          sublabel={`${q.status === "draft" ? "Draft · " : ""}${isMultiLesson(q) ? `Covers ${q.lessonIds!.length} lessons` : "This lesson only"}`}
          url={q.status === "draft" ? undefined : q.url}
          editHref={`/quizzes/${q.id}`} editLabel={q.status === "draft" && isMultiLesson(q) ? "Edit & Generate" : "Edit"}
          onDelete={() => handleDeleteProject(q.id, q.title)}
          onRename={newTitle => handleRenameProject(q.id, newTitle)} />
      ))}
    </>
  );
  const draftHref = lesson.courseId ? `/courses/${lesson.courseId}/draft-lessons?lesson=${id}` : undefined;
  const isMultiLesson = (p: typeof projects[0]) => Array.isArray(p.lessonIds) && p.lessonIds.length > 1;
  const typeColors = TYPE_COLORS[lesson.lessonType ?? "lesson"];
  const overviewSources = [...quizDrafts, ...quizGenerated];

  function openOverviewModal() {
    // Defaults to everything currently available, so generating with no manual changes
    // reproduces roughly today's "include everything" behavior.
    setSelectedDeckIds(new Set(decks.map(d => d.id)));
    setSelectedQuizIds(new Set(overviewSources.map(q => q.id)));
    setOverviewError("");
    setOverviewModalOpen(true);
  }

  function toggleDeckSelection(deckId: string) {
    setSelectedDeckIds(prev => {
      const next = new Set(prev);
      next.has(deckId) ? next.delete(deckId) : next.add(deckId);
      return next;
    });
  }

  function toggleQuizSelection(quizId: string) {
    setSelectedQuizIds(prev => {
      const next = new Set(prev);
      next.has(quizId) ? next.delete(quizId) : next.add(quizId);
      return next;
    });
  }

  // Student guide and lesson quiz, made from the lesson's structured content.

  /** Makes a draft deck from the lesson's teaching blocks and opens it in Notes to Slides to review and export. */
  async function handleMakeDeck() {
    if (!lesson) return;
    const ast = lessonToAst(lesson, { courseTitle: course?.title });
    if (!ast) return;
    setMakingOutput("deck");
    setOutputError("");
    try {
      const res = await fetch(`/api/lessons/${id}/decks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ast }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't make the deck.");
      router.push(`/ingest?lessonId=${id}&deckId=${data.id}`);
    } catch (err) {
      setOutputError(err instanceof Error ? err.message : "Couldn't make the deck.");
      setMakingOutput(null);
    }
  }

  async function handleMakeOutput(kind: "guide" | "quiz") {
    setMakingOutput(kind);
    setOutputError("");
    try {
      const res = await fetch(`/api/lessons/${id}/${kind === "guide" ? "guide" : "quiz-form"}`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      setLesson(prev => prev ? { ...prev, generated: { ...prev.generated, [kind]: data[kind] } } : prev);
    } catch (err) {
      setOutputError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setMakingOutput(null);
    }
  }

  async function handleGenerateOverview() {
    setGeneratingOverview(true);
    setOverviewError("");
    try {
      const res = await fetch(`/api/lessons/${id}/overview-doc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deckIds: Array.from(selectedDeckIds), quizIds: Array.from(selectedQuizIds) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to generate the Overview Doc.");
      setLesson(prev => prev ? { ...prev, overviewUrl: data.url } : prev);
      setOverviewModalOpen(false);
    } catch (err: any) {
      setOverviewError(err.message || "Failed to generate the Overview Doc.");
    } finally {
      setGeneratingOverview(false);
    }
  }

  const fmtDate = (iso?: string) => iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
  const fmtDateTime = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  // A date-only deadline ("2026-11-20") is parsed as local midnight so it doesn't shift a day.
  const dueLabel = lesson.deadline ? fmtDate(/^\d{4}-\d{2}-\d{2}$/.test(lesson.deadline) ? `${lesson.deadline}T00:00:00` : lesson.deadline) : "";
  // Worked out here too (not only by the API), so making a document on this page updates it at once.
  const docs = requiredDocs(lesson, projects);
  const statusBadge = STATUS_BADGE[statusFromDocs(docs)];
  const canPublish = !!lesson.courseId && !!course?.googleClassroomId;
  const hasSlides = decks.length > 0;
  const hasBlocks = !!lesson.structured?.blocks?.length;
  const slidesStatus = decks.length > 1
    ? { label: `${decks.length} decks`, color: exportedDecks.length ? "var(--success-text)" : "var(--warning-text)" }
    : exportedDecks.length ? { label: "Exported", color: "var(--success-text)" }
    : decks.length ? { label: "Draft", color: "var(--warning-text)" } : { label: "Not started", color: "var(--text-muted)" };
  const quizStatus = quizGenerated.length > 0
    ? { label: quizProjects.length > 1 ? `${quizProjects.length} quizzes` : "Created", color: "var(--success-text)" }
    : quizDrafts.length > 0 ? { label: "Draft", color: "var(--warning-text)" } : { label: "Not started", color: "var(--text-muted)" };

  // Same order as the course page: each module's lessons in module order, then the unassigned
  // lessons (in the order the course page saved for them, if any), so Next walks across modules.
  const lessonOrder = (() => {
    if (!lesson.courseId || courseLessons.length === 0) return [];
    const byId = new Map(courseLessons.map(l => [l.id, l]));
    const inModules = courseModules.flatMap(m => m.lessonIds.filter(lid => byId.has(lid)).map(lid => ({ ...byId.get(lid)!, moduleTitle: m.title })));
    const assigned = new Set(inModules.map(l => l.id));
    let savedOrder: string[] = [];
    try { savedOrder = JSON.parse(localStorage.getItem(`sort-unassigned-${lesson.courseId}`) ?? "[]"); } catch {}
    const unassigned = courseLessons.filter(l => !assigned.has(l.id));
    const rank = (lid: string) => { const i = savedOrder.indexOf(lid); return i === -1 ? Number.MAX_SAFE_INTEGER : i; };
    const unassignedSorted = unassigned
      .map((l, i) => ({ l, i }))
      .sort((a, b) => rank(a.l.id) - rank(b.l.id) || a.i - b.i)
      .map(({ l }) => ({ ...l, moduleTitle: courseModules.length ? "Unassigned" : undefined as string | undefined }));
    return [...inModules, ...unassignedSorted];
  })();
  const orderIndex = lessonOrder.findIndex(l => l.id === id);
  const prevLesson = orderIndex > 0 ? lessonOrder[orderIndex - 1] : null;
  const nextLesson = orderIndex >= 0 && orderIndex < lessonOrder.length - 1 ? lessonOrder[orderIndex + 1] : null;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <button onClick={() => router.push(backHref)} className="text-sm text-[var(--accent-text)] hover:underline">
          ← {lesson.courseId ? "Back to Course" : "Back to Courses"}
        </button>
        {orderIndex >= 0 && lessonOrder.length > 1 && (
          <div className="flex items-center gap-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
            <StepLink lesson={prevLesson} dir="prev" />
            <span className="px-1 tabular-nums">Lesson {orderIndex + 1} of {lessonOrder.length}</span>
            <StepLink lesson={nextLesson} dir="next" />
          </div>
        )}
      </div>

      {/* ── Header: where it lives, title + status, actions ─────────────── */}
      <div className="rounded-3xl p-4 sm:p-5" style={cardStyle}>
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              {/* Course assignment badge / dropdown */}
              <div className="relative">
                <button
                  onClick={() => setAssigningCourse(v => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-lg transition hover:opacity-80"
                  style={course
                    ? { background: "var(--accent-purple-bg)", color: "var(--accent-purple)" }
                    : { background: "var(--bg-card-hover)", color: "var(--text-muted)", border: "1px dashed var(--border)" }
                  }
                >
                  {course ? course.title : "No course"}
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                </button>
                {assigningCourse && (
                  <>
                  <div className="fixed inset-0 z-20" onClick={() => setAssigningCourse(false)} />
                  <div className="absolute left-0 top-full mt-1 z-30 rounded-2xl overflow-hidden min-w-[200px] max-w-[calc(100vw-2rem)]" style={{ background: "var(--bg-card)", border: "1px solid var(--border)", boxShadow: "var(--shadow-float)" }}>
                    <button
                      onClick={() => handleAssignCourse(null)}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-[var(--bg-card-hover)] transition"
                      style={{ color: !lesson.courseId ? "var(--accent-purple)" : "var(--text-muted)", fontWeight: !lesson.courseId ? 600 : 400 }}
                    >
                      {!lesson.courseId ? "✓ " : ""}No course
                    </button>
                    {allCourses.map(c => (
                      <button
                        key={c.id}
                        onClick={() => handleAssignCourse(c.id)}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-[var(--bg-card-hover)] transition"
                        style={{ color: lesson.courseId === c.id ? "var(--accent-purple)" : "var(--text-primary)", fontWeight: lesson.courseId === c.id ? 600 : 400 }}
                      >
                        {lesson.courseId === c.id ? "✓ " : ""}{c.title}
                      </button>
                    ))}
                  </div>
                  </>
                )}
              </div>
              {currentModule && (
                <>
                  <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>/</span>
                  <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>{currentModule.title}</span>
                </>
              )}
            </div>
            <h1 className="text-2xl font-bold leading-snug" style={{ color: "var(--text-primary)" }}>{lesson.title}</h1>
            {lesson.subtitle && <p className="text-sm mt-0.5" style={{ color: "var(--text-secondary)" }}>{lesson.subtitle}</p>}
            <div className="flex flex-wrap items-center gap-1.5 mt-3">
              <span title={docsSummary(docs)}><Badge label={statusBadge.label} color={statusBadge.color} /></span>
              {lesson.lessonType && <Badge label={lesson.lessonType} color={typeColors.text} bg={typeColors.bg} capitalize />}
              {lesson.released && <Badge label="Released in NeXTBox" color="var(--success-text)" bg="rgba(45,212,160,0.12)" />}
              {lesson.publishedToClassroom && <Badge label="Published to Classroom" color="var(--accent-text)" bg="rgba(12,192,223,0.10)" />}
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Publish to Google Classroom: split button, chevron holds the manual mark options */}
            <div className="relative">
              <div className="flex items-stretch rounded-lg overflow-hidden" style={lesson.publishedToClassroom
                ? { border: "1px solid rgba(12,192,223,0.35)", background: "rgba(12,192,223,0.10)" }
                : { background: "var(--brand-gradient)" }}>
                <button
                  onClick={handlePublish}
                  disabled={publishing}
                  title={canPublish ? "Publish to Google Classroom (posts a draft)" : lesson.courseId ? "Link a classroom in Course Settings first" : "Add this lesson to a course first"}
                  className="px-3 sm:px-4 py-2 text-xs font-semibold transition hover:opacity-90 disabled:opacity-60"
                  style={{ color: lesson.publishedToClassroom ? "var(--accent-text)" : "#ffffff" }}
                >
                  {publishing ? "Publishing…" : lesson.publishedToClassroom ? "Published ✓" : "Publish"}
                </button>
                <div className="w-px self-stretch" style={{ background: lesson.publishedToClassroom ? "rgba(12,192,223,0.35)" : "rgba(255,255,255,0.35)" }} />
                <button
                  onClick={() => setPublishMenuOpen(v => !v)}
                  aria-label="More publish options"
                  className="px-2 py-2 transition hover:opacity-80"
                  style={{ color: lesson.publishedToClassroom ? "var(--accent-text)" : "#ffffff" }}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                </button>
              </div>
              {publishMenuOpen && (
                <>
                <div className="fixed inset-0 z-20" onClick={() => setPublishMenuOpen(false)} />
                <div className="absolute right-0 top-full mt-1 z-30 rounded-2xl overflow-hidden min-w-[190px]" style={{ background: "var(--bg-card)", border: "1px solid var(--border)", boxShadow: "var(--shadow-float)" }}>
                  {lesson.publishedToClassroom && (
                    <MenuItem onClick={handlePublish}>Publish again</MenuItem>
                  )}
                  <MenuItem onClick={() => { setPublishMenuOpen(false); setLessonFlags({ publishedToClassroom: !lesson.publishedToClassroom }); }}>
                    {lesson.publishedToClassroom ? "Mark as unpublished" : "Mark as published"}
                  </MenuItem>
                </div>
                </>
              )}
            </div>

            {/* NeXTBox release toggle: green like the course page's Released badge */}
            <button
              onClick={toggleReleased}
              disabled={savingRelease}
              title={lesson.released ? "Released to NeXTBox. Click to unrelease." : "Release this lesson to NeXTBox"}
              className="group/rel rounded-lg px-3 sm:px-3.5 py-2 text-xs font-semibold transition hover:opacity-90 disabled:opacity-60"
              style={{ background: "rgba(45,212,160,0.12)", border: "1px solid rgba(45,212,160,0.35)", color: "var(--success-text)" }}
            >
              {lesson.released ? (
                <>
                  <span className="group-hover/rel:hidden">Released ✓</span>
                  <span className="hidden group-hover/rel:inline text-[var(--danger-text)]">Unrelease</span>
                </>
              ) : "NeXTBox Release"}
            </button>

            {/* Edit menu */}
            <div className="relative">
              <button
                onClick={() => setEditMenuOpen(v => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 sm:px-3.5 py-2 text-xs font-semibold transition hover:bg-[var(--bg-card-hover)]"
                style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                aria-label="Edit"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5 sm:hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                <span className="hidden sm:inline">Edit</span>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
              </button>
              {editMenuOpen && (
                <>
                <div className="fixed inset-0 z-20" onClick={() => setEditMenuOpen(false)} />
                <div className="absolute right-0 top-full mt-1 z-30 rounded-2xl overflow-hidden min-w-[190px]" style={{ background: "var(--bg-card)", border: "1px solid var(--border)", boxShadow: "var(--shadow-float)" }}>
                  <MenuItem onClick={() => { setEditMenuOpen(false); startEditMeta(); }}>
                    Lesson info
                    <span className="block text-[10px] font-normal" style={{ color: "var(--text-muted)" }}>Title, topics, due date, type</span>
                  </MenuItem>
                  {isStructured ? (
                    <>
                      <MenuItem onClick={() => { setEditMenuOpen(false); router.push(`/lessons/${id}/content`); }}>
                        Lesson content
                        <span className="block text-[10px] font-normal" style={{ color: "var(--text-muted)" }}>Blocks, checks, lab, quiz, field by field</span>
                      </MenuItem>
                      {draftHref && (
                        <MenuItem onClick={() => { setEditMenuOpen(false); router.push(draftHref); }}>
                          Draft from course map
                          <span className="block text-[10px] font-normal" style={{ color: "var(--text-muted)" }}>AI draft to review before saving</span>
                        </MenuItem>
                      )}
                      <MenuItem onClick={() => { setEditMenuOpen(false); router.push(`/lessons/${id}/edit`); }}>
                        Course, module & extra sections
                        <span className="block text-[10px] font-normal" style={{ color: "var(--text-muted)" }}>Vocabulary, warm-up, best practices, journal</span>
                      </MenuItem>
                    </>
                  ) : (
                    // Section text for quizzes and the Overview Doc; slides are edited in Notes to Slides.
                    <MenuItem onClick={() => { setEditMenuOpen(false); router.push(`/lessons/${id}/edit`); }}>
                      Lesson content
                      <span className="block text-[10px] font-normal" style={{ color: "var(--text-muted)" }}>Section text used for quizzes + Overview Doc</span>
                    </MenuItem>
                  )}
                </div>
                </>
              )}
            </div>
          </div>
        </div>

        {publishMsg && (
          <div role="status" className="mt-4 rounded-2xl px-4 py-2.5 text-xs font-medium flex items-start justify-between gap-3" style={{
            background: publishMsg.ok ? "rgba(12,192,223,0.08)" : "rgba(239,68,68,0.08)",
            border: `1px solid ${publishMsg.ok ? "rgba(12,192,223,0.25)" : "rgba(239,68,68,0.25)"}`,
            color: publishMsg.ok ? "var(--accent-text)" : "var(--danger-text)",
          }}>
            <span>{publishMsg.text}</span>
            <button onClick={() => setPublishMsg(null)} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">✕</button>
          </div>
        )}
      </div>

      {/* ── Edit Metadata Modal ──────────────────────────────────────────── */}
      {editingMeta && (
        <Dialog open onClose={() => setEditingMeta(false)} labelledBy="edit-lesson-info-title" className="max-w-md">
          <div className="relative w-full max-w-md rounded-3xl p-6 space-y-4" style={{ background: "var(--bg-card)", boxShadow: "var(--shadow-float)" }}>
            <h2 id="edit-lesson-info-title" className="text-base font-bold" style={{ color: "var(--text-primary)" }}>Edit Lesson Info</h2>
            <div className="space-y-3">
              <div>
                <label htmlFor="lessons-id-title-used-by-ai" className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Title {hasAiKey && <span className="font-normal text-[10px]" style={{ color: "var(--accent-text)" }}>· used by AI</span>}</label>
                <input id="lessons-id-title-used-by-ai" value={metaTitle} onChange={e => setMetaTitle(e.target.value)} className={inputClass} style={inputStyle} placeholder="Lesson title" />
              </div>
              <div>
                <label htmlFor="lessons-id-subtitle-used-by-ai" className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Subtitle {hasAiKey && <span className="font-normal text-[10px]" style={{ color: "var(--accent-text)" }}>· used by AI</span>}</label>
                <input id="lessons-id-subtitle-used-by-ai" value={metaSubtitle} onChange={e => setMetaSubtitle(e.target.value)} className={inputClass} style={inputStyle} placeholder="Topic or subject" />
              </div>
              <div>
                <label htmlFor="lessons-id-topics-used-by-ai" className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                  Topics {hasAiKey && <span className="font-normal text-[10px]" style={{ color: "var(--accent-text)" }}>· used by AI</span>}
                </label>
                <input id="lessons-id-topics-used-by-ai" value={metaTopics} onChange={e => setMetaTopics(e.target.value)} className={inputClass} style={inputStyle} placeholder="e.g. Claims, Evidence, Counterarguments" />
                <p className="text-[10px] mt-1" style={{ color: "var(--text-muted)" }}>Comma-separated. AI uses these to generate slide content, overviews, and quizzes.</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="lessons-id-deadline" className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Deadline</label>
                  <input id="lessons-id-deadline" type="date" value={metaDeadline} onChange={e => setMetaDeadline(e.target.value)} className={inputClass} style={inputStyle} />
                </div>
                <div>
                  <label htmlFor="lessons-id-type" className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Type</label>
                  <select id="lessons-id-type" value={metaType} onChange={e => setMetaType(e.target.value)} className={inputClass} style={inputStyle}>
                    <option value="lesson">Lesson</option>
                    <option value="practice">Practice</option>
                    <option value="project">Project</option>
                    <option value="assessment">Assessment</option>
                    <option value="review">Review</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button onClick={() => setEditingMeta(false)} className="flex-1 rounded-full py-2 text-sm font-semibold transition" style={{ border: "1px solid var(--border)", color: "var(--text-primary)" }}>
                Cancel
              </button>
              <button onClick={saveMeta} disabled={savingMeta || !metaTitle.trim()} className="flex-1 rounded-full bg-[#0cc0df] py-2 text-sm font-semibold text-[#0a0b13] hover:opacity-90 disabled:opacity-50 transition">
                {savingMeta ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {/* ── Generate Overview Doc Modal ─────────────────────────────────── */}
      {overviewModalOpen && (
        <Dialog open onClose={() => setOverviewModalOpen(false)} labelledBy="overview-doc-title" className="max-w-md">
          <div className="relative w-full max-w-md rounded-3xl p-6 space-y-4" style={{ background: "var(--bg-card)", boxShadow: "var(--shadow-float)" }}>
            <div>
              <h2 id="overview-doc-title" className="text-base font-bold" style={{ color: "var(--text-primary)" }}>Generate Overview Doc</h2>
              <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
                Pick which decks and quizzes it summarizes. Regenerating always replaces the existing Overview Doc.
              </p>
            </div>

            <div className="space-y-3 max-h-72 overflow-y-auto">
              <div>
                <p className="text-xs font-semibold mb-1.5" style={{ color: "var(--text-primary)" }}>Slide Decks</p>
                {decks.length === 0 ? (
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>No decks generated for this lesson yet.</p>
                ) : (
                  <div className="space-y-1">
                    {decks.map(d => (
                      <label key={d.id} className="flex items-center gap-2.5 text-xs cursor-pointer" style={{ color: "var(--text-primary)" }}>
                        <input type="checkbox" checked={selectedDeckIds.has(d.id)} onChange={() => toggleDeckSelection(d.id)} className="accent-[#0cc0df] w-3.5 h-3.5" />
                        {d.title}
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <p className="text-xs font-semibold mb-1.5" style={{ color: "var(--text-primary)" }}>Quizzes</p>
                {overviewSources.length === 0 ? (
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>No quizzes for this lesson yet.</p>
                ) : (
                  <div className="space-y-1">
                    {overviewSources.map(q => (
                      <label key={q.id} className="flex items-center gap-2.5 text-xs cursor-pointer" style={{ color: "var(--text-primary)" }}>
                        <input type="checkbox" checked={selectedQuizIds.has(q.id)} onChange={() => toggleQuizSelection(q.id)} className="accent-[#0cc0df] w-3.5 h-3.5" />
                        {q.title} {q.status === "draft" && <span style={{ color: "var(--text-muted)" }}>(draft)</span>}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {overviewError && <p role="alert" className="text-xs text-[var(--danger-text)]">{overviewError}</p>}

            <div className="flex gap-2 pt-2">
              <button onClick={() => setOverviewModalOpen(false)} className="flex-1 rounded-full py-2 text-sm font-semibold transition" style={{ border: "1px solid var(--border)", color: "var(--text-primary)" }}>
                Cancel
              </button>
              <button
                onClick={handleGenerateOverview}
                disabled={generatingOverview || (selectedDeckIds.size === 0 && selectedQuizIds.size === 0)}
                className="flex-1 rounded-full bg-[#0cc0df] py-2 text-sm font-semibold text-[#0a0b13] hover:opacity-90 disabled:opacity-50 transition"
              >
                {generatingOverview ? "Generating…" : "Generate"}
              </button>
            </div>
          </div>
        </Dialog>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">
        {/* ── Left: Materials + notes ─────────────────────────────────────── */}
        <div className="space-y-5 min-w-0">
          <div className={cardClass} style={cardStyle}>
            <div className="flex items-center justify-between">
              <p className={sectionLabel}>Materials</p>
              {lesson.folderUrl && (
                <a href={lesson.folderUrl} target="_blank" rel="noopener noreferrer" className="text-[11px] font-semibold hover:underline" style={{ color: "var(--accent-text)" }}>
                  Open in Drive ↗
                </a>
              )}
            </div>

            <div className="divide-y" style={{ borderColor: "var(--border)" }}>
              {/* Lesson content: the structured source everything else is made from */}
              {isStructured && (() => {
                const parts = presentParts(lesson.structured);
                const s = lesson.structured!;
                const summary = [
                  s.blocks?.length ? `${s.blocks.length} teaching block${s.blocks.length === 1 ? "" : "s"}` : null,
                  s.lab ? "lab" : null,
                  s.quiz?.perLesson?.length ? `${s.quiz.perLesson.length} quiz question${s.quiz.perLesson.length === 1 ? "" : "s"}` : null,
                  s.minutes ? `about ${s.minutes} min` : null,
                ].filter(Boolean).join(" · ");
                return (
                  <MaterialRow
                    icon={RESOURCE_ICON.doc} iconColor="var(--accent-text)" title="Lesson Content"
                    status={parts.length ? { label: "Drafted", color: "var(--success-text)" } : { label: "Not drafted", color: "var(--text-muted)" }}
                    hint={!draftHref ? "Write this lesson's content, or add it to a course to draft it from the course map."
                      : parts.length ? summary || undefined
                      : "Draft this lesson's teaching blocks, lab and quiz from the course map. The guide and quiz below are made from it."}
                    action={
                      <div className="flex items-center gap-3">
                        {parts.length > 0 && (
                          <button onClick={() => setShowContent(v => !v)} className="text-xs font-semibold hover:underline" style={{ color: "var(--accent-text)" }}>
                            {showContent ? "Hide" : "View"}
                          </button>
                        )}
                        {draftHref && (
                          <Link href={draftHref} className={parts.length ? "text-xs font-semibold hover:underline" : primaryBtn} style={parts.length ? { color: "var(--accent-text)" } : primaryBtnStyle}>
                            {parts.length ? "Redraft" : "Draft from course map"}
                          </Link>
                        )}
                        <Link href={`/lessons/${id}/content`} className={parts.length || !draftHref ? primaryBtn : secondaryBtn} style={parts.length || !draftHref ? primaryBtnStyle : secondaryBtnStyle}>
                          {parts.length ? "Edit" : "Write it yourself"}
                        </Link>
                      </div>
                    }
                  >
                    {showContent && parts.length > 0 && (
                      <div className="rounded-xl p-4 text-xs" style={{ border: "1px solid var(--border)" }}>
                        <LessonDraftPreview lesson={s} />
                      </div>
                    )}
                  </MaterialRow>
                );
              })()}

              {/* Slides */}
              <MaterialRow
                icon={RESOURCE_ICON.slides} iconColor="var(--accent-purple)" title="Slides"
                status={slidesStatus}
                hint={hasSlides ? undefined
                  : hasBlocks ? "Make a deck from this lesson's teaching blocks, then review and export it."
                  : "Build this lesson's deck from notes. Exports use the course template."}
                action={
                  // With decks, the row's button makes another; each deck below has its own Edit.
                  // A lesson with teaching blocks makes its deck from them; Notes to Slides stays available.
                  hasBlocks ? (
                    <div className="flex items-center gap-3">
                      <Link href={`/ingest?lessonId=${id}`} className="text-xs font-semibold hover:underline" style={{ color: "var(--accent-text)" }}>From notes</Link>
                      <button onClick={handleMakeDeck} disabled={makingOutput !== null}
                        className={hasSlides ? secondaryBtn : primaryBtn} style={hasSlides ? secondaryBtnStyle : primaryBtnStyle}>
                        {makingOutput === "deck" ? "Working…" : hasSlides ? "+ Deck from content" : "Make from lesson content"}
                      </button>
                    </div>
                  ) : (
                    <Link href={`/ingest?lessonId=${id}`} className={hasSlides ? secondaryBtn : primaryBtn} style={hasSlides ? secondaryBtnStyle : primaryBtnStyle}>
                      {hasSlides ? "+ New Deck" : "Create Slides"}
                    </Link>
                  )
                }
              >
                {decks.map(d => {
                  const isDraft = d.status === "draft" || !d.url;
                  const count = d.presentationAST?.slides.length;
                  const parts = [
                    count != null ? `${count} slide${count !== 1 ? "s" : ""}` : "Classic Slides (retired)",
                    isDraft ? "draft, not exported yet" : d.hasUnexportedEdits ? "edited since export" : null,
                    fmtDateTime(d.updatedAt ?? d.createdAt),
                  ].filter(Boolean);
                  return (
                    <DocRow key={d.id} icon={RESOURCE_ICON.slides} color={isDraft ? "#ff8c4a" : "var(--accent-purple)"}
                      label={d.title}
                      sublabel={parts.join(" · ")}
                      badge={isDraft ? "Draft" : d.hasUnexportedEdits ? "Edited" : undefined}
                      badgeColor="#ff8c4a"
                      url={isDraft ? undefined : d.url}
                      // Opens this deck itself. A Classic deck has no slides to open; its lesson
                      // content can start a new deck ("Start from this lesson's content").
                      editHref={d.presentationAST ? `/ingest?lessonId=${id}&deckId=${d.id}` : undefined}
                      editLabel={isDraft ? "Edit Draft" : "Edit"}
                      onDelete={() => handleDeleteProject(d.id, d.title)}
                      onRename={newTitle => handleRenameProject(d.id, newTitle)} />
                  );
                })}
                {earlierDecks.length > 0 && (
                  <details className="rounded-xl px-3 py-2" style={{ border: "1px dashed var(--border)" }}>
                    <summary className="text-[11px] font-semibold cursor-pointer" style={{ color: "var(--text-muted)" }}>
                      Earlier versions ({earlierDecks.length}) · older exports, not posted to Classroom
                    </summary>
                    <div className="space-y-2 mt-2">
                      {earlierDecks.map(d => (
                        <DocRow key={d.id} icon={RESOURCE_ICON.slides} color="var(--text-muted)"
                          label={d.title}
                          sublabel={fmtDateTime(d.createdAt)}
                          url={d.url}
                          editHref={d.presentationAST ? `/ingest?lessonId=${id}&deckId=${d.id}` : undefined}
                          editLabel="Open"
                          onDelete={() => handleDeleteProject(d.id, d.title)}
                          onRename={newTitle => handleRenameProject(d.id, newTitle)} />
                      ))}
                    </div>
                  </details>
                )}
              </MaterialRow>

              {/* Overview Doc (the Student Guide replaces it for structured lessons, unless one was already made) */}
              {(!isStructured || lesson.overviewUrl) && <MaterialRow
                icon={RESOURCE_ICON.doc} iconColor="#0cc0df" title="Overview Doc"
                status={lesson.overviewUrl ? { label: "Generated", color: "var(--success-text)" } : { label: "Not generated", color: "var(--text-muted)" }}
                hint={lesson.overviewUrl ? undefined : "A student-facing summary built from this lesson's decks and quizzes."}
                action={
                  <div className="flex items-center gap-3">
                    {lesson.overviewUrl && (
                      <a href={lesson.overviewUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold hover:underline" style={{ color: "var(--accent-text)" }}>Open ↗</a>
                    )}
                    <button onClick={openOverviewModal} className={lesson.overviewUrl ? secondaryBtn : primaryBtn} style={lesson.overviewUrl ? secondaryBtnStyle : primaryBtnStyle}>
                      {lesson.overviewUrl ? "Regenerate" : "Generate"}
                    </button>
                  </div>
                }
              />}

              {/* Student guide and lesson quiz, from structured content */}
              {lesson.structured && (() => {
                const s = lesson.structured;
                const rows = [
                  {
                    kind: "guide" as const, title: "Student Guide", icon: RESOURCE_ICON.doc, color: "#0cc0df",
                    ready: !!(s.blocks?.length || s.lab), out: lesson.generated?.guide,
                    current: guideFingerprint(lesson),
                    hint: "The self-paced guide students work from, built from this lesson's teaching blocks, checks, lab and troubleshooting.",
                    notReady: "Draft this lesson's content first (above).",
                    remake: "Update", note: "Updating rewrites the same Doc, so shared links keep working.",
                  },
                  {
                    kind: "quiz" as const, title: "Lesson Quiz", icon: RESOURCE_ICON.form, color: "#ff8c4a",
                    ready: !!s.quiz?.perLesson?.length, out: lesson.generated?.quiz,
                    current: quizFingerprint(lesson),
                    hint: "A Google Forms quiz from this lesson's own questions, with each option's explanation as feedback.",
                    notReady: "Draft this lesson's content first (above); the quiz uses its questions.",
                    remake: "Update", note: "Updating rewrites the same Form, so its Classroom link and responses stay. Answers to questions you removed are hidden from the summary.",
                  },
                ];
                return rows.map(r => {
                  const stale = !!r.out && r.out.fingerprint !== r.current;
                  return (
                    <MaterialRow key={r.kind}
                      icon={r.icon} iconColor={r.color} title={r.title}
                      status={!r.out ? { label: "Not made", color: "var(--text-muted)" }
                        : stale ? { label: "Out of date", color: "#ff8c4a" }
                        : { label: "Up to date", color: "var(--success-text)" }}
                      hint={!r.ready ? r.notReady : stale ? `The lesson changed after this was made. ${r.note}` : r.out ? undefined : r.hint}
                      action={
                        <div className="flex items-center gap-3">
                          {r.out && (
                            <a href={r.out.url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold hover:underline" style={{ color: "var(--accent-text)" }}>Open ↗</a>
                          )}
                          <button onClick={() => handleMakeOutput(r.kind)} disabled={!r.ready || makingOutput !== null}
                            className={r.out && !stale ? secondaryBtn : primaryBtn} style={r.out && !stale ? secondaryBtnStyle : primaryBtnStyle}>
                            {makingOutput === r.kind ? "Working…" : r.out ? r.remake : "Make"}
                          </button>
                        </div>
                      }
                    >
                      {r.kind === "quiz" && (
                        <>
                          {quizList()}
                          <Link href={`/quizzes/new?lessonId=${id}`} className="inline-block text-[11px] font-semibold hover:underline" style={{ color: "var(--accent-text)" }}>
                            + Quiz covering several lessons
                          </Link>
                        </>
                      )}
                    </MaterialRow>
                  );
                });
              })()}
              {outputError && <p role="alert" className="text-xs py-2" style={{ color: "var(--danger-text)" }}>{outputError}</p>}
              {lesson.courseId && <LessonExercises courseId={lesson.courseId} lessonId={id} rubric={lesson.structured?.lab?.rubric} />}
              {lesson.structured?.blocks?.some(b => b.type === "code") && (
                <LessonDemoVideos lesson={lesson} onChange={setDemoVideos} />
              )}

              {/* Quiz (prose lessons; structured lessons use the Lesson Quiz row above) */}
              {!isStructured && <MaterialRow
                icon={RESOURCE_ICON.form} iconColor="#ff8c4a" title="Quiz"
                status={quizStatus}
                hint={quizProjects.length ? undefined : "Generate a Google Forms quiz from this lesson's content."}
                action={
                  <Link
                    href={quizDrafts.length > 0 ? `/quizzes/${quizDrafts[0].id}` : `/quizzes/new?lessonId=${id}`}
                    className={quizProjects.length && !quizDrafts.length ? secondaryBtn : primaryBtn}
                    style={quizProjects.length && !quizDrafts.length ? secondaryBtnStyle : primaryBtnStyle}
                  >
                    {quizDrafts.length > 0 ? "Finish Quiz" : quizProjects.length ? "+ New Quiz" : "Create Quiz"}
                  </Link>
                }
              >
                {quizList()}
              </MaterialRow>}
            </div>
          </div>

          {lesson.notes && (
            <div className={cardClass} style={cardStyle}>
              <p className={sectionLabel}>Instructor Notes</p>
              <p className="text-xs whitespace-pre-wrap" style={{ color: "var(--text-secondary)" }}>{lesson.notes}</p>
            </div>
          )}
        </div>

        {/* ── Right: details + resources ──────────────────────────────────── */}
        <div className="space-y-5 min-w-0">
          <div className={cardClass} style={cardStyle}>
            <p className={sectionLabel}>Details</p>
            <dl className="space-y-2.5 text-xs">
              <DetailRow label="Module" value={currentModule?.title ?? (lesson.courseId ? "Not in a module" : "—")} />
              <DetailRow label="Due" value={dueLabel || "No due date"} muted={!dueLabel} />
              {lesson.topics && <DetailRow label="Topics" value={lesson.topics} />}
              <DetailRow label="Classroom" value={!lesson.courseId ? "No course" : course?.googleClassroomId ? (lesson.publishedToClassroom ? "Published" : "Not published") : "No class linked"} muted={!lesson.publishedToClassroom} />
              <DetailRow label="Modified" value={fmtDate(lesson.updatedAt)} />
              <DetailRow label="Created" value={fmtDate(lesson.createdAt)} />
            </dl>
          </div>

          <div className={cardClass} style={cardStyle}>
            <div className="flex items-center justify-between">
              <p className={sectionLabel}>Resources</p>
              <div className="relative">
                <button
                  onClick={() => setAddResourceOpen(v => !v)}
                  className="rounded-full px-3 py-1 text-xs font-semibold transition hover:bg-[var(--bg-card-hover)]"
                  style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                >
                  + Add
                </button>
                {addResourceOpen && (
                  <>
                  <div className="fixed inset-0 z-20" onClick={() => setAddResourceOpen(false)} />
                  <div
                    className="absolute right-0 top-full mt-1 z-30 rounded-2xl overflow-hidden min-w-[160px] max-w-[calc(100vw-2rem)]"
                    style={{ background: "var(--bg-card)", border: "1px solid var(--border)", boxShadow: "var(--shadow-float)" }}
                  >
                    <MenuItem onClick={() => { setAddingBlankDoc(true); setAddingLink(false); setAddResourceOpen(false); }}>Create Google Doc</MenuItem>
                    <MenuItem onClick={() => { setAddingLink(true); setAddingBlankDoc(false); setAddResourceOpen(false); }}>Add Link</MenuItem>
                  </div>
                  </>
                )}
              </div>
            </div>

            {/* Create blank doc form */}
            {addingBlankDoc && (
              <div className="rounded-2xl p-4 space-y-3" style={{ background: "var(--bg-card-hover)", border: "1px solid var(--border)" }}>
                <p className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>Create blank Google document</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="lessons-id-name" className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Name</label>
                    <input id="lessons-id-name" value={blankDocName} onChange={e => setBlankDocName(e.target.value)} placeholder="Document name" className={inputClass} style={{ background: "var(--bg-card)", color: "var(--text-primary)", border: "1px solid var(--border)" }} />
                  </div>
                  <div>
                    <label htmlFor="lessons-id-type-2" className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Type</label>
                    <select id="lessons-id-type-2" value={blankDocType} onChange={e => setBlankDocType(e.target.value as "doc" | "sheet" | "slides")} className={inputClass} style={{ background: "var(--bg-card)", color: "var(--text-primary)", border: "1px solid var(--border)" }}>
                      <option value="doc">Google Doc</option>
                      <option value="sheet">Google Sheet</option>
                      <option value="slides">Google Slides</option>
                    </select>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setAddingBlankDoc(false)} className="rounded-full px-3 py-1.5 text-xs font-semibold transition" style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>Cancel</button>
                  <button onClick={handleCreateBlankDoc} disabled={savingBlankDoc || !blankDocName.trim()} className="rounded-full bg-[#0cc0df] px-4 py-1.5 text-xs font-semibold text-[#0a0b13] hover:opacity-90 disabled:opacity-50 transition">
                    {savingBlankDoc ? "Creating…" : "Create in Drive"}
                  </button>
                </div>
              </div>
            )}

            {/* Add link form */}
            {addingLink && (
              <div className="rounded-2xl p-4 space-y-3" style={{ background: "var(--bg-card-hover)", border: "1px solid var(--border)" }}>
                <p className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>Attach a link</p>
                <div className="space-y-2">
                  <input aria-label="Link label" value={linkLabel} onChange={e => setLinkLabel(e.target.value)} placeholder="Label (e.g. Module 1 Textbook)" className={inputClass} style={{ background: "var(--bg-card)", color: "var(--text-primary)", border: "1px solid var(--border)" }} />
                  <input aria-label="Link URL" value={linkUrl} onChange={e => setLinkUrl(e.target.value)} placeholder="https://…" className={inputClass} style={{ background: "var(--bg-card)", color: "var(--text-primary)", border: "1px solid var(--border)" }} />
                  <select aria-label="Link type" value={linkType} onChange={e => setLinkType(e.target.value as LessonResource["type"])} className={inputClass} style={{ background: "var(--bg-card)", color: "var(--text-primary)", border: "1px solid var(--border)" }}>
                    <option value="link">Link</option>
                    <option value="pdf">PDF</option>
                    <option value="image">Image</option>
                    <option value="doc">Google Doc</option>
                    <option value="sheet">Google Sheet</option>
                    <option value="slides">Google Slides</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setAddingLink(false)} className="rounded-full px-3 py-1.5 text-xs font-semibold transition" style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>Cancel</button>
                  <button onClick={handleAddLink} disabled={savingLink || !linkLabel.trim() || !linkUrl.trim()} className="rounded-full bg-[#0cc0df] px-4 py-1.5 text-xs font-semibold text-[#0a0b13] hover:opacity-90 disabled:opacity-50 transition">
                    {savingLink ? "Saving…" : "Attach"}
                  </button>
                </div>
              </div>
            )}

            {/* Resource list */}
            {(lesson.resources ?? []).length === 0 && !addingLink && !addingBlankDoc ? (
              <p className="text-xs text-center py-4" style={{ color: "var(--text-muted)" }}>
                No resources attached yet. Create a blank doc or add a link.
              </p>
            ) : (
              <div className="space-y-2">
                {(lesson.resources ?? []).map(r => (
                  <div key={r.id} className="flex items-center gap-3 rounded-2xl px-3 py-2.5" style={{ background: "var(--bg-card-hover)", border: "1px solid var(--border)" }}>
                    <span style={{ color: RESOURCE_COLOR[r.type] }}>{RESOURCE_ICON[r.type]}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold truncate" style={{ color: "var(--text-primary)" }}>{r.label}</p>
                      <p className="text-[10px] truncate" style={{ color: "var(--text-muted)" }}>{r.url}</p>
                    </div>
                    <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold shrink-0 hover:underline" style={{ color: "var(--accent-text)" }}>Open ↗</a>
                    <button aria-label={`Remove ${r.label}`} onClick={() => handleDeleteResource(r.id)} className="p-1 rounded-full shrink-0 hover:text-[var(--danger-text)] transition" style={{ color: "var(--text-muted)" }}>
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Previous / Next lesson in this course ──────────────────────── */}
      {orderIndex >= 0 && lessonOrder.length > 1 && (
        <nav aria-label="Lesson navigation" className="grid grid-cols-2 gap-3 sm:gap-5">
          {prevLesson ? <PagerCard lesson={prevLesson} dir="prev" /> : <div />}
          {nextLesson ? <PagerCard lesson={nextLesson} dir="next" /> : <div />}
        </nav>
      )}
    </div>
  );
}

// ── Helper components ─────────────────────────────────────────────────────────

const STATUS_BADGE: Record<LessonStatus, { label: string; color: string }> = {
  draft:       { label: "Draft",       color: "var(--text-muted)" },
  in_progress: { label: "In progress", color: "var(--warning-text)" },
  done:        { label: "Done",        color: "var(--brand-navy)" },
};

const primaryBtn = "inline-flex items-center rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white transition hover:opacity-90 whitespace-nowrap";
const primaryBtnStyle = { background: "var(--brand-gradient)" };
const secondaryBtn = "inline-flex items-center rounded-lg px-3.5 py-1.5 text-xs font-semibold transition hover:bg-[var(--bg-card-hover)] whitespace-nowrap";
const secondaryBtnStyle = { border: "1px solid var(--border)", color: "var(--text-secondary)" };

type PagerLesson = { id: string; title: string; moduleTitle?: string };

function StepLink({ lesson, dir }: { lesson: PagerLesson | null; dir: "prev" | "next" }) {
  const label = dir === "prev" ? "Previous lesson" : "Next lesson";
  const icon = (
    <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      {dir === "prev" ? <polyline points="15 18 9 12 15 6" /> : <polyline points="9 18 15 12 9 6" />}
    </svg>
  );
  const cls = "flex items-center justify-center w-7 h-7 rounded-lg transition";
  const style = { border: "1px solid var(--border)", background: "var(--bg-card)" };
  if (!lesson) return <span aria-hidden className={`${cls} opacity-40`} style={{ ...style, color: "var(--text-muted)" }}>{icon}</span>;
  return (
    <Link href={`/lessons/${lesson.id}`} aria-label={`${label}: ${lesson.title}`} title={`${label}: ${lesson.title}`} className={`${cls} hover:bg-[var(--bg-card-hover)]`} style={{ ...style, color: "var(--text-secondary)" }}>
      {icon}
    </Link>
  );
}

function PagerCard({ lesson, dir }: { lesson: PagerLesson; dir: "prev" | "next" }) {
  const next = dir === "next";
  return (
    <Link
      href={`/lessons/${lesson.id}`}
      className={`group flex items-center gap-3 rounded-3xl px-4 py-3.5 transition hover:border-[var(--brand-teal)] min-w-0 ${next ? "flex-row-reverse text-right" : ""}`}
      style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}
    >
      <span className="hidden sm:flex items-center justify-center w-8 h-8 rounded-lg shrink-0 transition group-hover:text-white group-hover:[background:var(--brand-gradient)]" style={{ background: "var(--bg-card-hover)", color: "var(--accent-text)" }}>
        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          {next ? <polyline points="9 18 15 12 9 6" /> : <polyline points="15 18 9 12 15 6" />}
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[10px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
          {!next && <span className="sm:hidden">‹ </span>}{next ? "Next" : "Previous"}<span className="hidden sm:inline"> lesson</span>{next && <span className="sm:hidden"> ›</span>}{lesson.moduleTitle ? <span className="hidden sm:inline"> · {lesson.moduleTitle}</span> : null}
        </span>
        <span className="block text-sm font-semibold line-clamp-2 sm:truncate break-words" style={{ color: "var(--text-primary)" }}>{lesson.title}</span>
      </span>
    </Link>
  );
}

function Badge({ label, color, bg, capitalize }: { label: string; color: string; bg?: string; capitalize?: boolean }) {
  return (
    <span
      className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md ${capitalize ? "capitalize" : ""}`}
      style={{ color, background: bg ?? "var(--bg-card-hover)", border: bg ? undefined : "1px solid var(--border)" }}
    >
      {label}
    </span>
  );
}

function MenuItem({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className="w-full text-left px-4 py-2.5 text-xs font-semibold hover:bg-[var(--bg-card-hover)] transition" style={{ color: "var(--text-primary)" }}>
      {children}
    </button>
  );
}

function DetailRow({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-[10px] font-semibold uppercase tracking-wider pt-0.5 shrink-0" style={{ color: "var(--text-muted)" }}>{label}</dt>
      <dd className="text-right font-medium min-w-0 break-words" style={{ color: muted ? "var(--text-muted)" : "var(--text-primary)" }}>{value}</dd>
    </div>
  );
}

function MaterialRow({ icon, iconColor, title, status, hint, action, children }: {
  icon: React.ReactNode;
  iconColor: string;
  title: string;
  status: { label: string; color: string };
  hint?: string;
  action: React.ReactNode;
  children?: React.ReactNode;
}) {
  const items = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  return (
    <div className="py-4 first:pt-1 last:pb-1" style={{ borderColor: "var(--border)" }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex items-center justify-center w-8 h-8 rounded-lg shrink-0" style={{ background: "var(--bg-card-hover)", color: iconColor }}>{icon}</span>
        <div className="flex-1 min-w-[110px]">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <p className="text-sm font-semibold whitespace-nowrap" style={{ color: "var(--text-primary)" }}>{title}</p>
            <span className="text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap" style={{ color: status.color }}>{status.label}</span>
          </div>
          {hint && <p className="hidden sm:block text-[11px]" style={{ color: "var(--text-muted)" }}>{hint}</p>}
        </div>
        <div className="shrink-0">{action}</div>
      </div>
      {items.length > 0 && <div className="mt-3 space-y-1.5 sm:pl-11">{children}</div>}
    </div>
  );
}

function DocRow({ icon, color, label, sublabel, badge, badgeColor, url, editHref, editLabel, onAction, actionLabel, onDelete, onRename }: {
  icon: React.ReactNode;
  color: string;
  label: string;
  sublabel?: string;
  badge?: string;
  badgeColor?: string;
  url?: string;
  editHref?: string;
  editLabel?: string;
  onAction?: () => void;
  actionLabel?: string;
  onDelete?: () => void;
  onRename?: (newTitle: string) => Promise<boolean>;
}) {
  const [renaming, setRenaming] = useState(false);
  const [draftLabel, setDraftLabel] = useState(label);

  function startRenaming() {
    setDraftLabel(label);
    setRenaming(true);
  }

  async function commitRename() {
    setRenaming(false);
    if (draftLabel.trim() === label.trim() || !draftLabel.trim()) return;
    const ok = await onRename!(draftLabel);
    if (!ok) setDraftLabel(label); // revert display value on failure — parent state stays untouched either way
  }

  return (
    <div className="flex items-center gap-3 rounded-2xl px-3 py-2.5" style={{ background: "var(--bg-card-hover)", border: "1px solid var(--border)" }}>
      <span style={{ color }}>{icon}</span>
      <div className="flex-1 min-w-0">
        {renaming ? (
          <input aria-label="Resource name"
            autoFocus
            value={draftLabel}
            onChange={e => setDraftLabel(e.target.value)}
            onBlur={commitRename}
            onKeyDown={e => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") { setDraftLabel(label); setRenaming(false); }
            }}
            className="w-full text-xs font-semibold bg-transparent border-b"
            style={{ color: "var(--text-primary)", borderColor: "var(--accent)" }}
          />
        ) : (
          <div className="flex items-center gap-1 min-w-0">
            <p className="text-xs font-semibold truncate" style={{ color: "var(--text-primary)" }}>{label}</p>
            {onRename && (
              <button
                type="button"
                onClick={startRenaming}
                title="Rename"
                className="p-0.5 rounded shrink-0 transition hover:opacity-70"
                style={{ color: "var(--text-muted)" }}
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
              </button>
            )}
          </div>
        )}
        {sublabel && <p className="text-[10px] truncate" style={{ color: "var(--text-muted)" }}>{sublabel}</p>}
      </div>
      {badge && badgeColor && (
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0" style={{ background: badgeColor + "20", color: badgeColor }}>
          {badge}
        </span>
      )}
      {onAction && (
        <button
          type="button"
          onClick={onAction}
          className="rounded-full px-2.5 py-1 text-[10px] font-semibold shrink-0 transition hover:opacity-80"
          style={{ background: "var(--bg-card)", border: "1px solid var(--border)", color: "var(--text-secondary)" }}
        >
          {actionLabel}
        </button>
      )}
      {editHref && (
        <Link
          href={editHref}
          className="rounded-full px-2.5 py-1 text-[10px] font-semibold shrink-0 transition hover:opacity-80"
          style={{ background: "var(--bg-card)", border: "1px solid var(--border)", color: "var(--text-secondary)" }}
        >
          {editLabel ?? "Edit →"}
        </Link>
      )}
      {url && (
        <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold shrink-0 hover:underline" style={{ color: "var(--accent-text)" }}>
          Open ↗
        </a>
      )}
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          title="Delete"
          className="p-1 rounded-full transition hover:text-[var(--danger-text)] hover:bg-red-500/10 shrink-0"
          style={{ color: "var(--text-muted)" }}
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
        </button>
      )}
    </div>
  );
}
