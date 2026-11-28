// One shared Prisma client for the whole app, used to read and write the database.
// In Rails, ActiveRecord sets up the database connection for you. Here we make it once and share it.
//
// Other files use it like this:
//   import { prisma } from "../db";
//   const orders = await prisma.order.findMany();   // like Order.all in Rails
import { PrismaClient } from "@prisma/client";

// One client = one pool of database connections. Making a new one per request would waste them.
export const prisma = new PrismaClient();
