import { LibraryEntry } from '../types';
import { ZOTERO_API, ZOTERO_BATCH, chunk, toZoteroItem } from '../logic/zotero';
import { zoteroBatchResults } from '../logic/exportScope';
import { deleteSecret, getSecret, setSecret } from './secrets';

/**
 * Zotero Web API v3. The user creates a private key at
 * zotero.org/settings/keys with "Allow library access" and "Allow write access".
 */
const KEY_NAME = 'reopsy_zotero_key';

export interface ZoteroAccount {
  userId: string;
  username: string;
}

function writeToken(): string {
  let s = '';
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

/** Checks the key, confirms write access, and stores it on this device. */
export async function connectZotero(apiKey: string): Promise<ZoteroAccount> {
  const key = apiKey.trim();
  const res = await fetch(`${ZOTERO_API}/keys/${encodeURIComponent(key)}`, {
    headers: { 'Zotero-API-Version': '3' },
  });
  if (res.status === 404 || res.status === 403) throw new Error('Zotero did not recognise that key.');
  if (!res.ok) throw new Error(`Zotero returned an error (${res.status}). Try again later.`);
  const info = await res.json();
  if (!info?.access?.user?.write) {
    throw new Error('This key cannot write. Create a key with "Allow write access" ticked.');
  }
  await setSecret(KEY_NAME, key);
  return { userId: String(info.userID), username: String(info.username || '') };
}

export async function disconnectZotero(): Promise<void> {
  await deleteSecret(KEY_NAME);
}

export interface ZoteroDelivery {
  saved: number;
  unchanged: number;
  rejected: LibraryEntry[];
  unknown: LibraryEntry[];
  notAttempted: number;
}

/** Never silently retry a request with unconfirmed outcome. Only item-level rejections can be retried. */
export async function sendToZotero(account: ZoteroAccount, entries: LibraryEntry[]): Promise<ZoteroDelivery> {
  const key = await getSecret(KEY_NAME);
  if (!key) throw new Error('Connect Zotero again in You > Zotero.');
  const result: ZoteroDelivery = { saved: 0, unchanged: 0, rejected: [], unknown: [], notAttempted: 0 };
  let attempted = 0;
  for (const batch of chunk(entries, ZOTERO_BATCH)) {
    attempted += batch.length;
    try {
      const res = await fetch(`${ZOTERO_API}/users/${encodeURIComponent(account.userId)}/items`, {
        method: 'POST',
        headers: {
          'Zotero-API-Key': key,
          'Zotero-API-Version': '3',
          'Zotero-Write-Token': writeToken(),
          'Content-Type': 'application/json',
        },
        // Private ReOpSy notes and literature matrix fields never leave through this path.
        body: JSON.stringify(batch.map(({ paper, status, addedOn }) => toZoteroItem({ paper, status, addedOn }))),
      });
      const statuses = zoteroBatchResults(batch.length, res.ok ? await res.json() : null);
      statuses.forEach((status, index) => {
        if (status === 'saved') result.saved++;
        else if (status === 'unchanged') result.unchanged++;
        else if (status === 'rejected') result.rejected.push(batch[index]);
        else result.unknown.push(batch[index]);
      });
      if (statuses.includes('unknown')) break;
    } catch {
      result.unknown.push(...batch);
      break;
    }
  }
  result.notAttempted = entries.length - attempted;
  return result;
}
