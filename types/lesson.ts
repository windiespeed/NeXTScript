import type { FormQuestion } from "./form";
import type { PresentationAST } from "./slideAst";
import type { DeckContent } from "@/lib/deck/schema";
import type { StructuredLesson } from "@/lib/curriculum/schema";
import type { DemoVideo } from "@/lib/curriculum/demoVideo";
import type { LessonStatus, RequiredDoc } from "@/lib/lessonStatus";

export interface LessonResource {
  id: string;
  type: "doc" | "sheet" | "slides" | "form" | "link" | "pdf" | "image" | "other";
  label: string;
  url: string;
  driveId?: string;
  createdAt: string;
}

/** One file made from a lesson's deck (see app/api/deck/export). */
export interface DeckRender {
  target: "pptx" | "drive-pptx" | "google-slides";
  /** How a Google Slides deck was made: drawn on the course template, or converted from .pptx. */
  method: "template" | "converted" | "pptx";
  url: string;
  themeId: string;
  createdAt: string;
}

/**
 * A lesson's deck in the new format (lib/deck/schema.ts). Firestore holds the content, not the
 * files, so a theme change or layout fix can re-render every deck from it.
 */
export interface LessonDeck {
  content: DeckContent;
  themeId: string;
  status: "draft" | "reviewed" | "published";
  updatedAt: string;
  renders: DeckRender[];
}

export interface Lesson {
  id: string;
  userId: string;          // owner's Google email — used to scope lessons per user
  title: string;
  topics: string;
  deadline: string;
  tag: string;               // short custom label shown next to the due date on cards
  /** Worked out from the lesson's documents on every read (lib/lessonStatus.ts), never set by hand:
   * Draft = none of its required documents made, In progress = some, Done = all. */
  status: LessonStatus;
  /** The required documents behind `status`, and which exist. Added by the API on read. */
  requiredDocs?: RequiredDoc[];
  folderUrl?: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;

  // Content sections (mirrors the Google Doc template structure)
  subtitle: string;              // LESSON SUBTITLE — specific topic/subject
  overview: string;              // LESSON OVERVIEW
  learningTargets: string;       // LEARNING TARGETS
  vocabulary: string;            // VOCABULARY — key terms and definitions
  warmUp: string;                // WARM-UP — 3-5 questions to open class
  slideContent: string;          // SLIDE CONTENT — blank line = new slide
  guidedLab: string;             // GUIDED LAB
  selfPaced: string;             // SELF-PACED
  submissionChecklist: string;   // SUBMISSION CHECKLIST
  checkpoint: string;            // CHECKPOINT — common problems & solutions
  industryBestPractices: string; // INDUSTRY BEST PRACTICES
  devJournalPrompt: string;      // DEVELOPMENT JOURNAL PROMPT
  rubric: string;                // RUBRIC — comprehension/objective checklist
  courseId?: string;             // ID of the course this lesson belongs to (null = standalone)
  released?: boolean;            // Whether this lesson is visible in the student view
  publishedToClassroom?: boolean; // Whether this lesson has been published to Google Classroom
  folder?: string;               // Optional folder name for grouping lessons on the dashboard
  sources: string;               // Reference URLs (one per line) used during generation
  studentLevel?: "beginner" | "intermediate" | "advanced"; // Target student experience level for AI generation
  quizQuestions?: FormQuestion[]; // Custom quiz questions — if set, used instead of auto-gen
  notes?: string;                 // Private instructor notes — never used in generation
  slideCount?: number;            // Number of slides to generate with AI Fill (default 10)
  overviewSlides?: boolean[];     // Per-slide flag: true = include in Overview Doc generation
  lessonType?: "lesson" | "practice" | "project" | "assessment" | "review"; // Activity classification
  resources?: LessonResource[];  // Attached links and blank docs for this lesson
  overviewUrl?: string;           // URL of the generated Overview Doc (Google Doc)
  concept?: string;               // Assigned concept from the course's concept list
  progressMode?: "sequential" | "locked" | "free";  // Per-lesson override (falls back to module setting)
  solutionRevealAttempts?: number | null;            // Per-lesson override (falls back to module setting)

  // LEGACY single Notes to Slides deck. Lessons now keep any number of decks as SavedProject
  // records (lib/lessonDecks.ts); these fields are only read once, to migrate them there.
  presentationAST?: PresentationAST; // Component-tree structure generated/edited via /ingest
  selectedTheme?: string;            // Active ThemeConfig id (see types/theme.ts) for the AST renderer
  deck?: LessonDeck;                 // New-format deck content and its exports (lib/deck)
  /** "exported" once the current presentationAST has been exported to Drive (it's then the source
   * of the latest deck, not an unexported draft). Absent on older lessons = treated as "draft". */
  presentationStatus?: "draft" | "exported";
  /** The raw notes last used in Notes to Slides, so a saved draft reopens with them. */
  slideNotes?: string;
  /** Set once this lesson's old single deck (presentationAST above) has been moved into its own
   * deck record (lib/lessonDecks.ts). From then on the lesson's decks live only in "projects". */
  decksMigrated?: boolean;

  // Dynamic content sections (see types/section.ts), keyed by SectionDef.id. Supersedes the
  // fixed fields above (overview, learningTargets, vocabulary, ...) once a lesson has been
  // saved through the new LessonForm — see lib/sections.ts's getSectionContent() for how old
  // lessons (no `sections` map yet) fall back to those fixed fields with zero migration.
  sections?: Record<string, string>;

  /** Structured content (lib/curriculum/schema.ts). Where a part is present it is the source for that
   * content, and the matching prose section is derived from it at read time, never stored — see
   * getSectionContent() in lib/sections.ts. Absent on lessons written only as prose. */
  structured?: StructuredLesson;

  /** Set on a lesson copied with its course: the lesson and course it was copied from. */
  copiedFrom?: { courseId: string; lessonId: string; at: string };

  /** Files made from the structured content, each with the fingerprint of what it was built from
   * (lib/curriculum/guide.ts), so the lesson page can say when one is out of date. Server-written only. */
  generated?: {
    guide?: GeneratedOutput;
    quiz?: GeneratedOutput;
  };

  /** Narrated coding demo videos, keyed by the code block's id (lib/curriculum/demoVideo.ts). Server-written only. */
  demoVideos?: Record<string, DemoVideo>;
}

/** A Drive file made from a lesson's structured content. */
export interface GeneratedOutput {
  url: string;
  fileId: string;
  /** guideFingerprint() / quizFingerprint() of the lesson when the file was made. */
  fingerprint: string;
  createdAt: string;
}

export type LessonInput = Omit<
  Lesson,
  "id" | "userId" | "status" | "requiredDocs" | "folderUrl" | "errorMessage" | "createdAt" | "updatedAt"
>;
