// Vessels Events: Lesser Evil's debate night (Josh, 2026-12-11). Rounds of 2 v 2, run by the operator, decided by
// the room's cheers. Pure state like the cue engine: the main process owns it (state.debate), feeds it actions,
// saves what comes back and the projector draws it (renderer/shared/screens.js, a "debate" cue).
//
// A round:
//   1. the draw: four names from the ticked pool, split into two random pairs. Everyone debates once before anyone
//      goes twice; the spare seats in a short round go to people who have already had a turn, at random
//   2. the topic: the operator picks one (a For / Against motion) and reveals it
//   3. the toss: a coin with one pair's names on each face; the winners choose For or Against
//   4. the sides: For is green, on the left; Against is purple, on the right. Always
//   5. the speeches: green opener 30 s, purple opener 30 s, green closer 60 s, purple closer 60 s (For always first)
//   6. the cheer: "who made the more compelling argument?" The operator taps the side the room cheered for
// Then Next round (the next four) or Final results: every round's topic, its winners and the side they won on.
// Each round stands alone: no points.
'use strict';

const TIMES = { opener: 30, closer: 60, prep: 60 };   // prep: both teams, before the openings and before the closings
const TOSS_MS = 5200;   // the toss on the projector (the light chase, 5.18 s); it ends on the winners
const SPEECHES = [
  { side: 'for', part: 'opener', label: 'Green opener' },
  { side: 'against', part: 'opener', label: 'Purple opener' },
  { side: 'for', part: 'closer', label: 'Green closer' },
  { side: 'against', part: 'closer', label: 'Purple closer' },
];
const PHASES = ['ready', 'drawn', 'topic', 'toss', 'sides', 'prep', 'speech', 'cheer', 'won', 'final'];
// The console's steps, in order (its tabs): each phase sits on one. 'goto' moves to any step the round has got to
const STEPS = ['Draw', 'Topic', 'Coin toss', 'Sides', 'Speeches', 'The vote', 'Winner', 'Final results'];
const STEP_OF = { ready: 0, drawn: 1, topic: 1, toss: 2, sides: 3, prep: 4, speech: 4, cheer: 5, won: 6, final: 7 };
// which steps can be gone to now: the ones whose choices have been made (going back keeps the later ones, so going
// forward again lands where the round was)
const reach = (d) => [true, !!d.pairs, !!(d.pairs && d.topic), !!d.sides, !!d.sides, !!d.sides, !!d.winner, !!d.winner || d.phase === 'final'];

const clean = (s) => String(s == null ? '' : s).trim();
// A topic as the Against side says it: "should" becomes "should not" (or must, can, will, is, are). The operator can
// type their own wording instead (op "custom"); the speech screens show each side its own.
const negate = (t) => { t = clean(t); const m = t.match(/\b(should|must|can|will|is|are)\b(?!\s+not\b)/i); return m ? t.slice(0, m.index + m[0].length) + ' not' + t.slice(m.index + m[0].length) : t; };
// the show file's list: names (strings), topics: {q, for, against, bank} (the question read out, then each side's
// position), or older {text, bank} / strings (the For position alone; Against worked out)
function names(show) {
  const seen = new Set(), out = [];
  for (const n of (show && show.debate && show.debate.names) || []) {
    const v = clean(n);
    if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(v); }
  }
  return out;
}
function topics(show) {
  return ((show && show.debate && show.debate.topics) || []).map((t) => (typeof t === 'string' ? { text: clean(t) }
    : Object.assign({}, t, { text: clean(t && (t.for || t.text)), q: clean(t && t.q) || null, against: clean(t && t.against) || null })))
    .filter((t) => t.text);
}
const timesOf = (show) => Object.assign({}, TIMES, (show && show.debate && show.debate.times) || {});
const secsOf = (show, n) => timesOf(show)[SPEECHES[n].part];

function initial() {
  return {
    round: 0,          // the round on now (0: none yet)
    phase: 'ready',
    out: {},           // name -> true: unticked (not in the pool tonight)
    played: {},        // name -> rounds debated
    pairs: null,       // [[a, b], [c, d]]: the draw, before sides
    topic: null,       // the topic: the For position (picked, and from 'topic' on, on the projector)
    question: null,    // the topic as a question ("Should pineapple go on pizza?"): the headline. None: the For line
    against: null,     // the Against position
    used: [],          // topics argued tonight
    toss: null,        // { winner: 0 | 1, at }: the pair that won the toss
    sides: null,       // { for: 0 | 1, against: 0 | 1 }: which pair took which side
    shown: 5,          // the draw screen: how much of the four is up (left 1, left 2, VS, right 1, right 2), one per GO
    prep: null,        // { part: 'opener' | 'closer', start, secs }: both teams' minute to prepare (start null: Get ready, not counting yet)
    speech: null,      // { n: 0-3, start, secs }: start null while their screen is up and the clock waits for GO
    winner: null,      // 'for' | 'against'
    hl: null,          // the cheer: the side in the spotlight ('for' | 'against'), the other greyed; null: both
    history: [],       // the rounds decided: { round, topic, for: [..], against: [..], winner }
  };
}

const clone = (s) => JSON.parse(JSON.stringify(s));
const pool = (show, d) => names(show).filter((n) => !d.out[n]);
function shuffle(a, rng) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
}
// Four names: the fewest rounds played first (random within the same count), then shuffled into two pairs.
function draw(show, d, rng) {
  const p = pool(show, d);
  if (p.length < 4) return { error: `Tick at least 4 names (${p.length} in the pool)` };
  const order = shuffle(p, rng).sort((a, b) => (d.played[a] || 0) - (d.played[b] || 0));
  const four = shuffle(order.slice(0, 4), rng);
  return { pairs: [[four[0], four[1]], [four[2], four[3]]] };
}
const pairOf = (d, side) => (d.pairs && d.sides ? d.pairs[d.sides[side]] : null);
const unplay = (d) => { for (const n of [].concat(...(d.pairs || []))) d.played[n] = Math.max(0, (d.played[n] || 0) - 1); };
const play = (d) => { for (const n of [].concat(...(d.pairs || []))) d.played[n] = (d.played[n] || 0) + 1; };
const record = (d) => {
  if (d.phase !== 'won' || !d.winner) return;
  d.history = d.history.filter((h) => h.round !== d.round);
  d.history.push({ round: d.round, topic: d.topic, question: d.question, for: pairOf(d, 'for'), against: pairOf(d, 'against'), winner: d.winner });
};
// The operator's four: [[a, b], [c, d]], each seat a name or blank. Blank seats are drawn like a normal draw (the fewest
// rounds first, at random) from the ticked pool; a chosen name can be anyone on the list, sitting out or not.
function chosen(show, d, seats, rng) {
  const all = names(show), want = [].concat(...(Array.isArray(seats) ? seats : [])).slice(0, 4);
  while (want.length < 4) want.push(null);
  const four = want.map((n) => { const v = clean(n); return v ? all.find((x) => x.toLowerCase() === v.toLowerCase()) || { bad: v } : null; });
  const bad = four.find((x) => x && x.bad); if (bad) return { error: `${bad.bad} isn't on the list` };
  const picked = four.filter(Boolean);
  if (new Set(picked).size !== picked.length) return { error: 'Someone is in two seats' };
  const left = shuffle(pool(show, d).filter((n) => !picked.includes(n)), rng).sort((a, b) => (d.played[a] || 0) - (d.played[b] || 0));
  if (left.length < four.filter((x) => !x).length) return { error: `Not enough names to fill the empty seats (${left.length} left in the pool)` };
  const full = four.map((x) => x || left.shift());
  return { pairs: [[full[0], full[1]], [full[2], full[3]]], random: four.filter((x) => !x).length };
}
// a fresh round: the next four, nothing else decided yet
// a topic cued up at random: one not argued tonight and not the one up now (all used: any but the current one)
function cue(show, d, rng) {
  const all = topics(show), fresh = all.filter((t) => !d.used.includes(t.text) && t.text !== d.topic);
  const from = fresh.length ? fresh : all.filter((t) => t.text !== d.topic);
  if (!from.length) return null;
  const t = from[Math.floor((rng || Math.random)() * from.length)];
  d.topic = t.text; d.question = t.q || null; d.against = t.against || negate(t.text); d.custom = false;
  return t;
}
function newRound(show, d, rng, pairs) {
  const r = pairs ? { pairs } : draw(show, d, rng);
  if (r.error) return r;
  Object.assign(d, { round: d.round + 1, phase: 'drawn', pairs: r.pairs, topic: null, question: null, against: null, custom: false, toss: null, sides: null, speech: null, prep: null, winner: null, shown: 0 });
  play(d);
  cue(show, d, rng);   // a topic ready to go: keep it, ↻ for another, or pick one
  return {};
}

// What GO (Space, the Stream Deck's GO key) does on the debate's current screen: { action, label } or { why }.
// { cue: true }: the debate has nothing more to do here (final results are up): GO moves the cue list.
function next(show, d, now) {
  switch (d.phase) {
    case 'ready': return { action: 'draw', label: d.round ? 'Draw the next four' : 'Draw the first four' };
    case 'drawn': {   // the four go up one at a time: left 1, left 2, VS, right 1, right 2; then the topic
      const k = d.shown == null ? 5 : d.shown;
      if (k < 5) return { action: 'show', label: 'Show ' + [d.pairs[0][0], d.pairs[0][1], 'VS', d.pairs[1][0], d.pairs[1][1]][k] };
      return d.topic ? { action: 'reveal', label: 'Reveal the topic' } : { why: 'Pick a topic on the console' };
    }
    case 'topic': return { action: 'flip', label: 'Flip the coin' };
    case 'toss': return now - d.toss.at < TOSS_MS ? { why: 'The coin is in the air' } : { why: 'The winners call it: tap For or Against' };
    case 'sides': return { action: 'prep', label: 'Next: 1 minute to prepare' };
    case 'prep': return !d.prep.start ? { action: 'clock', label: 'Start the clock' } : { action: 'speak', label: 'Next: ' + SPEECHES[d.prep.part === 'closer' ? 2 : 0].label };
    case 'speech': return !d.speech.start ? { action: 'clock', label: 'Start the clock' } : d.speech.n === 1 ? { action: 'prep', label: 'Next: 1 minute to prepare the closings' } : d.speech.n < 3 ? { action: 'speak', label: 'Next: ' + SPEECHES[d.speech.n + 1].label } : { action: 'cheer', label: 'Ask the room: who was more compelling?' };
    case 'cheer': return { why: 'Listen to the room, then tap the side that won' };
    case 'won': return { action: 'next-round', label: 'Next round' };
    case 'final': return { cue: true };
    default: return { why: '' };
  }
}

// One action in, the next debate state out. Refusals: { state, error } with the old state.
// rng: Math.random in the show; a seeded one in the tests.
function reduce(show, state, action, now, rng) {
  rng = rng || Math.random;
  const d = clone(state || initial());
  const fail = (error) => ({ state: state || initial(), error });
  const ok = (flash) => ({ state: d, flash });
  switch (action.op) {
    case 'pool': {   // tick or untick a name (any time: it counts from the next draw)
      const n = names(show).find((x) => x === action.name);
      if (!n) return fail('No such name');
      if (action.on === true || (action.on == null && d.out[n])) delete d.out[n]; else d.out[n] = true;
      return ok();
    }
    case 'pool-all': {
      d.out = {};
      if (action.on === false) names(show).forEach((n) => { d.out[n] = true; });
      return ok();
    }
    case 'draw': {   // the first round, or the next one
      if (!['ready', 'won'].includes(d.phase)) return fail('Finish this round first');
      record(d);
      const r = newRound(show, d, rng);
      return r.error ? fail(r.error) : ok(`Round ${d.round}: ${d.pairs.map((p) => p.join(' & ')).join(' vs ')}`);
    }
    case 'redraw': {   // someone isn't here: the same round, four new names
      if (!['drawn', 'topic'].includes(d.phase)) return fail('Redraw only before the coin toss');
      unplay(d);
      const r = draw(show, d, rng);
      if (r.error) { play(d); return fail(r.error); }
      d.pairs = r.pairs; play(d);
      Object.assign(d, { toss: null, sides: null, speech: null, prep: null, winner: null, shown: d.phase === 'drawn' ? 0 : 5 });   // new faces: shown one by one, the toss and sides again
      return ok('Redrawn: ' + d.pairs.map((p) => p.join(' & ')).join(' vs '));
    }
    case 'pick': {   // the operator's four and who they pair with (blank seats at random): a new round, or this one's four
      const fresh = ['ready', 'won'].includes(d.phase);
      if (!fresh && !['drawn', 'topic'].includes(d.phase)) return fail('Choose the four before the coin toss');
      if (!fresh) unplay(d);
      const c = chosen(show, d, action.pairs, rng);
      if (c.error) { if (!fresh) play(d); return fail(c.error); }
      const how = c.pairs.map((p) => p.join(' & ')).join(' vs ') + (c.random ? ` (${c.random} at random)` : '');
      if (fresh) { record(d); newRound(show, d, rng, c.pairs); return ok(`Round ${d.round}: ${how}`); }
      d.pairs = c.pairs; play(d);
      Object.assign(d, { toss: null, sides: null, speech: null, prep: null, winner: null, shown: d.phase === 'drawn' ? 0 : 5 });
      return ok('The four: ' + how);
    }
    case 'topic': {   // pick the topic (before the toss); it goes up on Reveal
      if (!['drawn', 'topic'].includes(d.phase)) return fail('The topic is set once the coin is tossed');
      const t = topics(show).find((x) => x.text === action.text);
      if (!t) return fail('No such topic');
      d.topic = t.text; d.question = t.q || null; d.against = t.against || negate(t.text); d.custom = false;
      return ok(d.phase === 'topic' ? 'Topic changed on the projector' : 'Topic picked: Reveal puts it up');
    }
    case 'shuffle': {   // ↻: another topic at random
      if (!['drawn', 'topic'].includes(d.phase)) return fail('The topic is set once the coin is tossed');
      const t = cue(show, d, rng); if (!t) return fail('No other topics in the show file');
      return ok(d.phase === 'topic' ? 'New topic on the projector' : 'Topic: ' + (t.q || t.text));
    }
    case 'custom': {   // the operator's own topic: the question (optional), the For position and the Against one (blank: worked out from For)
      if (!['drawn', 'topic'].includes(d.phase)) return fail('The topic is set once the coin is tossed');
      const f = clean(action.for), a = clean(action.against), q = clean(action.question);
      if (!f) return fail('Type the topic first');
      if (f.length > 120 || a.length > 120 || q.length > 120) return fail('Keep the topic under 120 characters');
      d.topic = f; d.question = q || null; d.against = a && a.toLowerCase() !== f.toLowerCase() ? a : negate(f); d.custom = true;   // Against copied and left as it was: worked out
      return ok(d.phase === 'topic' ? 'Your topic is on the projector' : 'Your topic is set: Reveal puts it up');
    }
    case 'reveal': {
      if (d.phase !== 'drawn') return fail(d.phase === 'topic' ? 'The topic is already up' : 'Draw the four first');
      if (!d.topic) return fail('Pick a topic first');
      d.phase = 'topic';
      if (!d.used.includes(d.topic)) d.used.push(d.topic);
      return ok('Topic revealed');
    }
    case 'flip': {
      if (d.phase !== 'topic') return fail(d.phase === 'drawn' ? 'Reveal the topic first' : 'The coin has been tossed');
      d.toss = { winner: rng() < 0.5 ? 0 : 1, at: now };
      d.phase = 'toss';
      return ok('Coin flipped');
    }
    case 'side': {   // the toss winners call it: For or Against (the other pair takes the other side)
      if (!['toss', 'sides'].includes(d.phase)) return fail('Flip the coin first');
      if (action.side !== 'for' && action.side !== 'against') return fail('For or Against');
      if (now - d.toss.at < TOSS_MS - 200) return fail('The coin is still in the air');
      const w = d.toss.winner;
      d.sides = action.side === 'for' ? { for: w, against: 1 - w } : { for: 1 - w, against: w };
      d.phase = 'sides';
      return ok(`${d.pairs[w].join(' & ')} take ${action.side === 'for' ? 'For (green)' : 'Against (purple)'}`);
    }
    case 'show': {   // the next of the four on the draw screen
      if (d.phase !== 'drawn') return fail('The names are up');
      const k = d.shown == null ? 5 : d.shown;
      if (k >= 5) return fail('All four are up');
      d.shown = k + 1;
      return ok(d.shown === 3 ? 'VS' : 'Showing ' + [d.pairs[0][0], d.pairs[0][1], , d.pairs[1][0], d.pairs[1][1]][k]);
    }
    case 'prep': {   // both teams' minute to prepare: before the openings (from the sides), before the closings (after the purple opener)
      const part = d.phase === 'sides' ? 'opener' : d.phase === 'speech' && d.speech.n === 1 ? 'closer' : null;
      if (!part) return fail('Prep comes before the openings and before the closings');
      d.prep = { part, start: null, secs: timesOf(show).prep };   // Get ready first; GO starts the minute
      d.phase = 'prep';
      return ok(`${d.prep.secs} s to prepare the ${part === 'opener' ? 'openings' : 'closings'}`);
    }
    case 'speak': {   // start the first speech, or the next one
      if (d.phase === 'prep') d.speech = { n: d.prep.part === 'closer' ? 2 : 0, start: null, secs: secsOf(show, d.prep.part === 'closer' ? 2 : 0) };
      else if (d.phase === 'sides') d.speech = { n: 0, start: null, secs: secsOf(show, 0) };   // their screen first; GO again starts the clock
      else if (d.phase === 'speech' && d.speech.n < 3) d.speech = { n: d.speech.n + 1, start: null, secs: secsOf(show, d.speech.n + 1) };
      else return fail(d.phase === 'speech' ? 'That was the last speech: ask the room' : 'Not time for the speeches');
      d.phase = 'speech';
      return ok(SPEECHES[d.speech.n].label);
    }
    case 'clock': {   // the speaker's (or both teams') ready: the countdown starts
      if (d.phase === 'prep') { if (d.prep.start) return fail('The clock is already running'); d.prep.start = now; return ok('Prep clock running'); }
      if (d.phase !== 'speech') return fail('No speech is on');
      if (d.speech.start) return fail('The clock is already running');
      d.speech.start = now;
      return ok('Clock running: ' + SPEECHES[d.speech.n].label);
    }
    case 'restart': {   // a false start: back to full time, stopped; GO starts it again
      if (d.phase !== 'speech') return fail('No speech is on');
      d.speech = { n: d.speech.n, start: null, secs: secsOf(show, d.speech.n) };
      return ok('Clock reset: GO starts it');
    }
    case 'extend': {
      if (d.phase === 'prep') { d.prep.secs += action.secs || 15; return ok(`+${action.secs || 15} s to prepare`); }
      if (d.phase !== 'speech') return fail('No speech is on');
      d.speech.secs += action.secs || 15;
      return ok(`+${action.secs || 15} s`);
    }
    case 'cheer': {
      if (d.phase !== 'speech' || d.speech.n < 3) return fail('After the four speeches');
      d.phase = 'cheer'; d.hl = null;
      return ok('The room decides');
    }
    case 'highlight': {   // the cheer: one side in the spotlight, the other greyed (the same side again, or none: both)
      if (d.phase !== 'cheer') return fail('Only while the room is cheering');
      d.hl = action.side === 'for' || action.side === 'against' ? (d.hl === action.side ? null : action.side) : null;
      return ok(d.hl ? `Cheer for ${d.hl === 'for' ? 'green' : 'purple'}!` : 'Both sides');
    }
    case 'win': {   // the side the room cheered for (tap the other while it's up to change it)
      if (!['cheer', 'won'].includes(d.phase)) return fail('Ask the room first');
      if (action.side !== 'for' && action.side !== 'against') return fail('Green or purple');
      d.winner = action.side;
      d.phase = 'won';
      return ok(`${pairOf(d, action.side).join(' & ')} win the round`);
    }
    case 'next-round': {
      if (d.phase !== 'won') return fail('Crown a winner first');
      record(d);
      const r = newRound(show, d, rng);
      return r.error ? fail(r.error) : ok(`Round ${d.round}: ${d.pairs.map((p) => p.join(' & ')).join(' vs ')}`);
    }
    case 'final': {   // the recap: every round decided tonight (the one on now, if it has a winner)
      if (d.phase !== 'won') return fail('Crown this round’s winner first');
      record(d);
      d.phase = 'final';
      return ok('Final results');
    }
    case 'unfinal': {   // back from the recap to the last round's result (a slip of the finger)
      if (d.phase !== 'final') return fail('The final results aren’t up');
      d.phase = 'won';
      return ok('Back to the round');
    }
    case 'goto': {   // a tab on the console: back or forward to a step of this round
      const k = +action.step, cur = STEP_OF[d.phase];
      if (!(k >= 0 && k < STEPS.length)) return fail('No such step');
      if (!reach(d)[k]) return fail([, 'Draw the four first', 'Pick a topic first', 'Toss the coin and pick a side first', 'Toss the coin and pick a side first',
        'Toss the coin and pick a side first', 'Pick the winner on The vote first', 'Pick the winner on The vote first'][k]);
      if (k === cur && !(k === 4 && action.n != null)) return ok();
      if (k < 6) d.history = d.history.filter((h) => h.round !== d.round);   // undecided again: off the recap until it is
      switch (k) {
        case 0:   // before this round's draw: its four go back in the pool, the next draw is this round again
          if (d.pairs) { unplay(d); d.round = Math.max(0, d.round - 1); }
          Object.assign(d, { phase: 'ready', pairs: null, topic: null, question: null, against: null, custom: false, toss: null, sides: null, speech: null, prep: null, winner: null });
          return ok('Back to the draw');
        case 1:
          d.phase = d.topic ? 'topic' : 'drawn'; d.shown = 5;
          if (d.topic && !d.used.includes(d.topic)) d.used.push(d.topic);
          return ok(d.topic ? 'The topic' : 'Pick a topic');
        case 2:
          if (d.toss) d.toss.at = now - TOSS_MS;   // the toss as it landed: the winners can call it again
          else d.toss = { winner: rng() < 0.5 ? 0 : 1, at: now };
          d.phase = 'toss';
          return ok('The coin toss');
        case 3: d.phase = 'sides'; return ok('The sides');
        case 4: {   // from before: the openings' prep; back from the vote: the last speech. Fresh clock either way
          if (action.n == null && cur < 4) { d.prep = { part: 'opener', start: null, secs: timesOf(show).prep }; d.phase = 'prep'; return ok('Prep for the openings'); }
          const n = action.n != null ? Math.max(0, Math.min(3, +action.n)) : cur > 4 ? 3 : 0;
          d.speech = { n, start: null, secs: secsOf(show, n) };
          d.phase = 'speech';
          return ok(SPEECHES[n].label);
        }
        case 5: d.phase = 'cheer'; d.hl = null; return ok('The room decides');
        case 6: d.phase = 'won'; return ok('The winners');
        case 7: d.phase = 'won'; record(d); d.phase = 'final'; return ok('Final results');
      }
      return fail('No such step');
    }
    case 'reset': return { state: initial(), flash: 'The debates start over' };
    default: return fail(`Unknown debate step ${action.op}`);
  }
}

// What the console needs besides the state: the names with their counts, the topics with used marks, what GO does.
function view(show, d, now) {
  d = d || initial();
  return {
    names: names(show).map((n) => ({ name: n, on: !d.out[n], played: d.played[n] || 0 })),
    inPool: pool(show, d).length,
    topics: topics(show).map((t) => ({ text: t.text, q: t.q, against: t.against, bank: t.bank || null, used: d.used.includes(t.text), picked: d.topic === t.text })),
    next: next(show, d, now),
    prep: d.phase === 'prep' && d.prep ? { part: d.prep.part, secs: d.prep.secs, endsAt: d.prep.start ? d.prep.start + d.prep.secs * 1000 : null } : null,
    speech: d.speech ? Object.assign({}, SPEECHES[d.speech.n], { n: d.speech.n, secs: d.speech.secs, endsAt: d.speech.start ? d.speech.start + d.speech.secs * 1000 : null }) : null,
    green: pairOf(d, 'for'), purple: pairOf(d, 'against'),
    tossLanded: !!(d.toss && now - d.toss.at >= TOSS_MS - 200),
    step: STEP_OF[d.phase], reach: reach(d),
  };
}

module.exports = { STEPS, STEP_OF, negate, TIMES, TOSS_MS, SPEECHES, PHASES, initial, reduce, view, next, names, topics, timesOf };
