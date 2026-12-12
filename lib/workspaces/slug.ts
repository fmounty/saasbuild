/** Workspace URL slugs. Mirrors the DB check: ^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$ (3–40 chars). */
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const RESERVED = new Set(["app", "admin", "api", "auth", "login", "signup", "reset", "settings", "www", "help", "status", "mergeletter"]);

export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

export function slugProblem(slug: string): string | null {
  if (!SLUG_RE.test(slug)) return "Use 3–40 lowercase letters, numbers or hyphens, starting and ending with a letter or number.";
  if (RESERVED.has(slug)) return "That address is reserved. Please choose another.";
  return null;
}
