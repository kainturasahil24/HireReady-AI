import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const extensions = [".ts", ".tsx", ".mts", ".js", ".mjs"];

function resolveCandidate(candidate) {
  for (const extension of extensions) {
    if (existsSync(candidate + extension)) {
      return candidate + extension;
    }
  }

  if (existsSync(candidate) && existsSync(path.join(candidate, "index.ts"))) {
    return path.join(candidate, "index.ts");
  }

  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const resolved = resolveCandidate(
      path.resolve(process.cwd(), "src", specifier.slice(2)),
    );
    if (resolved) {
      return { url: pathToFileURL(resolved).href, shortCircuit: true };
    }
  }

  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (err?.code !== "ERR_MODULE_NOT_FOUND") {
      throw err;
    }

    if (specifier.startsWith(".") || specifier.startsWith("/")) {
      const parentPath = context.parentURL
        ? fileURLToPath(context.parentURL)
        : process.cwd();
      const resolved = resolveCandidate(
        path.resolve(path.dirname(parentPath), specifier),
      );
      if (resolved) {
        return { url: pathToFileURL(resolved).href, shortCircuit: true };
      }
    }

    for (const extension of [".js", ".mjs"]) {
      try {
        return await nextResolve(specifier + extension, context);
      } catch {
        // Try the next extension.
      }
    }

    throw err;
  }
}
