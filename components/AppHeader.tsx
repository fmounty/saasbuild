import { signOut } from "@/app/auth/signout/actions";

/** Signed-in header shared by /app and /admin. */
export function AppHeader({ admin = false }: { admin?: boolean }) {
  return (
    <header className="border-b border-line px-6 py-3">
      <nav aria-label="Main" className="mx-auto flex max-w-5xl items-center justify-between gap-4">
        <a href={admin ? "/admin" : "/app"} className="font-semibold">Mergeletter{admin ? " admin" : ""}</a>
        <ul className="flex items-center gap-4">
          {admin && <li><a href="/app" className="underline">App</a></li>}
          <li><a href="/app/settings/security" className="underline">Security</a></li>
          <li>
            <form action={signOut}>
              <button type="submit" className="min-h-11 underline">Sign out</button>
            </form>
          </li>
        </ul>
      </nav>
    </header>
  );
}
