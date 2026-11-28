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

    // Unclear (timeout, network error, 5xx, or the 409/422 idempotency answers): we don't know
    // if Oncade made the invoice. Wait 2 seconds and try ONCE more, with the same Idempotency-Key
    // (create-<order id>) and the same body. If Oncade already made it, it returns that invoice
    // instead of making a second one, so the client never gets two invoices or two emails.
    // Only one retry: if Oncade is really down, more tries now won't help, and the webhook
    // (Phase 3) will tell us later if the invoice exists.
    if (result.kind === "unclear") {
      console.log(`[create] ${order.id} try 1: no clear answer (${result.reason}). Retrying in 2 seconds`);
      await sleep(RETRY_DELAY_MS);
      result = await createInvoice(invoice);
      if (result.kind === "unclear") {
        console.log(`[create] ${order.id} try 2: no clear answer (${result.reason})`);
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
      // `count` is how many rows changed: 0 means the order had already moved on, so we left it alone.
      console.log(
        updated.count === 1
          ? `[create] ${order.id}: sent (Oncade invoice ${result.data.oncadeInvoiceId})`
          : `[create] ${order.id}: Oncade said yes, but the order was no longer creating, so it was not changed`,
      );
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
      // "Waiting for Oncade". Phase 3's webhook will move it to "sent" if the invoice exists.
      await prisma.order.updateMany({
        where: { id: order.id, status: "creating" },
        data: { errorMessage: WAITING_NOTE },
      });
      console.log(`[create] ${order.id}: still no clear answer, waiting for Oncade (stays creating)`);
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
