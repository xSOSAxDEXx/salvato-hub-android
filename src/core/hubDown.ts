/**
 * "The hub is down" can't come from the hub, so the phone raises it: when
 * checks for alerts have failed for a day (the hub PC is off, asleep,
 * offline or Tailscale is down), show one local notification, once per
 * outage. A successful check ends the outage. Pure, so it's tested.
 */

export const HUB_DOWN_MS = 24 * 3600e3;
export const HUB_DOWN_CHANNEL = 'hubDown';
export const HUB_DOWN_TEXT = {
  name: 'Hub unreachable',
  description: "The phone hasn't reached the hub for a day",
  title: "Can't reach the home hub",
  body: 'No answer for a day. Check that the hub PC is on and online.',
};

export type HubSeen = { hubOkAt: number | null; hubDownAlertedAt: number | null };

/** After a failed check: alert now? (only after a day of failures, and once per outage) */
export function shouldAlertHubDown(s: HubSeen, now: number): boolean {
  if (s.hubOkAt === null) return false; // never reached it: nothing to compare with
  if (now - s.hubOkAt < HUB_DOWN_MS) return false;
  return s.hubDownAlertedAt === null || s.hubDownAlertedAt < s.hubOkAt;
}
