import "server-only";
import { notFound, redirect } from "next/navigation";
import { requireAdmin, requireUser } from "./guards";
import { AuthzError } from "./roles";

/** Page versions of the guards: turn AuthzError into the right redirect instead of an error page. */
function handle(e: unknown, path: string): never {
  if (e instanceof AuthzError) {
    if (e.code === "unauthenticated") redirect(`/login?next=${encodeURIComponent(path)}`);
    if (e.code === "mfa_required") redirect(`/login/mfa?next=${encodeURIComponent(path)}`);
    if (e.code === "mfa_enrolment_required") redirect(`/app/settings/security?next=${encodeURIComponent(path)}`);
    notFound(); // forbidden: don't reveal that the page exists
  }
  throw e;
}

export async function requirePageUser(path: string, opts: { allowMissingMfa?: boolean } = {}) {
  try {
    return await requireUser(opts);
  } catch (e) {
    handle(e, path);
  }
}

export async function requirePageAdmin(path: string) {
  try {
    return await requireAdmin();
  } catch (e) {
    handle(e, path);
  }
}
