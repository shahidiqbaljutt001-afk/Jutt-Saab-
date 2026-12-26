import { isSafeApiOrigin, requireAuth, resolveAuthUser } from '../_shared/auth.ts';
import { errorResponse, jsonResponse, matchPath, readJsonBody, type PagesContext, type PagesEnv } from '../_shared/cfTypes.ts';
import {
  awardUserCoins,
  getAppSetting,
  getResolvedGiftCatalog,
  getUserById,
  mapPublicUserAsync,
  mapUserProfileAsync,
  setAppSetting,
} from '../_shared/dbHelpers.ts';
import { handleAdminAndGamesRoutes } from '../_shared/routes/adminAndGames.ts';
import { handleAuthAndProfileRoutes } from '../_shared/routes/authProfile.ts';
import { handleEconomyRoutes } from '../_shared/routes/economy.ts';
import { handleRoomsRoutes } from '../_shared/routes/rooms.ts';
import { handleSocialRoutes } from '../_shared/routes/social.ts';

async function enrichLiveState(env: PagesEnv, roomId: string, state: Record<string, unknown>) {
  const msgs = Array.isArray(state.messages) ? (state.messages as Array<Record<string, unknown>>) : [];
  if (msgs.length === 0) return state;
  const empty = { results: [] as Array<Record<string, unknown>> };
  const [msgRows, txRows, luckyRows] = await Promise.all([
    env.DB.prepare(
      "SELECT id, gift_id, combo_count FROM room_messages WHERE room_id = ? AND message_type = 'gift' ORDER BY created_at DESC LIMIT 50"
    ).bind(roomId).all<Record<string, unknown>>().catch(() => empty),
    env.DB.prepare(
      'SELECT sender_id, receiver_id, gift_id, coin_cost, created_at FROM gift_transactions WHERE room_id = ? ORDER BY created_at DESC LIMIT 50'
    ).bind(roomId).all<Record<string, unknown>>().catch(() => empty),
    env.DB.prepare(
      'SELECT event_key, backup_coins FROM lucky_backup_events WHERE room_id = ? ORDER BY created_at DESC LIMIT 30'
    ).bind(roomId).all<Record<string, unknown>>().catch(() => empty),
  ]);
  const msgMeta = new Map<string, { giftId?: string; comboCount?: number }>();
  for (const r of msgRows.results || []) {
    msgMeta.set(String(r.id), {
      giftId: r.gift_id ? String(r.gift_id) : undefined,
      comboCount: r.combo_count ? Number(r.combo_count) : undefined,
    });
  }
  const luckyMeta = new Map<string, number>();
  for (const l of luckyRows.results || []) {
    if (l.event_key) luckyMeta.set(String(l.event_key), Number(l.backup_coins || 0));
  }
  const usedTx = new Set<number>();
  const txList = txRows.results || [];
  const enriched = msgs.map((m) => {
    if (m.type !== 'gift') return m;
    const id = String(m.id || '');
    const meta = msgMeta.get(id);
    const giftId = (m.giftId as string | undefined) || meta?.giftId;
    const comboCount = (m.comboCount as number | undefined) || meta?.comboCount;
    let receiverId = m.receiverId as string | undefined;
    let giftCost = m.giftCost as number | undefined;
    if ((!receiverId || !giftCost) && giftId) {
      const mTs = Date.parse(String(m.createdAt || '')) || 0;
      let bestIdx = -1;
      let bestDiff = Infinity;
      for (let i = 0; i < txList.length; i++) {
        if (usedTx.has(i)) continue;
        const tx = txList[i];
        if (String(tx.sender_id) === String(m.userId) && String(tx.gift_id) === giftId) {
          const tTs = Date.parse(String(tx.created_at || '')) || 0;
          const diff = Math.abs(mTs - tTs);
          if (diff < 20000 && diff < bestDiff) {
            bestDiff = diff;
            bestIdx = i;
          }
        }
      }
      if (bestIdx >= 0) {
        usedTx.add(bestIdx);
        receiverId = String(txList[bestIdx].receiver_id || '');
        giftCost = Number(txList[bestIdx].coin_cost || 0);
      }
    }
    const luckyWinbackCoins = luckyMeta.get(id);
    return {
      ...m,
      ...(giftId ? { giftId } : {}),
      ...(comboCount ? { comboCount } : {}),
      ...(receiverId ? { receiverId } : {}),
      ...(giftCost !== undefined ? { giftCost } : {}),
      ...(luckyWinbackCoins ? { luckyWinbackCoins } : {}),
    };
  });
  return { ...state, messages: enriched };
}

type StoredBet = {
  id: string;
  roundId: string;
  gameId: string;
  roundNumber: number;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isComputer: boolean;
  choice: string;
  amount: number;
  payout: number;
  multiplier: number;
  settled: boolean;
  createdAt: string;
};

const DEFAULT_CHIPS = [1000, 10000, 50000, 100000, 1000000];
const BIG_EATER_DISHES = [
  { id: 'chicken', label: 'Chicken', emoji: '🍗', mult: 10 },
  { id: 'steak', label: 'Steak', emoji: '🥩', mult: 15 },
  { id: 'shrimp', label: 'Shrimp', emoji: '🦐', mult: 25 },
  { id: 'fish', label: 'Fish', emoji: '🐟', mult: 45 },
  { id: 'tomato', label: 'Tomato', emoji: '🍅', mult: 5 },
  { id: 'radish', label: 'Radish', emoji: '🥕', mult: 5 },
  { id: 'mushroom', label: 'Mushroom', emoji: '🍄', mult: 5 },
  { id: 'corn', label: 'Corn', emoji: '🌽', mult: 5 },
];
const CARD_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const CARD_SUITS = ['hearts', 'spades', 'diamonds', 'clubs'] as const;

function detRand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function getGameMeta(gameId: string) {
  if (gameId === 'fruitwheel') {
    return {
      gameName: 'LUCK 77',
      choices: [
        { id: 'watermelon', label: 'Watermelon', emoji: '🍉', multiplierLabel: '2×' },
        { id: '777', label: '77', emoji: '7️⃣', multiplierLabel: '8×' },
        { id: 'plum', label: 'Plum', emoji: '🍇', multiplierLabel: '2×' },
      ],
    };
  }
  if (gameId === 'bigeater') {
    return {
      gameName: 'Big Eater',
      choices: BIG_EATER_DISHES.map((d) => ({
        id: d.id,
        label: d.label,
        emoji: d.emoji,
        multiplierLabel: `${d.mult}×`,
      })),
    };
  }
  if (gameId === 'dragontiger' || gameId === 'dragon_tiger') {
    return {
      gameName: 'Dragon Tiger',
      choices: [
        { id: 'dragon', label: 'Dragon', emoji: '🐉', multiplierLabel: '2.0×' },
        { id: 'tie', label: 'Tie', emoji: '⚡', multiplierLabel: '45.0×' },
        { id: 'tiger', label: 'Tiger', emoji: '🐯', multiplierLabel: '2.0×' },
      ],
    };
  }
  if (gameId === 'teenpatti') {
    return {
      gameName: 'Teen Patti',
      choices: [
        { id: 'wolf', label: 'Wolf', emoji: '🐺', multiplierLabel: '2.9×' },
        { id: 'lion', label: 'Lion', emoji: '🦁', multiplierLabel: '2.9×' },
        { id: 'dolphin', label: 'Dolphin', emoji: '🐬', multiplierLabel: '2.9×' },
      ],
    };
  }
  return {
    gameName: gameId.toUpperCase(),
    choices: [
      { id: 'a', label: 'Option A', emoji: '🔥', multiplierLabel: '2×' },
      { id: 'b', label: 'Option B', emoji: '💎', multiplierLabel: '2×' },
    ],
  };
}

function computeRoundOutcome(gameId: string, roundNumber: number) {
  const s = roundNumber * 97 + gameId.length * 31;
  if (gameId === 'fruitwheel') {
    const r = detRand(s);
    const winningSymbol = r < 0.42 ? 'watermelon' : r < 0.84 ? 'plum' : '777';
    const multiplier = winningSymbol === '777' ? 8 : 2;
    const segPool = winningSymbol === 'watermelon' ? [0, 2, 4, 6] : winningSymbol === 'plum' ? [1, 3, 5, 7] : [0];
    const winningSegment = segPool[Math.floor(detRand(s + 3) * segPool.length)];
    return {
      summary: `Round #${roundNumber}: ${winningSymbol === '777' ? '77' : winningSymbol.toUpperCase()} (${multiplier}×)`,
      winningChoices: [winningSymbol],
      mults: { [winningSymbol]: multiplier } as Record<string, number>,
      detail: { winningSymbol, winningSegment, multiplier, topWinners: [] },
    };
  }
  if (gameId === 'bigeater') {
    const dish = BIG_EATER_DISHES[Math.floor(detRand(s + 1) * BIG_EATER_DISHES.length)];
    return {
      summary: `Round #${roundNumber}: ${dish.emoji} ${dish.label} (${dish.mult}×)`,
      winningChoices: [dish.id],
      mults: { [dish.id]: dish.mult } as Record<string, number>,
      detail: { winningItemId: dish.id, winningDish: dish.id, multiplier: dish.mult, topWinners: [] },
    };
  }
  if (gameId === 'dragontiger' || gameId === 'dragon_tiger') {
    const dIdx = Math.floor(detRand(s + 2) * 13);
    const tIdx = Math.floor(detRand(s + 5) * 13);
    const dSuit = CARD_SUITS[Math.floor(detRand(s + 7) * 4)];
    const tSuit = CARD_SUITS[Math.floor(detRand(s + 9) * 4)];
    const winner = dIdx > tIdx ? 'dragon' : tIdx > dIdx ? 'tiger' : 'tie';
    const mult = winner === 'tie' ? 45 : 2;
    return {
      summary: `Round #${roundNumber}: ${winner.toUpperCase()} Wins (${CARD_RANKS[dIdx]} vs ${CARD_RANKS[tIdx]})`,
      winningChoices: [winner],
      mults: { [winner]: mult } as Record<string, number>,
      detail: {
        winner,
        winningChoice: winner,
        dragonLabel: CARD_RANKS[dIdx],
        dragonSuit: dSuit,
        tigerLabel: CARD_RANKS[tIdx],
        tigerSuit: tSuit,
        dragonCard: { rank: dIdx + 1, suit: dSuit, label: CARD_RANKS[dIdx] },
        tigerCard: { rank: tIdx + 1, suit: tSuit, label: CARD_RANKS[tIdx] },
        sideMultiplier: 2,
        tieMultiplier: 45,
        topWinners: [],
      },
    };
  }
  if (gameId === 'teenpatti') {
    const houses = ['wolf', 'lion', 'dolphin'] as const;
    const winner = houses[Math.floor(detRand(s + 4) * 3)];
    const makeHand = (offset: number) =>
      [0, 1, 2].map((i) => ({
        rank: CARD_RANKS[Math.floor(detRand(s + offset + i * 7) * 13)],
        suit: CARD_SUITS[Math.floor(detRand(s + offset + i * 11) * 4)],
      }));
    return {
      summary: `Round #${roundNumber}: ${winner.toUpperCase()} Wins (2.9×)`,
      winningChoices: [winner],
      mults: { [winner]: 2.9 } as Record<string, number>,
      detail: {
        winner,
        hands: { wolf: makeHand(10), lion: makeHand(40), dolphin: makeHand(70) },
        ranks: { wolf: 'Pair', lion: 'High Card', dolphin: 'Flush' },
        payoutMultiplier: 2.9,
        topWinners: [],
      },
    };
  }
  const win = detRand(s) < 0.5 ? 'a' : 'b';
  return {
    summary: `Round #${roundNumber}: Option ${win.toUpperCase()}`,
    winningChoices: [win],
    mults: { [win]: 2 } as Record<string, number>,
    detail: { winner: win, topWinners: [] },
  };
}

async function buildAutoGameState(env: PagesEnv, gameId: string, viewerId?: string) {
  const BETTING_MS = 18_000;
  const RESULT_MS = 6_000;
  const CYCLE_MS = BETTING_MS + RESULT_MS;
  const now = Date.now();
  const roundNumber = Math.floor(now / CYCLE_MS);
  const startedAt = roundNumber * CYCLE_MS;
  const elapsed = now - startedAt;
  const status: 'betting' | 'result' = elapsed < BETTING_MS ? 'betting' : 'result';
  const roundId = `${gameId}-${roundNumber}`;
  const meta = getGameMeta(gameId);
  const key = `ag_bets_${gameId}_${roundNumber}`;

  let bets: StoredBet[] = [];
  try {
    const raw = await getAppSetting(env, key);
    if (raw) bets = JSON.parse(raw) as StoredBet[];
  } catch {}
  if (!Array.isArray(bets)) bets = [];

  const outcome = computeRoundOutcome(gameId, roundNumber);
  if (status === 'result') {
    let changed = false;
    for (const b of bets) {
      if (!b.settled) {
        const mult = outcome.mults[b.choice] || 0;
        b.multiplier = mult;
        b.payout = mult > 0 ? Math.floor(b.amount * mult) : 0;
        b.settled = true;
        changed = true;
        if (b.payout > 0 && !b.isComputer) {
          await awardUserCoins(env, b.userId, b.payout, `${meta.gameName} Win (#${roundNumber})`, { category: 'games' }).catch(() => {});
        }
      }
    }
    if (changed) {
      await setAppSetting(env, key, JSON.stringify(bets.slice(-60))).catch(() => {});
    }
  }

  const recentRounds = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
    const rn = roundNumber - i;
    const o = computeRoundOutcome(gameId, rn);
    return {
      roundId: `${gameId}-${rn}`,
      roundNumber: rn,
      summary: o.summary,
      winningChoices: o.winningChoices,
      totalPot: 0,
      totalPayout: 0,
      createdAt: new Date(rn * CYCLE_MS).toISOString(),
    };
  });

  const totalPot = bets.reduce((s, b) => s + Number(b.amount || 0), 0);
  const myBets = viewerId ? bets.filter((b) => b.userId === viewerId) : [];

  return {
    gameId,
    gameName: meta.gameName,
    roundId,
    roundNumber,
    status,
    startedAt,
    bettingEndsAt: startedAt + BETTING_MS,
    resultEndsAt: startedAt + CYCLE_MS,
    serverNow: now,
    bettingDurationSec: Math.round(BETTING_MS / 1000),
    unlimitedBets: true,
    enabled: true,
    allowMultiChoice: true,
    choices: meta.choices,
    chipOptions: DEFAULT_CHIPS,
    totalPot,
    totalBetsCount: bets.length,
    myBets,
    recentBets: bets.slice(-30).reverse(),
    result: status === 'result' ? {
      summary: outcome.summary,
      winningChoices: outcome.winningChoices,
      detail: {
        ...outcome.detail,
        topWinners: bets
          .filter((b) => b.payout > 0)
          .sort((a, b) => b.payout - a.payout)
          .slice(0, 5)
          .map((b) => ({ displayName: b.displayName, avatarUrl: b.avatarUrl, payout: b.payout })),
      },
      winnersCount: bets.filter((b) => b.payout > 0).length,
      totalPot,
      totalPayout: bets.reduce((s, b) => s + Number(b.payout || 0), 0),
    } : null,
    recentRounds,
  };
}

const BOND_MILESTONES = [
  { tierCoins: 100_000, label: '100K', bonusCoins: 10_000, rewards: [] },
  { tierCoins: 500_000, label: '500K', bonusCoins: 50_000, rewards: [] },
  { tierCoins: 1_000_000, label: '1M', bonusCoins: 120_000, rewards: [] },
  { tierCoins: 5_000_000, label: '5M', bonusCoins: 600_000, rewards: [] },
];

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (!isSafeApiOrigin(request)) return errorResponse('Forbidden origin.', 403);
  if (!env?.DB) {
    return jsonResponse(
      { error: 'Cloudflare D1 binding "DB" is not configured. Bind your D1 database in wrangler.toml / Pages settings.' },
      503
    );
  }

  const url = new URL(request.url);
  const pathname = url.pathname;

  try {
    const liveMatch = matchPath(pathname, '/api/rooms/:id/live');
    if (liveMatch && request.method === 'GET') {
      const res = await handleRoomsRoutes(request, env, pathname);
      if (res && res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        return jsonResponse(await enrichLiveState(env, liveMatch.id, data));
      }
      if (res) return res;
    }

    const contribMatch = matchPath(pathname, '/api/rooms/:id/contributions');
    if (contribMatch && request.method === 'GET') {
      const res = await handleRoomsRoutes(request, env, pathname);
      if (res && res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        const empty = { results: [] as Array<Record<string, unknown>> };
        const [sentRes, recvRes] = await Promise.all([
          env.DB.prepare('SELECT sender_id as userId, SUM(coin_cost) as total FROM gift_transactions WHERE room_id = ? GROUP BY sender_id')
            .bind(contribMatch.id).all<Record<string, unknown>>().catch(() => empty),
          env.DB.prepare('SELECT receiver_id as userId, SUM(coin_cost) as total FROM gift_transactions WHERE room_id = ? GROUP BY receiver_id')
            .bind(contribMatch.id).all<Record<string, unknown>>().catch(() => empty),
        ]);
        const sentTotals: Record<string, number> = {};
        for (const r of sentRes.results || []) if (r.userId) sentTotals[String(r.userId)] = Number(r.total || 0);
        const receivedTotals: Record<string, number> = {};
        for (const r of recvRes.results || []) if (r.userId) receivedTotals[String(r.userId)] = Number(r.total || 0);
        return jsonResponse({ ...data, sentTotals, receivedTotals });
      }
      if (res) return res;
    }

    const actionMatch = matchPath(pathname, '/api/rooms/:id/action');
    if (actionMatch && request.method === 'POST') {
      const rawText = await request.text();
      let body: Record<string, unknown> = {};
      try { body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {}; } catch {}
      const actionType = String(body.type || '');
      let forwarded: Record<string, unknown> = body;
      if (actionType === 'voice:mute') {
        forwarded = { ...body, type: 'seat:mute', muted: body.isMuted ?? body.muted };
      } else if (actionType === 'room:mod-unseat' || actionType === 'room:mod-kick') {
        forwarded = { ...body, type: 'seat:kick' };
      } else if (actionType === 'room:mod-mute') {
        forwarded = { ...body, type: 'seat:mute-user', muted: body.isMuted ?? body.muted };
      } else if (actionType === 'music:control') {
        const act = String(body.action || '');
        if (act === 'play') forwarded = { type: 'music:update', isPlaying: true, ...(typeof body.positionSec === 'number' ? { positionSec: body.positionSec } : {}) };
        else if (act === 'pause') forwarded = { type: 'music:update', isPlaying: false, ...(typeof body.positionSec === 'number' ? { positionSec: body.positionSec } : {}) };
        else if (act === 'seek') forwarded = { type: 'music:update', ...(typeof body.positionSec === 'number' ? { positionSec: body.positionSec } : {}) };
        else if (act === 'select') forwarded = { type: 'music:update', trackId: body.trackId, customUrl: '', customTitle: '', youtubeVideoId: '', isPlaying: true, positionSec: 0 };
        else if (act === 'custom') forwarded = { type: 'music:update', customUrl: body.url, customTitle: body.title || 'Room Audio Stream', youtubeVideoId: '', isPlaying: true, positionSec: 0 };
        else if (act === 'youtube') forwarded = { type: 'music:update', youtubeVideoId: body.videoId, customTitle: body.title || 'YouTube Video', customUrl: '', isPlaying: true, positionSec: 0 };
        else if (act === 'stop-youtube') forwarded = { type: 'music:update', youtubeVideoId: '', customTitle: '', isPlaying: false, positionSec: 0 };
      }
      const fwdHeaders = new Headers(request.headers);
      fwdHeaders.delete('content-length');
      const fwdReq = new Request(request.url, {
        method: request.method,
        headers: fwdHeaders,
        body: JSON.stringify(forwarded),
      });
      const res = await handleRoomsRoutes(fwdReq, env, pathname);
      if (res && res.ok) {
        const data = (await res.json()) as { state?: Record<string, unknown> };
        if (data?.state) {
          if (actionType === 'gift:send') {
            const giftId = String(body.giftId || '');
            const qty = Math.max(1, Math.min(999, Math.floor(Number(body.quantity || 1))));
            const sender = await resolveAuthUser(request, env);
            if (sender && giftId) {
              const cat = await getResolvedGiftCatalog(env, { includeDisabled: false });
              const gift = [...cat.builtIn, ...cat.custom].find((g) => g.id === giftId);
              if (gift && gift.category === 'lucky') {
                const totalCost = gift.cost * qty;
                const roll = Math.random();
                const mult = roll < 0.35 ? 0 : roll < 0.65 ? 0.5 : roll < 0.85 ? 1 : roll < 0.96 ? 1.5 : 2;
                const backupCoins = Math.floor(totalCost * mult);
                const msgs = Array.isArray(data.state.messages) ? (data.state.messages as Array<Record<string, unknown>>) : [];
                const lastGift = [...msgs].reverse().find((m) => m.type === 'gift' && String(m.userId) === sender.id);
                if (backupCoins > 0 && lastGift?.id) {
                  await awardUserCoins(env, sender.id, backupCoins, `Lucky winback: ${gift.name}`, { category: 'bonus', roomId: actionMatch.id });
                  await env.DB.prepare(
                    `INSERT OR IGNORE INTO lucky_backup_events (id, event_key, user_id, room_id, gift_id, combo_count, spend_amount, backup_coins, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
                  ).bind(crypto.randomUUID(), String(lastGift.id), sender.id, actionMatch.id, gift.id, qty, totalCost, backupCoins, new Date().toISOString()).run().catch(() => {});
                }
              }
            }
          }
          data.state = await enrichLiveState(env, actionMatch.id, data.state);
        }
        return jsonResponse(data);
      }
      if (res) return res;
    }

    const autoHist = matchPath(pathname, '/api/autogames/:gameId/history');
    if (autoHist && request.method === 'GET') {
      const st = await buildAutoGameState(env, autoHist.gameId);
      return jsonResponse({ roundHistory: st.recentRounds, myHistory: [], allBetsHistory: [] });
    }
    const autoBet = matchPath(pathname, '/api/autogames/:gameId/bet');
    if (autoBet && request.method === 'POST') {
      const authRes = await requireAuth(request, env);
      if ('response' in authRes) return authRes.response;
      const b = await readJsonBody<{ choice?: string; sideIndex?: number; amount?: number }>(request);
      const amount = Math.max(100, Math.floor(Number(b.amount || 1000)));
      if (Number(authRes.user.coins || 0) < amount) return errorResponse('Insufficient coins.', 400);
      const meta = getGameMeta(autoBet.gameId);
      const choice = String(b.choice || meta.choices[Number(b.sideIndex ?? 0)]?.id || meta.choices[0].id);
      const user = await awardUserCoins(env, authRes.user.id, -amount, `${meta.gameName} Bet`, { category: 'games' });

      const CYCLE_MS = 24_000;
      const roundNumber = Math.floor(Date.now() / CYCLE_MS);
      const key = `ag_bets_${autoBet.gameId}_${roundNumber}`;
      let bets: StoredBet[] = [];
      try {
        const raw = await getAppSetting(env, key);
        if (raw) bets = JSON.parse(raw) as StoredBet[];
      } catch {}
      const bet: StoredBet = {
        id: crypto.randomUUID(),
        roundId: `${autoBet.gameId}-${roundNumber}`,
        gameId: autoBet.gameId,
        roundNumber,
        userId: user.id,
        username: user.username,
        displayName: user.display_name,
        avatarUrl: user.avatar_url || '',
        isComputer: false,
        choice,
        amount,
        payout: 0,
        multiplier: 0,
        settled: false,
        createdAt: new Date().toISOString(),
      };
      bets.push(bet);
      await setAppSetting(env, key, JSON.stringify(bets.slice(-60))).catch(() => {});
      const state = await buildAutoGameState(env, autoBet.gameId, user.id);
      return jsonResponse({ state, bet, user: await mapUserProfileAsync(env, user) });
    }

    if (pathname === '/api/fruit-wheel/state' && request.method === 'GET') {
      const res = await handleAdminAndGamesRoutes(request, env, pathname);
      const data = res && res.ok ? ((await res.json()) as Record<string, unknown>) : {};
      const st = (data.settings && typeof data.settings === 'object' ? data.settings : {}) as Record<string, unknown>;
      return jsonResponse({
        ...data,
        settings: {
          enabled: true,
          minBet: Number(st.minBet ?? 1000),
          maxBet: Number(st.maxBet ?? 100_000_000),
          watermelonMultiplier: Number(st.watermelonMultiplier ?? 2),
          sevenMultiplier: Number(st.sevenMultiplier ?? 8),
          plumMultiplier: Number(st.plumMultiplier ?? 2),
          watermelonWeight: Number(st.watermelonWeight ?? 42),
          plumWeight: Number(st.plumWeight ?? 42),
          sevenWeight: Number(st.sevenWeight ?? 16),
        },
        history: Array.isArray(data.history) ? data.history : [],
        myHistory: Array.isArray(data.myHistory) ? data.myHistory : [],
        bigWinners: Array.isArray(data.bigWinners) ? data.bigWinners : [],
        lastBet: data.lastBet ?? null,
      });
    }
    if (pathname === '/api/jackpot-slot/state' && request.method === 'GET') {
      const res = await handleAdminAndGamesRoutes(request, env, pathname);
      const data = res && res.ok ? ((await res.json()) as Record<string, unknown>) : {};
      const st = (data.settings && typeof data.settings === 'object' ? data.settings : {}) as Record<string, unknown>;
      return jsonResponse({
        ...data,
        settings: {
          enabled: true,
          minBet: Number(st.minBet ?? 1000),
          maxBet: Number(st.maxBet ?? 100_000_000),
        },
        history: Array.isArray(data.history) ? data.history : [],
        myHistory: Array.isArray(data.myHistory) ? data.myHistory : [],
        todayWin: Number(data.todayWin || 0),
        nextRoundNumber: Number(data.nextRoundNumber || 1),
      });
    }
    if (pathname === '/api/control/fruit-wheel' && request.method === 'GET') {
      const res = await handleAdminAndGamesRoutes(request, env, pathname);
      if (res && res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        const st = (data.settings && typeof data.settings === 'object' ? data.settings : {}) as Record<string, unknown>;
        const fs = (data.stats && typeof data.stats === 'object' ? data.stats : {}) as Record<string, unknown>;
        return jsonResponse({
          ...data,
          settings: { enabled: true, minBet: 1000, maxBet: 100_000_000, ...st },
          stats: {
            totalSpins: Number(fs.totalSpins || 0),
            totalWagered: Number(fs.totalWagered || 0),
            totalPaidOut: Number(fs.totalPaidOut || 0),
          },
          bets: Array.isArray(data.bets) ? data.bets : [],
        });
      }
      if (res) return res;
    }
    if (pathname === '/api/control/ledger' && request.method === 'GET') {
      const res = await handleAdminAndGamesRoutes(request, env, pathname);
      if (res && res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        const since24h = new Date(Date.now() - 86_400_000).toISOString();
        const txAgg = await env.DB.prepare(
          `SELECT
            COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) as minted24h,
            COALESCE(SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END), 0) as deducted24h
           FROM coin_transactions WHERE created_at >= ?`
        ).bind(since24h).first<{ minted24h: number; deducted24h: number }>().catch(() => ({ minted24h: 0, deducted24h: 0 }));
        return jsonResponse({
          ledger: Array.isArray(data.ledger) ? data.ledger : [],
          quota: {
            unlimited: true,
            usesOwnBalance: false,
            maxPerTransfer: 99_999_999,
            dailyLimit: 99_999_999,
            used24h: 0,
            remaining24h: 99_999_999,
          },
          stats24h: {
            minted24h: Number(txAgg?.minted24h || 0),
            deducted24h: Number(txAgg?.deducted24h || 0),
          },
        });
      }
      if (res) return res;
    }

    const autoState = matchPath(pathname, '/api/autogames/:gameId/state') || matchPath(pathname, '/api/autogames/:gameId');
    if (autoState && request.method === 'GET') {
      const viewer = await resolveAuthUser(request, env);
      return jsonResponse({ state: await buildAutoGameState(env, autoState.gameId, viewer?.id) });
    }

    if (pathname === '/api/control/dashboard' && request.method === 'GET') {
      const res = await handleAdminAndGamesRoutes(request, env, pathname);
      if (res && res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        const rawStats = (data.stats && typeof data.stats === 'object' ? data.stats : {}) as Record<string, unknown>;
        const since24h = new Date(Date.now() - 86_400_000).toISOString();
        const txAgg = await env.DB.prepare(
          `SELECT
            COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) as minted24h,
            COALESCE(SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END), 0) as deducted24h
           FROM coin_transactions WHERE created_at >= ?`
        ).bind(since24h).first<{ minted24h: number; deducted24h: number }>().catch(() => ({ minted24h: 0, deducted24h: 0 }));

        const fixUser = (u: Record<string, unknown>) => ({
          ...u,
          coins: Number(u.coins || 0),
          giftsReceivedValue: Number(u.giftsReceivedValue || 0),
          giftsSentValue: Number(u.giftsSentValue || 0),
          wins: Number(u.wins || 0),
        });
        const fixUsers = (arr: unknown) => Array.isArray(arr) ? arr.map((u) => fixUser(u as Record<string, unknown>)) : [];
        const rawQuota = (data.myCoinQuota && typeof data.myCoinQuota === 'object' ? data.myCoinQuota : {}) as Record<string, unknown>;

        return jsonResponse({
          ...data,
          stats: {
            totalUsers: Number(rawStats.totalUsers || 0),
            totalCoins: Number(rawStats.totalCoins || 0),
            totalGiftsValue: Number(rawStats.totalGiftsValue || 0),
            totalRooms: Number(rawStats.totalRooms || 0),
            totalAgencies: Number(rawStats.totalAgencies || 0),
            totalBds: Number(rawStats.totalBds || 0),
            totalAdmins: Number(rawStats.totalAdmins || 0),
            minted24h: Number(rawStats.minted24h ?? txAgg?.minted24h ?? 0),
            deducted24h: Number(rawStats.deducted24h ?? txAgg?.deducted24h ?? 0),
          },
          users: fixUsers(data.users),
          bdList: fixUsers(data.bdList),
          agencyList: fixUsers(data.agencyList),
          hierarchyHosts: fixUsers(data.hierarchyHosts),
          agencyRoster: fixUsers(data.agencyRoster),
          staffList: fixUsers(data.staffList),
          myCoinQuota: {
            unlimited: Boolean(rawQuota.unlimited ?? true),
            usesOwnBalance: Boolean(rawQuota.usesOwnBalance ?? false),
            maxPerTransfer: Number(rawQuota.maxPerTransfer ?? 99_999_999),
            dailyLimit: Number(rawQuota.dailyLimit ?? 99_999_999),
            used24h: Number(rawQuota.used24h ?? 0),
            remaining24h: Number(rawQuota.remaining24h ?? 99_999_999),
          },
          recentLedger: Array.isArray(data.recentLedger) ? data.recentLedger : [],
          customRoles: Array.isArray(data.customRoles) ? data.customRoles : [],
          customFrames: Array.isArray(data.customFrames) ? data.customFrames : [],
          privilegeGrants: Array.isArray(data.privilegeGrants) ? data.privilegeGrants : [],
          coinPackages: Array.isArray(data.coinPackages) ? data.coinPackages : [],
          coinSales: Array.isArray(data.coinSales) ? data.coinSales : [],
          pendingRequests: Array.isArray(data.pendingRequests) ? data.pendingRequests : [],
        });
      }
      if (res) return res;
    }

    if (pathname === '/api/families' && request.method === 'GET') {
      const res = await handleSocialRoutes(request, env, pathname);
      if (res && res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        const myFamId = data.myFamilyId ? String(data.myFamilyId) : null;
        const list = Array.isArray(data.families) ? (data.families as Array<Record<string, unknown>>) : [];
        const families = list.map((f, idx) => ({
          ...f,
          rank: Number(f.rank ?? idx + 1),
          ownerName: String(f.ownerName || 'Leader'),
          memberCount: Number(f.memberCount || 1),
          totalCoins: Number(f.totalCoins || 0),
          giftCoins: Number(f.giftCoins ?? f.totalCoins ?? 0),
          isMember: Boolean(myFamId && String(f.id) === myFamId),
        }));
        return jsonResponse({ ...data, families });
      }
      if (res) return res;
    }
    const famMembersMatch = matchPath(pathname, '/api/families/:id/members');
    if (famMembersMatch && request.method === 'GET') {
      const res = await handleSocialRoutes(request, env, pathname);
      if (res && res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        const fam = (data.family && typeof data.family === 'object' ? data.family : null) as Record<string, unknown> | null;
        const members = Array.isArray(data.members)
          ? (data.members as Array<Record<string, unknown>>).map((m) => ({
              ...m,
              coins: Number(m.coins || 0),
              giftCoins: Number(m.giftCoins ?? m.coins ?? 0),
              giftCount: Number(m.giftCount || 0),
            }))
          : [];
        return jsonResponse({
          ...data,
          family: fam
            ? {
                ...fam,
                ownerId: fam.ownerId ?? fam.owner_id,
                ownerName: fam.ownerName ?? fam.owner_name ?? 'Leader',
                memberCount: Number(fam.memberCount ?? members.length ?? 1),
                giftCoins: Number(fam.giftCoins ?? fam.totalCoins ?? 0),
                totalCoins: Number(fam.totalCoins ?? 0),
                createdAt: fam.createdAt ?? fam.created_at,
              }
            : null,
          members,
        });
      }
      if (res) return res;
    }

    if (pathname === '/api/families' && request.method === 'POST') {
      const authRes = await requireAuth(request, env);
      if ('response' in authRes) return authRes.response;
      const { user } = authRes;
      const b = await readJsonBody<{ name?: string; tag?: string; description?: string; emblem?: string }>(request);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const fam = {
        id,
        name: String(b.name || 'Royal Family').trim().slice(0, 40) || 'Royal Family',
        tag: String(b.tag || 'RJ').toUpperCase().trim().slice(0, 6) || 'RJ',
        description: String(b.description || '').slice(0, 180),
        emblem: String(b.emblem || 'crown'),
        ownerId: user.id,
        ownerName: user.display_name,
        memberCount: 1,
        totalCoins: 0,
        giftCoins: 0,
        createdAt: now,
      };
      try {
        await env.DB.prepare(
          'INSERT INTO families (id, name, tag, description, emblem, owner_id, owner_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(fam.id, fam.name, fam.tag, fam.description, fam.emblem, fam.ownerId, fam.ownerName, now).run();
      } catch {
        await env.DB.prepare(
          'INSERT INTO families (id, name, tag, description, emblem, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).bind(fam.id, fam.name, fam.tag, fam.description, fam.emblem, fam.ownerId, now).run();
      }
      await env.DB.prepare("INSERT OR REPLACE INTO family_members (family_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)")
        .bind(fam.id, user.id, now).run();
      return jsonResponse({ ok: true, id: fam.id, family: fam }, 201);
    }

    if (pathname === '/api/bonds' && request.method === 'GET') {
      const authRes = await requireAuth(request, env);
      if ('response' in authRes) return authRes.response;
      const me = authRes.user;
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();

      let rawRows: Array<Record<string, unknown>> = [];
      try {
        const res = await env.DB.prepare('SELECT * FROM relationship_bonds WHERE user_a_id = ? OR user_b_id = ? ORDER BY created_at DESC')
          .bind(me.id, me.id).all<Record<string, unknown>>();
        rawRows = res.results || [];
      } catch {
        const res = await env.DB.prepare('SELECT * FROM social_bonds WHERE creator_id = ? OR partner_id = ? ORDER BY created_at DESC')
          .bind(me.id, me.id).all<Record<string, unknown>>().catch(() => ({ results: [] as Array<Record<string, unknown>> }));
        rawRows = (res.results || []).map((r) => ({
          id: r.id,
          user_a_id: r.creator_id,
          user_b_id: r.partner_id,
          bond_type: r.bond_type,
          slot_number: r.slot_number || 1,
          cost_coins: r.cost_coins || 1_000_000,
          created_at: r.created_at,
        }));
      }

      const bonds = [];
      for (const r of rawRows) {
        const aId = String(r.user_a_id || '');
        const bId = String(r.user_b_id || '');
        const partnerId = aId === me.id ? bId : aId;
        const partnerRow = await getUserById(env, partnerId);
        if (!partnerRow) continue;
        const pub = await mapPublicUserAsync(env, partnerRow);
        bonds.push({
          id: String(r.id),
          bondType: String(r.bond_type || 'brother'),
          slotNumber: Number(r.slot_number || 1),
          creatorId: aId,
          partnerId,
          partner: {
            id: pub.id,
            username: pub.username,
            displayName: pub.displayName,
            avatarUrl: pub.avatarUrl,
            vipTier: pub.vipTier,
            activeFrameMeta: pub.activeFrameMeta || null,
          },
          costCoins: Number(r.cost_coins || 1_000_000),
          giftTotal: Number(r.xp || 0),
          claimedTiers: [],
          isInitiator: aId === me.id,
          createdAt: String(r.created_at || new Date().toISOString()),
        });
      }

      const candRows = q
        ? await env.DB.prepare('SELECT * FROM users WHERE id != ? AND (LOWER(username) LIKE ? OR LOWER(display_name) LIKE ?) LIMIT 40')
            .bind(me.id, `%${q}%`, `%${q}%`).all<Record<string, unknown>>()
        : await env.DB.prepare('SELECT * FROM users WHERE id != ? ORDER BY created_at DESC LIMIT 40')
            .bind(me.id).all<Record<string, unknown>>();
      const candidates = await Promise.all(
        (candRows.results || []).map(async (u) => {
          const pub = await mapPublicUserAsync(env, u as never);
          return {
            id: pub.id,
            username: pub.username,
            displayName: pub.displayName,
            avatarUrl: pub.avatarUrl,
            vipTier: pub.vipTier,
            activeFrameMeta: pub.activeFrameMeta || null,
          };
        })
      );

      return jsonResponse({
        bindCostCoins: 1_000_000,
        seasonEndsAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        bonds,
        candidates,
        milestones: { cp: BOND_MILESTONES, brother: BOND_MILESTONES, sister: BOND_MILESTONES },
        recentWins: [],
      });
    }

    if (pathname === '/api/bonds' && request.method === 'POST') {
      const authRes = await requireAuth(request, env);
      if ('response' in authRes) return authRes.response;
      const b = await readJsonBody<{ targetUserId?: string; partnerId?: string; bondType?: string; slotNumber?: number }>(request);
      const partnerId = String(b.partnerId || b.targetUserId || '');
      if (!partnerId) return errorResponse('Select a partner.', 400);
      const partnerRow = await getUserById(env, partnerId);
      if (!partnerRow) return errorResponse('Partner not found.', 404);
      const bondType = String(b.bondType || 'brother');
      const slotNumber = Math.max(1, Math.min(3, Math.floor(Number(b.slotNumber || 1))));
      const costCoins = 1_000_000;
      if (Number(authRes.user.coins || 0) < costCoins) return errorResponse('Need 1,000,000 Royal Coins to bind.', 400);
      const updatedUser = await awardUserCoins(env, authRes.user.id, -costCoins, `Bind ${bondType} #${slotNumber}`, { category: 'bonus' });
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      try {
        await env.DB.prepare(
          'INSERT INTO relationship_bonds (id, user_a_id, user_b_id, bond_type, slot_number, cost_coins, xp, level, claimed_milestone, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, 1, 0, ?)'
        ).bind(id, updatedUser.id, partnerId, bondType, slotNumber, costCoins, now).run();
      } catch {
        await env.DB.prepare(
          'INSERT INTO social_bonds (id, bond_type, slot_number, creator_id, partner_id, cost_coins, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).bind(id, bondType, slotNumber, updatedUser.id, partnerId, costCoins, now).run();
      }
      const pub = await mapPublicUserAsync(env, partnerRow);
      return jsonResponse({
        bond: {
          id,
          bondType,
          slotNumber,
          creatorId: updatedUser.id,
          partnerId,
          partner: {
            id: pub.id,
            username: pub.username,
            displayName: pub.displayName,
            avatarUrl: pub.avatarUrl,
            vipTier: pub.vipTier,
            activeFrameMeta: pub.activeFrameMeta || null,
          },
          costCoins,
          giftTotal: 0,
          claimedTiers: [],
          isInitiator: true,
          createdAt: now,
        },
        user: await mapUserProfileAsync(env, updatedUser),
      }, 201);
    }

    const bondDel = matchPath(pathname, '/api/bonds/:id');
    if (bondDel && request.method === 'DELETE') {
      const authRes = await requireAuth(request, env);
      if ('response' in authRes) return authRes.response;
      await env.DB.prepare('DELETE FROM relationship_bonds WHERE id = ? AND (user_a_id = ? OR user_b_id = ?)')
        .bind(bondDel.id, authRes.user.id, authRes.user.id).run().catch(() => {});
      await env.DB.prepare('DELETE FROM social_bonds WHERE id = ? AND (creator_id = ? OR partner_id = ?)')
        .bind(bondDel.id, authRes.user.id, authRes.user.id).run().catch(() => {});
      return jsonResponse({ ok: true });
    }

    const res =
      (await handleAuthAndProfileRoutes(request, env, pathname)) ||
      (await handleEconomyRoutes(request, env, pathname)) ||
      (await handleRoomsRoutes(request, env, pathname)) ||
      (await handleSocialRoutes(request, env, pathname)) ||
      (await handleAdminAndGamesRoutes(request, env, pathname));
    if (res) return res;
    return errorResponse(`API endpoint not found: ${pathname}`, 404);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error.';
    console.error('[Pages API Error]', pathname, message);
    return errorResponse(message, 500);
  }
}
