import type { NextConfig } from "next";
import path from "path";
import fs from "fs";

// อ่าน config.json จาก root ของโปรเจกต์ (ระดับเดียวกับ client/)
const configPath = path.join(__dirname, "..", "config.json");
const appConfig = JSON.parse(fs.readFileSync(configPath, "utf-8"));

const nextConfig: NextConfig = {
  output: "export",

  // Expose ค่า config ให้ทุก component ใช้งานผ่าน process.env
  env: {
    JWT_SECRET: appConfig.jwt.secret,
  },
};

export default nextConfig;