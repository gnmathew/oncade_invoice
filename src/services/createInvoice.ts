// Creates and sends an order's invoice at Oncade, in the background (design doc §6.1).
// ordersController.create starts it WITHOUT waiting, so you're redirected to the list right away.
// In Rails this would be a background job (e.g. Sidekiq). Here it simply keeps running inside the
// app after the response is sent. If the app restarts mid-call, the work is lost (a known limitation).
import { prisma } from "../db";
import { createInvoice } from "../oncade/client";

export async function createInvoiceInBackground(orderId: string): Promise<void> {
  // Everything is inside try/catch: an error that escapes a background task would crash the whole
  // app (Node stops on an unhandled error), and there's no request left to show an error page to.
  try {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) {
      console.error(`[create] ${orderId}: order not found`);
      return;
    }

    const result = await createInvoice({
      orderId: order.id,
      clientName: order.clientName,
      clientEmail: order.clientEmail,
      description: order.description,
      amount: order.amount.toNumber(), // Oncade wants dollars as a number, e.g. 99.5
      date: order.createdAt,
    });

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
      // Unclear: the invoice may exist, so the order stays "creating" (never "failed").
      // Task 2.3 adds one retry; Phase 3's webhook will confirm the invoice if it exists.
      console.log(`[create] ${order.id}: no clear answer, stays creating (${result.reason})`);
    }
  } catch (err) {
    // e.g. the database failed. The order stays "creating"; the details go to the logs.
    console.error(`[create] ${orderId}: unexpected error`, err);
  }
}
