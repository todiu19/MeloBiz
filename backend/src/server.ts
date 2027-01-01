import { ensureArtists } from "./services/catalog-access.js";
import { migrateLocalAudio } from "./services/migrate-local-audio.js";
import { mediaStorage } from "./services/r2.js";
import { app } from "./app.js";
import { config } from "./config/index.js";
import {
  query,
  checkDatabaseConnection,
  closeDatabase,
} from "./config/database.js";
import { seedDevelopmentData } from "./config/seed.js";
import { checkRedisConnection, closeRedis } from "./config/redis.js";

async function start() {
  if (!config.jwtSecret || config.jwtSecret.length < 32) {
    throw new Error("JWT_SECRET phải được cấu hình với ít nhất 32 ký tự.");
  }

  await checkDatabaseConnection();
  await checkRedisConnection();
  await seedDevelopmentData();
  await ensureArtists();

  const server = app.listen(config.port, () => {
    console.log(`MeloBiz API đang chạy tại http://localhost:${config.port}`);
    console.log("PostgreSQL đã kết nối.");
    console.log("Redis đã kết nối.");
  });

  if (mediaStorage === "r2" && process.env.R2_MIGRATE_LOCAL !== "false") {
    void migrateLocalAudio(query)
      .then((summary) => console.log("R2 migration", summary))
      .catch((error) =>
        console.error("R2 migration failed", error.code ?? error.name),
      );
  }

  async function shutdown(signal: string) {
    console.log(`Nhận ${signal}, đang dừng MeloBiz API...`);
    server.close(async () => {
      await Promise.all([closeDatabase(), closeRedis()]);
      process.exit(0);
    });
  }

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

start().catch((error: unknown) => {
  console.error("Không thể khởi động MeloBiz API:", error);
  process.exit(1);
});
