import {
  pgTable,
  uuid,
  text,
  boolean,
  numeric,
  integer,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const projects = pgTable("projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const providerKeys = pgTable("provider_keys", {
  id: uuid("id").defaultRandom().primaryKey(),
  provider: text("provider").notNull(), // 'openai' | 'anthropic' | future providers
  label: text("label").notNull(),
  encryptedKey: text("encrypted_key").notNull(),
  keyHint: text("key_hint").notNull(),
  baseUrl: text("base_url"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const virtualKeys = pgTable("virtual_keys", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .references(() => projects.id, { onDelete: "cascade" })
    .notNull(),
  providerKeyId: uuid("provider_key_id").references(() => providerKeys.id, {
    onDelete: "set null",
  }),
  name: text("name").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  keyPrefix: text("key_prefix").notNull(),
  encryptedKey: text("encrypted_key"),
  isActive: boolean("is_active").default(true).notNull(),
  logPrompts: boolean("log_prompts").default(true).notNull(),
  budgetLimitUsd: numeric("budget_limit_usd", { precision: 12, scale: 6 }),
  spentUsd: numeric("spent_usd", { precision: 12, scale: 6 }).default("0").notNull(),
  budgetPeriod: text("budget_period").default("lifetime").notNull(),
  budgetResetAt: timestamp("budget_reset_at", { withTimezone: true }),
  rateLimitRpm: integer("rate_limit_rpm"),
  allowedModels: jsonb("allowed_models").$type<string[] | null>(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  alert80SentAt: timestamp("alert_80_sent_at", { withTimezone: true }),
  alert100SentAt: timestamp("alert_100_sent_at", { withTimezone: true }),
  cacheTtlSeconds: integer("cache_ttl_seconds"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const alertWebhooks = pgTable("alert_webhooks", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  events: jsonb("events").$type<string[]>().notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  lastTriggeredAt: timestamp("last_triggered_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const modelPricing = pgTable(
  "model_pricing",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputCostPer1m: numeric("input_cost_per_1m", { precision: 12, scale: 6 }).notNull(),
    outputCostPer1m: numeric("output_cost_per_1m", { precision: 12, scale: 6 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("model_pricing_provider_model_idx").on(table.provider, table.model)]
);

export const requestLogs = pgTable(
  "request_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    virtualKeyId: uuid("virtual_key_id").references(() => virtualKeys.id, { onDelete: "set null" }),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    endpoint: text("endpoint").notNull(),
    isStreaming: boolean("is_streaming").default(false).notNull(),
    promptJson: jsonb("prompt_json"),
    responseText: text("response_text"),
    inputTokens: integer("input_tokens").default(0).notNull(),
    outputTokens: integer("output_tokens").default(0).notNull(),
    totalTokens: integer("total_tokens").default(0).notNull(),
    costUsd: numeric("cost_usd", { precision: 12, scale: 8 }).default("0").notNull(),
    latencyMs: integer("latency_ms").default(0).notNull(),
    ttftMs: integer("ttft_ms"),
    cacheHit: boolean("cache_hit").default(false).notNull(),
    statusCode: integer("status_code").notNull(),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("request_logs_created_at_idx").on(table.createdAt),
    index("request_logs_virtual_key_idx").on(table.virtualKeyId),
    index("request_logs_provider_model_idx").on(table.provider, table.model),
  ]
);

export const responseCache = pgTable(
  "response_cache",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .references(() => projects.id, { onDelete: "cascade" })
      .notNull(),
    cacheKey: text("cache_key").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    responseJson: jsonb("response_json").notNull(),
    responseText: text("response_text"),
    inputTokens: integer("input_tokens").default(0).notNull(),
    outputTokens: integer("output_tokens").default(0).notNull(),
    hitCount: integer("hit_count").default(0).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("response_cache_project_key_idx").on(table.projectId, table.cacheKey),
    index("response_cache_expires_at_idx").on(table.expiresAt),
  ]
);

export type Project = typeof projects.$inferSelect;
export type ProviderKey = typeof providerKeys.$inferSelect;
export type VirtualKey = typeof virtualKeys.$inferSelect;
export type ModelPricing = typeof modelPricing.$inferSelect;
export type RequestLog = typeof requestLogs.$inferSelect;
export type AlertWebhook = typeof alertWebhooks.$inferSelect;
export type ResponseCacheEntry = typeof responseCache.$inferSelect;
