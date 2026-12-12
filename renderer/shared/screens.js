// Vessels Events: what the audience sees. One function draws the projector's 1920x1080 stage from the show state;
// the audience display window calls it full screen, and the operator console calls it again into a small live
// preview, so the operator always sees exactly what the room sees.
//
// Two looks, as in production: Vessels (Direction 2B, purple) for the night, and Lesser Evil's own red, white and blue
// for its cues (the 300s, or any cue with screen.theme "lesser-evil"). The safety cards follow whichever is on.
//
// Screens per cue type (title, card, check-in, votes, game, intermission, MVP, download) and the safety layer (S1 hold
// loop, S2 technical difficulties, S3 be right back, S4 reconnecting banner). Phase 2: a "game" cue uncovers the game
// TV running underneath (renderer/display); the card drawn here only shows while it loads, or offline. Votes are live
// (p.live.vote): the faces, how many have voted (never who's ahead: a lead snowballs), the countdown, and the result
// at the shared reveal time. Lesser Evil opens its own ballots, which take over the projector while they're open.
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clock = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
  const fill = (text, v) => String(text || '').replace(/\{round\}/g, v.round || 1).replace(/\{game\}/g, v.game || 1);

  const ASSET = (document.currentScript && document.currentScript.src || '').replace(/shared\/screens\.js.*$/, 'assets/');
  // the VESSELS wordmark (production art, Cinzel if it's missing) and the Lesser Evil logo
  const wordmark = (h) => `<div class="wordmark" style="height:${h}px"><img src="${ASSET}vessels-wordmark.png" alt="VESSELS"
      onerror="this.outerHTML='&lt;span class=&quot;wm-text&quot; style=&quot;font-size:${Math.round(h * 0.72)}px&quot;&gt;VESSELS&lt;/span&gt;'"></div>`;
  // a show can wear Lesser Evil in green and purple instead of red and blue (show.palette "green-purple": the debate
  // night, Josh 2026-12-11): the stage gets .gp (screens.css) and the logo its green and purple copy
  let GP = false;
  const leLogo = (h) => `<div class="lelogo" style="height:${h}px"><img src="${ASSET}lesser_evil_logo${GP ? '_gp' : ''}.svg" alt="Lesser Evil"></div>`;
  const brand = (le, h) => (le ? leLogo(Math.round(h * 0.9)) : wordmark(h));
  const coin = (p, size) => `<div class="coin" style="width:${size}px;height:${size}px">${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="">`
      : `<span class="ini" style="font-size:${Math.round(size * 0.42)}px">${esc((p.name || '?').charAt(0).toUpperCase())}</span>`}</div>`;
  // Lesser Evil's frame: the flag stripe top and bottom, the LIVE badge (lesser-evil-tv.html)
  const leFrame = '<div class="le-stripe top"></div><div class="le-stripe bot"></div><div class="le-live"><i></i>LIVE</div>';
  const isLE = (cue) => !!cue && ((cue.screen && cue.screen.theme) ? cue.screen.theme === 'lesser-evil' : String(cue.id).charAt(0) === '3');
  const scr = (cls, le, inner) => `<div class="scr ${cls}${le ? ' le' : ''}">${le ? leFrame : ''}${inner}</div>`;

  // VOTE NOW (Josh, 2026-11-23). Phones sleep between votes and a web page can't wake one, so for the first
  // VOTE_CUE_MS of every vote the room is told outright: the heading cross-fades from the question to a pulsing
  // VOTE NOW and the line above it reads "Unlock your phone", then both fade back. The two texts share one grid cell
  // (.swap), so nothing on the screen moves or gets covered. render() draws the cue already on or off; tick() turns
  // it off on time (the screen isn't redrawn when the cue ends).
  const VOTE_CUE_MS = 6000;
  const voteCue = (opensAt, now) => !!opensAt && now >= opensAt - 1000 && now - opensAt < VOTE_CUE_MS;
  const swap = (tag, cls, q, vn, lv, now) => `<${tag} class="${cls} swap${voteCue(lv.opensAt, now) ? ' cue' : ''}" data-vote-open="${+lv.opensAt || 0}">`
    + `<span class="q">${q}</span><span class="vn">${vn}</span></${tag}>`;

  // The hold loop: the night's menu loop video if the show file has one, else drifting smoke behind the wordmark.
  // In Lesser Evil it's the navy stage with the logo breathing instead.
  const loop = (show, line, le) => le
    ? scr('loop', true, `<div class="loopmark">${leLogo(150)}${line ? `<div class="tagline">${esc(line)}</div>` : ''}</div>`)
    : `<div class="scr loop">${show && show.media && show.media.menuLoop
      ? `<video class="bgvid" src="${esc(show.media.menuLoop)}" autoplay muted loop playsinline></video>`
      : '<div class="smoke s1"></div><div class="smoke s2"></div><div class="smoke s3"></div>'}
      <div class="loopmark">${wordmark(230)}${line ? `<div class="tagline">${esc(line)}</div>` : ''}</div></div>`;

  // A live vote. Before it closes: the faces, how many have voted and the clock. Closed: "the votes are in" until
  // the shared reveal time, then the bars and the winner (or the tie). No live vote (offline): the faces of the cast.
  const vleft = (lv, now) => (lv && lv.state === 'open' && lv.closesAt ? lv.closesAt - now : null);
  function voteHTML(p, lv, o) {
    const show = p.show, cast = show.cast || [];
    const cands = lv ? lv.candidates : cast.slice(0, 3).map((c) => c.id);
    const label = (id) => (lv && lv.labels && lv.labels[id] != null ? lv.labels[id] : null);
    const kick = (t) => (t ? `<div class="kick">${esc(t)}</div>` : '');
    const revealed = !!(lv && lv.state === 'closed' && lv.result && (!lv.revealAt || p.now >= lv.revealAt));
    const r = (lv && lv.result) || {}, counts = r.counts || {}, total = r.total || 0;
    const sides = cands.some((id) => label(id) != null && !cast.find((c) => c.id === id));
    const face = (id) => {
      const c = cast.find((x) => x.id === id), n = counts[id] || 0, pct = total ? Math.round((n / total) * 100) : 0;
      const win = revealed && !r.tied && r.winner === id, lose = revealed && r.winner && !r.tied && r.winner !== id;
      const bar = revealed ? `<div class="bar"><i style="width:${pct}%"></i></div><div class="pct">${pct}%</div>` : '';
      const cls = 'face' + (c ? '' : ' side') + (win ? ' win' : '') + (lose ? ' lose' : '');
      if (!c) return `<div class="${cls}"><div class="nm">${esc(label(id) || id)}</div>${bar}</div>`;
      return `<div class="${cls}">${coin(c, cands.length > 4 ? 120 : 170)}<div class="nm">${esc(label(id) || c.name)}</div>${bar}</div>`;
    };
    const open = !lv || lv.state === 'open';
    const kickTxt = open ? (o.kicker || (o.practice ? 'Practice vote · it doesn’t count' : o.le ? 'Lesser Evil · the audience decides' : 'The audience decides'))
      : revealed ? (r.tied ? 'Too close to call' : total ? 'The audience has spoken' : 'Voting closed') : 'Voting closed';
    const head = !open && !revealed ? 'The votes are in' : revealed && r.tied ? 'It’s a tie' : revealed && !total ? 'No votes' : (lv && lv.prompt) || o.title;
    const left = vleft(lv, p.now), n = lv ? (open ? lv.total || 0 : total) : 0;
    const count = lv ? `<div class="vcount"><b>${n}</b> ${n === 1 ? 'vote' : 'votes'}${open ? ' in' : ''}</div>` : '';
    const clockEl = left != null ? `<div class="timer" data-vote-end="${lv.closesAt}">${clock(left)}</div>` : (lv ? '' : o.timer);
    const qr = show.audience && show.audience.qr && open
      ? `<div class="bigqr"><div class="tile">${show.audience.qr}</div><div class="cap">Scan to vote</div><div class="url">${esc(shortUrl(show.audience.url))}</div></div>` : '';
    // an open live vote gets the VOTE NOW cue; anything else draws exactly as before
    const cued = !!(lv && open && lv.opensAt);
    const kickEl = cued ? swap('div', 'kick', esc(kickTxt), 'Unlock your phone', lv, p.now) : kick(kickTxt);
    const headEl = cued ? swap('h2', 'vhead', esc(head), 'Vote now', lv, p.now) : `<h2>${esc(head)}</h2>`;
    return scr('vote' + (sides ? ' sides' : ''), o.le, `${kickEl}${headEl}${o.sub && open ? `<div class="sub">${esc(o.sub)}</div>` : ''}
      <div class="voterow"><div class="faces n${Math.min(cands.length, 6)}">${cands.map(face).join('')}</div>${qr}</div>
      ${count}${clockEl}`);
  }
  // Lesser Evil's own ballots (mirrored to /vote): the game's ballot screen stays up (each candidate's position, its
  // clock, its audience count) and the vote panel sits beside it, until the shared reveal time
  const gameVote = (p) => { const lv = p.live && p.live.vote; return lv && lv.auto && lv.game === 'le' && (lv.state !== 'closed' || (lv.revealAt && p.now < lv.revealAt)) ? lv : null; };
  // Core Vessels' audience vote (from the Director) covers its game until the reveal: the game's own vote screen is
  // the room's checklist, which can't show an audience choosing between suspects. The verdict after it is the game's.
  const cvVote = (p) => { const lv = p.live && p.live.vote; return lv && lv.auto && lv.game === 'cv' && (lv.state !== 'closed' || (lv.revealAt && p.now < lv.revealAt)) ? lv : null; };

  // LESSER EVIL'S DEBATE NIGHT (Josh, 2026-12-11; the rounds are src/debate.js). Two pairs, a topic, a coin, For in
  // green on the left and Against in purple on the right (always), four timed speeches, the room cheers, the
  // operator crowns a side. Final results: every round's topic, its winners and the side they won on.
  const TOSS_MS = 5200;   // = Debate.TOSS_MS: the toss (the light chase; the old coin lands at 3.2 s)
  const SIDE = { for: { cls: 'green', word: 'For' }, against: { cls: 'purple', word: 'Against' } };
  const PART = ['Opening', 'Opening', 'Closing', 'Closing'];
  const both = (ns) => (ns || []).map(esc).join(' <i>&amp;</i> ');
  const dpair = (ns) => `<div class="dpair">${(ns || []).map((n) => `<b>${esc(n)}</b>`).join('<i>&amp;</i>')}</div>`;
  function debateHTML(p, cue, le) {
    const d = (p.state && p.state.debate) || { phase: 'ready', round: 0 }, sc = cue.screen || {};
    const kick = (t) => `<div class="kick">${esc(t)}</div>`;
    const R = `Round ${d.round}`;
    const topic = (cls) => (d.topic ? `<div class="dtopic${cls ? ' ' + cls : ''}">${esc(d.topic)}</div>` : '');
    const pairs = (cls) => `<div class="dpairs${cls ? ' ' + cls : ''}">${dpair(d.pairs[0])}<div class="dvs">vs</div>${dpair(d.pairs[1])}</div>`;
    switch (d.phase) {
      case 'drawn': return scr('debate drawn', le, `${kick(R)}<h2>The debaters</h2>${pairs()}`);
      case 'topic': return scr('debate topic', le, `${kick(R + ' · the topic')}${topic('big')}${pairs('small')}`);
      case 'toss': {
        // a negative delay picks the flight up where it is (a redraw mid-air); after it, the coin rests on its face
        const t = Math.max(0, p.now - d.toss.at), w = d.toss.winner;
        return scr('debate toss', le, `${kick(R + ' · the coin toss')}${topic('top')}
          <div class="dcoinbox" style="animation-delay:-${t}ms"><div class="dcoin" style="--end:${1800 + (w ? 180 : 0)}deg;animation-delay:-${t}ms">
            <div class="dface f0">${dpair(d.pairs[0])}</div><div class="dface f1">${dpair(d.pairs[1])}</div></div></div>
          <div class="dcall" style="animation-delay:${Math.max(0, TOSS_MS - t)}ms"><b>${both(d.pairs[w])}</b> win the toss<span>For or against?</span></div>`);
      }
      case 'sides': case 'prep': case 'speech': case 'cheer': case 'won': {
        const sp = d.phase === 'speech' && d.speech, live = sp ? (sp.n % 2 ? 'against' : 'for') : null;
        const side = (k) => {
          const names = d.pairs[d.sides[k]], s = SIDE[k];
          const cls = ['dside', s.cls, live === k ? 'live' : live ? 'dim' : '', d.phase === 'won' ? (d.winner === k ? 'win' : 'dim') : ''].filter(Boolean).join(' ');
          const clock = live === k ? `<div class="dpart">${PART[sp.n]}</div><div class="dclock"${sp.start ? ` data-debate-end="${sp.start + sp.secs * 1000}"` : ''}>${sp.start ? clockOf(sp.start + sp.secs * 1000 - p.now) : 'Get ready'}</div>` : '';
          const badge = d.phase === 'won' && d.winner === k ? '<div class="dwin">Winner</div>' : '';
          return `<div class="${cls}">${badge}<div class="dlab">${s.word}</div><div class="dnames">${names.map((n) => `<b>${esc(n)}</b>`).join('')}</div>${clock}</div>`;
        };
        const foot = d.phase === 'cheer' ? '<div class="dask">Who made the more compelling argument?<span>Make some noise</span></div>'
          : d.phase === 'won' ? `<div class="dresult ${SIDE[d.winner].cls}"><b>${both(d.pairs[d.sides[d.winner]])}</b> win the round</div>`
          : d.phase === 'sides' ? '<div class="dnote">For speaks first</div>'
          : d.phase === 'prep' ? (() => { const pr = d.prep, w = prepWords(p.show, pr.part), e = pr.start + pr.secs * 1000;
            return `<div class="dask">Both teams have ${w.time} to prepare their ${w.part} argument${pr.start ? `<span data-debate-end="${e}">${clockOf(e - p.now)}</span>` : '<span>Get ready</span>'}</div>`; })() : '';
        return scr('debate board ' + d.phase, le, `${kick(R)}${topic('top')}<div class="dboard">${side('for')}${side('against')}</div>${foot}`);
      }
      case 'final': {
        const h = d.history || [];
        const rows = h.map((x) => { const s = SIDE[x.winner]; return `<li><span class="dr-n">${x.round}</span><span class="dr-t">${esc(x.topic)}</span>`
          + `<span class="dr-w ${s.cls}">${both(x[x.winner])}</span><span class="dr-s ${s.cls}">${s.word}</span></li>`; }).join('');
        return scr('debate final', le, `${kick(sc.kicker || 'Lesser Evil')}<h2>${esc(sc.recapTitle || 'Tonight’s winners')}</h2>
          ${h.length ? `<ol class="drecap${h.length > 7 ? ' tight' : ''}${h.length > 10 ? ' two' : ''}">${rows}</ol>` : '<div class="sub">No rounds decided tonight</div>'}`);
      }
      default:   // before the first draw, and between rounds before the next one
        return scr('debate ready', le, `${le ? leLogo(170) : ''}${kick(d.round ? `Round ${d.round + 1}` : (sc.kicker || 'Lesser Evil'))}
          <h2>${esc(d.round ? 'Who’s up next?' : (sc.title != null ? sc.title : cue.title))}</h2>${sc.subtitle && !d.round ? `<div class="sub">${esc(sc.subtitle)}</div>` : ''}`);
    }
  }
  const clockOf = (ms) => (ms > 0 ? clock(ms) : 'TIME’S UP!');

  // ---------------------------------------------------------------------------------------------
  // LESSER EVIL IN GREEN AND PURPLE: Claude Design's projector screens (2026-12-12; the styles are
  // renderer/shared/le-debate.css, all under .led). Every Lesser Evil screen of a show with palette "green-purple"
  // (the debate night) is drawn here, the safety cards too. The light chase replaces the coin; on a speech the topic
  // reads the speaker's way ("should" for For, "should not" for Against) and the whole screen takes their colour.
  const LED_LOGO = (size) => `<img class="logo-img${size ? ' logo--' + size : ''}" src="${ASSET}lesser-evil-logo-anim.svg" alt="Lesser Evil">`;
  const led = (cls, anim, inner) => `<div class="led"><main class="screen screen--${cls} anim-in ${anim}"><div class="edge edge--top"></div><div class="edge edge--bottom"></div>${inner}</main></div>`;
  const ledStage = (cls, inner) => led(cls, 'anim-stage', `<div class="stage">${inner}</div>`);
  // first and last names stacked, so a full name fits its box: "Ava Stone" → AVA over STONE (one word stays one line)
  const lines = (x) => { const w = String(x || '').trim().split(/\s+/); return w.length > 1 ? [w[0], w.slice(1).join(' ')] : w; };
  const nm = (x) => { const l = lines(x); return l.length > 1 ? `<div class="nm2">${l.map((t) => `<div>${esc(t)}</div>`).join('')}</div>` : esc(x); };
  // too long for the box: a one-word name past n letters; a stacked name is drawn smaller, so it has room for more
  const longer = (ns, n) => (ns || []).some((x) => { const l = lines(x); return l.some((t) => t.length > (l.length > 1 ? Math.round(n * 1.6) : n)); });
  const ledPair = (ns) => `<span class="pair">${(ns || []).map(esc).join(' <span class="amp">&amp;</span> ')}</span>`;
  // a card's words: "for" green, "against" purple, "Lesser Evil" gold; a blank line in the show file is a break
  const ledWords = (t) => esc(t).replace(/\b(for)\b/gi, '<span class="w-for">$1</span>').replace(/\b(against)\b/gi, '<span class="w-against">$1</span>')
    .replace(/\b(Lesser Evil)\b/g, '<span style="color: var(--gold)">$1</span>').replace(/\n/g, '<br>');
  const BADGE = '<div class="badge"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.6l2.8 6 6.5.7-4.9 4.4 1.4 6.4L12 16.8 6.2 20.1l1.4-6.4L2.7 9.3l6.5-.7z"></path></svg><span>Winner</span><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.6l2.8 6 6.5.7-4.9 4.4 1.4 6.4L12 16.8 6.2 20.1l1.4-6.4L2.7 9.3l6.5-.7z"></path></svg></div>';
  // The topic as one side says it, with the words that are that side's own lit in its colour: "should" (For) and
  // "should not" (Against). Where one wording only adds words, the word before them lights on both sides.
  function ledStance(mine, other, side) {
    if (!other || mine === other) return esc(mine);
    const a = mine.split(/\s+/), b = other.split(/\s+/), same = (x, y) => x.toLowerCase() === y.toLowerCase();
    let i = 0; while (i < a.length && i < b.length && same(a[i], b[i])) i++;
    let j = 0; while (j < Math.min(a.length, b.length) - i && same(a[a.length - 1 - j], b[b.length - 1 - j])) j++;
    let s = i, e = a.length - j;
    if ((s >= e || i >= b.length - j) && s > 0) s--;
    if (s >= e) return esc(mine);
    // Against: only the "not" is purple ("are NOT", "does NOT belong" → NOT), when the difference has one
    if (side === 'against') { const k = a.slice(s, e).findIndex((w) => /^(not|never|n[o']t)$|n't$/i.test(w.replace(/[^\w']/g, ''))); if (k >= 0) { s += k; e = s + 1; } }
    return [a.slice(0, s).join(' '), `<span class="stance stance--${side}">${esc(a.slice(s, e).join(' '))}</span>`, a.slice(e).join(' ')]
      .map((x, k) => (k === 1 ? x : esc(x))).filter(Boolean).join(' ');
  }
  const ledHead = (html, top) => `<header class="round-head"${top ? ` style="top: ${top}px; position: absolute"` : ''}><p class="topic">${html}</p></header>`;
  const faceoff = (pairs, extra, rv) => `<div class="faceoff${extra ? ' chase' : ''}">${pairs.map((ns, k) =>
    `<div class="faceoff__pair faceoff__pair--${k ? 'b' : 'a'}${longer(ns, 7) ? ' faceoff__pair--long' : ''}${extra ? ' ' + extra[k] : ''}"${extra && extra.style ? ` style="${extra.style}"` : ''}>`
    + ns.map((n, j) => `<div class="faceoff__box"${rv ? ` data-rv="${k ? 3 + j : j}"` : ''}><div class="faceoff__name">${nm(n)}</div></div>`).join('') + '</div>').join('')}<div class="faceoff__vs faceoff__vs--plain"${rv ? ' data-rv="2"' : ''}><span>VS</span></div></div>`;
  const sidesCol = (k, ns, meter, pos) => `<div class="sides__col sides__col--${k}${longer(ns, 7) ? ' sides__col--long' : ''}"><div class="sides__label">${k === 'for' ? 'For' : 'Against'}</div>${pos ? `<div class="sides__pos"><span>${pos}</span></div>` : ''}`
    + ns.map((n) => `<div class="sides__box"><div class="sides__name">${nm(n)}</div></div>`).join('') + (meter ? `<div class="meter">${'<i></i>'.repeat(14)}</div>` : '') + '</div>';

  const prepWords = (show, part) => { const t = (show && show.debate && show.debate.times && show.debate.times.prep) || 60;
    return { time: t % 60 ? t + ' seconds' : (t / 60) + (t === 60 ? ' minute' : ' minutes'), part: part === 'closer' ? 'closing' : 'opening' }; };
  function ledDebate(p, cue) {
    const d = (p.state && p.state.debate) || { phase: 'ready', round: 0 }, sc = cue.screen || {}, V = (p.view && p.view.debate) || {};
    const Q = esc(d.question || d.topic || '');   // the headline: the question, or (no question) the For position
    const side = (k) => d.pairs[d.sides[k]];
    switch (d.phase) {
      case 'drawn': return led('the-debaters', 'anim-reveal', `<header class="round-head drawn-round"><div class="kicker">Round ${d.round}</div></header>` + faceoff(d.pairs, null, true));   // the round is up first, then the names one by one
      case 'topic': return led('the-topic', 'anim-topic', `<div class="stage"><div class="gap-m"></div>
        <p class="motion">${d.question ? Q : `<span class="motion__q">“</span>${Q}<span class="motion__q">”</span>`}</p><div class="gap-l"></div>
        <div class="tvs">${d.pairs.map((ns, k) => `${k ? '<div class="tvs__vs">VS</div>' : ''}<div class="tvs__pair${longer(ns, 7) ? ' tvs__pair--long' : ''}">${ns.map((n) => `<div class="tvs__box"><div class="tvs__name">${nm(n)}</div></div>`).join('')}</div>`).join('')}</div></div>`);
      case 'toss': {
        const w = d.toss.winner, landed = V.tossLanded || p.now - d.toss.at >= TOSS_MS - 200;
        if (!landed) {   // the chase lands on --second: the winners. A redraw mid-chase picks it up where it is
          const roles = w ? ['chase__pair--first', 'chase__pair--second'] : ['chase__pair--second', 'chase__pair--first'];
          roles.style = `animation-delay:-${Math.max(0, p.now - d.toss.at)}ms`;
          return led('light-chase', 'anim-chase', ledHead(Q) + faceoff(d.pairs, roles) + '<div class="footline"><div class="footline__shout">Who picks the side?</div></div>');
        }
        // landed: only the winners, centre stage, while they call For or Against
        const ws = d.pairs[w];
        return led('chase-result', 'anim-chosen', ledHead(Q) + `<div class="faceoff chase"><div class="tosswon"><div class="faceoff__pair faceoff__pair--solo chase__pair is-won${longer(ws, 7) ? ' faceoff__pair--long' : ''}">`
          + ws.map((n) => `<div class="faceoff__box"><div class="faceoff__name">${nm(n)}</div></div>`).join('') + '</div><div class="verdict verdict--gold"><em>win the toss</em></div></div></div>'   // "win the toss" just under the names
          + `<div class="footline"><div class="footline__shout"><span class="tw tw--for">For</span> or <span class="tw tw--against">Against?</span></div></div>`);
      }
      case 'sides': return led('sides-taken', 'anim-sides2', ledHead(Q, 160)
        + `<div class="sides">${sidesCol('for', side('for'), false, ledStance(d.topic, d.against, 'for'))}<div class="sides__vs">VS</div>${sidesCol('against', side('against'), false, ledStance(d.against || d.topic, d.topic, 'against'))}</div><div class="footline"></div>`);
      case 'prep': {   // both teams get ready: the countdown, in the room's colours
        const pr = d.prep, end = pr.start + pr.secs * 1000, left = pr.start ? end - p.now : pr.secs * 1000, w = prepWords(p.show, pr.part);   // not started: Get ready
        const low = left < 10000, zero = left <= 0, pct = Math.max(0, Math.min(100, (left / (pr.secs * 1000)) * 100));
        return led('prep-' + pr.part, 'anim-stage', ledHead(Q, 130) + `<section class="prep${zero ? ' is-time-up' : ''}"${pr.start ? ` data-led-end="${end}" data-led-total="${pr.secs * 1000}"` : ''}>
          <div class="prep__pill">${w.part === 'opening' ? 'Opening' : 'Closing'} arguments</div>
          <p class="prep__line">Both teams have <b>${w.time}</b> to prepare their ${w.part} argument</p>
          ${pr.start ? `<div class="clock${low ? ' is-low' : ''}${zero ? ' is-zero' : ''}">${clockOf(left)}</div>` : '<div class="clock is-ready">Get ready</div>'}
          <div class="timebar${low ? ' is-low' : ''}"><div class="timebar__fill" style="width: ${pct.toFixed(1)}%"></div></div>
          <div class="prep__teams"><span class="prep__team prep__team--for">${side('for').map((n) => `<span>${esc(n)}</span>`).join('')}</span><i>vs</i><span class="prep__team prep__team--against">${side('against').map((n) => `<span>${esc(n)}</span>`).join('')}</span></div></section>`);
      }
      case 'speech': {
        const sp = d.speech, k = sp.n % 2 ? 'against' : 'for', ns = side(k), end = sp.start + sp.secs * 1000, left = sp.start ? end - p.now : sp.secs * 1000;   // not started: full time, still
        const mine = k === 'for' ? d.topic : (d.against || d.topic), other = k === 'for' ? d.against : d.topic;
        const low = left < 10000, zero = left <= 0, pct = Math.max(0, Math.min(100, (left / (sp.secs * 1000)) * 100));
        return led(`${k}-${sp.n < 2 ? 'opening' : 'closing'}`, 'anim-light anim-timeup', ledHead(ledStance(mine, other, k), 130)
          + `<div class="versus versus--solo"><section class="side side--${k} is-lit is-speaking${zero ? ' is-time-up' : ''}"${sp.start ? ` data-led-end="${end}" data-led-total="${sp.secs * 1000}"` : ''}>
            <div class="side__names${longer(ns, 8) ? ' side__names--long' : ''}">${ns.map((n) => `<span>${nm(n)}</span>`).join('')}</div>
            <div class="side__phase" style="width: 620px; height: 93px; font-size: 42px">${sp.n < 2 ? 'OPENING' : 'CLOSING'} STATEMENT</div>
            ${sp.start ? `<div class="clock${low ? ' is-low' : ''}${zero ? ' is-zero' : ''}">${clockOf(left)}</div>` : '<div class="clock is-ready">Get ready</div>'}
            <div class="timebar${low ? ' is-low' : ''}"><div class="timebar__fill" style="width: ${pct.toFixed(1)}%"></div></div></section></div>`);
      }
      case 'cheer': return led('the-room-decides', 'anim-sides2 anim-decide', ledHead(Q, 122)
        + `<div class="sides sides--decide">${sidesCol('for', side('for'), true)}<div class="noise"><div class="noise__wave"></div><div class="noise__wave"></div><div class="noise__wave"></div><div class="noise__text">Make<br>some<br>noise</div></div>${sidesCol('against', side('against'), true)}</div>
          <div class="footline"><div class="footline__q">Who made the more compelling argument?</div></div>`);
      case 'won': {
        const sec = (k) => `<section class="side side--${k} ${d.winner === k ? 'is-lit is-winner' : 'is-dim'}">${d.winner === k ? BADGE : ''}<div class="side__label">${k === 'for' ? 'For' : 'Against'}</div>`
          + `<div class="side__names${side(k).some((n) => String(n).length > 18) ? ' side__names--long' : ''}">${side(k).map((n) => `<span>${esc(n)}</span>`).join('')}</div></section>`;   // a full name on one line, the two players stacked
        return led(`winner-${d.winner}`, 'anim-winner', ledHead(Q, 127) + `<div class="versus versus--short versus--champ">${sec(d.winner)}</div>`
          + `<div class="footline"><div class="verdict verdict--${d.winner}">${ledPair(side(d.winner))}<em>win the round</em></div></div>`);
      }
      case 'final': {
        const h = d.history || [];
        const rows = h.map((x) => `<div class="recap__row recap__row--${x.winner}"><div class="recap__num">${x.round}</div><div class="recap__topic">${esc(x.question || x.topic)}</div>`
          + `<div class="recap__pair">${(x[x.winner] || []).map(esc).join(' <span class="amp">&amp;</span> ')}</div><div class="tag tag--${x.winner}">${x.winner === 'for' ? 'For' : 'Against'}</div></div>`).join('');
        return led('final-results', 'anim-recap', `<header class="recap-head"><div class="kicker">${esc(sc.kicker || 'Lesser Evil')}</div><h1 class="title">${esc(sc.recapTitle || 'Tonight’s winners')}</h1></header>
          <div class="recap${h.length <= 5 ? ' recap--roomy' : ''}">${rows}</div>`);
      }
      default:   // before the first draw
        return ledStage('waiting-for-the-draw', `<div class="gap-m"></div><div class="gap-s"></div><h1 class="title title--lg">${esc(sc.title != null ? sc.title : cue.title)}</h1>`
          + (sc.subtitle ? `<div class="gap-m"></div><p class="sub">${ledWords(sc.subtitle)}</p>` : ''));
    }
  }
  function ledHTML(p, cue) {
    const sc = cue.screen || {}, r = { round: cue.round, game: (p.state || {}).games };
    const title = fill(sc.title != null ? sc.title : cue.title, r);
    switch (sc.type) {
      case 'menu-loop': return ledStage(String(cue.id).charAt(0) === '6' ? 'goodnight' : 'doors-open', `${LED_LOGO('xl')}${sc.tagline ? `<div class="gap-m"></div><p class="sub${String(cue.id).charAt(0) === '6' ? ' sub--lg' : ''}">${esc(sc.tagline)}</p>` : ''}`);
      case 'debate': return ledDebate(p, cue);
      case 'title': return ledStage('title', `${sc.logo ? LED_LOGO('xl') : ''}${sc.kicker ? `<div class="gap-m"></div><div class="kicker">${esc(fill(sc.kicker, r))}</div>` : ''}`
        + `${sc.logo && sc.title == null ? '' : `<div class="gap-s"></div><h1 class="title title--lg">${esc(title)}</h1>`}${sc.subtitle ? `<div class="gap-m"></div><p class="sub">${ledWords(fill(sc.subtitle, r))}</p>` : ''}`);
      case 'card': return ledStage('how-it-works', `<div class="gap-m"></div><div class="gap-s"></div><h1 class="title title--lg">${esc(title)}</h1>`
        + (sc.body ? `<div class="gap-m"></div><p class="sub">${ledWords(fill(sc.body, r))}</p>` : ''));
      default: return null;   // anything else keeps the usual Lesser Evil screen
    }
  }
  function ledSafety(id) {
    if (id === 'S1') return ledStage('hold', LED_LOGO('xl'));
    if (id === 'S2') return ledStage('technical-difficulties', `${LED_LOGO('sm')}<div class="gap-l"></div><div class="kicker">One moment</div><div class="gap-s"></div><h1 class="title">Technical difficulties</h1><div class="gap-m"></div><p class="sub">Stay in your seats. The candidates will be right back.</p>`);
    if (id === 'S3') return ledStage('be-right-back', `${LED_LOGO('sm')}<div class="gap-l"></div><div class="kicker">Hold that thought</div><div class="gap-s"></div><h1 class="title title--lg">Be right back</h1>`);
    return '';
  }
  // the speech clock between redraws: the time, the bar, gold under 10 s, TIME and the gold ring at zero
  function ledTick(stage, now) {
    stage.querySelectorAll('[data-led-end]').forEach((sec) => {
      const left = +sec.dataset.ledEnd - now, total = +sec.dataset.ledTotal || 1, low = left < 10000, zero = left <= 0;
      const c = sec.querySelector('.clock'), bar = sec.querySelector('.timebar'), fillEl = sec.querySelector('.timebar__fill'), txt = clockOf(left);
      if (c.textContent !== txt) c.textContent = txt;
      c.classList.toggle('is-low', low); c.classList.toggle('is-zero', zero); bar.classList.toggle('is-low', low); sec.classList.toggle('is-time-up', zero);
      fillEl.style.width = Math.max(0, Math.min(100, (left / total) * 100)).toFixed(1) + '%';
    });
  }

  function screenHTML(p) {
    const show = p.show, v = p.view || {}, cue = v.current, st = p.state || {};
    if (!cue) return '<div class="scr black"></div>';   // standing by: the projector stays dark until the first GO
    const cv = cvVote(p);
    if (cv) return voteHTML(p, cv, { le: false });
    const sc = cue.screen || { type: 'black' }, r = { round: cue.round, game: st.games }, le = isLE(cue);
    if (le && GP) { const h = ledHTML(p, cue); if (h) return h; }
    const kicker = fill(sc.kicker, r), title = fill(sc.title != null ? sc.title : cue.title, r), sub = fill(sc.subtitle, r);
    const timer = st.timer ? `<div class="timer" data-timer>${clock(st.timer.start + st.timer.secs * 1000 - p.now)}</div>` : '';
    const kick = (t) => (t ? `<div class="kick">${esc(t)}</div>` : '');
    switch (sc.type) {
      case 'menu-loop': return loop(show, sc.tagline, le);
      case 'debate': return debateHTML(p, cue, le);
      case 'title': {
        // screen.winner "le": Lesser Evil's champion, face and name, once the race has crowned one
        const w = sc.winner === 'le' && p.live && p.live.leWinner, wc = w && (show.cast || []).find((c) => c.id === w.cast_id);
        const champ = w ? `<div class="champ">${wc ? coin(wc, 260) : ''}<div class="nm">${esc(w.name)}</div></div>` : '';
        return scr('title' + (w ? ' crowned' : ''), le, `${sc.logo || sc.wordmark ? brand(le, 190) : ''}${kick(kicker)}
          ${sc.logo && sc.title == null ? '' : `<h1>${esc(title)}</h1>`}${champ}${sub && !w ? `<div class="sub">${esc(sub)}</div>` : ''}${timer}`);
      }
      case 'card':
        return scr('card', le, `${kick(kicker)}<h2>${esc(title)}</h2>${sc.body ? `<p>${esc(fill(sc.body, r))}</p>` : ''}${timer}`);
      case 'checkin': {
        const isIn = (id) => !!((st.checkedIn && st.checkedIn[id]) || (st.phones && st.phones[id]));
        const n = (show.cast || []).filter((c) => isIn(c.id)).length;
        return scr('checkin', le, `${kick(kicker || 'Tonight’s vessels')}<h2>${esc(title)}</h2>
          <div class="cast">${show.cast.map((c) => `<div class="seat ${isIn(c.id) ? 'in' : ''}">${coin(c, 150)}<div class="nm">${esc(c.name)}</div></div>`).join('')}</div>
          <div class="gathered"><span class="sig"></span>${n === show.cast.length ? `All ${n} have gathered` : `${n} of ${show.cast.length} have gathered`}</div>`);
      }
      case 'practice-vote':
      case 'vote': {
        const lv = p.live && p.live.vote, mine = lv && (lv.cue === cue.id || (le && lv.game === 'le')) ? lv : null;
        return voteHTML(p, mine, { le, practice: sc.type === 'practice-vote', kicker, title, sub, timer });
      }
      case 'game':
        return scr('game', le, `${kick((kicker || (le ? 'Lesser Evil' : 'Vessels')) + (cue.round > 1 || sc.showRound ? ` · Round ${cue.round}` : ''))}
          <h2>${esc(title)}</h2>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}${timer}`);
      case 'intermission':
        return scr('inter', le, `${brand(le, 120)}${kick(kicker || 'Intermission')}<h2>${esc(title)}</h2>
          ${st.timer ? `<div class="big" data-timer>${clock(st.timer.start + st.timer.secs * 1000 - p.now)}</div>` : ''}
          ${sub ? `<div class="sub">${esc(sub)}</div>` : ''}`);
      case 'mvp': {
        // the night's best Vessels player by skill points (main/night.js mvp()); a tie: co-MVPs, side by side
        const m = p.live && p.live.mvp, ps = (m && m.players) || [];
        if (!ps.length) {
          return scr('mvp', le, `${kick(kicker || 'Most valuable player')}<h2>${esc(title)}</h2>
            <div class="sub">${m ? 'Nobody scored a skill point tonight' : 'The points are being counted'}</div>`);
        }
        const one = ps.length === 1;
        const card = (x) => {
          const c = (show.cast || []).find((y) => y.id === x.cast_id) || { name: x.name };
          const lines = one ? `<ul class="lines">${x.lines.slice(0, 4).map((l) => `<li><span>${esc(l.label)}</span><b>+${l.pts}</b></li>`).join('')}</ul>` : '';
          return `<div class="mvpc">${coin(c, one ? 300 : 220)}<div class="nm">${esc(x.name)}</div><div class="pts">${x.skill} points</div>${lines}</div>`;
        };
        return scr('mvp' + (one ? '' : ' co'), le, `${kick(kicker || (one ? 'Most valuable player' : 'Co-MVPs'))}<h2>${esc(title)}</h2>
          <div class="mvps">${ps.map(card).join('')}</div>${m.games > 1 ? `<div class="note">Across tonight’s ${m.games} games of Vessels</div>` : ''}`);
      }
      case 'download': {
        const games = sc.games || ['Lesser Evil', 'Vessels'], more = sc.more || ['Sinking Ship'];
        const tile = (g) => /lesser/i.test(g) ? `<div class="g le-g">${leLogo(64)}</div>` : /vessels/i.test(g) ? `<div class="g">${wordmark(92)}</div>` : `<div class="g"><b>${esc(g)}</b></div>`;
        return scr('download', false, `${kick(kicker || 'Take it home')}<h2>${esc(title)}</h2>
          <div class="games">${games.map(tile).join('')}</div>
          <div class="more"><span class="lbl">Also on the app</span>${more.map((g) => /sinking/i.test(g) ? `<img class="ss" src="${ASSET}sinking_ship_logo.png" alt="${esc(g)}">` : `<b>${esc(g)}</b>`).join('')}</div>
          <div class="stores"><span>App Store</span><span>Google Play</span></div>`);
      }
      default: return '<div class="scr black"></div>';
    }
  }

  function safetyHTML(p) {
    const s = (p.state && p.state.safety) || {}, show = p.show, le = isLE(p.view && p.view.current);
    let out = '';
    if (GP && (le || !(p.view && p.view.current)) && ['S1', 'S2', 'S3'].includes(s.full)) out += `<div class="safe full">${ledSafety(s.full)}</div>`;
    else {
      if (s.full === 'S1') out += `<div class="safe full">${loop(show, '', le)}</div>`;
      if (s.full === 'S2') out += `<div class="safe full">${scr('card td', le, `${brand(le, 120)}<div class="kick">One moment</div><h2>Technical difficulties</h2><p>Stay in your seats. ${le ? 'The candidates will be right back.' : 'The spirits are being difficult.'}</p>`)}</div>`;
      if (s.full === 'S3') out += `<div class="safe full">${scr('card brb', le, `${brand(le, 120)}<div class="kick">Hold that thought</div><h2>Be right back</h2>`)}</div>`;
    }
    if (s.reconnecting && s.reconnecting.length) {
      const names = s.reconnecting, who = names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
      out += `<div class="safe lower${le ? ' le' : ''}"><span class="pulse"></span><span class="kick">Reconnecting</span><b>${esc(who)}</b></div>`;
    }
    return out;
  }

  // The audience QR in the bottom-left corner, all night, so anyone can (re)join the vote: small, soft, themed. It
  // stays up over the safety cards (people rejoin during a hold) and steps aside before the show starts, on a black
  // cue, on vote screens (they show it big) and on the download screen (that QR is for the app). Q turns it off.
  const BIG_QR = ['vote', 'practice-vote', 'download', 'black'];
  function cornerHTML(p) {
    const st = p.state || {}, cue = p.view && p.view.current, aud = p.show && p.show.audience;
    if (!cue || !aud || !aud.qr) return '';
    // a game's own ballot is up: the corner grows into the vote panel (whatever Q says: people need to vote)
    const gv = gameVote(p);
    if (gv) {
      const open = gv.state === 'open', n = open ? gv.total || 0 : ((gv.result && gv.result.total) || gv.total || 0);
      // the VOTE NOW cue here too: "Vote now" pulses and the caption reads "Unlock your phone" for the first seconds
      const cued = open && !!gv.opensAt;
      return `<div class="votepanel${gv.game === 'le' ? ' le' : ''}">`
        + (cued ? swap('div', 'vp-k', 'Vote now', 'Vote now', gv, p.now) : `<div class="vp-k">${open ? 'Vote now' : 'Voting closed'}</div>`)
        + `<div class="tile">${aud.qr}</div>`
        + (cued ? swap('div', 'cap', 'Scan to vote', 'Unlock your phone', gv, p.now) : '<div class="cap">Scan to vote</div>')
        + `<div class="vp-n"><b>${n}</b> ${n === 1 ? 'vote' : 'votes'}${open ? ' in' : ''}</div></div>`;
    }
    if (st.qr === false || BIG_QR.includes((cue.screen && cue.screen.type) || 'black') || cvVote(p)) return '';
    return `<div class="cornerqr${isLE(cue) ? ' le' : ''}"><div class="tile">${aud.qr}</div><div class="cap">Scan to vote</div></div>`;
  }
  const shortUrl = (u) => String(u || '').replace(/^https?:\/\//, '').replace(/\/$/, '');

  const voteKey = (p) => { const v = p.live && p.live.vote; return v ? [v.id, v.state, v.total, v.closesAt, v.revealAt, !!v.revealAt && p.now >= v.revealAt] : null; };
  // Draw into a stage element (1920x1080). Only redraws when something on screen changed, so videos and the smoke
  // keep running; the timers are refreshed by tick().
  // what the debate screen shows, so it redraws (and replays) only when that changes: on the draw screen the topic
  // is still the operator's secret, so picking one, ↻ or typing your own leaves the projector as it is until Reveal
  const debateKey = (d) => !d ? null : d.phase === 'drawn' ? [d.phase, d.round, d.pairs] : Object.assign({}, d, { hl: null });
  // the cheer's spotlight changes in place (no redraw), so the sides glide: one bigger, the other greyed
  const revealIn = (stage, d) => { if (!stage.querySelectorAll) return; const k = d && d.phase === 'drawn' ? (d.shown == null ? 5 : d.shown) : 5;
    stage.querySelectorAll('[data-rv]').forEach((el) => el.classList.toggle('rv-on', +el.dataset.rv < k)); };
  const spotlight = (stage, d) => { const el = stage.querySelector && stage.querySelector('.sides--decide'); if (!el) return; const h = d && d.phase === 'cheer' ? d.hl : null;
    el.classList.toggle('hl-for', h === 'for'); el.classList.toggle('hl-against', h === 'against'); };
  function render(stage, p) {
    const st = p.state || {}, v = p.view || {};
    const key = JSON.stringify([v.current && v.current.id, v.current && v.current.round, st.games, st.started, st.safety, st.checkedIn, st.qr,
      st.timer && st.timer.secs, p.show && p.show.fingerprint, p.show && p.show.palette, p.show && p.show.audience && p.show.audience.url,
      p.show && p.show.cast && p.show.cast.map((c) => c.name + c.photoUrl), st.phones, voteKey(p), p.live && p.live.leWinner, p.live && p.live.mvp,
      v.current && v.current.screen && v.current.screen.type === 'debate' ? [debateKey(st.debate), v.debate && v.debate.tossLanded] : null]);
    stage._p = p;
    if (stage._key === key) { spotlight(stage, st.debate); revealIn(stage, st.debate); return tick(stage); }
    stage._key = key;
    GP = !!(p.show && p.show.palette === 'green-purple');
    stage.classList.toggle('gp', GP);
    stage.innerHTML = `<div class="layer show">${screenHTML(p)}</div><div class="layer top">${safetyHTML(p)}</div><div class="layer qrl">${cornerHTML(p)}</div>`;
    stage.classList.toggle('held', !!(st.safety && st.safety.full));
    spotlight(stage, st.debate); revealIn(stage, st.debate);
  }
  function tick(stage) {
    const p = stage._p, t = p && p.state && p.state.timer;
    const now = Date.now();
    stage.querySelectorAll('[data-vote-open]').forEach((el) => el.classList.toggle('cue', voteCue(+el.dataset.voteOpen, now)));
    ledTick(stage, now);
    // a clock about to run out: tick again on that very millisecond (with the buzzer), not up to a quarter second late
    stage.querySelectorAll('[data-led-end],[data-debate-end]').forEach((el) => { const end = +(el.dataset.ledEnd || el.dataset.debateEnd), l = end - now;
      if (l > 0 && l < 400 && stage._zeroAt !== end) { stage._zeroAt = end; setTimeout(() => tick(stage), l); } });
    stage.querySelectorAll('[data-debate-end]').forEach((el) => { const l = +el.dataset.debateEnd - now, txt = clockOf(l); if (el.textContent !== txt) el.textContent = txt; el.classList.toggle('low', l < 10000); el.classList.toggle('over', l <= 0); });
    stage.querySelectorAll('[data-vote-end]').forEach((el) => { const l = +el.dataset.voteEnd - Date.now(), txt = clock(l); if (el.textContent !== txt) el.textContent = txt; el.classList.toggle('low', l < 10000); });
    // a closed vote's reveal time passing redraws it with the bars and the winner
    const lv = p && p.live && p.live.vote;
    if (lv && lv.state === 'closed' && lv.revealAt && Date.now() >= lv.revealAt && stage._shownReveal !== lv.id) {
      stage._shownReveal = lv.id; render(stage, Object.assign({}, p, { now: Date.now() })); return;
    }
    if (!t) return;
    const left = t.start + t.secs * 1000 - Date.now();
    stage.querySelectorAll('[data-timer]').forEach((el) => { const txt = clock(left); if (el.textContent !== txt) el.textContent = txt; el.classList.toggle('low', left < 10000); });
  }
  window.VesselsScreens = { render, tick, clock, esc, isLE, voteCue, VOTE_CUE_MS, TOSS_MS };
})();
