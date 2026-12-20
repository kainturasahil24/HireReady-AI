import { createServer } from "node:http";
import { mock } from "node:test";
import { pathToFileURL } from "node:url";
import path from "node:path";

import { AiError } from "../src/lib/ai/errors";
import { createInMemoryRateLimitStore, setRateLimitStore } from "../src/lib/server/rate-limit";
import {
  analysisAiFixture,
  improvementAiFixture,
  jobMatchAiFixture,
  roadmapAiFixture,
} from "./phase4-fixtures";

function resolveFileUrl(relativePath: string): string {
  return pathToFileURL(path.resolve(relativePath)).href;
}

setRateLimitStore(createInMemoryRateLimitStore());

const userId = process.env.TEST_USER_ID;
if (!userId) throw new Error("TEST_USER_ID is required.");

const user = {
  id: userId,
  email: process.env.TEST_USER_EMAIL || "ai-cross-process@example.com",
  name: process.env.TEST_USER_NAME || "AI Cross Process User",
  createdAt:
    process.env.TEST_USER_CREATED_AT || new Date().toISOString(),
};

mock.module(
  resolveFileUrl("src/lib/auth/session.ts"),
  {
    exports: {
      requireUser: async () => user,
      getCurrentUser: async () => user,
    },
  } as unknown as Parameters<typeof mock.module>[1],
);

mock.module(
  resolveFileUrl("src/lib/ai/gemini.ts"),
  {
    exports: {
      generateStructured: async (options: { system?: string; prompt?: string }) => {
        const delay = Number(process.env.TEST_GEMINI_DELAY_MS || "0");
        if (delay > 0) {
          await new Promise((resolve) => setTimeout(resolve, delay));
        }

        const system = String(options.system || "");
        const prompt = String(options.prompt || "");

        if (prompt.includes("FORCE_AI_ERROR")) {
          throw new AiError("AI_TIMEOUT", "timeout");
        }

        if (system.includes("resume analyst")) {
          return analysisAiFixture;
        }
        if (system.includes("expert resume writer")) {
          return improvementAiFixture;
        }
        if (system.includes("compare a resume with a job description")) {
          return jobMatchAiFixture;
        }
        if (system.includes("builds practical learning roadmaps")) {
          return roadmapAiFixture;
        }

        throw new Error("Unknown Gemini request in AI cross-process test server.");
      },
    },
  } as unknown as Parameters<typeof mock.module>[1],
);

const actualNextServer = await import("next/server");
mock.module(
  resolveFileUrl("node_modules/next/server.js"),
  {
    exports: {
      ...actualNextServer,
      connection: async () => {},
    },
  } as unknown as Parameters<typeof mock.module>[1],
);

const { POST: analyzePOST } = await import("../src/app/api/resume/analyze/route");
const { POST: improvePOST } = await import("../src/app/api/resume/improve/route");
const { POST: matchPOST } = await import("../src/app/api/jobs/match/route");
const { POST: roadmapPOST } = await import("../src/app/api/roadmap/generate/route");

async function readBody(req: import("node:http").IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function sendJson(
  res: import("node:http").ServerResponse,
  status: number,
  body: unknown,
): void {
  const text = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(text);
}

const port = Number(process.env.PORT || "0");
if (!Number.isInteger(port) || port <= 0) {
  throw new Error("PORT must be a positive integer.");
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;

    if (req.method === "GET" && pathname === "/health") {
      sendJson(res, 200, { ok: true });
      return;
    }

    const routeMap: Record<string, (request: Request) => Promise<Response>> = {
      "/api/resume/analyze": analyzePOST,
      "/api/resume/improve": improvePOST,
      "/api/jobs/match": matchPOST,
      "/api/roadmap/generate": roadmapPOST,
    };

    const handler = routeMap[pathname];
    if (!handler || req.method !== "POST") {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Not found." } });
      return;
    }

    const raw = await readBody(req);
    const request = new Request(`http://127.0.0.1:${port}${pathname}`, {
      method: "POST",
      headers: req.headers as HeadersInit,
      body: raw,
    });

    const response = await handler(request);
    const text = await response.text();
    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    res.end(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sendJson(res, 500, {
      ok: false,
      error: { code: "SERVER_ERROR", message },
    });
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`READY ${port}`);
});

process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});
process.on("SIGINT", () => {
  server.close(() => process.exit(0));
});
