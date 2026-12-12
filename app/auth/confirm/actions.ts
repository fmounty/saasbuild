"use server";
// public: completes an emailed link (sign-up confirmation, password reset). The one-time token is the credential.

import { redirect } from "next/navigation";
import { z } from "zod";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createAuthClient } from "@/lib/supabase/server";
import { limit } from "@/lib/security/ratelimit";
import { clientIp, forwardedIp } from "@/lib/security/request-context";
import { safeNext } from "@/lib/auth/redirect";
import { audit } from "@/lib/audit";

const TYPES = ["email", "signup", "recovery", "email_change", "invite"] as const;
const Input = z.object({
  token_hash: z.string().min(10).max(256).regex(/^[A-Za-z0-9_-]+$/),
  type: z.enum(TYPES),
  next: z.string().optional(),
});

/** LOG-41: verified by our server (works when the link is opened on a different device), single use, then redirected so the token leaves the URL. */
export async function confirmEmailLink(formData: FormData) {
  const parsed = Input.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect("/login?error=link");

  const ip = await clientIp();
  if (!(await limit("confirm:ip", ip)).success) redirect("/login?error=link");

  const auth = await createAuthClient(await forwardedIp(ip));
  const { data, error } = await auth.verifyOtp({
    token_hash: parsed.data.token_hash,
    type: parsed.data.type as EmailOtpType,
  });
  if (error || !data.user) redirect("/login?error=link");

  await audit(`auth.link.${parsed.data.type}`, { actorId: data.user.id });
  if (parsed.data.type === "recovery") redirect("/reset/update");
  redirect(safeNext(parsed.data.next));
}
