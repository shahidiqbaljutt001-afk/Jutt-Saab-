export interface WinBannerWinner {
  displayName: string;
  avatarUrl?: string;
  payout: number;
}

export interface WinBannerEvent {
  id: string;
  gameId?: string;
  gameName: string;
  winnerName: string;
  winnerAvatar?: string;
  payout: number;
  winners?: WinBannerWinner[];
}

type WinBannerListener = (event: WinBannerEvent) => void;

const listeners = new Set<WinBannerListener>();
const seenEventTimestamps = new Map<string, number>();
const DEDUPE_TTL_MS = 15_000;

function cleanupSeen(now: number) {
  for (const [key, ts] of seenEventTimestamps) {
    if (now - ts > DEDUPE_TTL_MS) {
      seenEventTimestamps.delete(key);
    }
  }
}

export function getRecentWinBanners(): WinBannerEvent[] {
  return [];
}

export function emitWinBanner(event: WinBannerEvent): void {
  if (!event.winnerName || !Number.isFinite(event.payout) || event.payout <= 0) return;
  const now = Date.now();
  cleanupSeen(now);
  if (event.id && seenEventTimestamps.has(event.id)) {
    return;
  }
  if (event.id) {
    seenEventTimestamps.set(event.id, now);
  }
  for (const listener of listeners) {
    listener(event);
  }
}

export function subscribeWinBanner(listener: WinBannerListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
