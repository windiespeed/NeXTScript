"use client";

import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import type { Course, CourseModule } from "@/types/course";
import type { Lesson } from "@/types/lesson";
import type { FormQuestion } from "@/types/form";
import { emptyQuestion } from "@/types/form";
import { getSectionContent } from "@/lib/sections";
import LessonQuestionsPanel from "@/components/quiz/LessonQuestionsPanel";
import { hasOwnQuestions } from "@/lib/curriculum/quizPool";
import { clearDraft } from "@/lib/draftStorage";
import { useDraftAutosave, useDraftRestore } from "@/hooks/useDraftAutosave";
import { parsePastedQuestions } from "@/lib/parseQuestions";

const inputClass = "w-full rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] transition placeholder:text-[var(--text-muted)]";
const inputStyle = { background: "var(--bg-card-hover)", color: "var(--text-primary)", border: "1px solid var(--border)" };
const cardClass = "rounded-3xl p-5 space-y-4";
const cardStyle = { background: "var(--bg-card)", border: "1px solid var(--border)" };
const sectionLabel = "text-xs font-semibold uppercase tracking-widest text-[var(--accent-text)]";

interface QuizEditDraft {
  quizTitle: string;
  questions: FormQuestion[];
  lessonIds: string[];
  courseId: string;
  moduleId: string;
  mcCount: number;
  saCount: number;
}

export default function EditQuizPage() {
  useSession({ required: true });
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [courses, setCourses] = useState<Course[]>([]);
  const [allLessons, setAllLessons] = useState<Lesson[]>([]);
  const [hasAiKey, setHasAiKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  // Quiz content
  const [quizTitle, setQuizTitle] = useState("");
  const [questions, setQuestions] = useState<FormQuestion[]>([]);
  const [lessonIds, setLessonIds] = useState<string[]>([]);
  const [courseId, setCourseId] = useState("");
  const [moduleId, setModuleId] = useState("");
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState("");

  // AI
  const [mcCount, setMcCount] = useState(8);
  const [saCount, setSaCount] = useState(2);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState("");

  // Save
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);

  // Generate Google Form
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState("");
  const [formUrl, setFormUrl] = useState("");

  const draftKey = `quiz:edit:${id}`;
  // Restore only after the initial fetch has hydrated the form from Firestore — otherwise the
  // fetch's later .then() would overwrite the just-restored draft with the last-saved version,
  // silently discarding whatever unsaved edits the draft was protecting.
  useDraftRestore<QuizEditDraft>(!loading && !notFound ? draftKey : null, (draft) => {
    setQuizTitle(draft.quizTitle);
    setQuestions(draft.questions);
    setLessonIds(draft.lessonIds);
    setCourseId(draft.courseId);
    setModuleId(draft.moduleId);
    setMcCount(draft.mcCount);
    setSaCount(draft.saCount);
  });
  useDraftAutosave<QuizEditDraft>(draftKey, {
    quizTitle, questions, lessonIds, courseId, moduleId, mcCount, saCount,
  }, !loading);

  useEffect(() => {
    Promise.all([
      fetch(`/api/projects/${id}`).then(r => r.ok ? r.json() : null),
      fetch("/api/courses").then(r => r.json()),
      fetch("/api/lessons").then(r => r.json()),
      fetch("/api/user/settings").then(r => r.json()),
    ]).then(([quiz, c, l, s]) => {
      if (!quiz) { setNotFound(true); setLoading(false); return; }
      setQuizTitle(quiz.title ?? "");
      setQuestions(Array.isArray(quiz.questions) ? quiz.questions : []);
      setLessonIds(Array.isArray(quiz.lessonIds) ? quiz.lessonIds : []);
      setCourseId(quiz.courseId ?? "");
      setModuleId(quiz.moduleId ?? "");
      if (quiz.url) setFormUrl(quiz.url);
      setCourses(Array.isArray(c) ? c : []);
      setAllLessons(Array.isArray(l) ? l : []);
      setHasAiKey(s.hasKey ?? false);
      setLoading(false);
    }).catch(() => { setNotFound(true); setLoading(false); });
  }, [id]);

  // Derived
  const selectedCourse = courses.find(c => c.id === courseId);
  const modules: CourseModule[] = selectedCourse?.modules ?? [];
  const courseLessons = allLessons.filter(l => l.courseId === courseId);
  // Quizzes are reached through their course, so Back returns there (older quizzes only link lessons).
  const backCourseId = courseId || allLessons.find(l => lessonIds.includes(l.id))?.courseId || "";
  const selectedLessonIds = new Set(lessonIds);

  function toggleLesson(lid: string) {
    setLessonIds(prev =>
      prev.includes(lid) ? prev.filter(x => x !== lid) : [...prev, lid]
    );
  }

  function buildMergedLesson() {
    const targetLessons = allLessons.filter(l => lessonIds.includes(l.id));
    // Read via getSectionContent(), not the legacy field directly — a lesson edited through
    // the new dynamic-sections LessonForm has its real content in `sections`, and the flat
    // field would be stale/blank for it.
    return {
      title: quizTitle || targetLessons.map(l => l.title).join(", "),
      topics: targetLessons.map(l => l.topics).filter(Boolean).join(", "),
      learningTargets: targetLessons.map(l => getSectionContent(l, "learningTargets")).filter(Boolean).join("\n\n"),
      vocabulary: targetLessons.map(l => getSectionContent(l, "vocabulary")).filter(Boolean).join("\n\n"),
      overview: targetLessons.map(l => getSectionContent(l, "lessonOverview")).filter(Boolean).join("\n\n"),
      // Notes to Slides notes when the lesson has them, else its old Classic Slide Content.
      slideContent: targetLessons.map(l => l.slideNotes || l.slideContent).filter(Boolean).join("\n\n"),
      guidedLab: targetLessons.map(l => getSectionContent(l, "guidedLab")).filter(Boolean).join("\n\n"),
      industryBestPractices: targetLessons.map(l => getSectionContent(l, "industryBestPractices")).filter(Boolean).join("\n\n"),
    };
  }

  async function handleAiGenerate() {
    setAiGenerating(true);
    setAiError("");
    try {
      const res = await fetch("/api/ai/quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lesson: buildMergedLesson(), mcCount, saCount, courseId: courseId || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "AI generation failed.");
      const stamped = (data as FormQuestion[]).map(q => ({
        ...q,
        id: `ai_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      }));
      setQuestions(prev => [...prev, ...stamped]);
    } catch (err: any) {
      setAiError(err.message);
    } finally {
      setAiGenerating(false);
    }
  }

  async function handleSave() {
    if (!quizTitle.trim()) { setSaveError("Quiz title is required."); return; }
    if (questions.length === 0) { setSaveError("Add at least one question."); return; }
    if (!courseId) { setSaveError("Course is required."); return; }
    setSaving(true);
    setSaveError("");
    setSaved(false);
    try {
      const res = await fetch(`/api/projects/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: quizTitle.trim(),
          questions,
          lessonIds,
          courseId,
          ...(moduleId ? { moduleId } : { moduleId: "" }),
        }),
      });
      if (!res.ok) throw new Error("Failed to save.");
      clearDraft(draftKey);
      setSaved(true);
    } catch (err: any) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleGenerateForm() {
    if (!quizTitle.trim()) { setSaveError("Quiz title is required before generating."); return; }
    if (questions.length === 0) { setSaveError("Add at least one question before generating."); return; }
    if (!courseId) { setSaveError("Course is required before generating."); return; }
    setGenerating(true);
    setGenerateError("");
    // Auto-save first so the API sees the latest questions
    try {
      const saveRes = await fetch(`/api/projects/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: quizTitle.trim(),
          questions,
          lessonIds,
          courseId,
          ...(moduleId ? { moduleId } : { moduleId: "" }),
        }),
      });
      if (!saveRes.ok) throw new Error("Failed to save before generating.");
      clearDraft(draftKey);
      setSaved(true);
    } catch (err: any) {
      setGenerateError(err.message);
      setGenerating(false);
      return;
    }
    try {
      const res = await fetch(`/api/generate/quiz/${id}`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Generation failed.");
      setFormUrl(data.url);
    } catch (err: any) {
      setGenerateError(err.message);
    } finally {
      setGenerating(false);
    }
  }

  function addQuestion() {
    setQuestions(prev => [...prev, emptyQuestion(`q_${Date.now()}`)]);
  }

  function importQuestions(parsed: FormQuestion[]) {
    setQuestions(prev => [...prev, ...parsed]);
  }

  function updateQuestion(qid: string, patch: Partial<FormQuestion>) {
    setQuestions(prev => prev.map(q => q.id === qid ? { ...q, ...patch } : q));
  }

  function removeQuestion(qid: string) {
    setQuestions(prev => prev.filter(q => q.id !== qid));
  }

  function updateOption(qId: string, idx: number, value: string) {
    setQuestions(prev => prev.map(q =>
      q.id === qId ? { ...q, options: q.options.map((o, i) => i === idx ? value : o) } : q
    ));
  }

  function addOption(qId: string) {
    setQuestions(prev => prev.map(q => q.id === qId ? { ...q, options: [...q.options, ""] } : q));
  }

  function removeOption(qId: string, idx: number) {
    setQuestions(prev => prev.map(q =>
      q.id === qId && q.options.length > 2 ? { ...q, options: q.options.filter((_, i) => i !== idx) } : q
    ));
  }

  if (loading) return <p className="text-sm text-[var(--accent-text)] mt-10">Loading…</p>;
  if (notFound) return <p className="text-sm text-[var(--danger-text)] mt-10">Quiz not found.</p>;

  const canAiGenerate = hasAiKey && lessonIds.length > 0;
  const quizLessons = allLessons.filter(l => lessonIds.includes(l.id));
  // Every selected lesson has its own questions: the quiz is made from them, not drafted by AI.
  const allHaveOwn = quizLessons.length > 0 && quizLessons.every(hasOwnQuestions);
  const importPreview = importText.trim() ? parsePastedQuestions(importText) : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <button onClick={() => router.push(backCourseId ? `/courses/${backCourseId}` : "/courses")} className="text-sm text-[var(--accent-text)] hover:underline mb-2 block">
          ← {backCourseId ? "Back to Course" : "Back to Courses"}
        </button>
        <h1 className="text-2xl font-bold" style={{ color: "var(--text-primary)" }}>Edit Quiz</h1>
        <p className="text-sm mt-1" style={{ color: "var(--text-secondary)" }}>
          Update quiz questions and assignment.
        </p>
      </div>

      {/* ── Assignment ── */}
      <div className={cardClass} style={cardStyle}>
        <p className={sectionLabel}>Assignment</p>

        <div>
          <label htmlFor="quizzes-id-course" className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Course <span className="text-[var(--danger-text)]">*</span></label>
          <select id="quizzes-id-course"
            value={courseId}
            onChange={e => { setCourseId(e.target.value); setModuleId(""); setLessonIds([]); }}
            className={inputClass}
            style={inputStyle}
          >
            <option value="">— Select a course —</option>
            {courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </div>

        {courseId && modules.length > 0 && (
          <div>
            <label htmlFor="quizzes-id-module" className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Module <span className="text-[var(--danger-text)]">*</span></label>
            <select id="quizzes-id-module" value={moduleId} onChange={e => setModuleId(e.target.value)} className={inputClass} style={inputStyle}>
              <option value="">— Select a module —</option>
              {modules.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
            </select>
          </div>
        )}

        {courseId && courseLessons.length > 0 && (
          <div>
            <label className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Lessons</label>
            <div className="space-y-1 max-h-60 overflow-y-auto rounded-2xl p-1" style={{ border: "1px solid var(--border)" }}>
              {courseLessons.map(lesson => (
                <button
                  key={lesson.id}
                  onClick={() => toggleLesson(lesson.id)}
                  className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left transition hover:bg-[var(--bg-card-hover)]"
                >
                  <div
                    className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition ${selectedLessonIds.has(lesson.id) ? "bg-[#0cc0df] border-[#0cc0df]" : "border-[var(--border)]"}`}
                    style={selectedLessonIds.has(lesson.id) ? {} : { background: "var(--bg-body)" }}
                  >
                    {selectedLessonIds.has(lesson.id) && (
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-2.5 h-2.5 text-[#0a0b13]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium truncate" style={{ color: "var(--text-primary)" }}>{lesson.title}</p>
                    {lesson.subtitle && <p className="text-[10px] truncate" style={{ color: "var(--text-muted)" }}>{lesson.subtitle}</p>}
                  </div>
                </button>
              ))}
            </div>
            {lessonIds.length > 0 && (
              <p className="text-[10px] mt-1" style={{ color: "var(--text-muted)" }}>{lessonIds.length} lesson{lessonIds.length !== 1 ? "s" : ""} selected</p>
            )}
          </div>
        )}
      </div>

      {/* ── Quiz Info ── */}
      <div className={cardClass} style={cardStyle}>
        <p className={sectionLabel}>Quiz Info</p>
        <div>
          <label htmlFor="quizzes-id-quiz-title" className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Quiz Title <span className="text-[var(--danger-text)]">*</span></label>
          <input id="quizzes-id-quiz-title"
            type="text"
            value={quizTitle}
            onChange={e => setQuizTitle(e.target.value)}
            placeholder="e.g. Module 1 Review Quiz"
            className={inputClass}
            style={inputStyle}
          />
        </div>
      </div>

      {/* ── Lessons' own questions (the default for lessons that have them) ── */}
      <LessonQuestionsPanel lessons={quizLessons} questions={questions} onAdd={qs => setQuestions(prev => [...prev, ...qs])} />

      {/* ── AI Generate: only for lessons without their own questions ── */}
      {hasAiKey && !allHaveOwn && (
        <div className={cardClass} style={cardStyle}>
          <p className={sectionLabel}>AI Generation</p>
          <p className="text-xs -mt-1" style={{ color: "var(--text-muted)" }}>
            AI generates questions from selected lessons and appends them below.
          </p>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="quizzes-id-multiple-choice" className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Multiple Choice</label>
              <input id="quizzes-id-multiple-choice" type="number" min={0} max={50} value={mcCount} onChange={e => setMcCount(Math.min(50, Math.max(0, Number(e.target.value))))} className={inputClass} style={inputStyle} />
            </div>
            <div>
              <label htmlFor="quizzes-id-short-answer" className="block text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Short Answer</label>
              <input id="quizzes-id-short-answer" type="number" min={0} max={50} value={saCount} onChange={e => setSaCount(Math.min(50, Math.max(0, Number(e.target.value))))} className={inputClass} style={inputStyle} />
            </div>
          </div>
          {aiError && <p role="alert" className="text-xs text-[var(--danger-text)]">{aiError}</p>}
          <button
            onClick={handleAiGenerate}
            disabled={aiGenerating || !canAiGenerate}
            title={!canAiGenerate ? "Select at least one lesson first" : undefined}
            className="rounded-full bg-gradient-to-r from-[#ff8c4a] to-[#e55a1e] px-4 py-2 text-xs font-semibold text-[#0a0b13] hover:opacity-90 disabled:opacity-50 transition"
          >
            {aiGenerating ? (
              <span className="flex items-center gap-2">
                <svg className="animate-spin w-3.5 h-3.5" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/></svg>
                Generating…
              </span>
            ) : `AI Generate (${mcCount} MC + ${saCount} SA)`}
          </button>
        </div>
      )}

      {/* ── Questions ── */}
      <div className={cardClass} style={cardStyle}>
        <div className="flex items-center justify-between">
          <p className={sectionLabel}>Questions ({questions.length})</p>
          <div className="flex gap-2">
            <button
              onClick={() => setShowImport(v => !v)}
              className="rounded-full px-3 py-1.5 text-xs font-semibold transition hover:bg-[var(--bg-card-hover)]"
              style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
            >
              {showImport ? "Cancel Import" : "Import Questions"}
            </button>
            <button
              onClick={addQuestion}
              className="rounded-full px-3 py-1.5 text-xs font-semibold transition hover:bg-[var(--bg-card-hover)]"
              style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
            >
              + Add Question
            </button>
          </div>
        </div>

        {showImport && (
          <div className="rounded-2xl p-4 space-y-3" style={{ background: "var(--bg-card-hover)", border: "1px solid var(--border)" }}>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Paste questions, one per blank line (or numbered &lsquo;1.&rsquo;, &lsquo;2.&rsquo;...). Lines starting with &lsquo;a)&rsquo;, &lsquo;-&rsquo;, or &lsquo;*&rsquo; become
              multiple-choice options — mark the correct one with a trailing *. Questions with no options become short-answer.
            </p>
            <textarea aria-label="Questions to import"
              value={importText}
              onChange={e => setImportText(e.target.value)}
              rows={8}
              placeholder={"What is the capital of France?\na) London\nb) Paris*\nc) Berlin\nd) Madrid\n\nExplain the water cycle in your own words."}
              className={`${inputClass} font-mono`}
              style={inputStyle}
            />
            {importText.trim() && (
              <p className="text-[10px]" style={{ color: importPreview.length > 0 ? "var(--success-text)" : "var(--danger-text)" }}>
                {importPreview.length > 0
                  ? `${importPreview.length} question${importPreview.length !== 1 ? "s" : ""} detected`
                  : "No questions detected — check the format above."}
              </p>
            )}
            <button
              onClick={() => { importQuestions(importPreview); setImportText(""); setShowImport(false); }}
              disabled={importPreview.length === 0}
              className="rounded-full px-4 py-1.5 text-xs font-bold transition hover:opacity-90 disabled:opacity-40"
              style={{ background: "#0cc0df", color: "#0a0b13" }}
            >
              Add {importPreview.length || ""} Question{importPreview.length !== 1 ? "s" : ""}
            </button>
          </div>
        )}

        {questions.length === 0 ? (
          <p className="text-xs text-center py-6" style={{ color: "var(--text-muted)" }}>
            No questions yet — use AI Generate above, add manually, or import from pasted text.
          </p>
        ) : (
          <div className="space-y-4">
            {questions.map((q, i) => (
              <div key={q.id} className="rounded-2xl p-4 space-y-3" style={{ background: "var(--bg-card-hover)", border: "1px solid var(--border)" }}>
                <div className="flex items-start gap-2">
                  <span className="text-[10px] font-bold mt-1.5 shrink-0" style={{ color: "var(--text-muted)" }}>Q{i + 1}</span>
                  <div className="flex-1 space-y-2">
                    <input aria-label={`Question ${i + 1} text`}
                      type="text"
                      value={q.text}
                      onChange={e => updateQuestion(q.id, { text: e.target.value })}
                      placeholder="Question text"
                      className={inputClass}
                      style={inputStyle}
                    />
                    <div className="flex items-center gap-3">
                      <select aria-label={`Question ${i + 1} type`}
                        value={q.type}
                        onChange={e => updateQuestion(q.id, { type: e.target.value as FormQuestion["type"] })}
                        className="rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-[var(--focus-ring)]"
                        style={{ background: "var(--bg-card)", color: "var(--text-primary)", border: "1px solid var(--border)" }}
                      >
                        <option value="multiple_choice">Multiple Choice</option>
                        <option value="short_answer">Short Answer</option>
                        <option value="paragraph">Paragraph</option>
                      </select>
                      <label className="flex items-center gap-1.5 text-xs cursor-pointer" style={{ color: "var(--text-secondary)" }}>
                        <input type="checkbox" checked={q.required} onChange={e => updateQuestion(q.id, { required: e.target.checked })} className="accent-[#0cc0df]" />
                        Required
                      </label>
                    </div>
                    {q.type === "multiple_choice" && (
                      <div className="space-y-1.5">
                        {q.options.map((opt, oi) => (
                          <div key={oi} className="flex items-center gap-2">
                            <input aria-label={`Mark option ${oi + 1} correct`}
                              type="radio"
                              name={`correct-${q.id}`}
                              checked={q.correctAnswer === opt && opt.trim() !== ""}
                              onChange={() => { updateOption(q.id, oi, opt); updateQuestion(q.id, { correctAnswer: opt }); }}
                              className="accent-[#0cc0df] shrink-0"
                              title="Mark as correct answer"
                            />
                            <input aria-label={`Question ${i + 1} option ${oi + 1}`}
                              type="text"
                              value={opt}
                              onChange={e => updateOption(q.id, oi, e.target.value)}
                              placeholder={`Option ${oi + 1}`}
                              className={`flex-1 ${inputClass}`}
                              style={inputStyle}
                            />
                            {q.options.length > 2 && (
                              <button aria-label={`Remove option ${oi + 1}`} onClick={() => removeOption(q.id, oi)} className="text-xs hover:text-[var(--danger-text)] transition shrink-0" style={{ color: "var(--text-muted)" }}>×</button>
                            )}
                          </div>
                        ))}
                        <button onClick={() => addOption(q.id)} className="text-xs hover:underline" style={{ color: "var(--accent-text)" }}>
                          + Add option
                        </button>
                      </div>
                    )}
                  </div>
                  <button aria-label={`Remove question ${i + 1}`}
                    onClick={() => removeQuestion(q.id)}
                    className="p-1 rounded-full transition hover:text-[var(--danger-text)] hover:bg-red-500/10 shrink-0"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Save & Generate ── */}
      <div className="space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <button
            onClick={handleSave}
            disabled={saving || !quizTitle.trim() || questions.length === 0 || !courseId || (modules.length > 0 && !moduleId)}
            className="rounded-full bg-gradient-to-r from-[#ff8c4a] to-[#e55a1e] px-6 py-2.5 text-sm font-bold text-[#0a0b13] hover:opacity-90 disabled:opacity-50 transition shadow"
          >
            {saving ? "Saving…" : "Save Changes"}
          </button>
          <button
            onClick={handleGenerateForm}
            disabled={generating || saving || !quizTitle.trim() || questions.length === 0 || !courseId || (modules.length > 0 && !moduleId)}
            className="rounded-full px-6 py-2.5 text-sm font-bold transition hover:opacity-90 disabled:opacity-50 shadow"
            style={{ background: "#0cc0df", color: "#0a0b13" }}
          >
            {generating ? "Generating…" : formUrl ? "Regenerate Google Form" : "Generate Google Form"}
          </button>
          {saved && !saving && <p role="status" className="text-xs font-semibold" style={{ color: "var(--success-text)" }}>Changes saved!</p>}
        </div>
        {saveError && <p role="alert" className="text-xs text-[var(--danger-text)]">{saveError}</p>}
        {generateError && <p role="alert" className="text-xs text-[var(--danger-text)]">{generateError}</p>}
        {formUrl && (
          <div className="flex items-center gap-3 rounded-2xl px-4 py-3" style={{ background: "rgba(12,192,223,0.06)", border: "1px solid rgba(12,192,223,0.2)" }}>
            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="#0cc0df" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            <p className="text-xs font-semibold flex-1" style={{ color: "var(--text-primary)" }}>Google Form generated</p>
            <a href={formUrl} target="_blank" rel="noopener noreferrer"
              className="text-xs font-semibold hover:underline shrink-0" style={{ color: "var(--accent-text)" }}>
              Open in Google Forms →
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
