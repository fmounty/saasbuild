import type { Metadata } from "next";
import Script from "next/script";
import { headers } from "next/headers";
import { SignUpForm } from "./SignUpForm";

export const metadata: Metadata = { title: "Create your account" };

export default async function SignUpPage() {
  const nonce = (await headers()).get("x-nonce") ?? undefined; // per-request CSP nonce (SEC-43)
  const siteKey = process.env.TURNSTILE_SITE_KEY;
  return (
    <main id="main" className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Create your account</h1>
      <p className="mt-2 mb-8 text-muted">AI-drafted release notes. You approve every word.</p>
      <SignUpForm turnstileSiteKey={siteKey} />
      <p className="mt-6 text-muted">
        Already have an account? <a href="/login" className="text-accent underline">Sign in</a>
      </p>
      {siteKey && (
        <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" nonce={nonce} />
      )}
    </main>
  );
}
