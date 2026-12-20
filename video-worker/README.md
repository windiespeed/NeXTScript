# NeXTScript video worker

Records the narrated coding demo videos behind the **Demo Videos** row on a lesson page. For each code block it:

1. voices the narration with [Kokoro](https://github.com/thewh1teagle/kokoro-onnx), an open-source voice that runs inside the container (no account, no per-use cost),
2. opens a headless Chromium on `stage/stage.html` and types the block's code into a Monaco editor while the narration plays: HTML shows the page live, JSX shows the running React app, JavaScript shows the console, and other languages show the block's output at the end,
3. adds a 4-second title card (the topic, what students will learn, the course and the lesson), which is also the MP4's cover image and a separate PNG,
4. uploads the MP4 and PNG to the lesson's Drive folder with the teacher's own Google access, writing into the same files when a video is re-made,
5. reports back to NeXTScript at `/api/video-worker/callback`.

It's a separate service because a browser plus minute-long video encoding doesn't fit in a Vercel function.

## Deploy to Google Cloud Run

From this folder, in the Google Cloud project NeXTScript already uses:

```bash
SECRET=$(openssl rand -base64 32)

gcloud run deploy nextscript-video \
  --source . \
  --region us-central1 \
  --cpu 2 --memory 4Gi \
  --concurrency 4 --max-instances 2 --min-instances 0 \
  --timeout 900 \
  --no-cpu-throttling \
  --allow-unauthenticated \
  --set-env-vars "WORKER_SECRET=$SECRET,CALLBACK_ORIGINS=https://YOUR-NEXTSCRIPT-DOMAIN"
```

- `--no-cpu-throttling` is required: the worker answers right away and records afterwards.
- `--allow-unauthenticated` lets NeXTScript reach it; every request still needs the bearer secret.
- `CALLBACK_ORIGINS` is the NeXTScript origin(s) the worker may report to, comma-separated. Add Vercel preview origins if you test there.

Then in Vercel (Production, and Preview if you want it there):

| Variable | Value |
|---|---|
| `VIDEO_WORKER_URL` | The service URL `gcloud` printed, e.g. `https://nextscript-video-xxxx.a.run.app` |
| `VIDEO_WORKER_SECRET` | The same `$SECRET` |
| `VIDEO_WORKER_CALLBACK_ORIGIN` | Optional. Where the worker reports back; defaults to the origin of the request that started the video |

Without `VIDEO_WORKER_URL` and `VIDEO_WORKER_SECRET`, teachers can still draft and edit narration, and **Make video** says demo videos aren't set up.

## Cost

A one-minute demo takes about 1.5 to 2 minutes to make. With 2 vCPU and 4 GiB at Cloud Run's instance-based prices that's roughly $0.01 to $0.03 a video, plus up to about 15 minutes of idle instance time after the last job (Cloud Run's scale-down delay), so a burst of videos costs a few cents. Nothing runs, and nothing is billed, when no one is making videos. The voice is free. Narration drafting uses the teacher's own Anthropic key, a few cents a block.

## Run locally

```bash
npm install && npm run build
pip install kokoro-onnx soundfile          # plus ffmpeg on the PATH
mkdir models && curl -L -o models/kokoro-v1.0.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx \
             && curl -L -o models/voices-v1.0.bin https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin

node cli.mjs examples/react-counter.json out      # renders out/demo.mp4 and out/thumbnail.png, no Drive
WORKER_SECRET=$(openssl rand -base64 32) node server.mjs   # the HTTP service on :8080
```

Or with Docker: `docker build -t nextscript-video . && docker run -p 8080:8080 -e WORKER_SECRET=... nextscript-video`.

## API

`POST /render` with `Authorization: Bearer $WORKER_SECRET`:

```json
{
  "job": { "id": "uuid", "lessonId": "…", "blockId": "…" },
  "spec": { "title": "…", "learn": "…", "course": "…", "lesson": "…", "stage": "html", "language": "html",
            "fileName": "index.html", "segments": [{ "say": "…", "type": "<h1>Hi</h1>\n" }] },
  "drive": { "accessToken": "…", "folderId": "…", "videoFileId": "…", "thumbnailFileId": "…", "name": "Demo: …" },
  "callback": { "url": "https://…/api/video-worker/callback" }
}
```

It answers `202` and runs jobs one at a time. When a job ends it POSTs `{ jobId, lessonId, blockId, status: "ready", videoFileId, thumbnailFileId, durationSec }` or `{ …, status: "failed", error }` to the callback with the same bearer secret. NeXTScript builds the spec in `lib/curriculum/demoVideo.ts` (`toRenderSpec`).
