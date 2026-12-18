"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- the form edits a loose copy of StructuredLesson; cleanStructured() validates it on save */

import type { ReactNode } from "react";
import type { Block } from "@/lib/curriculum/schema";
import { CALLOUT_VARIANTS } from "@/lib/deck/schema";
import { BLOCK_TYPE_LABELS, newBlock, uniqueId } from "@/lib/curriculum/editing";

type Obj = Record<string, any>;
type Set_ = (next: Obj) => void;

const inputClass = "w-full rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] transition placeholder:text-[var(--text-muted)]";
const inputStyle = { background: "var(--bg-card-hover)", color: "var(--text-primary)", border: "1px solid var(--border)" };
const smallBtn = "rounded-lg px-2 py-1 text-[11px] font-semibold transition hover:bg-[var(--bg-card-hover)] disabled:opacity-40";
const smallBtnStyle = { border: "1px solid var(--border)", color: "var(--text-secondary)" };

// ── Field primitives ─────────────────────────────────────────────────────────

function Label({ text, hint }: { text: string; hint?: string }) {
  return (
    <span className="block text-[11px] font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
      {text}
      {hint && <span className="font-normal" style={{ color: "var(--text-muted)" }}> · {hint}</span>}
    </span>
  );
}

export function TextField({ label, hint, value, onChange, multiline, rows = 3, mono, placeholder }: {
  label: string; hint?: string; value: unknown; onChange: (v: string) => void;
  multiline?: boolean; rows?: number; mono?: boolean; placeholder?: string;
}) {
  const v = typeof value === "string" ? value : "";
  return (
    <label className="block">
      <Label text={label} hint={hint} />
      {multiline
        ? <textarea value={v} rows={rows} onChange={e => onChange(e.target.value)} placeholder={placeholder} spellCheck={!mono} className={`${inputClass} ${mono ? "font-mono" : ""}`} style={inputStyle} />
        : <input value={v} onChange={e => onChange(e.target.value)} placeholder={placeholder} className={inputClass} style={inputStyle} />}
    </label>
  );
}

/** A list of strings, one per line. */
function LinesField({ label, hint, value, onChange, mono, rows = 3 }: {
  label: string; hint?: string; value: unknown; onChange: (v: string[]) => void; mono?: boolean; rows?: number;
}) {
  const lines = Array.isArray(value) ? (value as string[]) : [];
  return (
    <label className="block">
      <Label text={label} hint={hint ?? "one per line"} />
      <textarea value={lines.join("\n")} rows={Math.max(rows, Math.min(lines.length + 1, 16))} spellCheck={!mono}
        onChange={e => onChange(e.target.value.split("\n"))}
        className={`${inputClass} ${mono ? "font-mono" : ""}`} style={inputStyle} />
    </label>
  );
}

function NumberField({ label, hint, value, onChange }: { label: string; hint?: string; value: unknown; onChange: (v: number | undefined) => void }) {
  return (
    <label className="block">
      <Label text={label} hint={hint} />
      <input type="number" min={1} value={typeof value === "number" ? value : ""}
        onChange={e => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        className={inputClass} style={inputStyle} />
    </label>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs" style={{ color: "var(--text-secondary)" }}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function Select({ label, hint, value, options, onChange }: {
  label: string; hint?: string; value: string | undefined; options: { value: string; label: string }[]; onChange: (v: string | undefined) => void;
}) {
  return (
    <label className="block">
      <Label text={label} hint={hint} />
      <select value={value ?? ""} onChange={e => onChange(e.target.value || undefined)} className={inputClass} style={inputStyle}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

/** A list of objects with move, remove and add. */
function ListEditor({ items, onChange, render, makeNew, addLabel, itemTitle, max }: {
  items: unknown; onChange: (v: Obj[]) => void; render: (item: Obj, set: Set_, index: number) => ReactNode;
  makeNew: () => Obj; addLabel: string; itemTitle: (item: Obj, i: number) => string; max?: number;
}) {
  const list = Array.isArray(items) ? (items as Obj[]) : [];
  const setAt = (i: number, v: Obj) => onChange(list.map((x, j) => (j === i ? v : x)));
  const move = (i: number, d: number) => {
    const next = [...list];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <div className="space-y-3">
      {list.map((item, i) => (
        <div key={i} className="rounded-xl p-3 space-y-2.5" style={{ border: "1px solid var(--border)" }}>
          <div className="flex items-center gap-2">
            <p className="flex-1 text-[11px] font-semibold uppercase tracking-wider truncate" style={{ color: "var(--accent-text)" }}>{itemTitle(item, i)}</p>
            <button type="button" className={smallBtn} style={smallBtnStyle} disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
            <button type="button" className={smallBtn} style={smallBtnStyle} disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
            <button type="button" className={smallBtn} style={{ ...smallBtnStyle, color: "var(--danger-text)" }} onClick={() => onChange(list.filter((_, j) => j !== i))}>Remove</button>
          </div>
          {render(item, v => setAt(i, v), i)}
        </div>
      ))}
      {(max === undefined || list.length < max) && (
        <button type="button" className={smallBtn} style={{ ...smallBtnStyle, color: "var(--accent-text)" }} onClick={() => onChange([...list, makeNew()])}>
          + {addLabel}
        </button>
      )}
    </div>
  );
}

const grid2 = "grid grid-cols-1 sm:grid-cols-2 gap-3";

// ── Blocks ───────────────────────────────────────────────────────────────────

function BlockFields({ b, set }: { b: Obj; set: Set_ }) {
  const f = (k: string) => (v: unknown) => set({ ...b, [k]: v });
  const body = (() => {
    switch (b.type as Block["type"]) {
      case "concept":
        return (<>
          <TextField label="Lead" hint="optional sentence above the bullets" value={b.lead} onChange={f("lead")} />
          <LinesField label="Bullets" value={b.bullets} onChange={f("bullets")} />
          <div className={grid2}>
            <TextField label="Aside label" hint="optional" value={b.aside?.label} onChange={v => set({ ...b, aside: { ...b.aside, label: v } })} />
            <TextField label="Aside text" value={b.aside?.body} onChange={v => set({ ...b, aside: { ...b.aside, body: v } })} />
          </div>
        </>);
      case "code":
        return (<>
          <div className={grid2}>
            <TextField label="Language" value={b.language} onChange={f("language")} placeholder="html" />
            <TextField label="Caption" hint="optional" value={b.caption} onChange={f("caption")} />
          </div>
          <LinesField label="Code" hint="exactly as typed" mono rows={5} value={b.lines} onChange={f("lines")} />
          <LinesField label="Output" hint="optional, what it prints or shows" mono value={b.output} onChange={f("output")} />
          <LinesField label="Point out" hint="one per line" value={b.pointOut} onChange={f("pointOut")} />
          <TextField label="When it works" hint="guide only" value={b.expectedResult} onChange={f("expectedResult")} />
          <TextField label="Watch for" hint="guide only: the typo students make" value={b.commonTypo} onChange={f("commonTypo")} />
          <Check label="Tell students to type it rather than copy it" checked={b.typeItYourself !== false} onChange={v => set({ ...b, typeItYourself: v ? undefined : false })} />
        </>);
      case "compare":
        return (
          <div className={grid2}>
            {(["left", "right"] as const).map(side => (
              <div key={side} className="space-y-2">
                <TextField label={side === "left" ? "Left heading" : "Right heading"} value={b[side]?.heading} onChange={v => set({ ...b, [side]: { ...b[side], heading: v } })} />
                <LinesField label="Points" value={b[side]?.points} onChange={v => set({ ...b, [side]: { ...b[side], points: v } })} />
              </div>
            ))}
          </div>
        );
      case "cards":
        return <ListEditor items={b.cards} onChange={f("cards")} addLabel="Card" max={6} itemTitle={(_, i) => `Card ${i + 1}`}
          makeNew={() => ({ heading: "", body: "" })}
          render={(c, setC) => (<>
            <div className={grid2}>
              <TextField label="Heading" value={c.heading} onChange={v => setC({ ...c, heading: v })} />
              <TextField label="Tag" hint="optional" value={c.tag} onChange={v => setC({ ...c, tag: v })} />
            </div>
            <TextField label="Text" multiline rows={2} value={c.body} onChange={v => setC({ ...c, body: v })} />
          </>)} />;
      case "steps":
        return <ListEditor items={b.steps} onChange={f("steps")} addLabel="Step" itemTitle={(_, i) => `Step ${i + 1}`}
          makeNew={() => ({ title: "", detail: "" })}
          render={(st, setS) => (<>
            <TextField label="Step" value={st.title} onChange={v => setS({ ...st, title: v })} />
            <TextField label="Detail" multiline rows={2} value={st.detail} onChange={v => setS({ ...st, detail: v })} />
          </>)} />;
      case "table": {
        const cols: string[] = Array.isArray(b.columns) ? b.columns : [];
        const rows: string[][] = Array.isArray(b.rows) ? b.rows : [];
        return (<>
          <TextField label="Columns" hint="separate with |" value={cols.join(" | ")} onChange={v => set({ ...b, columns: v.split("|").map(c => c.trim()) })} />
          <label className="block">
            <Label text="Rows" hint="one row per line, cells separated with |" />
            <textarea rows={Math.max(3, rows.length + 1)} value={rows.map(r => r.join(" | ")).join("\n")}
              onChange={e => set({ ...b, rows: e.target.value.split("\n").map(line => line.split("|").map(c => c.trim())) })}
              className={inputClass} style={inputStyle} />
          </label>
        </>);
      }
      case "pitfalls":
        return <ListEditor items={b.pairs} onChange={f("pairs")} addLabel="Pair" itemTitle={(_, i) => `Pair ${i + 1}`}
          makeNew={() => ({ wrong: "", right: "" })}
          render={(p, setP) => (<>
            <div className={grid2}>
              <TextField label="✗ Wrong" value={p.wrong} onChange={v => setP({ ...p, wrong: v })} />
              <TextField label="✓ Right" value={p.right} onChange={v => setP({ ...p, right: v })} />
            </div>
            <TextField label="Why" hint="optional" value={p.why} onChange={v => setP({ ...p, why: v })} />
          </>)} />;
      case "callout":
        return (<>
          <Select label="Style" value={b.variant} onChange={f("variant")}
            options={[{ value: "", label: "Default" }, ...CALLOUT_VARIANTS.map(v => ({ value: v, label: v }))]} />
          <TextField label="Heading" value={b.heading} onChange={f("heading")} />
          <TextField label="Text" hint="optional" multiline rows={2} value={b.body} onChange={f("body")} />
        </>);
    }
  })();
  return (
    <div className="space-y-2.5">
      <div className={b.type === "callout" ? grid2 : "grid grid-cols-1 sm:grid-cols-[2fr_1fr_90px] gap-3"}>
        {b.type !== "callout" && <TextField label="Title" value={b.title} onChange={f("title")} />}
        <TextField label="Small label" hint="optional" value={b.label} onChange={f("label")} />
        <NumberField label="Minutes" value={b.minutes} onChange={f("minutes")} />
      </div>
      {body}
      <TextField label="Speaker notes" hint="instructor only, never in the guide" multiline rows={2} value={b.notes} onChange={f("notes")} />
    </div>
  );
}

// ── Questions ────────────────────────────────────────────────────────────────

function QuestionFields({ q, set, objectiveOptions }: { q: Obj; set: Set_; objectiveOptions: { value: string; label: string }[] }) {
  const options: Obj[] = Array.isArray(q.options) ? q.options : [];
  return (
    <div className="space-y-2.5">
      <TextField label="Question" multiline rows={2} value={q.stem} onChange={v => set({ ...q, stem: v })} />
      <LinesField label="Code" hint="optional" mono value={q.code} onChange={v => set({ ...q, code: v })} />
      <div className={grid2}>
        <Select label="Kind" value={q.kind} onChange={v => set({ ...q, kind: v })} options={[
          { value: "", label: "—" }, { value: "predictOutput", label: "Predict the output" }, { value: "spotBug", label: "Spot the bug" },
          { value: "whichOne", label: "Which one" }, { value: "fillIn", label: "Fill in" }, { value: "recall", label: "Recall" },
        ]} />
        <Select label="Checks objective" value={q.objectiveRef} onChange={v => set({ ...q, objectiveRef: v })} options={objectiveOptions} />
      </div>
      <ListEditor items={options} max={5} addLabel="Option"
        itemTitle={(o, i) => `Option ${i + 1}${o.id === q.answerId ? " · correct" : ""}`}
        makeNew={() => ({ id: uniqueId("opt", options.map(o => o.id)), text: "", explanation: "" })}
        onChange={v => set({ ...q, options: v })}
        render={(o, setO) => (<>
          <TextField label="Answer" value={o.text} onChange={v => setO({ ...o, text: v })} />
          <TextField label="Explanation" hint="shown to the student after answering" value={o.explanation} onChange={v => setO({ ...o, explanation: v })} />
          <Check label="This is the correct answer" checked={o.id === q.answerId} onChange={v => v && set({ ...q, answerId: o.id })} />
        </>)} />
    </div>
  );
}

function newQuestion(taken: string[]): Obj {
  return {
    id: uniqueId("q", taken), stem: "", answerId: "a",
    options: [{ id: "a", text: "", explanation: "" }, { id: "b", text: "", explanation: "" }, { id: "c", text: "", explanation: "" }],
  };
}

// ── The editor ───────────────────────────────────────────────────────────────

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl p-5 space-y-3" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-[var(--accent-text)]">{title}</p>
        {hint && <p className="text-[11px] mt-0.5" style={{ color: "var(--text-muted)" }}>{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export default function StructuredEditor({ value, onChange }: { value: Obj; onChange: Set_ }) {
  const s = value;
  const f = (k: string) => (v: unknown) => onChange({ ...s, [k]: v });
  const blocks: Obj[] = Array.isArray(s.blocks) ? s.blocks : [];
  const objectives: Obj[] = Array.isArray(s.objectives) ? s.objectives : [];
  const objectiveOptions = [{ value: "", label: "—" }, ...objectives.filter(o => o.id).map((o, i) => ({ value: o.id, label: `${i + 1}. ${o.text || o.id}` }))];
  const lab: Obj | undefined = s.lab;
  const setLab = (v: Obj) => onChange({ ...s, lab: v });
  const quiz: Obj = s.quiz ?? {};
  const setQuiz = (k: string) => (v: unknown) => onChange({ ...s, quiz: { ...quiz, [k]: v } });
  const notes: Obj = s.instructorNotes ?? {};
  const setNotes = (k: string) => (v: unknown) => onChange({ ...s, instructorNotes: { ...notes, [k]: v } });
  const allQuestionIds = [...(quiz.perLesson ?? []), ...(quiz.spacedReview ?? [])].map((q: Obj) => q.id);

  return (
    <div className="space-y-5">
      <Section title="Basics">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <TextField label="Lesson code" hint="shown to students" value={s.code} onChange={f("code")} placeholder="2.3" />
          <NumberField label="Minutes" hint="whole lesson" value={s.minutes} onChange={f("minutes")} />
          <Select label="Review status" value={s.reviewStatus} onChange={f("reviewStatus")} options={[
            { value: "", label: "—" }, { value: "draft", label: "Draft" }, { value: "reviewed", label: "Reviewed" }, { value: "published", label: "Published" },
          ]} />
        </div>
        <TextField label="Prerequisites" value={s.prerequisites} onChange={f("prerequisites")} />
      </Section>

      <Section title="Objectives" hint="What the student can do by the end. Quiz questions and rubric rows can point at these.">
        <ListEditor items={objectives} onChange={f("objectives")} max={6} addLabel="Objective"
          itemTitle={(_, i) => `Objective ${i + 1}`}
          makeNew={() => ({ id: uniqueId(`obj-${objectives.length + 1}`, objectives.map(o => o.id)), text: "" })}
          render={(o, set) => <TextField label="The student can…" value={o.text} onChange={v => set({ ...o, text: v })} />} />
      </Section>

      <Section title="Teaching blocks" hint="Each block is one part of the guide's Learn section, and one slide.">
        <ListEditor items={blocks} onChange={f("blocks")} max={12} addLabel="Block (choose its kind below)"
          itemTitle={(b, i) => `${i + 1}. ${BLOCK_TYPE_LABELS[b.type as Block["type"]] ?? b.type}${b.title || b.heading ? ` · ${b.title || b.heading}` : ""}`}
          makeNew={() => newBlock("concept", blocks.map(b => b.id))}
          render={(b, set) => (<>
            <Select label="Kind" value={b.type} options={Object.entries(BLOCK_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
              onChange={t => t && t !== b.type && set({ ...newBlock(t as Block["type"], []), id: b.id, title: b.title ?? b.heading ?? "", label: b.label, minutes: b.minutes, notes: b.notes, ...(t === "callout" ? { heading: b.title ?? b.heading ?? "" } : {}) })} />
            <BlockFields b={b} set={set} />
          </>)} />
      </Section>

      <Section title="Progress checks" hint="A test students run on their own work, shown right after a block.">
        <ListEditor items={s.progressChecks} onChange={f("progressChecks")} max={6} addLabel="Progress check"
          itemTitle={(_, i) => `Check ${i + 1}`}
          makeNew={() => ({ id: uniqueId("check", (s.progressChecks ?? []).map((c: Obj) => c.id)), afterBlock: blocks[blocks.length - 1]?.id ?? "", instruction: "", expected: "", ifItFails: "" })}
          render={(c, set) => (<>
            <Select label="Comes after" value={c.afterBlock} onChange={v => set({ ...c, afterBlock: v })}
              options={[{ value: "", label: "Choose a block" }, ...blocks.map((b, i) => ({ value: b.id, label: `${i + 1}. ${b.title || b.heading || b.id}` }))]} />
            <TextField label="Do this" value={c.instruction} onChange={v => set({ ...c, instruction: v })} />
            <TextField label="You should see" value={c.expected} onChange={v => set({ ...c, expected: v })} />
            <TextField label="If it doesn't work" value={c.ifItFails} onChange={v => set({ ...c, ifItFails: v })} />
            <Check label="Later blocks depend on this working" checked={c.blocking !== false} onChange={v => set({ ...c, blocking: v ? undefined : false })} />
          </>)} />
      </Section>

      <Section title="Troubleshooting" hint="Listed by what the student notices, not by cause.">
        <ListEditor items={s.troubleshooting} onChange={f("troubleshooting")} max={8} addLabel="Problem"
          itemTitle={(t, i) => t.symptom || `Problem ${i + 1}`}
          makeNew={() => ({ symptom: "", cause: "", fix: "" })}
          render={(t, set) => (<>
            <div className={grid2}>
              <TextField label="What they see" value={t.symptom} onChange={v => set({ ...t, symptom: v })} />
              <TextField label="Why" value={t.cause} onChange={v => set({ ...t, cause: v })} />
            </div>
            <TextField label="Fix" value={t.fix} onChange={v => set({ ...t, fix: v })} />
            <Check label="Not actually broken (this is expected)" checked={!!t.notActuallyBroken} onChange={v => set({ ...t, notActuallyBroken: v || undefined })} />
          </>)} />
      </Section>

      <Section title="Lab" hint="The Practice and Submit parts of the student guide.">
        {!lab ? (
          <button type="button" className={smallBtn} style={{ ...smallBtnStyle, color: "var(--accent-text)" }}
            onClick={() => setLab({ brief: "", minutes: 45, tasks: [""], doneWhen: [""] })}>+ Add a lab</button>
        ) : (<>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-3">
            <TextField label="Brief" value={lab.brief} onChange={v => setLab({ ...lab, brief: v })} />
            <NumberField label="Minutes" value={lab.minutes} onChange={v => setLab({ ...lab, minutes: v })} />
          </div>
          <LinesField label="Materials" hint="optional, one per line" value={lab.materials} onChange={v => setLab({ ...lab, materials: v })} />
          <ListEditor items={(lab.tasks ?? []).map((t: unknown) => (typeof t === "string" ? { text: t } : t))} max={12} addLabel="Task"
            itemTitle={(_, i) => `Task ${i + 1}`}
            makeNew={() => ({ text: "" })}
            // A task without a skill is stored as plain text, as the schema prefers.
            onChange={v => setLab({ ...lab, tasks: v.map(t => (t.skill || t.detail ? t : t.text ?? "")) })}
            render={(t, set) => (
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-3">
                <TextField label="Task" value={t.text} onChange={v => set({ ...t, text: v })} />
                <TextField label="Skill" hint="optional" value={t.skill} onChange={v => set({ ...t, skill: v })} />
              </div>
            )} />
          <LinesField label="Done when" hint="checks students can do themselves, one per line" value={lab.doneWhen} onChange={v => setLab({ ...lab, doneWhen: v })} />
          <TextField label="What finished looks like" hint="optional description or link" value={lab.sample} onChange={v => setLab({ ...lab, sample: v })} />
          <TextField label="Submit to" hint="optional" value={lab.submitTo} onChange={v => setLab({ ...lab, submitTo: v })} placeholder="GitHub repo link in Google Classroom" />
          <TextField label="Stretch" hint="optional" value={lab.stretch} onChange={v => setLab({ ...lab, stretch: v })} />
          <Check label="Graded" checked={!!lab.graded} onChange={v => setLab({ ...lab, graded: v || undefined })} />
          <Label text="Rubric" hint="pass / not yet" />
          <ListEditor items={lab.rubric} max={15} addLabel="Rubric row" onChange={v => setLab({ ...lab, rubric: v })}
            itemTitle={(_, i) => `Row ${i + 1}`}
            makeNew={() => ({ id: uniqueId("crit", (lab.rubric ?? []).map((r: Obj) => r.id)), text: "", check: "manual" })}
            render={(r, set) => (<>
              <TextField label="Criterion" value={r.text} onChange={v => set({ ...r, text: v })} />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Select label="Checked" value={r.check} onChange={v => set({ ...r, check: v ?? "manual" })}
                  options={[{ value: "manual", label: "By the instructor" }, { value: "auto", label: "Automatically" }]} />
                <TextField label="Checker" hint="auto only" value={r.checker} onChange={v => set({ ...r, checker: v })} placeholder="w3c-validate" />
                <Select label="Objective" value={r.objectiveRef} onChange={v => set({ ...r, objectiveRef: v })} options={objectiveOptions} />
              </div>
            </>)} />
          <button type="button" className={smallBtn} style={{ ...smallBtnStyle, color: "var(--danger-text)" }}
            onClick={() => { const next = { ...s }; delete next.lab; onChange(next); }}>Remove the lab</button>
        </>)}
      </Section>

      <Section title="Lesson quiz" hint="3–5 questions on this lesson. Each option's explanation is the feedback students see.">
        <ListEditor items={quiz.perLesson} onChange={setQuiz("perLesson")} max={5} addLabel="Question"
          itemTitle={(q, i) => `Question ${i + 1}`}
          makeNew={() => newQuestion(allQuestionIds)}
          render={(q, set) => <QuestionFields q={q} set={set} objectiveOptions={objectiveOptions} />} />
        <details>
          <summary className="text-[11px] font-semibold cursor-pointer" style={{ color: "var(--text-muted)" }}>
            Review of the previous lesson ({(quiz.spacedReview ?? []).length})
          </summary>
          <div className="mt-3">
            <ListEditor items={quiz.spacedReview} onChange={setQuiz("spacedReview")} max={3} addLabel="Review question"
              itemTitle={(q, i) => `Review question ${i + 1}`}
              makeNew={() => newQuestion(allQuestionIds)}
              render={(q, set) => <QuestionFields q={q} set={set} objectiveOptions={objectiveOptions} />} />
          </div>
        </details>
      </Section>

      <Section title="Wrap-up">
        <LinesField label="Self-check questions" value={s.selfCheck} onChange={f("selfCheck")} />
        <TextField label="Next lesson teaser" multiline rows={2} value={s.nextLessonTeaser} onChange={f("nextLessonTeaser")} />
      </Section>

      <Section title="Instructor notes" hint="Never shown to students.">
        <TextField label="Facilitation" multiline rows={4} value={notes.facilitation} onChange={setNotes("facilitation")} />
        <LinesField label="Live demo" hint="what to show, and what to break on purpose" value={notes.liveDemo} onChange={setNotes("liveDemo")} />
        <LinesField label="Where students get stuck" value={notes.commonStucks} onChange={setNotes("commonStucks")} />
      </Section>
    </div>
  );
}
