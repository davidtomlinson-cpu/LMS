// Gameweek chat for real leagues. Hand-written, not generated, in the design's "Gameweek N Chat" style.
//
// Each league has a separate chat for every gameweek; only that league's members can read or post. Tap a message to
// reply to it or react with an emoji. The smiley adds emojis to what you're typing and the camera sends a photo.
// Penalty wheel spin codes and results post here on their own (a database trigger on wheel_spins).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { message as errText } from '../backend/data.js';
import {
  addReaction, gameweekId, loadChat, photoUrls, removeReaction, sendMessage, subscribeChat, uploadPhoto,
} from './chatData.js';

const ORANGE = '#ff5b1f';
const QUICK = ['👍', '😂', '🔥', '😬', '😭', '⚽'];
const EMOJIS = ('😀 😂 🤣 😅 😊 😉 😎 🤔 🙄 😬 😱 😭 😡 🤯 🥳 🤞 👍 👎 👏 🙌 🙏 💪 🤝 👀 ⚽ 🥅 🏆 🎯 🔥 💯 ✅ ❌ '
  + '🚨 💀 🤡 🐐 🍀 💸 💰 🎉 ❤️ 💔 😴 🤐 🫣 🫡 🥶 🤬').split(' ');
const fmt = (iso, opts) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour12: false, ...opts }).format(new Date(iso));
const when = (iso) => fmt(iso, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const iconBtn = { width: 44, height: 44, borderRadius: 22, border: 0, background: '#1c1c1c', color: '#f5f5f4', font: '400 20px/1 system-ui', cursor: 'pointer', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' };

export default function GameweekChat({ league: L, me, season, gwNums, initialGw, openGw, onBack, onWheel, flash }) {
  const [gw, setGw] = useState(initialGw);
  const [gwId, setGwId] = useState(null);
  const [msgs, setMsgs] = useState(null); // null while loading
  const [reacts, setReacts] = useState([]);
  const [urls, setUrls] = useState({});
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [photo, setPhoto] = useState(null); // { file, preview }
  const [menu, setMenu] = useState(null); // the message tapped
  const [picker, setPicker] = useState(false);
  const [viewer, setViewer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [glow, setGlow] = useState(null);
  const scroller = useRef(null);
  const input = useRef(null);
  const fileIn = useRef(null);
  const reloadRef = useRef(null);

  const names = useMemo(() => {
    const n = { [me.id]: me.name };
    for (const r of L.roster || []) n[r.uid] = r.name;
    return n;
  }, [L, me]);
  const nameOf = (uid) => names[uid] || 'Player';
  const nearBottom = () => {
    const el = scroller.current;
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 160;
  };
  const toBottom = () => setTimeout(() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; }, 40);

  // Load the chosen gameweek's chat, then listen for new messages and reactions.
  useEffect(() => {
    let live = true;
    let stop = () => {};
    setMsgs(null);
    setReplyTo(null);
    (async () => {
      try {
        const id = await gameweekId(season, gw);
        if (!live) return;
        setGwId(id);
        if (!id) return setMsgs([]);
        const reload = async () => {
          const d = await loadChat(L.id, id);
          if (!live) return;
          setMsgs(d.msgs);
          setReacts(d.reactions);
          toBottom();
        };
        reloadRef.current = reload;
        await reload();
        stop = subscribeChat(L.id, {
          onMessage: (m) => {
            if (m.gameweek_id !== id) return;
            const stick = nearBottom();
            setMsgs((cur) => (!cur || cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
            if (stick) toBottom();
          },
          onReaction: (r) => setReacts((cur) => (cur.some((x) => x.id === r.id) ? cur : [...cur, r])),
          onUnreact: (rid) => setReacts((cur) => cur.filter((x) => x.id !== rid)),
          onReconnect: () => reload().catch(() => {}),
        });
      } catch (e) {
        if (live) { setMsgs([]); flash(errText(e)); }
      }
    })();
    return () => { live = false; stop(); };
  }, [L.id, gw, season]);

  // Signed links for any photos we haven't got a link for yet.
  useEffect(() => {
    const need = (msgs || []).map((m) => m.image_path).filter((p) => p && !urls[p]);
    if (need.length) photoUrls(need).then((u) => setUrls((cur) => ({ ...cur, ...u }))).catch(() => {});
  }, [msgs]);

  const byId = useMemo(() => Object.fromEntries((msgs || []).map((m) => [m.id, m])), [msgs]);
  const reactsFor = (id) => {
    const g = {};
    for (const r of reacts) if (r.message_id === id) (g[r.emoji] = g[r.emoji] || []).push(r);
    return Object.entries(g).map(([emoji, rs]) => ({ emoji, n: rs.length, mine: rs.find((r) => r.user_id === me.id) }));
  };

  const toggle = async (m, emoji) => {
    setMenu(null);
    const mine = reacts.find((r) => r.message_id === m.id && r.user_id === me.id && r.emoji === emoji);
    try {
      if (mine) {
        setReacts((cur) => cur.filter((x) => x.id !== mine.id));
        await removeReaction(mine.id);
      } else {
        const r = await addReaction(L.id, m.id, emoji);
        setReacts((cur) => (cur.some((x) => x.id === r.id) ? cur : [...cur, r]));
      }
    } catch (e) {
      flash(errText(e));
      reloadRef.current?.().catch(() => {});
    }
  };

  const pickPhoto = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return flash('Pick a photo to send.');
    setPhoto({ file, preview: URL.createObjectURL(file) });
  };

  const canSend = !busy && !!gwId && (draft.trim() || photo);
  const send = async (e) => {
    e?.preventDefault();
    if (!canSend) return;
    setBusy(true);
    try {
      const imagePath = photo ? await uploadPhoto(L.id, me.id, photo.file) : null;
      const m = await sendMessage({ leagueId: L.id, gwId, body: draft.trim(), replyTo: replyTo?.id, imagePath });
      setMsgs((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
      setDraft('');
      setReplyTo(null);
      if (photo) URL.revokeObjectURL(photo.preview);
      setPhoto(null);
      setPicker(false);
      toBottom();
    } catch (err) {
      flash(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const addEmoji = (em) => {
    const el = input.current;
    const a = el?.selectionStart ?? draft.length;
    const b = el?.selectionEnd ?? draft.length;
    const next = (draft.slice(0, a) + em + draft.slice(b)).slice(0, 500);
    setDraft(next);
    setTimeout(() => { if (el) { el.focus(); el.setSelectionRange(a + em.length, a + em.length); } }, 0);
  };

  const jumpTo = (id) => {
    const el = document.getElementById(`chat-msg-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setGlow(id);
    setTimeout(() => setGlow(null), 1400);
  };

  const preview = (m) => (m.kind !== 'user' ? m.body.split('\n')[0] : m.body.trim() || (m.image_path ? '📷 Photo' : ''));
  const isOpen = openGw && gw === openGw.number;

  // ---- one row per message, in the design's bubbles
  const rows = (msgs || []).map((m, i) => {
    const prev = msgs[i - 1];
    const reactions = reactsFor(m.id);
    const reactRow = reactions.length > 0 && (
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', padding: '0 6px', marginTop: -2 }}>
        {reactions.map((r) => (
          <button key={r.emoji} onClick={() => toggle(m, r.emoji)} style={{
            height: 26, padding: '0 8px', borderRadius: 13, cursor: 'pointer', font: '500 12.5px Geist,system-ui,sans-serif',
            border: `1px solid ${r.mine ? 'rgba(255,91,31,.6)' : '#2a2a2a'}`, background: r.mine ? 'rgba(255,91,31,.14)' : '#191919', color: '#e6e6e3',
          }}>{r.emoji} {r.n > 1 ? r.n : ''}</button>
        ))}
      </div>
    );
    if (m.kind !== 'user') {
      const [title, ...rest] = m.body.split('\n');
      return (
        <div key={m.id} id={`chat-msg-${m.id}`} style={{ display: 'flex', flexDirection: 'column', gap: 4, margin: '6px 0' }}>
          <button onClick={() => setMenu(m)} style={{
            textAlign: 'left', cursor: 'pointer', color: '#f5f5f4', borderRadius: 20, background: '#1a1a1a',
            border: `1px solid ${glow === m.id ? ORANGE : 'rgba(255,91,31,.4)'}`, padding: '14px 16px', display: 'flex', gap: 12, alignItems: 'flex-start',
          }}>
            <div style={{ width: 40, height: 40, borderRadius: 20, background: 'conic-gradient(#ff5b1f 0 72deg,#262626 72deg 144deg,#b8400f 144deg 216deg,#1c1c1c 216deg 288deg,#3a3a3a 288deg)', border: '3px solid #222', flex: 'none' }} />
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={{ font: '500 11.5px Geist,sans-serif', color: '#ff7a47', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {m.kind === 'wheel_sent' ? 'Spin code sent' : 'Wheel result'} · {when(m.created_at)}
              </span>
              <span style={{ font: '600 15px Geist,sans-serif' }}>{title}</span>
              {rest.join(' ').trim() && <span style={{ font: '400 13.5px/1.45 Geist,sans-serif', color: '#c9c9c6', textWrap: 'pretty' }}>{rest.join(' ')}</span>}
            </div>
          </button>
          {reactRow}
        </div>
      );
    }
    const mine = m.user_id === me.id;
    const cont = prev && prev.kind === 'user' && prev.user_id === m.user_id && +new Date(m.created_at) - +new Date(prev.created_at) < 10 * 60 * 1000;
    const q = m.reply_to ? byId[m.reply_to] : null;
    return (
      <div key={m.id} id={`chat-msg-${m.id}`} style={{ display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start', gap: 3, marginTop: cont ? 0 : 8 }}>
        {!cont && (
          <span style={{ font: '500 12px Geist,sans-serif', color: '#8d8d8a', padding: '0 12px' }}>
            {mine ? when(m.created_at) : `${nameOf(m.user_id)} · ${when(m.created_at)}`}
          </span>
        )}
        <div onClick={() => setMenu(m)} role="button" style={{
          maxWidth: 270, borderRadius: mine ? '20px 20px 6px 20px' : '20px 20px 20px 6px', background: mine ? ORANGE : '#222',
          color: '#f5f5f4', padding: m.image_path && !m.body.trim() && !q ? 4 : '10px 14px', font: '400 15px/1.4 Geist,sans-serif',
          textWrap: 'pretty', cursor: 'pointer', overflowWrap: 'anywhere', boxShadow: glow === m.id ? `0 0 0 2px ${mine ? '#fff' : ORANGE}` : 'none',
          transition: 'box-shadow .3s',
        }}>
          {m.reply_to && (
            <div onClick={(e) => { e.stopPropagation(); if (q) jumpTo(q.id); }} style={{
              borderLeft: `3px solid ${mine ? 'rgba(255,255,255,.7)' : ORANGE}`, background: mine ? 'rgba(0,0,0,.16)' : 'rgba(255,255,255,.05)',
              borderRadius: 10, padding: '6px 10px', marginBottom: 6, font: '400 13px/1.35 Geist,sans-serif',
            }}>
              <div style={{ font: '600 12px Geist,sans-serif', color: mine ? '#fff' : '#ff7a47' }}>{q ? (q.kind !== 'user' ? 'Penalty wheel' : q.user_id === me.id ? 'You' : nameOf(q.user_id)) : 'Earlier message'}</div>
              <div style={{ color: mine ? 'rgba(255,255,255,.85)' : '#a3a3a0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{q ? preview(q) : 'Not loaded'}</div>
            </div>
          )}
          {m.image_path && (
            <div onClick={(e) => { e.stopPropagation(); if (urls[m.image_path]) setViewer(urls[m.image_path]); }}
              style={{ width: 240, maxWidth: '100%', minHeight: urls[m.image_path] ? 0 : 160, borderRadius: 16, overflow: 'hidden', background: '#2a2a2a', marginBottom: m.body.trim() ? 6 : 0 }}>
              {urls[m.image_path] && <img src={urls[m.image_path]} alt="Photo" style={{ display: 'block', width: '100%' }} />}
            </div>
          )}
          {m.body.trim() && <span style={{ whiteSpace: 'pre-wrap' }}>{m.body}</span>}
        </div>
        {reactRow}
      </div>
    );
  });

  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', background: '#111' }}>
      {/* header + gameweek chips */}
      <div style={{ padding: '62px 0 10px', display: 'flex', flexDirection: 'column', gap: 14, flex: 'none', borderBottom: '1px solid #1c1c1c' }}>
        <div style={{ padding: '0 22px', display: 'flex', alignItems: 'center', gap: 14 }}>
          <button onClick={onBack} style={{ width: 48, height: 48, borderRadius: 24, border: 0, background: '#1c1c1c', color: '#f5f5f4', font: '400 26px Geist,sans-serif', cursor: 'pointer', paddingBottom: 4, flex: 'none' }}>‹</button>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ font: '700 22px/1.1 Geist,sans-serif', letterSpacing: '-0.01em' }}>Gameweek {gw} Chat</span>
            <span style={{ font: '400 13px Geist,sans-serif', color: '#8d8d8a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{L.name} · {L.players} player{L.players === 1 ? '' : 's'}</span>
          </div>
          <button onClick={onWheel} aria-label="Penalty wheel board" title="Penalty wheel board" style={{ ...iconBtn, padding: 0 }}>
            <span style={{ width: 26, height: 26, borderRadius: 13, background: 'conic-gradient(#ff5b1f 0 72deg,#4a4a4a 72deg 144deg,#b8400f 144deg 216deg,#333 216deg 288deg,#6a6a6a 288deg)' }} />
          </button>
        </div>
        {gwNums.length > 1 && (
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', padding: '0 22px' }}>
            {gwNums.map((g) => (
              <button key={g} onClick={() => setGw(g)} style={{
                height: 36, minWidth: 58, padding: '0 12px', borderRadius: 18, cursor: 'pointer', flex: 'none', font: "600 12.5px 'Geist Mono',monospace",
                border: `1px solid ${g === gw ? '#f5f5f4' : '#2a2a2a'}`, background: g === gw ? '#f5f5f4' : 'transparent', color: g === gw ? '#111' : '#c9c9c6',
              }}>GW{g}</button>
            ))}
          </div>
        )}
      </div>

      {/* messages */}
      <div ref={scroller} data-scroll="main" style={{ flex: 1, overflowY: 'auto', padding: '14px 16px 16px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {isOpen && (
          <div style={{ alignSelf: 'center', maxWidth: 300, borderRadius: 14, background: '#191919', border: '1px solid #262626', padding: '8px 14px', font: '500 12.5px/1.45 Geist,sans-serif', color: '#a3a3a0', textAlign: 'center' }}>
            GW{gw} picks are open. Deadline {when(openGw.deadline)}.
          </div>
        )}
        {msgs === null && <div style={{ textAlign: 'center', color: '#8d8d8a', font: '400 14px Geist,sans-serif', padding: 30 }}>Loading…</div>}
        {msgs && !msgs.length && <div style={{ textAlign: 'center', color: '#8d8d8a', font: '400 14px Geist,sans-serif', padding: 30 }}>No messages for GW{gw} yet. Say hello.</div>}
        {rows}
      </div>

      {/* composer */}
      <div style={{ flex: 'none', padding: '8px 14px 26px', display: 'flex', flexDirection: 'column', gap: 8, background: '#111', borderTop: '1px solid #1c1c1c' }}>
        {replyTo && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, borderRadius: 16, background: '#1a1a1a', borderLeft: `3px solid ${ORANGE}`, padding: '8px 10px 8px 12px' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ font: '600 12px Geist,sans-serif', color: '#ff7a47' }}>Replying to {replyTo.kind !== 'user' ? 'the penalty wheel' : replyTo.user_id === me.id ? 'yourself' : nameOf(replyTo.user_id)}</div>
              <div style={{ font: '400 13px Geist,sans-serif', color: '#a3a3a0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{preview(replyTo)}</div>
            </div>
            <button onClick={() => setReplyTo(null)} aria-label="Cancel reply" style={{ ...iconBtn, width: 30, height: 30, font: '400 16px system-ui' }}>×</button>
          </div>
        )}
        {photo && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img src={photo.preview} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 12 }} />
            <span style={{ flex: 1, font: '400 13px Geist,sans-serif', color: '#a3a3a0' }}>{busy ? 'Sending photo…' : 'Photo ready. Add a caption or send.'}</span>
            <button onClick={() => { URL.revokeObjectURL(photo.preview); setPhoto(null); }} aria-label="Remove photo" style={{ ...iconBtn, width: 30, height: 30, font: '400 16px system-ui' }}>×</button>
          </div>
        )}
        {picker && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 2, borderRadius: 18, background: '#1a1a1a', border: '1px solid #262626', padding: 8 }}>
            {EMOJIS.map((em) => (
              <button key={em} onClick={() => addEmoji(em)} style={{ height: 38, border: 0, background: 'transparent', font: '22px/1 system-ui', cursor: 'pointer', borderRadius: 10 }}>{em}</button>
            ))}
          </div>
        )}
        <form onSubmit={send} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button type="button" onClick={() => fileIn.current?.click()} aria-label="Send a photo" style={iconBtn}>📷</button>
          <input ref={fileIn} type="file" accept="image/*" onChange={pickPhoto} style={{ display: 'none' }} />
          <button type="button" onClick={() => setPicker((p) => !p)} aria-label="Emojis" style={{ ...iconBtn, background: picker ? '#2a2a2a' : '#1c1c1c' }}>😊</button>
          <input ref={input} value={draft} maxLength={500} onChange={(e) => setDraft(e.target.value)} onFocus={() => setPicker(false)}
            placeholder={isOpen ? 'Message the league' : `Message GW${gw}`}
            style={{ flex: 1, minWidth: 0, height: 48, borderRadius: 24, border: '1.5px solid #262626', background: '#1a1a1a', color: '#f5f5f4', padding: '0 16px', font: '400 15px Geist,sans-serif' }} />
          <button type="submit" disabled={!canSend} aria-label="Send" style={{ ...iconBtn, width: 48, height: 48, borderRadius: 24, background: canSend ? ORANGE : '#2a2a2a', color: '#fff', font: '600 20px Geist,sans-serif', cursor: canSend ? 'pointer' : 'default' }}>↑</button>
        </form>
      </div>

      {/* tap a message: reply or react */}
      {menu && (
        <div onClick={() => setMenu(null)} style={{ position: 'absolute', inset: 0, zIndex: 30, background: 'rgba(0,0,0,.55)', display: 'flex', alignItems: 'flex-end' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', borderRadius: '28px 28px 0 0', background: '#1a1a1a', padding: '18px 18px 34px', display: 'flex', flexDirection: 'column', gap: 14, animation: 'rise .2s' }}>
            <div style={{ font: '400 13px Geist,sans-serif', color: '#8d8d8a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {menu.kind !== 'user' ? 'Penalty wheel' : menu.user_id === me.id ? 'You' : nameOf(menu.user_id)} · {when(menu.created_at)}: {preview(menu)}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              {QUICK.map((em) => {
                const on = reacts.some((r) => r.message_id === menu.id && r.user_id === me.id && r.emoji === em);
                return (
                  <button key={em} onClick={() => toggle(menu, em)} style={{ width: 48, height: 48, borderRadius: 24, border: `1px solid ${on ? ORANGE : '#2a2a2a'}`, background: on ? 'rgba(255,91,31,.14)' : '#222', font: '24px/1 system-ui', cursor: 'pointer' }}>{em}</button>
                );
              })}
            </div>
            <button onClick={() => { setReplyTo(menu); setMenu(null); setTimeout(() => input.current?.focus(), 0); }}
              style={{ height: 52, borderRadius: 18, border: 0, background: '#f5f5f4', color: '#111', font: '600 15px Geist,sans-serif', cursor: 'pointer' }}>Reply</button>
          </div>
        </div>
      )}

      {viewer && (
        <div onClick={() => setViewer(null)} style={{ position: 'absolute', inset: 0, zIndex: 40, background: 'rgba(0,0,0,.92)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12, cursor: 'zoom-out' }}>
          <img src={viewer} alt="Photo" style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 12 }} />
        </div>
      )}
    </div>
  );
}
