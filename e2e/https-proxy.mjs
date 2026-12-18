import https from "node:https";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CERT_DIR = path.join(__dirname, "certs");

const TARGET_HOST = "127.0.0.1";
const TARGET_PORT = 3100;
const PROXY_HOST = "127.0.0.1";
const PROXY_PORT = 3101;

const key = fs.readFileSync(path.join(CERT_DIR, "key.pem"));
const cert = fs.readFileSync(path.join(CERT_DIR, "cert.pem"));

const server = https.createServer({ key, cert }, (req, res) => {
  const originalHost = req.headers.host || `${PROXY_HOST}:${PROXY_PORT}`;
  const options = {
    hostname: TARGET_HOST,
    port: TARGET_PORT,
    path: req.url,
    method: req.method,
    headers: {
      ...req.headers,
      host: `${TARGET_HOST}:${TARGET_PORT}`,
      "x-forwarded-host": originalHost,
      "x-forwarded-proto": "https",
    },
  };

  const proxyReq = http.request(options, (proxyRes) => {
    res.writeHead(proxyRes.statusCode, proxyRes.headers);
    proxyRes.pipe(res);
  });

  proxyReq.on("error", (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain" });
    }
    res.end("Bad Gateway");
  });

  req.pipe(proxyReq);

  req.on("aborted", () => {
    proxyReq.destroy();
  });

  res.on("close", () => {
    if (!proxyReq.destroyed) {
      proxyReq.destroy();
    }
  });
});

server.listen(PROXY_PORT, PROXY_HOST, () => {
  process.stdout.write(`HTTPS proxy listening on https://${PROXY_HOST}:${PROXY_PORT}\n`);
});

server.on("error", (err) => {
  process.stderr.write(`Proxy error: ${err.message}\n`);
  process.exit(1);
});

// Graceful shutdown
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}