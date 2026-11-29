[Overview](../README.md) · [Development and AI](development.md) · **Feedback for Oncade**

# Feedback for Oncade

What I found while building this integration against Oncade's **test environment** (November 2026). Each item is tagged:

- **Broken:** doesn't work as documented.
- **Feels broken:** works, but gets in the way of a safe integration.
- **Confusing:** unclear, missing or contradicting docs.

Each item also says where it comes from: **seen** (we hit it while building) or **docs** (from reading the docs only, not tested).

**Summary:** nothing was **broken**. Create, cancel, idempotency and signed webhooks all worked as described. The friction was in testing payments, and in webhooks and docs that leave integrators guessing.

---

## Feels broken

### 1. Payments can't be tested
*Seen.* In the test environment, the only way we found to make an invoice paid is the **"mark paid" toggle** in Oncade's dashboard. There's no test card or sandbox payment on the pay page.
- **Why it matters:** the real payment path can't be tested end to end: the client paying on Oncade's page, then `settlementMethod: "verified"`. Every "paid" in our tests was a manual one.
- **Suggestion:** a test payment method on the hosted pay page in the test environment, like Stripe's test cards.

## Confusing

### 2. Webhooks aren't clearly "fat" or "thin"
*Seen.* A webhook carries **part** of the invoice, not the whole invoice and not just an ID. Compared with the create response (from real payloads):

| Data | Create response | Webhook |
|---|---|---|
| Invoice ID, number, status, total, currency, client name and email, `publicInvoiceId`, `externalMetadata` | ✅ | ✅ |
| **Pay link** (`links.invoice`) | ✅ | ❌ |
| Line items, subtotal, tax, balance due, fees (`paymentSummary`), payout details | ✅ | ❌ |

- **Why it matters:** an app that learns about an invoice from a webhook can't show its pay link, and the docs don't say whether integrators should rely on the payload or fetch the invoice. Stripe, for comparison, sends the full object, and documents its "thin" events separately.
- **Related, not documented:** the `Platform.Invoice.Created` webhook often arrives **before** the create API call returns. That's normal for webhooks, but combined with the missing pay link, it caused a bug in our first version (the order was marked sent without its pay link).
- **Suggestion:** document whether webhooks are fat or thin. Either send the full invoice (including `links.invoice`), or send a minimal payload and point to the endpoint to fetch it.

### 3. The same field has different names
*Seen.* The invoice ID is `_id` in the API response but `invoiceId` in webhooks. The response has `userId` where the webhook has `businessId`.
- **Suggestion:** use the same names everywhere, or document the mapping.

### 4. What does the webhook `timestamp` mean?
*Seen.* Every webhook body has a `timestamp`, and because the signature covers the whole raw body, that timestamp is signed. So it could be used to reject old or replayed messages. But the docs don't say:
- whether it's the **event time** or the **delivery time**. If it's the event time, Oncade's own retries (+60s, +120s) and manual resends from the portal would look old, and a strict age check would reject them;
- whether integrators **should** check it, and with what tolerance.
- **Suggestion:** document its meaning and a recommended tolerance (Stripe signs the delivery time and suggests 5 minutes).

### 5. `Platform.Invoice.Sent` never arrived
*Seen.* In our tests, creating an invoice with `status: "sent"` (create and email in one call) sent a `Platform.Invoice.Created` webhook, but **never** a `Platform.Invoice.Sent`, although the docs list it.
- **Suggestion:** document which events fire for a create with `status: "sent"`, and when `Sent` fires.

### 6. How to recover a lost create response
*Seen and docs.* If the create call times out, the invoice may or may not exist. The docs say to retry with the same `Idempotency-Key`, which works: the retry returns the invoice if it was created. But there's no guidance for what to do **after** the key expires (24 hours), or how to find an invoice by our own reference (e.g. `externalMetadata`).
- **Suggestion:** a short "handling lost responses" section, and a way to look an invoice up by `externalMetadata` or idempotency key.

### 7. Are failed responses stored for an idempotency key?
*Seen and docs.* The docs explain replays for the same key, but not whether a **failed** request's result is stored. In our test, a cancel refused with `400 Invalid business ID format` was **not** replayed: retrying with the same key succeeded once the business ID was fixed. It's still unknown for business refusals like "invoice already paid".
- **Suggestion:** state which results are stored for a key (only successes, or errors too).

### 8. `metadata` or `externalMetadata`?
*Docs.* The invoices guide says `metadata` was renamed to `externalMetadata`, and that sending `metadata` returns a 400. But the API reference still lists `metadata`, for example on Create Recurring Invoice. The guide also says recurring invoices copy `externalMetadata`.
- **Suggestion:** update the API reference to `externalMetadata` everywhere.

### 9. Is the version header required?
*Docs.* The docs say `X-Oncade-API-Version` **must** be sent, and also that it **defaults to v1**. (We always send it, so we didn't test without it.)
- **Suggestion:** say clearly whether it's required, and what happens to integrations that leave it out when v2 arrives.

### 10. Finding the platform's own business ID
*Seen, during an earlier prototype.* The developer portal's Grants tab doesn't show the platform's own business, so it wasn't obvious which ID to send in `X-Target-Business-Id`. It was found elsewhere in the Oncade platform.
- **Suggestion:** show the platform's own business ID in the developer portal, next to the API keys.

### 11. No test or "ping" webhook
*Docs.* The docs don't mention a test or "ping" event, so the only way we found to check the webhook URL and secret was to create a real invoice. (We didn't search the portal for one.)
- **Suggestion:** a "send test event" button in the portal's webhook settings.
