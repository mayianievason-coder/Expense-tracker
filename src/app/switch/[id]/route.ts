import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { listWorkspaces, WORKSPACE_COOKIE } from "@/lib/workspace";

/** Switch the active workspace, then go to `?to=` (used by reminder links). */
export async function GET(request: NextRequest, { params }: RouteContext<"/switch/[id]">) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  const to = request.nextUrl.searchParams.get("to") ?? "/dashboard";
  const target = to.startsWith("/") && !to.startsWith("//") ? to : "/dashboard";
  const res = NextResponse.redirect(new URL(target, request.url));
  if (listWorkspaces(user.id).some((w) => w.id === id)) {
    res.cookies.set(WORKSPACE_COOKIE, id, { path: "/", sameSite: "lax", httpOnly: true, maxAge: 60 * 60 * 24 * 365 });
  }
  return res;
}
