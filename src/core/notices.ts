/**
 * Hub alerts on this phone. The hub decides what is worth an alert and who
 * gets it (its Settings → Notifications); the app fetches them about every
 * 15 minutes (GET /api/location/notices, docs/hub-api.md) and shows them as
 * local notifications. No push service: alerts are fetched from your hub.
 * Pure, so it's tested.
 */

/** Every kind this app knows. Sent to the hub as `kinds=` so it doesn't downgrade any (e.g. security). */
export const NOTICE_KINDS = [
  'family',
  'chat',
  'polls',
  'tasks',
  'pay',
  'billsDue',
  'billsSoon',
  'digest',
  'system',
  'security',
] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

export type Notice = { n: number; at: number; kind: NoticeKind; title: string; body: string };
export type NoticePage = { notices: Notice[]; next: number };

export type Channel = {
  /**
   * The Android channel id. Android never changes an existing channel's
   * importance or lock-screen setting, so a channel that needed a stricter
   * setting got a new id (`chat2`); the old id is in OLD_CHANNEL_IDS and is
   * deleted once.
   */
  id: string;
  name: string;
  description: string;
  importance: 'default' | 'high';
  /** Lock screen shows "Salvato Hub" only, not the text (amounts, names, messages). */
  private: boolean;
  /** For the "N more hub alerts" summary: the most important kind in it decides the channel. */
  rank: number;
};

/** One Android channel per kind, so each can also be silenced in Android settings. */
export const CHANNELS: Record<NoticeKind, Channel> = {
  family: {
    id: 'family',
    name: 'Family coming and going',
    description: 'Someone arrives at or leaves a place',
    importance: 'default',
    private: false,
    rank: 5,
  },
  chat: {
    id: 'chat2',
    name: 'Chat messages',
    description: 'New messages in the family chat',
    importance: 'default',
    private: true,
    rank: 3,
  },
  polls: {
    id: 'polls',
    name: 'New polls',
    description: 'When someone starts a poll',
    importance: 'default',
    private: false,
    rank: 7,
  },
  tasks: {
    id: 'tasks',
    name: 'Chores and tasks',
    description: 'Assigned to you, due today and overdue',
    importance: 'default',
    private: false,
    rank: 4,
  },
  pay: {
    id: 'pay2',
    name: 'Paychecks and deposits',
    description: 'Pay added and bank deposits',
    importance: 'default',
    private: true,
    rank: 8,
  },
  billsDue: {
    id: 'billsDue2',
    name: 'Bills due today',
    description: 'Unpaid bills on their due date',
    importance: 'default',
    private: true,
    rank: 1,
  },
  billsSoon: {
    id: 'billsSoon2',
    name: 'Bills coming up',
    description: 'Three days before a bill is due',
    importance: 'default',
    private: true,
    rank: 6,
  },
  digest: {
    id: 'digest2',
    name: 'Sunday week ahead',
    description: 'Your events and chores for the coming week',
    importance: 'default',
    private: true,
    rank: 9,
  },
  system: {
    id: 'system2',
    name: 'Hub health',
    description: 'Backup failed, email check missing, disk low',
    importance: 'default',
    private: true,
    rank: 2,
  },
  security: {
    id: 'security',
    name: 'Security',
    description: 'A new phone, an invite used, a first sign-in on a device',
    importance: 'high',
    private: true,
    rank: 0,
  },
};

/** Channel ids used by 0.3.0–0.3.3, replaced by the `…2` ids above; deleted once. */
export const OLD_CHANNEL_IDS = [
  'chat',
  'pay',
  'billsDue',
  'billsSoon',
  'digest',
  'system',
] as const;

/** The query for GET /api/location/notices: the cursor (if any) and every kind this app knows. */
export function noticesQuery(after: number | null): string {
  const q = [`kinds=${NOTICE_KINDS.join(',')}`];
  if (after !== null) q.unshift(`after=${encodeURIComponent(String(after))}`);
  return `?${q.join('&')}`;
}

/**
 * Where a tap on an alert opens the hub: a page of the hub (its `#hash`).
 * Only these values are ever used, whatever a notification's data says.
 */
export const OPEN_TARGETS = ['today', 'chat', 'bills', 'money', 'calendar', 'notify'] as const;
export type OpenTarget = (typeof OPEN_TARGETS)[number];

const KIND_OPENS: Record<NoticeKind, OpenTarget> = {
  family: 'today',
  chat: 'chat',
  polls: 'today',
  tasks: 'today',
  pay: 'money',
  billsDue: 'bills',
  billsSoon: 'bills',
  digest: 'calendar',
  system: 'today',
  security: 'today',
};

/** A tapped notification's `open` value (or a route param) → a whitelisted target, or null. */
export function openTarget(v: unknown): OpenTarget | null {
  return typeof v === 'string' && (OPEN_TARGETS as readonly string[]).includes(v)
    ? (v as OpenTarget)
    : null;
}

/** A tap opens a hub page, or this app's pairing screen ("Pair this phone again"). */
export type TapTarget = OpenTarget | 'connect';

/** The `data.open` of a tapped notification → a whitelisted target, or null. */
export function tapTarget(data: unknown): TapTarget | null {
  if (!data || typeof data !== 'object' || !('open' in data)) return null;
  return data.open === 'connect' ? 'connect' : openTarget(data.open);
}
/** Shown one by one up to this many; more than that becomes one summary. */
export const MAX_SHOWN = 5;

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const isKind = (v: unknown): v is NoticeKind =>
  typeof v === 'string' && (NOTICE_KINDS as readonly string[]).includes(v);

/** The hub's answer → well-formed notices and the next cursor, or null if it makes no sense. */
export function cleanNoticePage(raw: unknown): NoticePage | null {
  if (!isObj(raw) || typeof raw.next !== 'number' || !Number.isInteger(raw.next) || raw.next < 0)
    return null;
  const list = Array.isArray(raw.notices) ? raw.notices : [];
  const notices: Notice[] = [];
  for (const v of list) {
    if (!isObj(v) || typeof v.n !== 'number' || !Number.isInteger(v.n) || !isKind(v.kind)) continue;
    const title = text(v.title, 120);
    if (!title) continue;
    notices.push({
      n: v.n,
      at: typeof v.at === 'number' && Number.isFinite(v.at) ? v.at : 0,
      kind: v.kind,
      title,
      body: text(v.body, 300),
    });
  }
  notices.sort((a, b) => a.n - b.n);
  return { notices, next: raw.next };
}

/** channel: the Android channel id. open: where a tap goes (OPEN_TARGETS). */
export type ToShow = {
  id: string;
  channel: string;
  open: OpenTarget;
  title: string;
  body: string;
};

/**
 * What to put on screen for a page of new notices: each one up to
 * MAX_SHOWN; past that, the newest MAX_SHOWN - 1 plus one summary, so a
 * phone that was off for a day isn't buried. The summary goes on the channel
 * of the most important kind it stands for (summaryChannel), not simply the
 * oldest one's, so a muted low-priority channel can't hide a bill due today.
 */
export function noticesToShow(list: Notice[]): ToShow[] {
  const one = (x: Notice): ToShow => ({
    id: `hub-${x.n}`,
    channel: CHANNELS[x.kind].id,
    open: KIND_OPENS[x.kind],
    title: x.title,
    body: x.body,
  });
  if (list.length <= MAX_SHOWN) return list.map(one);
  const keep = list.slice(-(MAX_SHOWN - 1));
  const rest = list.length - keep.length;
  return [
    {
      id: `hub-more-${list[list.length - 1].n}`,
      channel: summaryChannel(list.slice(0, rest)),
      open: 'today',
      title: `${rest} more hub alerts`,
      body: 'Open the hub to catch up.',
    },
    ...keep.map(one),
  ];
}

/**
 * The cursor to keep after a fetch. A phone with no cursor yet (just paired
 * or just updated) takes the hub's without showing anything: no backlog.
 * If the hub's number went backwards (it was restored from a backup), start
 * again from the hub's.
 */
export function nextCursor(cursor: number | null, page: NoticePage): number {
  if (cursor === null || page.next < cursor) return page.next;
  return Math.max(cursor, page.next);
}

/** The channel for a summary of these notices: the highest-ranked kind among them (CHANNELS.rank). */
export function summaryChannel(list: Notice[]): string {
  let best: NoticeKind = list[0]?.kind ?? 'system';
  for (const x of list) if (CHANNELS[x.kind].rank < CHANNELS[best].rank) best = x.kind;
  return CHANNELS[best].id;
}
