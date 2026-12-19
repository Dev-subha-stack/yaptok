import { NextResponse } from "next/server";
import { safeNext } from "@/lib/accounts/redirect";
import { getServerSessionUser } from "@/src/lib/auth-server.ts";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const user = await getServerSessionUser();

  if (!user) {
    return NextResponse.redirect(new URL("/login?error=google", origin));
  }

  const next = safeNext(searchParams.get("next"));
  return NextResponse.redirect(new URL(next, origin));
}
