// The one place that talks to Oncade's API. Like an API wrapper class in Rails' app/services.
// Other files never call fetch() on Oncade themselves: they call the functions at the bottom.
import { config } from "../config";

// Stop waiting for Oncade after 15 seconds, so a call can never hang forever.
const TIMEOUT_MS = 15_000;

// Every call returns one of three results, so the caller has to handle each one:
// - "success": Oncade did it (a 2xx reply). `data` is Oncade's reply.
// - "refused": Oncade clearly said no (a 4xx reply), e.g. a bad email or a missing permission.
// - "unclear": we can't tell whether Oncade did it: a timeout, a network error, a 5xx reply,
//   or one of the two idempotency responses below. The invoice MAY exist, so it's never "refused".
export type OncadeResult<T> =
  | { kind: "success"; data: T }
  | { kind: "refused"; status: number; message: string }
  | { kind: "unclear"; reason: string };

type RequestOptions = {
  method: "GET" | "POST";
  body?: unknown; // turned into JSON
  idempotencyKey?: string; // only on calls that change something (POST)
};

// Sends one request to Oncade and sorts the reply into success / refused / unclear.
async function request(path: string, options: RequestOptions): Promise<OncadeResult<unknown>> {
  const headers: Record<string, string> = {
    // Proves the request comes from our platform. The key's scopes decide what we may do.
    Authorization: `Bearer ${config.oncadeApiKey}`,
    // Locks the API version, so a future version can't change how our calls behave.
    "X-Oncade-API-Version": "v1",
    // Which business we act for. One platform can serve many businesses.
    "X-Target-Business-Id": config.oncadeBusinessId,
  };
  if (options.body !== undefined) {
    // Tells Oncade the body is JSON.
    headers["Content-Type"] = "application/json";
  }
  if (options.idempotencyKey) {
    // If the same request is ever sent twice (e.g. a retry), Oncade returns the first result
    // instead of doing the work again. Oncade remembers each key for 24 hours.
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  let status: number;
  let text: string;
  try {
    const response = await fetch(`${config.oncadeBaseUrl}${path}`, {
      method: options.method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(TIMEOUT_MS), // gives up after TIMEOUT_MS
    });
    status = response.status;
    // Reading the reply is inside the try too: the timeout or the network can also fail here.
    text = await response.text();
  } catch (err) {
    // No reply at all (timeout or network error). Oncade may or may not have done the work.
    const reason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return { kind: "unclear", reason };
  }

  const json = parseJson(text);

  if (status >= 200 && status < 300) {
    return { kind: "success", data: json };
  }

  // Oncade's error replies look like { "error": "...", "code": "..." }.
  const message = stringField(json, "error") ?? `HTTP ${status}`;
  const code = stringField(json, "code");

  // A 5xx means something broke on Oncade's side, maybe after the invoice was made.
  if (status >= 500) {
    return { kind: "unclear", reason: `HTTP ${status}: ${message}` };
  }

  // Two 4xx responses don't mean "no" (decided in issue #15):
  // - 409 IDEMPOTENCY_IN_PROGRESS: the first request with this key is still running.
  // - 422 IDEMPOTENCY_KEY_REUSED: this key was already used with a different body.
  // In both cases the invoice may exist, so marking the order failed could lose a real payment.
  if (code === "IDEMPOTENCY_IN_PROGRESS" || code === "IDEMPOTENCY_KEY_REUSED") {
    return { kind: "unclear", reason: `HTTP ${status} ${code}: ${message}` };
  }

  // Any other 4xx: Oncade clearly said no.
  if (status >= 400) {
    return { kind: "refused", status, message };
  }

  // Anything else (e.g. a redirect) isn't expected from this API, so we can't trust it.
  return { kind: "unclear", reason: `Unexpected HTTP ${status}` };
}

// Turns the reply text into an object, or null if it isn't JSON.
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Reads a text field from an object we don't fully trust, e.g. stringField(reply, "error").
function stringField(value: unknown, name: string): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const field = (value as Record<string, unknown>)[name];
  return typeof field === "string" ? field : undefined;
}

// What we need to create an invoice for one order.
export type InvoiceRequest = {
  orderId: string;
  clientName: string;
  clientEmail: string;
  description: string;
  amount: number; // in dollars
  date: Date; // the order's created_at, so the body is the same every time we send it
};

// What we keep from Oncade's reply.
export type CreatedInvoice = {
  oncadeInvoiceId: string;
  payLink: string | null;
};

// POST /v1/platform/invoices (scope invoice:create).
// Creates the invoice AND emails it to the client in one call, because of status: "sent".
export async function createInvoice(invoice: InvoiceRequest): Promise<OncadeResult<CreatedInvoice>> {
  const result = await request("/v1/platform/invoices", {
    method: "POST",
    // One key per order: create-<order id>. A repeat of this request can never make a second invoice.
    idempotencyKey: `create-${invoice.orderId}`,
    body: {
      receiverName: invoice.clientName,
      receiverEmail: invoice.clientEmail,
      date: invoice.date.toISOString(),
      payToTarget: "BUSINESS", // the money goes to the business's payout wallet
      status: "sent", // create and email it now (not a draft)
      items: [
        { description: invoice.description, quantity: 1, rate: invoice.amount, amount: invoice.amount },
      ],
      // Oncade sends this back in its webhooks, so we can find the order (Phase 3).
      // The field is `externalMetadata`: the old name `metadata` is rejected by Oncade.
      externalMetadata: { orderId: invoice.orderId },
    },
  });

  if (result.kind !== "success") return result;

  // Logged so we can confirm the real reply's shape against the docs (issue #15).
  console.log(`[oncade] create reply for order ${invoice.orderId}: ${JSON.stringify(result.data)}`);

  // The docs say the reply has `_id` (Oncade's invoice ID) and `links.invoice` (the pay page).
  const oncadeInvoiceId = stringField(result.data, "_id");
  const links = (result.data as { links?: unknown } | null)?.links;
  const payLink = stringField(links, "invoice") ?? null;

  // Oncade said yes but we can't find the invoice ID. The invoice exists, so it's not "refused";
  // the webhook (Phase 3) will bring the ID instead.
  if (!oncadeInvoiceId) {
    return { kind: "unclear", reason: "Success reply without an _id" };
  }

  return { kind: "success", data: { oncadeInvoiceId, payLink } };
}

// POST /v1/platform/invoices/{id}/cancel (scope invoice:cancel).
// Cancels (voids) a sent invoice at Oncade, so the client can no longer pay it. No body.
export async function cancelInvoice(orderId: string, oncadeInvoiceId: string): Promise<OncadeResult<null>> {
  const result = await request(`/v1/platform/invoices/${encodeURIComponent(oncadeInvoiceId)}/cancel`, {
    method: "POST",
    // One key per order: cancel-<order id>. If the same cancel is ever sent twice (e.g. a double
    // submit), Oncade returns the first result instead of acting again.
    idempotencyKey: `cancel-${orderId}`,
  });
  // We don't need anything from a successful response, only that it succeeded.
  return result.kind === "success" ? { kind: "success", data: null } : result;
}
