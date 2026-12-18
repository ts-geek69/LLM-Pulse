import { db } from "./index";
import { sql } from "drizzle-orm";

async function syncSchema() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      description text,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS provider_keys (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      provider text NOT NULL,
      label text NOT NULL,
      encrypted_key text NOT NULL,
      key_hint text NOT NULL,
      base_url text,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS virtual_keys (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      provider_key_id uuid REFERENCES provider_keys(id) ON DELETE SET NULL,
      name text NOT NULL,
      key_hash text NOT NULL UNIQUE,
      key_prefix text NOT NULL,
      encrypted_key text,
      is_active boolean NOT NULL DEFAULT true,
      log_prompts boolean NOT NULL DEFAULT true,
      budget_limit_usd numeric(12, 6),
      spent_usd numeric(12, 6) NOT NULL DEFAULT '0',
      budget_period text NOT NULL DEFAULT 'lifetime',
      budget_reset_at timestamptz,
      rate_limit_rpm integer,
      allowed_models jsonb,
      expires_at timestamptz,
      alert_80_sent_at timestamptz,
      alert_100_sent_at timestamptz,
      cache_ttl_seconds integer,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  // Idempotent column migrations for existing deployments
  await db.execute(sql`ALTER TABLE virtual_keys ADD COLUMN IF NOT EXISTS encrypted_key text`);
  await db.execute(sql`ALTER TABLE virtual_keys ADD COLUMN IF NOT EXISTS rate_limit_rpm integer`);
  await db.execute(sql`ALTER TABLE virtual_keys ADD COLUMN IF NOT EXISTS allowed_models jsonb`);
  await db.execute(sql`ALTER TABLE virtual_keys ADD COLUMN IF NOT EXISTS expires_at timestamptz`);
  await db.execute(sql`ALTER TABLE virtual_keys ADD COLUMN IF NOT EXISTS provider_key_id uuid REFERENCES provider_keys(id) ON DELETE SET NULL`);
  await db.execute(sql`ALTER TABLE virtual_keys ADD COLUMN IF NOT EXISTS alert_80_sent_at timestamptz`);
  await db.execute(sql`ALTER TABLE virtual_keys ADD COLUMN IF NOT EXISTS alert_100_sent_at timestamptz`);
  await db.execute(sql`ALTER TABLE virtual_keys ADD COLUMN IF NOT EXISTS cache_ttl_seconds integer`);
  await db.execute(sql`ALTER TABLE virtual_keys ADD COLUMN IF NOT EXISTS budget_period text NOT NULL DEFAULT 'lifetime'`);
  await db.execute(sql`ALTER TABLE virtual_keys ADD COLUMN IF NOT EXISTS budget_reset_at timestamptz`);
  await db.execute(sql`ALTER TABLE request_logs ADD COLUMN IF NOT EXISTS ttft_ms integer`);
  await db.execute(sql`ALTER TABLE request_logs ADD COLUMN IF NOT EXISTS cache_hit boolean NOT NULL DEFAULT false`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS model_pricing (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      provider text NOT NULL,
      model text NOT NULL,
      input_cost_per_1m numeric(12, 6) NOT NULL,
      output_cost_per_1m numeric(12, 6) NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS model_pricing_provider_model_idx
    ON model_pricing (provider, model)
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS request_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
      virtual_key_id uuid REFERENCES virtual_keys(id) ON DELETE SET NULL,
      provider text NOT NULL,
      model text NOT NULL,
      endpoint text NOT NULL,
      is_streaming boolean NOT NULL DEFAULT false,
      prompt_json jsonb,
      response_text text,
      input_tokens integer NOT NULL DEFAULT 0,
      output_tokens integer NOT NULL DEFAULT 0,
      total_tokens integer NOT NULL DEFAULT 0,
      cost_usd numeric(12, 8) NOT NULL DEFAULT '0',
      latency_ms integer NOT NULL DEFAULT 0,
      ttft_ms integer,
      cache_hit boolean NOT NULL DEFAULT false,
      status_code integer NOT NULL,
      error_message text,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS request_logs_created_at_idx ON request_logs (created_at)
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS request_logs_virtual_key_idx ON request_logs (virtual_key_id)
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS request_logs_provider_model_idx ON request_logs (provider, model)
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS alert_webhooks (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      url text NOT NULL,
      events jsonb NOT NULL,
      is_active boolean NOT NULL DEFAULT true,
      last_triggered_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS response_cache (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      cache_key text NOT NULL,
      provider text NOT NULL,
      model text NOT NULL,
      response_json jsonb NOT NULL,
      response_text text,
      input_tokens integer NOT NULL DEFAULT 0,
      output_tokens integer NOT NULL DEFAULT 0,
      hit_count integer NOT NULL DEFAULT 0,
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS response_cache_project_key_idx
    ON response_cache (project_id, cache_key)
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS response_cache_expires_at_idx
    ON response_cache (expires_at)
  `);

  console.log("Database schema synced successfully.");
}

syncSchema()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Database sync failed:", err);
    process.exit(1);
  });
