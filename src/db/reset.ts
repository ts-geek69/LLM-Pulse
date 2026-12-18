import { db } from "./index";
import { sql } from "drizzle-orm";

const shouldDrop = process.argv.includes("--drop");

async function resetDatabase() {
  if (shouldDrop) {
    await db.execute(
      sql`DROP TABLE IF EXISTS request_logs, virtual_keys, provider_keys, projects, model_pricing CASCADE`
    );
    console.log("All database tables have been dropped.");
  } else {
    await db.execute(
      sql`TRUNCATE TABLE request_logs, virtual_keys, provider_keys, projects, model_pricing RESTART IDENTITY CASCADE`
    );
    console.log("All database tables have been cleared.");
  }
}

resetDatabase()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Database reset failed:", err);
    process.exit(1);
  });
