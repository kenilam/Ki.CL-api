import { hasSession } from 'api/utils';

type Renew = () => Promise<boolean>;

type Ended = () => void;

let renew: Renew | undefined;
let ended: Ended | undefined;
let pending: Promise<boolean> | undefined;
let refreshing: Promise<boolean> | undefined;

export function onUnauthenticated(next: Renew): () => void {
  renew = next;

  return () => {
    if (renew === next) {
      renew = undefined;
    }
  };
}

/** Called when a renewal found the visitor's signed-in session had ended and an anonymous one took its place. */
export function onEnded(next: Ended): () => void {
  ended = next;

  return () => {
    if (ended === next) {
      ended = undefined;
    }
  };
}

export function session(): Promise<boolean> {
  if (!renew) {
    return Promise.resolve(false);
  }

  pending ??= renew().finally(() => {
    pending = undefined;
  });

  return pending;
}

/** Asks `/api/session` to repair the session, once however many requests found it expired. */
export function refresh(uri: string): Promise<boolean> {
  refreshing ??= fetch(`${uri}/session`, {
    method: 'POST',
    credentials: 'include',
  })
    .then(async (response) => {
      if (!response.ok) {
        return false;
      }

      const body: { ended?: boolean } = await response.json();

      if (body.ended) {
        ended?.();
      }

      return hasSession();
    })
    .catch(() => {
      return false;
    })
    .finally(() => {
      refreshing = undefined;
    });

  return refreshing;
}
