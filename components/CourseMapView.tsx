import type { ScaffoldLevel } from "@/types/course";
import { formatMinutes, paceGuide, paceSummary } from "@/lib/curriculum/courseMap";

export interface PublicModule {
  code: string | null;
  title: string;
  outcome: string | null;
  requiredEvidence: string | null;
  threshold: string | null;
  phase: string | null;
  support: ScaffoldLevel;
  lessons: { id: string; code: string | null; title: string; minutes: number | null; released: boolean }[];
}

const SUPPORT_TEXT: Record<ScaffoldLevel, string> = {
  high: "Full step-by-step instructions",
  medium: "Steps named, with brief guidance",
  low: "The goal and a checklist; you work out the steps",
};

export interface PublicStartHere {
  prerequisites: string | null;
  courseOutcomes: string[];
  retryPolicy: string | null;
  paceHoursPerWeek: number | null;
}

/** Start Here and the course map: everything a module asks of the student, and the pace to aim for. */
export default function CourseMapView({ modules, startHere: start }: { modules: PublicModule[]; startHere?: PublicStartHere }) {
  if (!modules.length && !start?.prerequisites && !start?.courseOutcomes.length) return null;
  const minutes = modules.map(m => m.lessons.reduce((s, l) => s + (l.minutes ?? 0), 0));
  const pace = paceGuide(minutes, start?.paceHoursPerWeek);
  const summary = paceSummary(minutes, start?.paceHoursPerWeek);
  const card = { background: "var(--bg-card)", border: "1px solid var(--border)" };
  const label = "text-xs font-semibold uppercase tracking-widest";

  return (
    <div className="space-y-4">
      <div className="rounded-3xl p-5 space-y-3" style={card}>
        <p className={label} style={{ color: "var(--sidebar-label)" }}>Start Here</p>
        {start?.courseOutcomes.length ? (
          <div>
            <p className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>By the end of this course, you can:</p>
            <ul className="list-disc pl-5 text-sm" style={{ color: "var(--text-secondary)" }}>{start.courseOutcomes.map(o => <li key={o}>{o}</li>)}</ul>
          </div>
        ) : null}
        {start?.prerequisites && <p className="text-sm" style={{ color: "var(--text-secondary)" }}><span className="font-semibold" style={{ color: "var(--text-primary)" }}>Before you start: </span>{start.prerequisites}</p>}
        {summary && <p className="text-sm" style={{ color: "var(--text-secondary)" }}><span className="font-semibold" style={{ color: "var(--text-primary)" }}>Pace: </span>{summary} Work at your own pace; the module list shows where you&apos;d be at this pace.</p>}
        {start?.retryPolicy && <p className="text-sm" style={{ color: "var(--text-secondary)" }}><span className="font-semibold" style={{ color: "var(--text-primary)" }}>Grading and retries: </span>{start.retryPolicy}</p>}
      </div>

      {modules.length > 0 && (
        <div className="space-y-3">
          <p className={label} style={{ color: "var(--sidebar-label)" }}>Course Map</p>
          {modules.map((m, i) => (
            <div key={i} className="rounded-3xl p-5 space-y-2" style={card}>
              <div className="flex flex-wrap items-baseline gap-2">
                {m.code && <span className="font-mono text-xs" style={{ color: "var(--accent-text)" }}>{m.code}</span>}
                <p className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>{m.title}</p>
                {m.phase && <span className="text-xs" style={{ color: "var(--text-muted)" }}>{m.phase}</span>}
                <span className="ml-auto text-xs" style={{ color: "var(--text-muted)" }}>
                  {minutes[i] > 0 && `about ${formatMinutes(minutes[i])}`}
                  {pace[i] && ` · on pace: done by about week ${pace[i].byWeek}`}
                </span>
              </div>
              {m.outcome && <p className="text-sm" style={{ color: "var(--text-primary)" }}>{m.outcome}</p>}
              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs" style={{ color: "var(--text-secondary)" }}>
                {m.requiredEvidence && <div><dt className="font-semibold" style={{ color: "var(--text-primary)" }}>What you hand in</dt><dd>{m.requiredEvidence}</dd></div>}
                {m.threshold && <div><dt className="font-semibold" style={{ color: "var(--text-primary)" }}>To pass</dt><dd>{m.threshold}</dd></div>}
                <div><dt className="font-semibold" style={{ color: "var(--text-primary)" }}>Support</dt><dd>{SUPPORT_TEXT[m.support]}</dd></div>
              </dl>
              {m.lessons.length > 0 && (
                <ol className="text-xs space-y-0.5" style={{ color: "var(--text-secondary)" }}>
                  {m.lessons.map(l => (
                    <li key={l.id}>
                      {l.code && <span className="font-mono mr-1.5" style={{ color: "var(--text-muted)" }}>{l.code}</span>}
                      {l.title}
                      {l.minutes ? <span style={{ color: "var(--text-muted)" }}> · {formatMinutes(l.minutes)}</span> : null}
                      {!l.released && <span style={{ color: "var(--text-muted)" }}> · not released yet</span>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
