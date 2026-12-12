import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";
import { safeNext } from "@/lib/auth/redirect";
import { LoginForms } from "./LoginForms";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <AuthShell title="Sign in" turnstile>
      <LoginForms next={safeNext(sp.next)} siteKey={process.env.TURNSTILE_SITE_KEY} linkError={sp.error === "link"} />
      <p className="mt-6 text-muted">
        New to Mergeletter? <a href="/signup" className="text-accent underline">Create an account</a>
      </p>
    </AuthShell>
  );
}
