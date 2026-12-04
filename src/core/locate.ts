/**
 * Pure helpers for getting a one-off location ("Share my location now",
 * "Use where I am"). The native calls live in src/geo/native.ts.
 */

/** Why a one-off location could not be read. */
export type LocateProblem = 'off' | 'denied' | 'blocked' | 'nofix';

export class LocateError extends Error {
  readonly kind: LocateProblem;
  constructor(kind: LocateProblem) {
    super(kind);
    this.kind = kind;
  }
}

/** What to tell the person, and whether a button to the app's settings helps. */
export function locateProblemText(e: unknown): { text: string; settings: boolean } {
  const kind = e instanceof LocateError ? e.kind : 'nofix';
  switch (kind) {
    case 'off':
      return {
        text: 'Location is turned off on this phone. Turn it on in quick settings and try again.',
        settings: false,
      };
    case 'denied':
      return {
        text: 'Location access was not allowed. Tap Share again and choose "While using the app".',
        settings: false,
      };
    case 'blocked':
      return {
        text: 'Location is blocked for Salvato Hub. Open settings, then Permissions, Location, and choose "Allow only while using the app".',
        settings: true,
      };
    default:
      return {
        text: 'The phone could not get a fix in time. Step near a window or outside and try again.',
        settings: false,
      };
  }
}

/** Resolves with the promise's value, or rejects after ms. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}
