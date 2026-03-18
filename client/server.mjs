import { createServer } from "http";
import { readFileSync, existsSync } from "fs";
import { join, extname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = join(__filename, "..");

const DIST_DIR = join(__dirname, "out");
const port = parseInt(process.env.PORT || "5003", 10);

const MIME_TYPES = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

createServer((req, res) => {
  try {
    let urlPath = req.url === "/" ? "/index.html" : req.url;
    urlPath = urlPath.split("?")[0]; // ตัด query string ออก
    let filePath = join(DIST_DIR, urlPath);

    // ลองเติม .html
    if (!extname(filePath) && existsSync(`${filePath}.html`)) {
      filePath = `${filePath}.html`;
    }

    if (existsSync(filePath) && extname(filePath)) {
      const ext = extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";
      res.writeHead(200, { "Content-Type": contentType });
      res.end(readFileSync(filePath));
    } else {
      // Fallback: ส่ง <page>.html หรือ index.html
      const page = urlPath.replace(/^\//, "");
      const pagePath = join(DIST_DIR, `${page}.html`);
      const indexPath = join(DIST_DIR, "index.html");

      if (existsSync(pagePath)) {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(readFileSync(pagePath));
      } else if (existsSync(indexPath)) {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(readFileSync(indexPath));
      } else {
        res.writeHead(404);
        res.end("Not Found");
      }
    }
  } catch (err) {
    res.writeHead(500);
    res.end("Internal Server Error");
  }
}).listen(port, "0.0.0.0", () => {
  console.log(`✅ Next.js Static Server Started on port ${port}`);
});