import Script from "next/script";
import { headers } from "next/headers";
import type { ReactNode } from "react";

/** Centered layout for auth screens; loads Turnstile with the request's CSP nonce when configured. */
export async function AuthShell({ title, intro, children, turnstile = false }: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  turnstile?: boolean;
}) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <main id="main" className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {intro && <div className="mt-2 mb-8 text-muted">{intro}</div>}
      {!intro && <div className="mb-8" />}
      {children}
      {turnstile && process.env.TURNSTILE_SITE_KEY && (
        <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" nonce={nonce} />
      )}
    </main>
  );
}
