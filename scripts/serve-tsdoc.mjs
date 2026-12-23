import { createReadStream, existsSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";

const rootDir = path.resolve("docs/api");
const port = Number(process.env.TSDOC_PORT ?? 4174);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

if (!existsSync(path.join(rootDir, "index.html"))) {
  console.error("Missing docs/api/index.html. Run `npm run docs:tsdoc` first.");
  process.exit(1);
}

const server = http.createServer((req, res) => {
  const reqPath = (req.url ?? "/").split("?")[0];
  const relPath = decodeURIComponent(reqPath).replace(/^\/+/, "");
  let filePath = path.resolve(rootDir, relPath || "index.html");
  if (!filePath.startsWith(rootDir)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, "index.html");
  }
  if (!existsSync(filePath)) {
    res.writeHead(404).end("Not Found");
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream",
  });
  createReadStream(filePath).pipe(res);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`TSDoc server listening at http://127.0.0.1:${port}/`);
});
