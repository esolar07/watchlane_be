import { config } from "./config/env";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import routes from "./routes";
import publicInviteRoutes from "./routes/public-invite.routes";
import { errorHandler } from "./middleware/errorHandler";
import { receiveStripeWebhook } from "./controllers/billing.controller";

export const app = express();

app.use(
  cors({
    origin: config.frontendUrl,
    credentials: true,
  })
);
// Stripe signs the exact bytes it sends, so the webhook must read the raw body before JSON parsing.
app.post("/api/billing/webhook", express.raw({ type: "application/json" }), receiveStripeWebhook);
app.use(express.json());
app.use(cookieParser());

app.get("/", (_req, res) => {
  res.json({ message: "Watchlane API is running" });
});

app.use("/api", routes);
app.use("/invite", publicInviteRoutes);

app.use(errorHandler);

export default app;
