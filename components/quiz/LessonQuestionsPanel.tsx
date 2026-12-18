"use client";

import type { FormQuestion } from "@/types/form";
import type { Lesson } from "@/types/lesson";
import { hasOwnQuestions, lessonOwnQuestions } from "@/lib/curriculum/quizPool";

/**
 * Adds the selected lessons' own quiz questions (written in Lesson Content) to a quiz.
 * Lessons with their own questions use them; AI drafting is only for lessons without any.
 */
export default function LessonQuestionsPanel({ lessons, questions, onAdd }: {
  lessons: Lesson[];
  questions: FormQuestion[];
  onAdd: (qs: FormQuestion[]) => void;
}) {
  const withOwn = lessons.filter(hasOwnQuestions);
  if (withOwn.length === 0) return null;
  const present = new Set(questions.map(q => q.id));
  const all = lessonOwnQuestions(withOwn);
  const missing = all.filter(q => !present.has(q.id));
  const without = lessons.length - withOwn.length;

  return (
    <div className="rounded-3xl p-5 space-y-3" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
      <p className="text-xs font-semibold uppercase tracking-widest text-[var(--accent-text)]">Lessons&apos; own questions</p>
      <p className="text-xs -mt-1" style={{ color: "var(--text-muted)" }}>
        {withOwn.length} of {lessons.length} selected lesson{lessons.length === 1 ? "" : "s"} {withOwn.length === 1 ? "has" : "have"} {all.length} question{all.length === 1 ? "" : "s"} written in Lesson Content.
        Each answer&apos;s explanation is shown as feedback.
        {without > 0 && ` ${without} lesson${without === 1 ? " has" : "s have"} none yet.`}
      </p>
      <button type="button" onClick={() => onAdd(missing)} disabled={missing.length === 0}
        className="rounded-full bg-[#0cc0df] px-4 py-2 text-xs font-semibold text-[#0a0b13] hover:opacity-90 disabled:opacity-50 transition">
        {missing.length === 0 ? "All added" : `Add ${missing.length} question${missing.length === 1 ? "" : "s"}`}
      </button>
    </div>
  );
}
