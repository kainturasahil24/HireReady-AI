export type AuthErrorCode =
  | "UNAUTHENTICATED"
  | "AUTH_NOT_CONFIGURED"
  | "SESSION_UNAVAILABLE";

/** Error for missing or invalid sessions. Mapped to 401/503 in the API layer. */
export class AuthError extends Error {
  readonly code: AuthErrorCode;

  constructor(code: AuthErrorCode, message: string) {
    super(message);
    this.name = "AuthError";
    this.code = code;
  }
}
