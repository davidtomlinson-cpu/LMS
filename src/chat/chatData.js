// Gameweek chat: saved messages, replies, emoji reactions and photos, with live updates through Supabase Realtime.
// Row level security decides who sees what (league members only), so this file only asks; see
// supabase/migrations/20261217230000_gameweek_chat.sql and the two after it.
import { sb } from '../backend/data.js';

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};
const COLS = 'id, league_id, gameweek_id, user_id, body, reply_to, image_path, kind, created_at';
const BUCKET = 'chat-photos';

let gwCache = null;
/** Gameweek id for a season and number (the chat is stored by gameweek id). */
export async function gameweekId(season, number) {
  if (!gwCache) gwCache = sb.from('gameweeks').select('id, season, number').then(must);
  const all = await gwCache;
  const s = season ?? all[all.length - 1]?.season;
  return all.find((g) => g.season === s && g.number === number)?.id ?? null;
}

/** The last 300 messages of one league's chat for one gameweek, oldest first, with their reactions. */
export async function loadChat(leagueId, gwId) {
  const msgs = must(await sb.from('chat_messages').select(COLS).eq('league_id', leagueId).eq('gameweek_id', gwId)
    .order('created_at', { ascending: false }).limit(300)).reverse();
  const reactions = msgs.length
    ? must(await sb.from('chat_reactions').select('id, message_id, user_id, emoji').eq('league_id', leagueId)
      .in('message_id', msgs.map((m) => m.id)))
    : [];
  return { msgs, reactions };
}

/** Message count and the last player message for a league's gameweek chat, for the card on the league table. */
export async function chatSummary(leagueId, gwId) {
  const { count } = await sb.from('chat_messages').select('id', { count: 'exact', head: true })
    .eq('league_id', leagueId).eq('gameweek_id', gwId);
  const last = must(await sb.from('chat_messages').select(COLS).eq('league_id', leagueId).eq('gameweek_id', gwId)
    .order('created_at', { ascending: false }).limit(1))[0] || null;
  return { count: count || 0, last };
}

export const sendMessage = async ({ leagueId, gwId, body, replyTo, imagePath }) =>
  must(await sb.from('chat_messages').insert({
    league_id: leagueId, gameweek_id: gwId, body: body || '', reply_to: replyTo || null, image_path: imagePath || null,
  }).select(COLS).single());

export const addReaction = async (leagueId, messageId, emoji) =>
  must(await sb.from('chat_reactions').insert({ league_id: leagueId, message_id: messageId, emoji })
    .select('id, message_id, user_id, emoji').single());

export const removeReaction = async (id) => must(await sb.from('chat_reactions').delete().eq('id', id));

/** Short-lived links for private photos (the bucket isn't public). */
export async function photoUrls(paths) {
  if (!paths.length) return {};
  const rows = must(await sb.storage.from(BUCKET).createSignedUrls(paths, 6 * 3600));
  return Object.fromEntries(rows.filter((r) => r.signedUrl).map((r) => [r.path, r.signedUrl]));
}

/** Shrink a photo to at most 1600px on its long side as a JPEG, so uploads are quick and well under the 5 MB cap. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => bad(new Error('That file isn’t a photo we can read.'));
      i.src = url;
    });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Upload a photo to <league>/<you>/<random>.jpg and return its path. */
export async function uploadPhoto(leagueId, uid, file) {
  const blob = await shrink(file);
  const path = `${leagueId}/${uid}/${crypto.randomUUID()}.jpg`;
  must(await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' }));
  return path;
}

/**
 * Live updates for one league's chat. Realtime checks row level security for each listener, so a player only
 * receives their own leagues' messages. Returns a function that stops listening.
 */
export function subscribeChat(leagueId, { onMessage, onReaction, onUnreact, onReconnect }) {
  let first = true;
  const ch = sb.channel(`chat:${leagueId}:${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `league_id=eq.${leagueId}` },
      (p) => onMessage(p.new))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_reactions', filter: `league_id=eq.${leagueId}` },
      (p) => onReaction(p.new))
    // Deletes arrive with the row id only (Realtime can't check RLS on a deleted row), so match on id.
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_reactions' }, (p) => onUnreact(p.old?.id))
    .subscribe((status) => {
      if (status !== 'SUBSCRIBED') return;
      // After a dropped connection, reload so nothing sent in the gap is missed.
      if (!first) onReconnect?.();
      first = false;
    });
  return () => sb.removeChannel(ch);
}
