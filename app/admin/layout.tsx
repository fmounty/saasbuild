import type { ReactNode } from "react";
import { AppHeader } from "@/components/AppHeader";
import { requirePageAdmin } from "@/lib/auth/page-guards";

/** SEC-31 defence in depth: the layout checks too, so no /admin chrome renders for non-admins. Pages still check. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requirePageAdmin("/admin");
  return (
    <>
      <AppHeader admin />
      {children}
    </>
  );
}
