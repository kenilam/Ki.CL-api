import { print } from '@apollo/client/utilities';
import type { FormattedExecutionResult } from 'graphql';

import {
  Kicl_IdentityRefreshTokenDocument,
  type Kicl_IdentityRefreshTokenMutation,
} from 'api/generated/graphql';

type Renew = () => Promise<boolean>;

let renew: Renew | undefined;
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

export function session(): Promise<boolean> {
  if (!renew) {
    return Promise.resolve(false);
  }

  pending ??= renew().finally(() => {
    pending = undefined;
  });

  return pending;
}

export function refresh(uri: string): Promise<boolean> {
  refreshing ??= fetch(uri, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      operationName: 'kicl_identityRefreshToken',
      query: print(Kicl_IdentityRefreshTokenDocument),
    }),
  })
    .then((response) => {
      return response.json();
    })
    .then(
      (body: FormattedExecutionResult<Kicl_IdentityRefreshTokenMutation>) => {
        return body.data?.identityRefreshToken === true;
      }
    )
    .catch(() => {
      return false;
    })
    .finally(() => {
      refreshing = undefined;
    });

  return refreshing;
}
