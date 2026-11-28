// Starts the web server and lists every route. Like config/routes.rb and the Rails server in one file.
import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { config } from "./config";
import * as orders from "./controllers/ordersController";
import * as webhooks from "./controllers/webhooksController";

const app = express();

// Use EJS for the HTML pages (like ERB in Rails).
// Templates live in the "views" folder at the project root, like app/views.
app.set("view engine", "ejs");
app.set("views", path.join(import.meta.dirname, "..", "views"));

// Read submitted HTML forms into req.body, e.g. { clientName: "Ana", ... }. Rails does this for you
// (that's where `params` comes from). `extended: false` keeps it simple: plain text fields only.
app.use(express.urlencoded({ extended: false }));

// Serve the files in the "public" folder as they are, e.g. public/styles.css at /styles.css.
// Rails serves public/ for you; Express has to be told.
app.use(express.static(path.join(import.meta.dirname, "..", "public")));

// Routes

// The home page is the order list. Like `root to: redirect("/orders")` in Rails.
app.get("/", (_req, res) => {
  res.redirect("/orders");
});

// Like `resources :orders, only: [:index, :new, :create]` in Rails.
app.get("/orders", orders.index);
app.get("/orders/new", orders.newOrder);
app.post("/orders", orders.create);

// Like `post :retry, on: :member` inside `resources :orders`. `:id` is read with req.params.id.
app.post("/orders/:id/retry", orders.retry);

// Like `post :cancel, on: :member` inside `resources :orders`.
app.post("/orders/:id/cancel", orders.cancel);

// Oncade's webhooks. express.raw() runs for this route only (like a before_action on one action):
// it keeps the body as the exact bytes received, which the signature check needs. Parsing it as
// JSON first and turning it back into text could change it and break the signature.
app.post("/webhooks/oncade", express.raw({ type: "application/json" }), webhooks.receive);

// The error handler: catches any unexpected error from the routes above. Like `rescue_from` in a
// Rails controller, or Rails showing public/500.html.
// - Express knows it's an error handler because it takes 4 arguments (err comes first).
// - It must come AFTER the routes, because Express checks handlers in the order they're added.
// - Express 5 also sends errors from `async` actions here (e.g. a failed database call).
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  // The full error, with its stack trace, goes only to the logs: docker compose logs app
  console.error(`[error] ${req.method} ${req.originalUrl}`, err);

  // If part of the page was already sent, we can't start a new page. Let Express close the connection.
  if (res.headersSent) {
    next(err);
    return;
  }

  // Show views/error.ejs with status 500 ("server error"). The page never shows the error itself,
  // so no code details or secrets reach the browser.
  res.status(500).render("error", (renderErr: Error | null, html: string) => {
    // If even the error page fails to render, send plain text instead. Otherwise Express's own
    // handler would take over, and in development it shows the stack trace on the page.
    if (renderErr) {
      console.error("[error] could not render the error page", renderErr);
      res.type("text").send("Something went wrong.");
      return;
    }
    res.send(html);
  });
});

// Start listening for requests.
app.listen(config.port, () => {
  console.log(`App listening on http://localhost:${config.port}`);
});
