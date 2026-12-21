// The game with real accounts and saved data. Hand-written, not generated.
//
// It reuses the generated Game component (src/Game.jsx, the design's screens and demo logic) and swaps the demo data
// for what's in Supabase: your leagues, their members, everyone's picks (once the deadline has passed) and the real
// Premier League gameweek. Only the actions that save something (create, join, pick) and the values built from
// demo constants are replaced in renderVals(); everything else is the design's own code.
//
// Gameweek chat is its own screen (src/chat/GameweekChat.jsx). Still demo-only inside a real league: the darts cup
// (not shown).
// Money (entry fees, fines, paying the winner): src/money/. Players pay the admin by bank transfer; the app keeps the
// books and locks picks until the admin confirms the entry (once the admin has added their bank details).
import React from 'react';
import Game from './Game.jsx';
import { clock, createLeague, dayName, joinLeague, loadGame, lookupLeague, makePick, message, shortTime, syncGameweeks } from './backend/data.js';
import PenaltyWheel from './wheel/PenaltyWheel.jsx';
import GameweekChat from './chat/GameweekChat.jsx';
import { chatSummary, gameweekId } from './chat/chatData.js';
import PickHistory from './history/PickHistory.jsx';
import Device from './Device.jsx';
import { formBadge } from './live/form.js';
import PayScreen from './money/PayScreen.jsx';
import LeagueMoney from './money/LeagueMoney.jsx';
import { gbp, payoutAnswer } from './backend/data.js';

const ini = (n) => n.replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).map((x) => x[0]).join('').slice(0, 2).toUpperCase() || '?';
const inviteLink = (code) => `${location.origin}${location.pathname}?join=${code}`;

export default class RealGame extends Game {
  // Until the first load, a deadline far enough away that nothing reads as closed.
  deadline = Date.now() + 7 * 24 * 3600 * 1000;

  applyPreview() {
    this.setState({ me: this.props.profile.display_name, screen: 'home', leagues: [], active: null, picks: {}, loading: true });
    this.refresh().then((d) => {
      const spin = this.props.spinCode;
      if (spin) {
        history.replaceState(null, '', location.pathname + location.hash);
        const L = (d?.leagues || []).find((l) => l.myCase);
        if (L) this.setState({ active: L.code, spinCode: spin }, () => this.openWheel('home'));
        else this.flash('No penalty spin waiting for you.');
      }
      const code = this.props.joinCode;
      if (code) {
        history.replaceState(null, '', location.pathname + location.hash);
        this.openJoin(code);
      }
    });
    // Pull the latest fixtures and results, then reload if that changed anything (e.g. a gameweek was settled).
    syncGameweeks().then(() => this.refresh());
  }

  async refresh(focus) {
    try {
      const d = await loadGame(this.props.user.id);
      if (d.openGw) this.deadline = +new Date(d.openGw.deadline);
      this.setState((st) => ({
        loading: false, gw: d.openGw, wheelGw: d.wheelGw, fx: d.fixtures, form: d.form, upcoming: d.upcoming, leagues: d.leagues, picks: d.myPicks,
        active: focus || (d.leagues.some((l) => l.code === st.active) ? st.active : d.leagues[0]?.code ?? null),
      }));
      return d;
    } catch (e) {
      this.setState({ loading: false });
      this.flash(message(e));
    }
  }

  openJoin(code) {
    this.setState({ codeVal: code, look: null }, () => this.go('join'));
    this.lookup(code);
  }

  // The wheel screen's back button returns to where it was opened from: the admin screen, Home or the chat.
  openWheel(from) {
    this.setState({ wheelFrom: from }, () => this.go('wheel'));
  }

  async lookup(code) {
    if (code.length !== 6) return this.setState({ look: null });
    this.setState({ look: { code, loading: true } });
    try {
      const row = await lookupLeague(code);
      if (this.state.codeVal === code) this.setState({ look: { code, row } });
    } catch (e) {
      this.setState({ look: { code, row: null } });
    }
  }

  // ---- Money. The design's "Pay" buttons open our own pay screen (no card form: players pay the admin directly).
  goPay(code) {
    this.setState((st) => ({ active: code, payFrom: st.screen === 'pay' ? st.payFrom : st.screen }), () => this.go('pay'));
  }

  async answerPayout(L, got) {
    try {
      await payoutAnswer(L.id, got);
      this.flash(got ? 'Thanks. All settled.' : `We'll let ${L.adminName || 'your admin'} know.`);
      await this.refresh();
    } catch (e) {
      this.flash(message(e));
    }
  }

  // ---- Gameweek chat. The chat a league opens on: the open gameweek once it has started, else its first gameweek.
  chatNow(L) {
    const s = this.state;
    if (!L?.startNum) return null;
    const cur = s.gw?.number ?? s.wheelGw?.number ?? L.startNum;
    return Math.max(cur, L.startNum);
  }

  // The chat card on the league table shows the latest message: fetched when the table opens or the league changes.
  componentDidUpdate(pp, ps) {
    super.componentDidUpdate(pp, ps);
    const s = this.state;
    const L = s.leagues.find((l) => l.code === s.active);
    const gw = this.chatNow(L);
    const key = s.screen === 'table' && L && gw ? `${L.id}:${gw}` : null;
    if (!key || (key === this._sumKey && ps?.screen === 'table')) { this._sumKey = key; return; }
    this._sumKey = key;
    gameweekId(s.gw?.season ?? s.wheelGw?.season, gw)
      .then((id) => (id ? chatSummary(L.id, id) : null))
      .then((sum) => sum && this.setState((st) => ({ chatSum: { ...st.chatSum, [L.code]: { ...sum, gw } } })))
      .catch(() => {});
  }

  render() {
    const s = this.state;
    const L = s.leagues.find((l) => l.code === s.active);
    if (s.screen === 'chat' && L) {
      const now = this.chatNow(L);
      const nums = [];
      for (let n = now; n >= L.startNum; n--) nums.push(n);
      return (
        <Device>
          <GameweekChat key={L.code} league={L} me={{ id: this.props.user.id, name: s.me || 'You' }}
            season={s.gw?.season ?? s.wheelGw?.season} gwNums={nums} initialGw={s.chatGw && nums.includes(s.chatGw) ? s.chatGw : now}
            openGw={s.gw} onBack={() => this.go('table')} onWheel={() => this.openWheel('chat')} flash={(t) => this.flash(t)} />
          {s.toast && <div style={{ position: 'absolute', left: 16, right: 16, top: 56, zIndex: 50, borderRadius: 18, background: '#f5f5f4', color: '#111', padding: '14px 18px', font: '500 14px Geist,sans-serif' }}>{s.toast}</div>}
        </Device>
      );
    }
    if (s.screen === 'wheel' && L) {
      return (
        <Device>
          <PenaltyWheel key={L.code} league={L} gw={s.wheelGw?.number} openGw={s.gw?.number} initialCode={s.spinCode || ''} flash={(t) => this.flash(t)}
            onBack={() => this.go(s.wheelFrom || 'home')} onChanged={() => this.refresh()} />
          {s.toast && <div style={{ position: 'absolute', left: 16, right: 16, top: 56, zIndex: 40, borderRadius: 18, background: '#f5f5f4', color: '#111', padding: '14px 18px', font: '500 14px Geist,sans-serif' }}>{s.toast}</div>}
        </Device>
      );
    }
    const toast = s.toast && <div style={{ position: 'absolute', left: 16, right: 16, top: 56, zIndex: 50, borderRadius: 18, background: '#f5f5f4', color: '#111', padding: '14px 18px', font: '500 14px Geist,sans-serif' }}>{s.toast}</div>;
    if (s.screen === 'pay' && L?.money) {
      return (
        <Device>
          <PayScreen key={L.code} league={L} onBack={() => this.go(s.payFrom || 'home')} onPick={() => this.go('pick')}
            flash={(t) => this.flash(t)} onChanged={() => this.refresh()} />
          {toast}
        </Device>
      );
    }
    if (s.screen === 'money' && L?.money) {
      return (
        <Device>
          <LeagueMoney key={L.code} league={L} onBack={() => this.go('admin')} flash={(t) => this.flash(t)} onChanged={() => this.refresh()} />
          {toast}
        </Device>
      );
    }
    if (s.screen === 'player' && L && s.player) {
      const me = s.player === this.props.user.id;
      const r = me ? { uid: s.player, name: (s.me || 'You') + ' (you)', lost: L.meLost || 0, isMe: true } : L.roster.find((x) => x.uid === s.player);
      if (r) {
        return (
          <Device>
            <PickHistory key={L.code + r.uid} league={L} player={r} openGw={s.gw?.number} passed={s.now >= this.deadline} onBack={() => this.go('table')} />
          </Device>
        );
      }
    }
    return super.render();
  }

  renderVals() {
    const v = super.renderVals();
    const s = this.state;
    const L = s.leagues.find((l) => l.code === s.active) || {};
    const gw = s.gw;
    const open = gw?.number;
    const passed = s.now >= this.deadline;
    v.gwNum = open ?? '–';
    if (!gw) v.countdown = s.loading ? 'Loading…' : 'No gameweek open';

    // ---- Home: someone who's out, or a finished league, needs no pick.
    const needs = (l) => l.started && l.status === 'open' && !l.meOut && !s.picks[l.code];
    const needPick = s.leagues.filter(needs).length;
    v.heroA = !s.leagues.length ? 'Join Your' : needPick ? 'Picks Needed' : 'All Picks';
    v.heroB = !s.leagues.length ? 'First League' : needPick ? `In ${needPick} League${needPick > 1 ? 's' : ''}` : 'Locked In';
    v.leagueCards = v.leagueCards.map((c, i) => {
      const l = s.leagues[i];
      if (l.status === 'finished') return { ...c, status: l.meOut ? 'Finished' : 'Finished · you won', statusColor: l.meOut ? '#8d8d8a' : '#ff7a47' };
      if (l.meOut) return { ...c, status: "You're out", statusColor: '#8d8d8a' };
      return c;
    });

    // ---- Pick: the open gameweek's real fixtures. A team is off if you've used it or its match has kicked off.
    const used = L.meUsed || [];
    const pk = s.picks[s.active];
    v.usedList = used;
    v.usedCount = used.length;
    v.fixtures = (s.fx || []).map((f) => {
      const time = shortTime(f.kickoff);
      const fx = `${f.home} v ${f.away} · ${time}`;
      const gone = +new Date(f.kickoff) <= s.now;
      const side = (n, home) => {
        const off = used.includes(n) || gone;
        const sel = s.selected && s.selected.name === n;
        const locked = pk && pk.name === n;
        return {
          name: n, used: off, sub: used.includes(n) ? 'Already used' : gone ? 'Kicked off' : locked ? 'Your pick' : home ? 'Home' : 'Away',
          subColor: sel || locked ? '#ff7a47' : '#8d8d8a', bg: sel ? 'rgba(255,91,31,.1)' : '#222',
          border: sel ? '#ff5b1f' : locked ? 'rgba(255,91,31,.4)' : 'transparent', cursor: off ? 'not-allowed' : 'pointer', op: off ? 0.35 : 1,
          onClick: () => !off && this.setState({ selected: sel ? null : { name: n, fixture: fx, fixtureId: f.id } }),
        };
      };
      return { time, ho: '', ao: '', note: '', sides: [side(f.home, true), side(f.away, false)] };
    });
    const alive = L.code && L.status === 'open' && !L.meOut;
    v.canPick = !!(v.canPick && alive);
    v.pickClosed = !!(L.started && (passed || !alive));
    v.confirmPick = async () => {
      const sel = s.selected;
      this.setState({ sheet: false });
      try {
        await makePick(L.id, sel.fixtureId, sel.name);
        this.setState((st) => ({ picks: { ...st.picks, [st.active]: sel }, selected: null }));
        this.go('home');
        this.flash(`${sel.name} locked in for ${L.name}`);
      } catch (e) {
        this.flash(message(e));
      }
    };

    // ---- Fixtures tab: the open gameweek, by day, with each team's last five league results.
    const days = [];
    for (const f of s.fx || []) {
      const day = dayName(f.kickoff);
      let d = days.find((x) => x.day === day);
      if (!d) days.push((d = { day, items: [] }));
      d.items.push({
        time: clock(f.kickoff), venue: `${f.home} home`,
        teams: [f.home, f.away].map((n) => ({ name: n, pos: '', used: used.includes(n), form: (s.form?.[n] || []).map(formBadge) })),
      });
    }
    v.fixtureDays = days;

    // ---- Join: look the code up on the server.
    const code = s.codeVal;
    const look = s.look && s.look.code === code ? s.look : null;
    const row = look?.row;
    const ok = !!(row && !row.already && row.can_join);
    v.onCode = (e) => {
      const c = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      this.setState({ codeVal: c });
      this.lookup(c);
    };
    v.demoCodes = [];
    v.codeBorder = code.length < 6 || !look || look.loading ? '#262626' : ok ? '#ff5b1f' : '#5a2a20';
    v.codeMsg = code.length < 6 || !look || look.loading ? ''
      : !row ? 'No league found with that code. Check with your admin.'
        : row.already ? 'You’re already in this league.'
          : !row.can_join ? 'This league has already started, so it’s closed to new players.'
            : 'League found';
    v.codeMsgColor = ok ? '#ff7a47' : '#e5734d';
    v.found = ok;
    v.foundL = row ? { name: row.name, format: row.format, adminName: row.admin_name } : {};
    v.foundFacts = row ? [
      { k: 'Players', v: String(row.players) }, { k: 'Entry', v: row.fee ? `£${row.fee}` : 'Free' },
      { k: 'Lives', v: String(row.lives) }, { k: 'Starts', v: `GW${row.start_number}` },
    ] : [];
    v.joinDisabled = !ok || !!s.busy;
    v.joinBg = ok ? '#ff5b1f' : '#222';
    v.joinFg = ok ? '#fff' : '#55554f';
    v.joinAction = async () => {
      if (!ok || s.busy) return;
      this.setState({ busy: true });
      try {
        await joinLeague(code);
        await this.refresh(code);
        this.setState({ codeVal: '', look: null });
        this.go('table');
        this.flash(`You've joined ${row.name}`);
      } catch (e) {
        this.flash(message(e));
      } finally {
        this.setState({ busy: false });
      }
    };

    // ---- Create: real start gameweeks, and save the league on "Create League".
    const c = s.c;
    const starts = (s.upcoming || []).map((g) => `GW${g.number}`);
    v.goCreate = () => this.setState({ c: { ...this.state.c, step: 1, name: '', code: '', start: starts[0] || '' } }, () => this.go('create'));
    v.ruleGroups = v.ruleGroups.map((g) => g.label !== 'Starts' ? g : {
      ...g,
      opts: starts.map((k) => ({ label: k, bg: c.start === k ? '#ff5b1f' : 'transparent', fg: c.start === k ? '#fff' : '#c9c9c6', onClick: () => this.setC({ start: k }) })),
    });
    const createNext = v.createNext;
    v.createNext = async () => {
      if (c.step !== 2) return createNext();
      if (s.busy) return;
      const startGw = (s.upcoming || []).find((g) => `GW${g.number}` === c.start);
      if (!startGw) return this.flash('Pick a gameweek to start in.');
      this.setState({ busy: true });
      try {
        const newCode = await createLeague({ name: c.name.trim(), format: c.format, lives: c.lives, fee: c.fee, pot: c.pot, startGameweek: startGw.id });
        await this.refresh(newCode);
        this.setC({ step: 3, code: newCode });
      } catch (e) {
        this.flash(message(e));
      } finally {
        this.setState({ busy: false });
      }
    };
    if (c.step === 2 && s.busy) v.createLabel = 'Creating…';

    // ---- Invites share a link that opens the join screen with the code filled in.
    const share = (code_, name) => {
      const text = `Join ${name} on LMS with code ${code_}: ${inviteLink(code_)}`;
      if (navigator.share) navigator.share({ text }).catch(() => {});
      else { navigator.clipboard?.writeText(text).catch(() => {}); this.flash('Invite link copied'); }
    };
    v.shareCode = () => share(L.code, L.name);
    v.shareNew = () => share(c.code, v.cNameShown || 'my league');

    // ---- Table: real pick history, one chip per gameweek this league has played.
    const lives = L.lives || 1;
    const sel = s.gwSel && L.startNum && s.gwSel >= L.startNum && s.gwSel <= (open ?? s.gwSel) ? s.gwSel : open ?? L.startNum;
    const nums = [];
    if (L.started && L.startNum) for (let n = open ?? L.startNum; n >= L.startNum; n--) nums.push(n);
    v.gwSel = String(sel ?? '');
    v.gwChips = nums.map((g) => ({
      label: 'GW' + g, live: g === open, onClick: () => this.setState({ gwSel: g }),
      bg: g === sel ? '#f5f5f4' : 'transparent', fg: g === sel ? '#111' : '#c9c9c6', border: g === sel ? '#f5f5f4' : '#2a2a2a',
    }));
    const everyone = L.code ? [{ uid: this.props.user.id, name: (s.me || 'You') + ' (you)', isMe: true, lost: L.meLost || 0 }, ...L.roster] : [];
    const gwRows = [];
    const tally = {};
    for (const r of everyone) {
      const p = (L.picks || []).find((x) => x.user_id === r.uid && x.gw === sel);
      let team;
      let res;
      if (p) {
        team = p.team || (p.source === 'wheel' ? 'Wheel' : 'No pick');
        res = !p.team ? (p.result === 'X' ? '–' : p.result) : p.result || 'TBC';
      } else if (sel === open && passed && r.lost < lives) {
        team = 'No pick';
        res = '–';
      } else if (sel === open && r.isMe && r.lost < lives) {
        team = 'No pick';
        res = 'TBC';
      } else continue;
      gwRows.push({
        name: r.name, initials: ini(r.name), team, res,
        avBg: r.isMe ? '#ff5b1f' : '#262626', avFg: r.isMe ? '#fff' : '#c9c9c6',
        resBg: res === 'W' ? '#ff5b1f' : res === 'D' ? '#3a3a3a' : 'transparent', resBorder: res === 'L' ? '#3a3a3a' : 'transparent',
        resFg: res === 'W' ? '#fff' : res === 'D' ? '#e6e6e3' : '#8d8d8a',
      });
      if (team !== 'No pick' && team !== 'Wheel') {
        tally[team] = tally[team] || { n: 0, res };
        tally[team].n++;
      }
    }
    const mx = Math.max(1, ...Object.values(tally).map((t) => t.n));
    v.gwRows = gwRows;
    v.teamSummary = Object.entries(tally).sort((a, b) => b[1].n - a[1].n).map(([team, t]) => ({
      team, count: String(t.n), w: Math.round((t.n / mx) * 100) + '%',
      bar: t.res === 'W' || t.res === 'TBC' ? '#ff5b1f' : t.res === 'D' ? '#5a5a55' : '#3a3a3a',
    }));
    v.gwHidden = sel === open && !passed;
    v.gwShown = !v.gwHidden;
    v.myGwPick = pk ? pk.name : 'none made';

    // ---- Pick history: tap anyone on the table to see every pick they've made, won or lost a life on.
    const history = (r) => () => this.setState({ player: r.uid }, () => this.go('player'));
    const stillIn = everyone.filter((r) => r.lost < lives);
    const knocked = everyone.filter((r) => r.lost >= lives);
    v.aliveRows = v.aliveRows.map((row, i) => ({ ...row, onClick: stillIn[i] && history(stillIn[i]) }));
    v.outRows = v.outRows.map((row, i) => ({ ...row, onClick: knocked[i] && history(knocked[i]) }));

    // ---- Penalty wheel: its own screen (src/wheel/PenaltyWheel.jsx). The admin opens it from the league admin screen
    // to send spin codes, a player with a spin waiting opens it from Home, and anyone can open the board from the chat.
    const cases = L.cases || [];
    v.wheelTitle = cases.length ? `${cases.length} player${cases.length === 1 ? ' needs a spin code' : 's need spin codes'}` : 'Spin codes';
    v.wheelSub = 'Send any player a penalty spin, and see the results board';
    v.wheelCta = 'Send a spin code';
    v.goWheel = () => this.openWheel('admin');
    v.mySpins = s.leagues.filter((l) => l.myCase).map((l) => ({
      key: l.code, league: l.name, ready: l.myCase.notified, adminName: l.admin ? 'you' : l.adminName || 'your admin',
      open: () => this.setState({ active: l.code }, () => this.openWheel('home')),
    }));
    v.leagueCards = v.leagueCards.map((c, i) => s.leagues[i].myCase ? { ...c, status: 'Penalty spin waiting', statusColor: '#ff5b1f' } : c);
    v.hasWheelLog = false; // the board lives on the wheel screen now

    // ---- Gameweek chat: its own screen (see render()). The table's chat card shows the latest message.
    const chatGw = this.chatNow(L);
    v.goChat = () => this.setState({ chatGw }, () => this.go('chat'));
    const sum = s.chatSum?.[L.code];
    const last = sum && sum.gw === chatGw ? sum.last : null;
    const lastWho = last && (last.kind !== 'user' ? 'Wheel' : last.user_id === this.props.user.id ? 'You'
      : (L.roster.find((r) => r.uid === last.user_id)?.name || 'Player').split(' ')[0]);
    v.chatPreview = last ? `${lastWho}: ${last.kind !== 'user' ? last.body.split('\n')[0] : last.body.trim() || '📷 Photo'}` : 'No messages yet. Say hello.';
    v.chatCount = String(sum && sum.gw === chatGw ? sum.count : 0);

    // ---- Money: what you owe on Home, the lock on picks, and the admin's Payments card.
    const M = L.money;
    v.myDues = [];
    for (const l of s.leagues) {
      const m = l.money;
      if (!m) continue;
      if (m.myOwed > 0) {
        v.myDues.push({
          key: 'owe' + l.code, league: l.name, amount: gbp(m.myOwed), claimed: m.myClaimed,
          text: m.myClaimed ? `Waiting for ${l.adminName || 'your admin'} to confirm`
            : !m.ready ? `${l.adminName || 'Your admin'} hasn't added payment details yet`
              : m.entryLocked ? `Pay ${l.adminName || 'your admin'} to unlock your picks` : `Pay ${l.adminName || 'your admin'} by bank transfer`,
          open: () => this.goPay(l.code),
        });
      }
      const po = m.myPayout;
      if (po && !po.received_at && !po.queried_at && !l.admin) {
        v.myDues.push({ key: 'win' + l.code, payout: true, league: l.name, adminName: l.adminName || 'Your admin', amount: gbp(po.amount),
          onGot: () => this.answerPayout(l, true), onNot: () => this.answerPayout(l, false) });
      }
    }
    v.leagueCards = v.leagueCards.map((c, i) => {
      const l = s.leagues[i];
      const m = l.money;
      if (!m || !l.fee) return c;
      const out = { ...c, pot: gbp(m.pot) };
      if (l.status === 'open' && m.myOwed > 0 && !l.myCase) {
        out.status = m.myClaimed ? 'Paid · waiting for confirmation' : `${m.entryLocked ? 'Entry unpaid' : 'You owe'} · ${gbp(m.myOwed)}`;
        out.statusColor = m.myClaimed ? '#c9c9c6' : '#ff5b1f';
      }
      return out;
    });
    if (M) {
      v.payFee = gbp(M.myOwed || (L.fee || 0) * 100);
      if (M.myClaimed) {
        v.lockTitle = 'Waiting for your entry to be confirmed';
        v.lockText = `You said you've paid. Picks unlock once ${L.adminName || 'your admin'} confirms it's arrived.`;
        v.lockCta = 'View payment';
        v.unpaidTitle = 'Payment sent';
        v.unpaidSub = `Waiting for ${L.adminName || 'your admin'} to confirm`;
        v.unpaidCta = 'View';
      } else {
        v.lockText = `${L.name} has a ${gbp((L.fee || 0) * 100)} entry. Pay ${L.adminName || 'your admin'} by bank transfer; picks unlock once they confirm it.`;
      }
      // League admin's Payments card.
      const claims = M.players.filter((p) => p.claimed).length;
      v.moneyTitle = claims ? `${claims} payment${claims === 1 ? '' : 's'} to confirm` : `Pot ${gbp(M.pot)} · ${M.paidCount}/${M.players.length} paid`;
      v.moneySub = !M.ready ? 'Add your bank details so players can pay you'
        : L.status === 'finished' ? 'League finished: pay the winner'
          : M.outstanding ? `${gbp(M.outstanding)} still owed. Add fines and tick players off.` : 'Everyone is paid up. Add fines here.';
      v.moneyCta = !M.ready ? 'Add bank details' : L.status === 'finished' ? 'Pay the winner' : claims ? 'Confirm payments' : 'Open payments';
      v.moneyHot = !M.ready || claims > 0 || L.status === 'finished';
      v.goMoney = () => this.go('money');
    }

    // No darts cup for real leagues.
    v.hasDarts = false;
    return v;
  }
}
