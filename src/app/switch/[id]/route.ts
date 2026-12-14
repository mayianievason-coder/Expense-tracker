import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { SIGN_IN_PATH } from "@/lib/dev-identity";
import { listWorkspaces, WORKSPACE_COOKIE } from "@/lib/workspace";

/** Switch the active workspace, then go to `?to=` (used by reminder links). */
export async function GET(request: NextRequest, { params }: RouteContext<"/switch/[id]">) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL(SIGN_IN_PATH, request.url));
  const to = request.nextUrl.searchParams.get("to") ?? "/dashboard";
  const target = /^\/(?![/\\])/.test(to) ? to : "/dashboard"; // same-site paths only
  const res = NextResponse.redirect(new URL(target, request.url));
  if ((await listWorkspaces(user.id)).some((w) => w.id === id && !w.archived_at)) {
    res.cookies.set(WORKSPACE_COOKIE, id, { path: "/", sameSite: "lax", httpOnly: true, maxAge: 60 * 60 * 24 * 365 });
  }
  return res;
}
