// One-way snapshot into an empty Compose database. No dump file on disk.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { pipeline } from "node:stream/promises";
import { once } from "node:events";

const envPath = existsSync("backend/.env.local") ? "backend/.env.local" : "backend/.env";
const url = parseEnv(readFileSync(envPath, "utf8")).DATABASE_URL;
if (!url) throw Error("Cần đặt DATABASE_URL của PostgreSQL gốc trong backend/.env.local.");
const source = new URL(url);
if (!["127.0.0.1", "localhost", "[::1]"].includes(source.hostname))
  throw Error("Chỉ hỗ trợ PostgreSQL trên máy local.");
const target = ["compose", "exec", "-T", "postgres"];
const credentials = ["-U", "melobiz", "-d", "melobiz"];
const count = execFileSync("docker", [...target, "psql", ...credentials, "-XAt", "-c",
  "SELECT count(*) FROM pg_tables WHERE schemaname='public'"], {encoding:"utf8"}).trim();
if (count !== "0") throw Error("Database Docker đã có bảng. Dừng nhập để giữ nguyên dữ liệu.");
const dump = spawn("pg_dump", ["-Fc", "--exclude-table-data=public.auth_sessions"], {
  env: {...process.env, PGHOST:source.hostname, PGPORT:source.port || "5432",
    PGUSER:decodeURIComponent(source.username), PGPASSWORD:decodeURIComponent(source.password),
    PGDATABASE:decodeURIComponent(source.pathname.slice(1))},
  stdio: ["ignore","pipe","inherit"]
});
const restore = spawn("docker", [...target, "pg_restore", ...credentials, "--no-owner",
  "--no-privileges", "--single-transaction"], {stdio:["pipe","inherit","inherit"]});
const [from,to] = await Promise.all([once(dump,"close"),once(restore,"close"),pipeline(dump.stdout,restore.stdin)]);
if (from[0] !== 0 || to[0] !== 0) throw Error("Chuyển dữ liệu thất bại.");
console.log("Đã sao chép PostgreSQL. Phiên đăng nhập cũ không được chuyển.");
