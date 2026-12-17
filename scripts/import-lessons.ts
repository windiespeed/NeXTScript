/**
 * Import lessons written as files (lib/curriculum/lessonFile.ts) into a course.
 *
 * Check files only (no Firestore, no credentials needed):
 *   npm run import-lessons -- curriculum/html-css
 *
 * Preview what an import would do to a course (reads Firestore, writes nothing):
 *   npm run import-lessons -- curriculum/html-css --course <courseId>
 *
 * Import for real:
 *   npm run import-lessons -- curriculum/html-css --course <courseId> --apply
 *
 * Paths can be files or folders (searched recursively for .ts and .json, in name order, which is
 * the order new lessons are added). A lesson whose `structured.code` matches a lesson already in
 * the course updates that lesson; any other is created. Running it twice changes nothing new.
 *
 * Flags:
 *   --course <id>  The course to import into. Without it, files are only checked.
 *   --apply        Write. Without it, nothing is written.
 *   --strict       Treat what a lesson still needs to run self-paced (missing progress checks,
 *                  too few quiz questions, ...) as errors instead of warnings.
 *
 * Reads Firebase credentials from .env.local, like the app.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import * as dotenv from "dotenv";
import {
  checkLessonFile,
  placeLessons,
  planImport,
  type CheckedLesson,
  type PlannedLesson,
} from "@/lib/curriculum/lessonFile";
import type { Course } from "@/types/course";
import type { LessonInput } from "@/types/lesson";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const courseId = option("--course");
const APPLY = flag("--apply");
const STRICT = flag("--strict");
const paths = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--course");

function fail(msg: string): never {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}

function collectFiles(p: string): string[] {
  const abs = path.resolve(p);
  if (!fs.existsSync(abs)) fail(`${p} does not exist.`);
  if (fs.statSync(abs).isFile()) return [abs];
  return fs
    .readdirSync(abs, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap(e => {
      const child = path.join(abs, e.name);
      if (e.isDirectory()) return collectFiles(child);
      return /\.(ts|json)$/.test(e.name) && !e.name.endsWith(".d.ts") ? [child] : [];
    });
}

/** A .json file's contents, or a .ts file's default export (or its only export). */
async function loadFile(file: string): Promise<unknown> {
  if (file.endsWith(".json")) return JSON.parse(fs.readFileSync(file, "utf8"));
  const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
  // tsx may wrap a CommonJS-compiled module's exports in `default`.
  const exports = isModuleObject(mod.default) ? mod.default : mod;
  if (exports.default !== undefined) return exports.default;
  const named = Object.values(exports);
  if (named.length === 1) return named[0];
  throw new Error("export the lesson as the default export (export default defineLesson({ ... })).");
}

function isModuleObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && "default" in v && !("structured" in v);
}

const rel = (file: string) => path.relative(process.cwd(), file);

async function main() {
  if (!paths.length) fail("Name at least one lesson file or folder. See the top of scripts/import-lessons.ts.");
  if (flag("--course") && !courseId) fail("--course needs a course id.");
  if (APPLY && !courseId) fail("--apply needs --course <id>.");

  const files = paths.flatMap(collectFiles);
  if (!files.length) fail("No .ts or .json lesson files found.");

  // 1. Check every file. Nothing is read from or written to Firestore until all of them pass.
  const checked: CheckedLesson[] = [];
  let errorCount = 0;
  for (const file of files) {
    let raw: unknown;
    try {
      raw = await loadFile(file);
    } catch (err) {
      console.error(`✗ ${rel(file)}: could not load: ${(err as Error).message}`);
      errorCount++;
      continue;
    }
    const result = checkLessonFile(rel(file), raw);
    if (!result.ok) {
      console.error(`✗ ${result.file}`);
      result.errors.forEach(e => console.error(`    ${e}`));
      errorCount++;
      continue;
    }
    const { lesson, warnings } = result.value;
    console.log(`✓ ${result.value.file}: ${lesson.structured.code} ${lesson.title}`);
    warnings.forEach(w => console.log(`    ${STRICT ? "✗" : "!"} ${w.path}: ${w.message}`));
    if (STRICT && warnings.length) errorCount++;
    checked.push(result.value);
  }
  if (errorCount) fail(`${errorCount} of ${files.length} file(s) have problems. Nothing was imported.`);
  if (!courseId) {
    console.log(`\nAll ${files.length} file(s) are valid. Add --course <id> to preview an import.`);
    return;
  }

  // 2. Plan against the course as it is now.
  dotenv.config({ path: path.resolve(__dirname, "../.env.local") });
  const [{ store }, { courseStore }, { getDb }, { mergeDoc }] = await Promise.all([
    import("@/lib/store"),
    import("@/lib/courseStore"),
    import("@/lib/firebase"),
    import("@/lib/firestoreTx"),
  ]);

  const course = await courseStore.getById(courseId);
  if (!course) fail(`No course with id ${courseId}.`);
  const existing = await store.getAllByCourse(courseId);

  const plan = planImport(course, existing, checked);
  if (!plan.ok) {
    plan.errors.forEach(e => console.error(`✗ ${e}`));
    fail("Nothing was imported.");
  }

  const moduleName = (id?: string) => {
    const m = course.modules?.find(x => x.id === id);
    return m ? ` → ${m.code ? `${m.code} ` : ""}${m.title}` : "";
  };
  console.log(`\n${APPLY ? "Importing into" : "Would import into"} "${course.title}" (${course.id}):`);
  for (const l of plan.lessons) {
    console.log(`  ${l.existingId ? "update" : "create"} ${l.code} ${l.title}${moduleName(l.moduleId)}`);
  }

  if (!APPLY) {
    console.log("\nDry run: nothing was written. Add --apply to import.");
    return;
  }

  // 3. Write lessons, then place them in the course in one transaction. If this stops part way,
  // running it again finds the lessons already created (by code) and finishes placing them.
  const placements: { lessonId: string; moduleId?: string }[] = [];
  for (const l of plan.lessons) placements.push({ lessonId: await writeLesson(l, course), moduleId: l.moduleId });

  const ref = getDb().collection("courses").doc(course.id);
  await mergeDoc<Course>(ref, current => ({
    ...current,
    ...placeLessons(current, placements),
    updatedAt: new Date().toISOString(),
  }));

  console.log(`\nDone: ${plan.lessons.length} lesson(s) imported.`);

  async function writeLesson(l: PlannedLesson, c: Course): Promise<string> {
    if (l.existingId) {
      await store.update(l.existingId, l.fields);
      return l.existingId;
    }
    // Owned by the course owner, as if they had made it in the app.
    const created = await store.create(l.fields as LessonInput, c.userId);
    return created.id;
  }
}

main().catch(err => {
  if ((err as { code?: string }).code === "app/invalid-credential") {
    fail("Firebase credentials are missing or wrong. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY in .env.local.");
  }
  console.error(err);
  process.exit(1);
});
