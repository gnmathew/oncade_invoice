// The actions for the order pages. Like OrdersController in Rails.
// Each function is one action. src/server.ts connects them to their URLs (like config/routes.rb).
import type { Request, Response } from "express";
import { prisma } from "../db";

// Messages that can appear at the top of the order list after a redirect.
// The URL only carries a short code (?notice=created), and the text comes from here, so nobody
// can put their own text on our page by editing the URL. Rails would use `flash[:notice]`.
const NOTICES: Record<string, string> = {
  created: "Order created",
};

// GET /orders: the order list. Like `def index` in Rails.
export async function index(req: Request, res: Response) {
  // Like Order.order(created_at: :desc) in Rails: every order, newest first.
  const orders = await prisma.order.findMany({ orderBy: { createdAt: "desc" } });

  // The message to show, or null if the URL has no known code.
  const code = req.query.notice;
  const notice = typeof code === "string" ? (NOTICES[code] ?? null) : null;

  // Render views/orders/index.ejs and give it `orders` and `notice`.
  // In Rails the view sees @orders automatically. In Express we pass the variables by hand.
  res.render("orders/index", { orders, notice });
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
  await prisma.order.create({
    data: {
      clientName: values.clientName,
      clientEmail: values.clientEmail,
      description: values.description,
      // Passed as text (e.g. "99.50"), not as a number, so Prisma stores the exact decimal.
      amount: values.amount,
    },
  });

  // Back to the list, with the "Order created" message. Like `redirect_to orders_path, notice: ...`.
  res.redirect("/orders?notice=created");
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
