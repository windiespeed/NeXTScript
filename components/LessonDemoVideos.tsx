"use client";

// The lesson page's Demo Videos row: one narrated screen-recorded demo per code block. The teacher
// drafts the narration (Claude, or a plain script without AI), edits what's said, and makes the video.
// The video worker types the block's code into an editor, records it with a voice-over and a title
// card, and puts the MP4 and thumbnail in the lesson's Drive folder. See lib/curriculum/demoVideo.ts.

import { useEffect, useState } from "react";
import type { Lesson } from "@/types/lesson";
import {
  demoScriptIssues,
  demoStageFor,
  demoVideoState,
  type CodeBlock,
  type DemoScript,
  type DemoVideo,
  type DemoVideoState,
} from "@/lib/curriculum/demoVideo";

const primaryBtn = "inline-flex items-center rounded-lg px-3 py-1 text-[11px] font-semibold text-white transition hover:opacity-90 whitespace-nowrap disabled:opacity-50";
const primaryBtnStyle = { background: "var(--brand-gradient)" };
const secondaryBtn = "inline-flex items-center rounded-lg px-3 py-1 text-[11px] font-semibold transition hover:bg-[var(--bg-card-hover)] whitespace-nowrap disabled:opacity-50";
const secondaryBtnStyle = { border: "1px solid var(--border)", color: "var(--text-secondary)" };

const STATE_LABEL: Record<DemoVideoState, { label: string; color: string }> = {
  none: { label: "No narration", color: "var(--text-muted)" },
  script: { label: "Narration ready", color: "var(--accent-text)" },
  rendering: { label: "Making video…", color: "var(--accent-text)" },
  ready: { label: "Up to date", color: "var(--success-text)" },
  outOfDate: { label: "Out of date", color: "#ff8c4a" },
  failed: { label: "Failed", color: "var(--danger-text)" },
};

const STAGE_NOTE = {
  html: "the page updates live beside the code",
  react: "the running app updates beside the code",
  console: "the console shows what the code logs",
  code: "the block's output appears once it's typed",
} as const;

function fmtDuration(sec?: number) {
  if (!sec) return "";
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

export default function LessonDemoVideos({ lesson, onChange }: {
  lesson: Lesson;
  onChange: (demoVideos: Lesson["demoVideos"]) => void;
}) {
  const blocks = (lesson.structured?.blocks ?? []).filter((b): b is CodeBlock => b.type === "code");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ blockId: string; text: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ blockId: string; script: DemoScript } | null>(null);
  const [open, setOpen] = useState(false);
  const videos = lesson.demoVideos ?? {};
  const states = Object.fromEntries(blocks.map(b => [b.id, demoVideoState(videos[b.id], b, lesson.title)]));
  const anyRendering = Object.values(states).includes("rendering");

  // While a video is being made, check the lesson every 10 seconds for the worker's result.
  useEffect(() => {
    if (!anyRendering) return;
    const t = setInterval(async () => {
      const res = await fetch(`/api/lessons/${lesson.id}`).catch(() => null);
      if (!res?.ok) return;
      const fresh = (await res.json()) as Lesson;
      onChange(fresh.demoVideos);
    }, 10_000);
    return () => clearInterval(t);
  }, [anyRendering, lesson.id, onChange]);

  if (!blocks.length) return null;

  function merge(blockId: string, demo: DemoVideo | null | undefined) {
    if (demo) onChange({ ...videos, [blockId]: demo });
  }

  async function call(blockId: string, url: string, init: RequestInit): Promise<{ demo?: DemoVideo; usedAi?: boolean; noKey?: boolean } | null> {
    setBusy(blockId);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError({ blockId, text: data.error ?? "Something went wrong." }); return null; }
      merge(blockId, data.demo);
      return data;
    } catch {
      setError({ blockId, text: "Couldn't reach NeXTScript. Check your connection." });
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function draft(block: CodeBlock, plain = false) {
    const data = await call(block.id, `/api/lessons/${lesson.id}/demo-videos`, { method: "POST", body: JSON.stringify({ blockId: block.id, plain }) });
    if (data?.demo) {
      setEditing({ blockId: block.id, script: data.demo.script });
      if (!data.usedAi && data.noKey) setNotice("No Anthropic key is saved under Profile, so this is a plain script from the block. Edit it, or add a key for a better draft.");
    }
  }

  async function save(block: CodeBlock, script: DemoScript): Promise<boolean> {
    const data = await call(block.id, `/api/lessons/${lesson.id}/demo-videos`, { method: "PUT", body: JSON.stringify({ blockId: block.id, script }) });
    return !!data;
  }

  async function make(block: CodeBlock) {
    if (editing?.blockId === block.id && !(await save(block, editing.script))) return;
    setEditing(null);
    const data = await call(block.id, `/api/lessons/${lesson.id}/demo-videos/render`, { method: "POST", body: JSON.stringify({ blockId: block.id }) });
    if (data) setNotice("Making the video. It takes a few minutes; you can leave this page.");
  }

  const made = blocks.filter(b => videos[b.id]?.fileId).length;

  return (
    <div className="py-4 first:pt-1 last:pb-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex items-center justify-center w-8 h-8 rounded-lg shrink-0" style={{ background: "var(--bg-card-hover)", color: "#818cf8" }}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="4" width="15" height="16" rx="2" /><path d="M17 9l5-3v12l-5-3" />
          </svg>
        </span>
        <div className="flex-1 min-w-[110px]">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <p className="text-sm font-semibold whitespace-nowrap" style={{ color: "var(--text-primary)" }}>Demo Videos</p>
            <span className="text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap" style={{ color: made ? "var(--success-text)" : "var(--text-muted)" }}>
              {anyRendering ? "Making…" : `${made} of ${blocks.length} made`}
            </span>
          </div>
          <p className="hidden sm:block text-[11px]" style={{ color: "var(--text-muted)" }}>
            A narrated screen demo for each code block: the code is typed out while a voice explains it.
          </p>
        </div>
        <button onClick={() => setOpen(v => !v)} aria-expanded={open} className={secondaryBtn} style={secondaryBtnStyle}>
          {open ? "Hide" : "Show"} {blocks.length} code block{blocks.length === 1 ? "" : "s"}
        </button>
      </div>

      {notice && <p role="status" className="mt-2 text-[11px]" style={{ color: "var(--text-secondary)" }}>{notice}</p>}

      {(open || anyRendering) && (
        <ul className="mt-3 space-y-2">
          {blocks.map(block => {
            const dv = videos[block.id];
            const state = states[block.id];
            const st = STATE_LABEL[state];
            const isEditing = editing?.blockId === block.id;
            const working = busy === block.id;
            return (
              <li key={block.id} className="rounded-xl p-3" style={{ background: "var(--bg-card-hover)", border: "1px solid var(--border)" }}>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-[140px]">
                    <p className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>{block.title}</p>
                    <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                      <span style={{ color: st.color }} className="font-semibold">{st.label}</span>
                      {" · "}{block.language}, {STAGE_NOTE[demoStageFor(block.language)]}
                      {dv?.durationSec ? ` · ${fmtDuration(dv.durationSec)}` : ""}
                    </p>
                  </div>
                  {dv?.url && <a href={dv.url} target="_blank" rel="noopener noreferrer" className="text-[11px] font-semibold hover:underline" style={{ color: "var(--accent-text)" }}>Watch ↗</a>}
                  {dv?.thumbnailUrl && <a href={dv.thumbnailUrl} target="_blank" rel="noopener noreferrer" className="text-[11px] font-semibold hover:underline" style={{ color: "var(--accent-text)" }}>Thumbnail ↗</a>}
                  {state === "none" ? (
                    <>
                      <button onClick={() => draft(block)} disabled={working || !!busy} className={primaryBtn} style={primaryBtnStyle}>
                        {working ? "Drafting…" : "Draft narration"}
                      </button>
                      <button onClick={() => draft(block, true)} disabled={working || !!busy} className={secondaryBtn} style={secondaryBtnStyle} title="A simple script from the block's own notes, without AI">
                        Plain script
                      </button>
                    </>
                  ) : (
                    <>
                      {!isEditing && dv && (
                        <button onClick={() => setEditing({ blockId: block.id, script: structuredClone(dv.script) })} disabled={!!busy} className={secondaryBtn} style={secondaryBtnStyle}>
                          Edit narration
                        </button>
                      )}
                      <button onClick={() => make(block)} disabled={working || !!busy || state === "rendering"}
                        className={state === "ready" ? secondaryBtn : primaryBtn} style={state === "ready" ? secondaryBtnStyle : primaryBtnStyle}>
                        {state === "rendering" ? "Making…" : working ? "Starting…" : dv?.fileId ? "Re-make video" : "Make video"}
                      </button>
                    </>
                  )}
                </div>
                {state === "failed" && dv?.error && <p role="alert" className="mt-1 text-[11px]" style={{ color: "var(--danger-text)" }}>{dv.error}</p>}
                {state === "failed" && !dv?.error && <p role="alert" className="mt-1 text-[11px]" style={{ color: "var(--danger-text)" }}>The video didn&apos;t finish. Make it again.</p>}
                {state === "outOfDate" && <p className="mt-1 text-[11px]" style={{ color: "var(--text-muted)" }}>The code or narration changed after this video was made. Re-making it writes into the same Drive file, so shared links keep working.</p>}
                {error?.blockId === block.id && <p role="alert" className="mt-1 text-[11px]" style={{ color: "var(--danger-text)" }}>{error.text}</p>}
                {isEditing && editing && (
                  <ScriptEditor
                    block={block}
                    script={editing.script}
                    onChange={script => setEditing({ blockId: block.id, script })}
                    onCancel={() => setEditing(null)}
                    onSave={async () => { if (await save(block, editing.script)) setEditing(null); }}
                    onRedraft={() => draft(block)}
                    saving={working}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Edits what's said. Which code is typed when stays as drafted, so the video always shows the whole block. */
function ScriptEditor({ block, script, onChange, onCancel, onSave, onRedraft, saving }: {
  block: CodeBlock;
  script: DemoScript;
  onChange: (s: DemoScript) => void;
  onCancel: () => void;
  onSave: () => void;
  onRedraft: () => void;
  saving: boolean;
}) {
  const issues = demoScriptIssues(script, block);
  const words = script.segments.reduce((n, s) => n + s.say.split(/\s+/).filter(Boolean).length, 0);
  const setSay = (i: number, say: string) => onChange({ ...script, segments: script.segments.map((s, j) => (j === i ? { ...s, say } : s)) });
  const field = "w-full rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]";
  const fieldStyle = { background: "var(--bg-card)", color: "var(--text-primary)", border: "1px solid var(--border)" };
  return (
    <div className="mt-3 space-y-3">
      <label className="block">
        <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>Title card: what students will learn</span>
        <input value={script.learn} maxLength={160} onChange={e => onChange({ ...script, learn: e.target.value })} className={field} style={fieldStyle} />
      </label>
      <ol className="space-y-2">
        {script.segments.map((seg, i) => (
          <li key={i} className="grid gap-2 sm:grid-cols-[1fr_minmax(0,0.9fr)]">
            <label className="block">
              <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                {i + 1}. {seg.lines ? `Said while typing line${seg.lines.from === seg.lines.to ? ` ${seg.lines.from}` : `s ${seg.lines.from}–${seg.lines.to}`}` : seg.click ? `Said while clicking ${seg.click.selector} ${seg.click.times}×` : "Said, no typing"}
              </span>
              <textarea value={seg.say} maxLength={500} rows={3} onChange={e => setSay(i, e.target.value)} className={field} style={fieldStyle} />
            </label>
            {seg.lines && (
              <pre className="text-[11px] leading-snug rounded-lg p-2 overflow-x-auto self-end" style={{ background: "#05060a", color: "#d7dae8", border: "1px solid var(--border)" }}>
                {block.lines.slice(seg.lines.from - 1, seg.lines.to).join("\n")}
              </pre>
            )}
          </li>
        ))}
      </ol>
      <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
        About {Math.max(1, Math.round(words / 150 * 60 + 4 + script.segments.length * 0.7))} seconds of video. Shorter narration makes a shorter video.
      </p>
      {issues.length > 0 && <p role="alert" className="text-[11px]" style={{ color: "var(--danger-text)" }}>{issues[0]} Draft the narration again.</p>}
      <div className="flex flex-wrap gap-2">
        <button onClick={onSave} disabled={saving || issues.length > 0 || script.segments.some(s => !s.say.trim()) || !script.learn.trim()} className={primaryBtn} style={primaryBtnStyle}>
          {saving ? "Saving…" : "Save narration"}
        </button>
        <button onClick={onCancel} disabled={saving} className={secondaryBtn} style={secondaryBtnStyle}>Cancel</button>
        <button onClick={onRedraft} disabled={saving} className={secondaryBtn} style={secondaryBtnStyle}>Draft again</button>
      </div>
    </div>
  );
}
