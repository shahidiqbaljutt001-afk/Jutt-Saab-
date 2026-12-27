import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Coins, Menu, Plus, Trophy, Users, Volume2, VolumeX, Wifi, X } from 'lucide-react';
import type { AutoGameHistoryRecord, AutoGamePublicState } from '../../shared/types';
import { fetchAutoGameHistoryApi, fetchAutoGameState, placeAutoGameBetApi } from '../../services/api';
interface Props { coins: number; onBalanceChange: (c: number) => void; onExit?: () => void; onOpenWallet?: () => void; }
const W = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
const R = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const CHIPS = [[30000,'30K','#f59e0b','#7c2d12'],[150000,'150K','#8b5cf6','#3b0764'],[300000,'300K','#ec4899','#831843'],[1500000,'1.5M','#64748b','#0f172a']] as const;
const BOXES = [['zero','0','x36'],['d1','1-12','x3'],['d2','13-24','x3'],['d3','25-36','x3'],['red','Red','x2'],['black','Black','x2'],['odd','Odd','x2'],['even','Even','x2']] as const;
const AV = ['/assets/avatar_emperor.jpg','/assets/avatar_empress.jpg','/assets/avatar_crown.jpg','/assets/avatar_crest.jpg'];
const col = (n: number) => n === 0 ? 'green' : R.has(n) ? 'red' : 'black';
const fmt = (n: number) => Math.abs(n) >= 1e6 ? `${(n/1e6).toFixed(2).replace(/\.?0+$/,'')}M` : Math.abs(n) >= 1e3 ? `${(n/1e3).toFixed(1).replace(/\.0$/,'')}K` : `${Math.floor(n)}`;
const pNum = (s?: string, d?: Record<string, unknown>) => {
if (d && typeof d.number === 'number' && d.number >= 0 && d.number <= 36) return Math.floor(d.number);
const m = s?.match(/#(\d{1,2})\b/) || s?.match(/:\s*(\d{1,2})\b/);
const v = m ? Number(m[1]) : NaN;
return Number.isFinite(v) && v >= 0 && v <= 36 ? v : null;
};
const pt = (r: number, deg: number) => ({ x: 100 + r * Math.cos(((deg - 90) * Math.PI) / 180), y: 100 + r * Math.sin(((deg - 90) * Math.PI) / 180) });
const arc = (r1: number, r2: number, a: number, b: number) => {
const p1 = pt(r2,a), p2 = pt(r2,b), p3 = pt(r1,b), p4 = pt(r1,a);
return `M${p1.x.toFixed(1)} ${p1.y.toFixed(1)}A${r2} ${r2} 0 0 1 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}L${p3.x.toFixed(1)} ${p3.y.toFixed(1)}A${r1} ${r1} 0 0 0 ${p4.x.toFixed(1)} ${p4.y.toFixed(1)}Z`;
};
const beep = (f: number, d: number, off: boolean) => {
if (off || typeof window === 'undefined') return;
try {
const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
if (!AC) return;
const c = new AC(), o = c.createOscillator(), g = c.createGain();
o.frequency.value = f; g.gain.setValueAtTime(0.05, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + d);
o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + d);
setTimeout(() => void c.close().catch(() => {}), d * 1000 + 60);
} catch {}
};
export const RouletteGame: React.FC<Props> = ({ coins, onBalanceChange, onExit, onOpenWallet }) => {
const [st, setSt] = useState<AutoGamePublicState | null>(null);
const [chip, setChip] = useState(30000);
const [muted, setMuted] = useState(false);
const [ping, setPing] = useState(120);
const [sec, setSec] = useState(15);
const [busy, setBusy] = useState(false);
const [msg, setMsg] = useState<string | null>(null);
const [menu, setMenu] = useState(false);
const [tab, setTab] = useState<'none'|'history'|'ranking'|'rules'>('none');
const [hist, setHist] = useState<AutoGameHistoryRecord[]>([]);
const [wRot, setWRot] = useState(0);
const [bRot, setBRot] = useState(0);
const [bRad, setBRad] = useState(41.5);
const [spin, setSpin] = useState(false);
const [done, setDone] = useState(false);
const lastRef = useRef<string | null>(null);
const offRef = useRef(0);
const tmRef = useRef<number | null>(null);
const rvRef = useRef<number | null>(null);
const flash = useCallback((m: string) => {
setMsg(m);
if (tmRef.current) clearTimeout(tmRef.current);
tmRef.current = window.setTimeout(() => setMsg(null), 2400);
}, []);
const sync = useCallback(async () => {
const t = Date.now();
try {
const r = await fetchAutoGameState('roulette');
setPing(Math.max(24, Date.now() - t));
if (r?.state) { offRef.current = r.state.serverNow - Date.now(); setSt(r.state); }
} catch {}
}, []);
useEffect(() => {
void sync();
const id = window.setInterval(() => void sync(), 1200);
return () => { clearInterval(id); if (tmRef.current) clearTimeout(tmRef.current); if (rvRef.current) clearTimeout(rvRef.current); };
}, [sync]);
useEffect(() => {
if (!st) return;
const tk = () => setSec(Math.max(0, Math.ceil(((st.status === 'betting' ? st.bettingEndsAt : st.resultEndsAt) - (Date.now() + offRef.current)) / 1000)));
tk();
const id = window.setInterval(tk, 250);
return () => clearInterval(id);
}, [st]);
const winNum = useMemo(() => (st?.result ? pNum(st.result.summary, st.result.detail) : null), [st?.result]);
useEffect(() => {
if (!st || st.status !== 'result' || !st.result || winNum === null) {
if (st?.status === 'betting') { setDone(false); setSpin(false); }
return;
}
if (lastRef.current === st.roundId) return;
lastRef.current = st.roundId;
const step = 360 / 37, ang = Math.max(0, W.indexOf(winNum)) * step + step / 2;
setDone(false); setSpin(true); setBRad(41.5);
setWRot((v) => v + 720);
setBRot((v) => v - 1080 + ((ang - (v % 360)) + 360) % 360);
beep(520, 0.14, muted);
if (rvRef.current) clearTimeout(rvRef.current);
rvRef.current = window.setTimeout(() => {
setBRad(31.5); setSpin(false); setDone(true);
const won = st.myBets.reduce((s, b) => s + (b.payout || 0), 0);
if (won > 0) { flash(`🎉 #${winNum}! Won ${fmt(won)}!`); beep(880, 0.2, muted); }
else if (st.myBets.length) flash(`Landed #${winNum} (${col(winNum).toUpperCase()})`);
}, 3100);
}, [st, winNum, muted, flash]);
const mySum = useMemo(() => { const m: Record<string, number> = {}; for (const b of st?.myBets ?? []) m[b.choice] = (m[b.choice] || 0) + b.amount; return m; }, [st?.myBets]);
const rec = useMemo(() => { const o: number[] = []; for (const r of st?.recentRounds ?? []) { const n = pNum(r.summary); if (n !== null) o.push(n); if (o.length >= 10) break; } return o; }, [st?.recentRounds]);
const top = useMemo(() => {
const m = new Map<string, { id: string; n: string; av: string; a: number }>();
for (const b of st?.recentBets ?? []) {
const p = m.get(b.userId);
if (p) p.a += b.amount;
else m.set(b.userId, { id: b.userId, n: b.displayName || b.username, av: (b.avatarUrl || '').replace('/assets/avatars/','/assets/') || AV[b.userId.length % 4], a: b.amount });
}
return [...m.values()].sort((x, y) => y.a - x.a).slice(0, 4);
}, [st?.recentBets]);
const bet = async (choice: string) => {
if (!st || st.status !== 'betting') return flash('Wait for next round');
if (coins < chip) return flash('Not enough coins');
if (busy) return;
setBusy(true); beep(660, 0.05, muted);
try {
const r = await placeAutoGameBetApi('roulette', { choice, amount: chip, clientRequestId: crypto.randomUUID() });
if (r.state) setSt(r.state);
if (r.user) onBalanceChange(r.user.coins);
} catch (e) { flash(e instanceof Error ? e.message : 'Bet failed'); }
finally { setBusy(false); }
};
const open = async (t: 'history'|'ranking'|'rules') => {
setMenu(false); setTab(t);
if (t === 'history') try { setHist((await fetchAutoGameHistoryApi('roulette')).myHistory || []); } catch {}
};
const wSet = useMemo(() => new Set(done ? st?.result?.winningChoices ?? [] : []), [done, st?.result]);
const isBet = st?.status === 'betting';
const step = 360 / 37;
return (
<div className="relative h-full w-full flex flex-col overflow-hidden select-none text-white" style={{ background: 'linear-gradient(#2B1F5C,#1B123F,#120A2A)' }}>
<div className="z-20 flex items-center justify-between px-2.5 pt-2 pb-1">
<div className="flex items-center gap-2">
<button onClick={() => setMenu((v) => !v)} className="w-8 h-8 rounded-full bg-amber-800 border border-yellow-500 flex items-center justify-center"><Menu className="w-4 h-4 text-yellow-200"/></button>
<span className="flex items-center gap-1 text-[10px] font-bold text-amber-400 bg-black/40 px-2 py-0.5 rounded-full"><Wifi className="w-3 h-3"/>{ping}ms</span>
</div>
<div className="flex items-center gap-1.5">
{onExit && <button onClick={onExit} className="w-8 h-8 rounded-full bg-black/40 border border-yellow-500/50 flex items-center justify-center"><ArrowLeft className="w-4 h-4 text-yellow-200"/></button>}
<button onClick={() => void open('ranking')} className="w-8 h-8 rounded-full bg-amber-800 border border-yellow-500 flex items-center justify-center"><Trophy className="w-4 h-4 text-yellow-300"/></button>
</div>
</div>
<div className="relative flex-1 min-h-0 flex items-center justify-center">
<div className="absolute left-1.5 top-1 bottom-1 z-10 w-8 rounded-xl bg-black/50 border border-amber-500/35 flex flex-col items-center py-1 gap-0.5 overflow-hidden">
<span className="text-[7px] font-black px-1 rounded bg-red-600">NEW</span>
{rec.map((n,i) => <div key={`${n}-${i}`} className={`text-[11px] font-black leading-tight ${col(n)==='red'?'text-red-400':col(n)==='green'?'text-green-400':'text-slate-200'} ${i===0?'underline decoration-yellow-400':''}`}>{n}</div>)}
</div>
<div className="absolute right-1.5 top-1 z-10 w-10 rounded-xl bg-black/50 border border-amber-500/35 flex flex-col items-center py-1 gap-1">
<div className="text-[9px] font-bold text-yellow-300 flex flex-col items-center"><Users className="w-3.5 h-3.5"/>{st?.totalBetsCount ?? 0}</div>
{top.map((p,i) => (
<div key={p.id} className="relative">
<img src={p.av} alt={p.n} className={`w-7 h-7 rounded-full object-cover border ${i===0?'border-yellow-400':'border-white/40'}`}/>
<span className="absolute -top-1 -left-1 text-[8px] font-black bg-yellow-400 text-black rounded-full w-3.5 h-3.5 flex items-center justify-center">{i+1}</span>
</div>
))}
</div>
<div className="relative w-[224px] h-[224px] flex items-center justify-center">
<svg viewBox="0 0 200 200" className="w-full h-full drop-shadow-2xl">
<defs>
<radialGradient id="rwW" cx="50%" cy="45%" r="55%"><stop offset="0%" stopColor="#9C6B3C"/><stop offset="75%" stopColor="#6D411E"/><stop offset="100%" stopColor="#3B1E0B"/></radialGradient>
<radialGradient id="rwH" cx="40%" cy="35%" r="65%"><stop offset="0%" stopColor="#FEF08A"/><stop offset="55%" stopColor="#CA8A04"/><stop offset="100%" stopColor="#713F12"/></radialGradient>
</defs>
<circle cx="100" cy="100" r="98" fill="url(#rwW)" stroke="#D4AF37" strokeWidth="2.5"/>
<circle cx="100" cy="100" r="92.5" fill="#1C1917" stroke="#A16207" strokeWidth="1.2"/>
<g style={{ transform:`rotate(${wRot}deg)`, transformOrigin:'100px 100px', transition: spin ? 'transform 3s cubic-bezier(.12,.82,.16,1)' : 'none' }}>
{W.map((n,i) => {
const a=i*step, b=(i+1)*step, mid=a+step/2, tp=pt(77,mid), wn=done&&winNum===n;
return (
<g key={n}>
<path d={arc(62,92,a,b)} fill={wn?'#FACC15':n===0?'#15803D':R.has(n)?'#B91C1C':'#111827'} stroke="#D4AF37" strokeWidth=".6"/>
<path d={arc(55,62,a,b)} fill="#29170B" stroke="#CA8A04" strokeWidth=".35"/>
<text x={tp.x} y={tp.y} fill={wn?'#09080D':'#fff'} fontSize="6.5" fontWeight="900" textAnchor="middle" dominantBaseline="central" transform={`rotate(${mid},${tp.x},${tp.y})`}>{n}</text>
</g>
);
})}
<circle cx="100" cy="100" r="55" fill="url(#rwW)" stroke="#D4AF37" strokeWidth="1.5"/>
<path d="M100 68V132M68 100H132" stroke="#FDE047" strokeWidth="3.2" strokeLinecap="round"/>
<circle cx="100" cy="68" r="3.4" fill="url(#rwH)"/><circle cx="100" cy="132" r="3.4" fill="url(#rwH)"/>
<circle cx="68" cy="100" r="3.4" fill="url(#rwH)"/><circle cx="132" cy="100" r="3.4" fill="url(#rwH)"/>
<circle cx="100" cy="100" r="10" fill="url(#rwH)" stroke="#713F12"/>
</g>
</svg>
<div className="pointer-events-none absolute inset-0" style={{ transform:`rotate(${bRot}deg)`, transition: spin ? 'transform 3.1s cubic-bezier(.1,.85,.2,1)' : 'none' }}>
<div className="absolute left-1/2 top-1/2 w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full bg-white shadow-[0_0_8px_#fff]" style={{ transform:`translateY(-${bRad*2.15}%)`, transition:'transform .55s ease-out' }}/>
</div>
{done && winNum !== null && <div className={`absolute px-3 py-1 rounded-full font-black text-lg border-2 border-yellow-400 pointer-events-none ${col(winNum)==='red'?'bg-red-700':col(winNum)==='green'?'bg-green-700':'bg-slate-900'}`}>#{winNum}</div>}
</div>
</div>
<div className="relative mx-1.5 mb-1.5 rounded-t-[24px] rounded-b-2xl border-2 border-amber-400/80 px-2 pt-3 pb-2 shadow-xl" style={{ background: 'linear-gradient(#22B14C,#15803D,#0B5A28)' }}>
<div className="absolute -top-6 left-2.5 w-11 h-11 rounded-full bg-slate-200 border-2 border-emerald-900 flex items-center justify-center shadow-lg">
<div className="w-8 h-8 rounded-full bg-green-800 border border-white/60 flex items-center justify-center text-sm font-black">{sec}</div>
</div>
<div className="text-center font-black text-[15px] text-yellow-200 drop-shadow mb-1.5">
{isBet ? 'Start Betting' : spin ? 'Spinning...' : winNum !== null ? `Result: #${winNum} ${col(winNum).toUpperCase()}` : 'Drawing...'}
</div>
<div className="grid grid-cols-4 gap-1.5">
{BOXES.map(([id,l,m]) => (
<button key={id} disabled={!isBet || busy} onClick={() => void bet(id)} className={`rounded-xl py-2 px-1 flex flex-col items-center border active:scale-95 ${wSet.has(id)?'bg-yellow-400/30 border-yellow-300 shadow-[0_0_14px_#facc15]':'bg-emerald-950/65 border-green-300/35'}`}>
<span className="text-[15px] font-black leading-none text-black">{l}</span>
<span className="text-[11px] font-extrabold text-yellow-200">{m}</span>
<span className={`text-[10px] font-black ${mySum[id]?'text-yellow-300':'text-green-200/80'}`}>{mySum[id]?fmt(mySum[id]):'0'}</span>
</button>
))}
</div>
</div>
<div className="z-20 flex items-center justify-between gap-1.5 px-2 pb-2 pt-1 bg-[#140B2D] border-t border-amber-500/35">
<div className="flex items-center gap-1 bg-black/55 border border-yellow-400/50 rounded-full pl-1.5 pr-1 py-0.5 min-w-0">
<Coins className="w-4 h-4 text-yellow-400 shrink-0"/><span className="text-[11px] font-black text-yellow-200 truncate">{fmt(coins)}</span>
{onOpenWallet && <button onClick={onOpenWallet} className="w-5 h-5 rounded-full bg-yellow-400 text-black flex items-center justify-center shrink-0"><Plus className="w-3.5 h-3.5 stroke-[3]"/></button>}
</div>
<div className="flex items-center gap-1.5">
{CHIPS.map(([v,l,ring,bg]) => (
<button key={v} onClick={() => setChip(v)} className={`w-11 h-11 rounded-full p-0.5 active:scale-95 ${chip===v?'ring-2 ring-yellow-300 scale-105':'opacity-80'}`} style={{ background: ring }}>
<div className="w-full h-full rounded-full border-2 border-dashed border-white/70 flex items-center justify-center text-[10px] font-black" style={{ background: bg }}>{l}</div>
</button>
))}
</div>
</div>
{msg && <div className="absolute top-12 left-1/2 -translate-x-1/2 z-40 px-3 py-1 rounded-full bg-black/85 border border-yellow-400 text-[11px] font-black text-yellow-200 whitespace-nowrap">{msg}</div>}
{menu && (
<div className="absolute left-2 top-11 z-40 w-32 rounded-xl bg-[#1A0D38] border border-amber-500/60 p-1.5 flex flex-col gap-1 text-xs font-bold">
{(['history','ranking','rules'] as const).map((t) => <button key={t} onClick={() => void open(t)} className="text-left px-2 py-1 rounded capitalize hover:bg-white/10">{t}</button>)}
<button onClick={() => { setMuted((m)=>!m); setMenu(false); }} className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-white/10">{muted?<VolumeX className="w-3.5 h-3.5"/>:<Volume2 className="w-3.5 h-3.5 text-green-400"/>}{muted?'Muted':'Sound'}</button>
</div>
)}
{tab !== 'none' && (
<div className="absolute inset-0 z-50 bg-black/75 flex items-center justify-center p-3" onClick={() => setTab('none')}>
<div className="w-full max-w-xs max-h-[80%] flex flex-col rounded-2xl bg-[#190D35] border border-amber-500/60 overflow-hidden" onClick={(e)=>e.stopPropagation()}>
<div className="flex items-center justify-between px-3 py-2 border-b border-white/10"><span className="text-xs font-black uppercase text-yellow-300">{tab}</span><button onClick={() => setTab('none')}><X className="w-4 h-4"/></button></div>
<div className="p-3 overflow-y-auto text-[11px] space-y-1.5">
{tab==='rules' && <p>0–36 European wheel. 0 pays x36, 1-12/13-24/25-36 pay x3, Red/Black/Odd/Even pay x2.</p>}
{tab==='ranking' && (top.length ? top.map((p,i)=><div key={p.id} className="flex justify-between bg-white/5 px-2 py-1 rounded"><span>#{i+1} {p.n}</span><b className="text-yellow-300">{fmt(p.a)}</b></div>) : <p className="text-white/60">No bets yet.</p>)}
{tab==='history' && (hist.length ? hist.slice(0,20).map((h)=><div key={h.id} className="flex justify-between bg-white/5 px-2 py-1 rounded"><span>#{h.roundNumber} {h.choice} ({fmt(h.amount)})</span><b className={h.payout>0?'text-green-400':'text-white/50'}>{h.payout>0?`+${fmt(h.payout)}`:'0'}</b></div>) : <p className="text-white/60">No bets yet.</p>)}
</div>
</div>
</div>
)}
</div>
);
};
export default RouletteGame;
