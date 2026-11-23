import { type MemoryMessage } from './assistant_memory';
import { type AssistantTextLookup, bundledLookup, bundledVariants } from './assistant_texts';

/*
 * The development assistant: what answers when no AI service is connected (provider
 * "development"). It does not understand language; it recognises a few phrasings, calls the same
 * real tools a model would (with the same permissions and data scope) and reads out their
 * `summary`. It is deterministic, so the end-to-end tests use it. Its own sentences come from the
 * translation files in the person's language (`assistantDev…` keys, English where a language has
 * no text yet); the tools' summaries are data and stay as the tool wrote them.
 */

type Result = Record<string, unknown>;

export interface DevelopmentTurn {
  /** The new question. */
  text: string;
  /** The conversation before it (memory of the session, or what the app sent). */
  history: readonly MemoryMessage[];
  /** Whether this person may use the tool. */
  has(name: string): boolean;
  /** Runs a tool; returns what the model would read (parsed). */
  call(name: string, args?: Record<string, unknown>): Promise<Result>;
  /** The fixed sentences in the answer's language; English when omitted. */
  t?: AssistantTextLookup;
  /** Where the answer is read: on WhatsApp a change is confirmed by replying a number. */
  channel?: 'APP' | 'WHATSAPP';
}

const textsOf = (turn: DevelopmentTurn): AssistantTextLookup => turn.t ?? bundledLookup('en');

const PNR = /\bABR[A-Z0-9]{7}\b/i;
const TRIP_CODE = /\bTRP-?[A-Z0-9]{3,8}\b/i;
/** Whether an earlier answer asked for the delay reason (in any language, or as staff changed it). */
const askedDelayReason = (turn: DevelopmentTurn, answer: string): boolean =>
  answer.length > 0 &&
  [
    ...bundledVariants('assistantDevAskDelayReason'),
    textsOf(turn)('assistantDevAskDelayReason'),
  ].some((text) => answer === text);

function pnrOf(text: string, history: readonly MemoryMessage[]): string | undefined {
  const here = PNR.exec(text)?.[0];
  if (here) return here.toUpperCase();
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const found = PNR.exec(history[i]!.content)?.[0];
    if (found) return found.toUpperCase();
  }
  return undefined;
}

function seatsOf(text: string): string[] | undefined {
  const match = /\bseats?\s+([0-9A-Z]{1,4}(?:\s*(?:,|and|&)\s*[0-9A-Z]{1,4})*)/i.exec(text);
  if (!match) return undefined;
  const seats = match[1]!
    .split(/\s*(?:,|and|&)\s*/i)
    .map((seat) => seat.trim().toUpperCase())
    .filter(Boolean);
  return seats.length > 0 ? seats : undefined;
}

function dateOf(text: string): string | undefined {
  const iso = /\b\d{4}-\d{2}-\d{2}\b/.exec(text)?.[0];
  if (iso) return iso;
  if (/\btomorrow\b/i.test(text)) return 'tomorrow';
  if (/\btoday\b|\btonight\b/i.test(text)) return 'today';
  return undefined;
}

function citiesOf(text: string): { from: string; to: string } | undefined {
  const match =
    /\bfrom\s+([a-z][a-z .'-]*?)\s+to\s+([a-z][a-z .'-]*?)(?=\s+(?:on|for|today|tomorrow|tonight|\d{4}-\d{2}-\d{2})\b|[?.!,]|$)/i.exec(
      text,
    );
  if (!match) return undefined;
  return { from: match[1]!.trim(), to: match[2]!.trim() };
}

function minutesOf(text: string): number | undefined {
  const match = /(\d{1,3})\s*(?:min|mins|minutes|minute)\b/i.exec(text);
  return match ? Number(match[1]) : undefined;
}

/** What the driver wrote after the minutes ("30 min delay, traffic jam" -> "traffic jam"). */
function delayReasonOf(text: string): string | undefined {
  const after = text.replace(/^.*?\d{1,3}\s*(?:min|mins|minutes|minute)\b/i, '');
  const reason = after
    .replace(/^\s*(?:of\s+)?(?:delay|late)?\s*(?:,|-|:|because(?: of)?|due to|for)?\s*/i, '')
    .trim();
  return reason.length >= 3 ? reason : undefined;
}

function summaryOf(result: Result, fallback: string): string {
  if (typeof result.summary === 'string') return result.summary;
  if (typeof result.message === 'string') return result.message;
  if (typeof result.error === 'string') return result.error;
  return fallback;
}

function proposalReply(turn: DevelopmentTurn, result: Result): string {
  const t = textsOf(turn);
  if (typeof result.proposed === 'string')
    return t(turn.channel === 'WHATSAPP' ? 'assistantWhatsappProposal' : 'assistantDevProposal', {
      proposal: result.proposed,
    });
  return summaryOf(result, t('assistantDevCannotNow'));
}

/** One phrasing the development assistant recognises, and the tool it asks. */
interface Intent {
  tool: string;
  when(text: string, turn: DevelopmentTurn): boolean;
  run(turn: DevelopmentTurn): Promise<string>;
}

const read =
  (tool: string, args: (turn: DevelopmentTurn) => Record<string, unknown> = () => ({})) =>
  async (turn: DevelopmentTurn) =>
    summaryOf(await turn.call(tool, args(turn)), textsOf(turn)('assistantDevNotFound'));

const propose =
  (tool: string, args: (turn: DevelopmentTurn) => Record<string, unknown>) =>
  async (turn: DevelopmentTurn) =>
    proposalReply(turn, await turn.call(tool, args(turn)));

const lastAssistant = (turn: DevelopmentTurn) =>
  [...turn.history].reverse().find((message) => message.role === 'assistant')?.content ?? '';
const lastUserMinutes = (turn: DevelopmentTurn) => {
  for (let i = turn.history.length - 1; i >= 0; i -= 1) {
    const message = turn.history[i]!;
    if (message.role !== 'user') continue;
    const minutes = minutesOf(message.content);
    if (minutes !== undefined) return minutes;
  }
  return undefined;
};

const INTENTS: Intent[] = [
  // ----- safety first, for everyone who has it
  {
    tool: 'safety_help',
    when: (t) =>
      /\b(sos|emergency|unsafe|harass\w*|danger\w*|threat\w*|help me|women safety|safety)\b/i.test(
        t,
      ),
    run: read('safety_help'),
  },
  // ----- driver: the answer to "tell me the reason" (short memory of the session)
  {
    tool: 'propose_report_delay',
    when: (_t, turn) =>
      askedDelayReason(turn, lastAssistant(turn)) && lastUserMinutes(turn) !== undefined,
    run: propose('propose_report_delay', (turn) => ({
      minutes: lastUserMinutes(turn),
      reason: turn.text.trim(),
      proofNote: turn.text.trim(),
    })),
  },
  {
    tool: 'propose_report_delay',
    when: (t) =>
      /\b(delay|delayed|late)\b/i.test(t) &&
      /\b(report|running|will be|we are|i am|bus is)\b/i.test(t),
    run: async (turn) => {
      const minutes = minutesOf(turn.text);
      const reason = delayReasonOf(turn.text);
      const t = textsOf(turn);
      if (minutes === undefined) return t('assistantDevAskDelayMinutes');
      if (!reason) return t('assistantDevAskDelayReason');
      return proposalReply(
        turn,
        await turn.call('propose_report_delay', { minutes, reason, proofNote: reason }),
      );
    },
  },
  {
    tool: 'boarding_at_next_stop',
    when: (t) => /\b(board|boarding|get on)\b/i.test(t) && /\bnext\b/i.test(t),
    run: read('boarding_at_next_stop'),
  },
  {
    tool: 'not_checked_in',
    when: (t) =>
      /(not checked|has not checked|haven'?t checked|missing|not boarded|no.?show)/i.test(t),
    run: read('not_checked_in'),
  },
  { tool: 'next_stop', when: (t) => /\bnext stop\b/i.test(t), run: read('next_stop') },
  {
    tool: 'my_trips_today',
    when: (t) => /\b(my trips?|trip summary|today'?s trips?|schedule|duty)\b/i.test(t),
    run: read('my_trips_today'),
  },
  // ----- operator
  {
    tool: 'propose_assign_driver',
    when: (t) => /\bassign\b/i.test(t),
    run: propose('propose_assign_driver', (turn) => {
      const trip = TRIP_CODE.exec(turn.text)?.[0]?.toUpperCase();
      const driver = /\bassign\s+(?:driver\s+)?(.+?)\s+(?:to|on|for)\s+(?:trip\s+)?TRP/i.exec(
        turn.text,
      )?.[1];
      return { trip, driver };
    }),
  },
  {
    tool: 'trips_without_driver',
    when: (t) => /(without (a )?driver|no driver|need(s)? (a )?driver|unassigned)/i.test(t),
    run: read('trips_without_driver'),
  },
  {
    tool: 'my_drivers',
    when: (t) => /\b(my drivers|list (of )?drivers|which drivers|drivers available)\b/i.test(t),
    run: read('my_drivers'),
  },
  {
    tool: 'occupancy_by_trip',
    when: (t) => /\b(occupancy|how full|seats sold)\b/i.test(t),
    run: read('occupancy_by_trip', (turn) => ({ date: dateOf(turn.text) })),
  },
  {
    tool: 'daily_summary',
    when: (t) => /\b(summary|earnings|how did we do|today'?s numbers)\b/i.test(t),
    run: read('daily_summary'),
  },
  {
    tool: 'bookings_today',
    when: (t) => /\bbookings?\b/i.test(t) && /\btoday\b/i.test(t),
    run: read('bookings_today'),
  },
  // ----- admin
  {
    tool: 'find_booking',
    when: (t) =>
      PNR.test(t) || /\b(find|search|look up)\b.*\bbooking\b/i.test(t) || /\b\d{10}\b/.test(t),
    run: read('find_booking', (turn) => ({
      query: PNR.exec(turn.text)?.[0]?.toUpperCase() ?? /\+?\d{10,13}/.exec(turn.text)?.[0],
    })),
  },
  { tool: 'refunds_waiting', when: (t) => /\brefunds?\b/i.test(t), run: read('refunds_waiting') },
  {
    tool: 'kyc_waiting',
    when: (t) => /\b(kyc|onboarding|documents? waiting|to review)\b/i.test(t),
    run: read('kyc_waiting'),
  },
  {
    tool: 'sales_today',
    when: (t) => /\b(sales|revenue|gross|commission|bookings today|today'?s bookings)\b/i.test(t),
    run: read('sales_today'),
  },
  // ----- help articles (everyone)
  {
    tool: 'help_articles',
    when: (t) =>
      /\b(policy|policies|faq|terms|privacy|luggage|baggage|grievance|how do i|how can i|can i)\b/i.test(
        t,
      ),
    run: read('help_articles', (turn) => ({ question: turn.text })),
  },
  // ----- customer
  {
    tool: 'cancellation_quote',
    when: (t) =>
      /\bcancel\w*\b/i.test(t) && /(how much|quote|what would|if i cancel|charge)/i.test(t),
    run: read('cancellation_quote', (turn) => ({
      pnr: pnrOf(turn.text, turn.history),
      seats: seatsOf(turn.text),
    })),
  },
  {
    tool: 'propose_cancel_booking',
    when: (t) => /\bcancel\b/i.test(t),
    run: propose('propose_cancel_booking', (turn) => ({
      pnr: pnrOf(turn.text, turn.history),
      seats: seatsOf(turn.text),
      reason: 'Cancelled by the customer through the assistant',
    })),
  },
  {
    tool: 'refund_status',
    when: (t) => /\brefunds?\b/i.test(t),
    run: read('refund_status', (turn) => ({ pnr: pnrOf(turn.text, turn.history) })),
  },
  {
    tool: 'where_is_my_bus',
    when: (t) =>
      /(where is my bus|where'?s my bus|track|when will .*(arrive|reach|come)|\beta\b|bus location)/i.test(
        t,
      ),
    run: read('where_is_my_bus', (turn) => ({ pnr: pnrOf(turn.text, turn.history) })),
  },
  {
    tool: 'search_trips',
    when: (t) => citiesOf(t) !== undefined,
    run: async (turn) => {
      const cities = citiesOf(turn.text)!;
      return summaryOf(
        await turn.call('search_trips', { ...cities, date: dateOf(turn.text) ?? 'today' }),
        textsOf(turn)('assistantDevSearchFailed'),
      );
    },
  },
  {
    tool: 'booking_details',
    when: (t, turn) =>
      PNR.test(t) ||
      /(boarding point|booking details|my ticket|seat number)/i.test(t) ||
      (/\b(it|that booking)\b/i.test(t) && pnrOf('', turn.history) !== undefined),
    run: read('booking_details', (turn) => ({ pnr: pnrOf(turn.text, turn.history) })),
  },
  {
    tool: 'my_bookings',
    when: (t) => /\b(my bookings?|my trips?|upcoming|past trips|cancelled trips)\b/i.test(t),
    run: read('my_bookings', (turn) => ({
      tab: /\b(past|completed)\b/i.test(turn.text)
        ? 'completed'
        : /\bcancelled\b/i.test(turn.text)
          ? 'cancelled'
          : 'upcoming',
    })),
  },
];

/** The development answer, or undefined when no phrasing matched a tool this person has. */
export async function developmentAnswer(turn: DevelopmentTurn): Promise<string | undefined> {
  const text = turn.text.trim();
  for (const intent of INTENTS) {
    if (!turn.has(intent.tool)) continue;
    if (intent.when(text, turn)) return intent.run({ ...turn, text });
  }
  return undefined;
}

/** Example questions per tool, for the help line of the development assistant. */
export const DEVELOPMENT_EXAMPLES: Readonly<Record<string, string>> = {
  search_trips: 'buses from Hyderabad to Bengaluru tomorrow',
  my_bookings: 'my bookings',
  where_is_my_bus: 'where is my bus?',
  refund_status: 'refund status',
  propose_cancel_booking: 'cancel my booking',
  my_trips_today: 'my trips today',
  next_stop: 'next stop',
  not_checked_in: 'who has not checked in?',
  propose_report_delay: 'report 30 min delay, traffic jam',
  bookings_today: 'bookings today',
  trips_without_driver: 'trips without a driver',
  daily_summary: 'daily summary',
  find_booking: 'find booking ABR...',
  refunds_waiting: 'refunds waiting',
  kyc_waiting: 'KYC waiting',
  sales_today: "today's sales",
  help_articles: 'what is the refund policy?',
};
