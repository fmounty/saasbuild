import type { Metadata } from "next";
import { connection } from "next/server";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

// Fonts: Geist (SIL OFL), self-hosted from the npm package. Never SF Pro (COMPLIANCE §7).

export const metadata: Metadata = {
  title: { default: "Mergeletter", template: "%s · Mergeletter" },
  description: "Turn merged pull requests into release notes your customers will read. You approve every word.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection(); // per-request rendering so every script gets the CSP nonce (SEC-43)
  return (
    <html lang="en-GB" className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <a href="#main" className="skip-link">
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
