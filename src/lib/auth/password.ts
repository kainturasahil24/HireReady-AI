import bcrypt from "bcryptjs";

/** bcrypt cost factor. Higher is slower to crack and slower to check. */
const BCRYPT_ROUNDS = 12;

/** bcrypt only uses the first 72 bytes of input. */
export const MAX_PASSWORD_LENGTH = 72;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  try {
    return await bcrypt.compare(password, passwordHash);
  } catch {
    return false;
  }
}

/**
 * A real bcrypt hash of a random value. Used to keep login timing similar
 * when the email does not exist, so attackers cannot enumerate accounts.
 */
const DUMMY_HASH =
  "$2b$12$L6uAVFkXi4l8wMCfYzJKPeAKBE6lS0/cIhPaSPWvkWBA5h1oexLim";

export async function burnPasswordCheck(password: string): Promise<void> {
  await verifyPassword(password, DUMMY_HASH);
}
