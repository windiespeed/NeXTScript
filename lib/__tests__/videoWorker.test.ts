import { afterEach, describe, expect, it, vi } from "vitest";
import { isFromVideoWorker, videoWorkerConfigured } from "@/lib/videoWorker";

describe("videoWorker", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("needs both the URL and a secret of 24+ characters", () => {
    vi.stubEnv("VIDEO_WORKER_URL", "https://worker.example");
    vi.stubEnv("VIDEO_WORKER_SECRET", "short");
    expect(videoWorkerConfigured()).toBe(false);
    vi.stubEnv("VIDEO_WORKER_SECRET", "a".repeat(24));
    expect(videoWorkerConfigured()).toBe(true);
  });

  it("accepts only the exact bearer secret", () => {
    vi.stubEnv("VIDEO_WORKER_SECRET", "s3cret-s3cret-s3cret-s3cret");
    expect(isFromVideoWorker("Bearer s3cret-s3cret-s3cret-s3cret")).toBe(true);
    expect(isFromVideoWorker("Bearer s3cret-s3cret-s3cret-s3creX")).toBe(false);
    expect(isFromVideoWorker(null)).toBe(false);
  });

  it("rejects everything when no secret is set", () => {
    vi.stubEnv("VIDEO_WORKER_SECRET", "");
    expect(isFromVideoWorker("Bearer ")).toBe(false);
  });
});
