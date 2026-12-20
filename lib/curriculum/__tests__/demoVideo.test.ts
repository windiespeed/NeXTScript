import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import {
  demoFingerprint,
  demoScriptIssues,
  demoStageFor,
  demoVideoState,
  fallbackDemoScript,
  toRenderSpec,
  RENDER_TIMEOUT_MS,
  type CodeBlock,
  type DemoScript,
  type DemoVideo,
} from "../demoVideo";
import { DemoDraftError, buildDemoMessage, generateDemoScript } from "../generateDemoScript";

const html: CodeBlock = {
  id: "first-page", type: "code", title: "Your first HTML page", language: "html",
  lines: ["<!DOCTYPE html>", "<html>", "  <body>", "    <h1>Hi</h1>", "  </body>", "</html>"],
  pointOut: ["The doctype comes first", "Everything visible goes in the body"],
  expectedResult: "A big Hi heading",
};

const script: DemoScript = {
  learn: "Write the structure every page needs.",
  segments: [
    { say: "Let's build a page." },
    { say: "The doctype.", lines: { from: 1, to: 2 } },
    { say: "The body and heading.", lines: { from: 3, to: 6 } },
    { say: "Done. Try your own heading." },
  ],
};

const video = (over: Partial<DemoVideo> = {}): DemoVideo => ({
  script, fingerprint: demoFingerprint(html, script, "Lesson"), status: "draft", updatedAt: "2026-12-20T00:00:00Z", ...over,
});

describe("demoStageFor", () => {
  it("shows html live, jsx as an app, js in a console and the rest as output", () => {
    expect(demoStageFor("HTML")).toBe("html");
    expect(demoStageFor("jsx")).toBe("react");
    expect(demoStageFor("javascript")).toBe("console");
    expect(demoStageFor("python")).toBe("code");
    expect(demoStageFor("css")).toBe("code");
  });
});

describe("demoScriptIssues", () => {
  it("accepts ranges that type every line once, in order", () => {
    expect(demoScriptIssues(script, html)).toEqual([]);
  });

  it("names gaps, overlaps, lines past the end and untyped lines", () => {
    const bad: DemoScript = { learn: "x", segments: [
      { say: "a", lines: { from: 1, to: 2 } },
      { say: "b", lines: { from: 4, to: 9 } },
    ] };
    const issues = demoScriptIssues(bad, html);
    expect(issues.some(i => i.includes("next line to type is 3"))).toBe(true);
    expect(issues.some(i => i.includes("only 6 lines"))).toBe(true);

    const short: DemoScript = { learn: "x", segments: [{ say: "a", lines: { from: 1, to: 3 } }, { say: "b" }] };
    expect(demoScriptIssues(short, html)).toEqual(["Lines 4-6 are never typed."]);
  });

  it("only allows clicks on html and react demos, after the code is typed", () => {
    const early: DemoScript = { learn: "x", segments: [
      { say: "click", click: { selector: "button", times: 2 } },
      { say: "all", lines: { from: 1, to: 6 } },
    ] };
    expect(demoScriptIssues(early, html)[0]).toContain("before all the code is typed");
    const py: CodeBlock = { ...html, language: "python" };
    const late: DemoScript = { learn: "x", segments: [{ say: "all", lines: { from: 1, to: 6 } }, { say: "click", click: { selector: "button", times: 2 } }] };
    expect(demoScriptIssues(late, py)[0]).toContain("no app to click");
    expect(demoScriptIssues(late, html)).toEqual([]);
  });
});

describe("fallbackDemoScript", () => {
  it("types the whole block and uses its notes", () => {
    const s = fallbackDemoScript(html);
    expect(demoScriptIssues(s, html)).toEqual([]);
    expect(s.segments[1].say).toBe("The doctype comes first.");
    expect(s.segments.at(-1)!.say).toContain("A big Hi heading");
  });

  it("splits long blocks into chunks of at most four lines", () => {
    const long: CodeBlock = { ...html, lines: Array.from({ length: 14 }, (_, i) => `line ${i + 1}`) };
    const s = fallbackDemoScript(long);
    expect(demoScriptIssues(s, long)).toEqual([]);
    for (const seg of s.segments) if (seg.lines) expect(seg.lines.to - seg.lines.from + 1).toBeLessThanOrEqual(4);
  });
});

describe("toRenderSpec", () => {
  it("swaps line ranges for the code they type", () => {
    const spec = toRenderSpec(html, script, { lessonTitle: "Open your first page", lessonCode: "1.2", courseTitle: "HTML & CSS" });
    expect(spec.stage).toBe("html");
    expect(spec.fileName).toBe("index.html");
    expect(spec.lesson).toBe("1.2 Open your first page");
    expect(spec.segments.map(s => s.type ?? "").join("")).toBe(html.lines.map(l => `${l}\n`).join(""));
  });

  it("adds the output and a run command for languages shown in a terminal", () => {
    const py: CodeBlock = { ...html, language: "python", lines: ["print('hi')"], output: ["hi"] };
    const spec = toRenderSpec(py, { learn: "x", segments: [{ say: "a", lines: { from: 1, to: 1 } }, { say: "b" }] }, { lessonTitle: "L" });
    expect(spec.output).toEqual(["hi"]);
    expect(spec.runCommand).toBe("python main.py");
  });
});

describe("demoVideoState", () => {
  it("goes from narration to ready to out of date", () => {
    expect(demoVideoState(undefined, html, "Lesson")).toBe("none");
    expect(demoVideoState(video(), html, "Lesson")).toBe("script");
    const made = video({ status: "ready", fileId: "f".repeat(25), renderedFingerprint: demoFingerprint(html, script, "Lesson") });
    expect(demoVideoState(made, html, "Lesson")).toBe("ready");
    expect(demoVideoState(made, { ...html, lines: [...html.lines, "<!-- more -->"] }, "Lesson")).toBe("outOfDate");
    expect(demoVideoState(made, html, "Renamed lesson")).toBe("outOfDate");
  });

  it("treats a render that never reported back as failed", () => {
    const now = Date.parse("2026-12-20T01:00:00Z");
    const running = video({ status: "rendering", startedAt: new Date(now - 60_000).toISOString() });
    expect(demoVideoState(running, html, "Lesson", now)).toBe("rendering");
    const stuck = video({ status: "rendering", startedAt: new Date(now - RENDER_TIMEOUT_MS - 1).toISOString() });
    expect(demoVideoState(stuck, html, "Lesson", now)).toBe("failed");
  });
});

function fakeClient(responses: string[]) {
  const calls: Anthropic.MessageStreamParams[] = [];
  const client = {
    messages: {
      stream(params: Anthropic.MessageStreamParams) {
        calls.push(structuredClone(params));
        const t = responses.shift()!;
        return { finalMessage: async () => ({ usage: { input_tokens: 1, output_tokens: 2 }, stop_reason: "end_turn", content: [{ type: "text", text: t, citations: null }] }) };
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
}

describe("generateDemoScript", () => {
  const message = buildDemoMessage(html, { lessonTitle: "Open your first page" });

  it("numbers the code lines for the model", () => {
    expect(message).toContain(" 1 | <!DOCTYPE html>");
    expect(message).toContain("The code has 6 lines.");
  });

  it("returns a script whose ranges cover the code", async () => {
    const { client } = fakeClient([JSON.stringify(script)]);
    const r = await generateDemoScript("k", html, message, {}, client);
    expect(r.script).toEqual(script);
  });

  it("asks once for a fix when the ranges miss lines, then gives up", async () => {
    const bad = { ...script, segments: script.segments.slice(0, 2) };
    const { client, calls } = fakeClient([JSON.stringify(bad), JSON.stringify(script)]);
    const r = await generateDemoScript("k", html, message, {}, client);
    expect(r.script).toEqual(script);
    const retry = calls[1].messages.at(-1)!.content as string;
    expect(retry).toContain("Lines 3-6 are never typed.");

    const { client: c2 } = fakeClient([JSON.stringify(bad), JSON.stringify(bad)]);
    await expect(generateDemoScript("k", html, message, {}, c2)).rejects.toBeInstanceOf(DemoDraftError);
  });
});
