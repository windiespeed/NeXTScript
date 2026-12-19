import { describe, expect, it } from "vitest";
import { JOIN_CODE_ALPHABET, JOIN_CODE_LENGTH, newJoinCode, uniqueJoinCode } from "@/lib/joinCode";

describe("join codes", () => {
  it("are six characters from the easy-to-read alphabet", () => {
    const code = newJoinCode();
    expect(code).toHaveLength(JOIN_CODE_LENGTH);
    expect([...code].every(c => JOIN_CODE_ALPHABET.includes(c))).toBe(true);
    expect(JOIN_CODE_ALPHABET).not.toMatch(/[01OIL]/);
  });

  it("skip codes another course already uses", async () => {
    let n = 0;
    const random = () => (n++ < JOIN_CODE_LENGTH ? 0 : 1); // first code AAAAAA, then BBBBBB
    const code = await uniqueJoinCode(async c => c === "AAAAAA", random);
    expect(code).toBe("BBBBBB");
  });

  it("give up after ten taken codes instead of looping forever", async () => {
    await expect(uniqueJoinCode(async () => true)).rejects.toThrow(/unused join code/);
  });
});
