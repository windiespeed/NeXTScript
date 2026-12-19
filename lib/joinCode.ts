import { randomInt } from "node:crypto";

/** No 0/O or 1/I/L, so a code read aloud or off a board can't be misread. */
export const JOIN_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const JOIN_CODE_LENGTH = 6;

/** A random join code, from a cryptographic source. */
export function newJoinCode(random: (max: number) => number = randomInt): string {
  return Array.from({ length: JOIN_CODE_LENGTH }, () => JOIN_CODE_ALPHABET[random(JOIN_CODE_ALPHABET.length)]).join("");
}

/** A join code no other course uses. `taken` says whether a code is already in use. */
export async function uniqueJoinCode(taken: (code: string) => Promise<boolean>, random?: (max: number) => number): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const code = newJoinCode(random);
    if (!(await taken(code))) return code;
  }
  throw new Error("Couldn't find an unused join code. Please try again.");
}
