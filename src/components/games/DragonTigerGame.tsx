
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Coins,
  Crown,
  HelpCircle,
  History,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AutoGameHistoryRecord, AutoGamePublicState } from '../../shared/types';
import {
  fetchAutoGameHistoryApi,
  fetchAutoGameState,
  placeAutoGameBetApi,
} from '../../services/api';
import { emitWinBanner } from '../../services/winTicker';

interface DragonTigerGameProps {
  coins: number;
  onBalanceChange: (newCoins: number) => void;
  onExit?: () => void;
}

const DEFAULT_CHIPS = [50_000, 300_000, 900_000, 3_000_000, 15_000_000];

const SUIT_META: Record<string, { symbol: string; colorClass: string }> = {
  spades: { symbol: '♠', colorClass: 'text-[#111827]' },
  hearts: { symbol: '♥', colorClass: 'text-[#DC2626]' },
  diamonds: { symbol: '♦', colorClass: 'text-[#DC2626]' },
  clubs: { symbol: '♣', colorClass: 'text-[#111827]' },
};

const CHIP_PALETTES = [
  { bg: 'from-[#34D399] via-[#10B981] to-[#047857]', rim: 'border-[#A7F3D0]' },
  { bg: 'from-[#60A5FA] via-[#3B82F6] to-[#1D4ED8]', rim: 'border-[#BFDBFE]' },
  { bg: 'from-[#F472B6] via-[#EC4899] to-[#BE185D]', rim: 'border-[#FBCFE8]' },
  { bg: 'from-[#FB923C] via-[#F97316] to-[#C2410C]', rim: 'border-[#FED7AA]' },
  { bg: 'from-[#FACC15] via-[#EAB308] to-[#A16207]', rim: 'border-[#FEF08A]' },
];

function formatCompactCoins(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) {
    const val = n / 1_000_000;
    return `${Number.isInteger(val) ? val : val.toFixed(1)}M`;
  }
  if (n >= 1_000) {
    const val = n / 1_000;
    return `${Number.isInteger(val) ? val : val.toFixed(1)}K`;
  }
  return Math.floor(n).toLocaleString();
}

const DragonCrestSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 120 120" className={className} fill="none" aria-hidden="true">
    <path
      d="M24 88C18 70 22 46 38 33L31 19L48 26C57 20 71 20 82 26L94 17L90 34C102 44 104 64 95 80C89 91 77 98 63 100C45 103 30 98 24 88Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinejoin="round"
    />
    <path
      d="M42 46L54 53L45 61M78 46L66 53L75 61M44 74C52 81 68 81 76 74M56 35L60 23L64 35"
      stroke="currentColor"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M32 62C22 65 18 75 24 84M88 62C98 65 102 75 96 84"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
    />
  </svg>
);

const TigerCrestSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 120 120" className={className} fill="none" aria-hidden="true">
    <path
      d="M27 36C21 25 27 16 39 22L47 28C55 24 65 24 73 28L81 22C93 16 99 25 93 36C101 48 101 68 91 83C82 96 71 102 60 102C49 102 38 96 29 83C19 68 19 48 27 36Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinejoin="round"
    />
    <path
      d="M41 51L51 55L44 60M79 51L69 55L76 60M53 69L60 64L67 69L60 76L53 69ZM46 82C52 87 68 87 74 82"
      stroke="currentColor"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M60 31V43M48 35L53 43M72 35L67 43M27 59H36M84 59H93M29 70L38 68M91 70L82 68"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
    />
  </svg>
);

const TieCrestSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 120 120" className={className} fill="none" aria-hidden="true">
    <circle
      cx="60"
      cy="60"
      r="40"
      fill="currentColor"
      fillOpacity="0.16"
      stroke="currentColor"
      strokeWidth="3"
    />
    <path
      d="M34 74L40 45L52 57L60 39L68 57L80 45L86 74H34ZM36 82H84"
      stroke="currentColor"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DragonTigerGame: React.FC<DragonTigerGameProps> = ({
  coins,
  onBalanceChange,
  onExit,
}) => {
  const [autoState, setAutoState] = useState<AutoGamePublicState | null>(null);
  const [selectedChip, setSelectedChip] = useState<number>(50_000);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showRankingModal, setShowRankingModal] = useState(false);
  const [historyData, setHistoryData] = useState<{
    myHistory: AutoGameHistoryRecord[];
    allBetsHistory: AutoGameHistoryRecord[];
  } | null>(null);
  const [cardsFlipped, setCardsFlipped] = useState(false);
  const [resultStage, setResultStage] = useState<'none' | 'beast' | 'summary'>('none');
  const [dismissedRoundId, setDismissedRoundId] = useState<string | null>(null);
  const [betPulseChoice, setBetPulseChoice] = useState<'dragon' | 'tie' | 'tiger' | null>(null);

  const lastSettledRoundRef = useRef<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const playTone = (freq: number, dur = 0.08, type: OscillatorType = 'sine', gain = 0.06) => {
    if (!soundOn || typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') void ctx.resume();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      g.gain.setValueAtTime(gain, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + dur);
    } catch {
      // Ignore WebAudio restrictions
    }
  };

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await fetchAutoGameState('dragontiger');
        if (!active) return;
        setServerOffsetMs(res.state.serverNow - Date.now());
        setAutoState(res.state);
      } catch {
        // Ignore transient poll errors
      }
    };
    void poll();
    const interval = window.setInterval(poll, 1000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 120);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!autoState) return;
    if (autoState.status === 'betting') {
      setCardsFlipped(false);
      setResultStage('none');
      return;
    }
    if (autoState.status === 'result') {
      const flipTimer = window.setTimeout(() => setCardsFlipped(true), 180);
      const beastTimer = window.setTimeout(() => setResultStage('beast'), 520);
      const summaryTimer = window.setTimeout(() => setResultStage('summary'), 1900);

      if (lastSettledRoundRef.current !== autoState.roundId) {
        lastSettledRoundRef.current = autoState.roundId;
        const myPayout = autoState.myBets.reduce((s, b) => s + (b.payout || 0), 0);
        const dtWinners = Array.isArray(autoState.result?.detail?.topWinners)
          ? (
              autoState.result.detail.topWinners as Array<{
                displayName?: string;
                avatarUrl?: string;
                payout?: number;
              }>
            ).filter((w) => w && typeof w.displayName === 'string' && Number(w.payout) > 0)
          : [];
        if (dtWinners.length > 0) {
          emitWinBanner({
            id: `dragontiger:${autoState.roundId}`,
            gameId: 'dragontiger',
            gameName: 'Dragon Tiger',
            winnerName: String(dtWinners[0].displayName),
            winnerAvatar: dtWinners[0].avatarUrl,
            payout: Number(dtWinners[0].payout),
            winners: dtWinners.slice(0, 3).map((w) => ({
              displayName: String(w.displayName),
              avatarUrl: w.avatarUrl,
              payout: Number(w.payout),
            })),
          });
        }
        if (myPayout > 0) {
          playTone(740, 0.25, 'triangle', 0.08);
          window.setTimeout(() => playTone(987, 0.35, 'triangle', 0.09), 120);
        } else if (autoState.myBets.length > 0) {
          playTone(220, 0.2, 'sawtooth', 0.04);
        } else {
          playTone(520, 0.16, 'triangle', 0.05);
        }
      }

      return () => {
        window.clearTimeout(flipTimer);
        window.clearTimeout(beastTimer);
        window.clearTimeout(summaryTimer);
      };
    }
  }, [autoState]);

  const chipOptions = autoState?.chipOptions?.length ? autoState.chipOptions : DEFAULT_CHIPS;

  useEffect(() => {
    if (chipOptions.length > 0 && !chipOptions.includes(selectedChip)) {
      setSelectedChip(chipOptions[0]);
    }
  }, [chipOptions, selectedChip]);

  const syncedNow = nowMs + serverOffsetMs;
  const totalBettingSec = autoState?.bettingDurationSec || 10;
  const secondsLeft = useMemo(() => {
    if (!autoState) return totalBettingSec;
    if (autoState.status === 'betting') {
      return Math.max(0, Math.ceil((autoState.bettingEndsAt - syncedNow) / 1000));
    }
    if (autoState.status === 'result') {
      return Math.max(0, Math.ceil((autoState.resultEndsAt - syncedNow) / 1000));
    }
    return 0;
  }, [autoState, syncedNow, totalBettingSec]);

  const potByChoice = useMemo(() => {
    const map: Record<string, number> = { dragon: 0, tie: 0, tiger: 0 };
    if (!autoState) return map;
    for (const bet of autoState.recentBets) {
      map[bet.choice] = (map[bet.choice] || 0) + bet.amount;
    }
    return map;
  }, [autoState]);

  const chipsByChoice = useMemo(() => {
    const map: Record<'dragon' | 'tie' | 'tiger', Array<{ id: string; label: string; amount: number }>> = {
      dragon: [],
      tie: [],
      tiger: [],
    };
    if (!autoState) return map;
    for (const bet of autoState.recentBets) {
      const c = bet.choice as 'dragon' | 'tie' | 'tiger';
      if (map[c] && map[c].length < 10) {
        const clean = (bet.displayName || 'P').trim();
        map[c].push({
          id: bet.id,
          label: clean.slice(0, 2).toUpperCase() || 'P',
          amount: bet.amount,
        });
      }
    }
    return map;
  }, [autoState]);

  const myBetByChoice = useMemo(() => {
    const map: Record<string, number> = { dragon: 0, tie: 0, tiger: 0 };
    if (!autoState) return map;
    for (const bet of autoState.myBets) {
      map[bet.choice] = (map[bet.choice] || 0) + bet.amount;
    }
    return map;
  }, [autoState]);

  const myTotalStake =
    (myBetByChoice.dragon || 0) + (myBetByChoice.tie || 0) + (myBetByChoice.tiger || 0);
  const myTotalPayout = useMemo(
    () => (autoState?.myBets ?? []).reduce((s, b) => s + (b.payout || 0), 0),
    [autoState]
  );

  const handlePlaceBet = async (choice: 'dragon' | 'tie' | 'tiger', overrideAmount?: number) => {
    if (!autoState || autoState.status !== 'betting' || busy) return;
    const betAmt = overrideAmount ?? selectedChip;
    if (coins < betAmt) {
      setErrorMsg(`Not enough coins! Need ${formatCompactCoins(betAmt)}.`);
      window.setTimeout(() => setErrorMsg(null), 2400);
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setBetPulseChoice(choice);
    window.setTimeout(() => setBetPulseChoice((prev) => (prev === choice ? null : prev)), 420);
    playTone(580, 0.06, 'sine', 0.07);
    try {
      const res = await placeAutoGameBetApi('dragontiger', {
        choice,
        amount: betAmt,
        clientRequestId: `dt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      });
      setAutoState(res.state);
      onBalanceChange(res.user.coins);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bet failed');
      window.setTimeout(() => setErrorMsg(null), 2400);
    } finally {
      setBusy(false);
    }
  };

  const handleDoubleAllBets = async () => {
    if (!autoState || autoState.status !== 'betting' || busy) return;
    const activeEntries = (['dragon', 'tie', 'tiger'] as const).filter(
      (c) => (myBetByChoice[c] || 0) > 0
    );
    if (activeEntries.length === 0) {
      setErrorMsg('Place a bet on Dragon, Tie, or Tiger first, then tap Double bet!');
      window.setTimeout(() => setErrorMsg(null), 2400);
      return;
    }
    const needed = activeEntries.reduce((sum, c) => sum + (myBetByChoice[c] || 0), 0);
    if (coins < needed) {
      setErrorMsg(`Need ${formatCompactCoins(needed)} coins to double all bets.`);
      window.setTimeout(() => setErrorMsg(null), 2400);
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    playTone(720, 0.09, 'triangle', 0.08);
    try {
      for (const c of activeEntries) {
        const res = await placeAutoGameBetApi('dragontiger', {
          choice: c,
          amount: myBetByChoice[c],
          clientRequestId: `dt-2x-${c}-${Date.now()}`,
        });
        setAutoState(res.state);
        onBalanceChange(res.user.coins);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Double bet failed');
      window.setTimeout(() => setErrorMsg(null), 2400);
    } finally {
      setBusy(false);
    }
  };

  const openHistoryModal = async () => {
    setShowHistoryModal(true);
    try {
      const h = await fetchAutoGameHistoryApi('dragontiger');
      setHistoryData({ myHistory: h.myHistory, allBetsHistory: h.allBetsHistory });
    } catch {
      // Ignore
    }
  };

  const detail = (autoState?.result?.detail ?? {}) as {
    winningChoice?: 'dragon' | 'tiger' | 'tie';
    dragonLabel?: string;
    dragonSuit?: string;
    tigerLabel?: string;
    tigerSuit?: string;
    topWinners?: Array<{
      displayName: string;
      avatarUrl?: string;
      choice: string;
      payout: number;
      isComputer?: boolean;
    }>;
  };

  const winnerChoice = detail.winningChoice;
  const isResultPhase = autoState?.status === 'result' && Boolean(autoState.result);
  const showResultOverlay =
    isResultPhase && resultStage !== 'none' && dismissedRoundId !== autoState?.roundId;

  const dragonMult = autoState?.choices?.find((c) => c.id === 'dragon')?.multiplierLabel || 'x2.0';
  const tieMult = autoState?.choices?.find((c) => c.id === 'tie')?.multiplierLabel || 'x45.0';
  const tigerMult = autoState?.choices?.find((c) => c.id === 'tiger')?.multiplierLabel || 'x2.0';

  const podiumWinners = (detail.topWinners ?? []).slice(0, 3);

  return (
    <div className="relative flex flex-col h-full w-full rounded-[20px] overflow-x-hidden overflow-y-auto no-scrollbar border border-[#F59E0B]/45 bg-[#12071D] text-white shadow-[0_18px_45px_rgba(0,0,0,0.75)] select-none">
      <style>{`
        @keyframes dt-pop-in {
          0% { transform: scale(0.45); opacity: 0; }
          65% { transform: scale(1.08); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes dt-chip-bounce {
          0% { transform: translateY(10px) scale(0.7); opacity: 0.4; }
          60% { transform: translateY(-3px) scale(1.08); opacity: 1; }
          100% { transform: translateY(0) scale(1); opacity: 1; }
        }
        .dt-beast-pop { animation: dt-pop-in 0.42s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
        .dt-chip-bounce { animation: dt-chip-bounce 0.35s ease-out; }
      `}</style>

      {/* Split Fire & Ice Arena Ambient Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_28%,rgba(220,38,38,0.34),transparent_50%),radial-gradient(circle_at_82%_28%,rgba(37,99,235,0.34),transparent_50%),radial-gradient(circle_at_50%_75%,rgba(147,51,234,0.16),transparent_60%)]"
      />

      {/* Top Ornate Title Banner ("Dragon and Tiger Slot") */}
      <div className="relative z-10 shrink-0 px-2.5 pt-2 pb-1">
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[10px] font-bold text-[#E9D5FF] whitespace-nowrap">
            Current round:{' '}
            <span className="text-[#FDE047] font-mono-num">
              {(autoState?.roundNumber ?? 0).toLocaleString()}
            </span>
          </span>

          <div className="px-3 py-0.5 rounded-full bg-gradient-to-r from-[#7F1D1D]/90 via-[#92400E]/95 to-[#1E3A8A]/90 border border-[#FDE047]/65 shadow-[0_0_14px_rgba(251,191,36,0.35)]">
            <span className="font-display text-xs sm:text-sm font-black tracking-wide bg-gradient-to-b from-[#FEF08A] via-[#FACC15] to-[#D97706] bg-clip-text text-transparent">
              Dragon and Tiger Slot
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-black/45 border border-[#FDE047]/35 text-[10px] font-bold text-[#FDE047]">
              Win: {formatCompactCoins(myTotalPayout)}
            </span>
            <button
              type="button"
              onClick={() => setSoundOn((v) => !v)}
              title={soundOn ? 'Mute sound' : 'Unmute sound'}
              className="p-1 rounded-full bg-black/40 border border-white/15 text-[#FDE68A] hover:bg-white/15"
            >
              {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              title="Rules"
              className="p-1 rounded-full bg-black/40 border border-white/15 text-[#FDE68A] hover:bg-white/15"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                title="Close"
                className="p-1 rounded-full bg-black/40 border border-white/15 text-white hover:bg-rose-500/35"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Card Duel Arena (3D Flipping Dragon vs Tiger Cards + Countdown VS Core) */}
      <div className="relative z-10 shrink-0 px-3 pt-1 pb-1.5">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          {/* Dragon 3D Card */}
          <div className="flex flex-col items-center">
            <div className="w-[62px] h-[84px] sm:w-[74px] sm:h-[98px] [perspective:900px]">
              <div
                className={`relative w-full h-full transition-transform duration-500 [transform-style:preserve-3d] ${
                  cardsFlipped && detail.dragonLabel ? '[transform:rotateY(180deg)]' : ''
                }`}
              >
                {/* Card Back (Dragon) */}
                <div className="absolute inset-0 rounded-xl border-2 border-[#FCA5A5]/80 bg-gradient-to-br from-[#B91C1C] via-[#7F1D1D] to-[#450A0A] shadow-[0_6px_18px_rgba(220,38,38,0.45)] flex flex-col items-center justify-center p-1 [backface-visibility:hidden]">
                  <div className="w-full h-full rounded-lg border border-[#FDE047]/45 flex flex-col items-center justify-center">
                    <DragonCrestSvg className="w-9 h-9 text-[#FCA5A5]" />
                  </div>
                </div>
                {/* Card Front (Flipped) */}
                <div
                  className={`absolute inset-0 rounded-xl border-2 bg-gradient-to-b from-white to-[#F3F4F6] shadow-[0_8px_20px_rgba(0,0,0,0.5)] flex flex-col justify-between p-1.5 [backface-visibility:hidden] [transform:rotateY(180deg)] ${
                    isResultPhase && winnerChoice === 'dragon'
                      ? 'border-[#FDE047] ring-2 ring-[#FDE047]'
                      : 'border-[#FCA5A5]'
                  }`}
                >
                  <div
                    className={`text-left text-base sm:text-lg font-black leading-none ${
                      SUIT_META[detail.dragonSuit || 'hearts']?.colorClass || 'text-[#DC2626]'
                    }`}
                  >
                    {detail.dragonLabel || 'A'}
                  </div>
                  <div
                    className={`text-center text-2xl sm:text-3xl leading-none ${
                      SUIT_META[detail.dragonSuit || 'hearts']?.colorClass || 'text-[#DC2626]'
                    }`}
                  >
                    {SUIT_META[detail.dragonSuit || 'hearts']?.symbol || '♥'}
                  </div>
                  <div className="text-right text-[9px] font-bold text-slate-400 uppercase">
                    dragon
                  </div>
                </div>
              </div>
            </div>
            <span className="mt-0.5 text-[10px] font-bold tracking-wide text-[#FCA5A5] drop-shadow">
              dragon
            </span>
          </div>

          {/* Center Countdown + VS */}
          <div className="flex flex-col items-center justify-center px-1">
            <span className="text-[9px] font-semibold uppercase tracking-widest text-[#FDE68A]/85">
              countdown
            </span>
            <div className="mt-0.5 text-2xl sm:text-3xl font-black leading-none bg-gradient-to-b from-[#FEF9C3] via-[#FACC15] to-[#EA580C] bg-clip-text text-transparent drop-shadow-[0_2px_10px_rgba(250,204,21,0.45)] font-mono-num">
              {autoState?.status === 'betting' ? `${secondsLeft}s` : '0s'}
            </div>
            <div className="mt-1 px-2.5 py-0.5 rounded-full bg-gradient-to-b from-[#FDE047] to-[#B45309] text-[#1A0826] text-xs font-black italic tracking-wider shadow-[0_0_14px_rgba(250,204,21,0.5)]">
              VS
            </div>
          </div>

          {/* Tiger 3D Card */}
          <div className="flex flex-col items-center">
            <div className="w-[62px] h-[84px] sm:w-[74px] sm:h-[98px] [perspective:900px]">
              <div
                className={`relative w-full h-full transition-transform duration-500 [transform-style:preserve-3d] ${
                  cardsFlipped && detail.tigerLabel ? '[transform:rotateY(180deg)]' : ''
                }`}
              >
                {/* Card Back (Tiger) */}
                <div className="absolute inset-0 rounded-xl border-2 border-[#93C5FD]/80 bg-gradient-to-br from-[#2563EB] via-[#1E3A8A] to-[#0F172A] shadow-[0_6px_18px_rgba(37,99,235,0.45)] flex flex-col items-center justify-center p-1 [backface-visibility:hidden]">
                  <div className="w-full h-full rounded-lg border border-[#FDE047]/45 flex flex-col items-center justify-center">
                    <TigerCrestSvg className="w-9 h-9 text-[#93C5FD]" />
                  </div>
                </div>
                {/* Card Front (Flipped) */}
                <div
                  className={`absolute inset-0 rounded-xl border-2 bg-gradient-to-b from-white to-[#F3F4F6] shadow-[0_8px_20px_rgba(0,0,0,0.5)] flex flex-col justify-between p-1.5 [backface-visibility:hidden] [transform:rotateY(180deg)] ${
                    isResultPhase && winnerChoice === 'tiger'
                      ? 'border-[#FDE047] ring-2 ring-[#FDE047]'
                      : 'border-[#93C5FD]'
                  }`}
                >
                  <div
                    className={`text-left text-base sm:text-lg font-black leading-none ${
                      SUIT_META[detail.tigerSuit || 'spades']?.colorClass || 'text-[#111827]'
                    }`}
                  >
                    {detail.tigerLabel || 'A'}
                  </div>
                  <div
                    className={`text-center text-2xl sm:text-3xl leading-none ${
                      SUIT_META[detail.tigerSuit || 'spades']?.colorClass || 'text-[#111827]'
                    }`}
                  >
                    {SUIT_META[detail.tigerSuit || 'spades']?.symbol || '♠'}
                  </div>
                  <div className="text-right text-[9px] font-bold text-slate-400 uppercase">
                    tiger
                  </div>
                </div>
              </div>
            </div>
            <span className="mt-0.5 text-[10px] font-bold tracking-wide text-[#93C5FD] drop-shadow">
              tiger
            </span>
          </div>
        </div>

        {/* Last Orbs History Strip ("Last ... More >") */}
        <div className="mt-1.5 flex items-center justify-between gap-1.5 px-2 py-1 rounded-full bg-black/45 border border-white/10">
          <span className="px-2 py-0.5 rounded-full bg-[#DC2626] text-[9px] font-black text-white uppercase shrink-0">
            Last
          </span>
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar flex-1">
            {(autoState?.recentRounds ?? []).slice(0, 10).map((r) => {
              const win = r.winningChoices[0] || 'dragon';
              return (
                <span
                  key={r.roundId}
                  title={`#${r.roundNumber}: ${r.summary}`}
                  className={`w-5 h-5 rounded-full text-[9px] font-black inline-flex items-center justify-center shrink-0 border shadow-sm ${
                    win === 'dragon'
                      ? 'bg-gradient-to-b from-[#EF4444] to-[#991B1B] border-[#FCA5A5] text-white'
                      : win === 'tiger'
                        ? 'bg-gradient-to-b from-[#3B82F6] to-[#1E40AF] border-[#93C5FD] text-white'
                        : 'bg-gradient-to-b from-[#FDE047] to-[#CA8A04] border-[#FEF08A] text-[#111827]'
                  }`}
                >
                  {win === 'dragon' ? 'D' : win === 'tiger' ? 'T' : 'E'}
                </span>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void openHistoryModal()}
            className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#FDE047] hover:text-white shrink-0"
          >
            <span>More</span>
            <ChevronRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* 3 Video-Style Betting Pads (Dragon x2.0 | Tie x45.0 | Tiger x2.0) */}
      <div className="relative z-10 flex-1 min-h-0 px-2.5 pb-1.5 flex flex-col justify-between gap-1.5">
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2 flex-1 min-h-[145px]">
          {(
            [
              {
                id: 'dragon' as const,
                label: 'dragon',
                mult: dragonMult,
                cardClass:
                  'from-[#881313]/95 via-[#630D0D]/95 to-[#3B0707]/95 border-[#F87171]/60',
                badgeClass: 'bg-[#B91C1C] border-[#FCA5A5]/60 text-[#FEE2E2]',
                watermarkColor: 'text-[#F87171]',
                chipBg: 'bg-[#DC2626] border-[#FCA5A5]',
                Watermark: DragonCrestSvg,
              },
              {
                id: 'tie' as const,
                label: 'tie',
                mult: tieMult,
                cardClass:
                  'from-[#78350F]/95 via-[#582608]/95 to-[#361604]/95 border-[#FBBF24]/65',
                badgeClass: 'bg-[#B45309] border-[#FDE68A]/60 text-[#FEF3C7]',
                watermarkColor: 'text-[#FBBF24]',
                chipBg: 'bg-[#D97706] border-[#FEF08A]',
                Watermark: TieCrestSvg,
              },
              {
                id: 'tiger' as const,
                label: 'tiger',
                mult: tigerMult,
                cardClass:
                  'from-[#1E3A8A]/95 via-[#172554]/95 to-[#0B132B]/95 border-[#60A5FA]/60',
                badgeClass: 'bg-[#1D4ED8] border-[#93C5FD]/60 text-[#DBEAFE]',
                watermarkColor: 'text-[#60A5FA]',
                chipBg: 'bg-[#2563EB] border-[#93C5FD]',
                Watermark: TigerCrestSvg,
              },
            ] as const
          ).map((pad) => {
            const isWin = isResultPhase && winnerChoice === pad.id;
            const tokens = chipsByChoice[pad.id];
            const potVal = potByChoice[pad.id] || 0;
            const myVal = myBetByChoice[pad.id] || 0;
            const WatermarkIcon = pad.Watermark;

            return (
              <button
                key={pad.id}
                type="button"
                disabled={autoState?.status !== 'betting' || busy}
                onClick={() => void handlePlaceBet(pad.id)}
                className={`relative overflow-hidden rounded-2xl border-2 bg-gradient-to-b ${pad.cardClass} p-1.5 sm:p-2 flex flex-col items-center justify-between transition-all active:scale-[0.97] min-w-0 ${
                  isWin
                    ? 'border-[#FDE047] ring-2 ring-[#FDE047] shadow-[0_0_22px_rgba(253,224,71,0.55)]'
                    : 'hover:brightness-110'
                } ${betPulseChoice === pad.id ? 'scale-[1.02] brightness-125' : ''}`}
              >
                {/* Watermark Beast Crest */}
                <WatermarkIcon
                  className={`pointer-events-none absolute inset-0 m-auto w-24 h-24 sm:w-28 sm:h-28 ${pad.watermarkColor} opacity-25`}
                />

                {/* Top Pill Label */}
                <span
                  className={`relative z-10 px-2.5 py-[1px] rounded-full border text-[10px] font-black lowercase tracking-wide ${pad.badgeClass}`}
                >
                  {pad.label}
                </span>

                {/* Settled Bettor Chip Bubbles inside Pad */}
                <div className="relative z-10 flex flex-wrap items-center justify-center gap-1 my-1 min-h-[38px]">
                  {tokens.slice(0, 8).map((tok) => (
                    <span
                      key={tok.id}
                      className={`dt-chip-bounce w-5 h-5 sm:w-6 sm:h-6 rounded-full border ${pad.chipBg} text-[8px] font-black text-white inline-flex items-center justify-center shadow`}
                    >
                      {tok.label}
                    </span>
                  ))}
                </div>

                {/* Multiplier + Pot / Me */}
                <div className="relative z-10 w-full text-center space-y-0.5">
                  <div className="text-sm sm:text-base font-black text-[#FDE047] drop-shadow">
                    {pad.mult}
                  </div>
                  <div className="w-full rounded-lg bg-black/45 px-1.5 py-0.5 text-[9px] sm:text-[10px] leading-tight">
                    <div className="flex justify-between text-white/85">
                      <span>Pot:</span>
                      <span className="font-bold text-white font-mono-num">
                        {formatCompactCoins(potVal)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#FDE68A]">
                      <span>Me:</span>
                      <span className="font-black font-mono-num">{formatCompactCoins(myVal)}</span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Live Ranking & History Shortcut Strip */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void openHistoryModal()}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-[10px] font-semibold text-[#E9D5FF]"
          >
            <History className="w-3 h-3 text-[#FDE047]" />
            <span>My Bets</span>
          </button>

          <button
            type="button"
            onClick={() => setShowRankingModal(true)}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#B45309]/60 hover:bg-[#D97706]/70 border border-[#FDE047]/60 text-[10px] font-bold text-[#FEF08A]"
          >
            <Trophy className="w-3 h-3 text-[#FDE047]" />
            <span>Ranking</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="relative z-20 mx-2.5 mb-1 px-2.5 py-1 rounded-lg bg-rose-600/80 border border-rose-300 text-[10px] font-bold text-white text-center">
          {errorMsg}
        </div>
      )}

      {/* Bottom Balance + 5 Casino Chips + "double bet" */}
      <div className="relative z-10 shrink-0 px-2.5 pb-2 pt-1.5 bg-gradient-to-t from-[#090312] via-[#130722]/95 to-transparent border-t border-[#F59E0B]/30 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#E9D5FF]">
            <span>My gold balance:</span>
            <span className="inline-flex items-center gap-1 text-[#FDE047] font-black font-mono-num">
              <Coins className="w-3.5 h-3.5 text-[#FACC15]" />
              {coins.toLocaleString()}
            </span>
          </div>
          {autoState?.unlimitedBets !== false && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-[9px] font-bold text-emerald-300">
              No Limit
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="grid grid-cols-5 gap-1.5 flex-1">
            {chipOptions.map((chip, idx) => {
              const active = selectedChip === chip;
              const palette = CHIP_PALETTES[idx % CHIP_PALETTES.length];
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setSelectedChip(chip);
                    playTone(460 + idx * 55, 0.05, 'sine', 0.05);
                  }}
                  className={`relative aspect-square max-h-[42px] mx-auto w-full rounded-full bg-gradient-to-b ${palette.bg} border-2 ${
                    active
                      ? 'border-[#FEF08A] -translate-y-1 scale-105 shadow-[0_0_14px_rgba(253,224,71,0.75)]'
                      : `${palette.rim} opacity-90 hover:opacity-100`
                  } flex items-center justify-center transition-all`}
                >
                  <span className="w-[82%] h-[82%] rounded-full border border-dashed border-white/75 flex items-center justify-center text-[9px] sm:text-[10px] font-black text-white drop-shadow">
                    {formatCompactCoins(chip)}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={autoState?.status !== 'betting' || busy}
            onClick={() => void handleDoubleAllBets()}
            className="shrink-0 h-[40px] px-2.5 rounded-xl bg-gradient-to-b from-[#FDE047] via-[#F59E0B] to-[#B45309] border border-[#FEF08A] text-[#1A0826] text-[10px] font-black leading-tight text-center shadow-[0_4px_14px_rgba(245,158,11,0.45)] active:scale-95 disabled:opacity-50"
          >
            double
            <br />
            bet
          </button>
        </div>
      </div>

      {/* Video-Accurate Result Showcase: Beast Burst -> Personal Settlement + Top 3 Podium */}
      {showResultOverlay && autoState?.result && (
        <div
          onClick={() => setDismissedRoundId(autoState.roundId)}
          className="absolute inset-0 z-30 flex flex-col items-center justify-between bg-black/72 backdrop-blur-[2px] p-3.5 cursor-pointer"
        >
          {/* Stage 1: Roaring Beast Victory Burst */}
          {resultStage === 'beast' && (
            <div className="my-auto flex flex-col items-center dt-beast-pop">
              <div
                className={`w-36 h-36 rounded-full flex items-center justify-center ${
                  winnerChoice === 'dragon'
                    ? 'bg-radial from-[#EF4444]/60 via-[#991B1B]/30 to-transparent shadow-[0_0_60px_rgba(239,68,68,0.8)]'
                    : winnerChoice === 'tiger'
                      ? 'bg-radial from-[#3B82F6]/60 via-[#1E40AF]/30 to-transparent shadow-[0_0_60px_rgba(59,130,246,0.8)]'
                      : 'bg-radial from-[#FACC15]/60 via-[#B45309]/30 to-transparent shadow-[0_0_60px_rgba(250,204,21,0.8)]'
                }`}
              >
                {winnerChoice === 'dragon' ? (
                  <DragonCrestSvg className="w-28 h-28 text-[#FCA5A5]" />
                ) : winnerChoice === 'tiger' ? (
                  <TigerCrestSvg className="w-28 h-28 text-[#93C5FD]" />
                ) : (
                  <TieCrestSvg className="w-28 h-28 text-[#FEF08A]" />
                )}
              </div>
              <div className="mt-2 px-5 py-1 rounded-full bg-gradient-to-r from-[#F59E0B] via-[#FEF08A] to-[#D97706] text-[#1A0826] text-sm font-black uppercase tracking-widest shadow-xl">
                {winnerChoice === 'dragon'
                  ? 'Dragon Wins!'
                  : winnerChoice === 'tiger'
                    ? 'Tiger Wins!'
                    : 'Tie 45× Wins!'}
              </div>
            </div>
          )}

          {/* Stage 2: Personal Outcome + Top 1 / Top 2 / Top 3 Crown Podium */}
          {resultStage === 'summary' && (
            <>
              <div className="mt-auto mb-auto flex flex-col items-center text-center dt-beast-pop">
                {myTotalStake === 0 ? (
                  <>
                    <div className="text-6xl leading-none drop-shadow-[0_6px_18px_rgba(0,0,0,0.65)]">
                      😢
                    </div>
                    <p className="mt-2 px-4 py-1 rounded-full bg-black/60 border border-white/15 text-xs sm:text-sm font-bold text-white">
                      I didn&apos;t guess this round.
                    </p>
                  </>
                ) : myTotalPayout > 0 ? (
                  <div className="px-5 py-3 rounded-3xl bg-gradient-to-b from-[#10B981]/30 to-[#064E3B]/70 border-2 border-[#34D399] shadow-[0_0_30px_rgba(16,185,129,0.5)]">
                    <div className="text-3xl leading-none">🏆</div>
                    <div className="mt-1 text-base font-black text-[#6EE7B7]">
                      WON +{formatCompactCoins(myTotalPayout)} Coins!
                    </div>
                    <div className="text-[11px] text-white/80">{autoState.result.summary}</div>
                  </div>
                ) : (
                  <div className="px-5 py-3 rounded-3xl bg-gradient-to-b from-[#F43F5E]/25 to-[#4C0519]/75 border border-[#FB7185]/60">
                    <div className="text-3xl leading-none">😔</div>
                    <div className="mt-1 text-sm font-black text-[#FDA4AF]">
                      Lost -{formatCompactCoins(myTotalStake)} Coins
                    </div>
                    <div className="text-[11px] text-white/75">{autoState.result.summary}</div>
                  </div>
                )}
              </div>

              {/* Bottom Top 2 - Top 1 - Top 3 Podium */}
              {podiumWinners.length > 0 && (
                <div className="w-full max-w-sm grid grid-cols-3 items-end gap-2 pt-2">
                  {[
                    { idx: 1, label: 'top2', ring: 'border-slate-300', crown: 'text-slate-200', lift: '' },
                    { idx: 0, label: 'top1', ring: 'border-[#FACC15]', crown: 'text-[#FDE047]', lift: '-translate-y-2' },
                    { idx: 2, label: 'top3', ring: 'border-amber-600', crown: 'text-amber-400', lift: '' },
                  ].map((slot) => {
                    const w = podiumWinners[slot.idx];
                    if (!w) return <div key={slot.label} />;
                    return (
                      <div key={slot.label} className={`flex flex-col items-center text-center ${slot.lift}`}>
                        <Crown className={`w-4 h-4 ${slot.crown} mb-0.5`} />
                        <div
                          className={`w-10 h-10 rounded-full border-2 ${slot.ring} bg-[#1E0B36] overflow-hidden flex items-center justify-center text-xs font-black text-white shadow-lg`}
                        >
                          {w.avatarUrl ? (
                            <img
                              src={w.avatarUrl}
                              alt={w.displayName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            (w.displayName || 'W').slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <span className="mt-1 text-[9px] font-black text-[#FDE047] uppercase">
                          {slot.label}
                        </span>
                        <span className="text-[10px] font-bold text-white truncate max-w-[90px]">
                          {w.displayName}
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-black text-[#FDE047] font-mono-num">
                          <Coins className="w-2.5 h-2.5" />
                          {Math.floor(w.payout).toLocaleString()}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-2 text-[10px] text-white/60">
                Tap anywhere to continue ({secondsLeft}s)
              </div>
            </>
          )}
        </div>
      )}

      {/* Rules Modal */}
      {showRulesModal && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[#F59E0B]/60 bg-[#1A0B2E] p-4 space-y-2.5 text-xs text-[#E9D5FF]">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-[#FDE047]">Dragon &amp; Tiger Rules</h4>
              <button
                type="button"
                onClick={() => setShowRulesModal(false)}
                className="p-1 rounded-full bg-white/10 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p>• Pick a chip below and tap Dragon ({dragonMult}), Tie ({tieMult}), or Tiger ({tigerMult}).</p>
            <p>• Use double bet to double all your active bets in one tap.</p>
            <p>• Higher card wins (A lowest → K highest); equal cards pay Tie ({tieMult}).</p>
          </div>
        </div>
      )}

      {/* History Modal */}
      {showHistoryModal && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl border border-[#F59E0B]/60 bg-[#1A0B2E] p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-[#FDE047]">My Dragon &amp; Tiger History</h4>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="p-1 rounded-full bg-white/10 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {!historyData || historyData.myHistory.length === 0 ? (
              <p className="text-[#E9D5FF]/70 py-4 text-center">No settled bets yet.</p>
            ) : (
              <div className="space-y-1.5">
                {historyData.myHistory.slice(0, 15).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/5 border border-white/10"
                  >
                    <div>
                      <span className="font-bold text-white uppercase">
                        #{item.roundNumber} · {item.choice}
                      </span>
                      <p className="text-[10px] text-[#E9D5FF]/70">
                        Bet {formatCompactCoins(item.amount)}
                      </p>
                    </div>
                    <span
                      className={`font-black ${
                        item.payout > 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {item.payout > 0
                        ? `WON +${formatCompactCoins(item.payout)}`
                        : `LOST -${formatCompactCoins(item.amount)}`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Ranking Modal */}
      {showRankingModal && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm max-h-[80vh] overflow-y-auto rounded-2xl border border-[#F59E0B]/60 bg-[#1A0B2E] p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-[#FDE047]">Live Round Ranking</h4>
              <button
                type="button"
                onClick={() => setShowRankingModal(false)}
                className="p-1 rounded-full bg-white/10 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {(autoState?.recentBets ?? []).length === 0 ? (
              <p className="text-[#E9D5FF]/70 py-4 text-center">No bets in this round yet.</p>
            ) : (
              <div className="space-y-1.5">
                {autoState!.recentBets.slice(0, 12).map((b, i) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-white/5 border border-white/10"
                  >
                    <span className="font-bold text-white truncate">
                      #{i + 1} · {b.displayName} ({b.choice})
                    </span>
                    <span className="font-black text-[#FDE047] font-mono-num shrink-0">
                      {formatCompactCoins(b.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
