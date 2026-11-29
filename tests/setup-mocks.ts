import { vi } from "vitest";

vi.mock("../src/services/email-notifications.service", () => ({ sendOwnerWelcomeEmail: vi.fn() }));
vi.mock("../src/services/folder-backfill.service", () => ({ backfillFolder: vi.fn() }));
