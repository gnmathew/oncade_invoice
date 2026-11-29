// Creates and sends an order's invoice at Oncade, in the background (design doc §6.1).
// ordersController.create starts it WITHOUT waiting, so you're redirected to the list right away.
// In Rails this would be a background job (e.g. Sidekiq). Here it simply keeps running inside the
// app after the response is sent. If the app restarts mid-call, the work is lost (a known limitation).
import { prisma } from "../db";
import { createInvoice, type InvoiceRequest } from "../oncade/client";

// How long to wait before the one retry. A short pause gives a busy Oncade a moment to recover.
const RETRY_DELAY_MS = 2_000;

// The note saved in error_message while we wait. The list shows "Waiting for Oncade" for an order
// that is `creating` AND has an error_message (decided in issue #17: no new column needed).
const WAITING_NOTE = "No clear answer from Oncade yet";

export async function createInvoiceInBackground(orderId: string): Promise<void> {
  // Everything is inside try/catch: an error that escapes a background task would crash the whole
  // app (Node stops on an unhandled error), and there's no request left to show an error page to.
  try {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) {
      console.error(`[create] ${orderId}: order not found`);
      return;
    }

    // Built once and reused for the retry, so both tries send exactly the same body.
    // (Oncade refuses a reused Idempotency-Key with a different body.)
    const invoice: InvoiceRequest = {
      orderId: order.id,
      clientName: order.clientName,
      clientEmail: order.clientEmail,
      description: order.description,
      amount: order.amount.toNumber(), // Oncade wants dollars as a number, e.g. 99.5
      date: order.createdAt,
    };

    // Try 1.
    let result = await createInvoice(invoice);

    // Unclear (timeout, network error, 5xx, or the 409/422 idempotency responses): we don't know
    // if Oncade made the invoice. Wait 2 seconds and try ONCE more, with the same Idempotency-Key
    // (create-<order id>) and the same body. If Oncade already made it, it returns that invoice
    // instead of making a second one, so the client never gets two invoices or two emails.
    // Only one retry: if Oncade is really down, more tries now won't help. After that, the
    // Retry button (same key and body) is the way to try again.
    if (result.kind === "unclear") {
      console.log(`[create] ${order.id} try 1: no clear response (${result.reason}). Retrying in 2 seconds`);
      await sleep(RETRY_DELAY_MS);
      result = await createInvoice(invoice);
      if (result.kind === "unclear") {
        console.log(`[create] ${order.id} try 2: no clear response (${result.reason})`);
      }
    }

    // Each update below only changes the order while it's still "creating" (`updateMany` with a
    // status condition, like Order.where(id:, status: "creating").update_all(...) in Rails).
    // That way we never move an order backwards, e.g. if a webhook already updated it (rule 3).
    if (result.kind === "success") {
      const updated = await prisma.order.updateMany({
        where: { id: order.id, status: "creating" },
        data: {
          status: "sent",
          oncadeInvoiceId: result.data.oncadeInvoiceId,
          payLink: result.data.payLink,
          errorMessage: null, // clear any old note
        },
      });
      // `count` is how many rows changed: 1 means the order was still creating and is now sent.
      if (updated.count === 1) {
        console.log(`[create] ${order.id}: sent (Oncade invoice ${result.data.oncadeInvoiceId})`);
      } else {
        // 0: the order had already moved on. That happens if a Paid or Cancelled webhook got here
        // before this response (webhooks can arrive while our create call is still waiting).
        // Webhooks don't carry the pay link, and this response does.
        // So fill in only the missing details, and leave the status alone (never backwards).
        // The `where` only matches if the pay link is still empty and the invoice ID is empty or
        // the same one, so we never overwrite details that came from somewhere else.
        const filled = await prisma.order.updateMany({
          where: {
            id: order.id,
            payLink: null,
            OR: [{ oncadeInvoiceId: null }, { oncadeInvoiceId: result.data.oncadeInvoiceId }],
          },
          data: { oncadeInvoiceId: result.data.oncadeInvoiceId, payLink: result.data.payLink },
        });
        console.log(
          filled.count === 1
            ? `[create] ${order.id}: already moved on (e.g. by a webhook); filled in the invoice ID and pay link`
            : `[create] ${order.id}: already moved on and already has its details, nothing changed`,
        );
      }
    } else if (result.kind === "refused") {
      // Oncade clearly said no, so no invoice exists and nothing can be paid. Safe to mark failed.
      const updated = await prisma.order.updateMany({
        where: { id: order.id, status: "creating" },
        data: { status: "failed", errorMessage: result.message },
      });
      console.log(
        updated.count === 1
          ? `[create] ${order.id}: failed (HTTP ${result.status}: ${result.message})`
          : `[create] ${order.id}: Oncade said no, but the order was no longer creating, so it was not changed`,
      );
    } else {
      // Still unclear after the retry. The invoice may exist and the client may already be able to
      // pay it, so the order is NEVER marked failed (a failed order is final, so a later payment
      // would be ignored: rule 3). It stays "creating" with the waiting note, and the list shows
      // "Failed – no answer from Oncade" with a Retry button. A retry with the same key returns the
      // invoice if it exists (with its pay link). A Paid or Cancelled webhook can also move it forward.
      await prisma.order.updateMany({
        where: { id: order.id, status: "creating" },
        data: { errorMessage: WAITING_NOTE },
      });
      console.log(`[create] ${order.id}: still no clear response, waiting for Oncade (stays creating)`);
    }
  } catch (err) {
    // e.g. the database failed. The order stays "creating"; the details go to the logs.
    console.error(`[create] ${orderId}: unexpected error`, err);
  }
}

// Waits for the given time. Like `sleep(2)` in Ruby, but it doesn't block the rest of the app.
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
