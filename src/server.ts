// Starts the web server and lists every route. Like config/routes.rb and the Rails server in one file.
import express from "express";
import path from "node:path";
import { config } from "./config";

const app = express();

// Use EJS for the HTML pages (like ERB in Rails).
// Templates live in the "views" folder at the project root, like app/views.
app.set("view engine", "ejs");
app.set("views", path.join(import.meta.dirname, "..", "views"));

// Routes

// A placeholder page that proves Express and EJS work. Task 1.2 replaces it with the order list.
app.get("/", (_req, res) => {
  res.render("home"); // renders views/home.ejs
});

// Start listening for requests.
app.listen(config.port, () => {
  console.log(`App listening on http://localhost:${config.port}`);
});
