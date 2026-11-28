// Receives Oncade's webhooks: POST /webhooks/oncade. Like a WebhooksController in Rails.
// A webhook is Oncade calling US when something happens to an invoice (created, sent, paid, cancelled).
// It reaches this laptop through the tunnel container (cloudflared).
//
// For now it only checks and logs the message. Task 3.2 makes it update the order.
import type { Request, Response } from "express";
import { describeSignatureHeader, isValidSignature } from "../oncade/signature";

export function receive(req: Request, res: Response) {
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
    data?: { invoiceId?: unknown; status?: unknown };
  };
  console.log(
    `[webhook] received ${String(body.event)} (event ${String(body.id)}, ` +
      `attempt ${req.get("x-oncade-attempt") ?? "?"}, invoice ${String(body.data?.invoiceId)})`,
  );

  // 4. Reply 200 so Oncade stops resending. Oncade wants a 2xx within 5 seconds, or it tries again
  // at +60s and +120s.
  res.sendStatus(200);
}
