import { isSafeApiOrigin, resolveAuthUser } from '../_shared/auth.ts';
import { errorResponse, jsonResponse, matchPath, type PagesContext, type PagesEnv } from '../_shared/cfTypes.ts';
import { awardUserCoins, getResolvedGiftCatalog } from '../_shared/dbHelpers.ts';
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

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  if (!isSafeApiOrigin(request)) {
    return errorResponse('Forbidden origin.', 403);
  }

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
