"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DEV_USERS, isDevIdentityEnabled, SIGN_IN_PATH } from "@/lib/dev-identity";
import { WORKSPACE_COOKIE } from "@/lib/workspace";
import { str } from "@/lib/actions";

/**
 * Dev identity only: sign in as a seeded test user. Real sign-in/sign-up
 * replaces this in Milestone 14.
 */
export async function actAs(formData: FormData) {
  if (!isDevIdentityEnabled()) throw new Error("Dev identity is disabled");
  const email = str(formData, "email");
  if (!DEV_USERS.some((u) => u.email === email)) throw new Error("Unknown dev user");
  const password = process.env.DEV_USER_PASSWORD;
  if (!password) throw new Error("DEV_USER_PASSWORD is not set");

  const supabase = await createClient();
  await supabase.auth.signOut();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect(`${SIGN_IN_PATH}?error=${encodeURIComponent(error.message)}`);
  (await cookies()).delete(WORKSPACE_COOKIE);
  const next = str(formData, "next");
  // Only same-site paths, so a crafted link can't bounce people elsewhere.
  // ("/\evil.com" is treated like "//evil.com" by browsers.)
  redirect(/^\/(?![/\\])/.test(next) ? next : "/dashboard");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  (await cookies()).delete(WORKSPACE_COOKIE);
  redirect(SIGN_IN_PATH);
}
