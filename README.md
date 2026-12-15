# ReachInbox — Full-Stack Email Job Scheduler

A production-oriented, full-stack email scheduling platform built with **React, TypeScript, Express.js, Prisma, PostgreSQL, Redis, BullMQ, Nodemailer (Ethereal SMTP), Google OAuth 2.0, Slack OAuth 2.0, Elasticsearch, and Bull Board**.

---

## Architecture Overview

```mermaid
flowchart LR
    UI["React + Vite Frontend"] -->|HTTP + Cookie Session| API["Express.js API Server"]
    API -->|Source of Truth| PG[("PostgreSQL + Prisma")]
    API -->|Delayed Jobs| Redis[("Redis + BullMQ")]
    API -->|Search Queries| ES[("Elasticsearch")]
    API -->|Queue Monitoring| BB["Bull Board (/admin/queues)"]

    Worker["BullMQ Email Worker"] -->|Consume Jobs| Redis
    Worker -->|Atomic Lua Rate Limit| Redis
    Worker -->|Claim & Update Status| PG
    Worker -->|Outbox Events| PG
    Worker -->|SMTP Delivery| Ethereal["Ethereal Email SMTP"]
    Worker -->|Rate-Limit Alert| Slack["Slack Web API"]

    Outbox["Outbox Relay"] -->|Reliable Indexing| ES
```

---

## Tech Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, React Router DOM, Axios, Lucide React, Papa Parse, React Hot Toast
- **Backend:** Node.js, TypeScript, Express.js, Prisma ORM, Zod, Helmet, Express Rate Limit
- **Queue & Rate Limiting:** BullMQ (delayed jobs), Redis (AOF persistence + atomic Lua scripts)
- **Database:** PostgreSQL 16
- **Search:** Elasticsearch 8 (backed by transactional `OutboxEvent` table)
- **Auth & Integrations:** Google OAuth 2.0 (HTTP-only JWT session cookie), Slack OAuth 2.0 (`@slack/web-api`), Nodemailer + Ethereal Email SMTP, Bull Board

---

## Folder Structure

```text
Outbox_Assignment/
├── backend/
│   ├── prisma/
│   │   └── schema.prisma
│   ├── src/
│   │   ├── config/          # env.ts, prisma.ts, redis.ts
│   │   ├── controllers/     # auth, email, sender, slack
│   │   ├── integrations/    # google, slack, smtp, elasticsearch
│   │   ├── middleware/      # auth, error, rateLimit
│   │   ├── queues/          # email.queue.ts, bullBoard.ts
│   │   ├── routes/          # Express route definitions
│   │   ├── services/        # email, rateLimit, outbox
│   │   ├── utils/           # encryption (AES-256-GCM), logger
│   │   ├── workers/         # email.worker.ts
│   │   ├── app.ts
│   │   └── server.ts
│   ├── tests/
│   │   └── scheduler.test.ts
│   ├── .env.example
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── common/      # StatusBadge.tsx
│   │   │   ├── layout/      # DashboardLayout.tsx
│   │   │   └── modals/      # ComposeEmailModal.tsx
│   │   ├── context/         # AuthContext.tsx
│   │   ├── pages/           # Login, Overview, Scheduled, Sent, Senders, Integrations, QueueMonitor
│   │   ├── services/        # api.ts
│   │   ├── types/           # index.ts
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── package.json
│   └── vite.config.ts
├── docker-compose.yml
├── .gitignore
└── README.md
```

---

## Prerequisites

- **Node.js** >= 20 (tested on v22.11.0)
- **npm** >= 10
- **Docker & Docker Compose** (for PostgreSQL, Redis, Elasticsearch)
- Google Cloud Console OAuth 2.0 credentials
- Slack App OAuth 2.0 credentials

---

## Infrastructure Setup (Docker)

Start PostgreSQL, Redis (with AOF persistence), and Elasticsearch using named persistent volumes:

```bash
docker-compose up -d
```

Check container health:

```bash
docker-compose ps
```

Stop infrastructure (volumes are preserved across restarts):

```bash
docker-compose down
```

---

## Installation & Startup

### 1. Backend Setup

```bash
cd backend
cp .env.example .env
# Edit .env with your Google OAuth, Slack OAuth, and secrets
npm install
npx prisma generate
npx prisma migrate dev --name init
```

Start the API server:

```bash
npm run dev
```

Start the BullMQ Worker (in a separate terminal):

```bash
npm run worker:dev
```

### 2. Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

Frontend runs at `http://localhost:5173` and proxies `/api` and `/admin/queues` to `http://localhost:5000`.

---

## OAuth & SMTP Setup Guides

### Google OAuth 2.0
1. Open [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services** → **Credentials**.
2. Create an **OAuth 2.0 Client ID** (Web application).
3. Add Authorized Redirect URI: `http://localhost:5000/api/auth/google/callback`.
4. Copy `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` into `backend/.env`.

### Slack OAuth 2.0
1. Open [Slack API Apps](https://api.slack.com/apps) → **Create New App**.
2. Under **OAuth & Permissions**, add Redirect URL: `http://localhost:5000/api/slack/callback`.
3. Add Bot Token Scopes: `chat:write`, `channels:read`, `groups:read`.
4. Copy `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` into `backend/.env`.
5. In the ReachInbox UI (**Integrations**), click **Connect Slack Workspace**, authorize, and select your target notification channel.

### Ethereal Email SMTP
- You can create an account at [ethereal.email](https://ethereal.email) and add it in the **Senders** page, **or** click **Auto-Create Ethereal Sender** in the UI to call `nodemailer.createTestAccount()` and provision a real Ethereal SMTP sender automatically.
- Sent emails log their Ethereal preview URL and store it in PostgreSQL (`etherealPreviewUrl`), clickable directly from the **Sent Emails** table.

---

## Environment Variables (`backend/.env.example`)

| Variable | Description |
| --- | --- |
| `PORT` | Backend HTTP port (`5000`) |
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | Redis connection settings |
| `FRONTEND_URL` | Frontend origin for CORS & OAuth redirects |
| `SESSION_SECRET` | Secret for signing HTTP-only JWT session cookies |
| `ENCRYPTION_KEY` | 64-char hex key (32 bytes) for AES-256-GCM encryption of SMTP & Slack secrets |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | Google OAuth 2.0 config |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_CALLBACK_URL` | Slack OAuth 2.0 config |
| `ELASTICSEARCH_URL` | Elasticsearch node URL (`http://localhost:9200`) |
| `WORKER_CONCURRENCY` | BullMQ worker concurrency (`5`) |
| `MIN_DELAY_MS` | Default minimum delay between emails per sender (`2000`) |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | Default hourly rate limit per sender (`100`) |

---

## API Documentation

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/auth/google` | Public | Redirects to Google OAuth consent screen |
| `GET` | `/api/auth/google/callback` | Public | Verifies state, creates/updates user, sets HTTP-only cookie |
| `GET` | `/api/auth/me` | Protected | Returns authenticated user profile |
| `POST` | `/api/auth/logout` | Public | Clears session cookie |
| `GET` | `/api/senders` | Protected | Lists user's senders with current-hour usage |
| `POST` | `/api/senders` | Protected | Adds a custom SMTP sender (password encrypted at rest) |
| `POST` | `/api/senders/ethereal` | Protected | Provisions a real Ethereal test account |
| `DELETE` | `/api/senders/:id` | Protected | Deletes a sender owned by the user |
| `POST` | `/api/emails/schedule` | Protected | Validates, deduplicates, stores in Postgres, enqueues BullMQ delayed jobs |
| `GET` | `/api/emails/scheduled` | Protected | Paginated list of `SCHEDULED`, `PROCESSING`, `RETRYING` emails |
| `GET` | `/api/emails/sent` | Protected | Paginated list of `SENT`, `FAILED`, `RETRYING`, `DELIVERY_UNKNOWN` emails |
| `GET` | `/api/emails/search?q=...` | Protected | Scoped Elasticsearch full-text search (with Postgres fallback) |
| `GET` | `/api/emails/stats` | Protected | Dashboard summary counts & recent activity |
| `GET` | `/api/emails/:id` | Protected | Single email details & send attempts |
| `GET` | `/api/campaigns` | Protected | Paginated list of user's campaigns |
| `GET` | `/api/slack/connect` | Protected | Generates Slack OAuth URL with Redis-backed CSRF state |
| `GET` | `/api/slack/callback` | Public | Exchanges code for bot token, encrypts & stores workspace |
| `GET` | `/api/slack/status` | Protected | Returns Slack connection status & available channels |
| `POST` | `/api/slack/channel` | Protected | Sets the Slack notification channel |
| `POST` | `/api/slack/disconnect` | Protected | Removes Slack connection |
| `GET` | `/api/queues/summary` | Protected | Returns BullMQ waiting/delayed/active/completed/failed counts |
| `GET` | `/admin/queues` | Protected | Bull Board queue monitoring dashboard |

---

## Key Architectural Decisions & Trade-offs

### 1. BullMQ Delayed Jobs & Restart Persistence
- No `cron` or in-memory timers are used. Every scheduled email creates a persistent delayed job in Redis (`jobId: email-${emailId}`) with `delay = max(0, scheduledAt - now)`.
- Redis runs with `--appendonly yes` and a named Docker volume (`redis_data`), so restarting the backend or worker preserves all future delayed jobs.

### 2. Atomic Redis Lua Rate Limiting & Minimum Delay
- `backend/src/services/rateLimit.service.ts` executes an atomic Lua script against Redis checking both `ratelimit:sender:{senderId}:hour:{hourBucket}` and `ratelimit:sender:{senderId}:last_send`.
- Multiple concurrent workers (`WORKER_CONCURRENCY=5`) cannot reserve the same slot. If the hourly limit or `MIN_DELAY_MS` is not met, the worker updates `Email.scheduledAt` in PostgreSQL and reschedules the job via `job.moveToDelayed(retryAtMs, token)` + `throw new DelayedError()`, preserving retry attempts.

### 3. Slack Notification Deduplication
- When a sender hits its hourly limit, workers race on `SET ratelimit:slack_notified:{senderId}:hour:{hourBucket} 1 EX 3600 NX`. Only the single winner sends the Slack alert for that sender and hour window.

### 4. Idempotency & SMTP Limitations
- SMTP does not guarantee universal exactly-once delivery. Each email has a unique `idempotencyKey` (`sha256(campaignId:recipient)`).
- Workers atomically claim emails in PostgreSQL (`updateMany` where `status IN ('SCHEDULED', 'RETRYING')`).
- If an ambiguous network/socket error occurs mid-SMTP transmission (`ETIMEDOUT`, `ESOCKET`, `ECONNRESET`), the email is marked `DELIVERY_UNKNOWN` and `EmailSendAttempt` is recorded as `AMBIGUOUS` rather than blindly resending.

### 5. Elasticsearch & Transactional Outbox
- PostgreSQL is the source of truth. Every email creation or status transition writes an `OutboxEvent` inside the same database transaction.
- `processPendingOutboxEvents` indexes documents into Elasticsearch (`reachinbox-emails`) with exponential backoff retries if Elasticsearch is temporarily unavailable.

---

## Running Tests

```bash
cd backend
npm test
```

The Vitest + Supertest suite (`backend/tests/scheduler.test.ts`) verifies:
- Unauthenticated rejection & Google session cookie auth
- Cross-user sender isolation
- Invalid email & past start time rejection
- Recipient deduplication & BullMQ delayed job creation
- Worker SMTP sending & `SENT` status updates
- Duplicate delivery protection (skipping already `SENT` emails)
- Rate-limit rescheduling & Slack notification deduplication
- Safe handling when Slack is disconnected
- User-scoped Elasticsearch search
