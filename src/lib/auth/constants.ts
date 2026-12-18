/** Cookie and token settings shared by the app, the API and the proxy. */

export const SESSION_COOKIE = "hireready_session";

/** Session lifetime in seconds (7 days). */
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

/** Routes that an unauthenticated visitor may not open. */
export const PROTECTED_PREFIXES = ["/dashboard"];

/** Pages that a signed-in user does not need to see. */
export const AUTH_PAGES = ["/login", "/signup", "/forgot-password"];
