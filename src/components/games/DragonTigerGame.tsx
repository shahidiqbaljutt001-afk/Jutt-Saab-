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
      d="M20 92C16 70 22 44 38 30L30 14L48 22C58 15 72 15 84 23L98 14L91 33C105 46 106 68 95 85C86 98 71 104 56 103C38 102 25 99 20 92Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinejoin="round"
    />
    <path
      d="M36 42L52 49L40 57M84 42L68 49L80 57M41 72L51 66L60 72L69 66L79 72M54 32L60 18L66 32"
      stroke="currentColor"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M30 61L20 67M90 61L100 67M44 82C53 88 67 88 76 82"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
    />
  </svg>
);

const TigerCrestSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 120 120" className={className} fill="none" aria-hidden="true">
    <path
      d="M26 34L22 18L40 24C51 19 69 19 80 24L98 18L94 34C103 48 102 70 90 86C80 99 69 104 60 104C51 104 40 99 30 86C18 70 17 48 26 34Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinejoin="round"
    />
    <path
      d="M38 48L51 54L41 59M82 48L69 54L79 59M53 68L60 63L67 68L60 76L53 68ZM45 84L53 79L60 85L67 79L75 84"
      stroke="currentColor"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M60 28V41M47 32L53 41M73 32L67 41M24 58H34M86 58H96M26 71L36 68M94 71L84 68"
      stroke="currentColor"
      strokeWidth="2.8"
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
  const autoStateRef = useRef<AutoGamePublicState | null>(null);
  autoStateRef.current = autoState;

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

  const roundIdKey = autoState?.roundId ?? null;
  const roundStatusKey = autoState?.status ?? null;

  useEffect(() => {
    const current = autoStateRef.current;
    if (!current || !roundStatusKey) return;

    if (roundStatusKey === 'betting') {
      setCardsFlipped(false);
      setResultStage('none');
      return;
    }

    if (roundStatusKey === 'result') {
      const flipTimer = window.setTimeout(() => setCardsFlipped(true), 120);
      const beastTimer = window.setTimeout(() => setResultStage('beast'), 620);
      const summaryTimer = window.setTimeout(() => setResultStage('summary'), 1850);

      if (lastSettledRoundRef.current !== current.roundId) {
        lastSettledRoundRef.current = current.roundId;
        const myPayout = current.myBets.reduce((s, b) => s + (b.payout || 0), 0);
        const dtWinners = Array.isArray(current.result?.detail?.topWinners)
          ? (
              current.result.detail.topWinners as Array<{
                displayName?: string;
                avatarUrl?: string;
                payout?: number;
              }>
            ).filter((w) => w && typeof w.displayName === 'string' && Number(w.payout) > 0)
          : [];
        if (dtWinners.length > 0) {
          emitWinBanner({
            id: `dragontiger:${current.roundId}`,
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
        } else if (current.myBets.length > 0) {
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
  }, [roundIdKey, roundStatusKey]);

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
      setErrorMsg('Place a bet on Dragon, Tie, or Tiger first, then tap double bet!');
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
  const showDragonCardFace = Boolean((cardsFlipped || isResultPhase) && detail.dragonLabel);
  const showTigerCardFace = Boolean((cardsFlipped || isResultPhase) && detail.tigerLabel);

  return (
    <div className="relative flex flex-col h-full w-full rounded-[20px] overflow-x-hidden overflow-y-auto no-scrollbar border border-[#F59E0B]/45 bg-[#12071D] text-white shadow-[0_18px_45px_rgba(0,0,0,0.75)] select-none">
      <style>{`
        @keyframes dt-pop-in {
          0% { transform: scale(0.5); opacity: 0; }
          65% { transform: scale(1.06); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes dt-card-reveal {
          0% { transform: scaleX(0.08); opacity: 0.35; }
          100% { transform: scaleX(1); opacity: 1; }
        }
        @keyframes dt-chip-bounce {
          0% { transform: translateY(10px) scale(0.7); opacity: 0.4; }
          60% { transform: translateY(-3px) scale(1.08); opacity: 1; }
          100% { transform: translateY(0) scale(1); opacity: 1; }
        }
        .dt-beast-pop { animation: dt-pop-in 0.38s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
        .dt-card-reveal { animation: dt-card-reveal 0.32s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
        .dt-chip-bounce { animation: dt-chip-bounce 0.35s ease-out; }
      `}</style>

      {/* Split Fire & Ice Arena Ambient Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_28%,rgba(220,38,38,0.34),transparent_50%),radial-gradient(circle_at_82%_28%,rgba(37,99,235,0.34),transparent_50%),radial-gradient(circle_at_50%_75%,rgba(147,51,234,0.16),transparent_60%)]"
      />

      {/* Top Ornate Title Banner (Clean single-line header like video) */}
      <div className="relative z-10 shrink-0 px-2.5 pt-2 pb-1 space-y-1">
        <div className="relative flex items-center justify-center min-h-[28px]">
          <div className="px-3.5 py-0.5 rounded-full bg-gradient-to-r from-[#7F1D1D]/95 via-[#92400E]/95 to-[#1E3A8A]/95 border border-[#FDE047]/70 shadow-[0_0_16px_rgba(251,191,36,0.38)]">
            <span className="font-display text-xs sm:text-sm font-black tracking-wide whitespace-nowrap bg-gradient-to-b from-[#FEF9C3] via-[#FACC15] to-[#D97706] bg-clip-text text-transparent">
              Dragon and Tiger Slot
            </span>
          </div>

          <div className="absolute right-0 flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSoundOn((v) => !v)}
              title={soundOn ? 'Mute sound' : 'Unmute sound'}
              className="p-1 rounded-full bg-black/45 border border-white/15 text-[#FDE68A] hover:bg-white/15"
            >
              {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              title="Rules"
              className="p-1 rounded-full bg-black/45 border border-white/15 text-[#FDE68A] hover:bg-white/15"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                title="Close"
                className="p-1 rounded-full bg-black/45 border border-white/15 text-white hover:bg-rose-500/35"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between text-[10px] font-bold px-0.5">
          <span className="text-[#E9D5FF]">
            Current round:{' '}
            <span className="text-[#FDE047] font-mono-num">
              {(autoState?.roundNumber ?? 0).toLocaleString()}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 text-[#FDE047]">
            <span>Win:</span>
            <Coins className="w-3 h-3 text-[#FACC15]" />
            <span className="font-mono-num">{formatCompactCoins(myTotalPayout)}</span>
          </span>
        </div>
      </div>

      {/* Main Card Duel Arena (Always Visible above the result overlay) */}
      <div className="relative z-10 shrink-0 px-3 pt-0.5 pb-1.5">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          {/* Dragon Card */}
          <div className="flex flex-col items-center">
            {showDragonCardFace ? (
              <div
                className={`dt-card-reveal w-[64px] h-[86px] sm:w-[76px] sm:h-[100px] rounded-xl border-2 bg-gradient-to-b from-white to-[#F3F4F6] shadow-[0_8px_22px_rgba(0,0,0,0.55)] flex flex-col justify-between p-1.5 ${
                  isResultPhase && winnerChoice === 'dragon'
                    ? 'border-[#FDE047] ring-2 ring-[#FDE047] shadow-[0_0_20px_rgba(253,224,71,0.7)]'
                    : 'border-[#FCA5A5]'
                }`}
              >
                <div
                  className={`text-left text-lg sm:text-xl font-black leading-none ${
                    SUIT_META[detail.dragonSuit || 'hearts']?.colorClass || 'text-[#DC2626]'
                  }`}
                >
                  {detail.dragonLabel}
                </div>
                <div
                  className={`text-center text-3xl sm:text-4xl leading-none ${
                    SUIT_META[detail.dragonSuit || 'hearts']?.colorClass || 'text-[#DC2626]'
                  }`}
                >
                  {SUIT_META[detail.dragonSuit || 'hearts']?.symbol || '♥'}
                </div>
                <div className="text-right text-[8px] font-black text-rose-400 uppercase tracking-wider">
                  dragon
                </div>
              </div>
            ) : (
              <div className="w-[64px] h-[86px] sm:w-[76px] sm:h-[100px] rounded-xl border-2 border-[#FCA5A5]/85 bg-gradient-to-br from-[#B91C1C] via-[#7F1D1D] to-[#450A0A] shadow-[0_6px_18px_rgba(220,38,38,0.45)] flex items-center justify-center p-1">
                <div className="w-full h-full rounded-lg border border-[#FDE047]/55 bg-[repeating-linear-gradient(45deg,rgba(254,202,202,0.08)_0px,rgba(254,202,202,0.08)_4px,transparent_4px,transparent_8px)] flex flex-col items-center justify-center">
                  <span className="text-2xl leading-none drop-shadow">🐉</span>
                  <span className="mt-1 text-[8px] font-black uppercase tracking-widest text-[#FDE047]">
                    DRAGON
                  </span>
                </div>
              </div>
            )}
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

          {/* Tiger Card */}
          <div className="flex flex-col items-center">
            {showTigerCardFace ? (
              <div
                className={`dt-card-reveal w-[64px] h-[86px] sm:w-[76px] sm:h-[100px] rounded-xl border-2 bg-gradient-to-b from-white to-[#F3F4F6] shadow-[0_8px_22px_rgba(0,0,0,0.55)] flex flex-col justify-between p-1.5 ${
                  isResultPhase && winnerChoice === 'tiger'
                    ? 'border-[#FDE047] ring-2 ring-[#FDE047] shadow-[0_0_20px_rgba(253,224,71,0.7)]'
                    : 'border-[#93C5FD]'
                }`}
              >
                <div
                  className={`text-left text-lg sm:text-xl font-black leading-none ${
                    SUIT_META[detail.tigerSuit || 'spades']?.colorClass || 'text-[#111827]'
                  }`}
                >
                  {detail.tigerLabel}
                </div>
                <div
                  className={`text-center text-3xl sm:text-4xl leading-none ${
                    SUIT_META[detail.tigerSuit || 'spades']?.colorClass || 'text-[#111827]'
                  }`}
                >
                  {SUIT_META[detail.tigerSuit || 'spades']?.symbol || '♠'}
                </div>
                <div className="text-right text-[8px] font-black text-blue-500 uppercase tracking-wider">
                  tiger
                </div>
              </div>
            ) : (
              <div className="w-[64px] h-[86px] sm:w-[76px] sm:h-[100px] rounded-xl border-2 border-[#93C5FD]/85 bg-gradient-to-br from-[#2563EB] via-[#1E3A8A] to-[#0F172A] shadow-[0_6px_18px_rgba(37,99,235,0.45)] flex items-center justify-center p-1">
                <div className="w-full h-full rounded-lg border border-[#FDE047]/55 bg-[repeating-linear-gradient(45deg,rgba(147,197,253,0.08)_0px,rgba(147,197,253,0.08)_4px,transparent_4px,transparent_8px)] flex flex-col items-center justify-center">
                  <span className="text-2xl leading-none drop-shadow">🐯</span>
                  <span className="mt-1 text-[8px] font-black uppercase tracking-widest text-[#FDE047]">
                    TIGER
                  </span>
                </div>
              </div>
            )}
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

      {/* Lower Interactive Stage (Betting Pads + Chips + Result Overlay scoped BELOW cards!) */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col">
        {/* 3 Video-Style Betting Pads (Dragon x2.0 | Tie x45.0 | Tiger x2.0) */}
        <div className="flex-1 min-h-0 px-2.5 pb-1.5 flex flex-col justify-between gap-1.5">
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2 flex-1 min-h-[140px]">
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
                  <WatermarkIcon
                    className={`pointer-events-none absolute inset-0 m-auto w-24 h-24 sm:w-28 sm:h-28 ${pad.watermarkColor} opacity-25`}
                  />

                  <span
                    className={`relative z-10 px-2.5 py-[1px] rounded-full border text-[10px] font-black lowercase tracking-wide ${pad.badgeClass}`}
                  >
                    {pad.label}
                  </span>

                  <div className="relative z-10 flex flex-wrap items-center justify-center gap-1 my-1 min-h-[36px]">
                    {tokens.slice(0, 8).map((tok) => (
                      <span
                        key={tok.id}
                        className={`dt-chip-bounce w-5 h-5 sm:w-6 sm:h-6 rounded-full border ${pad.chipBg} text-[8px] font-black text-white inline-flex items-center justify-center shadow`}
                      >
                        {tok.label}
                      </span>
                    ))}
                  </div>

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
          <div className="mx-2.5 mb-1 px-2.5 py-1 rounded-lg bg-rose-600/85 border border-rose-300 text-[10px] font-bold text-white text-center">
            {errorMsg}
          </div>
        )}

        {/* Bottom Balance + 5 Casino Chips + "double bet" */}
        <div className="shrink-0 px-2.5 pb-2 pt-1.5 bg-gradient-to-t from-[#090312] via-[#130722]/95 to-transparent border-t border-[#F59E0B]/30 space-y-1.5">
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

        {/* Result Showcase scoped ONLY to lower area so top cards stay 100% visible */}
        {showResultOverlay && autoState?.result && (
          <div
            onClick={() => setDismissedRoundId(autoState.roundId)}
            className="absolute inset-0 z-30 flex flex-col items-center justify-between rounded-t-2xl bg-black/75 backdrop-blur-[2px] p-3 cursor-pointer"
          >
            {resultStage === 'beast' && (
              <div className="my-auto flex flex-col items-center dt-beast-pop">
                <div
                  className={`w-28 h-28 rounded-full flex items-center justify-center ${
                    winnerChoice === 'dragon'
                      ? 'bg-red-950/60 shadow-[0_0_50px_rgba(239,68,68,0.85)]'
                      : winnerChoice === 'tiger'
                        ? 'bg-blue-950/60 shadow-[0_0_50px_rgba(59,130,246,0.85)]'
                        : 'bg-amber-950/60 shadow-[0_0_50px_rgba(250,204,21,0.85)]'
                  }`}
                >
                  {winnerChoice === 'dragon' ? (
                    <DragonCrestSvg className="w-24 h-24 text-[#FCA5A5]" />
                  ) : winnerChoice === 'tiger' ? (
                    <TigerCrestSvg className="w-24 h-24 text-[#93C5FD]" />
                  ) : (
                    <TieCrestSvg className="w-24 h-24 text-[#FEF08A]" />
                  )}
                </div>
                <div className="mt-2 px-5 py-1 rounded-full bg-gradient-to-r from-[#F59E0B] via-[#FEF08A] to-[#D97706] text-[#1A0826] text-xs font-black uppercase tracking-widest shadow-xl">
                  {winnerChoice === 'dragon'
                    ? 'Dragon Wins!'
                    : winnerChoice === 'tiger'
                      ? 'Tiger Wins!'
                      : 'Tie 45× Wins!'}
                </div>
              </div>
            )}

            {resultStage === 'summary' && (
              <>
                <div className="my-auto flex flex-col items-center text-center dt-beast-pop">
                  {myTotalStake === 0 ? (
                    <>
                      <div className="text-5xl leading-none drop-shadow-[0_6px_18px_rgba(0,0,0,0.65)]">
                        😢
                      </div>
                      <p className="mt-2 px-4 py-1 rounded-full bg-black/60 border border-white/15 text-xs font-bold text-white">
                        I didn&apos;t guess this round.
                      </p>
                    </>
                  ) : myTotalPayout > 0 ? (
                    <div className="px-5 py-2.5 rounded-2xl bg-gradient-to-b from-[#10B981]/30 to-[#064E3B]/75 border-2 border-[#34D399] shadow-[0_0_26px_rgba(16,185,129,0.5)]">
                      <div className="text-2xl leading-none">🏆</div>
                      <div className="mt-1 text-sm font-black text-[#6EE7B7]">
                        WON +{formatCompactCoins(myTotalPayout)} Coins!
                      </div>
                    </div>
                  ) : (
                    <div className="px-5 py-2.5 rounded-2xl bg-gradient-to-b from-[#F43F5E]/25 to-[#4C0519]/75 border border-[#FB7185]/60">
                      <div className="text-2xl leading-none">😔</div>
                      <div className="mt-1 text-xs font-black text-[#FDA4AF]">
                        Lost -{formatCompactCoins(myTotalStake)} Coins
                      </div>
                    </div>
                  )}
                </div>

                {podiumWinners.length > 0 && (
                  <div className="w-full max-w-sm grid grid-cols-3 items-end gap-2 pt-1">
                    {[
                      { idx: 1, label: 'top2', ring: 'border-slate-300', crown: 'text-slate-200', lift: '' },
                      { idx: 0, label: 'top1', ring: 'border-[#FACC15]', crown: 'text-[#FDE047]', lift: '-translate-y-1.5' },
                      { idx: 2, label: 'top3', ring: 'border-amber-600', crown: 'text-amber-400', lift: '' },
                    ].map((slot) => {
                      const w = podiumWinners[slot.idx];
                      if (!w) return <div key={slot.label} />;
                      return (
                        <div key={slot.label} className={`flex flex-col items-center text-center ${slot.lift}`}>
                          <Crown className={`w-3.5 h-3.5 ${slot.crown} mb-0.5`} />
                          <div
                            className={`w-9 h-9 rounded-full border-2 ${slot.ring} bg-[#1E0B36] overflow-hidden flex items-center justify-center text-[10px] font-black text-white shadow-lg`}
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
                          <span className="mt-0.5 text-[9px] font-black text-[#FDE047] uppercase">
                            {slot.label}
                          </span>
                          <span className="text-[9px] font-bold text-white truncate max-w-[85px]">
                            {w.displayName}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-[9px] font-black text-[#FDE047] font-mono-num">
                            <Coins className="w-2.5 h-2.5" />
                            {Math.floor(w.payout).toLocaleString()}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-1 text-[9px] text-white/60">
                  Tap to continue ({secondsLeft}s)
                </div>
              </>
            )}
          </div>
        )}
      </div>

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
