// The actions for the order pages. Like OrdersController in Rails.
// Each function is one action. src/server.ts connects them to their URLs (like config/routes.rb).
import type { Request, Response } from "express";
import { prisma } from "../db";

// GET /orders: the order list. Like `def index` in Rails.
export async function index(_req: Request, res: Response) {
  // Like Order.order(created_at: :desc) in Rails: every order, newest first.
  const orders = await prisma.order.findMany({ orderBy: { createdAt: "desc" } });

  // Render views/orders/index.ejs and give it `orders`.
  // In Rails the view sees @orders automatically. In Express we pass the variables by hand.
  res.render("orders/index", { orders });
}
