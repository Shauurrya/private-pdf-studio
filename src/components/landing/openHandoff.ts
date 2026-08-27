'use client';

/**
 * The landing page -> editor file handoff.
 *
 * The editor lives on its own route, and a `File` cannot travel through a URL,
 * `sessionStorage` or a router query: it is a live handle to bytes on disk, and
 * serialising it would mean copying the whole document into storage - exactly
 * the thing this app exists to avoid. So the picked files are parked in module
 * scope and the editor drains them on mount.
 *
 * This only works because both routes share one JavaScript module instance,
 * which is true for a client-side navigation and false for a full page load.
 * That is the reason for the deliberate expiry below rather than a leak-free
 * illusion: if the handoff is not consumed almost immediately, it was never
 * going to be.
 */

/**
 * A handoff older than this is stale. It survives a slow route transition but
 * not a user who wandered off, came back an hour later and clicked "Editor" -
 * where silently reopening a file they had forgotten about would be a surprise.
 */
const MAX_AGE_MS = 60_000;

let pending: File[] = [];
let stashedAt = 0;

/** Parks files for the editor to pick up on its next mount. */
export function setPendingFiles(files: readonly File[]): void {
  pending = files.slice();
  stashedAt = Date.now();
}

/** Returns the parked files and clears them, so a remount cannot reopen them. */
export function consumePendingFiles(): File[] {
  const files = pending;
  const age = Date.now() - stashedAt;
  pending = [];
  stashedAt = 0;
  if (files.length === 0 || age > MAX_AGE_MS) return [];
  return files;
}

/** True when a fresh handoff is waiting. Does not consume it. */
export function hasPendingFiles(): boolean {
  return pending.length > 0 && Date.now() - stashedAt <= MAX_AGE_MS;
}

/** Drops the handoff without opening anything, e.g. when navigation is aborted. */
export function clearPendingFiles(): void {
  pending = [];
  stashedAt = 0;
}
