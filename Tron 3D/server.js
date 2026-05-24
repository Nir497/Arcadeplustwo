const fs = require("fs");
const http = require("http");
const path = require("path");

const rootDir = __dirname;
const port = Number(process.env.PORT || 8000);
const logFile = path.join(rootDir, "movementlogs.txt");

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".wav": "audio/wav"
};

function send(response, status, body, contentType = "text/plain; charset=utf-8") {
  response.writeHead(status, {
    "Content-Type": contentType,
    "Cache-Control": "no-store"
  });
  response.end(body);
}

function readRequestBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function staticPathFor(requestUrl) {
  const parsed = new URL(requestUrl, `http://localhost:${port}`);
  const requestedPath = parsed.pathname === "/" ? "/index.html" : decodeURIComponent(parsed.pathname);
  const resolvedPath = path.resolve(rootDir, `.${requestedPath}`);

  if (!resolvedPath.startsWith(rootDir)) {
    return null;
  }

  return resolvedPath;
}

const server = http.createServer(async (request, response) => {
  try {
    if (request.method === "POST" && request.url === "/__movement-log") {
      const line = await readRequestBody(request);
      fs.appendFileSync(logFile, line, "utf8");
      send(response, 204, "");
      return;
    }

    if (request.method === "POST" && request.url === "/__movement-log/clear") {
      fs.writeFileSync(logFile, "", "utf8");
      send(response, 204, "");
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      send(response, 405, "Method not allowed");
      return;
    }

    const filePath = staticPathFor(request.url);
    if (!filePath) {
      send(response, 403, "Forbidden");
      return;
    }

    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      send(response, 404, "Not found");
      return;
    }

    const contentType = mimeTypes[path.extname(filePath)] || "application/octet-stream";
    response.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store"
    });

    if (request.method === "HEAD") {
      response.end();
      return;
    }

    fs.createReadStream(filePath).pipe(response);
  } catch (error) {
    console.error(error);
    send(response, 500, "Internal server error");
  }
});

fs.closeSync(fs.openSync(logFile, "a"));

server.listen(port, () => {
  console.log(`Tron 3D dev server running at http://localhost:${port}/`);
  console.log(`Movement logs append to ${logFile}`);
});
