import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { SafeMarkdown, isSafeHref } from "@/components/SafeMarkdown";

const html = (md: string) => renderToStaticMarkup(createElement(SafeMarkdown, null, md));

describe("SafeMarkdown (SEC-41)", () => {
  it("drops raw HTML and scripts", () => {
    const out = html('Hello <script>alert(1)</script><img src=x onerror=alert(1)> <b onclick="x">b</b>');
    expect(out).not.toMatch(/<script|onerror|onclick|<img/i);
  });
  it("neutralises javascript: and data: links", () => {
    expect(html("[x](javascript:alert(1))")).not.toContain("javascript:");
    expect(html("[x](data:text/html,<script>)")).not.toContain("data:");
  });
  it("allows https, mailto and same-site links; external ones get safe rel", () => {
    const out = html("[a](https://example.com) [b](mailto:hi@example.com) [c](/terms)");
    expect(out).toContain('href="https://example.com" rel="noopener noreferrer nofollow"');
    expect(out).toContain('href="mailto:hi@example.com"');
    expect(out).toContain('href="/terms"');
  });
  it("blocks images entirely for now", () => {
    expect(html("![x](https://example.com/a.png)")).not.toContain("<img");
  });
  it("renders tables (legal pages use them)", () => {
    expect(html("| a | b |\n|---|---|\n| 1 | 2 |")).toContain("<table>");
  });
  it.each([["//evil.com", false], ["http://x.com", false], ["/ok", true], ["#top", true], [undefined, false]])(
    "isSafeHref(%s) = %s", (h, want) => expect(isSafeHref(h as string | undefined)).toBe(want));
});
