import { NextResponse } from "next/server";

export async function proxy() {
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/health|api/version|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
