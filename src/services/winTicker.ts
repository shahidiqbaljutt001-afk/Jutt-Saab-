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

export function getRecentWinBanners(): WinBannerEvent[] {
  return [];
}

export function emitWinBanner(_event: WinBannerEvent): void {
  // Disabled per owner preference: no floating win ticker strip over Room/lobby header.
}

export function subscribeWinBanner(_listener: WinBannerListener): () => void {
  return () => {};
}
