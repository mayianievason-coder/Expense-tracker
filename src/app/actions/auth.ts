"use server";

import { redirect } from "next/navigation";
import { get, newId, run } from "@/lib/db";
import { createSession, destroySession, hashPassword, verifyPassword } from "@/lib/auth";
import { str, type ActionState } from "@/lib/actions";

function safeNext(next: string): string {
  return next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

export async function signup(_: ActionState, formData: FormData): Promise<ActionState> {
  const name = str(formData, "name", 80);
  const email = str(formData, "email", 200).toLowerCase();
  const password = str(formData, "password", 200);
  const fieldErrors: Record<string, string> = {};
  if (name.length < 2) fieldErrors.name = "Enter your name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fieldErrors.email = "Enter a valid email address.";
  if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password))
    fieldErrors.password = "Use at least 8 characters, including a letter and a number.";
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  if (get("SELECT 1 FROM users WHERE email = ?", email)) {
    return { fieldErrors: { email: "An account with this email already exists. Try signing in." } };
  }
  const id = newId();
  run("INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)", id, name, email, hashPassword(password));
  await createSession(id);
  const next = str(formData, "next");
  redirect(next ? safeNext(next) : "/onboarding");
}

export async function login(_: ActionState, formData: FormData): Promise<ActionState> {
  const email = str(formData, "email", 200).toLowerCase();
  const password = str(formData, "password", 200);
  const user = get<{ id: string; password_hash: string }>("SELECT id, password_hash FROM users WHERE email = ?", email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return { error: "Incorrect email or password." };
  }
  await createSession(user.id);
  redirect(safeNext(str(formData, "next")));
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
