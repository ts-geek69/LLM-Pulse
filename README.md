# LLM Pulse

Open-source, self-hosted **AI Usage Monitor & LLM Proxy Gateway** built with **Next.js 15**, **TypeScript**, **Drizzle ORM**, **shadcn/ui**, and **PostgreSQL**.

Point any chatbot, agent, or AI application to your deployed LLM Pulse URL using an issued **Virtual Key** (`sk-obs-...`) instead of exposing raw OpenAI or Anthropic API keys.

---

## Quick Start & How to Use It

### 1. Deploy & Run

#### Option A: Docker Compose (Recommended)

1. Copy `.env.example` to `.env` and set strong secrets:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL and LLM Pulse:
   ```bash
   docker compose up -d --build
   ```
3. Sync the database schema:
   ```bash
   npm run db:sync
   ```
4. Open `http://localhost:3000` and log in with `ADMIN_PASSWORD`.

#### Option B: Local Development

```bash
npm install
cp .env.example .env
# Update DATABASE_URL, ENCRYPTION_KEY, ADMIN_PASSWORD, SESSION_SECRET in .env
npm run db:sync
npm run dev
```

#### Environment Variables (`.env`)

| Variable | Description |
| :--- | :--- |
| `DATABASE_URL` | PostgreSQL connection string (e.g. `postgresql://postgres:postgres@localhost:5432/llm_pulse`) |
| `ENCRYPTION_KEY` | 64-character hex key (32 bytes) for AES-256-GCM provider key encryption |
| `ADMIN_PASSWORD` | Password for the admin web dashboard (`/login`) |
| `SESSION_SECRET` | Secret (32+ chars) used to sign admin session cookies |

Generate a 32-byte hex `ENCRYPTION_KEY`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

### 2. Connect Your App or Chatbot

1. In the dashboard, go to **API Keys** (`/keys`) and add your real OpenAI or Anthropic key in the **Provider Vault**.
2. Create a **Virtual Key** (`sk-obs-...`) linked to that vault key and a Project.
3. Point your app's `baseURL` and `apiKey` to LLM Pulse:

#### OpenAI SDK (`/v1/chat/completions`)

```ts
import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "http://localhost:3000/v1",
  apiKey: "sk-obs-YOUR_VIRTUAL_KEY",
});

const response = await client.chat.completions.create({
  model: "gpt-4o-mini",
  messages: [{ role: "user", content: "Hello!" }],
});
```

#### Native Anthropic SDK / Claude Code (`/v1/messages`)

```bash
export ANTHROPIC_BASE_URL="http://localhost:3000"
export ANTHROPIC_API_KEY="sk-obs-YOUR_VIRTUAL_KEY"
```

#### Bypass Response Cache Per Request

When caching is enabled on a virtual key, responses include `X-LLM-Pulse-Cache: HIT` or `MISS`. Pass this header to force a fresh upstream call:

```bash
curl "http://localhost:3000/v1/chat/completions" \
  -H "Authorization: Bearer sk-obs-YOUR_VIRTUAL_KEY" \
  -H "Content-Type: application/json" \
  -H "x-llm-pulse-no-cache: true" \
  -d '{"model":"gpt-4o-mini","messages":[{"role":"user","content":"Hello!"}]}'
```

#### Query Virtual Key Budget & Usage (`GET /v1/usage`)

```bash
curl "http://localhost:3000/v1/usage?range=30d" \
  -H "Authorization: Bearer sk-obs-YOUR_VIRTUAL_KEY"
```

---

## CLI & Maintenance

```bash
npm run db:sync     # Idempotently create/update tables and columns in PostgreSQL
npm run db:reset    # Truncate all tables (keeps schema)
npm run db:drop     # Drop all tables completely
npm run typecheck   # Run TypeScript compiler check
npm test            # Run Vitest unit & API integration tests
```

## Adding a New Provider

1. Create a new adapter implementing `ProviderAdapter` in `src/lib/providers/<provider>.ts`.
2. Register it in `ADAPTERS` and `resolveProviderAndModel` in `src/lib/providers/registry.ts`.

## Production Security

- Always generate unique `ENCRYPTION_KEY`, `SESSION_SECRET`, and `ADMIN_PASSWORD` values before deploying (production mode rejects placeholder secrets).
- Webhook URLs and custom provider Base URLs are validated against private/loopback/metadata IP ranges to prevent SSRF.
- Serve behind HTTPS (Nginx, Caddy, or a managed proxy) and never expose PostgreSQL port `5432` publicly.
- See [SECURITY.md](./SECURITY.md) for the full self-hosting security checklist.

---

## How This Helps

- **Never Expose Real API Keys in Apps**: Client apps only hold revocable `sk-obs-...` Virtual Keys, while your real OpenAI/Anthropic keys stay encrypted at rest (**AES-256-GCM**) in PostgreSQL.
- **Prevent Surprise AI Bills**: Enforce per-key USD **Budget Caps** with **Lifetime**, **Daily (00:00 UTC)**, or **Monthly (1st 00:00 UTC)** auto-resets, plus **RPM rate limits**, **Allowed Models**, and **Expiration Dates**.
- **Save Money with Response Caching**: Enable per-key **Response Cache TTL** (`5m`, `1h`, `24h`, `7d`) so repeated non-streaming prompts return instantly at `$0.00` cost.
- **Full Observability in PostgreSQL**: Log prompts, responses, input/output/total tokens, streaming **TTFT (`ttftMs`)**, latency, and calculated USD cost—exportable anytime to **CSV** or **JSONL**.
- **Real-Time Budget & Error Alerts**: Receive Slack, Discord, or custom webhook notifications at **80% budget**, **100% budget**, and **upstream 5xx errors**.

```mermaid
flowchart LR
    App["Chatbot / SDK / Claude Code<br/>(Bearer sk-obs-...)"] --> Gateway["LLM Pulse Gateway<br/>(/v1/chat/completions, /v1/messages)"]
    Gateway --> Auth["Key Auth + Guardrails<br/>(RPM, Models, Expiry, Daily/Monthly Budget)"]
    Auth --> Cache{"Response Cache<br/>(TTL > 0?)"}
    Cache -- "HIT ($0.00)" --> App
    Cache -- "MISS" --> Vault["AES-256-GCM Vault<br/>(Decrypt Provider Key)"]
    Vault --> Upstream["OpenAI / Anthropic / Custom Base URL"]
    Upstream --> Gateway
    Gateway --> DB[("PostgreSQL<br/>(request_logs, response_cache, virtual_keys)")]
    Gateway --> Alerts["Webhook Alerts<br/>(Slack / Discord / JSON)"]
```

---

## How It Looks

### 1. Overview Analytics (`/`)
Monitor real-time AI spend, input/output/total tokens, request volume, error counts, and average latency across all projects or filter by **Project** and **Time Range** (`24h`, `7d`, `30d`).

![Overview Dashboard](./public/screenshots/overview.png)

---

### 2. Provider Vault & Virtual Keys (`/keys`)
Store encrypted upstream keys, issue `sk-obs-...` virtual keys bound to a specific vault key, edit guardrails, rotate secrets in place, reveal/copy keys anytime, and copy integration snippets.

![API Keys & Vault](./public/screenshots/api-keys.png)

---

### 3. Request Logs, Inspector & Exports (`/logs`)
Search by prompt/response/model/error, filter by project/key/provider/status/range, toggle **Live Tail**, inspect TTFT and full payloads (with **Replay in Playground**), see `CACHE` hits, and export to **CSV** or **JSONL**.

![Request Logs](./public/screenshots/logs.png)

---

### 4. Projects & Billing Export (`/projects`)
Organize chatbots and apps into Projects, inspect per-project stats, and click **Export Billing CSV** for a per-project token and USD spend breakdown.

![Projects](./public/screenshots/projects.png)

---

### 5. Budget & Error Webhook Alerts (`/alerts`)
Configure SSRF-validated Slack, Discord, or custom JSON webhooks for `budget_80`, `budget_100`, and `upstream_error` events, with one-click **Send Test**.

![Budget & Error Alerts](./public/screenshots/alerts.png)

---

### 6. AI Playground (`/playground`)
Test your Virtual Keys, models, system prompts, and streaming responses directly from the browser.

![AI Playground](./public/screenshots/playground.png)

---

### 7. Model Pricing (`/pricing`)
Manage per-1M input/output token pricing in PostgreSQL for accurate USD cost calculation.

![Model Pricing](./public/screenshots/pricing.png)

---

### 8. Public Gateway Status Page (`/status`)
Shareable, unauthenticated status page reporting gateway availability, database connectivity, and recent uptime metrics.

![Public Status Page](./public/screenshots/status.png)

---

## License

MIT — see [LICENSE](./LICENSE).
