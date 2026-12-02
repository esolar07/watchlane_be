export type DemoTurn = [direction: "in" | "out", minutesAfterStart: number, body: string];

export interface DemoScenario {
  subject: string;
  customerEmail: string;
  startedHoursAgo: number;
  turns: DemoTurn[];
}

type SeededRandom = () => number;

const HISTORY_DAYS = 90;
const RANDOM_SEED = 20261202;
const LIVE_WAIT_FRACTIONS_OF_SLA = [0.2, 0.4, 0.6, 0.85, 0.9, 0.95, 1.5, 3, 8];
const CUSTOMERS = ["maria.lopez@harborlinehome.com", "ops@brightpath-logistics.com", "j.okafor@cobaltridge.io", "it-admin@meadowfieldclinic.org", "p.nguyen@summitcreekdental.com", "finance@lumenarchitects.co", "tom.becker@ironwoodmfg.com", "s.patel@greenleafgrocers.com", "accounts@tidewaterevents.com", "security@northgatefinancial.com"];
const TOPICS = ["Question about my latest invoice", "Order status update needed", "Login issues this morning", "Request to update billing contact", "Shipping address change", "Report export not working", "Adding a new user to our account", "Clarification on contract terms", "Integration sync errors", "Request for a product demo", "Damaged items in last delivery", "Upgrade options for our plan", "Missing confirmation email", "Data import help", "Scheduling a training session"];
const REPLIES = ["Thanks for reaching out — I've taken care of this for you.", "Good question! Here are the details you asked for.", "Sorry about the trouble. This is fixed now — let me know if anything else comes up.", "I've looped in our specialist and updated your account accordingly."];
const FOLLOW_UPS = ["Thanks! One more question about this.", "Following up — any update?", "Hi again, we're still waiting on this."];

export function buildGeneratedScenarios(slaMinutes: number): DemoScenario[] {
  const random = createSeededRandom(RANDOM_SEED);
  return [...buildLiveScenarios(slaMinutes, random), ...buildHistoryScenarios(slaMinutes, random)];
}

function buildLiveScenarios(slaMinutes: number, random: SeededRandom): DemoScenario[] {
  return LIVE_WAIT_FRACTIONS_OF_SLA.map((fraction) => newScenario(random, (fraction * slaMinutes) / 60, [["in", 0, pick(random, TOPICS)]]));
}

function buildHistoryScenarios(slaMinutes: number, random: SeededRandom): DemoScenario[] {
  const scenarios: DemoScenario[] = [];
  for (let daysAgo = 1; daysAgo <= HISTORY_DAYS; daysAgo++) scenarios.push(...scenariosForDay(daysAgo, slaMinutes, random));
  return scenarios;
}

function scenariosForDay(daysAgo: number, slaMinutes: number, random: SeededRandom): DemoScenario[] {
  const weekday = new Date(Date.now() - daysAgo * 86_400_000).getUTCDay();
  const count = weekday === 0 || weekday === 6 ? randomInt(random, 0, 1) : randomInt(random, 2, 4);
  return Array.from({ length: count }, () => historicalScenario(daysAgo, slaMinutes, random));
}

function historicalScenario(daysAgo: number, slaMinutes: number, random: SeededRandom): DemoScenario {
  const startedHoursAgo = daysAgo * 24 + randomInt(random, 0, 14);
  const turnsInThePast = pickOutcomeTurns(daysAgo, slaMinutes, random).filter(([, minutesAfterStart]) => minutesAfterStart < startedHoursAgo * 60);
  return newScenario(random, startedHoursAgo, turnsInThePast);
}

function pickOutcomeTurns(daysAgo: number, slaMinutes: number, random: SeededRandom): DemoTurn[] {
  const roll = random();
  if (roll < 0.55) return answeredTurns(randomInt(random, 5, Math.floor(slaMinutes * 0.9)), random);
  if (roll < 0.75) return answeredTurns(randomInt(random, Math.ceil(slaMinutes * 1.1), slaMinutes * 6), random);
  if (roll < 0.87 && daysAgo >= 3) return reopenedTurns(slaMinutes, random);
  if (roll < 0.94) return chasedThenLateTurns(slaMinutes, random);
  return [["in", 0, "Hello, could someone get back to us about this?"]];
}

function answeredTurns(replyMinutes: number, random: SeededRandom): DemoTurn[] {
  return [["in", 0, "Hi team, we need some help with this — details below."], ["out", replyMinutes, pick(random, REPLIES)]];
}

function reopenedTurns(slaMinutes: number, random: SeededRandom): DemoTurn[] {
  const firstReply = randomInt(random, 5, Math.floor(slaMinutes * 0.8));
  const followUp = firstReply + randomInt(random, 6 * 60, 30 * 60);
  const secondReply = followUp + randomInt(random, 10, slaMinutes * 3);
  return [...answeredTurns(firstReply, random), ["in", followUp, pick(random, FOLLOW_UPS)], ["out", secondReply, pick(random, REPLIES)]];
}

function chasedThenLateTurns(slaMinutes: number, random: SeededRandom): DemoTurn[] {
  const chase = Math.floor(slaMinutes * 0.7);
  return [["in", 0, "Hi, we have an issue that needs attention."], ["in", chase, pick(random, FOLLOW_UPS)], ["out", randomInt(random, Math.ceil(slaMinutes * 1.2), slaMinutes * 4), pick(random, REPLIES)]];
}

function newScenario(random: SeededRandom, startedHoursAgo: number, turns: DemoTurn[]): DemoScenario {
  return { subject: pick(random, TOPICS), customerEmail: pick(random, CUSTOMERS), startedHoursAgo, turns };
}

function createSeededRandom(seed: number): SeededRandom {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function randomInt(random: SeededRandom, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

function pick<T>(random: SeededRandom, items: T[]): T {
  return items[Math.floor(random() * items.length)];
}
