// =============================================
// ✅ Next.js Custom Production Server
// =============================================

import { createServer } from "http";
import { parse } from "url";
import next from "next";

// -----------------------------
// ⚙️ Configuration
// -----------------------------
const dev = process.env.NODE_ENV !== "production";
const hostname = "0.0.0.0";
const port = parseInt(process.env.PORT || "5003", 10);

// เริ่มต้น Next.js instance
const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

// -----------------------------
// 🚀 Start Server
// -----------------------------
app.prepare().then(() => {
  createServer(async (req, res) => {
    try {
      // ให้ Next.js จัดการ request/response และ routing ทั้งหมด
      const parsedUrl = parse(req.url, true);
      await handle(req, res, parsedUrl);
    } catch (err) {
      console.error("[Error] Error occurred handling", req.url, err);
      res.statusCode = 500;
      res.end("Internal Server Error");
    }
  })
    .once("error", (err) => {
      console.error("[Fatal Error]", err);
      process.exit(1);
    })
    .listen(port, hostname, () => {
      console.log("=============================================");
      console.log(`✅ Next.js Custom Server Started`);
      console.log(`🌐 URL: http://localhost:${port}`);
      console.log(`🔧 Mode: ${dev ? "Development" : "Production"}`);
      console.log("=============================================");
    });
});