// Vessels Events: the operator console. Draws the show the main process sends and turns keys and clicks into
// commands: Space = GO (in a game cue: the game's next screen), Shift+Space = the next cue, 1-6 = safety cues,
// Esc = clear (or back to the live game), R / E = at a looping cue, another round or move on, Shift+Backspace = back
// (in a game cue: show the previous screen again), A = Manual / Auto, H = hold Auto, V = close the audience vote now.
// The music card and the Stream Deck sheet (Phase 4) send music and deck commands; the Stream Deck's own keys go
// straight to the main process. Nothing here decides anything; the main process, the cue engine and the night (main/night.js, main/director.js) do.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const { esc, clock } = VesselsScreens;
  const send = (cmd) => window.vessels.send(cmd);
  let P = null, picker = null;   // the latest state; the open S4/S6 name picker
  let lastErr = null;            // the last refusal, {text, at}

  const SEG = [['1', 'Preshow'], ['2', 'Welcome'], ['3', 'Lesser Evil'], ['4', 'Intermission'], ['5', 'Vessels'], ['6', 'Finale']];
  const ASSET = '../assets/vessels-wordmark.png';
  const wm = (el, h) => { el.innerHTML = `<div class="wordmark" style="height:${h}px"><img src="${ASSET}" alt="VESSELS" onerror="this.outerHTML='&lt;span class=&quot;wm-text&quot; style=&quot;font-size:${Math.round(h * 0.7)}px&quot;&gt;VESSELS&lt;/span&gt;'"></div>`; };
  wm($('wm'), 30); wm($('wmBig'), 90);
  const coin = (p, size) => `<div class="coin" style="width:${size}px;height:${size}px">${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="">` : `<span class="ini" style="font-size:${Math.round(size * 0.42)}px">${esc(p.name.charAt(0).toUpperCase())}</span>`}</div>`;
  const fill = (t, cue, st) => String(t || '').replace(/\{round\}/g, cue ? cue.round : 1).replace(/\{game\}/g, (st && st.games) || 1);

  // ---------------------------------------------------------------------------------------------
  function toast(text, bad) {
    const t = $('toast'); t.textContent = text; t.className = 'toast' + (bad ? ' err' : '');
    clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), bad ? 3200 : 2200);
  }
  function status(text, kind) { const s = $('status'); s.textContent = text || ''; s.className = 'status' + (kind ? ' ' + kind : ''); }

  // ---------------------------------------------------------------------------------------------
  function render(p) {
    P = p;
    const show = p.show, st = p.state, v = p.view;
    // problems from the show file: errors (it didn't load) and warnings (it did, but look)
    const pr = p.problems || { errors: [], warnings: [] };
    const pb = $('problems');
    if (pr.errors.length && show) { pb.className = 'problems bad'; pb.innerHTML = `<b>Show file not loaded</b>${pr.errors.map(esc).join(' · ')} <i>(still running the last good one)</i>`; }
    else if (pr.warnings.length && show) { pb.className = 'problems'; pb.innerHTML = `<b>Check</b>${pr.warnings.map(esc).join(' · ')}`; }
    else pb.className = 'problems hidden';
    renderProjector(p);
    if (!show) {
      $('board').classList.add('hidden'); $('empty').classList.remove('hidden');
      $('showName').textContent = 'No show loaded'; $('showMeta').textContent = '';
      $('tpAdd').classList.add('hidden');
      const le = $('loadErrs');
      le.classList.toggle('hidden', !pr.errors.length);
      le.innerHTML = pr.errors.length ? `<b>${esc(pr.file || 'That file')} didn’t load:</b><br>${pr.errors.map(esc).join('<br>')}` : '';
      $('rail').innerHTML = '';
      return;
    }
    $('empty').classList.add('hidden'); $('board').classList.remove('hidden');
    $('showName').textContent = show.name;
    $('tpAdd').classList.toggle('hidden', !show.debate);   // ＋ Topic: debate nights only
    renderTopicList(p);
    document.body.classList.toggle('gp', show.palette === 'green-purple');   // Lesser Evil in green and purple
    $('showMeta').textContent = [show.date, show.venue].filter(Boolean).join(' · ');
    const curSeg = v.current ? v.current.id.charAt(0) : '0';
    const segs = new Set(show.cues.map((q) => q.id.charAt(0)));   // only the parts this night has
    $('rail').innerHTML = SEG.filter(([k]) => segs.has(k)).map(([k, n]) => `<span class="${k === curSeg ? 'on' + (k === '3' ? ' le' : '') : k < curSeg ? 'done' : ''}">${n}</span>`).join('');

    // NOW
    const c = v.current;
    $('nowId').textContent = c ? c.id : '·';
    $('nowTitle').textContent = c ? fill(c.title, c, st) : 'Standing by';
    $('nowMeta').textContent = c ? [c.segment, c.round > 1 || c.loopTo ? `Round ${c.round}` : '', st.games > 1 && c.id.charAt(0) === '5' ? `Game ${st.games}` : '', (c.screen && c.screen.type) || ''].filter(Boolean).join(' · ') : 'Press GO to start the show';
    const say = c && c.say ? fill(c.say, c, st) : '';
    $('nowLine').textContent = say; $('nowSay').classList.toggle('empty', !say);
    $('timerBox').classList.toggle('hidden', !st.timer);

    // NEXT
    const n = v.next;
    $('nextId').textContent = n ? n.id : '·';
    $('nextTitle').textContent = n ? fill(n.title, n, st) : 'End of the cue list';
    $('nextMeta').textContent = n ? [n.segment, n.kind === 'loop' ? `Round ${n.round}` : '', n.say ? '“' + fill(n.say, n, st) + '”' : ''].filter(Boolean).join(' · ') : '';
    $('nextLock').classList.toggle('hidden', !(n && n.lock));
    $('nextLock').textContent = n && n.lock ? n.lock : '';
    // in a game cue GO plays the game: the next card says what it does there, and where Shift+Space goes
    const D = p.live && p.live.director, ds = D && D.screen;
    if (ds && !ds.end) {
      $('nextId').textContent = '▶';
      $('nextTitle').textContent = ds.go ? (ds.blocked ? ds.blocked : ds.go.label) : (ds.why || 'Waiting for the game');
      $('nextMeta').textContent = 'The game · Shift+Space: ' + (n ? 'next cue ' + n.id + ' ' + fill(n.title, n, st) : 'end of the cue list');
    }

    // a looping cue: the two ways out
    const b = v.branch;
    $('branch').classList.toggle('hidden', !b);
    if (b) {
      const way = b.armed || b.auto;
      $('wayLoop').classList.toggle('on', way === 'loop');
      $('wayLoop').querySelector('b').textContent = `${b.loop.label} · round ${b.loop.round}`;
      $('wayLoop').querySelector('span').textContent = `Back to ${b.loop.cue} ${fill(b.loop.title, { round: b.loop.round }, st)}${b.max != null ? ` (${b.done + 1} of ${b.max + 1} played)` : ''}`;
      $('wayExit').classList.toggle('on', way === 'exit');
      $('wayExit').classList.toggle('hidden', !b.exit);
      if (b.exit) { $('wayExit').querySelector('b').textContent = b.exit.label; $('wayExit').querySelector('span').textContent = `On to ${b.exit.cue} ${fill(b.exit.title, c, st)}`; }
    }

    // GO: red when something stops it
    const blocked = (st.safety && st.safety.full) ? `Clear ${st.safety.full} first (Esc)` : n && n.lock ? 'Locked' : !n ? 'End of the show' : '';
    $('goBtn').classList.toggle('blocked', !!blocked);
    // why GO (or N) was refused stays up for a few seconds: the games update the console several times a second
    if (p.error) lastErr = { text: p.error, at: Date.now() };
    if (lastErr && Date.now() - lastErr.at < 5000 && !(st.flash && st.flash.at > lastErr.at)) status(lastErr.text, 'err');
    else if (st.flash && p.now - st.flash.at < 4000) status(st.flash.text, 'ok');
    else status(blocked);

    // the audience QR in the projector's corner
    const qrOn = st.qr !== false;
    $('qrBtn').classList.toggle('off', !qrOn);
    $('qrBtn').firstChild.textContent = `Corner QR · ${qrOn ? 'on' : 'off'} `;
    $('qrBtn').classList.toggle('hidden', show.online === false);   // a night with no phones has no QR
    $('audUrl').textContent = show.online === false ? '' : show.audience ? 'Audience: ' + show.audience.url.replace(/^https:\/\//, '') : '';
    renderCues(show, st, v);
    renderPad(p);
    renderSeats(show, st, p.live);
    renderGame(p);
    renderDebate(p);
    renderMusic(p);
    renderDeck(p);
    renderSolo(p);
    // host mirror
    $('hvCue').textContent = c ? `${c.id} · ${fill(c.title, c, st)}` : 'Standing by';
    $('hvLine').textContent = say || '';
    $('hvNext').textContent = n ? `Next: ${n.id} ${fill(n.title, n, st)}${n.say ? ' · “' + fill(n.say, n, st) + '”' : ''}` : '';
    // the host's own phone (/host): in or not, and where it goes
    const H = p.live && p.live.host, ago = H && H.seen ? Math.max(0, Math.round((p.now - H.seen) / 1000)) : 0;
    $('hvSt').textContent = !show.hostCode ? 'no host code' : !p.live || !p.live.online ? '' : H && H.live ? 'host phone live'
      : H && H.seen ? `host phone last seen ${ago < 90 ? ago + ' s' : Math.round(ago / 60) + ' min'} ago` : 'host phone not in yet';
    $('hvSt').className = 'hvst' + (H && H.live ? ' ok' : '');
    $('hvUrl').textContent = !show.hostCode ? 'Add "hostCode" to the show file to give the host their phone view'
      : show.audience ? `${show.audience.url.replace(/^https:\/\//, '').replace(/\/vote\/?$/, '')}/host · code ${show.hostCode}` : '';
    tick();
  }

  function renderProjector(p) {
    const sel = $('projSel'), ds = p.displays || [];
    const opts = [['auto', 'Automatic'], ...ds.filter((d) => !d.primary).map((d) => [String(d.id), `${d.label} · ${d.w}×${d.h}`]), ['none', 'No projector (preview window)']];
    const want = p.displayChoice == null ? 'auto' : String(p.displayChoice);
    const html = opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
    if (sel._html !== html) { sel.innerHTML = html; sel._html = html; }
    sel.value = opts.some(([v]) => v === want) ? want : 'auto';
    const pv = $('pvnote');
    pv.textContent = p.projector ? `Full screen on ${p.projector.label} (${p.projector.w}×${p.projector.h})` : 'No projector found: the audience display is a preview window on this screen. Plug the projector in and it moves there.';
    pv.classList.toggle('warn', !p.projector);
    const box = $('pvbox'), stage = $('pvstage');
    stage.style.transform = `scale(${box.clientWidth / 1920})`;
    if (p.show) VesselsScreens.render(stage, p);
  }

  function renderCues(show, st, v) {
    const ol = $('cues'), curI = st.started ? st.i : -1, nextId = v.next && v.next.id;
    const key = JSON.stringify([show.fingerprint, curI, nextId]);
    if (ol._key === key) return;
    ol._key = key;
    let seg = '', html = '';
    show.cues.forEach((q, i) => {
      const s = q.id.charAt(0);
      if (s !== seg) { seg = s; html += `<li class="seg${s === '3' ? ' le' : ''}">${s}00s · ${esc((SEG.find((x) => x[0] === s) || [0, 'Show'])[1])}</li>`; }
      const cls = ['q', i === curI ? 'cur' : i < curI ? 'past' : '', q.id === nextId && i !== curI ? 'nxt' : ''].join(' ');
      const tags = [q.loopTo ? `<i class="loop">↺ ${esc(q.loopTo)}</i>` : '', q.lock ? '<i class="lock">locked</i>' : '', q.timer ? `<i>${clock(q.timer * 1000)}</i>` : '', `<i>${esc((q.screen && q.screen.type) || 'black')}</i>`].join('');
      html += `<li class="${cls}" data-cue="${esc(q.id)}"><span class="n">${esc(q.id)}</span><span class="t">${esc(String(q.title).replace(/\{(round|game)\}/g, '#'))}</span><span class="tags">${tags}</span></li>`;
    });
    ol.innerHTML = html;
    const cur = ol.querySelector('.cur') || ol.querySelector('.nxt');
    if (cur) cur.scrollIntoView({ block: 'center' });
  }

  function renderPad(p) {
    const s = p.state.safety, defs = p.safety;
    const html = Object.values(defs).map((d) => {
      const on = (d.kind === 'full' && s.full === d.id) || (d.id === 'S4' && s.reconnecting.length);
      const sub = d.id === 'S4' && s.reconnecting.length ? s.reconnecting.join(', ') : d.desc;
      return `<button class="sbtn ${on ? 'on' : ''}" data-s="${d.id}"><b>${d.id} ${esc(d.label)}</b><span>${esc(sub)}</span><kbd>${d.key}</kbd></button>`;
    }).join('');
    if ($('pad')._html !== html) { $('pad').innerHTML = html; $('pad')._html = html; }
    renderPicker();
  }
  function renderPicker() {
    const pk = $('picker');
    if (!picker || !P || !P.show) { pk.classList.add('hidden'); return; }
    pk.classList.remove('hidden');
    const rec = P.state.safety.reconnecting;
    if (picker === 'S4') {
      $('pickTitle').textContent = 'S4 Reconnecting: who? (click again to take them off)';
      $('pickChips').innerHTML = P.show.cast.map((c) => `<button class="${rec.includes(c.name) ? 'on' : ''}" data-pick="${esc(c.name)}">${esc(c.name)}</button>`).join('') + '<button data-pick="__done">Done</button>';
    } else {
      $('pickTitle').textContent = 'S6 Redo name entry: for whom?';
      $('pickChips').innerHTML = '<button data-redo="all">Everyone</button>' + P.show.cast.map((c) => `<button data-redo="${esc(c.id)}">${esc(c.name)}</button>`).join('') + '<button data-redo="__cancel">Cancel</button>';
    }
  }

  // a seat is in by phone (the event database) or by hand; a phone that has gone quiet keeps its seat, dimmed
  function renderSeats(show, st, live) {
    const phones = (live && live.phones) || {}, ph = st.phones || {}, hand = st.checkedIn || {};
    const n = show.cast.filter((c) => hand[c.id] || ph[c.id]).length;
    $('ciCount').textContent = `${n} of ${show.cast.length}${n === show.cast.length ? ' · welcome unlocked' : ''}`;
    const html = show.cast.map((c) => {
      const byPhone = !!ph[c.id], quiet = byPhone && phones[c.id] && !phones[c.id].live, byHand = !!hand[c.id] && !byPhone;
      const tip = byPhone ? (quiet ? 'Checked in · phone quiet' : 'Checked in · phone live') : byHand ? 'Marked by hand' : 'Not in yet';
      return `<button class="seatb${byPhone || byHand ? ' in' : ''}${quiet ? ' quiet' : ''}${byHand ? ' hand' : ''}" data-ci="${esc(c.id)}" title="${esc(c.name + ': ' + tip)}">${coin(c, 46)}<span class="nm">${esc(c.name)}</span></button>`;
    }).join('');
    if ($('seats')._html !== html) { $('seats').innerHTML = html; $('seats')._html = html; }
  }

  // The game: where it is, the one step that moves it on (N), the Core Vessels suspects, and the live vote.
  function renderGame(p) {
    const L = p.live, card = $('gameCard');
    if (!L || !L.online) {
      card.className = 'card game';
      $('gName').textContent = 'The game'; $('gRoom').textContent = '';
      $('gNet').textContent = 'Offline'; $('gNet').className = 'net bad';
      $('gWhere').textContent = 'Offline: the games and votes need the event database';
      $('gHint').textContent = 'config/event.local.json is missing, or the launcher was started with --offline.';
      $('gStep').disabled = true; $('gStepTxt').textContent = 'Nothing to press'; $('gExtra').innerHTML = '';
      $('noms').classList.add('hidden'); $('vbox').classList.add('hidden');
      return;
    }
    const le = L.game === 'le', s = L.step || {}, D = L.director || {}, ds = D.screen;
    card.className = 'card game' + (le ? ' le' : '');
    // Manual / Auto / Hold
    $('gMode').querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === (D.mode || 'manual')));
    $('gHold').classList.toggle('held', !!D.held); $('gHold').disabled = D.mode !== 'auto';
    $('gHold').textContent = D.held ? 'Held' : 'Hold';
    $('gReplay').classList.toggle('hidden', !p.replay);
    if (p.replay) $('gReplay').innerHTML = `REPLAY on the projector: <b>${esc(p.replay.title)}</b> · Space or Esc returns to the live game`;
    $('gTrackBox').classList.toggle('hidden', !ds);
    $('gName').textContent = le ? 'Lesser Evil' : 'Vessels';
    $('gRoom').textContent = L.rooms ? L.rooms[L.game] + (L.made && !L.made[L.game] ? ' · not open yet' : '') : '';
    const net = $('gNet');
    if (L.db && L.db.err) { net.textContent = 'Network trouble'; net.className = 'net bad'; net.title = L.db.err; }
    else if (L.db && L.db.ok) { net.textContent = 'Online'; net.className = 'net ok'; net.title = ''; }
    else { net.textContent = 'Connecting'; net.className = 'net'; net.title = ''; }
    if (ds) {
      // a game cue: the screen on the projector, whether it's ready, its clock, what GO (and Auto) will do
      $('gWhere').textContent = ds.title;
      $('gHint').textContent = [ds.detail, !ds.ready && ds.why && ds.why !== ds.detail ? ds.why : ''].filter(Boolean).join(' · ');
      const st_ = $('gState');
      st_.textContent = ds.end ? 'Game over' : ds.ready ? 'Ready' : 'Waiting';
      st_.className = 'gstate ' + (ds.end ? 'done' : ds.ready ? 'ready' : 'wait');
      $('gClock').dataset.end = ds.clock || '';
      $('gStep').disabled = !ds.go; $('gStep').classList.toggle('blocked', !!ds.blocked);
      $('gStepTxt').textContent = ds.go ? (ds.blocked || ds.go.label) : (ds.why || 'Waiting for the game');
      $('gAuto').dataset.at = D.autoAt || '';
      $('gAuto').dataset.mode = D.mode === 'auto' ? (D.held ? 'held' : ds.manual || ds.end ? 'stop' : 'auto') : 'manual';
      const tr = (D.history || []).slice(-5).map((h) => `<li class="${p.replay && p.replay.title === h.title ? 'shown' : ''}">${esc(h.title)}</li>`).join('') + `<li class="cur">${esc(ds.title)}</li>`;
      if ($('gTrack')._html !== tr) { $('gTrack').innerHTML = tr; $('gTrack')._html = tr; }
    } else {
      // not in a game cue: where the game stands (GO plays it from its game cue)
      $('gWhere').textContent = !L.registered ? 'Setting up tonight’s rooms…' : s.where || '';
      $('gHint').textContent = s.pending ? `Waiting for the screen to take “${s.pending}”…` : (s.hint || '');
      $('gState').textContent = ''; $('gClock').dataset.end = ''; $('gAuto').dataset.at = ''; $('gAuto').dataset.mode = '';
      $('gStep').disabled = true; $('gStep').classList.remove('blocked');
      $('gStepTxt').textContent = 'GO plays the game from its game cue';
    }
    const ex = ((ds ? ds.extra : s.extra) || []).map((e) => `<button data-act="${esc(e.action)}">${esc(e.label)}</button>`).join('');
    if ($('gExtra')._html !== ex) { $('gExtra').innerHTML = ex; $('gExtra')._html = ex; }

    // Core Vessels: pick 2 or 3 suspects during the day, before GO into the vote
    const day = !le && L.phase === 'day';
    $('noms').classList.toggle('hidden', !day);
    if (day) {
      const alive = (L.players || []).filter((x) => !x.out);
      $('nomCount').textContent = L.nominees.length ? `(${L.nominees.length})` : '· pick 2 or 3';
      const nh = alive.map((x) => `<button class="${L.nominees.includes(String(x.id)) ? 'on' : ''}" data-nom="${esc(x.id)}">${esc(x.name)}${x.bot ? ' (bot)' : ''}</button>`).join('');
      if ($('nomChips')._html !== nh) { $('nomChips').innerHTML = nh; $('nomChips')._html = nh; }
    }

    // the vote: live counts for the operator only (the room never sees who's ahead)
    const v = L.vote, recent = v && (v.state !== 'closed' || !v.revealAt || p.now - v.revealAt < 60000);
    $('vbox').classList.toggle('hidden', !recent);
    if (recent) {
      const cast = (p.show && p.show.cast) || [];
      const name = (id) => (v.labels && v.labels[id]) || (cast.find((c) => c.id === id) || {}).name || id;
      const counts = v.counts || {}, total = v.total || 0, max = Math.max(1, ...v.candidates.map((id) => counts[id] || 0));
      const r = v.result || {};
      $('vbox').classList.toggle('closed', v.state === 'closed');
      $('vTitle').textContent = (v.practice ? 'Practice · ' : '') + (v.prompt || 'Audience vote');
      $('vRows').innerHTML = v.candidates.map((id) => `<div class="vrow${v.state === 'closed' && r.winner === id ? ' win' : ''}"><span class="vn">${esc(name(id))}</span><span class="vb"><i style="width:${Math.round(((counts[id] || 0) / max) * 100)}%"></i></span><span class="vc">${counts[id] || 0}</span></div>`).join('');
      const votes = (n) => `${n} vote${n === 1 ? '' : 's'}`;
      $('vTotal').textContent = v.state === 'open' ? `${total} in` : v.state === 'closing' ? 'Closing…' : r.tied ? `Tie · ${votes(total)}` : `Closed · ${votes(total)}`;
      $('vClose').disabled = v.state !== 'open'; $('vExtend').disabled = v.state !== 'open';
      $('vLeft').dataset.end = v.state === 'open' && v.closesAt ? v.closesAt : '';
    }

    // the Lesser Evil winner's prize: their own pick of Vessels role. Theirs to make on their phone; the operator can
    // pick for them (a dead phone). Private: the room never sees it.
    const z = L.prize, ROLE = { 'host-demon': 'Demon', priest: 'Priest', nun: 'Nun', anointed: 'Anointed', sage: 'Scholar', hunter: 'Vanquisher', townsfolk: 'Townsfolk' };
    $('prize').classList.toggle('hidden', !z && !L.prizeNobody);
    if (!z && L.prizeNobody) {   // a test bot won the race: nobody to give the prize to
      $('prize').classList.remove('done');
      $('prizeT').innerHTML = `<b>${esc(L.prizeNobody)}</b> won Lesser Evil · not in the cast, so no prize: Vessels deals at random`;
      if ($('prizeChips')._html !== '') { $('prizeChips').innerHTML = ''; $('prizeChips')._html = ''; }
    }
    if (z) {
      const pick = z.pick && z.pick.role;
      $('prize').classList.toggle('done', !!pick);
      $('prizeT').innerHTML = `Prize: <b>${esc(z.name)}</b> won Lesser Evil · ` + (z.used ? `dealt ${esc(ROLE[pick] || pick || 'at random')}`
        : pick ? `picked <b>${esc(ROLE[pick] || pick)}</b>${z.pick.by === 'operator' ? ' (by you)' : ''}${z.sent ? ' · with the game' : ''}` : 'choosing on their phone…');
      const ch = z.used ? '' : (z.roles || []).map((r) => `<button class="${pick === r ? 'on' : ''}" data-prize="${esc(r)}">${esc(ROLE[r] || r)}</button>`).join('')
        + (pick ? '<button data-prize="">Let them pick again</button>' : '');
      if ($('prizeChips')._html !== ch) { $('prizeChips').innerHTML = ch; $('prizeChips')._html = ch; }
    }
    // the MVP so far (shown to the room on the MVP cue)
    const m = L.mvp;
    $('mvpbox').classList.toggle('hidden', !m);
    if (m) $('mvpTxt').innerHTML = m.players.length ? m.players.map((x) => `<b>${esc(x.name)}</b> · ${x.skill} skill points`).join('<br>') + (m.games > 1 ? `<br>${m.games} games` : '') : 'Nobody has scored a skill point yet';
  }

  // Lesser Evil's debate night (src/debate.js): where the round is, what GO does, this moment's buttons, the topics
  // and who's in the draw. A night with no phones hides the game, check-in and host cards (they'd only say offline).
  const DPH = { ready: 'waiting for the draw', drawn: 'the four are drawn', topic: 'the topic is up', toss: 'the coin toss', sides: 'sides taken',
    speech: 'the speeches', cheer: 'the room decides', won: 'winner crowned', final: 'final results' };
  const both = (ns) => (ns || []).map(esc).join(' &amp; ');
  function renderDebate(p) {
    const show = p.show, st = p.state, V = p.view && p.view.debate, card = $('dbCard');
    const offline = show.online === false;
    ['gameCard', 'checkinCard', 'hostCard'].forEach((id) => $(id).classList.toggle('hidden', offline));
    card.classList.toggle('hidden', !V);
    if (!V) return;
    const d = st.debate, c = p.view.current, here = !!(c && c.screen && c.screen.type === 'debate'), nx = V.next;
    card.classList.toggle('live', here);
    $('dbRound').textContent = d.round ? `Round ${d.round} · ${DPH[d.phase]}` : 'no rounds yet';
    $('dbStep').disabled = !here || !nx.action;
    $('dbStepTxt').textContent = !here ? 'GO plays the debates from their cue' : nx.action ? nx.label : nx.cue ? 'Results up · GO: next cue' : nx.why;
    // the round so far
    let now = '';
    if (d.pairs && !d.sides) now = `<div class="dbpairs"><b>${both(d.pairs[0])}</b><i>vs</i><b>${both(d.pairs[1])}</b></div>`;
    if (d.sides) now = `<div class="dbsides"><span class="g${d.winner === 'for' ? ' win' : ''}">For · <b>${both(V.green)}</b></span><span class="p${d.winner === 'against' ? ' win' : ''}">Against · <b>${both(V.purple)}</b></span></div>`;
    if (d.topic) now += `<div class="dbtopic${d.phase === 'drawn' ? ' pend' : ''}">${d.phase === 'drawn' ? 'Picked (not up yet): ' : ''}${esc(d.topic)}</div>`;
    if (V.prep) now += `<div class="dbspeech"><span>Prep: the ${V.prep.part === 'closer' ? 'closings' : 'openings'}</span><b data-end="${V.prep.endsAt}"></b></div>`;
    if (V.speech && d.phase === 'speech') now += `<div class="dbspeech ${V.speech.side === 'for' ? 'g' : 'p'}"><span>${esc(V.speech.label)} · ${V.speech.n + 1} of 4</span>${V.speech.endsAt ? `<b data-end="${V.speech.endsAt}"></b>` : `<b class="wait">${clock(V.speech.secs * 1000)}</b>`}</div>`;
    if (d.phase === 'toss') now += `<div class="dbcall"><b>${both(d.pairs[d.toss.winner])}</b> won the toss: For or Against?</div>`;
    if ($('dbNow')._html !== now) { $('dbNow').innerHTML = now; $('dbNow')._html = now; }
    // this moment's buttons
    const b = (op, label, cls, extra) => `<button class="${cls || ''}" data-op="${op}"${extra || ''}>${label}</button>`;
    let acts = '';
    if (d.phase === 'drawn' || d.phase === 'topic') acts += b('redraw', 'Redraw the four');
    if (d.phase === 'drawn' && d.topic) acts += b('reveal', 'Reveal the topic', 'main');
    if (d.phase === 'toss' || d.phase === 'sides') acts += b('side', `For <small>green</small>`, 'g' + (d.sides && d.sides.for === d.toss.winner ? ' on' : ''), ' data-side="for"')
      + b('side', `Against <small>purple</small>`, 'p' + (d.sides && d.sides.against === d.toss.winner ? ' on' : ''), ' data-side="against"');
    if (d.phase === 'speech') acts += b('restart', 'Restart the clock') + b('extend', '+15 s');
    if (d.phase === 'cheer') acts += b('highlight', 'Highlight green', 'g' + (d.hl === 'for' ? ' on' : ''), ' data-side="for"') + b('highlight', 'Highlight purple', 'p' + (d.hl === 'against' ? ' on' : ''), ' data-side="against"');
    if (d.phase === 'cheer' || d.phase === 'won') acts += b('win', `Green wins <small>${both(V.green)}</small>`, 'g big' + (d.winner === 'for' ? ' on' : ''), ' data-side="for"')
      + b('win', `Purple wins <small>${both(V.purple)}</small>`, 'p big' + (d.winner === 'against' ? ' on' : ''), ' data-side="against"');
    if (d.phase === 'won') acts += b('next-round', 'Next round', 'main') + b('final', 'Final results', 'main');
    if (d.phase === 'final') acts += b('unfinal', 'Back to the last round');
    if ($('dbActs')._html !== acts) { $('dbActs').innerHTML = acts; $('dbActs')._html = acts; }
    // the topics: pick one before the toss (used tonight: greyed, still pickable)
    const canPick = d.phase === 'drawn' || d.phase === 'topic';
    const used = V.topics.filter((t) => t.used).length;
    $('dbTopicN').textContent = `${V.topics.length - used} fresh of ${V.topics.length}` + (canPick ? '' : ' · pick after the draw');
    const th = V.topics.map((t) => `<button class="${t.picked ? 'on' : ''}${t.used ? ' used' : ''}"${canPick ? '' : ' disabled'} data-topic="${esc(t.text)}" title="${esc(t.text)}">${t.bank ? `<i>${esc(t.bank)}</i>` : ''}${esc(t.q || t.text)}</button>`).join('');
    if ($('dbTopics')._html !== th) { $('dbTopics').innerHTML = th; $('dbTopics')._html = th; }
    // the pool
    $('dbPoolN').textContent = `${V.inPool} of ${V.names.length}`;
    const ph = V.names.map((n) => `<button class="${n.on ? 'on' : ''}" data-name="${esc(n.name)}">${esc(n.name)}${n.played ? ` <i>${n.played}</i>` : ''}</button>`).join('');
    if ($('dbPool')._html !== ph) { $('dbPool').innerHTML = ph; $('dbPool')._html = ph; }
  }

  // ---------------------------------------------------------------------------------------------
  // The one-panel console (a night with no phones: Lesser Evil's debate night, Josh 2026-12-12). One step at a time:
  // what's on the screen, what to do, what to say, and one big button (the same as Space). No projector preview.
  const isSolo = (show) => !!(show && show.debate && show.online === false);
  const DSTEPS = ['Draw', 'Topic', 'Coin toss', 'Sides', 'Speeches', 'The vote', 'Winner', 'Final results'];
  const DSTEP = { ready: 0, drawn: 1, topic: 1, toss: 2, sides: 3, speech: 4, cheer: 5, won: 6, final: 7 };
  let soloOpen = null;   // a folded part of the step that's open: 'topics', 'pool'
  const ct = { q: '', for: '', against: '' };
  let nmTyped = '';   // the names box, as typed (kept across redraws)
  let tq = '';        // the topic search, as typed
  let pk = null;      // the four seats being chosen: [a, b, c, d] ('' = drawn at random); null: none chosen
  // the topic search: every word typed has to be in the question or either side's line (case and accents ignored)
  const fold1 = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  function filterTopics() {
    const box = $('sBody') && $('sBody').querySelector('.stopics'); if (!box) return;
    const words = fold1(tq).split(/\s+/).filter(Boolean);
    let shown = 0;
    box.querySelectorAll('button[data-topic]').forEach((b) => {
      const hay = b._hay || (b._hay = fold1(b.textContent + ' ' + b.dataset.topic + ' ' + (b.dataset.against || '')));
      const on = words.every((w) => hay.includes(w));
      b.classList.toggle('hidden', !on); if (on) shown++;
    });
    const none = $('sBody').querySelector('.tpnone'); if (none) none.classList.toggle('hidden', shown > 0);
  }   // the operator's own topic, as typed (kept across redraws)
  const put = (el, html) => { if (el._html !== html) { el.innerHTML = html; el._html = html; } };

  function soloStep(p) {
    const st = p.state, v = p.view, c = v.current, n = v.next, V = v.debate, d = st.debate;
    const S = { kick: '', title: '', do: '', say: '', ctx: '', choice: '', go: null, more: '', body: '' };
    const title = (q) => fill(q.title, q, st);
    const pairs = () => `<div class="spairs"><b>${both(d.pairs[0])}</b><i>vs</i><b>${both(d.pairs[1])}</b></div>`;
    const topic = (pend) => d.topic ? `<div class="stopic${pend ? ' pend' : ''}">${['drawn', 'topic'].includes(d.phase) ? '<button class="sreroll" data-op="shuffle" title="Another topic at random" aria-label="Another topic at random">↻</button>' : ''}${pend ? '<i>Picked, not on screen yet</i>' : ''}${esc(d.question || d.topic)}${d.question ? `<small><b class="g">For</b> ${esc(d.topic)}</small>` : ''}${d.against && d.against !== d.topic ? `<small><b class="p">Against</b> ${esc(d.against)}</small>` : ''}</div>` : '';
    const sides = (live, win) => `<div class="ssides">${[['for', 'g', 'For', V.green], ['against', 'p', 'Against', V.purple]].map(([k, cls, lab, ns]) =>
      `<div class="sside ${cls}${live && live !== k ? ' dim' : ''}${win === k ? ' win' : ''}${win && win !== k ? ' dim' : ''}"><span>${lab}</span><b>${both(ns)}</b>${win === k ? '<em>Winner</em>' : ''}</div>`).join('')}</div>`;
    const btn = (attrs, label, cls) => `<button class="${cls || ''}" ${attrs}>${label}</button>`;
    const fresh = V ? V.names.filter((x) => x.on && !x.played).length : 0;
    const poolBox = () => `<div class="sbox"><div class="sboxh">Who’s in the draw <span class="quiet">${V.inPool} of ${V.names.length}</span>
        <span class="dball"><button class="tbtn sm" data-all="1">All</button><button class="tbtn sm" data-all="0">None</button><button class="tbtn sm" data-nmclear="1">Clear the list</button></span></div>
      <div class="nmrow"><input id="nmIn" maxlength="300" placeholder="Type a name and press Enter (or several, with commas)"><button class="ctuse" data-nmadd="1">Add</button></div>
      <div class="chips spool">${V.names.length ? V.names.map((x) => `<span class="nmchip${x.on ? ' on' : ''}"><button class="${x.on ? 'on' : ''}" data-name="${esc(x.name)}">${esc(x.name)}${x.played ? ` <i>${x.played}</i>` : ''}</button><button class="nmdel" data-del="${esc(x.name)}" title="Take ${esc(x.name)} off the list">×</button></span>`).join('') : '<span class="quiet">No names yet: type them in above.</span>'}</div>
      <div class="hint">Names you add are saved for next time. Tap a name to sit them out tonight (tap again to put them back), × takes them off the list. The number is how many times they’ve debated.</div></div>`;
    const topicBox = () => { const used = V.topics.filter((t) => t.used).length;
      return `<div class="sbox stpick"><div class="sboxh">Choose a topic <span class="quiet">${V.topics.length - used} of ${V.topics.length} not used yet</span></div>
      <div class="tpsearch"><input id="tpSearch" type="search" placeholder="Search the topics: pizza, cats, work…" autocomplete="off"></div>
      <div class="tpnone hidden">No topics match. Try another word, or write your own on the left.</div>
      <div class="stopics">${V.topics.map((t) => `<button class="${t.picked ? 'on' : ''}${t.used ? ' used' : ''}" data-topic="${esc(t.text)}" data-against="${esc(t.against || '')}" title="${esc(t.text)}">${t.bank ? `<i>${esc(t.bank)}</i>` : ''}${esc(t.q || t.text)}</button>`).join('')}</div></div>`; };
    // your own topic: what For says and what Against says. Copy drops the For line into the Against box to edit.
    // choose the four and who pairs with whom: a dropdown per seat, Random leaves it to the draw
    const seats = pk || ['', '', '', ''];
    const pickBox = (use) => { const sel = (i) => `<select class="pkseat" data-seat="${i}"><option value="">Random</option>${V.names.map((x) =>
        `<option value="${esc(x.name)}"${seats[i] === x.name ? ' selected' : ''}${seats.includes(x.name) && seats[i] !== x.name ? ' disabled' : ''}>${esc(x.name)}${x.on ? '' : ' (sitting out)'}${x.played ? ` · ${x.played}` : ''}</option>`).join('')}</select>`;
      const n = seats.filter(Boolean).length;
      return `<div class="sbox spick"><div class="sboxh">Choose the four <span class="quiet">${n ? `${n} chosen, ${4 - n} at random` : 'or leave them all on Random'}</span>
        <span class="dball"><button class="tbtn sm" data-pkclear="1">All random</button></span></div>
        <div class="pkrow"><div class="pkpair"><span class="pkl">Pair 1</span>${sel(0)}<b>&amp;</b>${sel(1)}</div><i>vs</i><div class="pkpair"><span class="pkl">Pair 2</span>${sel(2)}<b>&amp;</b>${sel(3)}</div></div>
        <div class="hint">Pick a name for any seat; seats left on Random are drawn (the fewest turns first). Partners sit side by side.${use ? '' : ' The big button starts the round.'}</div>
        ${use ? '<button class="ctuse pkuse" data-pkuse="1">Use these four</button>' : ''}</div>`; };
    const split = () => `<div class="ssplit">${customBox()}${topicBox()}</div>`;
    const customBox = () => `<div class="sbox scustom"><div class="sboxh">Write your own <span class="quiet">${d.custom ? 'on now' : 'the question, then each side'}</span></div>
      <div class="ctrow"><label>Question</label><input id="ctQ" maxlength="120" placeholder="Should pineapple go on pizza?"><span></span></div>
      <div class="ctrow"><label class="g">For says</label><input id="ctFor" maxlength="120" placeholder="Pineapple belongs on pizza">
        <button class="ctcopy" data-copy="1" title="Copy the For line into the Against box">Copy ↓</button></div>
      <div class="ctrow"><label class="p">Against says</label><input id="ctAg" maxlength="120" placeholder="Pineapple does not belong on pizza">
        <button class="ctuse" data-custom="1">Use this topic</button></div>
      <div class="hint">The question goes up first; each side’s line goes up when they speak. Leave the question blank and the For line is the headline. Leave Against blank and it’s the For line with “not” after should, must, can, will, is or are.</div></div>`;
    const fold = (key, label) => `<button class="sfold${soloOpen === key ? ' on' : ''}" data-fold="${key}">${label} ${soloOpen === key ? '▴' : '▾'}</button>`;

    // an emergency screen is up: that's the only thing to do
    if (st.safety && st.safety.full) {
      const def = p.safety[st.safety.full];
      Object.assign(S, { kick: 'Emergency screen', title: `“${esc(def.label)}” is on the screen`, do: 'The show is paused right where it was. Take the screen down to carry on.', go: { label: 'Take it down', clear: true, key: 'Esc' } });
      return S;
    }
    if (!c) {
      Object.assign(S, { kick: 'Before the show', title: 'Ready when you are', do: n ? `GO puts “${title(n)}” on the screen and starts the music.` : '', go: n ? { label: 'Start the show' } : null });
      return S;
    }
    const here = c.screen && c.screen.type === 'debate';
    if (!here) {
      S.kick = 'On the screen now'; S.title = esc(title(c)); S.say = c.say ? fill(c.say, c, st) : '';
      if (n) { S.do = `When you’re ready, GO puts up “${title(n)}”.`; S.go = { label: 'Next: ' + title(n), disabled: !!n.lock }; if (n.lock) S.do = n.lock; }
      else S.do = 'That’s the end of the show. Well done.';
      return S;
    }
    S.kick = d.round ? `Round ${d.round}` : 'The debates';
    const nx = V.next;
    switch (d.phase) {
      case 'ready':
        S.title = 'Who’s debating tonight?';
        S.do = 'Choose the four and who pairs with whom, or leave the seats on Random: the draw picks the rest, and everyone gets a turn before anyone goes twice.';
        S.say = c.say ? fill(c.say, c, st) : '';
        { const n = seats.filter(Boolean).length;
          S.go = n ? { label: 'Start with these four' + (n < 4 ? ` (${4 - n} at random)` : ''), pick: true } : { label: nx.label + ' at random' }; }
        S.body = `<div class="ssplit even">${poolBox()}${pickBox(false)}</div>`; break;   // names on the left, the pairings on the right
      case 'drawn':
        S.title = nx.action === 'show' ? 'Meet the four' : 'Pick a topic';
        S.do = nx.action === 'show' ? 'GO puts them up one at a time: left, left, VS, right, right. Meanwhile, the topic: one is cued up below (↻ for another).' : d.topic ? 'A topic is cued up. Happy with it? Reveal it. ↻ for another at random, or choose one below.' : 'Pick one below, or type your own. It stays off the screen until you reveal it.';
        S.ctx = pairs() + topic(true);
        S.go = nx.action === 'show' ? { label: nx.label } : { label: 'Reveal the topic', disabled: !d.topic };
        S.more = btn('data-op="redraw"', 'Redraw at random') + fold('pick', 'Choose the four') + fold('pool', 'Someone missing?');
        S.body = (soloOpen === 'pick' ? pickBox(true) : '') + (soloOpen === 'pool' ? poolBox() : '') + split(); break;
      case 'topic':
        S.title = 'Read the topic out';
        S.do = 'It’s on the screen. When the room has it, flip the coin: the winners choose their side.';
        S.ctx = pairs() + topic();
        S.go = { label: 'Flip the coin' };
        S.more = fold('topics', 'Change the topic') + btn('data-op="redraw"', 'Redraw at random') + fold('pick', 'Choose the four');
        S.body = soloOpen === 'topics' ? split() : soloOpen === 'pick' ? pickBox(true) : ''; break;
      case 'toss':
        if (!V.tossLanded) { S.title = 'The coin is in the air…'; S.do = 'Wait for it to land.'; S.ctx = pairs(); break; }
        S.title = `${both(d.pairs[d.toss.winner])} won the toss`;
        S.do = 'Ask them: for or against? Tap their answer.';
        S.ctx = topic();
        S.choice = btn('data-op="side" data-side="for"', 'For<small>green, on the left</small>', 'g') + btn('data-op="side" data-side="against"', 'Against<small>purple, on the right</small>', 'p'); break;
      case 'sides':
        S.title = 'Sides are set';
        S.do = 'Each pair decides who opens and who closes. For goes first.';
        S.ctx = sides() + topic();
        S.go = { label: nx.label };
        S.more = `<span class="quiet">Wrong side?</span>` + btn(`data-op="side" data-side="${d.sides.for === d.toss.winner ? 'against' : 'for'}"`, `${both(d.pairs[d.toss.winner])} chose ${d.sides.for === d.toss.winner ? 'Against' : 'For'}`); break;
      case 'prep': {   // both teams' minute to get ready, counting down on the projector
        const pr = V.prep, cl = pr.part === 'closer';
        S.title = `Prep: the ${cl ? 'closings' : 'openings'}`;
        S.do = !pr.endsAt ? `GET READY is up. GO starts both teams’ minute to prepare their ${cl ? 'closing' : 'opening'} argument.`
          : `Both teams are preparing their ${cl ? 'closing' : 'opening'} argument. When they’re ready (or the time’s up), GO puts up ${cl ? 'the green closer' : 'the green opener'}.`;
        S.ctx = `<div class="sclock">${pr.endsAt ? `<b data-end="${pr.endsAt}"></b>` : `<b class="wait">${clock(pr.secs * 1000)}</b>`}</div>` + sides();
        S.go = { label: nx.label };
        S.more = btn('data-op="extend"', '+15 s'); break;
      }
      case 'speech': {
        const sp = V.speech;
        S.title = `${sp.label} <span class="quiet">${sp.n + 1} of 4</span>`;
        S.do = !sp.endsAt ? 'Their screen is up, the clock stopped at full time. When they’re ready to speak, GO starts it.'
          : sp.n < 3 ? 'When they’re done (or the time is up), GO puts up the next speaker’s screen.' : 'When they’re done, GO asks the room to vote.';
        S.ctx = `<div class="sclock ${sp.side === 'for' ? 'g' : 'p'}">${sp.endsAt ? `<b data-end="${sp.endsAt}"></b>` : `<b class="wait">${clock(sp.secs * 1000)}</b>`}</div>` + sides(sp.side);
        S.go = { label: !sp.endsAt ? 'Start the clock' : sp.n < 3 ? nx.label : 'Done: let the room decide' };
        S.more = btn('data-op="extend"', '+15 s') + btn('data-op="restart"', 'Restart the clock'); break;
      }
      case 'cheer':
        S.title = 'Let the room decide';
        S.do = 'Who made the more compelling argument? Get them cheering for each side, then tap the side that was louder. ← and → highlight green and purple.';
        S.say = 'Make some noise for green! … And for purple!';
        S.choice = btn('data-op="win" data-side="for"', `Green wins<small>${both(V.green)}</small>`, 'g') + btn('data-op="win" data-side="against"', `Purple wins<small>${both(V.purple)}</small>`, 'p');
        // the spotlight: one side bigger, the other greyed, to get the room going (tap again: both)
        S.more = btn('data-op="highlight" data-side="for"', 'Highlight green <kbd>←</kbd>', 'hlg' + (d.hl === 'for' ? ' on' : '')) + btn('data-op="highlight" data-side="against"', 'Highlight purple <kbd>→</kbd>', 'hlp' + (d.hl === 'against' ? ' on' : ''))
          + (d.hl ? btn('data-op="highlight"', 'Show both') : ''); break;
      case 'won': {
        const w = d.winner === 'for' ? V.green : V.purple;
        S.title = `${both(w)} win round ${d.round}`;
        S.do = fresh >= 4 ? `Another round? ${fresh} people haven’t debated yet.` : fresh ? `Another round? Only ${fresh === 1 ? '1 person hasn’t' : fresh + ' people haven’t'} debated yet: the other seats go to repeats.` : 'Everyone has had a turn. Another round brings back repeats, or wrap up with the final results.';
        S.ctx = sides(null, d.winner);
        S.go = { label: 'Next round: draw four more' };
        S.choice = btn('data-op="final"', 'Final results<small>that’s the last round</small>', 'fin'); S.after = true;
        S.more = `<span class="quiet">Wrong winner?</span>` + btn(`data-op="win" data-side="${d.winner === 'for' ? 'against' : 'for'}"`, `${d.winner === 'for' ? 'Purple' : 'Green'} won`); break;
      }
      case 'final':
        S.title = 'Final results are up';
        S.do = `Read out tonight’s winners.${n ? ` GO puts up “${title(n)}”.` : ''}`;
        S.go = n ? { label: 'Next: ' + title(n) } : null;
        S.more = btn('data-op="unfinal"', 'Back to the last round'); break;
    }
    return S;
  }

  function renderSolo(p) {
    const ph = p.state && p.state.debate && p.state.debate.phase;
    if (ph !== renderSolo.ph) { if (!(renderSolo.ph === 'drawn' && ph === 'topic' && soloOpen === 'pool')) soloOpen = null; pk = null; renderSolo.ph = ph; }
    const show = p.show, on = isSolo(show);
    document.body.classList.toggle('solo', on);
    $('solo').classList.toggle('hidden', !on);
    if (!on) return;
    const st = p.state, v = p.view, c = v.current, d = st.debate, curI = st.started ? st.i : -1;
    // where we are: the night's screens, the debate's steps inside its cue
    let prog = '';
    show.cues.forEach((q, i) => {
      const at = i === curI, past = i < curI;
      if (q.screen && q.screen.type === 'debate') {
        const k = at ? DSTEP[d.phase] : past ? 99 : -1, reach = (v.debate && v.debate.reach) || [];
        const rn = d.phase === 'ready' ? d.round + 1 : d.round;
        prog += `<li class="grp${at ? ' at' : past ? ' done' : ''}" data-jump="${esc(q.id)}"><span class="gl">${d.round || d.phase !== 'ready' ? 'Round ' + rn : 'The debates'}</span><ol>${DSTEPS.map((s, j) =>
          `<li class="${j < k ? 'done' : j === k ? 'cur' : ''}${reach[j] ? '' : ' off'}" data-goto="${j}" title="${reach[j] ? (j === k ? 'On now' : 'Go to ' + s) : 'Not there yet'}">${s}</li>`).join('')}</ol></li>`;
      } else prog += `<li class="${at ? 'cur' : past ? 'done' : ''}" data-jump="${esc(q.id)}" title="${at ? 'On now' : 'Put this up'}">${esc(fill(q.title, q, st))}</li>`;
    });
    put($('sProg'), prog);
    const S = soloStep(p);
    $('sCard').className = 'scard' + (st.safety && st.safety.full ? ' alarm' : '') + (S.after ? ' after' : '');
    put($('sKick'), esc(S.kick)); put($('sTitle'), S.title); put($('sDo'), esc(S.do));
    $('sSay').classList.toggle('hidden', !S.say); $('sSayTxt').textContent = S.say;
    put($('sCtx'), S.ctx); put($('sChoice'), S.choice); const typing = document.activeElement && ['tpSearch', 'ctQ', 'ctFor', 'ctAg', 'nmIn'].includes(document.activeElement.id) ? document.activeElement : null;
    const caret = typing ? typing.selectionStart : 0;
    put($('sMore'), S.more); put($('sBody'), S.body);
    if ($('ctFor') && document.activeElement !== $('ctFor')) $('ctFor').value = ct.for;
    if ($('ctAg') && document.activeElement !== $('ctAg')) $('ctAg').value = ct.against;
    if ($('ctQ') && document.activeElement !== $('ctQ')) $('ctQ').value = ct.q;
    if ($('nmIn') && document.activeElement !== $('nmIn')) $('nmIn').value = nmTyped;
    if ($('tpSearch') && document.activeElement !== $('tpSearch')) $('tpSearch').value = tq;
    filterTopics();
    // a redraw under the typing (a topic picked, a name added): the cursor stays in the box
    if (typing && !typing.isConnected && $(typing.id)) { const el = $(typing.id); el.focus(); try { el.setSelectionRange(caret, caret); } catch (e) {} }
    const g = $('sGo');
    g.classList.toggle('hidden', !S.go);
    if (S.go) { $('sGoTxt').textContent = S.go.label; g.disabled = !!S.go.disabled; g.dataset.clear = S.go.clear ? '1' : ''; g.dataset.pick = S.go.pick ? '1' : ''; $('sGoKey').textContent = S.go.key || 'Space'; }
    // music and the emergency screens
    const M = p.music;
    $('sMus').textContent = M && M.track ? (M.fading ? 'Fading: ' : '') + M.track.name : 'Silence';
    $('sFade').disabled = !(M && M.track) || (M && M.fading);
    $('sVol').textContent = !M ? '' : M.db === 0 ? 'Full' : `${M.db} dB`;
    if (M) { $('sUp').disabled = !!M.full; $('sDn').disabled = !!M.lowest; }
    put($('sStings'), M ? M.stingers.map((s, i) => s ? `<button class="mbtn${s.missing ? ' miss' : ''}" data-sting="${i + 1}" title="Play ${esc(s.name)}">${esc(s.name)}</button>` : '').join('') : '');
    const sf = st.safety || {};
    put($('sSafe'), ['S1', 'S2', 'S3'].filter((id) => p.safety[id]).map((id) => `<button class="mbtn${sf.full === id ? ' on' : ''}" data-s="${id}">${esc(p.safety[id].label)} <kbd>${p.safety[id].key}</kbd></button>`).join(''));
    // a problem the operator should know about (no projector, a refused step)
    const note = !p.projector ? 'No projector found: the screen shows in a window on this laptop. Plug the projector in and it moves there.' : '';
    $('sNote').textContent = note; $('sNote').classList.toggle('hidden', !note);
  }

  // the music card: the night's 8 tracks, what's playing, Fade / Duck / volume, the stingers
  function renderMusic(p) {
    const M = p.music;
    $('musicCard').classList.toggle('hidden', !M);
    if (!M) return;
    $('mOut').textContent = M.out ? 'Out: ' + M.out : '';
    const byBtn = {}; M.tracks.forEach((t) => { byBtn[t.button] = t; });
    const th = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => {
      const t = byBtn[n], on = M.track && M.track.button === n;
      return `<button class="mt${on ? ' on' : ''}${on && M.fading ? ' fading' : ''}${!t || t.missing ? ' miss' : ''}" data-track="${n}" title="${t ? esc(t.name) + (t.missing ? ': the file isn’t there' : t.loop ? ' (loops)' : ' (plays once)') : 'No track on this button'}"><i>${n}</i><span>${t ? esc(t.name) : '·'}</span></button>`;
    }).join('');
    if ($('mTracks')._html !== th) { $('mTracks').innerHTML = th; $('mTracks')._html = th; }
    $('mTracks').classList.toggle('ingame', !!M.gameOn);
    $('mNowT').textContent = M.track ? (M.fading ? 'Fading: ' : '') + M.track.name : 'Silence';
    $('mNowT').parentNode.parentNode.classList.toggle('on', !!M.track);
    $('mFade').disabled = !M.track || M.fading;
    $('mDuck').classList.toggle('on', !!M.duck);
    $('mDuck').textContent = M.duck ? 'Ducked' : 'Duck';
    $('mVol').textContent = M.db === 0 ? 'Full' : `${M.db} dB`;
    $('mUp').disabled = !!M.full; $('mDn').disabled = !!M.lowest;
    const sh = [1, 2, 3, 4].map((n) => {
      const s = M.stingers[n - 1];
      return `<button class="${!s || s.missing ? 'miss' : ''}" data-sting="${n}" title="${s ? esc(s.name) : 'No stinger'}">${s ? esc(s.name) : '·'}</button>`;
    }).join('');
    if ($('mStings')._html !== sh) { $('mStings').innerHTML = sh; $('mStings')._html = sh; }
    const hint = M.gameOn ? 'A game is on the projector: it plays its own music. Stingers, Duck and the volume still work.' : '';
    $('mHint').textContent = hint; $('mHint').classList.toggle('hidden', !hint);
  }

  // the Stream Deck and sound sheet: the 15-key pages with the night's names, test mode, keys another app holds
  function renderDeck(p) {
    const D = p.deck, M = p.music;
    if (!D) return;
    $('dOut').textContent = M && M.out ? M.out : 'the laptop’s main output';
    for (const [page, el] of [['main', $('dMain')], ['music', $('dMusic')]]) {
      const ks = D.keys.filter((k) => k.page === page).sort((a, b) => a.slot - b.slot);
      const h = ks.map((k) => k.id
        ? `<button class="dk${k.id === 'go' ? ' dkgo' : ''}${k.id === 'panic' ? ' panic' : ''}${D.failed.includes(k.key) ? ' bad' : ''}" data-id="${esc(k.id)}" title="${esc(D.actions[k.id] || '')}"><b>${esc(k.label)}</b><kbd>${esc(k.key)}</kbd></button>`
        : `<div class="dk nav"><b>${esc(k.folder ? 'Music folder' : 'Back')}</b></div>`).join('');
      if (el._html !== h) { el.innerHTML = h; el._html = h; }
    }
    $('dTestMode').checked = !!D.test;
    const note = $('dNote');
    if (D.failed.length) { note.className = 'dnote warn'; note.textContent = `Another app already uses ${D.failed.join(', ')}: those keys won’t reach the launcher until it lets go (close it, then restart the launcher).`; }
    else if (D.test) { note.className = 'dnote on'; note.textContent = 'Test mode: press each Stream Deck key. Its tile lights here; nothing happens in the show.'; }
    else { note.className = 'dnote'; note.textContent = 'Every key is ready.'; }
  }

  // timers and clocks between state updates
  function tick() {
    const now = new Date();
    $('clock').textContent = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    if (!P || !P.state) return;
    const st = P.state, first = (st.log || []).find((x) => x.a === 'go');
    $('runtime').textContent = st.started && first ? `Show time ${clock(Date.now() - first.t)}` : '';
    const t = st.timer, left = t ? t.start + t.secs * 1000 - Date.now() : 0;
    [$('timerTxt'), $('hvTimer')].forEach((el) => { el.textContent = t ? clock(left) : ''; el.classList.toggle('low', !!t && left < 10000); });
    VesselsScreens.tick($('pvstage'));
    document.querySelectorAll('#dbNow [data-end], #solo [data-end]').forEach((el) => { const l = +el.dataset.end - Date.now(); el.textContent = l > 0 ? clock(l) : 'TIME’S UP!'; el.classList.toggle('low', l < 10000); });
    const vl = $('vLeft'), end = +(vl.dataset.end || 0);
    vl.textContent = end ? clock(end - Date.now()) : '';
    const gc = $('gClock'), ge = +(gc.dataset.end || 0), gl = ge - Date.now();
    gc.textContent = ge ? clock(gl) : ''; gc.classList.toggle('low', !!ge && gl < 10000);
    const ga = $('gAuto'), at = +(ga.dataset.at || 0), md = ga.dataset.mode;
    ga.innerHTML = md === 'auto' ? (at ? `Auto moves on in <b>${clock(Math.max(0, at - Date.now()))}</b>` : 'Auto: waiting for the screen to be ready')
      : md === 'held' ? 'Held: Auto waits on this screen (H to resume)' : md === 'stop' ? 'Auto stops here: GO when you’re ready'
      : md === 'manual' ? 'Manual: the game waits for GO' : '';
    // the music's place in its track (the player says where it started; a looping bed wraps)
    const M = P.music, mt = M && M.track;
    if (mt && M.dur) {
      let pos = M.pos + (Date.now() - M.at) / 1000;
      if (mt.loop) pos %= M.dur; else pos = Math.min(pos, M.dur);
      $('mNowP').textContent = `${clock(pos * 1000)} / ${clock(M.dur * 1000)}`;
      $('mBar').style.width = (100 * pos / M.dur).toFixed(1) + '%';
    } else { $('mNowP').textContent = ''; $('mBar').style.width = '0%'; }
    // the Stream Deck sheet in test mode: the key just pressed lights for a moment
    const DK = P.deck;
    document.querySelectorAll('#deckSheet .dk').forEach((el) => el.classList.toggle('hit', !!(DK && DK.test && DK.last && DK.last.id === el.dataset.id && Date.now() - DK.last.at < 1500)));
  }
  setInterval(tick, 250);
  addEventListener('resize', () => { if (P) renderProjector(P); });

  // ---------------------------------------------------------------------------------------------
  // commands
  async function go(cueOnly) {
    if (!cueOnly && pickArmed()) return pickGo();   // the four chosen on the card: Space starts the round with them
    $('goBtn').classList.add('hit'); setTimeout(() => $('goBtn').classList.remove('hit'), 120);
    const r = await send(cueOnly ? { type: 'go', cue: true } : { type: 'go' });
    if (r && r.error) toast(r.error, true);
  }
  const inGame = () => !!(P && P.live && P.live.director && P.live.director.screen);
  async function dir(cmd) { const r = await send(cmd); if (r && r.error) toast(r.error, true); }
  async function safety(id) {
    if (id === 'S4' || id === 'S6') { picker = picker === id ? null : id; renderPicker(); return; }
    const r = await send({ type: 'safety', id });
    if (r && r.error) toast(r.error, true);
  }
  $('goBtn').onclick = () => go();
  $('qrBtn').onclick = () => send({ type: 'qr' });
  $('backBtn').onclick = () => send({ type: 'back' });
  $('extendBtn').onclick = () => safety('S5');
  $('wayLoop').onclick = () => send({ type: 'arm', way: 'loop' });
  $('wayExit').onclick = () => send({ type: 'arm', way: 'exit' });
  $('pad').onclick = (e) => { const b = e.target.closest('[data-s]'); if (b) safety(b.dataset.s); };
  $('pickChips').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.pick === '__done' || b.dataset.redo === '__cancel') { picker = null; renderPicker(); return; }
    if (b.dataset.pick) { await send({ type: 'safety', id: 'S4', name: b.dataset.pick }); return; }
    if (b.dataset.redo) { const r = await send({ type: 'safety', id: 'S6', who: b.dataset.redo }); picker = null; renderPicker(); if (r && r.error) toast(r.error, true); }
  };
  $('seats').onclick = (e) => { const b = e.target.closest('[data-ci]'); if (b) send({ type: 'checkin', id: b.dataset.ci }); };
  // the game
  async function engine(action) {
    const r = await send(action ? { type: 'engine', action } : { type: 'engine' });
    if (r && r.error) toast(r.error, true);
  }
  $('gStep').onclick = () => go();   // the game's next screen: the same as Space
  $('gMode').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.mode) dir({ type: 'director-mode', mode: b.dataset.mode });
    else if (b.dataset.hold) dir({ type: 'director-hold' });
  };
  $('gBack').onclick = () => dir({ type: 'replay-back' });
  $('gExtra').onclick = (e) => { const b = e.target.closest('[data-act]'); if (b) engine(b.dataset.act); };
  $('nomChips').onclick = (e) => { const b = e.target.closest('[data-nom]'); if (b) send({ type: 'nominee', id: b.dataset.nom }); };
  $('prizeChips').onclick = async (e) => {
    const b = e.target.closest('[data-prize]'); if (!b) return;
    const role = b.dataset.prize, who = P && P.live && P.live.prize && P.live.prize.name;
    if (role && !confirm(`Pick ${b.textContent} for ${who}? Their phone stops offering a choice.`)) return;
    const r = await send({ type: 'prize-pick', role }); if (r && r.error) toast(r.error, true);
  };
  const closeVote = async () => { const r = await send({ type: 'vote-close' }); if (r && r.error) toast(r.error, true); };
  $('vClose').onclick = closeVote;
  $('vExtend').onclick = () => safety('S5');
  // while a game is on the projector, the preview shows a picture of it (the game itself runs only there)
  window.vessels.onThumb((url) => { const im = $('pvthumb'); if (url) im.src = url; im.classList.toggle('hidden', !url); });
  $('cues').ondblclick = async (e) => {
    const li = e.target.closest('[data-cue]'); if (!li || !P) return;
    const id = li.dataset.cue, q = P.show.cues.find((x) => x.id === id);
    if (!confirm(`Jump to ${id} ${q.title}?`)) return;
    let r = await send({ type: 'jump', cue: id });
    if (r && r.error && /Locked/.test(r.error) && confirm(`${r.error}.\n\nJump there anyway?`)) r = await send({ type: 'jump', cue: id, force: true });
    if (r && r.error) toast(r.error, true);
  };
  $('projSel').onchange = () => { const v = $('projSel').value; send({ type: 'set-display', id: v === 'auto' ? null : v === 'none' ? 'none' : Number(v) }); };
  $('menuBtn').onclick = (e) => { e.stopPropagation(); $('menuPop').classList.toggle('hidden'); };
  document.addEventListener('click', () => $('menuPop').classList.add('hidden'));
  // ＋ Topic: add a topic any time (it stays open while you type; Esc or a click outside closes it)
  const taClose = () => $('tpAddPop').classList.add('hidden');
  $('tpAddBtn').onclick = (e) => { e.stopPropagation(); const pop = $('tpAddPop'); pop.classList.toggle('hidden'); if (!pop.classList.contains('hidden')) { renderTopicList(); $(($('taQ').value || $('taFor').value) ? 'taFor' : 'taQ').focus(); } };
  $('tpAddPop').addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', taClose);
  // the form adds a topic, or (✎ on one in the list) saves changes to it
  var taEditing = null, tlArmed = null, tlLast = null;   // (var: render() may call the list before this line runs)
  const taForm = (t) => {
    taEditing = t ? t.text : null;
    $('taQ').value = t ? t.q || '' : ''; $('taFor').value = t ? t.text : ''; $('taAg').value = t ? t.against || '' : '';
    $('taHead').innerHTML = t ? 'Edit a topic <span>saved for tonight and after a restart (the show file isn’t touched)</span>' : 'Add a topic <span>goes on the list now; this round carries on</span>';
    $('taAdd').textContent = t ? 'Save changes' : 'Add to the list';
    $('taCancel').classList.toggle('hidden', !t);
  };
  const taAdd = async () => {
    const body = { question: $('taQ').value, for: $('taFor').value, against: $('taAg').value };
    const r = await send(taEditing ? Object.assign({ type: 'edit-topic', text: taEditing }, body) : Object.assign({ type: 'add-topic' }, body));
    if (r && r.ok) { taForm(null); $('taQ').focus(); }
  };
  $('taCancel').onclick = () => { taForm(null); $('taQ').focus(); };
  // tonight's topics: search, ✎ to edit, ✕ twice to remove (the one in play this round can't be changed)
  function renderTopicList(p) {
    if (p) tlLast = p;
    const pop = $('tpAddPop'); if (!tlLast || pop.classList.contains('hidden')) return;
    const V = tlLast.view && tlLast.view.debate, d = tlLast.state && tlLast.state.debate; if (!V) return;
    const live = d && ['drawn', 'topic', 'toss', 'sides', 'prep', 'speech', 'cheer'].includes(d.phase) ? d.topic : null;
    const q = $('tlQ').value.trim().toLowerCase();
    const rows = V.topics.filter((t) => !q || [t.text, t.q, t.against].some((x) => x && x.toLowerCase().includes(q)));
    $('tlN').textContent = q ? `${rows.length} of ${V.topics.length}` : String(V.topics.length);
    $('tlRows').innerHTML = rows.map((t) => { const lock = t.text === live, ed = t.text === taEditing;
      return `<div class="tlrow${t.used ? ' used' : ''}${ed ? ' ed' : ''}"><span title="${esc(t.text)}">${t.bank ? `<i>${esc(t.bank)}</i>` : ''}${esc(t.q || t.text)}</span>`
        + (lock ? '<em>in play</em>' : `<button data-tledit="${esc(t.text)}" title="Edit">✎</button><button class="tldel${tlArmed === t.text ? ' armed' : ''}" data-tldel="${esc(t.text)}" title="Remove">${tlArmed === t.text ? 'Remove?' : '✕'}</button>`) + '</div>'; }).join('')
      || '<div class="tlnone">No topics match</div>';
  }
  $('tlQ').addEventListener('input', () => { tlArmed = null; renderTopicList(); });
  $('tlRows').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b || !tlLast) return;
    const V = tlLast.view && tlLast.view.debate;
    if (b.dataset.tledit) { const t = V && V.topics.find((x) => x.text === b.dataset.tledit); if (t) { tlArmed = null; taForm(t); renderTopicList(); $('taFor').focus(); } return; }
    if (b.dataset.tldel) {
      if (tlArmed !== b.dataset.tldel) { tlArmed = b.dataset.tldel; renderTopicList(); return; }   // the first click asks
      tlArmed = null; if (taEditing === b.dataset.tldel) taForm(null);
      await send({ type: 'remove-topic', text: b.dataset.tldel });
    }
  });
  $('taAdd').onclick = taAdd;
  $('taCopy').onclick = () => { const a = $('taAg'); a.value = $('taFor').value; a.focus(); a.setSelectionRange(a.value.length, a.value.length); };   // then change a word
  $('tpAddPop').addEventListener('keydown', (e) => { if (e.key === 'Enter' && ['taQ', 'taFor', 'taAg'].includes(e.target.id)) { e.preventDefault(); taAdd(); } else if (e.key === 'Escape') { e.preventDefault(); if (taEditing) taForm(null); else taClose(); } e.stopPropagation(); });
  $('mOpen').onclick = () => send({ type: 'open-show' });
  $('openBtn').onclick = () => send({ type: 'open-show' });
  $('mReload').onclick = async () => { const r = await send({ type: 'reload-show' }); toast(r && r.ok ? 'Show file reloaded' : (r && r.error) || 'Couldn’t reload', !(r && r.ok)); };
  $('mReset').onclick = () => send({ type: 'reset-show' });

  // the debate card
  const debate = async (cmd) => { const r = await send(Object.assign({ type: 'debate' }, cmd)); if (r && r.error) toast(r.error, true); };
  $('dbStep').onclick = () => go();
  $('dbActs').onclick = (e) => { const b = e.target.closest('[data-op]'); if (b) debate({ op: b.dataset.op, side: b.dataset.side }); };
  $('dbTopics').onclick = (e) => { const b = e.target.closest('[data-topic]'); if (b) debate({ op: 'topic', text: b.dataset.topic }); };
  $('dbPool').onclick = (e) => { const b = e.target.closest('[data-name]'); if (b) debate({ op: 'pool', name: b.dataset.name }); };
  document.querySelector('#dbCard .dball').onclick = (e) => { const b = e.target.closest('[data-all]'); if (b) debate({ op: 'pool-all', on: b.dataset.all === '1' }); };

  // the one-panel console
  const pickGo = async () => { const r = await send({ type: 'debate', op: 'pick', pairs: [[pk[0], pk[1]], [pk[2], pk[3]]] }); if (r && r.error) toast(r.error, true); else { pk = null; soloOpen = null; if (P) renderSolo(P); } };
  const pickArmed = () => !!(P && isSolo(P.show) && pk && pk.some(Boolean) && P.state.debate && P.state.debate.phase === 'ready' && $('sGo').dataset.pick);
  $('sGo').onclick = () => { if ($('sGo').dataset.clear) send({ type: 'clear' }); else if ($('sGo').dataset.pick) pickGo(); else go(); };
  $('solo').addEventListener('change', (e) => {
    if (!e.target.classList.contains('pkseat')) return;
    pk = (pk || ['', '', '', '']).slice(); pk[+e.target.dataset.seat] = e.target.value; e.target.blur();
    if (P) renderSolo(P);
  });
  $('solo').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.id === 'sGo') return;
    if (b.dataset.fold) {
      soloOpen = soloOpen === b.dataset.fold ? null : b.dataset.fold;
      if (soloOpen === 'pick' && P && P.state.debate.pairs) pk = [].concat(...P.state.debate.pairs);   // start from the four up now
      if (P) renderSolo(P); return;
    }
    if (b.dataset.op) { if (b.dataset.op === 'final' || b.dataset.op === 'next-round') soloOpen = null; debate({ op: b.dataset.op, side: b.dataset.side }); return; }
    if (b.dataset.topic) { debate({ op: 'topic', text: b.dataset.topic }); return; }
    if (b.dataset.copy) { ct.against = ct.for; const a = $('ctAg'); a.value = ct.for; a.focus(); a.setSelectionRange(a.value.length, a.value.length); return; }
    if (b.dataset.custom) { useCustom(); return; }
    if (b.dataset.name) { debate({ op: 'pool', name: b.dataset.name }); return; }
    if (b.dataset.nmadd) { addNames(); return; }
    if (b.dataset.pkclear) { pk = null; if (P) renderSolo(P); return; }
    if (b.dataset.pkuse) { if (!pk || !pk.some(Boolean)) { toast('Choose at least one name (or use Redraw at random)', true); return; } pickGo(); return; }
    if (b.dataset.del) { send({ type: 'debaters', op: 'remove', name: b.dataset.del }); return; }
    if (b.dataset.nmclear) { if (confirm('Clear the whole list of debaters? You can type them in again.')) send({ type: 'debaters', op: 'clear' }); return; }
    if (b.dataset.all) { debate({ op: 'pool-all', on: b.dataset.all === '1' }); return; }
    if (b.dataset.sting) { music('sting', +b.dataset.sting); return; }
    if (b.dataset.s) { safety(b.dataset.s); return; }
  });
  const addNames = async () => {
    if (!nmTyped.trim()) { toast('Type a name first', true); return; }
    const r = await send({ type: 'debaters', op: 'add', names: nmTyped });
    if (r && r.ok) { nmTyped = ''; if ($('nmIn')) { $('nmIn').value = ''; $('nmIn').focus(); } }
  };
  // the strip along the top: any screen of the night, any step of the round it has got to
  const jumpTo = async (id, step) => {
    if (!P) return;
    const st = P.state, cur = st.started ? P.show.cues[st.i] : null;
    if (id && (!cur || cur.id !== id)) {
      let r = await send({ type: 'jump', cue: id });
      if (r && r.error && /Locked/.test(r.error) && confirm(`${r.error}.\n\nGo there anyway?`)) r = await send({ type: 'jump', cue: id, force: true });
      if (r && r.error) { toast(r.error, true); return; }
    }
    if (step == null) return;
    const d = P.state.debate;
    if (+step === 0 && d.pairs && !confirm(`Back to the draw? ${[].concat(...d.pairs).join(', ')} go back in the pool and the next draw picks four again.`)) return;
    debate({ op: 'goto', step: +step });
  };
  $('sProg').addEventListener('click', (e) => {
    const li = e.target.closest('[data-jump],[data-goto]'); if (!li) return;
    const grp = li.closest('[data-jump]');
    if (li.classList.contains('off')) {   // a step the round hasn't reached: the debates themselves, or why not
      if (grp && !grp.classList.contains('at')) jumpTo(grp.dataset.jump);
      else toast(li.title === 'Not there yet' ? `${li.textContent}: the round hasn’t got there yet` : li.title, true);
      return;
    }
    jumpTo(grp && grp.dataset.jump, li.dataset.goto);
  });
  const useCustom = () => { if (!ct.for.trim()) { toast('Type what the For side says first', true); $('ctFor').focus(); return; } debate({ op: 'custom', question: ct.q, for: ct.for, against: ct.against }); };
  $('solo').addEventListener('input', (e) => { if (e.target.id === 'tpSearch') { tq = e.target.value; filterTopics(); } if (e.target.id === 'nmIn') nmTyped = e.target.value; if (e.target.id === 'ctQ') ct.q = e.target.value; if (e.target.id === 'ctFor') ct.for = e.target.value; if (e.target.id === 'ctAg') ct.against = e.target.value; });
  $('solo').addEventListener('keydown', (e) => {
    if (e.target.id === 'tpSearch' && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); tq = ''; e.target.value = ''; filterTopics(); return; }
    if (e.target.id === 'tpSearch' && e.key === 'Enter') {   // Enter picks the first match
      e.preventDefault(); const b = $('sBody').querySelector('.stopics button[data-topic]:not(.hidden)'); if (b) debate({ op: 'topic', text: b.dataset.topic }); return;
    }
    if (e.key !== 'Enter') return;
    if (e.target.id === 'nmIn') { e.preventDefault(); addNames(); }
    else if (e.target.id === 'ctQ') { e.preventDefault(); $('ctFor').focus(); }
    else if (e.target.id === 'ctFor') { e.preventDefault(); $('ctAg').focus(); }
    else if (e.target.id === 'ctAg') { e.preventDefault(); e.target.blur(); useCustom(); }
  });
  $('sFade').onclick = () => music('fade');
  $('sDn').onclick = () => music('vol', -1);
  $('sUp').onclick = () => music('vol', 1);
  $('sDeck').onclick = () => $('deckSheet').classList.remove('hidden');

  // the music card
  const music = async (op, n) => { const r = await send({ type: 'music', op, n }); if (r && r.error) toast(r.error, true); };
  $('mTracks').onclick = (e) => { const b = e.target.closest('[data-track]'); if (b) music('play', +b.dataset.track); };
  $('mStings').onclick = (e) => { const b = e.target.closest('[data-sting]'); if (b) music('sting', +b.dataset.sting); };
  $('mFade').onclick = () => music('fade');
  $('mDuck').onclick = () => music('duck');
  $('mDn').onclick = () => music('vol', -1);
  $('mUp').onclick = () => music('vol', 1);
  // the Stream Deck and sound sheet: test mode goes off when it closes
  const sheetOpen = () => !$('deckSheet').classList.contains('hidden');
  const closeSheet = () => { $('deckSheet').classList.add('hidden'); if (P && P.deck && P.deck.test) send({ type: 'deck-test', on: false }); };
  $('mDeckBtn').onclick = () => $('deckSheet').classList.remove('hidden');
  $('deckClose').onclick = closeSheet;
  $('deckSheet').onclick = (e) => { if (e.target === $('deckSheet')) closeSheet(); };
  $('dTest').onclick = () => music('test');
  $('dTestMode').onchange = () => send({ type: 'deck-test', on: $('dTestMode').checked });
  document.querySelector('#deckSheet .decks').onclick = async (e) => {
    const b = e.target.closest('.dk[data-id]'); if (!b) return;
    const r = await send({ type: 'deck-press', id: b.dataset.id });
    if (r && r.error) toast(r.error, true);
  };

  // a clicked button or the projector menu keeps the keyboard otherwise, and Space would press it instead of GO
  document.addEventListener('click', (e) => { if (e.target.closest('button')) e.target.closest('button').blur(); }, true);
  $('projSel').addEventListener('change', () => $('projSel').blur());

  addEventListener('keydown', (e) => {
    // the setup sheet: Esc closes it, and the show's keys wait (the Stream Deck's keys still work)
    if (sheetOpen()) { if (e.key === 'Escape') closeSheet(); return; }
    if (e.target.closest && e.target.closest('input, textarea')) return;
    if (e.target.tagName === 'SELECT' && e.code !== 'Space' && e.key !== 'Escape') return;
    if (e.target.tagName === 'SELECT') e.target.blur();
    if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
    if (e.code === 'Space') { e.preventDefault(); go(e.shiftKey); return; }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && P && P.state && P.state.debate && P.state.debate.phase === 'cheer') {
      e.preventDefault(); debate({ op: 'highlight', side: e.key === 'ArrowLeft' ? 'for' : 'against' }); return;
    }
    if (e.key === 'Escape') {
      if (picker) { picker = null; renderPicker(); return; }
      if (P && P.replay) { dir({ type: 'replay-live' }); return; }
      send({ type: 'clear' }).then((r) => r && r.error && status(r.error)); return;
    }
    if (/^[1-6]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); safety('S' + e.key); return; }
    if (e.key === 'Backspace' && e.shiftKey) { e.preventDefault(); if (inGame()) dir({ type: 'replay-back' }); else send({ type: 'back' }); return; }
    if ((e.key === 'a' || e.key === 'A') && P && P.live && P.live.online) { dir({ type: 'director-mode', mode: P.live.director && P.live.director.mode === 'auto' ? 'manual' : 'auto' }); return; }
    if ((e.key === 'h' || e.key === 'H') && P && P.live && P.live.online) { dir({ type: 'director-hold' }); return; }
    if ((e.key === 'q' || e.key === 'Q') && P && P.show) { send({ type: 'qr' }); return; }
    if ((e.key === 'v' || e.key === 'V') && P && P.show) { closeVote(); return; }
    if ((e.key === 'r' || e.key === 'R') && P && P.view && P.view.branch) { send({ type: 'arm', way: 'loop' }); return; }
    if ((e.key === 'e' || e.key === 'E') && P && P.view && P.view.branch) { send({ type: 'arm', way: 'exit' }); return; }
  });

  window.vessels.onState(render);
})();
