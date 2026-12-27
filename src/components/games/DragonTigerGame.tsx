import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Coins,
  Crown,
  FileText,
  HelpCircle,
  Users,
  Volume2,
  VolumeX,
  Wifi,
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
  userName?: string;
  userAvatar?: string;
}

const DEFAULT_CHIPS = [50_000, 300_000, 900_000, 3_000_000, 15_000_000];
const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

interface ParsedCard {
  label: string;
  symbol: '♠' | '♥' | '♦' | '♣';
  isRed: boolean;
}

function normalizeSuit(raw?: string): { symbol: '♠' | '♥' | '♦' | '♣'; isRed: boolean } {
  const s = (raw || '').trim().toLowerCase();
  if (s === '♥' || s === 'hearts' || s === 'heart' || s === 'h') {
    return { symbol: '♥', isRed: true };
  }
  if (s === '♦' || s === 'diamonds' || s === 'diamond' || s === 'd') {
    return { symbol: '♦', isRed: true };
  }
  if (s === '♣' || s === 'clubs' || s === 'club' || s === 'c') {
    return { symbol: '♣', isRed: false };
  }
  return { symbol: '♠', isRed: false };
}

function parseCardFromDetail(
  cardObj: unknown,
  legacyLabel?: string,
  legacySuit?: string
): ParsedCard | null {
  if (cardObj && typeof cardObj === 'object') {
    const obj = cardObj as { rank?: number; suit?: string; label?: string };
    const rankNum = typeof obj.rank === 'number' ? obj.rank : 0;
    const label =
      (typeof obj.label === 'string' && obj.label.trim()) ||
      (rankNum >= 1 && rankNum <= 13 ? RANK_LABELS[rankNum - 1] : '');
    if (label) {
      const suitInfo = normalizeSuit(obj.suit);
      return { label, ...suitInfo };
    }
  }
  if (typeof legacyLabel === 'string' && legacyLabel.trim()) {
    const suitInfo = normalizeSuit(legacySuit);
    return { label: legacyLabel.trim(), ...suitInfo };
  }
  return null;
}

function parseCardsFromSummary(summary?: string): {
  dragon: ParsedCard | null;
  tiger: ParsedCard | null;
} {
  if (!summary) return { dragon: null, tiger: null };
  const m = summary.match(/\(([A0-9JQK]+)([♠♥♣♦])\s*(?:vs|=)\s*([A0-9JQK]+)([♠♥♣♦])\)/i);
  if (!m) return { dragon: null, tiger: null };
  return {
    dragon: { label: m[1].toUpperCase(), ...normalizeSuit(m[2]) },
    tiger: { label: m[3].toUpperCase(), ...normalizeSuit(m[4]) },
  };
}

function formatCompactCoins(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) {
    const val = n / 1_000_000;
    return `${Number.isInteger(val) ? val : Number(val.toFixed(2))}M`;
  }
  if (n >= 1_000) {
    const val = n / 1_000;
    return `${Number.isInteger(val) ? val : Number(val.toFixed(1))}K`;
  }
  return Math.floor(n).toLocaleString();
}

function getChipStyle(amount: number): {
  ring: string;
  face: string;
  text: string;
  label: string;
} {
  const label = formatCompactCoins(amount);
  if (amount >= 10_000_000) {
    return {
      ring: 'border-[#FEF08A] bg-gradient-to-b from-[#F59E0B] via-[#D97706] to-[#92400E]',
      face: 'bg-gradient-to-b from-[#FDE047] to-[#D97706]',
      text: 'text-[#451A03]',
      label,
    };
  }
  if (amount >= 1_000_000) {
    return {
      ring: 'border-[#FED7AA] bg-gradient-to-b from-[#FB923C] via-[#EA580C] to-[#9A3412]',
      face: 'bg-gradient-to-b from-[#FB923C] to-[#C2410C]',
      text: 'text-white',
      label,
    };
  }
  if (amount >= 300_000) {
    return {
      ring: 'border-[#E9D5FF] bg-gradient-to-b from-[#A855F7] via-[#7E22CE] to-[#4C1D95]',
      face: 'bg-gradient-to-b from-[#C084FC] to-[#7E22CE]',
      text: 'text-white',
      label,
    };
  }
  if (amount >= 50_000) {
    return {
      ring: 'border-[#BFDBFE] bg-gradient-to-b from-[#60A5FA] via-[#2563EB] to-[#1E3A8A]',
      face: 'bg-gradient-to-b from-[#60A5FA] to-[#1D4ED8]',
      text: 'text-white',
      label,
    };
  }
  if (amount >= 10_000) {
    return {
      ring: 'border-[#BBF7D0] bg-gradient-to-b from-[#4ADE80] via-[#16A34A] to-[#14532D]',
      face: 'bg-gradient-to-b from-[#4ADE80] to-[#15803D]',
      text: 'text-white',
      label,
    };
  }
  return {
    ring: 'border-[#A5F3FC] bg-gradient-to-b from-[#22D3EE] via-[#0891B2] to-[#164E63]',
    face: 'bg-gradient-to-b from-[#22D3EE] to-[#0E7490]',
    text: 'text-white',
    label,
  };
}

function hashSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const SafeCircleAvatar: React.FC<{
  src?: string;
  name: string;
  className?: string;
}> = ({ src, name, className = 'w-7 h-7' }) => {
  const [failed, setFailed] = useState(false);
  const initial = (name || 'P').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 1).toUpperCase() || 'P';

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${className} rounded-full bg-gradient-to-br from-[#FDE047] via-[#D97706] to-[#7C2D12] flex items-center justify-center text-[10px] font-black text-[#1E0A0A] shrink-0`}
      >
        {initial}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      onError={() => setFailed(true)}
      className={`${className} rounded-full object-cover shrink-0 bg-[#1A0B2E]`}
    />
  );
};

const DragonWatermarkSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 120 120" className={className} fill="none" aria-hidden="true">
    <path
      d="M22 92C16 70 22 44 39 30L30 14L49 22C60 15 74 16 86 24L99 15L92 34C106 47 107 69 95 86C85 99 70 105 55 104C38 103 26 99 22 92Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="3"
    />
    <path
      d="M42 52L54 45L50 58L42 52ZM78 52L66 45L70 58L78 52ZM46 74C54 81 66 81 74 74"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
    />
  </svg>
);

const TigerWatermarkSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 120 120" className={className} fill="none" aria-hidden="true">
    <path
      d="M28 40L21 20L42 30C54 24 66 24 78 30L99 20L92 40C101 52 101 73 91 88C81 100 68 105 60 105C52 105 39 100 29 88C19 73 19 52 28 40Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="3"
    />
    <path
      d="M40 54L50 50L48 59L40 54ZM80 54L70 50L72 59L80 54ZM48 73L60 66L72 73M60 66V83M49 85C55 89 65 89 71 85"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
    />
  </svg>
);

const TieWatermarkSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 120 120" className={className} fill="none" aria-hidden="true">
    <circle cx="60" cy="60" r="39" stroke="currentColor" strokeWidth="3" strokeOpacity="0.45" />
    <path
      d="M60 28V88M34 45H86M34 45L26 66H42L34 45ZM86 45L78 66H94L86 45ZM44 90H76"
      stroke="currentColor"
      strokeWidth="3.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const RoaringBeastBurst: React.FC<{ winner: 'dragon' | 'tiger' | 'tie' }> = ({ winner }) => {
  const isDragon = winner === 'dragon';
  const isTiger = winner === 'tiger';
  return (
    <div className="relative flex flex-col items-center justify-center">
      <div
        className={`relative w-36 h-36 sm:w-44 sm:h-44 rounded-full flex items-center justify-center ${
          isDragon
            ? 'bg-[radial-gradient(circle,rgba(251,146,60,0.85)_0%,rgba(220,38,38,0.65)_48%,transparent_72%)]'
            : isTiger
              ? 'bg-[radial-gradient(circle,rgba(125,211,252,0.92)_0%,rgba(37,99,235,0.72)_48%,transparent_72%)]'
              : 'bg-[radial-gradient(circle,rgba(254,240,138,0.92)_0%,rgba(217,119,6,0.72)_48%,transparent_72%)]'
        }`}
      >
        <div
          className={`absolute inset-2 rounded-full border-2 animate-ping opacity-35 ${
            isDragon ? 'border-[#FDBA74]' : isTiger ? 'border-[#7DD3FC]' : 'border-[#FEF08A]'
          }`}
        />
        <svg viewBox="0 0 140 140" className="w-32 h-32 sm:w-36 sm:h-36 drop-shadow-[0_0_22px_rgba(255,255,255,0.55)]">
          <defs>
            <radialGradient id="dt-beast-core" cx="50%" cy="45%" r="55%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
              <stop
                offset="55%"
                stopColor={isDragon ? '#FB923C' : isTiger ? '#38BDF8' : '#FACC15'}
                stopOpacity="0.95"
              />
              <stop
                offset="100%"
                stopColor={isDragon ? '#991B1B' : isTiger ? '#1D4ED8' : '#92400E'}
                stopOpacity="0.9"
              />
            </radialGradient>
          </defs>
          {isDragon ? (
            <g>
              <path
                d="M25 96C16 66 24 38 45 25L33 10L56 18C66 11 79 11 91 19L108 10L99 31C116 47 117 75 103 95C91 112 75 119 60 118C44 117 31 109 25 96Z"
                fill="url(#dt-beast-core)"
                stroke="#FEF08A"
                strokeWidth="2.5"
              />
              <path
                d="M42 52L58 46L54 60L42 52ZM98 52L82 46L86 60L98 52Z"
                fill="#FEF9C3"
              />
              <path
                d="M48 80C56 71 84 71 92 80C86 96 76 105 70 105C64 105 54 96 48 80Z"
                fill="#450A0A"
                stroke="#FDBA74"
                strokeWidth="2"
              />
              <path d="M55 81L59 90L63 81M77 81L81 90L85 81" stroke="#FFFBEB" strokeWidth="2.2" strokeLinecap="round" />
            </g>
          ) : isTiger ? (
            <g>
              <path
                d="M32 39L24 14L49 27C62 20 78 20 91 27L116 14L108 39C120 55 120 82 106 100C94 115 79 121 70 121C61 121 46 115 34 100C20 82 20 55 32 39Z"
                fill="url(#dt-beast-core)"
                stroke="#E0F2FE"
                strokeWidth="2.5"
              />
              <path
                d="M45 55L59 50L56 62L45 55ZM95 55L81 50L84 62L95 55Z"
                fill="#FFFFFF"
              />
              <path d="M62 34L70 46L78 34M35 66H48M92 66H105" stroke="#0C4A6E" strokeWidth="3" strokeLinecap="round" />
              <path
                d="M51 82C60 72 80 72 89 82C84 100 76 108 70 108C64 108 56 100 51 82Z"
                fill="#082F49"
                stroke="#BAE6FD"
                strokeWidth="2"
              />
              <path d="M56 82L60 93L64 82M76 82L80 93L84 82" stroke="#FFFFFF" strokeWidth="2.3" strokeLinecap="round" />
            </g>
          ) : (
            <g>
              <circle cx="70" cy="70" r="46" fill="url(#dt-beast-core)" stroke="#FEF9C3" strokeWidth="3" />
              <path
                d="M70 34V100M40 52H100M40 52L30 76H50L40 52ZM100 52L90 76H110L100 52ZM50 102H90"
                stroke="#451A03"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          )}
        </svg>
      </div>
      <div
        className={`-mt-3 px-4 py-1 rounded-full border text-xs font-black tracking-wider uppercase shadow-lg ${
          isDragon
            ? 'bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#991B1B] border-[#FDE047] text-white'
            : isTiger
              ? 'bg-gradient-to-r from-[#1D4ED8] via-[#0284C7] to-[#1E3A8A] border-[#7DD3FC] text-white'
              : 'bg-gradient-to-r from-[#F59E0B] via-[#EAB308] to-[#B45309] border-[#FEF9C3] text-[#291303]'
        }`}
      >
        {isDragon ? 'Dragon Wins!' : isTiger ? 'Tiger Wins!' : 'Tie · 45×!'}
      </div>
    </div>
  );
};

export const DragonTigerGame: React.FC<DragonTigerGameProps> = ({
  coins,
  onBalanceChange,
  onExit,
  userName,
  userAvatar,
}) => {
  const [autoState, setAutoState] = useState<AutoGamePublicState | null>(null);
  const [selectedChip, setSelectedChip] = useState<number>(50_000);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [pingMs, setPingMs] = useState<number>(38);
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
  const [resultStage, setResultStage] = useState<'none' | 'drawing' | 'beast' | 'summary'>('none');
  const [dismissedRoundId, setDismissedRoundId] = useState<string | null>(null);
  const [betPulseChoice, setBetPulseChoice] = useState<'dragon' | 'tie' | 'tiger' | null>(null);
  const [showSplash, setShowSplash] = useState(true);

  const lastRoundBetsRef = useRef<Array<{ choice: 'dragon' | 'tie' | 'tiger'; amount: number }>>([]);
  const currentRoundStakesRef = useRef<Record<'dragon' | 'tie' | 'tiger', number>>({
    dragon: 0,
    tie: 0,
    tiger: 0,
  });
  const lastSettledRoundRef = useRef<string | null>(null);
  const autoStateRef = useRef<AutoGamePublicState | null>(null);
  autoStateRef.current = autoState;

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
    const t = window.setTimeout(() => setShowSplash(false), 650);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      const t0 = performance.now();
      try {
        const res = await fetchAutoGameState('dragontiger');
        if (!active) return;
        const rtt = Math.max(12, Math.min(250, Math.round(performance.now() - t0)));
        setPingMs(rtt);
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
      const prevStakes = currentRoundStakesRef.current;
      const saved: Array<{ choice: 'dragon' | 'tie' | 'tiger'; amount: number }> = [];
      (['dragon', 'tie', 'tiger'] as const).forEach((c) => {
        if (prevStakes[c] > 0) saved.push({ choice: c, amount: prevStakes[c] });
      });
      if (saved.length > 0 && current.myBets.length === 0) {
        lastRoundBetsRef.current = saved;
      }
      currentRoundStakesRef.current = { dragon: 0, tie: 0, tiger: 0 };
      setCardsFlipped(false);
      setResultStage('none');
      return;
    }

    if (roundStatusKey === 'result') {
      const myRoundMap = { dragon: 0, tie: 0, tiger: 0 };
      for (const b of current.myBets) {
        if (b.choice === 'dragon' || b.choice === 'tie' || b.choice === 'tiger') {
          myRoundMap[b.choice] += b.amount;
        }
      }
      currentRoundStakesRef.current = myRoundMap;

      const resultDurationMs = Math.max(2800, current.resultEndsAt - current.bettingEndsAt);
      const drawAt = 160;
      const beastAt = Math.min(620, Math.round(resultDurationMs * 0.16));
      const summaryAt = Math.max(1750, Math.round(resultDurationMs * 0.52));

      setCardsFlipped(true);
      const drawTimer = window.setTimeout(() => setResultStage('drawing'), drawAt);
      const beastTimer = window.setTimeout(() => setResultStage('beast'), beastAt);
      const summaryTimer = window.setTimeout(() => setResultStage('summary'), summaryAt);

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
        window.clearTimeout(drawTimer);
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
    const map: Record<
      'dragon' | 'tie' | 'tiger',
      Array<{ id: string; amount: number; xPct: number; yPct: number }>
    > = {
      dragon: [],
      tie: [],
      tiger: [],
    };
    if (!autoState) return map;
    for (const bet of autoState.recentBets) {
      const c = bet.choice as 'dragon' | 'tie' | 'tiger';
      if (map[c] && map[c].length < 18) {
        const seed = hashSeed(bet.id);
        const xPct = 14 + (seed % 72);
        const yPct = 18 + ((seed >>> 8) % 62);
        map[c].push({
          id: bet.id,
          amount: bet.amount,
          xPct,
          yPct,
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

  const topFivePlayers = useMemo(() => {
    const detailWinners = Array.isArray(autoState?.result?.detail?.topWinners)
      ? (
          autoState!.result!.detail.topWinners as Array<{
            userId?: string;
            displayName?: string;
            avatarUrl?: string;
            payout?: number;
          }>
        )
      : [];
    const seen = new Set<string>();
    const list: Array<{ key: string; displayName: string; avatarUrl?: string }> = [];

    for (const w of detailWinners) {
      const name = (w.displayName || '').trim();
      const key = w.userId || name;
      if (!name || seen.has(key)) continue;
      seen.add(key);
      list.push({ key, displayName: name, avatarUrl: w.avatarUrl });
      if (list.length >= 5) return list;
    }

    const sortedBets = [...(autoState?.recentBets ?? [])].sort((a, b) => b.amount - a.amount);
    for (const b of sortedBets) {
      const key = b.userId || b.displayName;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ key, displayName: b.displayName, avatarUrl: b.avatarUrl });
      if (list.length >= 5) break;
    }
    return list;
  }, [autoState]);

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
    window.setTimeout(() => setBetPulseChoice((prev) => (prev === choice ? null : prev)), 380);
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

  const handleRepeatOrDouble = async () => {
    if (!autoState || autoState.status !== 'betting' || busy) return;

    const repeatEntries =
      lastRoundBetsRef.current.length > 0 && myTotalStake === 0
        ? lastRoundBetsRef.current
        : (['dragon', 'tie', 'tiger'] as const)
            .filter((c) => (myBetByChoice[c] || 0) > 0)
            .map((c) => ({ choice: c, amount: myBetByChoice[c] }));

    if (repeatEntries.length === 0) {
      setErrorMsg('Select a chip and tap Dragon, Tie, or Tiger first!');
      window.setTimeout(() => setErrorMsg(null), 2200);
      return;
    }

    const needed = repeatEntries.reduce((sum, e) => sum + e.amount, 0);
    if (coins < needed) {
      setErrorMsg(`Need ${formatCompactCoins(needed)} coins to repeat bet.`);
      window.setTimeout(() => setErrorMsg(null), 2400);
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    playTone(720, 0.09, 'triangle', 0.08);
    try {
      for (const entry of repeatEntries) {
        const res = await placeAutoGameBetApi('dragontiger', {
          choice: entry.choice,
          amount: entry.amount,
          clientRequestId: `dt-rep-${entry.choice}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        });
        setAutoState(res.state);
        onBalanceChange(res.user.coins);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Repeat bet failed');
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
    dragonCard?: { rank?: number; suit?: string; label?: string };
    tigerCard?: { rank?: number; suit?: string; label?: string };
    winner?: 'dragon' | 'tiger' | 'tie';
    winningChoice?: 'dragon' | 'tiger' | 'tie';
    dragonLabel?: string;
    dragonSuit?: string;
    tigerLabel?: string;
    tigerSuit?: string;
    topWinners?: Array<{
      userId?: string;
      displayName: string;
      avatarUrl?: string;
      choice?: string;
      payout: number;
    }>;
  };

  const summaryParsed = useMemo(
    () => parseCardsFromSummary(autoState?.result?.summary),
    [autoState?.result?.summary]
  );

  const dragonCard =
    parseCardFromDetail(detail.dragonCard, detail.dragonLabel, detail.dragonSuit) ??
    summaryParsed.dragon;
  const tigerCard =
    parseCardFromDetail(detail.tigerCard, detail.tigerLabel, detail.tigerSuit) ??
    summaryParsed.tiger;

  const winnerChoice = (detail.winner ??
    detail.winningChoice ??
    (autoState?.result?.winningChoices?.[0] as 'dragon' | 'tiger' | 'tie' | undefined)) as
    | 'dragon'
    | 'tiger'
    | 'tie'
    | undefined;

  const isResultPhase = autoState?.status === 'result' && Boolean(autoState.result);
  const showDragonCardFace = Boolean((cardsFlipped || isResultPhase) && dragonCard);
  const showTigerCardFace = Boolean((cardsFlipped || isResultPhase) && tigerCard);
  const showSettlementModal =
    isResultPhase && resultStage === 'summary' && dismissedRoundId !== autoState?.roundId;

  const dragonMult = autoState?.choices?.find((c) => c.id === 'dragon')?.multiplierLabel || 'X2';
  const tieMult = autoState?.choices?.find((c) => c.id === 'tie')?.multiplierLabel || 'X45';
  const tigerMult = autoState?.choices?.find((c) => c.id === 'tiger')?.multiplierLabel || 'X2';
  const podiumWinners = (detail.topWinners ?? []).filter((w) => Number(w.payout) > 0).slice(0, 3);
  const selfName = autoState?.myBets?.[0]?.displayName || userName || 'You';
  const selfAvatar = autoState?.myBets?.[0]?.avatarUrl || userAvatar;

  return (
    <div className="relative flex flex-col h-full w-full rounded-[20px] overflow-hidden border border-[#F59E0B]/55 bg-[#190409] text-white shadow-[0_18px_45px_rgba(0,0,0,0.85)] select-none">
      <style>{`
        @keyframes dt-card-zoom-flip {
          0% { transform: scaleX(0.12) scale(0.92); opacity: 0.45; }
          60% { transform: scaleX(1.03) scale(1.16); opacity: 1; }
          100% { transform: scaleX(1) scale(1.12); opacity: 1; }
        }
        @keyframes dt-beast-roar {
          0% { transform: scale(0.38); opacity: 0; }
          65% { transform: scale(1.08); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes dt-chip-drop {
          0% { transform: translate(-50%, -68%) scale(1.25); opacity: 0.45; }
          100% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
        }
        .dt-card-face-reveal {
          animation: dt-card-zoom-flip 0.36s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .dt-beast-roar {
          animation: dt-beast-roar 0.38s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .dt-chip-drop {
          animation: dt-chip-drop 0.25s ease-out forwards;
        }
      `}</style>

      {/* Split Fire (Dragon) & Ice (Tiger) Arena Background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(105deg,rgba(153,27,27,0.82)_0%,rgba(234,88,12,0.52)_34%,rgba(15,23,42,0.7)_50%,rgba(29,78,216,0.58)_68%,rgba(14,116,144,0.75)_100%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_26%,rgba(251,146,60,0.48),transparent_44%),radial-gradient(circle_at_85%_26%,rgba(56,189,248,0.48),transparent_44%),linear-gradient(180deg,rgba(0,0,0,0.28)_0%,rgba(20,4,10,0.78)_45%,rgba(24,4,8,0.96)_100%)]"
      />

      {/* Quick Fire vs Ice Loading Splash */}
      {(showSplash || !autoState) && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[linear-gradient(115deg,#7F1D1D_0%,#EA580C_38%,#0F172A_52%,#1D4ED8_72%,#0369A1_100%)]">
          <div className="flex items-center gap-6">
            <div className="flex flex-col items-center">
              <DragonWatermarkSvg className="w-24 h-24 text-[#FDBA74] drop-shadow-[0_0_24px_rgba(251,146,60,0.9)]" />
              <span className="mt-1 font-display text-lg font-black tracking-widest text-[#FDE047]">
                DRAGON
              </span>
            </div>
            <span className="font-display text-3xl font-black italic text-white drop-shadow-[0_0_16px_rgba(253,224,71,0.85)]">
              VS
            </span>
            <div className="flex flex-col items-center">
              <TigerWatermarkSvg className="w-24 h-24 text-[#7DD3FC] drop-shadow-[0_0_24px_rgba(56,189,248,0.9)]" />
              <span className="mt-1 font-display text-lg font-black tracking-widest text-[#BAE6FD]">
                TIGER
              </span>
            </div>
          </div>
          <div className="mt-6 w-48 h-2 rounded-full bg-black/55 border border-[#FDE047]/60 overflow-hidden">
            <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-[#F97316] via-[#FDE047] to-[#38BDF8] animate-pulse" />
          </div>
          <span className="mt-2 text-xs font-bold tracking-wider text-[#FEF3C7]">Loading...</span>
        </div>
      )}

      {/* Top Row: Controls + TOP5 Avatars */}
      <div className="relative z-20 shrink-0 px-2.5 pt-2 pb-1">
        <div className="flex items-start justify-between gap-1.5">
          {/* Left Action Buttons */}
          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                title="Back"
                className="w-7 h-7 rounded-full bg-[#3B1010]/85 border border-[#F59E0B]/70 text-[#FDE047] flex items-center justify-center shadow hover:scale-105 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowRankingModal(true)}
              title="Players"
              className="w-7 h-7 rounded-full bg-[#3B1010]/85 border border-[#F59E0B]/70 text-[#FDE047] flex items-center justify-center shadow hover:scale-105 transition"
            >
              <Users className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Center TOP5 */}
          <div className="flex-1 min-w-0 flex flex-col items-center">
            <span className="text-[10px] font-black tracking-widest text-[#FDE047] drop-shadow">
              TOP5
            </span>
            <div className="mt-0.5 flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
              {topFivePlayers.map((p) => (
                <div key={p.key} className="flex flex-col items-center w-9 shrink-0">
                  <div className="p-[1.5px] rounded-full bg-gradient-to-b from-[#FEF08A] to-[#B45309]">
                    <SafeCircleAvatar src={p.avatarUrl} name={p.displayName} className="w-6 h-6" />
                  </div>
                  <span className="mt-0.5 w-full text-center text-[8px] text-white/85 truncate leading-none">
                    {p.displayName}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Right Action Buttons */}
          <div className="flex items-center gap-1 shrink-0 pt-0.5">
            <button
              type="button"
              onClick={() => setSoundOn((v) => !v)}
              title={soundOn ? 'Mute' : 'Unmute'}
              className="w-7 h-7 rounded-full bg-[#3B1010]/85 border border-[#F59E0B]/70 text-[#FDE047] flex items-center justify-center shadow hover:scale-105 transition"
            >
              {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => void openHistoryModal()}
              title="My History"
              className="w-7 h-7 rounded-full bg-[#3B1010]/85 border border-[#F59E0B]/70 text-[#FDE047] flex items-center justify-center shadow hover:scale-105 transition"
            >
              <FileText className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              title="Rules"
              className="w-7 h-7 rounded-full bg-[#3B1010]/85 border border-[#F59E0B]/70 text-[#FDE047] flex items-center justify-center shadow hover:scale-105 transition"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Card Arena (Cards ALWAYS Stay Clearly Visible Above Result Burst!) */}
      <div className="relative z-20 shrink-0 px-3 pt-1 pb-1.5">
        {/* Ping Badge on right */}
        <div className="absolute right-2.5 top-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/50 border border-emerald-400/35 text-[9px] font-bold text-emerald-300">
          <Wifi className="w-2.5 h-2.5" />
          <span className="font-mono-num">{pingMs}ms</span>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          {/* Dragon Card Slot */}
          <div className="flex flex-col items-center justify-center min-h-[104px] sm:min-h-[118px]">
            {showDragonCardFace && dragonCard ? (
              <div
                className={`dt-card-face-reveal relative w-[64px] h-[90px] sm:w-[76px] sm:h-[106px] rounded-xl bg-white border-2 p-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.7)] flex flex-col justify-between ${
                  isResultPhase && winnerChoice === 'dragon'
                    ? 'border-[#FDE047] ring-2 ring-[#FDE047] shadow-[0_0_24px_rgba(253,224,71,0.85)]'
                    : 'border-white'
                }`}
              >
                <div
                  className={`flex flex-col items-start leading-none ${
                    dragonCard.isRed ? 'text-[#DC2626]' : 'text-[#0F172A]'
                  }`}
                >
                  <span className="text-lg sm:text-xl font-black tracking-tight">
                    {dragonCard.label}
                  </span>
                  <span className="text-xs sm:text-sm leading-none mt-0.5">{dragonCard.symbol}</span>
                </div>
                <div
                  className={`self-center text-4xl sm:text-5xl leading-none pb-1 ${
                    dragonCard.isRed ? 'text-[#DC2626]' : 'text-[#0F172A]'
                  }`}
                >
                  {dragonCard.symbol}
                </div>
              </div>
            ) : (
              <div className="w-[64px] h-[90px] sm:w-[76px] sm:h-[106px] rounded-xl border-2 border-[#FCA5A5] bg-gradient-to-br from-[#DC2626] via-[#991B1B] to-[#450A0A] p-1 shadow-[0_8px_22px_rgba(220,38,38,0.55)]">
                <div className="w-full h-full rounded-lg border border-[#FDE047]/65 bg-[repeating-linear-gradient(45deg,rgba(254,226,226,0.14)_0px,rgba(254,226,226,0.14)_3px,transparent_3px,transparent_7px)] flex items-center justify-center">
                  <div className="w-8 h-8 rounded-full border border-[#FDE047]/70 bg-[#7F1D1D]/85 flex items-center justify-center">
                    <span className="text-lg leading-none">🐉</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Center Golden Alarm Clock Countdown */}
          <div className="flex flex-col items-center justify-center px-1">
            {autoState?.status === 'betting' ? (
              <div className="relative flex flex-col items-center">
                <div className="flex items-center justify-between w-12 -mb-2 px-0.5">
                  <span className="w-3.5 h-2.5 rounded-t-full bg-gradient-to-b from-[#FEF08A] to-[#D97706] border border-[#FFFBEB]/60 -rotate-12" />
                  <span className="w-3.5 h-2.5 rounded-t-full bg-gradient-to-b from-[#FEF08A] to-[#D97706] border border-[#FFFBEB]/60 rotate-12" />
                </div>
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-b from-[#FDE047] via-[#F97316] to-[#B45309] p-[3px] shadow-[0_0_20px_rgba(251,191,36,0.6)]">
                  <div className="w-full h-full rounded-full bg-gradient-to-b from-[#FFFBEB] to-[#FEF3C7] border border-[#D97706]/50 flex items-center justify-center">
                    <span className="text-xl sm:text-2xl font-black text-[#451A03] font-mono-num leading-none">
                      {secondsLeft}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-black/40 border border-[#FDE047]/45 flex items-center justify-center">
                <span className="text-xs font-black italic text-[#FDE047]">VS</span>
              </div>
            )}
          </div>

          {/* Tiger Card Slot */}
          <div className="flex flex-col items-center justify-center min-h-[104px] sm:min-h-[118px]">
            {showTigerCardFace && tigerCard ? (
              <div
                className={`dt-card-face-reveal relative w-[64px] h-[90px] sm:w-[76px] sm:h-[106px] rounded-xl bg-white border-2 p-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.7)] flex flex-col justify-between ${
                  isResultPhase && winnerChoice === 'tiger'
                    ? 'border-[#7DD3FC] ring-2 ring-[#FDE047] shadow-[0_0_24px_rgba(56,189,248,0.85)]'
                    : 'border-white'
                }`}
              >
                <div
                  className={`flex flex-col items-start leading-none ${
                    tigerCard.isRed ? 'text-[#DC2626]' : 'text-[#0F172A]'
                  }`}
                >
                  <span className="text-lg sm:text-xl font-black tracking-tight">
                    {tigerCard.label}
                  </span>
                  <span className="text-xs sm:text-sm leading-none mt-0.5">{tigerCard.symbol}</span>
                </div>
                <div
                  className={`self-center text-4xl sm:text-5xl leading-none pb-1 ${
                    tigerCard.isRed ? 'text-[#DC2626]' : 'text-[#0F172A]'
                  }`}
                >
                  {tigerCard.symbol}
                </div>
              </div>
            ) : (
              <div className="w-[64px] h-[90px] sm:w-[76px] sm:h-[106px] rounded-xl border-2 border-[#93C5FD] bg-gradient-to-br from-[#2563EB] via-[#1E40AF] to-[#0F172A] p-1 shadow-[0_8px_22px_rgba(37,99,235,0.55)]">
                <div className="w-full h-full rounded-lg border border-[#BAE6FD]/65 bg-[repeating-linear-gradient(45deg,rgba(191,219,254,0.14)_0px,rgba(191,219,254,0.14)_3px,transparent_3px,transparent_7px)] flex items-center justify-center">
                  <div className="w-8 h-8 rounded-full border border-[#BAE6FD]/70 bg-[#1E3A8A]/85 flex items-center justify-center">
                    <span className="text-lg leading-none">🐯</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Result Streak Strip ("Result: NEW ...") */}
        <div className="mt-1.5 flex items-center gap-1.5 px-2 py-1 rounded-full bg-black/50 border border-white/10">
          <span className="text-[10px] font-bold text-[#FEF3C7] shrink-0">Result:</span>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-1 py-0.5">
            {(autoState?.recentRounds ?? []).slice(0, 11).map((r, idx) => {
              const win = r.winningChoices[0] || 'dragon';
              return (
                <div key={r.roundId} className="relative flex flex-col items-center shrink-0">
                  <span
                    title={`#${r.roundNumber}: ${r.summary}`}
                    className={`w-5 h-5 rounded-full text-[10px] inline-flex items-center justify-center border shadow ${
                      win === 'dragon'
                        ? 'bg-gradient-to-b from-[#FDE047] via-[#EA580C] to-[#991B1B] border-[#FEF08A]'
                        : win === 'tiger'
                          ? 'bg-gradient-to-b from-[#38BDF8] via-[#2563EB] to-[#1E3A8A] border-[#BAE6FD]'
                          : 'bg-gradient-to-b from-[#FEF08A] to-[#D97706] border-[#FFFBEB]'
                    }`}
                  >
                    {win === 'dragon' ? '🐉' : win === 'tiger' ? '🐯' : '⚖️'}
                  </span>
                  {idx === 0 && (
                    <span className="mt-[1px] px-1 rounded bg-[#B91C1C] text-[7px] font-black leading-tight text-[#FEF08A] tracking-tighter">
                      NEW
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Lower Betting Stage & Prize Draw / Beast Overlay (Scoped BELOW Enlarged Cards!) */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-between px-2.5 pb-1.5">
        {/* 3 Textured Betting Pads */}
        <div className="relative grid grid-cols-3 gap-1.5 sm:gap-2 flex-1 min-h-[146px]">
          {(
            [
              {
                id: 'dragon' as const,
                label: 'Dragon',
                mult: dragonMult,
                padBg: 'from-[#881313]/95 via-[#630D0D]/95 to-[#3B0707]/95 border-[#FCA5A5]/65',
                pillBg: 'bg-gradient-to-b from-[#B91C1C] to-[#7F1D1D] border-[#FDE047]/65 text-white',
                watermarkColor: 'text-[#F87171]',
                multBar: 'from-[#991B1B] via-[#B45309] to-[#991B1B] border-[#FDE047]/70 text-[#FEF08A]',
                Watermark: DragonWatermarkSvg,
              },
              {
                id: 'tie' as const,
                label: 'Tie',
                mult: tieMult,
                padBg: 'from-[#78350F]/95 via-[#582608]/95 to-[#361604]/95 border-[#FDE047]/70',
                pillBg: 'bg-gradient-to-b from-[#D97706] to-[#92400E] border-[#FEF08A]/75 text-white',
                watermarkColor: 'text-[#FBBF24]',
                multBar: 'from-[#92400E] via-[#D97706] to-[#92400E] border-[#FEF08A]/75 text-[#FEF08A]',
                Watermark: TieWatermarkSvg,
              },
              {
                id: 'tiger' as const,
                label: 'Tiger',
                mult: tigerMult,
                padBg: 'from-[#1E3A8A]/95 via-[#172554]/95 to-[#0B132B]/95 border-[#93C5FD]/65',
                pillBg: 'bg-gradient-to-b from-[#2563EB] to-[#1E3A8A] border-[#BAE6FD]/65 text-white',
                watermarkColor: 'text-[#60A5FA]',
                multBar: 'from-[#1E3A8A] via-[#1D4ED8] to-[#1E3A8A] border-[#93C5FD]/70 text-[#FEF08A]',
                Watermark: TigerWatermarkSvg,
              },
            ] as const
          ).map((pad) => {
            const isWin = isResultPhase && winnerChoice === pad.id;
            const padChips = chipsByChoice[pad.id];
            const myStake = myBetByChoice[pad.id] || 0;
            const pot = potByChoice[pad.id] || 0;
            const isPulsing = betPulseChoice === pad.id;

            return (
              <div key={pad.id} className="flex flex-col min-h-0">
                <button
                  type="button"
                  disabled={autoState?.status !== 'betting' || busy}
                  onClick={() => void handlePlaceBet(pad.id)}
                  className={`relative flex-1 min-h-0 rounded-xl border-2 bg-gradient-to-b ${pad.padBg} p-1.5 flex flex-col items-center justify-between overflow-hidden transition-transform active:scale-[0.98] ${
                    isWin
                      ? 'ring-2 ring-[#FDE047] shadow-[0_0_24px_rgba(253,224,71,0.85)]'
                      : isPulsing
                        ? 'scale-[1.03] ring-2 ring-[#FEF08A]'
                        : ''
                  }`}
                >
                  {/* Inner filigree frame */}
                  <span className="pointer-events-none absolute inset-1 rounded-lg border border-[#FDE047]/30" />

                  {/* Watermark Beast */}
                  <pad.Watermark
                    className={`pointer-events-none absolute inset-0 m-auto w-20 h-20 sm:w-24 sm:h-24 ${pad.watermarkColor}`}
                  />

                  {/* Top Choice Pill */}
                  <span
                    className={`relative z-10 px-2.5 py-0.5 rounded-full border text-[10px] font-black shadow ${pad.pillBg}`}
                  >
                    {pad.label}
                  </span>

                  {/* Casino Coin Chips Inside Pad */}
                  <div className="relative z-10 flex-1 w-full">
                    {padChips.map((chip) => {
                      const st = getChipStyle(chip.amount);
                      return (
                        <div
                          key={chip.id}
                          style={{ left: `${chip.xPct}%`, top: `${chip.yPct}%` }}
                          className={`dt-chip-drop absolute w-6 h-6 rounded-full border-2 ${st.ring} shadow-[0_2px_6px_rgba(0,0,0,0.65)] flex items-center justify-center`}
                        >
                          <div
                            className={`w-[17px] h-[17px] rounded-full border border-dashed border-white/75 ${st.face} flex items-center justify-center`}
                          >
                            <span className={`text-[6px] font-black leading-none ${st.text}`}>
                              {st.label}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Bottom Multiplier Bar */}
                  <div
                    className={`relative z-10 w-full py-0.5 rounded-md border bg-gradient-to-r ${pad.multBar} text-center text-xs font-black tracking-wide shadow`}
                  >
                    {pad.mult.toUpperCase()}
                  </div>
                </button>

                {/* Pot & Me below pad */}
                <div className="mt-1 px-1 text-[10px] leading-tight text-center">
                  <div className="text-[#FDE68A] font-bold font-mono-num truncate">
                    Pot: {formatCompactCoins(pot)}
                  </div>
                  <div className="text-[#E9D5FF]/85 font-semibold font-mono-num truncate">
                    Me: <span className={myStake > 0 ? 'text-[#4ADE80]' : ''}>{formatCompactCoins(myStake)}</span>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Scoped Prize Draw & Roaring Beast Overlay (Covers ONLY Pads, NEVER Cards Above!) */}
          {isResultPhase && resultStage !== 'none' && !showSettlementModal && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              {resultStage === 'drawing' ? (
                <div className="px-4 py-1.5 rounded-full bg-black/80 border border-[#FDE047]/65 text-[11px] font-black text-[#FEF08A] shadow-xl">
                  Betting stopped, prize drawing in progress
                </div>
              ) : (
                winnerChoice && (
                  <div className="dt-beast-roar">
                    <RoaringBeastBurst winner={winnerChoice} />
                  </div>
                )
              )}
            </div>
          )}
        </div>

        {/* Round Tag + Error Toast */}
        <div className="flex items-center justify-between px-0.5 pt-1 text-[10px]">
          <span className="text-[#FDE68A]/90 font-bold font-mono-num">
            Round:{autoState?.roundNumber ?? 0}
          </span>
          {errorMsg && (
            <span className="px-2 py-0.5 rounded bg-rose-950/90 border border-rose-400/50 text-rose-200 font-bold">
              {errorMsg}
            </span>
          )}
        </div>

        {/* Bottom Balance + Casino Chips + Repeat */}
        <div className="mt-1 pt-1.5 border-t border-[#F59E0B]/30 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-black/55 border border-[#F59E0B]/45 shrink-0">
            <Coins className="w-3.5 h-3.5 text-[#FACC15]" />
            <span className="text-xs font-black text-[#FEF08A] font-mono-num">
              {coins.toLocaleString()}
            </span>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {chipOptions.map((chipVal) => {
              const selected = selectedChip === chipVal;
              const st = getChipStyle(chipVal);
              return (
                <button
                  key={chipVal}
                  type="button"
                  onClick={() => {
                    setSelectedChip(chipVal);
                    playTone(640, 0.04, 'sine', 0.05);
                  }}
                  className={`relative w-9 h-9 rounded-full border-2 ${st.ring} flex items-center justify-center shrink-0 transition-transform ${
                    selected
                      ? 'scale-110 ring-2 ring-[#FEF08A] shadow-[0_0_14px_rgba(253,224,71,0.85)]'
                      : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-full border border-dashed border-white/80 ${st.face} flex items-center justify-center text-[9px] font-black ${st.text}`}
                  >
                    {st.label}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={autoState?.status !== 'betting' || busy}
            onClick={() => void handleRepeatOrDouble()}
            className="px-3 py-1.5 rounded-full bg-gradient-to-b from-[#451A03] to-[#1C0A00] border-2 border-[#FDE047]/80 text-[11px] font-black text-[#FDE047] shadow disabled:opacity-45 shrink-0 active:scale-95 transition"
          >
            {myTotalStake > 0 && lastRoundBetsRef.current.length === 0 ? 'Double' : 'Repeat'}
          </button>
        </div>

        <p className="mt-1 text-center text-[9px] text-[#FDE68A]/70 font-medium">
          Steps: Select Amount → Click the Betting Area
        </p>
      </div>

      {/* Gold-Trimmed Crimson Settlement Modal (Like Video End!) */}
      {showSettlementModal && winnerChoice && (
        <div
          onClick={() => setDismissedRoundId(autoState?.roundId ?? null)}
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/65 p-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-[330px] rounded-xl border-2 border-[#FDE047] bg-gradient-to-b from-[#690B0B] via-[#4C0606] to-[#2B0303] shadow-[0_0_36px_rgba(250,204,21,0.4)] overflow-hidden text-white"
          >
            {/* Top Ribbon Banner */}
            <div className="flex justify-center pt-2">
              <div className="px-8 py-1 rounded-full bg-gradient-to-r from-[#991B1B] via-[#DC2626] to-[#991B1B] border border-[#FDE047] shadow">
                <span className="text-sm font-black tracking-wide text-white">Settlement</span>
              </div>
            </div>

            <div className="text-center text-[11px] font-bold text-[#FEF08A] mt-1 font-mono-num">
              Round:{autoState?.roundNumber ?? 0}
            </div>

            {/* Center Winning Beast */}
            <div className="my-2 flex flex-col items-center justify-center">
              <div className="scale-90">
                <RoaringBeastBurst winner={winnerChoice} />
              </div>
              {dragonCard && tigerCard && (
                <div className="mt-1 flex items-center gap-2 text-xs font-black">
                  <span className="px-2 py-0.5 rounded bg-black/45 border border-[#FCA5A5]/50 text-[#FEE2E2]">
                    🐉 {dragonCard.label}
                    {dragonCard.symbol}
                  </span>
                  <span className="text-[#FDE047]">vs</span>
                  <span className="px-2 py-0.5 rounded bg-black/45 border border-[#93C5FD]/50 text-[#DBEAFE]">
                    🐯 {tigerCard.label}
                    {tigerCard.symbol}
                  </span>
                </div>
              )}
            </div>

            {/* Top Victors Divider */}
            <div className="flex items-center justify-center gap-2 px-4 mt-1">
              <span className="h-[1px] flex-1 bg-gradient-to-r from-transparent to-[#FDE047]/65" />
              <span className="text-[11px] font-bold text-[#FEF3C7]">
                The top victors of this round
              </span>
              <span className="h-[1px] flex-1 bg-gradient-to-l from-transparent to-[#FDE047]/65" />
            </div>

            {/* Top Victors Row */}
            <div className="px-3 py-3 flex items-end justify-center gap-4">
              {podiumWinners.length === 0 ? (
                <span className="text-[11px] text-[#FEF3C7]/70 py-2">
                  No winning bets this round
                </span>
              ) : (
                podiumWinners.map((w, idx) => (
                  <div key={`${w.displayName}-${idx}`} className="flex flex-col items-center w-20">
                    <div className="relative">
                      <Crown
                        className={`w-5 h-5 mx-auto -mb-1 drop-shadow ${
                          idx === 0
                            ? 'text-[#FDE047]'
                            : idx === 1
                              ? 'text-[#E2E8F0]'
                              : 'text-[#FDBA74]'
                        }`}
                      />
                      <div
                        className={`p-[2px] rounded-full ${
                          idx === 0
                            ? 'bg-gradient-to-b from-[#FEF08A] to-[#D97706]'
                            : idx === 1
                              ? 'bg-gradient-to-b from-[#F8FAFC] to-[#64748B]'
                              : 'bg-gradient-to-b from-[#FED7AA] to-[#9A3412]'
                        }`}
                      >
                        <SafeCircleAvatar
                          src={w.avatarUrl}
                          name={w.displayName}
                          className={idx === 0 ? 'w-11 h-11' : 'w-9 h-9'}
                        />
                      </div>
                    </div>
                    <span
                      className={`mt-1 px-2 py-0.5 rounded-full text-[9px] font-black truncate max-w-full ${
                        idx === 0
                          ? 'bg-[#FACC15] text-[#451A03]'
                          : 'bg-[#E2E8F0] text-[#0F172A]'
                      }`}
                    >
                      {w.displayName}
                    </span>
                    <div className="mt-1 text-[10px] font-black text-[#FDE047] font-mono-num">
                      Win {formatCompactCoins(w.payout)}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer: My Bet & My Win */}
            <div className="px-3 py-2 bg-[#230303]/90 border-t border-[#FDE047]/40 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="p-[1.5px] rounded-full bg-[#FDE047]">
                  <SafeCircleAvatar src={selfAvatar} name={selfName} className="w-8 h-8" />
                </div>
                <span className="text-xs font-bold text-white truncate">{selfName}</span>
              </div>
              <div className="flex flex-col items-end text-[11px] font-black font-mono-num shrink-0">
                <span className="text-[#FDE68A]">Bet {formatCompactCoins(myTotalStake)}</span>
                <span className={myTotalPayout > 0 ? 'text-[#4ADE80]' : 'text-white/80'}>
                  Win {formatCompactCoins(myTotalPayout)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Rules Modal */}
      {showRulesModal && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[#F59E0B]/60 bg-[#250709] p-4 space-y-2.5 text-xs text-[#FEF3C7]">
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
            <p>• Select a chip below and tap Dragon ({dragonMult}), Tie ({tieMult}), or Tiger ({tigerMult}).</p>
            <p>• One card is dealt to Dragon and one to Tiger; higher card wins (A lowest → K highest).</p>
            <p>• Equal card ranks pay Tie ({tieMult}). Tap Repeat to place your previous round bets again.</p>
          </div>
        </div>
      )}

      {/* History Modal */}
      {showHistoryModal && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl border border-[#F59E0B]/60 bg-[#250709] p-4 space-y-3 text-xs">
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
              <p className="text-[#FEF3C7]/70 py-4 text-center">No settled bets yet.</p>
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
                      <p className="text-[10px] text-[#FEF3C7]/70">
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
          <div className="w-full max-w-sm max-h-[80vh] overflow-y-auto rounded-2xl border border-[#F59E0B]/60 bg-[#250709] p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-[#FDE047]">Live Round Players</h4>
              <button
                type="button"
                onClick={() => setShowRankingModal(false)}
                className="p-1 rounded-full bg-white/10 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {(autoState?.recentBets ?? []).length === 0 ? (
              <p className="text-[#FEF3C7]/70 py-4 text-center">No bets in this round yet.</p>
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
