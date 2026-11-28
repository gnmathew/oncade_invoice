// Starts the web server and lists every route. Like config/routes.rb and the Rails server in one file.
import express from "express";
import path from "node:path";
import { config } from "./config";
import * as orders from "./controllers/ordersController";

const app = express();

// Use EJS for the HTML pages (like ERB in Rails).
// Templates live in the "views" folder at the project root, like app/views.
app.set("view engine", "ejs");
app.set("views", path.join(import.meta.dirname, "..", "views"));

// Read submitted HTML forms into req.body, e.g. { clientName: "Ana", ... }. Rails does this for you
// (that's where `params` comes from). `extended: false` keeps it simple: plain text fields only.
app.use(express.urlencoded({ extended: false }));

// Routes

// The home page is the order list. Like `root to: redirect("/orders")` in Rails.
app.get("/", (_req, res) => {
  res.redirect("/orders");
});

// Like `resources :orders, only: [:index, :new, :create]` in Rails.
app.get("/orders", orders.index);
app.get("/orders/new", orders.newOrder);
app.post("/orders", orders.create);

// Start listening for requests.
app.listen(config.port, () => {
  console.log(`App listening on http://localhost:${config.port}`);
});
