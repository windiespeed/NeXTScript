"use client";

import type { Block, StructuredLesson } from "@/lib/curriculum/schema";
import { labTaskText } from "@/lib/curriculum/schema";

const muted = { color: "var(--text-muted)" };
const secondary = { color: "var(--text-secondary)" };
const primary = { color: "var(--text-primary)" };

function Part({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-semibold uppercase tracking-widest text-[var(--accent-text)]">
        {title} {note && <span className="normal-case tracking-normal font-normal" style={muted}>{note}</span>}
      </p>
      <div className="text-xs space-y-1" style={primary}>{children}</div>
    </div>
  );
}

function blockBody(b: Block): React.ReactNode {
  switch (b.type) {
    case "concept":
      return (
        <>
          {b.lead && <p>{b.lead}</p>}
          <ul className="list-disc pl-4">{b.bullets.map((x, i) => <li key={i}>{x}</li>)}</ul>
          {b.aside && <p style={secondary}><strong>{b.aside.label}:</strong> {b.aside.body}</p>}
        </>
      );
    case "code":
      return (
        <>
          <pre className="rounded-lg p-2 overflow-x-auto text-[11px]" style={{ background: "var(--bg-card-hover)" }}>{b.lines.join("\n")}</pre>
          {b.output && <pre className="rounded-lg p-2 overflow-x-auto text-[11px]" style={{ background: "var(--bg-card-hover)", ...secondary }}>{b.output.join("\n")}</pre>}
          <ul className="list-disc pl-4">{b.pointOut.map((x, i) => <li key={i}>{x}</li>)}</ul>
          {b.expectedResult && <p style={secondary}>You should see: {b.expectedResult}</p>}
          {b.commonTypo && <p style={secondary}>Common typo: {b.commonTypo}</p>}
        </>
      );
    case "compare":
      return (
        <div className="grid grid-cols-2 gap-2">
          {[b.left, b.right].map((side, i) => (
            <div key={i}><p className="font-semibold">{side.heading}</p><ul className="list-disc pl-4">{side.points.map((p, j) => <li key={j}>{p}</li>)}</ul></div>
          ))}
        </div>
      );
    case "cards":
      return <ul className="list-disc pl-4">{b.cards.map((c, i) => <li key={i}><strong>{c.heading}</strong>: {c.body}</li>)}</ul>;
    case "steps":
      return <ol className="list-decimal pl-4">{b.steps.map((s, i) => <li key={i}><strong>{s.title}</strong>: {s.detail}</li>)}</ol>;
    case "table":
      return (
        <table className="text-[11px]">
          <thead><tr>{b.columns.map((c, i) => <th key={i} className="text-left pr-3">{c}</th>)}</tr></thead>
          <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="pr-3">{c}</td>)}</tr>)}</tbody>
        </table>
      );
    case "pitfalls":
      return <ul className="list-disc pl-4">{b.pairs.map((p, i) => <li key={i}>✗ {p.wrong} → ✓ {p.right}{p.why ? ` (${p.why})` : ""}</li>)}</ul>;
    case "callout":
      return <p>{b.body}</p>;
  }
}

function blockTitle(b: Block): string {
  return b.type === "callout" ? b.heading : b.title;
}

function Questions({ questions }: { questions: NonNullable<StructuredLesson["quiz"]>["perLesson"] }) {
  return (
    <ol className="list-decimal pl-4 space-y-2">
      {(questions ?? []).map(q => (
        <li key={q.id}>
          <p>{q.stem} {q.objectiveRef && <span style={muted}>({q.objectiveRef})</span>}</p>
          {q.code && <pre className="rounded-lg p-2 text-[11px]" style={{ background: "var(--bg-card-hover)" }}>{q.code.join("\n")}</pre>}
          <ul className="pl-2 space-y-0.5">
            {q.options.map(o => (
              <li key={o.id}>
                <span className="font-semibold" style={{ color: o.id === q.answerId ? "var(--accent-text)" : "var(--text-primary)" }}>
                  {o.id === q.answerId ? "✓" : "·"} {o.text}
                </span>
                <span style={secondary}> — {o.explanation}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

/** A read-only view of a lesson's structured content, for reviewing an AI draft before saving. */
export default function LessonDraftPreview({ lesson, keptParts = [] }: { lesson: StructuredLesson; keptParts?: string[] }) {
  const kept = (part: string) => (keptParts.includes(part) ? "(already on the lesson: kept)" : undefined);
  const lab = lesson.lab;
  return (
    <div className="space-y-4">
      {lesson.prerequisites && <Part title="Prerequisites" note={kept("prerequisites")}><p>{lesson.prerequisites}</p></Part>}
      {lesson.objectives?.length ? (
        <Part title="Objectives" note={kept("objectives")}>
          <ul className="list-disc pl-4">{lesson.objectives.map(o => <li key={o.id}>{o.text} <span style={muted}>({o.id})</span></li>)}</ul>
        </Part>
      ) : null}
      {lesson.blocks?.length ? (
        <Part title="Teaching blocks" note={kept("blocks")}>
          <div className="space-y-3">
            {lesson.blocks.map(b => {
              const checks = (lesson.progressChecks ?? []).filter(c => c.afterBlock === b.id);
              return (
                <div key={b.id} className="rounded-xl p-3 space-y-1" style={{ border: "1px solid var(--border)" }}>
                  <p className="font-semibold">{blockTitle(b)} <span className="font-normal" style={muted}>{b.type}{b.minutes ? ` · ${b.minutes} min` : ""}</span></p>
                  {blockBody(b)}
                  {checks.map(c => (
                    <div key={c.id} className="rounded-lg p-2 mt-1" style={{ background: "var(--accent-bg)" }}>
                      <p><strong>Progress check:</strong> {c.instruction}</p>
                      <p style={secondary}>Expect: {c.expected}</p>
                      <p style={secondary}>If it fails: {c.ifItFails}</p>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </Part>
      ) : null}
      {lesson.troubleshooting?.length ? (
        <Part title="Troubleshooting" note={kept("troubleshooting")}>
          <ul className="list-disc pl-4">
            {lesson.troubleshooting.map((t, i) => <li key={i}><strong>{t.symptom}</strong>: {t.cause}. {t.fix}{t.notActuallyBroken ? " (expected)" : ""}</li>)}
          </ul>
        </Part>
      ) : null}
      {lab && (
        <Part title="Lab" note={kept("lab") ?? `${lab.minutes} min`}>
          <p>{lab.brief}</p>
          {lab.materials?.length ? <p style={secondary}>Materials: {lab.materials.join("; ")}</p> : null}
          <ol className="list-decimal pl-4">
            {lab.tasks.map((t, i) => <li key={i}>{labTaskText(t)} {typeof t === "object" && t.skill && <span style={muted}>[{t.skill}{t.detail ? `, ${t.detail}` : ""}]</span>}</li>)}
          </ol>
          <p className="font-semibold mt-1">Done when</p>
          <ul className="list-disc pl-4">{lab.doneWhen.map((d, i) => <li key={i}>{d}</li>)}</ul>
          {lab.rubric?.length ? (
            <>
              <p className="font-semibold mt-1">Rubric (pass / not yet)</p>
              <ul className="list-disc pl-4">{lab.rubric.map(c => <li key={c.id}>{c.text} <span style={muted}>({c.check}{c.checker ? `: ${c.checker}` : ""}{c.objectiveRef ? `, ${c.objectiveRef}` : ""})</span></li>)}</ul>
            </>
          ) : null}
          {lab.sample && <p style={secondary}>Sample: {lab.sample}</p>}
          {lab.submitTo && <p style={secondary}>Submit: {lab.submitTo}</p>}
          {lab.stretch && <p style={secondary}>Stretch: {lab.stretch}</p>}
        </Part>
      )}
      {lesson.quiz?.perLesson?.length ? (
        <Part title="Quiz" note={kept("quiz")}><Questions questions={lesson.quiz.perLesson} /></Part>
      ) : null}
      {lesson.quiz?.spacedReview?.length ? (
        <Part title="Spaced review" note="(on the previous lesson)"><Questions questions={lesson.quiz.spacedReview} /></Part>
      ) : null}
      {lesson.selfCheck?.length ? (
        <Part title="Self-check" note={kept("selfCheck")}><ul className="list-disc pl-4">{lesson.selfCheck.map((s, i) => <li key={i}>{s}</li>)}</ul></Part>
      ) : null}
      {lesson.nextLessonTeaser && <Part title="Next lesson teaser" note={kept("nextLessonTeaser")}><p>{lesson.nextLessonTeaser}</p></Part>}
      {lesson.instructorNotes && (
        <Part title="Instructor notes" note={kept("instructorNotes")}>
          {lesson.instructorNotes.facilitation && <p>{lesson.instructorNotes.facilitation}</p>}
          {lesson.instructorNotes.liveDemo?.length ? <p style={secondary}>Live demo: {lesson.instructorNotes.liveDemo.join("; ")}</p> : null}
          {lesson.instructorNotes.commonStucks?.length ? <p style={secondary}>Common stucks: {lesson.instructorNotes.commonStucks.join("; ")}</p> : null}
        </Part>
      )}
    </div>
  );
}
