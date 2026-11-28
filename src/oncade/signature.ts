// Checks that a webhook really came from Oncade (design doc §6.2).
//
// Anyone on the internet can call our webhook URL. Oncade signs every webhook with a secret that only
// Oncade and we know (ONCADE_WEBHOOK_SECRET): it computes an HMAC-SHA256 "fingerprint" of the raw
// request body with that secret, and sends it as hex in the `x-oncade-signature` header.
// We compute the same fingerprint from the body we received. If they match, the message is from
// Oncade and wasn't changed on the way. A forger can't make a matching one without the secret.
// (Rails has the same idea in ActiveSupport::MessageVerifier, and Stripe's webhook gem does exactly this.)
import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "../config";

// True if `signatureHeader` is the correct signature for `rawBody`.
// `rawBody` must be the bytes exactly as received: re-creating them from parsed JSON could change
// spaces or key order, and then the fingerprint would no longer match.
export function isValidSignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
  if (!signatureHeader) return false;

  // What the signature should be: HMAC-SHA256 of the raw body with our secret, written as hex.
  const expected = createHmac("sha256", config.oncadeWebhookSecret).update(rawBody).digest("hex");
  // What Oncade sent. Lowercased, because hex can be written in either case.
  const received = signatureHeader.trim().toLowerCase();

  const expectedBytes = Buffer.from(expected, "utf8");
  const receivedBytes = Buffer.from(received, "utf8");

  // timingSafeEqual throws if the lengths differ, so check that first.
  if (expectedBytes.length !== receivedBytes.length) return false;

  // Compare in constant time, not with ===. A normal comparison stops at the first wrong character,
  // so by timing many attempts, an attacker could learn how much of a forged signature was right.
  return timingSafeEqual(expectedBytes, receivedBytes);
}

// A description of the header's SHAPE (never its value), for the logs when a check fails.
// Oncade's docs don't show a full example, so this tells us e.g. whether it has a "sha256=" prefix.
export function describeSignatureHeader(signatureHeader: string | undefined): string {
  if (!signatureHeader) return "missing";
  const isHex = /^[0-9a-fA-F]+$/.test(signatureHeader.trim());
  const prefix = signatureHeader.includes("=") ? `, starts with "${signatureHeader.split("=")[0]}="` : "";
  return `${signatureHeader.length} characters${isHex ? ", all hex" : ""}${prefix}`;
}
