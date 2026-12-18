# Security Policy

## Self-Hosting Security Checklist

When deploying **LLM Pulse** in production, always follow these practices:

1. **Generate Unique Secrets**:
   - `ENCRYPTION_KEY`: 32-byte random hex string (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
   - `SESSION_SECRET`: 32+ character random string (`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`).
   - `ADMIN_PASSWORD`: Strong, unique admin password.
   - The server refuses to start/authenticate in `production` mode if placeholder or missing secrets are detected.
2. **Use HTTPS in Production**:
   - Deploy behind a TLS-terminating reverse proxy (Nginx, Caddy, Traefik, or Cloudflare) so `Secure` cookies and `Authorization: Bearer` keys are encrypted in transit.
3. **Database Security**:
   - Never expose PostgreSQL port `5432` to the public internet; restrict it to localhost or your private Docker network.
4. **Prompt Logging Privacy**:
   - Toggle **Metadata Only** on virtual keys that handle sensitive user data or PII so prompts and responses are not persisted in `request_logs`.
5. **Back Up `ENCRYPTION_KEY` Safely**:
   - Provider keys and revealable virtual keys are encrypted with AES-256-GCM using `ENCRYPTION_KEY`. Keep a secure backup of this key—if lost, stored encrypted keys cannot be decrypted.

## Reporting a Vulnerability

If you discover a security vulnerability, please do **not** open a public issue with exploit details. Report it privately to the repository maintainers with steps to reproduce so it can be patched promptly.
