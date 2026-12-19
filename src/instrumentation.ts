export async function register(): Promise<void> {
  if (process.env.NODE_ENV !== "production") return;
  if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== "nodejs") return;

  const { validateProductionEnv } = await import("@/lib/env");
  const result = validateProductionEnv();
  if (!result.ok) {
    throw new Error(
      `Invalid production environment: ${result.errors.join(" ")}`,
    );
  }
}