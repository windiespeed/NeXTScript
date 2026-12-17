/**
 * HTML & CSS · Module 2 · Lesson 1 · Forms and labels
 *
 * The worked example from the draft schema (example-forms-and-labels.ts), rewritten for the
 * merged schema (lib/curriculum/schema.ts) so it imports as is:
 *   npm run import-lessons -- curriculum/html-css --course <courseId>
 *
 * What changed from the draft, besides renames (sections → blocks, checkpoints → progressChecks,
 * kicker → label, points → bullets, pointers → pointOut, status → reviewStatus):
 *  - No course/module/lesson numbers or slug: order comes from the course, `code` is the label.
 *  - No delivery, scaffold, liveMinutes or independentMinutes: every lesson is self-paced, so
 *    there is one `minutes` for the whole lesson.
 *  - Blocks trimmed to what fits a slide: four cards (text and password are in the speaker notes),
 *    three pitfalls (number-for-phone is on the tel card), at most four bullets beside an aside.
 *    A block's lead line in the draft is in its speaker notes where the block type has no lead.
 *  - Exercises live in the exercises collection, not on the lesson; moduleCheck is a module field.
 *  - The next lesson's title comes from course order; only the teaser is written here.
 */
import { defineLesson } from "@/lib/curriculum/lessonFile";

export default defineLesson({
  module: "M02",
  title: "Forms and labels",
  lessonType: "lesson",
  studentLevel: "beginner",

  structured: {
    code: "2.1",
    minutes: 230,
    reviewStatus: "draft",

    prerequisites:
      "Your three-page site from Module 1. If you do not have it, say so before you start rather than building a new one.",

    objectives: [
      { id: "what-forms-do", text: "Explain what a form does and where the information goes" },
      { id: "input-types", text: "Choose the right input type for the information you are collecting" },
      { id: "labels", text: "Connect every input to a label so a screen reader can announce it" },
      { id: "get-post", text: "Explain the difference between GET and POST" },
      { id: "keyboard", text: "Complete a whole form using only the keyboard" },
    ],

    blocks: [
      {
        id: "what-a-form-does",
        type: "concept",
        label: "The mental model",
        title: "What a form actually does",
        minutes: 15,
        lead: "A form collects values from the user and sends them to a server: a computer elsewhere running code that receives what was typed.",
        bullets: [
          "The form element wraps the inputs and says where the data goes",
          "action is the address the information is sent to",
          "method is how it is sent, either GET or POST",
          "Each input needs a name attribute, or its value is never sent at all",
        ],
        aside: {
          label: "For now",
          body: "There is no server yet, so forms will submit and appear to do nothing. That is expected: this is the front half. You write the code that receives it in the Express course.",
        },
      },
      {
        id: "get-vs-post",
        type: "compare",
        label: "Two ways to send",
        title: "GET and POST",
        minutes: 10,
        notes: "You will meet both properly in the back-end courses. For now, know when each is appropriate and why.",
        left: {
          heading: "GET",
          points: [
            "Values appear in the URL as a query string",
            "Visible in browser history and server logs",
            "Can be bookmarked and shared",
            "Use for searches and filters, never for passwords",
          ],
        },
        right: {
          heading: "POST",
          points: [
            "Values are sent in the request body, not the URL",
            "Not visible in the address bar",
            "Cannot be bookmarked",
            "Use for anything that creates or changes data",
          ],
        },
      },
      {
        id: "first-form",
        type: "code",
        label: "Build this with me",
        title: "A minimal working form",
        minutes: 20,
        notes: "Four things: the form, an input, its label, and a submit button.",
        language: "html",
        lines: [
          '<form action="/contact" method="post">',
          "",
          "  <!-- for and id must match exactly -->",
          '  <label for="email">Email address</label>',
          '  <input type="email" id="email" name="email" />',
          "",
          '  <button type="submit">Send</button>',
          "",
          "</form>",
        ],
        pointOut: [
          "Type it live, do not paste",
          "Click the label, watch focus move",
          "Say every symbol out loud",
          "Then delete for= and click again",
        ],
        caption: "Clicking a connected label focuses its input. That is the quickest test of the pairing.",
        typeItYourself: true,
        expectedResult:
          "A plain text box and a plain button, both unstyled. That is correct: there is no CSS in this module.",
        commonTypo:
          'If for="Email" and id="email" differ by a capital letter the label silently stops working. Nothing looks wrong on screen.',
      },
      {
        id: "choosing-a-type",
        type: "cards",
        label: "Vocabulary",
        title: "Choosing an input type",
        minutes: 20,
        notes:
          "The type attribute changes what the browser accepts, which keyboard appears on a phone, and sometimes the whole control. Also mention text (the default, right when nothing more specific fits) and password (hides the characters on screen and encrypts nothing).",
        cards: [
          { tag: "email", heading: "Email addresses", body: "Checks for an @ sign and shows an email keyboard on mobile. Does not check the address exists." },
          { tag: "tel", heading: "Phone numbers", body: "No real validation, but it brings up the right keyboard, which is worth it alone." },
          { tag: "number", heading: "Real quantities", body: "With min, max and step. Not for phone numbers or postcodes: it strips leading zeros." },
          { tag: "date", heading: "Dates", body: "Gives a native date picker. Its appearance differs in every browser, which surprises people." },
        ],
      },
      {
        id: "the-label-rule",
        type: "concept",
        label: "The rule of this lesson",
        title: "Every input needs a label",
        minutes: 25,
        lead: "Not text sitting nearby. A real label element, joined to the input by matching for and id.",
        bullets: [
          "Without one, a screen reader announces only 'edit text', with no clue what to type",
          "Labels also enlarge the clickable area, which helps everyone on a phone",
          "id is for this page; name is what the server receives the value under",
          "They are usually the same word, which is why the difference is hard to see",
        ],
        aside: {
          label: "Placeholders fail",
          body: "A placeholder is not a label. It vanishes the moment someone types, and its default contrast is too low. Use one to show a format, never to name a field.",
        },
      },
      {
        id: "form-pitfalls",
        type: "pitfalls",
        label: "Watch out",
        title: "Form mistakes, corrected",
        minutes: 10,
        pairs: [
          {
            wrong: '<input type="text" placeholder="Name">',
            right: '<label for="name">Name</label> + input',
            why: "A placeholder disappears as soon as the user types, leaving the field unnamed.",
          },
          {
            wrong: '<label>Email</label> <input id="email">',
            right: '<label for="email">Email</label>',
            why: "A label with no for attribute is not connected. It announces nothing.",
          },
          {
            wrong: '<div onclick="submit()">Send</div>',
            right: '<button type="submit">Send</button>',
            why: "A div can't take focus, isn't announced as a button and ignores Enter.",
          },
        ],
      },
    ],

    progressChecks: [
      {
        id: "cp-first-form",
        afterBlock: "first-form",
        instruction: "Open the page with Live Server, then click directly on the words 'Email address'.",
        expected: "The cursor jumps into the text box.",
        ifItFails:
          'Check that for="email" and id="email" match exactly, including capital letters. Do not move on until the cursor jumps.',
        blocking: true,
      },
      {
        id: "cp-input-types",
        afterBlock: "choosing-a-type",
        instruction: "Open the page on your phone using the local network address from Live Server. Tap each field.",
        expected: "The keyboard changes: an @ on the email field, a number pad on the phone field.",
        ifItFails:
          "No phone handy? Use DevTools device mode and confirm the date field shows a picker and the number field has arrows.",
        blocking: false,
      },
      {
        id: "cp-click-test",
        afterBlock: "the-label-rule",
        instruction: "Run the click test on every label. Then delete one for attribute on purpose and click that label again.",
        expected: "Every label moves the cursor. The broken one does nothing.",
        ifItFails: "If a label never worked, check for a typo or a duplicate id. Every id on a page must be unique.",
        blocking: true,
      },
    ],

    troubleshooting: [
      {
        symptom: "Clicking the label does nothing",
        cause: "for and id do not match exactly",
        fix: "Check for a capital letter or a typo. Email and email are different values.",
      },
      {
        symptom: "The label works on one field but not another",
        cause: "Two inputs share the same id",
        fix: "Every id must be unique on the page. The W3C validator catches this.",
      },
      {
        symptom: "The form submits and the page goes blank or 404s",
        cause: "There is no server yet",
        fix: "Expected until the Express course. You are building the front half.",
        notActuallyBroken: true,
      },
      {
        symptom: "A field's value never appears anywhere",
        cause: "Missing name attribute",
        fix: "No visible symptom at all. Check every input has a name.",
      },
      {
        symptom: "The date field looks different from the screenshots",
        cause: "Native controls render differently per browser",
        fix: "Nothing is wrong. CSS control over these arrives in Module 3.",
        notActuallyBroken: true,
      },
    ],

    lab: {
      brief: "Finish the contact page and add it properly to the site you built in Module 1.",
      minutes: 50,
      materials: ["Your three-page site from Module 1", "VS Code with Live Server"],
      tasks: [
        "Open the page with Live Server and leave it open while you work",
        "Add contact.html to the navigation on every page, and check each link works",
        "Get to at least six inputs using at least four different types",
        "Give every input a label connected with for and id",
        "Give every input a name attribute",
        "Use a real button element for submit, not a styled div",
        "Add one placeholder that shows a format, without replacing any label",
        // Tagged, so the skill fade decides how much detail it prints.
        { text: "Commit your work and push it to GitHub", skill: "git-commit-push" },
      ],
      doneWhen: [
        "Clicking any label moves the cursor into its input",
        "Every input has a name attribute",
        "Every page validates with zero W3C errors",
        "You can reach every field and the button using Tab alone, in a sensible order",
        "Committed with a clear message and pushed",
      ],
      stretch:
        "Put the form inside a main element and confirm the page still validates. Then look up the fieldset element: you need it next lesson.",
      graded: false,
      rubric: [
        { id: "valid-html", text: "Every page validates with zero W3C errors", check: "auto", checker: "w3c-validate" },
        {
          id: "labels-connected",
          text: "Every input has a programmatically connected label",
          check: "auto",
          checker: "axe-rule:label",
          objectiveRef: "labels",
        },
        { id: "names-present", text: "Every input carries a name attribute", check: "auto", checker: "html-assert:input[name]" },
        {
          id: "type-variety",
          text: "At least six inputs across at least four distinct types",
          check: "auto",
          checker: "html-count:input>=6,types>=4",
          objectiveRef: "input-types",
        },
        { id: "real-button", text: "Submit uses a button element, not a div or span", check: "auto", checker: "html-assert:button[type=submit]" },
        { id: "focus-order", text: "Tab order is sensible and focus is visible throughout", check: "manual", objectiveRef: "keyboard" },
      ],
    },

    quiz: {
      perLesson: [
        {
          id: "q-placeholder",
          kind: "whichOne",
          stem: "Why is a placeholder not a substitute for a label?",
          options: [
            { id: "disappears", text: "It disappears as soon as the user starts typing", explanation: "Correct. Anyone interrupted mid-form has to delete their answer to remember what the field was." },
            { id: "slow", text: "It makes the page load more slowly", explanation: "No. A placeholder has no measurable effect on load time." },
            { id: "unsupported", text: "Older browsers do not support it", explanation: "Placeholder support is universal. The problem is behavioural, not compatibility." },
            { id: "styling", text: "You cannot change its colour with CSS", explanation: "You can, with ::placeholder. The real issue is that it vanishes on input." },
          ],
          answerId: "disappears",
          objectiveRef: "labels",
        },
        {
          id: "q-id-name",
          kind: "whichOne",
          stem: "What is the difference between an input's id and its name?",
          options: [
            { id: "page-server", text: "id is used on this page; name is what the server receives", explanation: "Correct. The label and CSS use id. The server only ever sees name." },
            { id: "same", text: "They are interchangeable", explanation: "They are often the same word, which is exactly why this is confusing, but they do different jobs." },
            { id: "name-optional", text: "name is optional and id is required", explanation: "The reverse is closer to true. Without name, the value is never submitted at all." },
          ],
          answerId: "page-server",
          objectiveRef: "labels",
        },
        {
          id: "q-phone-type",
          kind: "whichOne",
          stem: "Which input type would you use for a phone number?",
          options: [
            { id: "tel", text: 'type="tel"', explanation: "Correct. It brings up the right mobile keyboard and accepts dashes and brackets." },
            { id: "number", text: 'type="number"', explanation: "A phone number is not a quantity. number strips leading zeros and rejects formatting characters." },
            { id: "text", text: 'type="text"', explanation: "It works, but tel is better: same acceptance, plus the correct phone keyboard." },
          ],
          answerId: "tel",
          objectiveRef: "input-types",
        },
        {
          id: "q-submit-nothing",
          kind: "predictOutput",
          stem: "You press the submit button on your contact form and nothing happens. Is that a bug?",
          options: [
            { id: "expected", text: "No, there is no server at the other end yet", explanation: "Correct. You have built the front half. The back half arrives in the Express course." },
            { id: "bug", text: 'Yes, the button is probably missing type="submit"', explanation: "Worth checking, but even a correct button has nowhere to send the data right now." },
          ],
          answerId: "expected",
          objectiveRef: "what-forms-do",
        },
      ],
      spacedReview: [
        {
          id: "q-review-landmarks",
          kind: "whichOne",
          stem: "From the previous module: how many main elements may a page have?",
          options: [
            { id: "one", text: "Exactly one", explanation: "Correct. main holds the content unique to that page." },
            { id: "many", text: "As many as you need", explanation: "No. Multiple main elements break landmark navigation." },
            { id: "none", text: "None, it is optional", explanation: "It is strongly expected, and it is what a skip link targets." },
          ],
          answerId: "one",
          objectiveRef: "landmarks",
        },
      ],
    },

    selfCheck: [
      "Why is a placeholder not a substitute for a label?",
      "What is the difference between an input's id and its name?",
      "Which input type would you use for a phone number, and why not number?",
      "You click a label and the cursor does not move. Name two possible causes.",
      "A form submits and nothing happens. Is that a bug?",
    ],

    nextLessonTeaser:
      "Checkboxes, radio buttons, dropdowns and text areas, grouping controls so they make sense to a screen reader, and how much checking the browser does for you. It ends with you deleting a required attribute in DevTools and submitting the empty form it was supposed to block.",

    instructorNotes: {
      facilitation:
        "Set expectations at the top: this module is still HTML. Learners arriving expecting CSS will be disappointed unless you name it and say why. Forms and accessibility are where getting the HTML right saves the most pain later, and styling a broken form is wasted effort.\n\nThe single idea to land is the label rule. Everything else in this lesson is vocabulary that can be looked up; the label rule is a habit that has to be formed now, because it recurs in React and in every accessibility audit they will ever run.\n\nThe click test is the whole lesson in two seconds. Demonstrate it, then have them run it on their own work in front of you during the lab. Ten seconds per student and it catches the most common failure.\n\nIf the room is slow on GET versus POST, cut it to five minutes and cover it again in the Express course. The label rule must not be rushed.",
      liveDemo: [
        "Build the minimal form live, then click the label and watch focus move",
        "Delete the for attribute and click again: nothing happens",
        "Submit a GET form and point at the query string in the address bar",
        "Fill a placeholder-only form, then ask the room what field three was",
      ],
      commonStucks: [
        "for and id mismatched by a capital letter",
        "Duplicate id values on one page, which breaks the pairing silently",
        "Missing name attributes: no visible symptom, so check the code",
        'type="number" used for phone numbers',
        "A div or span used instead of a button",
      ],
    },
  },
});
