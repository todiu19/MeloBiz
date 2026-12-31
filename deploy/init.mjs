import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const domain = process.argv[2]?.toLowerCase();
if (domain && !/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/.test(domain))
  throw Error("Nhập tên miền, ví dụ music.example.com");
const secret = () => randomBytes(32).toString("hex");
try {
  writeFileSync(new URL("../.env", import.meta.url), `# Docker only. Keep this file with your backups.
POSTGRES_PASSWORD=${secret()}
NEO4J_PASSWORD=${secret()}
JWT_SECRET=${secret()}
JWT_REFRESH_SECRET=${secret()}
SITE_ADDRESS=${domain || ":80"}
PUBLIC_URL=${domain ? "https://" + domain : "http://localhost:8080"}
BIND_IP=${domain ? "0.0.0.0" : "127.0.0.1"}
HTTP_PORT=${domain ? 80 : 8080}
HTTPS_PORT=${domain ? 443 : 8443}
SECURE_COOKIES=${Boolean(domain)}
`, { flag: "wx", mode: 0o600 });
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Giữ nguyên .env đã có.");
}
