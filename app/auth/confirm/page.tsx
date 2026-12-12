import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";
import { Pressable } from "@/components/motion/Pressable";
import { confirmEmailLink } from "./actions";

export const metadata: Metadata = { title: "Confirm", referrer: "no-referrer" };

/**
 * Landing page for emailed links. The token is only used when the person presses the button (a POST),
 * so email security scanners that pre-open links can't burn it. LOG-41.
 */
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const isReset = sp.type === "recovery";
  const valid = Boolean(sp.token_hash && sp.type);
  return (
    <AuthShell
      title={isReset ? "Reset your password" : "Confirm your email"}
      intro={valid ? (isReset ? "Continue to choose a new password." : "One click and you're in.") : undefined}
    >
      {valid ? (
        <form action={confirmEmailLink} className="flex flex-col gap-4">
          <input type="hidden" name="token_hash" value={sp.token_hash} />
          <input type="hidden" name="type" value={sp.type} />
          <input type="hidden" name="next" value={sp.next ?? "/app"} />
          <Pressable type="submit" className="min-h-11 rounded-[var(--r-md)] bg-accent px-4 font-medium text-accent-fg">
            {isReset ? "Continue" : "Confirm email"}
          </Pressable>
        </form>
      ) : (
        <p role="alert" className="text-danger">
          This link is incomplete. Please open the latest email from us, or <a href="/login" className="underline">sign in</a>.
        </p>
      )}
    </AuthShell>
  );
}
