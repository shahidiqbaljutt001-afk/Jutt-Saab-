/**
 * Shared configurations for all Royal Jutt Multiplayer & HD Games
 */

export const GAME_DURATION_SECONDS = 20; // Exactly 20 seconds running time for all games

export const STANDARD_BET_AMOUNTS = [
  { label: '100K', value: 100_000 },
  { label: '500K', value: 500_000 },
  { label: '1M', value: 1_000_000 },
  { label: '20M', value: 20_000_000 }, // Last/maximum bet up to 20 Million
];

export function formatGameCoins(amount: number): string {
  if (amount >= 1_000_000) {
    return (amount / 1_000_000).toFixed(amount % 1_000_000 === 0 ? 0 : 1) + 'M';
  }
  if (amount >= 1_000) {
    return (amount / 1_000).toFixed(0) + 'K';
  }
  return amount.toLocaleString();
}
