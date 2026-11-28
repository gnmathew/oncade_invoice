// Keeps the order list up to date without reloading the page (design doc decision 11).
// Every 3 seconds it asks OUR server for /orders (never Oncade) and swaps in only the orders area.
// Oncade's responses and webhooks update our database; this script just shows what the server has.
// It only keeps going while some order can still change ("creating" or "sent").
// Plain browser JavaScript, loaded by views/orders/index.ejs. Like a small file in app/javascript.

const POLL_EVERY_MS = 3000;

// True if the page has an order that can still change. The status labels have classes like
// "status-sent" (see index.ejs), so we just look for those two.
function hasOrdersThatCanChange() {
  return document.querySelector(".status-creating, .status-sent") !== null;
}

// Fetches the list page and replaces the orders area with the new one.
async function refreshOrders() {
  try {
    // cache: "no-store" makes sure we get the latest page, not a copy the browser kept.
    const response = await fetch("/orders", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const html = await response.text();

    // Turn the HTML text into a page we can search (without showing it), then take its orders area.
    const freshPage = new DOMParser().parseFromString(html, "text/html");
    const freshOrders = freshPage.getElementById("orders");
    if (freshOrders) document.getElementById("orders").replaceWith(freshOrders);
  } catch (err) {
    // e.g. the app is restarting. Keep the table we have and try again next time.
    console.warn("Could not refresh the orders:", err);
  }

  // Look at what's on the page NOW: schedule the next round only if something can still change.
  // setTimeout (once) after each round, instead of setInterval, so two requests never overlap.
  if (hasOrdersThatCanChange()) setTimeout(refreshOrders, POLL_EVERY_MS);
}

// Start, but only if there's something that can change. With no orders, or only final ones
// (paid, cancelled, failed), the script does nothing.
if (hasOrdersThatCanChange()) setTimeout(refreshOrders, POLL_EVERY_MS);
