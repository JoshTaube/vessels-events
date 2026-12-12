// Lesser Evil's debate night (src/debate.js, its cue in src/cue-engine.js, its screens in renderer/shared/screens.js,
// its show file in src/show-file.js). If this breaks: someone debates three times while another never does, a round
// skips a step, the coin lands on the wrong pair, the colours swap sides, or the recap loses a round.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Debate = require('../src/debate.js');
const Engine = require('../src/cue-engine.js');
const ShowFile = require('../src/show-file.js');

// a seeded random, so a test run is the same every time
const seeded = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const NAMES = ['Ava', 'Bram', 'Cleo', 'Dev', 'Esme', 'Finn', 'Gia', 'Hugo', 'Iris', 'Jude'];
const TOPICS = [{ text: 'Socks should be sold one at a time', bank: 'absurd' }, 'Ghosting should be acceptable', { text: 'Ice should be banned', bank: 'hard' }];
const show = (o) => Object.assign({ debate: { names: NAMES, topics: TOPICS } }, o);

// play actions in order; each must succeed. Returns the last state.
function run(sh, steps, rng, t0 = 1e12) {
  let d = Debate.initial(), t = t0;
  for (const a of steps) {
    t += a.wait || 1000;
    const r = Debate.reduce(sh, d, a, t, rng);
    assert.equal(r.error, undefined, `${a.op}: ${r.error}`);
    d = r.state;
  }
  return { d, t };
}
const ROUND = [{ op: 'topic', text: 'Ghosting should be acceptable' }, { op: 'reveal' }, { op: 'flip' }, { op: 'side', side: 'against', wait: 6000 },
  { op: 'speak' }, { op: 'speak' }, { op: 'speak' }, { op: 'speak' }, { op: 'cheer' }, { op: 'win', side: 'for' }];

test('a round runs draw, topic, toss, sides, four speeches, the cheer, a winner', () => {
  const sh = show();
  let d = Debate.initial(), t = 1e12;
  const step = (a, wait = 1000) => { t += wait; const r = Debate.reduce(sh, d, a, t, seeded(7)); assert.equal(r.error, undefined, r.error); d = r.state; return r; };
  assert.equal(Debate.next(sh, d, t).action, 'draw');
  step({ op: 'draw' });
  assert.equal(d.phase, 'drawn'); assert.equal(d.round, 1);
  assert.equal(new Set([].concat(...d.pairs)).size, 4, 'four different people, two pairs');
  assert.ok(d.topic, 'a topic is cued up with the draw'); assert.equal(d.shown, 0);
  // GO puts the four up one at a time: left 1, left 2, VS, right 1, right 2; then the topic
  const labels = [];
  for (let i = 0; i < 5; i++) { const nx = Debate.next(sh, d, t); assert.equal(nx.action, 'show'); labels.push(nx.label); step({ op: 'show' }); }
  assert.deepEqual(labels, ['Show ' + d.pairs[0][0], 'Show ' + d.pairs[0][1], 'Show VS', 'Show ' + d.pairs[1][0], 'Show ' + d.pairs[1][1]]);
  assert.match(Debate.reduce(sh, d, { op: 'show' }, t).error, /All four/);
  assert.equal(Debate.next(sh, d, t).action, 'reveal');
  step({ op: 'redraw' }); assert.equal(d.shown, 0, 'new faces: one at a time again');
  for (let i = 0; i < 5; i++) step({ op: 'show' });
  const cued = d.topic; step({ op: 'shuffle' }); assert.ok(d.topic && d.topic !== cued, '↻ cues a different one');
  step({ op: 'topic', text: 'Ghosting should be acceptable' });
  assert.equal(Debate.next(sh, d, t).action, 'reveal');
  step({ op: 'reveal' }); assert.equal(d.phase, 'topic');
  step({ op: 'flip' }); assert.equal(d.phase, 'toss');
  // the winners can't call it while the coin is in the air
  assert.match(Debate.reduce(sh, d, { op: 'side', side: 'for' }, t + 500).error, /in the air/);
  step({ op: 'side', side: 'against' }, Debate.TOSS_MS);
  assert.deepEqual(d.sides, { for: 1 - d.toss.winner, against: d.toss.winner }, 'the toss winners took Against');
  // For always speaks first: green opener, purple opener, green closer, purple closer
  const order = [];
  for (let i = 0; i < 4; i++) {
    step({ op: 'speak' }); order.push([Debate.SPEECHES[d.speech.n].side, d.speech.secs]);
    // their screen first, the clock stopped at full time; GO starts it
    assert.equal(d.speech.start, null); assert.equal(Debate.view(sh, d, t).speech.endsAt, null); assert.equal(Debate.next(sh, d, t).action, 'clock');
    step({ op: 'clock' }); assert.equal(d.speech.start, t); assert.match(Debate.reduce(sh, d, { op: 'clock' }, t).error, /already running/);
    if (i === 0) { step({ op: 'restart' }); assert.equal(d.speech.start, null, 'a false start: stopped again'); step({ op: 'clock' }); }
  }
  assert.deepEqual(order, [['for', 30], ['against', 30], ['for', 60], ['against', 60]]);
  assert.match(Debate.reduce(sh, d, { op: 'speak' }, t).error, /last speech/);
  step({ op: 'cheer' }); assert.equal(d.phase, 'cheer');
  step({ op: 'win', side: 'against' }); assert.equal(d.winner, 'against');
  step({ op: 'win', side: 'for' }); assert.equal(d.winner, 'for', 'the other side can still be tapped while the result is up');
  assert.equal(Debate.next(sh, d, t).action, 'next-round');
});

test('the draw goes through everyone before anyone debates twice; a short round fills with repeats', () => {
  const sh = show();
  for (let seed = 1; seed <= 25; seed++) {
    const rng = seeded(seed);
    const steps = [{ op: 'draw' }, ...ROUND, { op: 'next-round' }, ...ROUND, { op: 'next-round' }];
    const { d } = run(sh, steps, rng);
    const first8 = d.history.flatMap((h) => h.for.concat(h.against));
    assert.equal(new Set(first8).size, 8, 'rounds 1 and 2: eight different people');
    const third = [].concat(...d.pairs);
    const fresh = NAMES.filter((n) => !first8.includes(n));
    for (const n of fresh) assert.ok(third.includes(n), `round 3 includes ${n}, who hasn't debated (seed ${seed})`);
    assert.equal(new Set(third).size, 4);
    assert.equal(Object.values(d.played).reduce((a, b) => a + b, 0), 12);
  }
});

test('unticked names are never drawn; fewer than 4 in the pool refuses the draw', () => {
  const sh = show();
  let { d } = run(sh, ['Ava', 'Bram', 'Cleo', 'Dev', 'Esme', 'Finn'].map((name) => ({ op: 'pool', name })));
  const r = Debate.reduce(sh, d, { op: 'draw' }, 1e12, seeded(3));
  assert.equal(r.error, undefined);
  assert.deepEqual([].concat(...r.state.pairs).sort(), ['Gia', 'Hugo', 'Iris', 'Jude']);
  d = Debate.reduce(sh, d, { op: 'pool', name: 'Gia' }, 1e12).state;
  assert.match(Debate.reduce(sh, d, { op: 'draw' }, 1e12).error, /at least 4/);
  d = Debate.reduce(sh, d, { op: 'pool-all', on: true }, 1e12).state;
  assert.deepEqual(d.out, {});
});

test('a redraw before the toss puts the first four back in the queue', () => {
  const sh = show();
  const { d } = run(sh, [{ op: 'draw' }, { op: 'redraw' }], seeded(11));
  assert.equal(Object.values(d.played).reduce((a, b) => a + b, 0), 4, 'only the four on stage count as played');
  assert.match(Debate.reduce(sh, run(sh, [{ op: 'draw' }, { op: 'topic', text: 'Ice should be banned' }, { op: 'reveal' }, { op: 'flip' }], seeded(1)).d,
    { op: 'redraw' }, 2e12).error, /before the coin toss/);
});

test('used topics are marked; the recap keeps every round with its winners and their side', () => {
  const sh = show();
  const second = ROUND.map((a) => (a.op === 'topic' ? { op: 'topic', text: 'Ice should be banned' } : a.op === 'win' ? { op: 'win', side: 'against' } : a));
  const { d, t } = run(sh, [{ op: 'draw' }, ...ROUND, { op: 'next-round' }, ...second, { op: 'final' }], seeded(5));
  assert.equal(d.phase, 'final');
  assert.deepEqual(d.history.map((h) => [h.round, h.topic, h.winner]), [[1, 'Ghosting should be acceptable', 'for'], [2, 'Ice should be banned', 'against']]);
  for (const h of d.history) { assert.equal(h.for.length, 2); assert.equal(h.against.length, 2); }
  const v = Debate.view(sh, d, t);
  assert.deepEqual(v.topics.filter((x) => x.used).map((x) => x.text), ['Ghosting should be acceptable', 'Ice should be banned']);
  assert.equal(Debate.next(sh, d, t).cue, true, 'final results up: GO moves the cue list');
  // back from the recap and on to another round: the recap doesn't count a round twice
  const back = run(sh, [{ op: 'draw' }, ...ROUND, { op: 'next-round' }, ...second, { op: 'final' }, { op: 'unfinal' }, { op: 'final' }], seeded(5)).d;
  assert.equal(back.history.length, 2);
});

test('the cue engine carries the debate: GO-free steps, S5 on a speech, reset starts over', () => {
  const sh = Object.assign(show(), { cast: [], cues: [{ id: '301', title: 'The debates', screen: { type: 'debate' } }] });
  let s = Engine.initial(sh, 1e12);
  s = Engine.reduce(sh, s, { type: 'go' }, 1e12 + 1000).state;
  const step = (a, t) => { const r = Engine.reduce(sh, s, Object.assign({ type: 'debate' }, a), t, seeded(2)); assert.equal(r.error, undefined, r.error); s = r.state; };
  step({ op: 'draw' }, 1e12 + 2000);
  step({ op: 'topic', text: 'Ice should be banned' }, 1e12 + 3000);
  step({ op: 'reveal' }, 1e12 + 4000); step({ op: 'flip' }, 1e12 + 5000); step({ op: 'side', side: 'for' }, 1e12 + 10500); step({ op: 'speak' }, 1e12 + 10600); step({ op: 'clock' }, 1e12 + 10650);
  assert.equal(s.debate.speech.secs, 30);
  s = Engine.reduce(sh, s, { type: 'safety', id: 'S5' }, 1e12 + 11000).state;
  assert.equal(s.debate.speech.secs, 60, 'S5 adds its 30 s to the speech');
  const v = Engine.view(sh, s, 1e12 + 11000);
  assert.equal(v.debate.speech.label, 'Green opener');
  assert.equal(Engine.reduce(sh, s, { type: 'reset' }, 1e12 + 12000).state.debate.phase, 'ready');
});

test('a debate night needs no cast, host code or audience link, and runs offline; its references are checked', () => {
  const r = ShowFile.load(path.join(ROOT, 'shows/lesser-evil-night/show.json'));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.show.online, false);
  assert.ok(r.show.debate.topics.length >= 40, 'the night has the hard and absurd topics');
  assert.equal(ShowFile.load(path.join(ROOT, 'shows/sample-show/show.json')).show.online, true, 'the Vessels night still goes online');
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'shows/lesser-evil-night/show.json'), 'utf8'));
  const check = (mut) => { const o = JSON.parse(JSON.stringify(base)); mut(o); return ShowFile.check(o, ROOT, () => true).errors.join(' | '); };
  assert.match(check((o) => { delete o.debate; }), /debate cue needs the show's "debate" section/);
  assert.match(check((o) => { o.debate.music.debate = 7; }), /no track has that button/);
  assert.match(check((o) => { o.debate.sounds.coin = 9; }), /no stinger has that number/);
  assert.match(check((o) => { o.debate.times.opener = 2; }), /whole seconds/);
  assert.match(check((o) => { o.cues[0].music = 12; }), /track button/);
  // a Vessels night still needs its cast
  assert.match(check((o) => { o.cues.push({ id: '610', title: 'MVP', screen: { type: 'mvp' } }); }), /"cast" is empty/);
});

// the projector: green For on the left, purple Against on the right, the coin, the clock, the recap
const ctx = { window: {}, document: { currentScript: null } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'renderer/shared/screens.js'), 'utf8'), ctx);
const S = ctx.window.VesselsScreens;
const draw = (d, now) => {
  const stage = { classList: { toggle() {} }, querySelectorAll: () => [] };
  S.render(stage, { now, show: show({ cast: [], audience: {} }), state: { debate: d }, view: { current: { id: '301', screen: { type: 'debate', theme: 'lesser-evil' } } } });
  return stage.innerHTML;
};

test('the projector draws each moment of a round, For green on the left', () => {
  assert.equal(S.TOSS_MS, Debate.TOSS_MS, 'the coin lands when the console expects it to');
  const sh = show(), rng = seeded(9);
  const at = (n) => run(sh, [{ op: 'draw' }, ...ROUND].slice(0, n), rng);
  assert.match(draw(Debate.initial(), 0), /scr debate ready le/);
  let { d, t } = at(1);
  assert.match(draw(d, t), /The debaters/);
  ({ d, t } = run(sh, [{ op: 'draw' }, ...ROUND].slice(0, 4), seeded(9)));
  const toss = draw(d, t);
  assert.match(toss, /class="dcoin" style="--end:(1800|1980)deg/);
  assert.equal(toss.includes(`--end:${1800 + (d.toss.winner ? 180 : 0)}deg`), true, 'the coin lands on the winners');
  ({ d, t } = run(sh, [{ op: 'draw' }, ...ROUND].slice(0, 6), seeded(9)));
  const sp = draw(d, t);
  const g = sp.indexOf('dside green'), p = sp.indexOf('dside purple');
  assert.ok(g > 0 && p > g, 'green (For) before purple (Against)');
  assert.match(sp, /dside green live/); assert.match(sp, /dside purple dim/);
  assert.match(sp, /<div class="dpart">Opening<\/div><div class="dclock">Get ready<\/div>/, 'their screen, the clock waiting at full time');
  ({ d, t } = run(sh, [{ op: 'draw' }, ...ROUND.slice(0, 5), { op: 'clock' }], seeded(9)));
  assert.match(draw(d, t), /<div class="dpart">Opening<\/div><div class="dclock" data-debate-end=/, 'GO: the countdown');
  ({ d, t } = run(sh, [{ op: 'draw' }, ...ROUND], seeded(9)));
  const won = draw(d, t);
  assert.match(won, /dside green win"><div class="dwin">Winner/);
  assert.match(won, /win the round/);
  const fin = run(sh, [{ op: 'draw' }, ...ROUND, { op: 'final' }], seeded(9));
  const rec = draw(fin.d, fin.t);
  assert.match(rec, /Tonight’s winners/);
  assert.match(rec, /<span class="dr-t">Ghosting should be acceptable<\/span><span class="dr-w green">/);
  assert.match(rec, /<span class="dr-s green">For<\/span>/);
});

test('the debate night wears green and purple; a show without the palette keeps Lesser Evil red and blue', () => {
  const paint = (palette) => {
    const cls = new Set();
    const stage = { classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); } }, querySelectorAll: () => [] };
    S.render(stage, { now: 0, show: show({ cast: [], audience: {}, palette }), state: { debate: Debate.initial() },
      view: { current: { id: '301', screen: { type: 'debate', theme: 'lesser-evil' } } } });
    return { gp: cls.has('gp'), html: stage.innerHTML };
  };
  const g = paint('green-purple'), rb = paint(undefined);
  assert.equal(g.gp, true);
  assert.match(g.html, /<div class="led"><main class="screen screen--waiting-for-the-draw/, 'the green and purple night gets the design’s screens');
  assert.equal(rb.gp, false);
  assert.match(rb.html, /lesser_evil_logo\.svg/);
  assert.doesNotMatch(rb.html, /class="led"/);
  const logo = fs.readFileSync(path.join(ROOT, 'renderer/assets/lesser_evil_logo_gp.svg'), 'utf8');
  assert.doesNotMatch(logo, /#004aad|#ff5757/i, 'no red or blue left in the green and purple logo');
  assert.equal(ShowFile.load(path.join(ROOT, 'shows/lesser-evil-night/show.json')).show.palette, 'green-purple');
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'shows/lesser-evil-night/show.json'), 'utf8'));
  assert.match(ShowFile.check(Object.assign(base, { palette: 'red' }), ROOT, () => true).errors.join(), /"palette" is "green-purple"/);
});

test('the Against wording: "should" becomes "should not"; the operator can type both sides of their own topic', () => {
  assert.equal(Debate.negate('Everyone should wake at 3am'), 'Everyone should not wake at 3am');
  assert.equal(Debate.negate('All apps must close at 8pm sharp'), 'All apps must not close at 8pm sharp');
  assert.equal(Debate.negate('Cereal is a soup'), 'Cereal is not a soup');
  assert.equal(Debate.negate('Pineapple belongs on pizza'), 'Pineapple belongs on pizza', 'no verb it knows: the same words');
  const sh = show();
  let { d, t } = run(sh, [{ op: 'draw' }, { op: 'topic', text: 'Ghosting should be acceptable' }], seeded(3));
  assert.equal(d.against, 'Ghosting should not be acceptable');
  let r = Debate.reduce(sh, d, { op: 'custom', for: '  Pineapple belongs on pizza ', against: 'Pineapple does not belong on pizza' }, t + 1000);
  assert.equal(r.error, undefined);
  assert.deepEqual([r.state.topic, r.state.against, r.state.custom], ['Pineapple belongs on pizza', 'Pineapple does not belong on pizza', true]);
  r = Debate.reduce(sh, d, { op: 'custom', for: 'Dogs should vote', against: '' }, t + 1000);
  assert.equal(r.state.against, 'Dogs should not vote', 'a blank Against box: worked out from For');
  assert.match(Debate.reduce(sh, d, { op: 'custom', for: '  ' }, t + 1000).error, /Type the topic/);
  // revealed: it can still change; after the toss it can't
  const up = run(sh, [{ op: 'draw' }, { op: 'custom', for: 'Dogs should vote' }, { op: 'reveal' }], seeded(3));
  assert.equal(up.d.phase, 'topic');
  const tossed = Debate.reduce(sh, up.d, { op: 'flip' }, up.t + 1000, seeded(1));
  assert.match(Debate.reduce(sh, tossed.state, { op: 'custom', for: 'Cats should vote' }, up.t + 2000).error, /once the coin is tossed/);
  // the recap keeps the For wording
  const fin = run(sh, [{ op: 'draw' }, { op: 'custom', for: 'Dogs should vote', against: 'Dogs should never vote' }, { op: 'reveal' }, { op: 'flip' },
    { op: 'side', side: 'for', wait: 6000 }, { op: 'speak' }, { op: 'speak' }, { op: 'speak' }, { op: 'speak' }, { op: 'cheer' }, { op: 'win', side: 'against' }, { op: 'final' }], seeded(3));
  assert.equal(fin.d.history[0].topic, 'Dogs should vote');
});

test('green and purple: the design’s screens, the chase lands on the toss winners, each speech reads its own side', () => {
  const sh = show({ cast: [], audience: {}, palette: 'green-purple' });
  const paint = (d, now) => {
    const stage = { classList: { toggle() {} }, querySelectorAll: () => [] };
    S.render(stage, { now, show: sh, state: { debate: d }, view: { current: { id: '301', screen: { type: 'debate', theme: 'lesser-evil' } } } });
    return stage.innerHTML;
  };
  const steps = [{ op: 'draw' }, { op: 'custom', for: 'Everyone should wake at 3am', against: '' }, { op: 'reveal' }, { op: 'flip' }];
  let { d, t } = run(sh, steps.slice(0, 2), seeded(4));
  assert.match(paint(d, t), /screen--the-debaters/);
  ({ d, t } = run(sh, steps.slice(0, 3), seeded(4)));
  assert.match(paint(d, t), /class="motion"><span class="motion__q">“<\/span>Everyone should wake at 3am/);
  ({ d, t } = run(sh, steps, seeded(4)));
  const chase = paint(d, t), w = d.toss.winner;
  assert.match(chase, /anim-chase/);
  const second = chase.indexOf('chase__pair--second'), pairB = chase.indexOf('faceoff__pair--b');
  assert.equal(second > pairB, w === 1, 'the chase ends on the toss winners');
  const landed = paint(d, t + Debate.TOSS_MS);
  assert.match(landed, /anim-chosen/);
  assert.match(landed, new RegExp(`faceoff__pair--solo chase__pair is-won">.*${d.pairs[w][0]}`)); assert.doesNotMatch(landed, new RegExp(`>${d.pairs[1 - w][0]}<`), 'only the winners');
  assert.match(landed, /win the toss/);
  const wt = run(sh, [...steps, { op: 'side', side: 'for', wait: 6000 }, { op: 'speak' }], seeded(4));
  assert.match(paint(wt.d, wt.t), /is-speaking">[\s\S]*class="clock is-ready">Get ready</, 'before GO: Get ready, no countdown');
  const sp = run(sh, [...steps, { op: 'side', side: 'for', wait: 6000 }, { op: 'speak' }, { op: 'clock' }], seeded(4));
  const g = paint(sp.d, sp.t);
  assert.match(g, /screen--for-opening/);
  assert.match(g, /Everyone <span class="stance stance--for">should<\/span> wake at 3am/);
  assert.match(g, /data-led-end="\d+" data-led-total="30000"/);
  assert.match(g, /OPENING STATEMENT/);
  const pu = run(sh, [...steps, { op: 'side', side: 'for', wait: 6000 }, { op: 'speak' }, { op: 'speak' }, { op: 'clock' }], seeded(4));
  assert.match(paint(pu.d, pu.t), /Everyone should <span class="stance stance--against">not<\/span> wake at 3am/);
  assert.match(paint(pu.d, pu.t + 31000), /class="clock is-low is-zero">TIME’S UP!</, 'time up');
  const won = run(sh, [...steps, { op: 'side', side: 'for', wait: 6000 }, { op: 'speak' }, { op: 'speak' }, { op: 'speak' }, { op: 'speak' }, { op: 'cheer' }, { op: 'win', side: 'against' }], seeded(4));
  const wh = paint(won.d, won.t);
  assert.match(wh, /side side--against is-lit is-winner"><div class="badge">/);
  assert.doesNotMatch(wh, /side side--for/, "only the winners on the winner screen"); assert.match(wh, /versus--champ/);
});

test('the console tabs: back and forward to any step the round has reached, keeping what was decided', () => {
  const sh = show();
  const full = [{ op: 'draw' }, { op: 'topic', text: 'Ghosting should be acceptable' }, { op: 'reveal' }, { op: 'flip' }, { op: 'side', side: 'for', wait: 6000 },
    { op: 'speak' }, { op: 'speak' }, { op: 'speak' }, { op: 'speak' }, { op: 'cheer' }, { op: 'win', side: 'against' }];
  let { d, t } = run(sh, full, seeded(5));
  const go = (step, extra) => { const r = Debate.reduce(sh, d, Object.assign({ op: 'goto', step }, extra), (t += 1000), seeded(6)); assert.equal(r.error, undefined, r.error); d = r.state; return d; };
  assert.deepEqual(Debate.view(sh, d, t).reach, [true, true, true, true, true, true, true, true]);
  go(5); assert.equal(d.phase, 'cheer'); assert.equal(d.winner, 'against', 'the winner is kept for going forward again');
  go(4); assert.equal(d.phase, 'speech'); assert.equal(d.speech.n, 3, 'back from the vote: the last speech');
  go(4, { n: 1 }); assert.equal(d.speech.n, 1);
  go(2); assert.equal(d.phase, 'toss'); assert.equal(Debate.view(sh, d, t).tossLanded, true, 'the toss as it landed');
  go(1); assert.equal(d.phase, 'topic');
  go(6); assert.equal(d.phase, 'won');
  go(7); assert.equal(d.phase, 'final'); assert.equal(d.history.length, 1);
  go(3); assert.equal(d.phase, 'sides'); assert.equal(d.history.length, 0, 'undecided again: off the recap');
  const played = Object.values(d.played).reduce((a, b) => a + b, 0);
  go(0); assert.equal(d.phase, 'ready'); assert.equal(d.round, 0, 'back before the draw: the round undone');
  assert.equal(Object.values(d.played).reduce((a, b) => a + b, 0), played - 4, 'the four go back in the pool');
  assert.match(Debate.reduce(sh, d, { op: 'goto', step: 4 }, t + 1000).error, /Toss the coin/);
  assert.deepEqual(Debate.view(sh, d, t).reach, [true, false, false, false, false, false, false, false]);
  // a fresh toss when there wasn't one: the chase plays
  ({ d, t } = run(sh, full.slice(0, 3), seeded(5)));
  go(2); assert.equal(Debate.view(sh, d, t).tossLanded, false);
});

test('a topic is a question with two positions: the question is the headline, each speech shows its own side', () => {
  const sh = show({ cast: [], audience: {}, palette: 'green-purple', debate: { names: NAMES, topics: [{ q: 'Should pineapple go on pizza?', for: 'Pineapple belongs on pizza', against: 'Pineapple does NOT belong on pizza', bank: 'classic' }] } });
  const paint = (d, now) => {
    const stage = { classList: { toggle() {} }, querySelectorAll: () => [] };
    S.render(stage, { now, show: sh, state: { debate: d }, view: { current: { id: '301', screen: { type: 'debate', theme: 'lesser-evil' } } } });
    return stage.innerHTML;
  };
  assert.equal(Debate.topics(sh)[0].q, 'Should pineapple go on pizza?');
  const steps = [{ op: 'draw' }, { op: 'topic', text: 'Pineapple belongs on pizza' }, { op: 'reveal' }, { op: 'flip' }, { op: 'side', side: 'for', wait: 6000 }];
  let { d, t } = run(sh, steps.slice(0, 3), seeded(2));
  assert.equal(d.against, 'Pineapple does NOT belong on pizza');
  assert.match(paint(d, t), /<p class="motion">Should pineapple go on pizza\?<\/p>/);
  ({ d, t } = run(sh, steps, seeded(2)));
  const sides = paint(d, t);
  assert.match(sides, /round-head[^>]*><p class="topic">Should pineapple go on pizza\?/);
  assert.match(sides, /sides__pos"><span>Pineapple <span class="stance stance--for">belongs<\/span> on pizza/);
  assert.match(sides, /sides__pos"><span>Pineapple does <span class="stance stance--against">NOT<\/span> belong on pizza/);
  ({ d, t } = run(sh, [...steps, { op: 'speak' }, { op: 'speak' }], seeded(2)));
  assert.match(paint(d, t), /<p class="topic">Pineapple does <span class="stance stance--against">NOT<\/span> belong on pizza/);
  const fin = run(sh, [...steps, { op: 'speak' }, { op: 'speak' }, { op: 'speak' }, { op: 'speak' }, { op: 'cheer' }, { op: 'win', side: 'for' }, { op: 'final' }], seeded(2));
  assert.match(paint(fin.d, fin.t), /recap__topic">Should pineapple go on pizza\?/);
  // your own: the question too
  const c = run(sh, [{ op: 'draw' }, { op: 'custom', question: 'Is cereal a soup?', for: 'Cereal is a soup', against: '' }], seeded(2)).d;
  assert.deepEqual([c.question, c.topic, c.against], ['Is cereal a soup?', 'Cereal is a soup', 'Cereal is not a soup']);
});

test('choosing the four: chosen seats keep their partners, blank seats are drawn, and the four can be changed before the toss', () => {
  const sh = show();
  let d = Debate.initial(), t = 1e12;
  const step = (a, rng) => { const r = Debate.reduce(sh, d, a, (t += 1000), rng || seeded(8)); if (!r.error) d = r.state; return r; };
  assert.equal(step({ op: 'pick', pairs: [['Ava', 'Bram'], ['Cleo', 'Dev']] }).error, undefined);
  assert.deepEqual(d.pairs, [['Ava', 'Bram'], ['Cleo', 'Dev']]);
  assert.equal(d.round, 1); assert.equal(d.phase, 'drawn');
  assert.deepEqual(['Ava', 'Bram', 'Cleo', 'Dev'].map((n) => d.played[n]), [1, 1, 1, 1]);
  // change them before the toss: some chosen, the rest drawn from those who haven't gone
  assert.equal(step({ op: 'pick', pairs: [['Ava', ''], ['', 'gia']] }).error, undefined);
  assert.equal(d.pairs[0][0], 'Ava'); assert.equal(d.pairs[1][1], 'Gia', 'names match whatever the case');
  const drawn = [d.pairs[0][1], d.pairs[1][0]];
  assert.ok(drawn.every((n) => n && !['Ava', 'Gia'].includes(n)) && drawn[0] !== drawn[1], 'the empty seats are drawn from the rest');
  assert.equal(d.played.Bram, 0, 'the old four go back in the pool');
  assert.match(step({ op: 'pick', pairs: [['Ava', 'Ava'], ['', '']] }).error, /two seats/);
  assert.match(step({ op: 'pick', pairs: [['Zed', ''], ['', '']] }).error, /isn't on the list/);
  // all random is a normal draw; after the toss it's too late
  step({ op: 'topic', text: 'Ice should be banned' }); step({ op: 'reveal' }); step({ op: 'flip' });
  assert.match(step({ op: 'pick', pairs: [['Ava', 'Bram'], ['Cleo', 'Dev']] }).error, /before the coin toss/);
});

test('the cheer: highlight one side (again: both), only while the room is cheering', () => {
  const sh = show();
  let { d, t } = run(sh, [{ op: 'draw' }, ...ROUND.slice(0, 8)], seeded(5));
  assert.equal(d.phase, 'speech');
  assert.match(Debate.reduce(sh, d, { op: 'highlight', side: 'for' }, t).error, /cheering/);
  const step = (a) => { const r = Debate.reduce(sh, d, a, (t += 1000)); assert.equal(r.error, undefined, r.error); d = r.state; };
  step({ op: 'cheer' }); assert.equal(d.hl, null);
  step({ op: 'highlight', side: 'for' }); assert.equal(d.hl, 'for');
  step({ op: 'highlight', side: 'against' }); assert.equal(d.hl, 'against');
  step({ op: 'highlight', side: 'against' }); assert.equal(d.hl, null, 'the same side again: both');
  step({ op: 'highlight', side: 'for' }); step({ op: 'highlight' }); assert.equal(d.hl, null, 'Show both');
});

test('a minute to prepare: GO puts it before the openings and before the closings', () => {
  const sh = show();
  let { d, t } = run(sh, [{ op: 'draw' }, ...ROUND.slice(0, 4)], seeded(6));
  assert.equal(d.phase, 'sides');
  const go = () => { const nx = Debate.next(sh, d, t); const r = Debate.reduce(sh, d, { op: nx.action }, (t += 1000)); assert.equal(r.error, undefined, r.error); d = r.state; return nx; };
  assert.equal(go().action, 'prep'); assert.equal(d.phase, 'prep'); assert.equal(d.prep.part, 'opener');
  assert.equal(d.prep.start, null, 'Get ready first'); assert.equal(Debate.view(sh, d, t).prep.endsAt, null);
  assert.equal(Debate.next(sh, d, t).action, 'clock', 'GO starts the minute');
  const stage = { classList: { toggle() {} }, querySelectorAll: () => [] };
  S.render(stage, { now: t, show: sh, state: { debate: d }, view: { current: { id: '301', screen: { type: 'debate', theme: 'lesser-evil' } } } });
  assert.match(stage.innerHTML, /prepare their opening argument<span>Get ready<\/span>/);
  go(); assert.ok(d.prep.start); assert.match(Debate.reduce(sh, d, { op: 'clock' }, t).error, /already running/);
  const v = Debate.view(sh, d, t); assert.equal(v.prep.secs, 60); assert.equal(v.prep.endsAt, d.prep.start + 60000);
  d = Debate.reduce(sh, d, { op: 'extend' }, t).state; assert.equal(d.prep.secs, 75, '+15 s works on prep too');
  assert.match(Debate.next(sh, d, t).label, /Green opener/);
  go(); assert.equal(d.phase, 'speech'); assert.equal(d.speech.n, 0);
  go(); go(); go(); assert.equal(d.speech.n, 1); assert.ok(d.speech.start);   // clock, purple opener, clock
  assert.match(Debate.next(sh, d, t).label, /prepare the closings/);
  go(); assert.equal(d.phase, 'prep'); assert.equal(d.prep.part, 'closer'); assert.equal(d.prep.start, null);
  go(); assert.ok(d.prep.start, 'the closings\' minute starts on GO');
  go(); assert.equal(d.speech.n, 2, 'then the green closer');
  // the Speeches tab from before lands on the openings' prep
  ({ d, t } = run(sh, [{ op: 'draw' }, ...ROUND.slice(0, 4)], seeded(6)));
  d = Debate.reduce(sh, d, { op: 'goto', step: 4 }, t + 1000).state;
  assert.equal(d.phase, 'prep'); assert.equal(d.prep.part, 'opener');
});
