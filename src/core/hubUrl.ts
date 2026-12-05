/**
 * The hub's address. HTTPS only: the phone reaches the hub through
 * Tailscale (https://<name>.<tailnet>.ts.net), which is encrypted end to end
 * and works on Wi-Fi or cellular. Plain http would send the device token in
 * the clear, and Android blocks it in release builds anyway.
 */

export type UrlCheck = { ok: true; url: string } | { ok: false; problem: string };

export function checkHubUrl(input: string): UrlCheck {
  let text = input.trim();
  if (!text) return { ok: false, problem: 'Enter the hub address.' };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return { ok: false, problem: 'That is not a web address.' };
  }
  if (u.protocol !== 'https:')
    return { ok: false, problem: 'Use the https:// Tailscale address (http is not allowed).' };
  if (u.username || u.password) return { ok: false, problem: 'Leave sign-in details out.' };
  if (!u.hostname.includes('.')) return { ok: false, problem: 'Use the full address.' };
  if (u.search || u.hash) return { ok: false, problem: 'Leave anything after ? or # out.' };
  const path = u.pathname.replace(/\/+$/, '');
  return { ok: true, url: `${u.protocol}//${u.host}${path}` };
}

/** Pairing codes from the hub: 8 letters/digits, typed with or without a dash. */
export function normalizePairCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z0-9]{8}$/.test(code) ? code : null;
}

/**
 * The hub's answer to a pairing code, checked before anything is saved. The
 * same limits as the saved-state check (persisted.ts): a reply that would
 * fail it on the next launch (a missing or very long name) used to pair,
 * then silently unpair at the next start while the token stayed in the
 * keystore.
 */
export function cleanPairReply(
  r: unknown,
): { deviceId: string; token: string; person: string } | null {
  if (!r || typeof r !== 'object') return null;
  const { deviceId, token, person } = r as Record<string, unknown>;
  if (typeof deviceId !== 'string' || !/^[\w-]{1,80}$/.test(deviceId)) return null;
  if (typeof token !== 'string' || !/^[\w-]{20,200}$/.test(token)) return null;
  const name = typeof person === 'string' ? person.trim().slice(0, 80) : '';
  return { deviceId, token, person: name || 'Someone' };
}
