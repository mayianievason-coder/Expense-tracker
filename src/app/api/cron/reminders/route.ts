import { timingSafeEqual } from "node:crypto";
import { generateReminders } from "@/lib/reminders";

/**
 * Scheduled reminder run. Call this daily (or hourly) from any scheduler:
 *
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://your-app/api/cron/reminders
 *
 * Reminders are also generated opportunistically while people use the app,
 * so this endpoint is what makes them timely when nobody is signed in.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const created = await generateReminders();
  return Response.json({ ok: true, created });
}
