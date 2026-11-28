// The actions for the order pages. Like OrdersController in Rails.
// Each function is one action. src/server.ts connects them to their URLs (like config/routes.rb).
import type { Request, Response } from "express";
import { prisma } from "../db";
import { cancelInvoice } from "../oncade/client";
import { createInvoiceInBackground } from "../services/createInvoice";

// Oncade remembers an Idempotency-Key for 24 hours. Within that time, a retry with the same key
// (create-<order id>) is safe: if the first try did make the invoice, Oncade returns that one.
// After 24 hours, Oncade has forgotten the key, so a retry could create a SECOND invoice.
// 24 hours, written in milliseconds (the unit Date.now() and getTime() use):
// 24 hours × 60 minutes × 60 seconds × 1000 milliseconds = 86,400,000 ms. Like `24.hours` in Rails.
const RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;

// True for an order shown as "Failed – no answer from Oncade" (still `creating`, with the note
// saved after both automatic tries were unclear), and only within the 24-hour window.
// Used by the retry action below AND by the list page (to decide whether to show the button),
// like a Rails helper method.
export function canRetry(order: { status: string; errorMessage: string | null; createdAt: Date }): boolean {
  const waitingWithNote = order.status === "creating" && order.errorMessage !== null;
  const withinWindow = Date.now() - order.createdAt.getTime() < RETRY_WINDOW_MS;
  return waitingWithNote && withinWindow;
}

// GET /orders: the order list. Like `def index` in Rails.
export async function index(_req: Request, res: Response) {
  // Like Order.order(created_at: :desc) in Rails: every order, newest first.
  const orders = await prisma.order.findMany({ orderBy: { createdAt: "desc" } });

  // Render views/orders/index.ejs and give it `orders`, plus `canRetry` for the Retry button.
  // In Rails the view sees @orders and helpers automatically. In Express we pass them by hand.
  res.render("orders/index", { orders, canRetry });
}

// POST /orders/:id/retry: ask Oncade again for an order that got no clear response. Like a custom member
// action in Rails (`post :retry, on: :member`).
// `Request<{ id: string }>` tells TypeScript this route has an `:id` in its URL.
export async function retry(req: Request<{ id: string }>, res: Response) {
  const id = req.params.id;
  const order = await prisma.order.findUnique({ where: { id } });

  // Only orders that can be retried (see canRetry). Anything else: change nothing, back to the list.
  if (!order || !canRetry(order)) {
    res.redirect("/orders");
    return;
  }

  // Clear the note, so the order shows "Waiting for Oncade" again while the tries run.
  // The `where` repeats the check inside the update itself, so if two retries arrive at the same
  // time (e.g. two browser tabs), only one of them changes the row (count 1) and starts the work.
  const updated = await prisma.order.updateMany({
    where: { id, status: "creating", errorMessage: { not: null } },
    data: { errorMessage: null },
  });

  if (updated.count === 1) {
    // The same background create as a new order: same Idempotency-Key, same body (the date comes
    // from the order), one try plus one automatic retry. No `await`, like perform_later.
    void createInvoiceInBackground(id);
  }

  res.redirect("/orders");
}

// POST /orders/:id/cancel: cancel (void) the order's invoice at Oncade (design doc §6.3).
// Like a custom member action in Rails (`post :cancel, on: :member`).
// Unlike create, this waits for Oncade's response (normally about a second) before going back to
// the list. Every outcome goes back to the list with no message (owner's decision in issue #27);
// what happened is in the logs.
export async function cancel(req: Request<{ id: string }>, res: Response) {
  const id = req.params.id;
  const order = await prisma.order.findUnique({ where: { id } });

  // Only `sent` orders with an Oncade invoice can be cancelled. Anything else: change nothing.
  if (!order || order.status !== "sent" || !order.oncadeInvoiceId) {
    console.log(`[cancel] ${id}: not a sent order with an Oncade invoice, nothing done`);
    res.redirect("/orders");
    return;
  }

  const result = await cancelInvoice(order.id, order.oncadeInvoiceId);

  if (result.kind === "success") {
    // Only while the order is still `sent` (never backwards). If Oncade's Cancelled (or Paid) webhook
    // got here first, this changes nothing (count 0), which is fine: the webhook already set it.
    const updated = await prisma.order.updateMany({
      where: { id: order.id, status: "sent" },
      data: { status: "cancelled" },
    });
    console.log(
      updated.count === 1
        ? `[cancel] ${order.id}: cancelled`
        : `[cancel] ${order.id}: cancelled at Oncade, but the order had already changed, left as it is`,
    );
  } else if (result.kind === "refused") {
    // Oncade clearly said no, e.g. the invoice is already paid. Change nothing: Oncade has the real
    // status, and its webhook (e.g. Paid) brings it.
    console.log(`[cancel] ${order.id}: refused by Oncade (HTTP ${result.status}: ${result.message}), nothing changed`);
  } else {
    // Unclear: the cancel may or may not have gone through. Change nothing. If it did go through,
    // Oncade's Cancelled webhook will update the order, and the list shows it by itself.
    console.log(`[cancel] ${order.id}: no clear response from Oncade (${result.reason}), nothing changed`);
  }

  res.redirect("/orders");
}

// What the form sends. Every field is text, because HTML forms only send text.
type OrderForm = {
  clientName: string;
  clientEmail: string;
  description: string;
  amount: string;
};

// One error message per field that's wrong, e.g. { clientEmail: "Client email is not valid" }.
// Like `order.errors` in Rails.
type FormErrors = Partial<Record<keyof OrderForm, string>>;

// An empty form, for when the page is first opened.
const EMPTY_FORM: OrderForm = { clientName: "", clientEmail: "", description: "", amount: "" };

// GET /orders/new: the new order form. Like `def new` in Rails.
// (Called `newOrder` because `new` is a reserved word in JavaScript.)
export function newOrder(_req: Request, res: Response) {
  res.render("orders/new", { values: EMPTY_FORM, errors: {} });
}

// POST /orders: check the form and save the order. Like `def create` in Rails.
export async function create(req: Request, res: Response) {
  // req.body is empty (undefined) if the request wasn't a form, so fall back to {}.
  const body = req.body ?? {};

  // Read the four fields from the form, like `order_params` in Rails.
  // Only these four are used, so extra fields someone adds to the request are ignored.
  const values: OrderForm = {
    clientName: text(body.clientName),
    clientEmail: text(body.clientEmail),
    description: text(body.description),
    amount: text(body.amount),
  };

  const errors = validate(values);

  // Something is wrong: show the form again with the errors and what was typed. Nothing is saved.
  // Like `render :new, status: :unprocessable_entity` in Rails. 422 means "the form has problems".
  if (Object.keys(errors).length > 0) {
    res.status(422).render("orders/new", { values, errors });
    return;
  }

  // Save the order. Like Order.create! in Rails.
  // `id` (a random UUID), `status` ("creating") and the timestamps are filled in by Prisma,
  // from the defaults in prisma/schema.prisma.
  const order = await prisma.order.create({
    data: {
      clientName: values.clientName,
      clientEmail: values.clientEmail,
      description: values.description,
      // Passed as text (e.g. "99.50"), not as a number, so Prisma stores the exact decimal.
      amount: values.amount,
    },
  });

  // Ask Oncade to create and send the invoice, in the background. There's no `await`, so we don't
  // wait for Oncade: like `CreateInvoiceJob.perform_later(order.id)` in Rails. `void` just says
  // "not waiting on purpose". The order shows as `creating` until Oncade's response arrives.
  // Why the save and the Oncade call aren't in one database transaction: a rollback can't undo an
  // invoice Oncade already made and emailed. Saving first as `creating` keeps an honest record either way.
  void createInvoiceInBackground(order.id);

  // Back to the list right away, where the new order shows as `creating`. Like `redirect_to orders_path`.
  res.redirect("/orders");
}

// Checks the form, like Rails validations. Returns an empty object when everything is fine.
function validate(values: OrderForm): FormErrors {
  const errors: FormErrors = {};

  if (values.clientName === "") errors.clientName = "Client name is required";

  if (values.clientEmail === "") {
    errors.clientEmail = "Client email is required";
  } else if (!looksLikeEmail(values.clientEmail)) {
    errors.clientEmail = "Client email is not valid";
  }

  if (values.description === "") errors.description = "Job description is required";

  if (values.amount === "") {
    errors.amount = "Amount is required";
  } else if (!isAmountAboveZero(values.amount)) {
    errors.amount = "Amount must be a number above 0, e.g. 1500 or 99.50";
  }

  return errors;
}

// A form value as trimmed text. Anything that isn't text (e.g. the field is missing) becomes "".
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

// A simple check: something@something.something, with no spaces.
// It won't catch every bad address. Oncade checks the email again when the invoice is created.
function looksLikeEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Digits, with an optional dot and up to 2 decimal places (cents), and above 0.
// e.g. "1500" and "99.50" pass; "abc", "-5", "0" and "1.999" don't.
function isAmountAboveZero(amount: string): boolean {
  return /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0;
}
