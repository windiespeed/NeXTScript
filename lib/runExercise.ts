"use client";

// Runs exercise code against its tests in a hidden sandboxed iframe, the way NeXTBox does, so a
// drafted exercise can be checked before it is saved.

import type { ExerciseLanguage } from "@/types/exercise";
import { buildSrcdoc, canRun } from "@/lib/exerciseRunner";

export interface RunOutcome {
  /** Test ids that passed. */
  passed: string[];
  failed: { id: string; message: string }[];
  /** Set when the code threw before the tests ran, or the run timed out. */
  error?: string;
}

export function runExercise(
  language: ExerciseLanguage,
  code: string,
  tests: { id: string; description: string; code: string }[],
  timeoutMs = 5000,
): Promise<RunOutcome> {
  if (!canRun(language)) return Promise.resolve({ passed: [], failed: [], error: "NeXTBox can't run this language yet." });
  return new Promise(resolve => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.style.cssText = "position:absolute;width:800px;height:600px;left:-10000px;top:0;border:0";
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    const finish = (out: RunOutcome) => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      iframe.remove();
      resolve(out);
    };
    function onMessage(e: MessageEvent) {
      if (e.source !== iframe.contentWindow) return;
      if (e.data?.type === "runtime-error") finish({ passed: [], failed: [], error: String(e.data.message) });
      if (e.data?.type === "test-results") {
        const results = (e.data.results ?? []) as { id: string; passed: boolean; message?: string }[];
        finish({
          passed: results.filter(r => r.passed).map(r => r.id),
          failed: results.filter(r => !r.passed).map(r => ({ id: r.id, message: r.message ?? "" })),
        });
      }
    }
    const timer = setTimeout(() => finish({ passed: [], failed: [], error: "Timed out." }), timeoutMs);
    window.addEventListener("message", onMessage);
    document.body.appendChild(iframe);
    iframe.srcdoc = buildSrcdoc(language, code, tests);
  });
}
