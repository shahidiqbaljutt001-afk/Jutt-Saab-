import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Coins,
  Crown,
  FileText,
  HelpCircle,
  Menu,
  Plus,
  Trophy,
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

interface RouletteGameProps {
  coins: number;
  onBalanceChange: (newCoins: number) => void;
  onExit?: () => void;
  onOpenWallet?: () => void;
}

const EUROPEAN_WHEEL = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24,
  16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

const RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

const DEFAULT_CHIPS = [
  { value: 30_000, label: '30K', outer: 'from-[#F59E0B] to-[#C2410C]', ring: '#FDBA74', inner: 'bg-[#7C2D12]' },
  { value: 150_000, label: '150K', outer: 'from-[#8B5CF6] to-[#5B21B6]', ring: '#C4B5FD', inner: 'bg-[#3B0764]' },
  { value: 300_000, label: '300K', outer: 'from-[#EC4899] to-[#BE123C]', ring: '#F9A8D4', inner: 'bg-[#831843]' },
  { value: 1_500_000, label: '1.5M', outer: 'from-[#64748B] to-[#1E293B]', ring: '#CBD5E1', inner: 'bg-[#0F172A]' },
];

const BET_BOXES = [
  { id: 'zero', label: '0', mult: 'x36' },
  { id: 'd1', label: '1-12', mult: 'x3' },
  { id: 'd2', label: '13-24', mult: 'x3' },
  { id: 'd3', label: '25-36', mult: 'x3' },
  { id: 'red', label: 'Red', mult: 'x2' },
  { id: 'black', label: 'Black', mult: 'x2' },
  { id: 'odd', label: 'Odd', mult: 'x2' },
  { id: 'even', label: 'Even', mult: 'x2' },
] as const;

const FALLBACK_AVATARS = [
  '/assets/avatar_emperor.jpg',
  '/assets/avatar_empress.jpg',
  '/assets/avatar_crown.jpg',
  '/assets/avatar_crest.jpg',
];

function getNumColor(n: number): 'green' | 'red' | 'black' {
  if (n === 0) return 'green';
  return RED_NUMBERS.has(n) ? 'red' : 'black';
}

function hashSeed(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function resolveAvatar(raw?: string, seed = '0'): string {
  if (raw && raw.trim()) {
    return raw.trim().replace('/assets/avatars/', '/assets/');
  }
  return FALLBACK_AVATARS[hashSeed(seed) % FALLBACK_AVATARS.length];
}

function formatCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(2).replace(/\.?0+$/, '')}K`;
  return Math.floor(n).toLocaleString();
}

function formatChipShort(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

function parseRoundNumber(summary?: string, detail?: Record<string, unknown>): number | null {
  if (detail && typeof detail.number === 'number' && detail.number >= 0 && detail.number <= 36) {
    return Math.floor(detail.number);
  }
  if (!summary) return null;
  const m = summary.match(/Landed\s+#?(\d{1,2})/i) || summary.match(/:\s*#?(\d{1,2})\b/);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) && val >= 0 && val <= 36 ? val : null;
}

function polar(cx: number, cy: number, r: number, deg: number) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function wedgePath(cx: number, cy: number, rIn: number, rOut: number, startDeg: number, endDeg: number): string {
  const p1 = polar(cx, cy, rOut, startDeg);
  const p2 = polar(cx, cy, rOut, endDeg);
  const p3 = polar(cx, cy, rIn, endDeg);
  const p4 = polar(cx, cy, rIn, startDeg);
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${rOut} ${rOut} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)} A ${rIn} ${rIn} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)} Z`;
}

function playRouletteTone(freq: number, dur = 0.08, type: OscillatorType = 'triangle', muted = false) {
  if (muted || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur);
    window.setTimeout(() => void ctx.close().catch(() => {}), dur * 1000 + 80);
  } catch {
    // ignore audio restrictions
  }
}

export const RouletteGame: React.FC<RouletteGameProps> = ({
  coins,
  onBalanceChange,
  onExit,
  onOpenWallet,
}) => {
  const [state, setState] = useState<AutoGamePublicState | null>(null);
  const [selectedChip, setSelectedChip] = useState<number>(30_000);
  const [muted, setMuted] = useState(false);
  const [pingMs, setPingMs] = useState<number>(128);
  const [remainingSec, setRemainingSec] = useState<number>(15);
  const [busyChoice, setBusyChoice] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'none' | 'history' | 'ranking' | 'rules'>('none');
  const [myHistory, setMyHistory] = useState<AutoGameHistoryRecord[]>([]);
  const [wheelRot, setWheelRot] = useState<number>(0);
  const [ballRot, setBallRot] = useState<number>(0);
  const [ballRadiusPct, setBallRadiusPct] = useState<number>(42.2);
  const [isSpinning, setIsSpinning] = useState(false);
  const [revealDone, setRevealDone] = useState(false);
  const lastResultRoundRef = useRef<string | null>(null);
  const clockOffsetRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const revealTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const loadState = useCallback(async () => {
    const t0 = Date.now();
    try {
      const res = await fetchAutoGameState('roulette');
      const rtt = Math.max(24, Date.now() - t0);
      setPingMs(rtt);
      if (res?.state) {
        clockOffsetRef.current = res.state.serverNow - Date.now();
        setState(res.state);
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void loadState();
    const id = window.setInterval(() => void loadState(), 1200);
    return () => {
      window.clearInterval(id);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
    };
  }, [loadState]);

  useEffect(() => {
    if (!state) return;
    const tick = () => {
      const now = Date.now() + clockOffsetRef.current;
      const target = state.status === 'betting' ? state.bettingEndsAt : state.resultEndsAt;
      setRemainingSec(Math.max(0, Math.ceil((target - now) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [state]);

  useEffect(() => {
    if (!state || state.status !== 'result' || !state.result) {
      if (state?.status === 'betting') {
        setIsSpinning(false);
        setRevealDone(false);
      }
      return;
    }
    if (lastResultRoundRef.current === state.roundId) return;
    lastResultRoundRef.current = state.roundId;

    const detail = (state.result.detail || {}) as Record<string, unknown>;
    const winNum = parseRoundNumber(state.result.summary, detail) ?? 0;
    const pocketIdx = Math.max(0, EUROPEAN_WHEEL.indexOf(winNum));
    const slice = 360 / EUROPEAN_WHEEL.length;
    const pocketCenterAngle = pocketIdx * slice + slice / 2;

    setIsSpinning(true);
    setRevealDone(false);
    setBallRadiusPct(42.2);
    playRouletteTone(420, 0.12, 'sawtooth', muted);

    setWheelRot((prev) => {
      const base = Math.ceil(prev / 360) * 360;
      const targetWheel = base + 360 * 4;
      const targetBall = -360 * 6 + targetWheel + pocketCenterAngle;
      window.setTimeout(() => {
        setBallRadiusPct(34.5);
      }, 2800);
      setBallRot(targetBall);
      return targetWheel;
    });

    if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
    revealTimerRef.current = window.setTimeout(() => {
      setIsSpinning(false);
      setRevealDone(true);
      const myWon = state.myBets.reduce((sum, b) => sum + (b.payout || 0), 0);
      if (myWon > 0) {
        playRouletteTone(784, 0.22, 'triangle', muted);
        showToast(`WIN +${formatCompact(myWon)} coins!`);
      } else {
        playRouletteTone(330, 0.14, 'sine', muted);
      }
    }, 3900);
  }, [state, muted, showToast]);

  const loadHistoryModal = useCallback(async () => {
    try {
      const res = await fetchAutoGameHistoryApi('roulette');
      setMyHistory(res.myHistory || []);
    } catch {
      // ignore
    }
  }, []);

  const handleBet = async (choiceId: string) => {
    if (!state || state.status !== 'betting') {
      showToast('Round is spinning! Wait for next round.');
      return;
    }
    if (coins < selectedChip) {
      showToast(`Need ${formatCompact(selectedChip)} coins to bet.`);
      return;
    }
    if (busyChoice) return;
    setBusyChoice(choiceId);
    playRouletteTone(560, 0.06, 'triangle', muted);
    try {
      const res = await placeAutoGameBetApi('roulette', {
        choice: choiceId,
        amount: selectedChip,
        clientRequestId: crypto.randomUUID(),
      });
      if (res?.user) onBalanceChange(res.user.coins);
      if (res?.state) setState(res.state);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bet failed');
    } finally {
      setBusyChoice(null);
    }
  };

  const myBetByChoice = useMemo(() => {
    const map: Record<string, number> = {};
    for (const b of state?.myBets || []) {
      map[b.choice] = (map[b.choice] || 0) + b.amount;
    }
    return map;
  }, [state?.myBets]);

  const potByChoice = useMemo(() => {
    const map: Record<string, number> = {};
    for (const b of state?.recentBets || []) {
      map[b.choice] = (map[b.choice] || 0) + b.amount;
    }
    return map;
  }, [state?.recentBets]);

  const historyNumbers = useMemo(() => {
    const list: number[] = [];
    for (const r of state?.recentRounds || []) {
      const num = parseRoundNumber(r.summary);
      if (num !== null) list.push(num);
    }
    return list.slice(0, 10);
  }, [state?.recentRounds]);

  const sidePlayers = useMemo(() => {
    const byUser = new Map<string, { userId: string; name: string; avatar: string; amount: number }>();
    for (const b of state?.recentBets || []) {
      const cur = byUser.get(b.userId);
      const amt = state?.status === 'result' && b.payout > 0 ? b.payout : b.amount;
      if (cur) {
        cur.amount += amt;
      } else {
        byUser.set(b.userId, {
          userId: b.userId,
          name: b.displayName || b.username,
          avatar: resolveAvatar(b.avatarUrl, b.userId),
          amount: amt,
        });
      }
    }
    return Array.from(byUser.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 4);
  }, [state?.recentBets, state?.status]);

  const winningChoices = useMemo(() => {
    if (!revealDone || state?.status !== 'result' || !state.result) return new Set<string>();
    return new Set(state.result.winningChoices || []);
  }, [revealDone, state]);

  const lastWinNum = useMemo(() => {
    if (state?.status === 'result' && state.result) {
      return parseRoundNumber(state.result.summary, state.result.detail as Record<string, unknown>);
    }
    return null;
  }, [state]);

  const myRoundPayout = useMemo(
    () => (state?.myBets || []).reduce((s, b) => s + (b.payout || 0), 0),
    [state?.myBets]
  );

  const sliceAngle = 360 / EUROPEAN_WHEEL.length;

  return (
    <div className="relative flex-1 min-h-0 w-full flex flex-col overflow-hidden bg-gradient-to-b from-[#1E103A] via-[#24134A] to-[#120926] text-white select-none rounded-t-2xl">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(ellipse_at_top,rgba(250,204,21,0.16),transparent_65%)]" />

      <div className="relative z-20 px-2.5 pt-2 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Roulette menu"
            className="w-9 h-9 rounded-full bg-gradient-to-b from-[#92400E] to-[#451A03] border-2 border-[#FDE047] shadow-[0_2px_10px_rgba(250,204,21,0.35)] flex items-center justify-center text-[#FEF08A]"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="inline-flex items-center gap-1 text-[11px] font-mono-num font-bold text-[#FDBA74] drop-shadow">
            <Wifi className="w-3.5 h-3.5 text-[#FB923C]" />
            <span>{pingMs}ms</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label="Toggle sound"
            className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center text-white/90"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setModalTab('ranking');
              void loadHistoryModal();
            }}
            aria-label="Top winners"
            className="w-9 h-9 rounded-full bg-gradient-to-b from-[#92400E] to-[#451A03] border-2 border-[#FDE047] shadow-[0_2px_10px_rgba(250,204,21,0.35)] flex items-center justify-center text-[#FEF08A]"
          >
            <Trophy className="w-4 h-4" />
          </button>
        </div>
      </div>

      {menuOpen && (
        <div className="absolute top-12 left-2.5 z-40 w-40 rounded-xl bg-[#1A0D33]/95 border border-[#FDE047]/50 p-1.5 shadow-2xl space-y-1">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setModalTab('history');
              void loadHistoryModal();
            }}
            className="w-full px-2.5 py-2 rounded-lg hover:bg-white/10 text-left text-xs font-semibold flex items-center gap-2"
          >
            <FileText className="w-3.5 h-3.5 text-[#FDE047]" /> History
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setModalTab('rules');
            }}
            className="w-full px-2.5 py-2 rounded-lg hover:bg-white/10 text-left text-xs font-semibold flex items-center gap-2"
          >
            <HelpCircle className="w-3.5 h-3.5 text-[#FDE047]" /> Rules
          </button>
          {onExit && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onExit();
              }}
              className="w-full px-2.5 py-2 rounded-lg hover:bg-rose-500/20 text-left text-xs font-semibold text-rose-200 flex items-center gap-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Exit Game
            </button>
          )}
        </div>
      )}

      <div className="relative flex-1 min-h-[195px] flex items-center justify-center px-1.5 overflow-hidden">
        <button
          type="button"
          onClick={() => {
            setModalTab('history');
            void loadHistoryModal();
          }}
          className="absolute left-1 top-1/2 -translate-y-1/2 z-20 w-8 rounded-lg bg-[#0F0820]/70 border border-white/15 py-1 flex flex-col items-center gap-0.5 backdrop-blur-sm"
        >
          {historyNumbers.length === 0 ? (
            <span className="text-[9px] text-white/50 py-2">--</span>
          ) : (
            historyNumbers.map((num, idx) => {
              const col = getNumColor(num);
              return (
                <div key={`${num}-${idx}`} className="relative w-full flex flex-col items-center leading-tight">
                  {idx === 0 && (
                    <span className="text-[7px] font-black uppercase bg-gradient-to-r from-[#EF4444] to-[#F59E0B] text-white px-1 rounded leading-none mb-0.5">
                      NEW
                    </span>
                  )}
                  <span
                    className={`text-[11px] font-black font-mono-num ${
                      col === 'green'
                        ? 'text-[#4ADE80]'
                        : col === 'red'
                          ? 'text-[#F87171]'
                          : 'text-[#CBD5E1]'
                    }`}
                  >
                    {num}
                  </span>
                </div>
              );
            })
          )}
        </button>

        <div className="relative w-[205px] h-[205px] sm:w-[235px] sm:h-[235px] flex items-center justify-center">
          <div className="w-full h-full rounded-full bg-gradient-to-br from-[#8B5A2B] via-[#5C3A21] to-[#2B180A] p-2 shadow-[0_10px_30px_rgba(0,0,0,0.7),inset_0_2px_6px_rgba(255,220,150,0.35)] border-[3px] border-[#A16207]">
            <svg viewBox="0 0 200 200" className="w-full h-full overflow-visible">
              <circle cx="100" cy="100" r="98" fill="#3B2314" stroke="#FDE047" strokeWidth="1.5" strokeOpacity="0.6" />

              <g
                style={{
                  transform: `rotate(${wheelRot}deg)`,
                  transformOrigin: '100px 100px',
                  transition: isSpinning ? 'transform 3.8s cubic-bezier(0.14, 0.85, 0.22, 1)' : 'none',
                }}
              >
                {EUROPEAN_WHEEL.map((num, idx) => {
                  const start = idx * sliceAngle;
                  const end = start + sliceAngle;
                  const mid = start + sliceAngle / 2;
                  const col = getNumColor(num);
                  const fill = col === 'green' ? '#16A34A' : col === 'red' ? '#DC2626' : '#111827';
                  const textPos = polar(100, 100, 79, mid);
                  const isWinPocket = revealDone && lastWinNum === num;
                  return (
                    <g key={num}>
                      <path
                        d={wedgePath(100, 100, 62, 92, start, end)}
                        fill={isWinPocket ? '#FACC15' : fill}
                        stroke="#D4AF37"
                        strokeWidth="0.6"
                      />
                      <path
                        d={wedgePath(100, 100, 56, 62, start, end)}
                        fill="#29170B"
                        stroke="#CA8A04"
                        strokeWidth="0.4"
                      />
                      <text
                        x={textPos.x}
                        y={textPos.y}
                        fill={isWinPocket ? '#09080D' : '#FFFFFF'}
                        fontSize="6.4"
                        fontWeight="900"
                        textAnchor="middle"
                        dominantBaseline="central"
                        transform={`rotate(${mid}, ${textPos.x}, ${textPos.y})`}
                      >
                        {num}
                      </text>
                    </g>
                  );
                })}

                <circle cx="100" cy="100" r="5
