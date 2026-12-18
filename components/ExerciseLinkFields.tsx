"use client";

// Language and lesson pickers shared by the new and edit exercise pages, plus the per-language help
// for starter code and tests. NeXTBox runs `javascript` and `html-css`; see NeXTBox lib/runner.ts.

import { useEffect, useState } from "react";
import type { ExerciseLanguage } from "@/types/exercise";
import type { Lesson } from "@/types/lesson";
import type { Course } from "@/types/course";

export const LANGUAGE_LABELS: Record<ExerciseLanguage, string> = {
  "html-css": "HTML & CSS",
  javascript: "JavaScript",
  python: "Python (NeXTBox can't run it yet)",
};

export const STARTER_CODE: Record<ExerciseLanguage, string> = {
  "html-css": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"UTF-8\">\n  <title>Practice</title>\n  <style>\n    /* Your CSS here */\n  </style>\n</head>\n<body>\n  <!-- Your HTML here -->\n</body>\n</html>\n",
  javascript: "function solution() {\n  // Your code here\n}",
  python: "def solution():\n    # Your code here\n    pass\n",
};

export const TEST_PLACEHOLDER: Record<ExerciseLanguage, string> = {
  "html-css": `assert($('label[for="email"]'), "Give the email input a label")`,
  javascript: `assert(solution(2, 3) === 5, "should return 5")`,
  python: `assert(solution(2, 3) === 5, "should return 5")`,
};

export function TestHelp({ language }: { language: ExerciseLanguage }) {
  const code = "text-[var(--accent-text)]";
  if (language === "html-css") {
    return (
      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
        The student&apos;s code is the page. Tests run after it loads, against the rendered page, with{" "}
        <code className={code}>assert(condition, message)</code>, <code className={code}>$(selector)</code>,{" "}
        <code className={code}>$$(selector)</code> (a list), <code className={code}>css(selector, &quot;color&quot;)</code> (computed value, e.g.{" "}
        <code className={code}>&quot;rgb(0, 0, 128)&quot;</code>), <code className={code}>text(selector)</code> and{" "}
        <code className={code}>html</code> (the code as written). Write the message as the fix the student should make.
      </p>
    );
  }
  return (
    <p className="text-xs" style={{ color: "var(--text-muted)" }}>
      Each test runs in a sandboxed iframe. Use <code className={code}>assert(condition, message)</code> to check results.
    </p>
  );
}

/** The course's lessons in course order, labelled with their lesson code when they have one. */
export function useCourseLessons(courseId: string | undefined) {
  const [lessons, setLessons] = useState<{ id: string; label: string }[]>([]);
  const [course, setCourse] = useState<Course | null>(null);
  useEffect(() => {
    if (!courseId) return;
    Promise.all([
      fetch(`/api/courses/${courseId}`).then(r => r.json()),
      fetch(`/api/lessons?courseId=${courseId}`).then(r => r.json()),
    ]).then(([c, ls]: [Course, Lesson[]]) => {
      const order = new Map((c?.lessonIds ?? []).map((id, i) => [id, i]));
      setCourse(c?.id ? c : null);
      setLessons((Array.isArray(ls) ? ls : [])
        .filter(l => order.has(l.id))
        .sort((a, b) => order.get(a.id)! - order.get(b.id)!)
        .map(l => ({ id: l.id, label: l.structured?.code ? `${l.structured.code} · ${l.title}` : l.title })));
    }).catch(() => {});
  }, [courseId]);
  return { lessons, course };
}

const inputClass = "w-full rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] transition";
const inputStyle = { background: "var(--bg-card-hover)", color: "var(--text-primary)", border: "1px solid var(--border)" };

export function ExerciseLinkFields({ language, onLanguage, lessonId, onLesson, lessons }: {
  language: ExerciseLanguage;
  onLanguage: (l: ExerciseLanguage) => void;
  lessonId: string;
  onLesson: (id: string) => void;
  lessons: { id: string; label: string }[];
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <label htmlFor="exercise-language" className="text-xs mb-1 block" style={{ color: "var(--text-muted)" }}>Language</label>
        <select id="exercise-language" value={language} onChange={e => onLanguage(e.target.value as ExerciseLanguage)} className={inputClass} style={inputStyle}>
          {(Object.keys(LANGUAGE_LABELS) as ExerciseLanguage[]).map(l => <option key={l} value={l}>{LANGUAGE_LABELS[l]}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="exercise-lesson" className="text-xs mb-1 block" style={{ color: "var(--text-muted)" }}>Lesson</label>
        <select id="exercise-lesson" value={lessonId} onChange={e => onLesson(e.target.value)} className={inputClass} style={inputStyle}>
          <option value="">Not linked to a lesson</option>
          {lessons.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
      </div>
    </div>
  );
}
