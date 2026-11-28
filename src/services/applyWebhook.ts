// Applies one verified Oncade webhook to the order it's about (design doc §6.2).
// Called by src/controllers/webhooksController.ts AFTER the signature and JSON checks.
// It returns a short description for the logs. If the database fails, it throws, and the controller
// replies 500 so Oncade sends the webhook again later.
import { prisma } from "../db";

// Statuses that never change again (rule 3: never move backwards). A webhook for an order in one of
// these is a repeat or arrived late, so it's ignored. That's what makes duplicates harmless.
const FINAL_STATUSES = ["paid", "cancelled", "failed"];

// The parts of Oncade's message we use: { event: "Platform.Invoice.Paid", data: { invoiceId, ... } }.
type WebhookData = {
  invoiceId?: unknown;
  settlementMethod?: unknown;
  externalMetadata?: { orderId?: unknown };
};

export async function applyWebhook(event: string, data: WebhookData): Promise<string> {
  const invoiceId = typeof data.invoiceId === "string" ? data.invoiceId : null;
  const orderId = typeof data.externalMetadata?.orderId === "string" ? data.externalMetadata.orderId : null;

  // 1. Find the order. First by the order ID we sent in externalMetadata when creating the invoice.
  //    If that's missing, by Oncade's invoice ID. Like Order.find_by(id:) || Order.find_by(oncade_invoice_id:).
  let order = orderId ? await prisma.order.findUnique({ where: { id: orderId } }) : null;
  if (!order && invoiceId) {
    order = await prisma.order.findUnique({ where: { oncadeInvoiceId: invoiceId } });
  }
  if (!order) {
    // Not ours (e.g. an invoice made in Oncade's dashboard). A retry wouldn't help, so the
    // controller still replies 200.
    return `no matching order (orderId ${orderId}, invoice ${invoiceId}), ignored`;
  }

  // 2. Already final? Then this is a repeat or a late message: change nothing.
  if (FINAL_STATUSES.includes(order.status)) {
    return `order ${order.id} is already ${order.status}, ignored`;
  }

  // Keep the invoice ID we have, or take it from the webhook if our create call never got its response.
  const oncadeInvoiceId = order.oncadeInvoiceId ?? invoiceId;

  // 3. Apply the event. Each update repeats the allowed current statuses in its `where`
  //    (like Order.where(id:, status: [...]).update_all(...) in Rails), so if the create call or another
  //    webhook changed the order a moment ago, we never overwrite it with an older step.
  switch (event) {
    // Either of these proves Oncade has the invoice. So an order still "creating" (its create response was
    // lost, or it shows "Failed – no answer from Oncade") can move to "sent". The note is cleared.
    // (Oncade's docs also list Platform.Invoice.Updated. It's left out on purpose: we haven't seen it,
    // so it falls under "any other event" below and changes nothing.)
    case "Platform.Invoice.Created":
    case "Platform.Invoice.Sent": {
      if (order.status !== "creating") {
        return `order ${order.id} is already ${order.status}, nothing to change for ${event}`;
      }
      const updated = await prisma.order.updateMany({
        where: { id: order.id, status: "creating" },
        data: { status: "sent", oncadeInvoiceId, errorMessage: null },
      });
      return updated.count === 1
        ? `order ${order.id}: creating → sent (confirmed by ${event})`
        : `order ${order.id} changed meanwhile, nothing done`;
    }

    // Paid: from "creating" or "sent". settlementMethod is "verified" (Oncade saw the payment) or
    // "manual" (the business marked it paid by hand, the only way to pay in the test environment).
    case "Platform.Invoice.Paid": {
      const settlementMethod = typeof data.settlementMethod === "string" ? data.settlementMethod : null;
      const updated = await prisma.order.updateMany({
        where: { id: order.id, status: { in: ["creating", "sent"] } },
        data: { status: "paid", settlementMethod, oncadeInvoiceId, errorMessage: null },
      });
      return updated.count === 1
        ? `order ${order.id}: ${order.status} → paid (${settlementMethod})`
        : `order ${order.id} changed meanwhile, nothing done`;
    }

    // Cancelled: from "creating" or "sent".
    case "Platform.Invoice.Cancelled": {
      const updated = await prisma.order.updateMany({
        where: { id: order.id, status: { in: ["creating", "sent"] } },
        data: { status: "cancelled", oncadeInvoiceId, errorMessage: null },
      });
      return updated.count === 1
        ? `order ${order.id}: ${order.status} → cancelled`
        : `order ${order.id} changed meanwhile, nothing done`;
    }

    // Any other event: nothing to do, just note it.
    default:
      return `order ${order.id}: ${event} needs no change`;
  }
}
