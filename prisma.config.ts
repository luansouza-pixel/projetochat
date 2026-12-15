import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    // npx prisma db seed
    seed: "node prisma/seed.mjs",
  },
  engine: "classic",
  datasource: {
    url: env("DATABASE_URL"),
  },
});
