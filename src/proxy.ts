import { NextResponse, type NextRequest } from "next/server";
import {
  AUTH_PAGES,
  PROTECTED_PREFIXES,
  SESSION_COOKIE,
} from "@/lib/auth/constants";
import { verifySessionToken } from "@/lib/auth/token";

/**
 * Route guard. It checks the signed session cookie before a page renders:
 * - /dashboard/* needs a valid session, otherwise the user goes to /login
 * - /login and /signup send signed-in users to /dashboard
 *
 * API routes check the session again on the server and scope every query
 * by the signed-in user id.
 */
export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const needsAuth = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  const isAuthPage = AUTH_PAGES.includes(pathname);

  if (!needsAuth && !isAuthPage) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (needsAuth && !session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    const response = NextResponse.redirect(loginUrl);
    if (token) response.cookies.delete(SESSION_COOKIE);
    return response;
  }

  if (isAuthPage && session) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard", "/dashboard/:path*", "/login", "/signup", "/forgot-password"],
};
