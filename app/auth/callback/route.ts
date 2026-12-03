import { NextResponse } from "next/server";
import { safeNext } from "@/lib/accounts/redirect";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const next = safeNext(searchParams.get("next"));
  return NextResponse.redirect(`${origin}${next}`);
}
