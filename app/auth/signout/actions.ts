"use server";
// public: signing out is harmless for anyone; it only ever affects the caller's own session.

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";

/** LOG-06: revoke the refresh token server-side and clear cookies. `everywhere` signs out every device. */
export async function signOut(formData: FormData) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser(); // fine if signed out already
  const scope = formData.get("everywhere") === "on" ? "global" : "local";
  await supabase.auth.signOut({ scope });
  if (data.user) await audit(`auth.sign_out.${scope}`, { actorId: data.user.id });
  redirect("/login");
}
