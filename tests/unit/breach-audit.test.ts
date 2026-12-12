import { expect, it, vi } from "vitest";

const calls: unknown[][] = [];
vi.mock("@/lib/audit", () => ({ audit: async (...args: unknown[]) => void calls.push(args) }));
const { limit, __resetMemoryLimiter } = await import("@/lib/security/ratelimit");

it("a rate-limit breach is audited by name only, never with the email/IP key (§4, DAT-05)", async () => {
  __resetMemoryLimiter();
  for (let i = 0; i < 6; i++) await limit("login:email_ip", "victim@example.com|81.2.69.160");
  await vi.waitFor(() => expect(calls.length).toBe(1));
  expect(calls[0]).toEqual(["ratelimit.login:email_ip"]);
  expect(JSON.stringify(calls)).not.toMatch(/victim|81\.2/);
});

it("a flood of blocked requests from one client writes ONE audit row per window (SEC-35)", async () => {
  __resetMemoryLimiter();
  calls.length = 0;
  for (let i = 0; i < 200; i++) await limit("signup:ip", "flooder");
  await new Promise((r) => setTimeout(r, 50));
  expect(calls).toEqual([["ratelimit.signup:ip"]]);
});
