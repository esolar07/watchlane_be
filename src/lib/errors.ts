export class HttpError extends Error {
  constructor(public readonly statusCode: number, message: string, public readonly body?: Record<string, unknown>) {
    super(message);
    this.name = new.target.name;
  }
}

export class LimitReachedError extends HttpError {
  constructor(featureKey: string, limit: number, current: number) {
    super(403, `Limit reached for ${featureKey}`, { error: `Limit reached for ${featureKey}`, feature: featureKey, limit, current });
  }
}

export class FeatureNotAvailableError extends HttpError {
  constructor(featureKey: string, planSlug: string) {
    super(403, `Feature not available on current plan`, { error: "Feature not available on current plan", feature: featureKey, plan: planSlug });
  }
}

export class SubscriptionRequiredError extends HttpError {
  constructor() {
    const message = "An active paid plan is required. Choose a plan to activate Watchlane.";
    super(402, message, { error: message, code: "SUBSCRIPTION_REQUIRED" });
  }
}

export class TrialExpiredError extends HttpError {
  constructor(trialEndedAt: Date) {
    const message = "Your 7-day free trial has ended. Upgrade to a paid plan to keep using Watchlane.";
    super(402, message, { error: message, code: "TRIAL_EXPIRED", trialEndedAt: trialEndedAt.toISOString() });
  }
}

export class PlanNotFoundError extends HttpError {
  constructor(identifier: string) {
    super(404, `Plan not found: ${identifier}`, { error: "Plan not found", identifier });
  }
}

export class PlanInUseError extends HttpError {
  constructor(planId: string) {
    super(409, `Plan is referenced by existing users`, { error: "Plan is in use and cannot be deleted", planId });
  }
}

export class ValidationError extends HttpError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(400, message, { error: message, ...(details ?? {}) });
  }
}

export class NotAuthorizedError extends HttpError {
  constructor(message = "Not authorized") {
    super(403, message, { error: message });
  }
}

export class PaymentOverdueError extends HttpError {
  constructor(gracePeriodEndedAt: Date) {
    const message = "Your last payment failed and the grace period has ended. Update your payment method to restore access. Your data is safe.";
    super(402, message, { error: message, code: "PAYMENT_OVERDUE", gracePeriodEndedAt: gracePeriodEndedAt.toISOString() });
  }
}

export class BillingNotConfiguredError extends HttpError {
  constructor() {
    super(503, "Billing is not configured", { error: "Billing is not available right now. Please try again later.", code: "BILLING_NOT_CONFIGURED" });
  }
}

export class AlreadySubscribedError extends HttpError {
  constructor() {
    const message = "You already have an active subscription. Use Manage billing to change or cancel it.";
    super(409, message, { error: message, code: "ALREADY_SUBSCRIBED" });
  }
}

export class BillingAccountNotFoundError extends HttpError {
  constructor() {
    const message = "No billing account yet. Choose a plan to start a subscription.";
    super(404, message, { error: message, code: "BILLING_ACCOUNT_NOT_FOUND" });
  }
}

export class InvalidWebhookSignatureError extends HttpError {
  constructor() {
    super(400, "Invalid Stripe webhook signature", { error: "Invalid signature" });
  }
}
