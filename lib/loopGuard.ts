// Copy of NeXTBox lib/loopGuard.ts (used by lib/exerciseRunner.ts). Keep the two in step.

// Stops a student's infinite loop before it freezes the tab. The runner iframe shares the page's
// thread, so a loop that never ends blocks NeXTBox too and no timeout can fire. Instead, every loop
// body in the student's code gets a call to __nbLoop(), which throws once the code has run for
// LOOP_LIMIT_MS without a break. Recursion needs no guard: it ends in a stack overflow error.

import { parse } from "acorn";

export const LOOP_LIMIT_MS = 2500;

export const LOOP_MESSAGE =
  "Your code ran for more than 2.5 seconds, so NeXTBox stopped it. Is there a loop that never ends? Check that the loop's condition becomes false.";

// Self-contained, so it works in any script on the page. The clock starts at the first loop step of
// a synchronous run and resets once the run yields, so separate runs don't add up.
const PRELUDE =
  `(globalThis.__nbLoop||(globalThis.__nbLoop=function(){var t=Date.now(),g=globalThis.__nbLoop;` +
  `if(!g.s){g.s=t;setTimeout(function(){g.s=0},0);}` +
  `if(t-g.s>${LOOP_LIMIT_MS})throw new Error(${JSON.stringify(LOOP_MESSAGE)});}));`;

const LOOPS = new Set(["WhileStatement", "DoWhileStatement", "ForStatement", "ForInStatement", "ForOfStatement"]);

interface Node { type: string; start: number; end: number; body?: Node | Node[]; [key: string]: unknown }

function walk(node: unknown, visit: (n: Node) => void) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach(n => walk(n, visit)); return; }
  const n = node as Node;
  if (typeof n.type === "string") visit(n);
  for (const key of Object.keys(n)) {
    if (key === "loc" || key === "range") continue;
    const v = n[key];
    if (v && typeof v === "object") walk(v, visit);
  }
}

/** The code with a guard call at the top of every loop body. Code that doesn't parse is returned as is (it will report its own syntax error). */
export function guardLoops(code: string): string {
  let ast: unknown;
  try {
    ast = parse(code, { ecmaVersion: "latest", sourceType: "script", allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true });
  } catch {
    return code;
  }
  const inserts: { at: number; text: string }[] = [];
  walk(ast, n => {
    if (!LOOPS.has(n.type)) return;
    const body = n.body as Node;
    if (body.type === "BlockStatement") inserts.push({ at: body.start + 1, text: "__nbLoop();" });
    else {
      inserts.push({ at: body.start, text: "{__nbLoop();" });
      inserts.push({ at: body.end, text: "}" });
    }
  });
  if (!inserts.length) return code;
  // Apply from the end so earlier positions stay valid.
  inserts.sort((a, b) => b.at - a.at);
  let out = code;
  for (const { at, text } of inserts) out = out.slice(0, at) + text + out.slice(at);
  return PRELUDE + out;
}

/** HTML with the loops in every inline JavaScript <script> guarded. */
export function guardHtmlScripts(html: string): string {
  return html.replace(/(<script\b([^>]*)>)([\s\S]*?)(<\/script\s*>)/gi, (whole, open: string, attrs: string, body: string, close: string) => {
    if (/\bsrc\s*=/i.test(attrs)) return whole;
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase();
    if (type && type !== "module" && !/(java|ecma)script/.test(type)) return whole;
    return open + guardLoops(body) + close;
  });
}
