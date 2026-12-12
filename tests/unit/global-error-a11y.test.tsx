// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import axe from "axe-core";

vi.mock("@sentry/nextjs", () => ({ captureException: () => {} }));
const { default: GlobalError } = await import("@/app/global-error");

/** CLAUDE.md "axe check for new pages": the global error page can't be reached in e2e, so check it here. */
describe("global error page", () => {
  it("has no WCAG A/AA violations and makes no unbackable claims", async () => {
    const html = renderToStaticMarkup(<GlobalError error={Object.assign(new Error("x"), { digest: "abc123" })} reset={() => {}} />);
    document.documentElement.innerHTML = html.replace(/^<html[^>]*>|<\/html>$/g, "");
    document.documentElement.setAttribute("lang", "en-GB");
    document.title = "Error";
    const r = await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"], rules: { "color-contrast": { enabled: false } } });
    expect(r.violations.map((v) => v.id)).toEqual([]);
    expect(html).not.toMatch(/told about it automatically/);
    expect(html).toContain("abc123");
  });
});
