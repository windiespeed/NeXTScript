import { timingSafeEqual } from "node:crypto";
import type { DemoRenderSpec } from "@/lib/curriculum/demoVideo";

/**
 * Talks to the video worker (video-worker/), which records demo videos. It runs as its own service
 * because a headless browser and minute-long video encoding don't fit in a Vercel function.
 *
 *   VIDEO_WORKER_URL     the worker's base URL, e.g. https://nextscript-video-xxxx.run.app
 *   VIDEO_WORKER_SECRET  shared secret (24+ characters), sent both ways as a bearer token
 */
export function videoWorkerConfigured(): boolean {
  return !!process.env.VIDEO_WORKER_URL && (process.env.VIDEO_WORKER_SECRET ?? "").length >= 24;
}

/** True when the request carries the worker's secret. Constant-time, so it can't be guessed byte by byte. */
export function isFromVideoWorker(authorization: string | null): boolean {
  const secret = process.env.VIDEO_WORKER_SECRET ?? "";
  if (secret.length < 24) return false;
  const given = Buffer.from((authorization ?? "").replace(/^Bearer /, ""));
  const want = Buffer.from(secret);
  return given.length === want.length && timingSafeEqual(given, want);
}

export interface RenderJob {
  job: { id: string; lessonId: string; blockId: string };
  spec: DemoRenderSpec;
  drive: { accessToken: string; folderId?: string; videoFileId?: string; thumbnailFileId?: string; name: string };
  callback: { url: string };
}

/** Queues a render. The worker answers at once and calls `callback.url` when the video is done. */
export async function sendRenderJob(job: RenderJob): Promise<void> {
  const res = await fetch(`${process.env.VIDEO_WORKER_URL!.replace(/\/$/, "")}/render`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.VIDEO_WORKER_SECRET}`, "Content-Type": "application/json" },
    body: JSON.stringify(job),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `The video worker answered ${res.status}.`);
  }
}
