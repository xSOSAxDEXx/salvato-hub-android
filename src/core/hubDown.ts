/**
 * "The hub is down" can't come from the hub, so the phone raises it: when
 * checks for alerts have failed for a day (the hub PC is off, asleep,
 * offline or Tailscale is down, or the hub keeps answering with an error),
 * show one local notification, once per outage. A successful check ends the
 * outage. Pure, so it's tested.
 */

export const HUB_DOWN_MS = 24 * 3600e3;
export const HUB_DOWN_CHANNEL = 'hubDown';
export const HUB_DOWN_CHANNEL_TEXT = {
  name: 'Hub connection',
  description: 'No alerts from the hub for a day, or this phone needs pairing again',
};

/**
 * The notification text for a failed check. `status` is the HubError status:
 * 0 means no answer at all (network, Tailscale, timeout); anything else means
 * the hub answered but not with alerts (403, 404, 429, 5xx, or a 200 the app
 * couldn't read), so "can't reach" would send the owner to the wrong place.
 */
export function hubDownText(status: number): { title: string; body: string } {
  if (status === 0) {
    return {
      title: "Can't reach the home hub",
      body: 'No answer for a day. Check that the hub PC is on and online, and Tailscale is on.',
    };
  }
  return {
    title: 'The hub answered with an error',
    body: `Alerts have failed for a day (the hub answered ${status}). Check the hub, or update this app.`,
  };
}

export type HubSeen = {
  hubOkAt: number | null;
  hubDownAlertedAt: number | null;
  /** Set on every successful check since 0.3.0; stands in for hubOkAt on phones updated from 0.3.2. */
  noticesCheckedAt?: number | null;
};

/**
 * When the hub last answered. `hubOkAt` is new in 0.3.3, so a phone whose hub
 * was already down when it updated has none yet: fall back to the last
 * successful check, or that phone would never alert for this outage.
 */
export function lastHubOk(s: HubSeen): number | null {
  return s.hubOkAt ?? s.noticesCheckedAt ?? null;
}

/** After a failed check: alert now? (only after a day of failures, and once per outage) */
export function shouldAlertHubDown(s: HubSeen, now: number): boolean {
  const ok = lastHubOk(s);
  if (ok === null) return false; // never reached it: nothing to compare with
  if (now - ok < HUB_DOWN_MS) return false;
  return s.hubDownAlertedAt === null || s.hubDownAlertedAt < ok;
}
