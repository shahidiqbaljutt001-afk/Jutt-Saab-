import React, { useEffect, useState, useRef } from 'react';
import { Trophy, Coins, Flame, Timer, Sparkles, X, RotateCw } from 'lucide-react';
import { STANDARD_BET_AMOUNTS, GAME_DURATION_SECONDS } from './gamesShared';
import type { UserProfile } from '../../shared/types';

interface RouletteGameProps {
  user: UserProfile;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onUserUpdated: (user: UserProfile) => void;
}

export const RouletteGame: React.FC<RouletteGameProps> = ({
  user,
  onClose,
  onNotify,
  onUserUpdated,
}) => {
  const [selectedBetCoin, setSelectedBetCoin] = useState<number>(100_000);
  const [bets, setBets] = useState<Record<string, number>>({});
  const [timeLeft, setTimeLeft] = useState<number>(GAME_DURATION_SECONDS);
  const [spinning, setSpinning] = useState<boolean>(false);
  const [winningNumber, setWinningNumber] = useState<number | null>(null);
  const [wheelRotation, setWheelRotation] = useState<number>(0);
  const [lastWinAmount, setLastWinAmount] = useState<number | null>(null);

  const timerRef = useRef<any>(null);
  const safeCoins = Number(user?.coins ?? 0) || 0;

  const totalUserBet = Object.values(bets).reduce((a, b) => a + b, 0);

  useEffect(() => {
    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          triggerSpin();
          return GAME_DURATION_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [bets]);

  const handlePlaceBet = (spot: string) => {
    if (spinning || timeLeft <= 3) {
      onNotify('Pause betting, lottery draw!');
      return;
    }
    if (safeCoins < selectedBetCoin + totalUserBet) {
      onNotify('Insufficient My Own Coins for this bet.');
      return;
    }

    setBets((prev) => ({
      ...prev,
      [spot]: (prev[spot] || 0) + selectedBetCoin,
    }));
  };

  const triggerSpin = () => {
    if (spinning) return;
    setSpinning(true);
    setLastWinAmount(null);

    const winningNum = Math.floor(Math.random() * 37); // 0 to 36
    const extraSpins = 5 * 360;
    const degPerNum = 360 / 37;
    const targetDeg = wheelRotation + extraSpins + (winningNum * degPerNum);

    setWheelRotation(targetDeg);

    setTimeout(() => {
      setWinningNumber(winningNum);
      setSpinning(false);

      let totalWon = 0;
      Object.entries(bets).forEach(([spot, amount]) => {
        if (spot === `num_${winningNum}`) totalWon += amount * 35;
        if (spot === 'red' && [1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36].includes(winningNum)) totalWon += amount * 2;
        if (spot === 'black' && [2,4,6,8,10,11,13,15,17,20,22,24,26,28,29,31,33,35].includes(winningNum)) totalWon += amount * 2;
        if (spot === 'odd' && winningNum > 0 && winningNum % 2 !== 0) totalWon += amount * 2;
        if (spot === 'even' && winningNum > 0 && winningNum % 2 === 0) totalWon += amount * 2;
        if (spot === '1_12' && winningNum >= 1 && winningNum <= 12) totalWon += amount * 3;
        if (spot === '13_24' && winningNum >= 13 && winningNum <= 24) totalWon += amount * 3;
        if (spot === '25_36' && winningNum >= 25 && winningNum <= 36) totalWon += amount * 3;
      });

      if (totalWon > 0) {
        const newCoins = safeCoins - totalUserBet + totalWon;
        onUserUpdated({ ...user, coins: newCoins });
        setLastWinAmount(totalWon);
        onNotify(`Congratulations! Number ${winningNum} · Won +${totalWon.toLocaleString()} Coins!`);
      } else if (totalUserBet > 0) {
        const newCoins = safeCoins - totalUserBet;
        onUserUpdated({ ...user, coins: newCoins });
        onNotify(`Winning Number ${winningNum}. Better luck next round!`);
      }

      setBets({});
    }, 3000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 overflow-y-auto">
      <div className="w-full max-w-lg rounded-3xl bg-gradient-to-br from-[#0B2A1E] via-[#0D1F1A] to-[#070D0B] border border-emerald-400/40 shadow-2xl p-5 space-y-4 text-white">
        
        {/* Header */}
        <div className="flex items-center justify-between border-b border-emerald-500/20 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center">
              <RotateCw className="w-5 h-5 text-emerald-300 animate-spin" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-emerald-300">Royal Roulette</h2>
              <p className="text-xs text-[#A8D2C5]">20s Rounds · Bets up to 20M</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Roulette Wheel Center Stage */}
        <div className="relative w-48 h-48 mx-auto flex items-center justify-center bg-gradient-to-r from-[#0E3B2E] to-[#08221A] rounded-full border-4 border-[#D4AF37] shadow-2xl">
          <div
            className="w-40 h-40 rounded-full border-2 border-dashed border-white/40 flex items-center justify-center transition-all duration-[3000ms] cubic-bezier(0.15, 0.85, 0.25, 1)"
            style={{ transform: `rotate(${wheelRotation}deg)` }}
          >
            <div className="absolute top-1 w-3 h-3 bg-red-500 rounded-full shadow-lg" />
            <div className="text-center font-bold text-lg font-mono-num text-[#F3CF65]">
              {winningNumber !== null ? `#${winningNumber}` : 'ROULETTE'}
            </div>
          </div>
        </div>

        {/* Pause Betting Notice during last 3s */}
        {timeLeft <= 3 && (
          <div className="py-2 px-3 rounded-xl bg-amber-500/20 border border-amber-400 text-amber-300 text-xs font-bold text-center animate-pulse">
            Pause betting, lottery draw!
          </div>
        )}

        {/* Timer & Total Bet */}
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="p-2.5 rounded-xl bg-black/40 border border-white/10">
            <div className="text-[10px] text-[#A8D2C5]">Timer</div>
            <div className="text-base font-mono-num font-bold text-emerald-300">
              00:{timeLeft < 10 ? `0${timeLeft}` : timeLeft}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-black/40 border border-white/10">
            <div className="text-[10px] text-[#A8D2C5]">Total Bet</div>
            <div className="text-base font-mono-num font-bold text-[#F3CF65]">{totalUserBet.toLocaleString()}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-black/40 border border-white/10">
            <div className="text-[10px] text-[#A8D2C5]">Balance</div>
            <div className="text-base font-mono-num font-bold text-emerald-300">{safeCoins.toLocaleString()}</div>
          </div>
        </div>

        {/* Betting Board Options */}
        <div className="grid grid-cols-4 gap-2 text-xs font-bold">
          <button
            type="button"
            onClick={() => handlePlaceBet('red')}
            className="py-3 rounded-xl bg-rose-700/80 hover:bg-rose-600 border border-rose-400 text-white shadow"
          >
            Red (2x) {bets['red'] ? `(${bets['red'].toLocaleString()})` : ''}
          </button>
          <button
            type="button"
            onClick={() => handlePlaceBet('black')}
            className="py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-600 text-white shadow"
          >
            Black (2x) {bets['black'] ? `(${bets['black'].toLocaleString()})` : ''}
          </button>
          <button
            type="button"
            onClick={() => handlePlaceBet('odd')}
            className="py-3 rounded-xl bg-emerald-800/80 hover:bg-emerald-700 border border-emerald-400 text-white shadow"
          >
            Odd (2x) {bets['odd'] ? `(${bets['odd'].toLocaleString()})` : ''}
          </button>
          <button
            type="button"
            onClick={() => handlePlaceBet('even')}
            className="py-3 rounded-xl bg-emerald-900/80 hover:bg-emerald-800 border border-emerald-500 text-white shadow"
          >
            Even (2x) {bets['even'] ? `(${bets['even'].toLocaleString()})` : ''}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs font-bold">
          <button
            type="button"
            onClick={() => handlePlaceBet('1_12')}
            className="py-2.5 rounded-xl bg-blue-900/80 hover:bg-blue-800 border border-blue-400 text-white"
          >
            1 - 12 (3x) {bets['1_12'] ? `(${bets['1_12'].toLocaleString()})` : ''}
          </button>
          <button
            type="button"
            onClick={() => handlePlaceBet('13_24')}
            className="py-2.5 rounded-xl bg-blue-900/80 hover:bg-blue-800 border border-blue-400 text-white"
          >
            13 - 24 (3x) {bets['13_24'] ? `(${bets['13_24'].toLocaleString()})` : ''}
          </button>
          <button
            type="button"
            onClick={() => handlePlaceBet('25_36')}
            className="py-2.5 rounded-xl bg-blue-900/80 hover:bg-blue-800 border border-blue-400 text-white"
          >
            25 - 36 (3x) {bets['25_36'] ? `(${bets['25_36'].toLocaleString()})` : ''}
          </button>
        </div>

        {/* Chip Bet Denominations (100K, 500K, 1M, 20M) */}
        <div className="space-y-2">
          <div className="text-xs text-[#A8D2C5]">Select Chip Bet Amount:</div>
          <div className="grid grid-cols-4 gap-2">
            {STANDARD_BET_AMOUNTS.map((b) => (
              <button
                key={b.value}
                type="button"
                onClick={() => setSelectedBetCoin(b.value)}
                className={`py-2.5 rounded-xl border text-xs font-mono-num font-bold ${
                  selectedBetCoin === b.value
                    ? 'bg-emerald-400 border-white text-[#070D0B] shadow-lg scale-105'
                    : 'bg-black/40 border-white/15 text-emerald-300'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>

        {lastWinAmount !== null && (
          <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-400 text-xs text-emerald-200 text-center font-bold">
            Won +{lastWinAmount.toLocaleString()} Coins!
          </div>
        )}

      </div>
    </div>
  );
};
