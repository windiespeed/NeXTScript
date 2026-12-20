import type { ProgressMode } from "./class";
import type { ExerciseConcept } from "./exercise";
import type { SectionDef } from "./section";
import type { GeneratedOutput } from "./lesson";

/** How much a lesson's materials give away: full steps, brief guidance, or the goal and checklist only. */
export type ScaffoldLevel = "high" | "medium" | "low";

export interface CourseSettings {
  defaultSources: string;         // URLs pre-filled in lesson Sources field (one per line)
  defaultTemplateUrl: string;     // Google Slides template URL for generation
  /** Notes to Slides theme id (lib/themes.ts) used when generating for this course. Absent = fixed global default (Pearl). */
  defaultThemeId?: string;
  industry: string;               // e.g. "Healthcare", "Coding", "Business"
  subject: string;                // e.g. "JavaScript", "Nursing 101"
  studentLevel: "beginner" | "intermediate" | "advanced" | "";
  // Dynamic section list (see types/section.ts) — takes precedence over `sectionLabels` below
  // once set via the Course Settings SectionsEditor. Absent/empty means "not customized yet";
  // see lib/sections.ts's resolveSections() for the fallback synthesis from `sectionLabels`.
  // Also doubles as Notes to Slides' required-topics list (every active section's label
  // becomes a mandatory slide topic) — there is no separate required-topics field.
  sections?: SectionDef[];
  /** Skill fade within this course: uses at full detail, then at brief detail, before naming the skill only. Absent = 3 / 3. */
  fadeDefault?: { full: number; brief: number };
  /** Pace guide: the study hours a week the course is planned around. Turns module hours into a suggested pace for students. */
  paceHoursPerWeek?: number;
  /** Optional: about how many weeks a student should take to finish. Only checked against the course's hours; never shown as dates. */
  targetWeeks?: number;
  /** How grading, retries and completion work (pass / not yet). Shown on the Start Here page. */
  retryPolicy?: string;
  /** Start Here page: what a student needs before starting. */
  prerequisites?: string;
  /** Start Here page: what a student can do after the whole course. */
  courseOutcomes?: string[];
  /** What this course calls students and instructors in generated text, e.g. "Technologist", "NeXTPert". */
  learnerTerm?: string;
  instructorTerm?: string;
  /** @deprecated superseded by `sections` above — kept as a synthesis input, never migrated. */
  sectionLabels: {
    lessonOverview: string;
    learningTargets: string;
    vocabulary: string;
    warmUp: string;
    guidedLab: string;
    selfPaced: string;
    submissionChecklist: string;
    checkpoint: string;
    industryBestPractices: string;
    devJournalPrompt: string;
    rubric: string;
  };
}

export const DEFAULT_COURSE_SETTINGS: CourseSettings = {
  defaultSources: "",
  defaultTemplateUrl: "",
  industry: "",
  subject: "",
  studentLevel: "",
  sectionLabels: {
    lessonOverview: "Lesson Overview",
    learningTargets: "Learning Targets",
    vocabulary: "Vocabulary",
    warmUp: "Opening Activity",
    guidedLab: "Guided Activity",
    selfPaced: "Independent Activity",
    submissionChecklist: "Requirements Checklist",
    checkpoint: "Common Problems / FAQ",
    industryBestPractices: "Best Practices",
    devJournalPrompt: "Reflection Journal",
    rubric: "Assessment / Rubric",
  },
};

export interface CourseResource {
  id: string;     // client-generated uuid
  label: string;  // e.g. "Syllabus", "Reference Sheet"
  url: string;    // Google Drive or any URL
}

export interface CourseModule {
  id: string;        // client-generated uuid
  title: string;     // e.g. "Module 1: The Basics"
  lessonIds: string[]; // ordered subset of course.lessonIds belonging to this module
  progressMode?: "sequential" | "locked" | "free";
  solutionRevealAttempts?: number | null;

  // Course map fields. A course holds modules (one skill or topic each), and a module holds the
  // lessons that teach it. Module time is the sum of its lessons' minutes, never stored.
  /** Original module identifier shown to students, e.g. "M02". A label only; order comes from `modules`. */
  code?: string;
  /** "By the end of this module, you can …" — the module's measurable outcome. */
  outcome?: string;
  /** Optional group of modules with a milestone (the plan's phase / campaign). */
  phase?: string;
  /** Support level for this module's lessons. Absent = the same as the module before it ("high" for the first). */
  scaffold?: ScaffoldLevel;
  /** How students show mastery, e.g. "Accessible contact form in a GitHub repo". */
  requiredEvidence?: string;
  /** Pass rule, e.g. "Every checklist item met" or "80% on the module check". */
  threshold?: string;
}

export interface Course {
  id: string;
  userId: string;
  title: string;
  description: string;
  gradeLevel: string;   // e.g. "9th Grade", "College", "Adult Ed"
  term: string;         // e.g. "Feb 2026" (month + year, required)
  semester?: string;    // e.g. "Spring", "Fall", "Semester 1" (optional)
  settings: CourseSettings;
  lessonIds: string[];  // ordered list of lesson IDs belonging to this course
  driveFolderId?: string;
  driveFolderUrl?: string;
  driveFolderShared?: boolean; // true once the folder has been explicitly (re-)shared with all course members
  resources?: CourseResource[];
  modules?: CourseModule[];
  /** Files made from the course, each with the fingerprint of what it was built from. Server-written only. */
  generated?: {
    /** The course map outline Doc (lib/curriculum/mapExport.ts). */
    courseMap?: GeneratedOutput;
  };  // ordered list of modules grouping lessons within this course
  moduleId?: string;         // legacy: linked NeXTBox class id (removed after migration)
  // NeXTBox classroom fields (migrated from classes collection)
  joinCode?: string;
  studentIds?: string[];
  language?: "javascript" | "python" | "html-css";
  progressMode?: ProgressMode;
  solutionRevealAttempts?: number | null;
  assignedConcepts?: ExerciseConcept[];
  googleClassroomId?: string;
  googleClassroomName?: string;
  teacherId?: string;
  collaborators?: string[]; // co-teacher emails with edit access (owner manages this list)
  /** Set on a duplicate: the course it was copied from. Lets a later "compare with original" find the source. */
  copiedFrom?: { courseId: string; at: string };
  createdAt: string;
  updatedAt: string;
}

export type CourseInput = Omit<Course, "id" | "userId" | "createdAt" | "updatedAt">;
