# Oncade Invoice POC

A small TypeScript app that creates, lists and cancels invoices through the Oncade Platform API
(test environment), and updates them from Oncade's webhooks.

## How to run

Everything runs inside Docker. Nothing else needs to be installed on your computer.

**First time**
```bash
git clone https://github.com/gnmathew/oncade_invoice.git
cd oncade_invoice
cp .env.example .env              # then fill in the three values
docker compose up -d --build      # build and start both containers
docker compose logs tunnel        # find the https://….trycloudflare.com address
                                  # set ‹address›/webhooks/oncade as the webhook URL in Oncade's portal
open http://localhost:3000
```

**Every day**

| Command | What it does |
|---|---|
| `docker compose up -d` | Start the app |
| `docker compose logs -f app` | Watch the app's logs |
| `docker compose exec app npm run typecheck` | Type check |
| `docker compose exec app npx prisma migrate dev --name ‹name›` | Make and apply a migration after editing `prisma/schema.prisma` |
| `docker compose exec app npm install ‹library›` | Add a library (inside Docker) |
| `docker compose down` | Stop everything (the database is kept) |
| `docker compose down -v` | Stop and **delete the database** |

The tunnel's address changes every time the tunnel container restarts, so the webhook URL in Oncade's
portal must be updated after a restart.
