**Overview** · [Development and AI](docs/development.md) · [Feedback for Oncade](docs/oncade-feedback.md)

# Oncade Invoice POC

A small **TypeScript** app that integrates with the **Oncade Platform API** (test environment), end to end, including webhooks.

**Contents:** [What it is](#what-it-is) · [Architecture](#architecture) · [Build and run](#build-and-run) · [Scope](#scope)

---

## What it is

A web development business uses this app to bill its clients once a job is done:

1. **Create an order:** the owner fills in a form (client name, client email, job description, amount).
2. **Create & send the invoice:** in the background, the app asks Oncade to create the invoice **and email it** to the client in one call. The client gets a link to Oncade's payment page.
3. **Get paid:** the client pays on Oncade's page. Oncade tells the app through a **webhook**, and the order turns `paid`.
4. **Cancel:** a sent invoice can be cancelled from the app, so it can no longer be paid.

The order list **updates itself**, so status changes appear without reloading the page.

The focus is a **safe** integration. The app is designed so it never loses a real payment, never creates a duplicate invoice, and never moves an order backwards, even when Oncade's response is lost, times out, or arrives after its webhook.

## Architecture

```mermaid
flowchart LR
    you(["👤 Business owner<br/>web browser"])

    subgraph mac["💻 Your computer — Docker"]
        direction TB
        tunnel["📦 tunnel container<br/>cloudflared:<br/>public web address"]
        subgraph appbox["📦 app container"]
            direction LR
            express["Express + EJS<br/>pages, routes,<br/>webhook receiver"]
            prisma["Prisma<br/>reads and writes<br/>orders"]
            db[("SQLite file<br/>on a Docker volume")]
            express --> prisma --> db
        end
    end

    oncade["☁️ Oncade<br/>(test environment)"]
    client(["👤 Client<br/>(via email)"])

    you -->|"① create or cancel"| express
    express -->|"② API call over HTTPS"| oncade
    oncade -->|"③ email with pay link"| client
    client -->|"④ pays on Oncade's page"| oncade
    oncade -->|"⑤ webhook: created / paid / cancelled"| tunnel
    tunnel -->|"⑥ forwards it"| express
```

1. You open the app at `http://localhost:3000`, and create an order or cancel one.
2. The app calls Oncade's API, and saves the order in SQLite through Prisma.
3. Oncade emails the client a link to its payment page.
4. The client pays on Oncade's own page, so the app never sees payment details. In the **test environment**, as far as we know, an invoice can only become paid by marking it paid by hand in Oncade's dashboard.
5. Oncade sends a **webhook** to the tunnel's public address.
6. The tunnel forwards it to the app, which checks its signature and updates the order.

**Why a tunnel?** Oncade can't reach a laptop directly, so the tunnel gives the app a temporary public address. Only webhooks use it.

### Tech stack

| Part | Choice | Why |
|---|---|---|
| Web app | **Express + EJS** | Small and explicit. EJS templates work like Rails ERB: pages are built on the server |
| Database | **SQLite + Prisma** | One file, no extra container. Prisma gives a schema file, migrations and typed queries, like ActiveRecord |
| Language | **TypeScript** | Type-checked with `tsc`, run with `tsx` |
| Runtime | **Docker Compose** | Everything is installed and runs inside Docker |
| Webhooks | **cloudflared** tunnel | A free public address for a laptop, with no account needed |

### How an order moves

```mermaid
stateDiagram-v2
    [*] --> creating: form saved
    creating --> sent: Oncade said yes (create response or webhook)
    creating --> failed: Oncade clearly said no (4xx)
    sent --> paid: Paid webhook
    sent --> cancelled: Cancel button, or Cancelled webhook
    creating --> cancelled: Cancelled webhook
    creating --> paid: Paid webhook (create response lost)
    paid --> [*]
    cancelled --> [*]
    failed --> [*]
```

- **`paid`, `cancelled` and `failed` are final.** Repeated or late webhooks can't change them.
- **Unclear responses are never `failed`.** If Oncade's response is unclear (a timeout, a network error or a 5xx), the invoice may exist, so the order stays `creating`. The app waits 2 seconds and retries **once** with the same `Idempotency-Key` and body, so a retry can never create a second invoice. If it's still unclear, the order shows **"Failed – no answer from Oncade"** with a **Retry** button, available for 24 hours (as long as Oncade remembers the key). Oncade's webhook can still confirm the invoice later.
- **Webhooks are checked before they're trusted.** Each one is verified with an HMAC-SHA256 signature of the raw body. The change is saved **before** replying, so a failed save replies 500 and Oncade retries.

### Project structure

```
src/
  server.ts                     routes and middleware (like config/routes.rb)
  config.ts                     reads and checks settings from .env
  db.ts                         the shared Prisma client
  controllers/
    ordersController.ts         order list, new, create, retry, cancel
    webhooksController.ts       receives Oncade's webhooks
  services/
    createInvoice.ts            background create & send, with one retry
    applyWebhook.ts             applies a webhook to its order
  oncade/
    client.ts                   the Oncade API calls, headers and timeout
    signature.ts                webhook signature check
views/                          EJS pages (like app/views)
public/                         styles.css and orders.js (the polling script)
prisma/                         schema.prisma and migrations
```

## Build and run

Everything runs inside **Docker**. The only thing to install is [Docker Desktop](https://www.docker.com/products/docker-desktop/).

### What you need from Oncade
- A **test** API key (it starts with `oncade_platform_test_`). The app refuses to start with any other key. It needs the scopes `invoice:create` and `invoice:cancel`.
- Your **business ID** (shown in the Oncade platform).
- A **webhook secret**: in Oncade's developer portal → your platform → **Settings**, generate it (it's shown once). The app won't start without it.

### First time

```bash
git clone https://github.com/gnmathew/oncade_invoice.git
cd oncade_invoice
cp .env.example .env              # 1. fill in ONCADE_API_KEY, ONCADE_BUSINESS_ID, ONCADE_WEBHOOK_SECRET
docker compose up -d --build      # 2. build and start both containers (migrations run on start)
open http://localhost:3000        # 3. the order list
docker compose logs tunnel        # 4. find the https://….trycloudflare.com address
```

5. In Oncade's developer portal → your platform → **Settings**, set the webhook URL to `‹tunnel address›/webhooks/oncade`.

> [!NOTE]
> The tunnel's address changes every time the tunnel container restarts. Update the webhook URL in Oncade's portal after a restart.

### Try it

1. Click **New order**, fill in the form with **your own email**, and click **Create & Send**. The order shows "Waiting for Oncade", then `sent` with an **Open** link. The invoice email arrives.
2. In Oncade's dashboard, **mark the invoice paid**. Within a few seconds the order shows `paid`, without a reload.
3. Create another order and click **Cancel** → **OK**. It shows `cancelled`, and so does Oncade's dashboard.

### Every day

| Command | What it does |
|---|---|
| `docker compose up -d` | Start the app |
| `docker compose logs -f app` | Watch the app's logs (every Oncade call and webhook is logged) |
| `docker compose exec app npm run typecheck` | Type check |
| `docker compose exec app npx prisma migrate dev --name ‹name›` | Make and apply a migration after editing `prisma/schema.prisma` |
| `docker compose exec app npm install ‹library›` | Add a library (inside Docker) |
| `docker compose down` | Stop everything (the database is kept) |
| `docker compose down -v` | Stop and **delete the database** |

## Scope

### Oncade APIs used

Base URL `https://www.oncade.gg/api`. Every call sends `Authorization: Bearer <key>`, `X-Oncade-API-Version: v1` and `X-Target-Business-Id`.

| Oncade API | Method and path | Scope | Used for |
|---|---|---|---|
| **Create invoice** (with `status: "sent"`) | `POST /v1/platform/invoices` | `invoice:create` | Creates the invoice **and** emails it in one call. Sends `Idempotency-Key: create-<order id>` and `externalMetadata: { orderId }` |
| **Cancel invoice** | `POST /v1/platform/invoices/{id}/cancel` | `invoice:cancel` | Voids a sent invoice. Sends `Idempotency-Key: cancel-<order id>` |

### Webhooks received

`POST /webhooks/oncade`, verified with the `x-oncade-signature` header.

| Event | Effect on the order |
|---|---|
| `Platform.Invoice.Created`, `Platform.Invoice.Sent` | `creating` → `sent` (a fallback if the create response was lost or arrived later) |
| `Platform.Invoice.Paid` | → `paid`, with `settlementMethod` (`manual` in the test environment) |
| `Platform.Invoice.Cancelled` | → `cancelled` |
| anything else | logged only |

### Left out on purpose

- Other invoice APIs: **list**, get one, update, the separate send call, drafts and recurring invoices. The order list reads the app's own database.
- Other Oncade products: businesses, campaigns and payouts.
- User accounts and logins. Only the business owner uses the app.

### Known limitations

- **One invoice per order.** Deposits or re-sending a cancelled invoice would need an invoices table.
- **Background work isn't saved.** If the app restarts during the Oncade call, the order stays `creating`. A real app would use a job queue (like Sidekiq).
- **Missed webhooks need a manual resend** from Oncade's portal if the app is down for all 3 attempts.
- **Polling doesn't scale.** The list asks the server every 3 seconds while an order can still change. Fine for one user; a real app would push updates (WebSockets or Server-Sent Events).
- **No pay link** for an order confirmed only by a webhook, because webhooks don't include it. The client still gets it by email.
- **Real payments can't be tested.** In the test environment, an invoice is paid by marking it paid by hand.
