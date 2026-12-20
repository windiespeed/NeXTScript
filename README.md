# NeXTScript

The course builder for NeXTCode courses. Instructors plan a self-paced course as **Course > Modules > Lessons**, write each lesson as structured content, and NeXTScript generates everything students use from it: the Student Guide (Google Doc), the Lesson Quiz (Google Form), the slide deck and the NeXTBox coding exercises. Students practise those exercises in [NeXTBox](https://github.com/windiespeed/NeXTBox).

## How a course flows

1. **Course map** (`/courses/[id]/map`): set course length and study hours a week, draft modules and lessons with AI, then review the timing warnings and the Start Here page. Export the outline as a Doc, Markdown or PDF.
2. **Lesson content**: draft lessons with AI from the course page (`/courses/[id]/draft-lessons`), edit each on its Content page, or import files (below). Structured content is the single source for every field; the older prose sections are derived from it.
3. **Lesson page** (`/lessons/[id]`): make the Student Guide and Lesson Quiz (each shows Not made, Out of date or Up to date), the deck from the teaching blocks, NeXTBox exercises (Draft with AI, or by hand), and a narrated demo video for each code block (Demo Videos: draft the narration, edit it, make the video; see [video-worker/](video-worker/README.md)). Updating the guide or quiz rewrites the same file, so shared links keep working. Quiz Forms are published so students can submit them.
4. **Release and share**: release lessons to students (the public student view and NeXTBox show only released lessons), push lessons to Google Classroom (the Student Guide, Lesson Quiz and decks), and give students the course's NeXTBox join code.
5. **Progress**: Student Progress shows NeXTBox results. A rubric criterion checked `auto` with checker `nextbox` (or `nextbox:<exercise id>`) counts those exercises as lab evidence.

Everything is meant to be visible to students: the public student view (`/courses/[id]/student`) shows the course map with outcomes, evidence, pass rules, support level, lesson outline and pace.

Notes to Slides (`/ingest`) is hidden from the menu. It still opens from a lesson's deck row (`?lessonId=`).

## Setup

### 1. Google Cloud

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), enable the Drive, Slides, Docs, Forms and Classroom APIs.
2. Create an **OAuth 2.0 Client ID** (Web application) with the redirect URI `http://localhost:3000/api/auth/callback/google` (plus your deployed URL's, and NeXTBox's, which shares this client).

### 2. Environment

```bash
cp .env.local.example .env.local
```

| Variable | What it's for |
|---|---|
| `NEXTAUTH_SECRET`, `NEXTAUTH_URL` | Sign-in sessions (`openssl rand -base64 32`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in and Drive, Docs, Slides, Forms and Classroom access |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Firestore (a service account key), shared with NeXTBox |
| `ALLOWED_EMAIL_DOMAINS` | Comma-separated email domains allowed to sign in; empty allows any Google account |
| `SETTINGS_ENCRYPTION_KEY` | Encrypts instructors' saved AI keys. Keep it stable |
| `NEXT_PUBLIC_NEXTBOX_URL` | NeXTBox's URL, for links to it (local dev defaults to `http://localhost:3001`) |
| `VIDEO_WORKER_URL`, `VIDEO_WORKER_SECRET` | Optional. The demo video worker and its shared secret; see [video-worker/README.md](video-worker/README.md) |

AI features use each instructor's own Anthropic or Gemini key, saved under Profile. The model comes from the saved key and the preference under Profile → Advanced.

### 3. Run

```bash
npm run dev     # http://localhost:3000
```

### Preview test login (optional)

Signed-in flows can be tested on Vercel preview deployments without signing in with Google. Set these in Vercel for the **Preview** environment only:

| Variable | Purpose |
|---|---|
| `TEST_LOGIN_SECRET` | Turns the test login on. At least 24 characters (`openssl rand -base64 32`). |
| `TEST_LOGIN_EMAIL` | The test user's email. Defaults to `test@nextscript.test`; must pass `ALLOWED_EMAIL_DOMAINS`. |
| `TEST_LOGIN_GOOGLE_REFRESH_TOKEN` | Optional. The refresh token of a dedicated test Google account, so Drive, Slides and Classroom work for the test user. Without it those features answer "No Google access token". |

Then open `/api/auth/signin` on the preview, enter the secret under "Preview test login", and you're signed in as the test user. The test login is never registered when `VERCEL_ENV=production`, and also works under `npm run dev`. See `lib/testLogin.ts`.

## Importing structured lessons from files

Structured lessons can be edited on the lesson's Content page (`/lessons/[id]/content`), drafted with AI from the course, or written as files and imported. One file per lesson, under `curriculum/<course>/`, either TypeScript (`export default defineLesson({ ... })`, which type-checks as you write) or JSON. The format is `LessonFileSchema` in `lib/curriculum/lessonFile.ts`; `curriculum/html-css/m02-l01-forms-and-labels.ts` is a complete example.

```bash
npm run import-lessons -- curriculum/html-css                          # check the files only
npm run import-lessons -- curriculum/html-css --course <id>            # preview the import (writes nothing)
npm run import-lessons -- curriculum/html-css --course <id> --apply    # import
```

- A file whose `structured.code` matches a lesson already in the course updates that lesson; any other file creates one. Running an import twice changes nothing new.
- `module` names the course module by its code (e.g. `M02`) or exact title. New lessons go at the end of that module, in file-name order.
- Misspelt or retired field names are errors, not silently dropped, and so is prose for a section the structured content already generates (Learning Targets, Guided Activity, Requirements Checklist, Common Problems, Rubric).
- What a lesson still needs to run self-paced is printed as a warning; `--strict` makes it an error.
- Every file is checked, and the whole import planned against the course, before anything is written.

## Project structure

```
app/
  courses/[id]/             # Course page, map, settings, draft-lessons, exercises, progress, student view
  lessons/[id]/             # Lesson hub, Content (structured editor), edit (prose sections)
  quizzes/, ingest/         # Older quiz drafts and Notes to Slides
  api/                      # Route handlers; every data route checks sign-in and course access
components/                 # UI (structured/ is the lesson content editor)
lib/
  curriculum/               # Structured lesson schema, course map, guide, quiz, deck, AI drafting, NeXTBox evidence
  deck/                     # Deck schema, layouts, pptx and Google Slides renderers
  google.ts                 # Drive, Docs, Forms and Classroom helpers
  exerciseRunner.ts, loopGuard.ts   # Copies of NeXTBox's runner, to check AI-drafted exercises
  validation.ts             # Request schemas (zod)
scripts/import-lessons.ts   # Structured lesson import
video-worker/               # Separate service that records demo videos (Chromium, ffmpeg, local voice)
```

## Checks

`npx tsc --noEmit`, `npm run lint`, `npm test` and `npm run build` run in CI on every pull request.
