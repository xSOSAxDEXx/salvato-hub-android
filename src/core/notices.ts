/**
 * Hub alerts on this phone. The hub decides what is worth an alert and who
 * gets it (its Settings → Notifications); the app fetches them about every
 * 15 minutes (GET /api/location/notices, docs/hub-api.md) and shows them as
 * local notifications. Nothing goes through Google or any other service.
 * Pure, so it's tested.
 */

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
] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

export type Notice = { n: number; at: number; kind: NoticeKind; title: string; body: string };
export type NoticePage = { notices: Notice[]; next: number };

/** One Android channel per kind, so each can also be silenced in Android settings. */
export const CHANNELS: Record<NoticeKind, { name: string; description: string }> = {
  family: { name: 'Family coming and going', description: 'Someone arrives at or leaves a place' },
  chat: { name: 'Chat messages', description: 'New messages in the family chat' },
  polls: { name: 'New polls', description: 'When someone starts a poll' },
  tasks: { name: 'Chores and tasks', description: 'Assigned to you, due today and overdue' },
  pay: { name: 'Paychecks and deposits', description: 'Pay added and bank deposits' },
  billsDue: { name: 'Bills due today', description: 'Unpaid bills on their due date' },
  billsSoon: { name: 'Bills coming up', description: 'Three days before a bill is due' },
  digest: { name: 'Sunday week ahead', description: 'Your events and chores for the coming week' },
  system: { name: 'Hub health', description: 'Backup failed, email check missing, disk low' },
};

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

export type ToShow = { id: string; channel: NoticeKind; title: string; body: string };

/**
 * What to put on screen for a page of new notices: each one up to
 * MAX_SHOWN; past that, the newest MAX_SHOWN - 1 plus one summary, so a
 * phone that was off for a day isn't buried.
 */
export function noticesToShow(list: Notice[]): ToShow[] {
  const one = (x: Notice): ToShow => ({
    id: `hub-${x.n}`,
    channel: x.kind,
    title: x.title,
    body: x.body,
  });
  if (list.length <= MAX_SHOWN) return list.map(one);
  const keep = list.slice(-(MAX_SHOWN - 1));
  const rest = list.length - keep.length;
  return [
    {
      id: `hub-more-${list[list.length - 1].n}`,
      channel: list[0].kind,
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
