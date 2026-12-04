import dotenv from "dotenv";
dotenv.config();

const required = [
  "DATABASE_URL",
  "JWT_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REDIRECT_URI",
  "MICROSOFT_CLIENT_ID",
  "MICROSOFT_CLIENT_SECRET",
  "MICROSOFT_REDIRECT_URI",
  "ENCRYPTION_KEY",
  "FRONTEND_URL",
  "RESEND_API_KEY",
  "EMAIL_FROM_ADDRESS",
] as const;

const missing = required.filter((key) => !process.env[key]);
if (missing.length > 0) {
  throw new Error(
    `Missing required environment variables:\n${missing.map((k) => `  - ${k}`).join("\n")}`
  );
}

function parsePositiveInteger(raw: string | undefined, fallback: number): number {
  const parsed = parseInt(raw ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseAdminEmails(raw: string | undefined): readonly string[] {
  if (!raw) return [];
  return raw.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export const config = {
  port: parseInt(process.env.PORT || "3001", 10),
  databaseUrl: process.env.DATABASE_URL!,
  jwtSecret: process.env.JWT_SECRET!,
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID!,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    redirectUri: process.env.GOOGLE_REDIRECT_URI!,
  },
  microsoft: {
    clientId: process.env.MICROSOFT_CLIENT_ID!,
    clientSecret: process.env.MICROSOFT_CLIENT_SECRET!,
    redirectUri: process.env.MICROSOFT_REDIRECT_URI!,
  },
  encryptionKey: process.env.ENCRYPTION_KEY!,
  frontendUrl: process.env.FRONTEND_URL!,
  adminEmails: parseAdminEmails(process.env.ADMIN_EMAILS),
  resend: {
    apiKey: process.env.RESEND_API_KEY!,
  },
  email: {
    fromAddress: process.env.EMAIL_FROM_ADDRESS!,
    fromName: process.env.EMAIL_FROM_NAME ?? "Watchlane",
    reportsFromAddress: process.env.EMAIL_REPORTS_FROM_ADDRESS ?? process.env.EMAIL_FROM_ADDRESS!,
    assetsBaseUrl: process.env.EMAIL_ASSETS_BASE_URL ?? "https://www.watchlane.app",
    lightLogo: process.env.LIGHT_LOGO ?? "logo-wordmark.png",
    darkLogo: process.env.DARK_LOGO ?? "logo-wordmark-dark-bg.png",
  },
  cronSecret: process.env.CRON_SECRET,
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
    priceIdsByPlanSlug: {
      starter: process.env.STRIPE_PRICE_STARTER,
      pro: process.env.STRIPE_PRICE_PRO,
      pro_plus: process.env.STRIPE_PRICE_PRO_PLUS,
    } as Record<string, string | undefined>,
    paymentGracePeriodDays: parsePositiveInteger(process.env.PAYMENT_GRACE_PERIOD_DAYS, 7),
  },
} as const;
