// Receives Oncade's webhooks: POST /webhooks/oncade. Like a WebhooksController in Rails.
// A webhook is Oncade calling US when something happens to an invoice (created, sent, paid, cancelled).
// It reaches this laptop through the tunnel container (cloudflared).
//
// It checks the message, then updates the order it's about (src/services/applyWebhook.ts).
import type { Request, Response } from "express";
import { describeSignatureHeader, isValidSignature } from "../oncade/signature";
import { applyWebhook } from "../services/applyWebhook";

export async function receive(req: Request, res: Response) {
  // The raw body as bytes (a Buffer), thanks to express.raw() on this route in src/server.ts.
  // If the request wasn't JSON, express.raw() leaves it empty, so use zero bytes (the check fails).
  const rawBody: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const signature = req.get("x-oncade-signature");

  // 1. Is it really from Oncade? If not: 401 "unauthorized", and change nothing.
  if (!isValidSignature(rawBody, signature)) {
    console.warn(`[webhook] rejected: bad signature (header: ${describeSignatureHeader(signature)})`);
    res.sendStatus(401);
    return;
  }

  // 2. Is the body readable JSON? If not: 400 "bad request".
  let message: unknown;
  try {
    message = JSON.parse(rawBody.toString("utf8"));
  } catch {
    console.warn("[webhook] rejected: body is not valid JSON");
    res.sendStatus(400);
    return;
  }

  // 3. Log it. Oncade's message looks like { id: "evt_…", event: "Platform.Invoice.Paid", data: {…} }.
  // Only a few fields are logged: the whole body holds the client's email.
  const body = (typeof message === "object" && message !== null ? message : {}) as {
    id?: unknown;
    event?: unknown;
    data?: unknown;
  };
  const event = String(body.event);
  const data = (typeof body.data === "object" && body.data !== null ? body.data : {}) as Record<string, unknown>;
  console.log(
    `[webhook] received ${event} (event ${String(body.id)}, ` +
      `attempt ${req.get("x-oncade-attempt") ?? "?"}, invoice ${String(data.invoiceId)})`,
  );
  // The NAMES of the fields Oncade sent (not their values), to check the real payload against the
  // docs, e.g. whether it includes a pay link.
  console.log(`[webhook] data fields: ${Object.keys(data).join(", ")}`);

  // 4. Update the order, and save BEFORE replying.
  try {
    const result = await applyWebhook(event, data);
    console.log(`[webhook] ${result}`);
  } catch (err) {
    // The save failed (e.g. the database). Reply 500, so Oncade tries again at +60s and +120s.
    // If we replied 200 first and the save then failed, Oncade would never resend it.
    console.error("[webhook] could not apply it, replying 500 so Oncade retries", err);
    res.sendStatus(500);
    return;
  }

  // 5. Reply 200 so Oncade stops resending. Oncade wants a 2xx within 5 seconds.
  res.sendStatus(200);
}
