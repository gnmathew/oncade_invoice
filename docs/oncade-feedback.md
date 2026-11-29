[Overview](../README.md) · [Development and AI](development.md) · **Feedback for Oncade**

# Feedback for Oncade

What I found while building this integration against Oncade's **test environment** (November 2026). Each item is tagged:

- **Broken:** doesn't work as documented.
- **Feels broken:** works, but gets in the way of a safe integration.
- **Confusing:** unclear, missing or contradicting docs.

Each item also says where it comes from: **seen** (we hit it while building) or **docs** (from reading the docs only, not tested).

**Summary:** nothing was **broken**. Create, cancel, idempotency and signed webhooks all worked as described. The friction was in testing payments, one webhook event that never arrived, and docs that contradict themselves.

---

## Feels broken

### 1. Payments can't be tested
*Seen.* In the test environment, the only way we found to make an invoice paid is the **"mark paid" toggle** in Oncade's dashboard. There's no test card or sandbox payment on the pay page.
- **Why it matters:** the real payment path can't be tested end to end: the client paying on Oncade's page, then `settlementMethod: "verified"`. Every "paid" in our tests was a manual one.
- **Suggestion:** a test payment method on the hosted pay page in the test environment, like Stripe's test cards.

## Confusing

### 2. `Platform.Invoice.Sent` never arrived
*Seen.* In our tests, creating an invoice with `status: "sent"` (create and email in one call) sent a `Platform.Invoice.Created` webhook, but **never** a `Platform.Invoice.Sent`, although the docs list it.
- **Suggestion:** document which events fire for a create with `status: "sent"`, and when `Sent` fires.

### 3. `metadata` or `externalMetadata`?
*Docs.* The invoices guide says `metadata` was renamed to `externalMetadata`, and that sending `metadata` returns a 400. But the API reference still lists `metadata`, for example on Create Recurring Invoice. The guide also says recurring invoices copy `externalMetadata`.
- **Suggestion:** update the API reference to `externalMetadata` everywhere.

### 4. Is the version header required?
*Docs.* The docs say `X-Oncade-API-Version` **must** be sent, and also that it **defaults to v1**. (We always send it, so we didn't test without it.)
- **Suggestion:** say clearly whether it's required, and what happens to integrations that leave it out when v2 arrives.
