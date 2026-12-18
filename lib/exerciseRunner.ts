// Copy of NeXTBox lib/runner.ts, used to check AI-drafted exercises before they are saved (the
// drafted solution must pass its tests, the starter code must not). Keep the two in step.

// Builds the srcdoc for the sandboxed runner iframe. The iframe has sandbox="allow-scripts" and no
// allow-same-origin, so student code can't reach the app; results come back via postMessage.
//
// JavaScript: the student's code runs as a script, then each test runs as `assert(...)` code.
// HTML & CSS: the student's code IS the page. It renders in a visible preview, and once the page has
// loaded (styles applied) each test runs against the rendered DOM with these helpers:
//   assert(condition, message)   throws when condition is false
//   $(selector)                  document.querySelector
//   $$(selector)                 Array of document.querySelectorAll
//   css(selectorOrElement, prop) computed style value, e.g. css("h1", "color") -> "rgb(0, 0, 128)"
//   text(selector)               trimmed textContent of the first match ("" when missing)
//   html                         the student's code as written (for checks like "uses a <label>")

import type { ExerciseLanguage, ExerciseTest } from "@/types/exercise";
import { guardHtmlScripts, guardLoops } from "@/lib/loopGuard";

type Test = Pick<ExerciseTest, "id" | "description" | "code">;

/** JSON that is safe inside an inline <script>: no "</script>" or "<!--" can end or confuse it. */
function scriptSafeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function canRun(language: ExerciseLanguage): boolean {
  return language === "javascript" || language === "html-css";
}

export function buildSrcdoc(language: ExerciseLanguage, userCode: string, tests: Test[]): string {
  // Loops are guarded so a loop that never ends stops with a message instead of freezing the tab.
  return language === "html-css"
    ? buildHtmlCssSrcdoc(guardHtmlScripts(userCode), tests, userCode)
    : buildJsSrcdoc(guardLoops(userCode), tests);
}

// The student's code runs as its own classic script, like a <script> on a real page, so everything it
// declares at the top level (function, var, let, const, class) is global and the tests, each run as
// its own function, can call it.
function buildJsSrcdoc(userCode: string, tests: Test[]): string {
  const studentScript = userCode.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
  return `<!DOCTYPE html><html><body><script>
var __nbLogs = [];
var __nbError = null;
(function(){
  var _log = console.log.bind(console);
  console.log = function(){
    var args = Array.prototype.slice.call(arguments);
    __nbLogs.push(args.map(function(a){ return typeof a === 'object' ? JSON.stringify(a) : String(a); }).join(' '));
    _log.apply(console, arguments);
  };
  window.onerror = function(message, source, line, col, error){
    if(__nbError === null) __nbError = (error && error.message) || String(message);
    return true;
  };
})();
function assert(condition, message){
  if(!condition) throw new Error(message || 'Assertion failed');
}
<\/script><script>
${studentScript}
<\/script><script>
(function(){
  window.onerror = null;
  if(__nbError !== null){
    parent.postMessage({ type:'runtime-error', message: __nbError }, '*');
    return;
  }
  var tests = ${scriptSafeJson(tests)};
  var results = tests.map(function(t){
    try {
      new Function('assert', t.code)(assert);
      return { id: t.id, passed: true, message: '' };
    } catch(e){
      return { id: t.id, passed: false, message: e.message };
    }
  });
  parent.postMessage({ type:'test-results', results: results, logs: __nbLogs }, '*');
})();
<\/script></body></html>`;
}

/** `source` is the code as the student wrote it, for the `html` helper; `userCode` is what runs. */
function buildHtmlCssSrcdoc(userCode: string, tests: Test[], source: string): string {
  // Appended after the student's markup. Even after </html> the parser puts it in <body>, so the
  // student's doctype (and standards mode) is kept. Tests wait for "load" so stylesheets apply.
  const runner = `<script>
(function(){
  var tests = ${scriptSafeJson(tests)};
  var html = ${scriptSafeJson(source)};
  var logs = [];
  var _log = console.log.bind(console);
  console.log = function(){
    var args = Array.prototype.slice.call(arguments);
    logs.push(args.map(function(a){ return typeof a === 'object' ? JSON.stringify(a) : String(a); }).join(' '));
    _log.apply(console, arguments);
  };
  function assert(condition, message){ if(!condition) throw new Error(message || 'Assertion failed'); }
  function $(s){ return document.querySelector(s); }
  function $$(s){ return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function css(target, prop){
    var el = typeof target === 'string' ? document.querySelector(target) : target;
    if(!el) throw new Error('Nothing on the page matches ' + target);
    return getComputedStyle(el).getPropertyValue(prop).trim();
  }
  function text(s){ var el = document.querySelector(s); return el ? el.textContent.trim() : ''; }
  var me = document.currentScript;
  function run(){
    if(me && me.parentNode) me.parentNode.removeChild(me);
    var results = tests.map(function(t){
      try {
        new Function('assert','$','$$','css','text','html', t.code)(assert,$,$$,css,text,html);
        return { id: t.id, passed: true, message: '' };
      } catch(e){
        return { id: t.id, passed: false, message: e.message };
      }
    });
    parent.postMessage({ type:'test-results', results: results, logs: logs }, '*');
  }
  if(document.readyState === 'complete') run(); else window.addEventListener('load', run);
})();
<\/script>`;
  return userCode + "\n" + runner;
}
