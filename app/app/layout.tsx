import type { ReactNode } from "react";
import { signOut } from "@/app/auth/signout/actions";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b border-line px-6 py-3">
        <nav aria-label="Main" className="mx-auto flex max-w-5xl items-center justify-between gap-4">
          <a href="/app" className="font-semibold">Mergeletter</a>
          <ul className="flex items-center gap-4">
            <li><a href="/app/settings/security" className="underline">Security</a></li>
            <li>
              <form action={signOut}>
                <button type="submit" className="min-h-11 underline">Sign out</button>
              </form>
            </li>
          </ul>
        </nav>
      </header>
      {children}
    </>
  );
}
