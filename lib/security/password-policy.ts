/**
 * Shared password policy. Imported by the sign-up form (instant feedback) AND the
 * Server Action (enforcement), so the two can never drift (LOG-10…12, LOG-16).
 * Isomorphic: no server-only imports here. The breach check lives in ./hibp.ts.
 */
import { ZxcvbnFactory } from "@zxcvbn-ts/core";
import * as common from "@zxcvbn-ts/language-common";
import * as en from "@zxcvbn-ts/language-en";

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;
export const MIN_STRENGTH = 3; // zxcvbn score 0–4

let factory: ZxcvbnFactory | undefined;
function zxcvbn() {
  factory ??= new ZxcvbnFactory({
    dictionary: { ...common.dictionary, ...en.dictionary },
    graphs: common.adjacencyGraphs,
    translations: en.translations,
  });
  return factory;
}

export type RuleId = "length" | "maxLength" | "noEmail" | "noProductName" | "notCommon" | "strength";

export type RuleResult = { id: RuleId; label: string; met: boolean };

export type PolicyResult = {
  ok: boolean;
  rules: RuleResult[];
  score: number;
  suggestion?: string;
};

/** Grapheme-aware length, so emoji and accented characters count as one each. */
export function passwordLength(pw: string): number {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(pw)].length;
  }
  return [...pw].length;
}

const SEQUENTIAL = /(0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwer|wert|asdf|zxcv)/i;
const REPEATED = /^(.)\1+$/;

export function checkPassword(pw: string, ctx: { email?: string } = {}): PolicyResult {
  const lower = pw.toLowerCase();
  const local = ctx.email?.split("@")[0]?.toLowerCase() ?? "";
  const len = passwordLength(pw);

  const result = zxcvbn().check(pw.slice(0, 256), [local, "mergeletter"].filter(Boolean));
  const commonish = REPEATED.test(pw) || (SEQUENTIAL.test(pw) && result.score < 3);

  const rules: RuleResult[] = [
    { id: "length", label: `At least ${PASSWORD_MIN} characters`, met: len >= PASSWORD_MIN },
    { id: "maxLength", label: `No more than ${PASSWORD_MAX} characters`, met: len <= PASSWORD_MAX },
    { id: "noEmail", label: "Doesn't contain your email name", met: !(local.length >= 3 && lower.includes(local)) },
    { id: "noProductName", label: "Doesn't contain “mergeletter”", met: !lower.includes("mergeletter") },
    { id: "notCommon", label: "Not a common or repeated pattern", met: !commonish },
    { id: "strength", label: "Hard to guess", met: result.score >= MIN_STRENGTH },
  ];

  return {
    ok: rules.every((r) => r.met),
    rules,
    score: result.score,
    suggestion: result.feedback.warning ?? result.feedback.suggestions[0] ?? undefined,
  };
}
