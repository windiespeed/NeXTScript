// Turns a demo spec into an MP4: narration (tts.py), a recorded browser session typing the code
// (stage/stage.html), and a title card that is also the thumbnail. Pure file in, files out: the
// server (server.mjs) handles Drive and NeXTScript.
//
// Spec (built by NeXTScript, lib/curriculum/demoVideo.ts toRenderSpec):
//   { title, learn, course?, lesson, stage: "html"|"react"|"console"|"code", language, fileName,
//     segments: [{ say, type?, click?: { selector, times } }], output?: string[], runCommand?,
//     voice?, speed? }
import { chromium } from "playwright";
import { createServer } from "node:http";
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const W = 1920, H = 1080, TITLE_SECONDS = 4;
const STAGES = new Set(["html", "react", "console", "code"]);
const MONACO_LANGS = { html: "html", css: "css", javascript: "javascript", js: "javascript", jsx: "javascript", tsx: "typescript", typescript: "typescript", ts: "typescript", python: "python", py: "python", bash: "shell", shell: "shell", sh: "shell", json: "json", sql: "sql", java: "java", c: "c", cpp: "cpp", csharp: "csharp", go: "go", ruby: "ruby", php: "php", markdown: "markdown", yaml: "yaml" };

export function validateSpec(spec) {
  const errors = [];
  if (!spec || typeof spec !== "object") return ["Spec must be an object."];
  if (!STAGES.has(spec.stage)) errors.push("stage must be html, react, console or code.");
  if (typeof spec.title !== "string" || !spec.title) errors.push("title is required.");
  if (!Array.isArray(spec.segments) || spec.segments.length < 1 || spec.segments.length > 24) errors.push("segments must have 1 to 24 items.");
  else spec.segments.forEach((s, i) => {
    if (typeof s.say !== "string" || !s.say.trim() || s.say.length > 600) errors.push(`segments[${i}].say must be 1 to 600 characters.`);
    if (s.type !== undefined && (typeof s.type !== "string" || s.type.length > 4000)) errors.push(`segments[${i}].type must be text up to 4000 characters.`);
    if (s.click !== undefined && (typeof s.click?.selector !== "string" || !(s.click.times >= 1 && s.click.times <= 6))) errors.push(`segments[${i}].click needs a selector and 1 to 6 times.`);
  });
  return errors;
}

/** Serves the worker folder (stage pages, Monaco, Babel) to the headless browser. */
function staticServer() {
  const allowed = [path.join(ROOT, "stage"), path.join(ROOT, "node_modules", "monaco-editor"), path.join(ROOT, "node_modules", "@babel", "standalone")];
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".ttf": "font/ttf", ".svg": "image/svg+xml" };
  const server = createServer((req, res) => {
    const file = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname)));
    if (!allowed.some(dir => file.startsWith(dir + path.sep)) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function narrate(spec, dir) {
  writeFileSync(path.join(dir, "spec.json"), JSON.stringify(spec));
  await run("python3", [path.join(ROOT, "tts.py"), path.join(dir, "spec.json"), dir], { maxBuffer: 1 << 24 });
  return JSON.parse(readFileSync(path.join(dir, "durations.json"), "utf8"));
}

async function record(spec, durations, dir, base) {
  for (const f of readdirSync(dir)) if (f.endsWith(".webm")) unlinkSync(path.join(dir, f));
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir, size: { width: W, height: H } } });
    const page = await context.newPage();
    const t0 = Date.now();
    const lang = MONACO_LANGS[(spec.language || "").toLowerCase()] ?? "plaintext";
    const q = new URLSearchParams({ stage: spec.stage, lang, file: spec.fileName || "index.html" });
    await page.goto(`${base}/stage/stage.html?${q}`);
    await page.waitForFunction(() => window.stage && window.stage.ready, null, { timeout: 30000 });
    await page.evaluate(([b, c]) => stage.setMeta(b, c), [spec.title, [spec.course, spec.lesson].filter(Boolean).join(" · ")]);
    await page.waitForTimeout(800);

    const starts = [];
    for (const [i, seg] of spec.segments.entries()) {
      const segStart = Date.now();
      starts.push((segStart - t0) / 1000);
      await page.evaluate(t => stage.caption(t), seg.say);
      const audioMs = durations[i] * 1000;
      if (seg.type) {
        // Start typing shortly after the narration begins and aim to finish by ~85% of it.
        const lead = Math.min(1200, audioMs * 0.15);
        await page.waitForTimeout(lead);
        const perChar = Math.max(30, Math.min(140, (audioMs * 0.85 - lead) / (seg.type.length * 1.15)));
        await page.evaluate(([t, ms]) => stage.type(t, ms), [seg.type, perChar]);
      }
      if (seg.click && (spec.stage === "html" || spec.stage === "react")) {
        const gap = Math.max(0, (audioMs * 0.8) / (seg.click.times + 1) - 650);
        for (let n = 0; n < seg.click.times; n++) {
          await page.waitForTimeout(gap);
          const target = page.frameLocator("#preview").locator(seg.click.selector).first();
          const box = await target.boundingBox({ timeout: 5000 }).catch(() => null);
          if (!box) break; // Nothing to click: carry on with the narration rather than fail the video.
          const [x, y] = [box.x + box.width * 0.55, box.y + box.height * 0.6];
          await page.evaluate(([x, y]) => stage.pointer(x, y), [x, y]);
          await page.evaluate(([x, y]) => stage.ring(x, y), [x, y]);
          await target.click({ timeout: 5000 }).catch(() => {});
        }
      }
      // After the last typed segment of a "code" stage, show the program's output.
      const lastTyped = spec.segments.findLastIndex(s => s.type);
      if (spec.stage === "code" && i === lastTyped && spec.output?.length) {
        await page.waitForTimeout(400);
        await page.evaluate(([c, o]) => stage.showOutput(c, o), [spec.runCommand || "run", spec.output]);
      }
      const left = audioMs + 700 - (Date.now() - segStart);
      if (left > 0) await page.waitForTimeout(left);
    }
    await page.waitForTimeout(1500);
    const elapsed = (Date.now() - t0) / 1000;
    await context.close();
    const webm = readdirSync(dir).find(f => f.endsWith(".webm"));
    renameSync(path.join(dir, webm), path.join(dir, "screen.webm"));
    return { starts, elapsed };
  } finally {
    await browser.close();
  }
}

async function titleCard(spec, dir) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    await page.goto("file://" + path.join(ROOT, "stage", "title.html"));
    await page.evaluate(d => fill(d), { title: spec.title, learn: spec.learn, course: spec.course, lesson: spec.lesson });
    const png = path.join(dir, "thumbnail.png");
    await page.screenshot({ path: png });
    return png;
  } finally {
    await browser.close();
  }
}

/** Title card, then the recording with each narration clip placed at its segment's start. */
async function mux(spec, starts, elapsed, png, dir) {
  const out = path.join(dir, "demo.mp4");
  const T = TITLE_SECONDS;
  const probe = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(dir, "screen.webm")]);
  const probed = parseFloat(probe.stdout);
  const recSeconds = Number.isFinite(probed) && probed > 0 ? probed : elapsed;
  const args = ["-y", "-v", "error",
    "-loop", "1", "-t", String(T), "-framerate", "25", "-i", png,
    "-f", "lavfi", "-t", String(T), "-i", "anullsrc=r=24000:cl=mono",
    "-i", path.join(dir, "screen.webm")];
  spec.segments.forEach((_, i) => args.push("-i", path.join(dir, `seg-${i}.wav`)));
  args.push("-i", png);
  const n = spec.segments.length;
  const delays = starts.map((s, i) => `[${i + 3}:a]adelay=${Math.round(s * 1000)}:all=1[n${i}]`).join(";");
  const filter = [
    delays,
    // The narration, padded or cut to exactly the recording's length.
    `${starts.map((_, i) => `[n${i}]`).join("")}amix=inputs=${n}:normalize=0,apad=whole_dur=${recSeconds},atrim=0:${recSeconds},aformat=sample_rates=24000:channel_layouts=mono[ma0]`,
    `[2:v]fps=25,format=yuv420p,setsar=1[mv]`,
    `[0:v]format=yuv420p,fade=t=out:st=${T - 0.5}:d=0.5,setsar=1[tv]`,
    `[tv][1:a][mv][ma0]concat=n=2:v=1:a=1[v][a]`,
  ].join(";");
  args.push("-filter_complex", filter, "-map", "[v]", "-map", "[a]", "-map", String(n + 3),
    "-c:v:0", "libx264", "-preset", "medium", "-crf", "21", "-c:a", "aac", "-b:a", "160k",
    "-c:v:1", "png", "-disposition:v:1", "attached_pic", "-movflags", "+faststart", out);
  await run("ffmpeg", args, { maxBuffer: 1 << 24 });
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]);
  return { video: out, durationSec: Math.round(parseFloat(stdout)) };
}

export async function render(spec, dir) {
  const errors = validateSpec(spec);
  if (errors.length) throw new Error(`Invalid spec: ${errors.join(" ")}`);
  mkdirSync(dir, { recursive: true });
  const server = await staticServer();
  try {
    const durations = await narrate(spec, dir);
    const { starts, elapsed } = await record(spec, durations, dir, `http://127.0.0.1:${server.address().port}`);
    const thumbnail = await titleCard(spec, dir);
    const { video, durationSec } = await mux(spec, starts, elapsed, thumbnail, dir);
    return { video, thumbnail, durationSec };
  } finally {
    server.close();
  }
}
