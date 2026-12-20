// HTTP front of the video worker.
//
//   POST /render   Authorization: Bearer $WORKER_SECRET
//     { job: { id, lessonId, blockId }, spec, drive: { accessToken, folderId?, videoFileId?, thumbnailFileId?, name },
//       callback: { url } }
//   -> 202 at once. Jobs run one at a time; when one ends the worker POSTs the result to callback.url
//      with the same bearer secret:
//     { jobId, lessonId, blockId, status: "ready", videoFileId, thumbnailFileId, durationSec }
//     { jobId, lessonId, blockId, status: "failed", error }
//   GET /healthz   -> 200
//
// Deploy with CPU always allocated (Cloud Run: --no-cpu-throttling), because the work happens after
// the 202 is sent.
import { createServer } from "node:http";
import { rmSync, mkdtempSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { render, validateSpec } from "./render.mjs";
import { uploadFile } from "./drive.mjs";

const SECRET = process.env.WORKER_SECRET ?? "";
const PORT = Number(process.env.PORT ?? 8080);
// Only call back to NeXTScript itself, so a leaked secret can't turn the worker into a proxy.
const CALLBACK_ORIGINS = (process.env.CALLBACK_ORIGINS ?? "").split(",").map(s => s.trim()).filter(Boolean);
if (SECRET.length < 24) { console.error("Set WORKER_SECRET (at least 24 characters)."); process.exit(1); }

function authorized(req) {
  const given = Buffer.from((req.headers.authorization ?? "").replace(/^Bearer /, ""));
  const want = Buffer.from(SECRET);
  return given.length === want.length && timingSafeEqual(given, want);
}

function callbackAllowed(url) {
  try {
    const u = new URL(url);
    if (CALLBACK_ORIGINS.length) return CALLBACK_ORIGINS.includes(u.origin);
    return u.protocol === "https:" || u.hostname === "localhost" || u.hostname === "127.0.0.1";
  } catch { return false; }
}

async function readJson(req, limit = 1 << 20) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw new Error("Body too large."); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const queue = [];
let busy = false;

async function notify(job, callbackUrl, result) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(callbackUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: job.id, lessonId: job.lessonId, blockId: job.blockId, ...result }),
      });
      if (res.ok || (res.status >= 400 && res.status < 500)) return;
    } catch (err) {
      console.error("callback failed", err.message);
    }
    await new Promise(r => setTimeout(r, attempt * 5000));
  }
}

async function runJob({ job, spec, drive, callback }) {
  const dir = mkdtempSync(path.join(tmpdir(), "demo-"));
  const started = Date.now();
  try {
    const out = await render(spec, dir);
    const name = drive.name || spec.title;
    const video = await uploadFile({ accessToken: drive.accessToken, filePath: out.video, name: `${name}.mp4`, mimeType: "video/mp4", folderId: drive.folderId, existingId: drive.videoFileId });
    const thumb = await uploadFile({ accessToken: drive.accessToken, filePath: out.thumbnail, name: `${name} (thumbnail).png`, mimeType: "image/png", folderId: drive.folderId, existingId: drive.thumbnailFileId });
    console.log(`job ${job.id} ready in ${Math.round((Date.now() - started) / 1000)}s`);
    await notify(job, callback.url, { status: "ready", videoFileId: video.id, thumbnailFileId: thumb.id, durationSec: out.durationSec });
  } catch (err) {
    console.error(`job ${job.id} failed`, err);
    const expired = err.status === 401;
    await notify(job, callback.url, { status: "failed", error: expired ? "Google sign-in expired before the upload. Sign in again and make the video again." : String(err.message ?? err).slice(0, 500) });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) await runJob(queue.shift());
  busy = false;
}

createServer(async (req, res) => {
  const send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)); };
  if (req.method === "GET" && req.url === "/healthz") return send(200, { ok: true, queued: queue.length, busy });
  if (req.method !== "POST" || req.url !== "/render") return send(404, { error: "Not found." });
  if (!authorized(req)) return send(401, { error: "Unauthorized." });
  let body;
  try { body = await readJson(req); } catch { return send(400, { error: "Invalid JSON." }); }
  const { job, spec, drive, callback } = body ?? {};
  if (!job?.id || !job.lessonId || !job.blockId) return send(400, { error: "job.id, job.lessonId and job.blockId are required." });
  if (!drive?.accessToken) return send(400, { error: "drive.accessToken is required." });
  if (!callback?.url || !callbackAllowed(callback.url)) return send(400, { error: "callback.url is missing or not allowed." });
  const errors = validateSpec(spec);
  if (errors.length) return send(400, { error: errors.join(" ") });
  if (queue.length >= 20) return send(503, { error: "Too many videos waiting. Try again in a few minutes." });
  queue.push({ job, spec, drive, callback });
  send(202, { queued: queue.length + (busy ? 1 : 0) });
  pump();
}).listen(PORT, () => console.log(`video worker on :${PORT}`));
