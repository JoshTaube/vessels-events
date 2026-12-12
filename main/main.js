// Vessels Events: the show launcher's main process. It owns the night: the show file, the cue engine's state, the two
// windows (the operator console on the laptop, the audience display full screen on the projector) and saving it all,
// so a restart resumes on the same cue. The windows only render what they're sent and send commands back.
//
// Phase 2: the night goes online (main/night.js). The two games run inside the audience display, hosted from the
// laptop's own web server (main/server.js); the cast phones check in and follow the show; the audience votes on /vote.
// Phase 4: the music (main/music.js, played by a hidden window) and the Stream Deck (main/deck.js: system-wide keys).
//
// Command line (handy for rehearsal and the smoke test): --show=<file> loads that show file; --user-data=<dir> keeps
// settings and saved state somewhere else; --fresh ignores any saved position; --display=none never takes a screen;
// --offline never touches the event database (no games, no phones, no votes: the Phase 1 launcher); --mute plays
// everything silently (the tests); --no-deck leaves the Stream Deck's keys to other apps.
'use strict';

const { app, BrowserWindow, ipcMain, screen, dialog, Menu, webFrameMain, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const Engine = require('../src/cue-engine.js');
const ShowFile = require('../src/show-file.js');
const Displays = require('./displays.js');
const Store = require('./store.js');
const QR = require('../src/qr.js');
const EV = require('./ev.js');
const Night = require('./night.js');
const Server = require('./server.js');
const Music = require('./music.js');
const Deck = require('./deck.js');
const Debate = require('../src/debate.js');

const arg = (k) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : null; };
const MUTE = process.argv.includes('--mute');   // the tests: everything plays, nothing is heard
if (arg('user-data')) app.setPath('userData', path.resolve(arg('user-data')));
if (!app.requestSingleInstanceLock()) app.exit(0);

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'web', '_site');                  // the event build (web/build-event.js)
const PROD = path.resolve(ROOT, '..', 'Vessels_6_12');         // production: the TVs' media only (see server.js)
let store, settings;
let show = null, state = null, problems = { errors: [], warnings: [], file: null };
let consoleWin = null, displayWin = null, projector = null;   // projector: the Electron display the audience sees, or null
let night = null, web = null, siteProblem = null;              // the online side (for this show); the TVs' web server
let nightAll = null;                                           // the online side, made once at startup (unless offline)
let audioWin = null, music = null;                             // the music: its hidden player window and its model
const deck = { test: false, last: null, failed: [] };          // the Stream Deck: test mode, the last key heard, keys we couldn't take

// The event database: config/event.local.json (the operator key lives there and never leaves this process).
function eventConfig() {
  if (process.argv.includes('--offline')) return null;
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'event.local.json'), 'utf8')); } catch (e) { return null; }
}

// ---------------------------------------------------------------------------------------------
// The show
function loadShow(file, opts) {
  const r = ShowFile.load(file);
  problems = { errors: r.errors, warnings: r.warnings, file };
  if (!r.show) { broadcast(); return false; }   // a bad file never replaces a good one mid-show
  show = r.show;
  // the debaters typed in on the console (saved per show file, beside the launcher's state rather than in the show
  // file, so updating the show never loses them): they replace the show file's list
  const typed = store.read('debaters.json', {})[show.file];
  if (show.debate && Array.isArray(typed)) show.debate.names = typed.slice();
  // the topics added, changed or taken off on the console (topics.json, the same way)
  applyTopicStore();
  // the audience QR, made here once (works offline). A night with no phones (the debate night) has none
  show.audience.qr = show.online ? QR.svg(show.audience.url) : null;
  settings.showFile = show.file; store.write('settings.json', settings);
  const saved = !(opts && opts.fresh) && store.read('state.json', null);
  const now = Date.now();
  if (saved && saved.file === show.file && saved.fingerprint === show.fingerprint && saved.state) {
    state = Object.assign({ phones: {} }, saved.state);
    state.flash = { text: state.started ? `Resumed on cue ${show.cues[state.i] ? show.cues[state.i].id : ''}` : 'Show loaded', at: now };
  } else {
    state = Engine.initial(show, now);
    state.flash = { text: 'Show loaded', at: now };
  }
  save(true);
  // the online side only for a night that uses it: a debate night never registers rooms or polls the database
  if (nightAll && !show.online) nightAll.stop();
  night = nightAll && show.online ? nightAll : null;
  if (night) { night.attach(show); night.setContext(state, curCue()); }
  if (music) music.setBank(show.music);
  broadcast();
  return true;
}
const curCue = () => (show && state && state.started ? Engine.view(show, state, Date.now()).current : null);
function save(now) {
  if (!show || !state) return;
  const data = { file: show.file, fingerprint: show.fingerprint, savedAt: Date.now(), state };
  if (now) store.flush('state.json', data); else store.later('state.json', data);
}
function act(action) {
  if (!show) return { error: 'Load a show file first' };
  // the night may hold GO: Core Vessels' vote needs its shortlist, and the game at its vote
  if ((action.type === 'go' || (action.type === 'jump' && !action.force)) && night && !(state.safety && state.safety.full)) {
    const step = action.type === 'go' ? Engine.nextStep(show, state) : { i: show.cues.findIndex((c) => c.id === String(action.cue)) };
    const why = step && step.i >= 0 && night.preflight(show.cues[step.i]);
    if (why) { broadcast({ error: why }); return { error: why }; }
  }
  // S5 adds time to the open audience vote too (a Lesser Evil ballot has no cue timer of its own)
  if (action.type === 'safety' && action.id === 'S5' && night && night.voteOpen()) {
    const secs = action.secs || Engine.EXTEND_SECS;
    night.extendVote(secs);
    if (!state.timer) { state.flash = { text: `+${secs} s on the vote`, at: Date.now() }; broadcast(); return { ok: true }; }
  }
  const before = curCue(), dBefore = state.debate;
  const r = Engine.reduce(show, state, action, Date.now());
  if (r.error) { if (action.type !== 'phones') broadcast({ error: r.error }); return { error: r.error }; }
  state = r.state;
  save();
  debateEffects(dBefore, state.debate, action);
  if (['go', 'back', 'jump'].includes(action.type)) cueMusic(before, curCue());
  if (night) {
    if (action.type === 'reset') night.reset();
    const after = curCue();
    night.setContext(state, after);
    if (['go', 'back', 'jump', 'reset'].includes(action.type)) night.cueChanged(before, after, state).catch((e) => console.error('cue change:', e));
  }
  broadcast();
  return { ok: true };
}

// The debate night plays its own music and sounds as it goes (show.debate.music: track buttons; .sounds: stingers):
// the setup bed from the draw, the openers' bed from the first speech, the closers' from the first closer, the voting
// bed while the room cheers, the lobby once a winner is crowned, the
// champion music under the final results; the topic, the coin, a speaker's time running out and the winner's sting.
function debateEffects(a, b, action) {
  if (!music || !show || !show.debate || !b) return;
  const m0 = show.debate.music || {}, snd = show.debate.sounds || {};
  // setup: the draw to the sides; opener: from the first opener; closer: from the first closer; vote: the cheering (each
  // left out: the one before carries on). An older show file's "debate" track is both, and its setup is the lobby
  const sp0 = m0.speech || (m0.setup ? null : m0.debate);
  const m = { lobby: m0.lobby, setup: m0.setup || m0.lobby, opener: m0.opener || sp0, closer: m0.closer || m0.opener || sp0, vote: m0.vote, champion: m0.champion };
  const speechBed = (s) => (s && s.n >= 2 ? m.closer : m.opener) || m.setup;
  const prepBed = (p) => (p && p.part === 'closer' ? m.closer : m.opener) || m.setup;   // each speech bed starts with its minute of prep
  const pa = a ? a.phase : 'ready', pb = b.phase;
  const track = (n) => { if (n) music.play(n); };
  const sting = (n) => { if (n) music.stinger(n); };
  if (action && action.op === 'goto') {
    if (pb !== pa) track({ ready: m.lobby, drawn: m.setup, topic: m.setup, toss: m.setup, sides: m.setup, prep: prepBed(b.prep), speech: speechBed(b.speech), cheer: m.vote || m.closer || m.setup, won: m.lobby, final: m.champion }[pb]);
    else if (pb === 'speech' && a && a.speech && a.speech.n !== b.speech.n) track(speechBed(b.speech));
    if (pb === 'toss' && Date.now() - b.toss.at < 1000) { sting(snd.coin); setTimeout(() => broadcast(), Debate.TOSS_MS); }
  } else if (pb !== pa || (a && b.round !== a.round)) {
    if (pb === 'drawn' && (pa === 'ready' || pa === 'won')) track(m.setup);
    else if (pb === 'topic' && pa === 'drawn') sting(snd.topic);
    else if (pb === 'toss') { sting(snd.coin); setTimeout(() => broadcast(), Debate.TOSS_MS); }   // the coin lands: GO's line changes
    else if (pb === 'prep') track(prepBed(b.prep));   // the openers' prep starts Sudden Death, the closings' prep the Final
    else if (pb === 'speech' && (pa === 'sides' || pa === 'prep')) track(speechBed(b.speech));   // (already on from the prep: it carries on)
    else if (pb === 'cheer') track(m.vote);   // the room cheers over the voting bed
    else if (pb === 'won' && pa === 'cheer') { sting(snd.win); track(m.lobby); }
    else if (pb === 'final') track(m.champion);
  }
  // the closers: the final bed takes over from the openers' one
  if (!(action && action.op === 'goto') && pb === 'speech' && pa === 'speech' && a.speech && a.speech.n < 2 && b.speech.n >= 2) track(speechBed(b.speech));
  // a speaker's time running out: the time sound, once, when the clock hits zero (moved on before then: none)
  clearTimeout(debateEffects.t);
  const sp = (pb === 'speech' && b.speech) || (pb === 'prep' && b.prep);   // a speech's clock, or the prep's
  if (sp && sp.start && snd.time) {
    const left = sp.start + sp.secs * 1000 - Date.now();
    if (left > 0) { if (music) music.prime(snd.time); debateEffects.t = setTimeout(() => sting(snd.time), left); }   // primed: it hits as TIME'S UP appears
  }
}
// a cue's own track on entry ("music": a button): it crossfades over what's playing, the same track keeps going
function cueMusic(before, after) {
  if (!music || !after || !after.music || (before && before.id === after.id)) return;
  const r = music.play(after.music);
  if (r && r.error) broadcast({ error: r.error });
}
// GO on a debate cue: the debate's next step; once the final results are up, the next cue
function debateGo() {
  const nx = Engine.view(show, state, Date.now()).debate.next;
  if (nx.cue) return null;
  if (nx.why) { broadcast({ error: nx.why }); return { error: nx.why }; }
  return act({ type: 'debate', op: nx.action });
}
// The debaters, typed in on the night: add (one or several, commas or new lines), take one off, or clear the list.
// Saved at once (debaters.json in the launcher's data folder, per show file) and back on the next start.
function debaters(cmd) {
  if (!show || !show.debate) return { error: 'This show has no debates' };
  const d = state.debate || {}, list = show.debate.names.slice(), has = (n) => list.some((x) => x.toLowerCase() === n.toLowerCase());
  const busy = new Set(['drawn', 'topic', 'toss', 'sides', 'speech', 'cheer'].includes(d.phase) ? [].concat(...(d.pairs || [])) : []);
  let flash;
  if (cmd.op === 'add') {
    const add = [].concat(cmd.names || []).join('\n').split(/[\n,]+/).map((n) => n.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!add.length) return broadcast({ error: 'Type a name first' }), { error: 'Type a name first' };
    const fresh = [], dup = [];
    for (const n of add) { if (n.length > 30) return broadcast({ error: `Keep names under 30 letters (${n.slice(0, 30)}…)` }), { error: 'too long' }; (has(n) ? dup : fresh).push(n); if (!has(n)) list.push(n); }
    flash = fresh.length ? `Added ${fresh.join(', ')}` + (dup.length ? ` (${dup.join(', ')} already in)` : '') : `${dup.join(', ')} already in`;
  } else if (cmd.op === 'remove') {
    const n = list.find((x) => x === cmd.name);
    if (!n) return { error: 'No such name' };
    if (busy.has(n)) { const e = `${n} is debating this round: finish it (or redraw) first`; broadcast({ error: e }); return { error: e }; }
    list.splice(list.indexOf(n), 1); flash = `Took ${n} off the list`;
  } else if (cmd.op === 'clear') {
    const keep = list.filter((n) => busy.has(n));
    list.length = 0; list.push(...keep);
    flash = keep.length ? `List cleared (kept ${keep.join(', ')}: debating now)` : 'List cleared';
  } else return { error: 'add, remove or clear' };
  show.debate.names = list;
  const all = store.read('debaters.json', {}); all[show.file] = list; store.write('debaters.json', all);
  state.flash = { text: flash, at: Date.now() };
  save(); broadcast();
  return { ok: true };
}
// a topic added on the console, any time (even mid-debate): onto the list at once, saved for the next start
// the topics changed on the console, any time (even mid-debate), saved per show file in topics.json:
//   { added: [topic], edits: { "the show file's For line": topic }, removed: ["the show file's For line"] }
// (an older save is just the added list). The show file itself is never touched.
const topicStore = () => { const v = store.read('topics.json', {})[show.file]; return Array.isArray(v) ? { added: v, edits: {}, removed: [] } : Object.assign({ added: [], edits: {}, removed: [] }, v || {}); };
const topicSave = (tj) => { const all = store.read('topics.json', {}); all[show.file] = tj; store.write('topics.json', all); };
const tidyTopic = (v) => String(v || '').replace(/\s+/g, ' ').trim();
const topicText = (t) => String((typeof t === 'string' ? t : t && (t.for || t.text)) || '').trim();   // as the debate's own list reads it
function applyTopicStore() {   // at load: the show file's topics, edited and removed as saved, then the added ones
  if (!show.debate) return;
  const tj = topicStore(), out = [];
  for (const t of show.debate.topics || []) {
    const key = topicText(t); if (!key || tj.removed.includes(key)) continue;
    const e = tj.edits[key];
    out.push(Object.assign({}, e || (typeof t === 'string' ? { for: t } : t), { _key: key }));
  }
  const have = new Set(out.map((t) => topicText(t).toLowerCase()));
  for (const a of tj.added) if (a && a.for && !have.has(topicText(a).toLowerCase())) { out.push(Object.assign({}, a, { _added: true })); have.add(topicText(a).toLowerCase()); }
  show.debate.topics = out;
}
// a topic from the console's form: { question, for, against } checked and tidied (or an error)
function topicFrom(cmd, except) {
  const f = tidyTopic(cmd.for), q = tidyTopic(cmd.question), a = tidyTopic(cmd.against);
  if (!f) return { error: 'Type the For position first' };
  if (f.length > 120 || q.length > 120 || a.length > 120) return { error: 'Keep the topic under 120 characters' };
  if (Debate.topics(show).some((t) => t.text.toLowerCase() === f.toLowerCase() && t.text !== except)) return { error: 'That topic is already on the list' };
  const t = { for: f };
  if (q) t.q = q;
  if (a && a.toLowerCase() !== f.toLowerCase()) t.against = a;
  return { t };
}
const inPlay = (text) => { const d = state.debate || {}; return d.topic === text && ['drawn', 'topic', 'toss', 'sides', 'prep', 'speech', 'cheer'].includes(d.phase); };
function topicChanged(flash) { state.flash = { text: flash, at: Date.now() }; save(); broadcast(); return { ok: true }; }
function addTopic(cmd) {
  if (!show || !show.debate) return { error: 'This show has no debates' };
  const r = topicFrom(cmd); if (r.error) return broadcast({ error: r.error }), { error: r.error };
  const t = Object.assign(r.t, { bank: 'added' });
  const tj = topicStore(); tj.added.push(t); topicSave(tj);
  show.debate.topics = (show.debate.topics || []).concat([Object.assign({}, t, { _added: true })]);
  return topicChanged('Topic added: ' + (t.q || t.for));
}
function editTopic(cmd) {
  if (!show || !show.debate) return { error: 'This show has no debates' };
  const no = (e) => (broadcast({ error: e }), { error: e });
  const list = show.debate.topics || [], i = list.findIndex((t) => topicText(t) === cmd.text);
  if (i < 0) return no('That topic isn’t on the list any more');
  if (inPlay(cmd.text)) return no('That topic is in play this round: change it once the round is over');
  const old = list[i], r = topicFrom(cmd, cmd.text); if (r.error) return no(r.error);
  const t = Object.assign(r.t, old.bank ? { bank: old.bank } : {}), tj = topicStore();
  if (old._added) { const k = tj.added.findIndex((a) => topicText(a) === cmd.text); if (k >= 0) tj.added[k] = t; else tj.added.push(t); }
  else tj.edits[old._key || cmd.text] = t;
  topicSave(tj);
  list[i] = Object.assign({}, t, old._added ? { _added: true } : { _key: old._key || cmd.text });
  const d = state.debate; if (d && Array.isArray(d.used)) d.used = d.used.map((u) => (u === cmd.text ? t.for : u));   // still counted as argued
  return topicChanged('Topic changed: ' + (t.q || t.for));
}
function removeTopic(cmd) {
  if (!show || !show.debate) return { error: 'This show has no debates' };
  const no = (e) => (broadcast({ error: e }), { error: e });
  const list = show.debate.topics || [], i = list.findIndex((t) => topicText(t) === cmd.text);
  if (i < 0) return no('That topic isn’t on the list any more');
  if (inPlay(cmd.text)) return no('That topic is in play this round: remove it once the round is over');
  const old = list[i], tj = topicStore();
  if (old._added) tj.added = tj.added.filter((a) => topicText(a) !== cmd.text);
  else if (!tj.removed.includes(old._key || cmd.text)) tj.removed.push(old._key || cmd.text);
  topicSave(tj);
  list.splice(i, 1);
  return topicChanged('Topic removed: ' + (old.q || topicText(old)));
}
const onDebate = () => { const c = curCue(); return !!(c && c.screen && c.screen.type === 'debate' && show.debate); };

// ---------------------------------------------------------------------------------------------
// What each window gets. The projector never sees the codes or the operator's problems list.
const fileUrl = (p) => (p ? pathToFileURL(p).href : null);
function payload(forConsole, extra) {
  const sh = show && (forConsole ? show : ShowFile.forDisplay(show));
  const withUrls = sh && Object.assign({}, sh, {
    cast: sh.cast.map((p) => Object.assign({}, p, { photoUrl: fileUrl(p.photo) })),
    media: Object.fromEntries(Object.entries(sh.media || {}).map(([k, v]) => [k, fileUrl(v)])),
  });
  const now = Date.now();
  const view = show && state ? Engine.view(show, state, now) : null;
  const cue = view && view.current;
  const live = night && show ? night.snapshot(state, cue, forConsole) : null;
  const engines = night && show ? night.engines(state, cue, web && web.origin) : [];
  const replay = replayAt >= 0 && shots[replayAt] ? { title: shots[replayAt].title, back: shots.length - 1 - replayAt } : null;
  const base = { now, show: withUrls, state, view, safety: Engine.SAFETY, onProjector: !!projector, live, engines, replay };
  if (!forConsole) return base;
  const all = screen.getAllDisplays(), primaryId = screen.getPrimaryDisplay().id;
  return Object.assign(base, extra || {}, {
    problems: siteProblem && show && show.online ? Object.assign({}, problems, { warnings: [siteProblem].concat(problems.warnings) }) : problems,
    displays: all.map((d) => Displays.describe(d, primaryId)),
    projector: projector ? Displays.describe(projector, primaryId) : null,
    displayChoice: settings.display ? settings.display.id : null,
    version: app.getVersion(),
    music: music ? music.status() : null,
    deck: { test: deck.test, last: deck.last, failed: deck.failed, actions: Deck.ACTIONS,
      keys: Deck.KEYS.map((x) => Object.assign({}, x, { label: Deck.labelFor(x, show && show.music) })) },
  });
}
// what the host's phone (/host) shows of the cue list: the cue and its line, what's next, the clock, a safety card.
// The night adds the game, the vote and the rest, and publishes it.
function hostCue() {
  if (!show || !state) return null;
  const v = Engine.view(show, state, Date.now());
  const fill = (t, c) => String(t || '').replace(/\{round\}/g, c ? c.round : 1).replace(/\{game\}/g, state.games || 1);
  const cue = (c) => c && { id: c.id, title: fill(c.title, c), say: c.say ? fill(c.say, c) : '', segment: c.segment };
  const t = state.timer, sf = state.safety || {};
  return {
    started: !!state.started, cue: cue(v.current), next: v.next ? Object.assign(cue(v.next), { kind: v.next.kind || null }) : null,
    timer: t ? { endsAt: t.start + t.secs * 1000 } : null,
    safety: sf.full ? (Engine.SAFETY[sf.full] || {}).label || sf.full : null, reconnecting: (sf.reconnecting || []).slice(),
  };
}
function broadcast(extra) {
  clearTimeout(broadcast.soon); broadcast.soon = null;
  if (night) night.setHostCue(hostCue());
  if (consoleWin && !consoleWin.isDestroyed()) consoleWin.webContents.send('state', payload(true, extra));
  if (displayWin && !displayWin.isDestroyed()) {
    const p = payload(false);
    displayWin.webContents.send('state', p);
    // the games' sound only while a game is on the projector (a hidden TV keeps playing its music otherwise)
    const gameUp = (p.engines || []).some((e) => e.visible);
    const loud = gameUp && !MUTE && !(state && state.safety && state.safety.full);
    if (displayWin.webContents.isAudioMuted() === loud) displayWin.webContents.setAudioMuted(!loud);
    // a game going up fades the launcher's music: the game plays its own
    if (music) { const r = music.gameOn(gameUp); if (r && r.flash && state) state.flash = { text: r.flash, at: Date.now() }; }
    thumbs(p.engines.some((e) => e.visible));
  }
  pictureLoop();
}
// the night changes often (polls); coalesce into one update
const broadcastSoon = () => { if (!broadcast.soon) broadcast.soon = setTimeout(() => broadcast(), 60); };

// The console's preview can't run a second copy of a game (it would be a second engine), so while a game is on the
// projector the console gets a small picture of the projector instead, about once a second.
function thumbs(on) {
  if (!on) { if (thumbs.t) { clearInterval(thumbs.t); thumbs.t = null; sendThumb(null); } return; }
  if (thumbs.t) return;
  const snap = () => {
    if (!displayWin || displayWin.isDestroyed()) return;
    displayWin.webContents.capturePage().then((img) => sendThumb(img.isEmpty() ? null : 'data:image/jpeg;base64,' + img.resize({ width: 640 }).toJPEG(70).toString('base64')), () => {});
  };
  thumbs.t = setInterval(snap, 1000); snap();
}
const sendThumb = (url) => { if (consoleWin && !consoleWin.isDestroyed()) consoleWin.webContents.send('thumb', url); };

// BACK in a game (the Director): the projector shows an earlier screen again, as it looked, without touching the game.
// While a game cue plays, the projector is pictured every 1.5 s into the current screen's slot (night.js tells us
// when a new screen starts: onScreen). Back steps through them; Space or Esc returns to the live game.
const shots = [];   // [{key, title, img, pics}] oldest first; the last is the screen on now
let replayAt = -1;  // which one the projector is showing again (-1: live)
// A new screen: the one before it keeps its last picture taken before it ended (cutAt: the GO that ended it, or a
// beat before the launcher noticed, since the game changes screen up to a second before the launcher reads it).
function onScreen(s, cutAt) {
  if (shots.length && shots[shots.length - 1].key === s.key) return;
  const prev = shots[shots.length - 1];
  if (prev && prev.pics) {
    const before = prev.pics.filter((p) => p.at < cutAt);
    prev.img = (before.length ? before[before.length - 1] : prev.pics[0] || {}).img || null;
    prev.pics = null;
  }
  shots.push({ key: s.key, title: s.title, img: null, pics: [] });
  if (shots.length > 30) shots.shift();
}
function pictureLoop() {
  const on = !!(night && show && state && night.directorOn(curCue()));
  if (!on) { if (pictureLoop.t) { clearInterval(pictureLoop.t); pictureLoop.t = null; } shots.length = 0; if (replayAt >= 0) replayLive(); return; }
  if (pictureLoop.t) return;
  pictureLoop.t = setInterval(() => {
    if (replayAt >= 0 || !shots.length || !displayWin || displayWin.isDestroyed()) return;   // never picture a replay
    const slot = shots[shots.length - 1], at = Date.now();
    displayWin.webContents.capturePage().then((img) => {
      if (img.isEmpty() || replayAt >= 0 || !slot.pics) return;
      const sz = img.getSize();
      slot.pics.push({ at, img: 'data:image/jpeg;base64,' + (sz.width > 1920 ? img.resize({ width: 1920 }) : img).toJPEG(82).toString('base64') });
      if (slot.pics.length > 4) slot.pics.shift();
    }, () => {});
  }, 1500);
}
function replayBack() {
  // the screens before the live one that have a picture, newest first
  const earlier = shots.slice(0, -1).map((s, i) => i).filter((i) => shots[i].img).reverse();
  if (!earlier.length) return { error: 'No earlier screen to show yet' };
  const next = replayAt < 0 ? earlier[0] : earlier.find((i) => i < replayAt);
  if (next == null) return { error: 'That’s the first screen of this game' };
  replayAt = next;
  if (displayWin && !displayWin.isDestroyed()) displayWin.webContents.send('replay', shots[next].img);
  broadcast();
  return { ok: true, flash: 'Showing again: ' + shots[next].title };
}
function replayLive() {
  replayAt = -1;
  if (displayWin && !displayWin.isDestroyed()) displayWin.webContents.send('replay', null);
  broadcast();
  return { ok: true, flash: 'Back to the live game' };
}

// Run a line of JavaScript inside one of the game TVs the display hosts (Lesser Evil's host buttons).
function engineFrame(game) {
  if (!displayWin || displayWin.isDestroyed() || !web) return null;
  const page = game === 'le' ? '/lesser-evil-tv.html' : '/tv.html';
  return displayWin.webContents.mainFrame.framesInSubtree.find((f) => {
    try { const u = new URL(f.url); return u.origin === web.origin && u.pathname === page; } catch (e) { return false; }
  }) || null;
}
function runInEngine(game, js) {
  const f = engineFrame(game);
  if (!f) return Promise.reject(new Error(`the ${game === 'le' ? 'Lesser Evil' : 'Vessels'} screen isn’t loaded`));
  return f.executeJavaScript(js);
}
// The night's own Lesser Evil prompts (show.lesserEvil.prompts, by bank) replace the game's bank of the same name, so
// the race argues tonight's topics. Banks the show doesn't list keep the game's own.
function feedPrompts(frame) {
  const list = (show && show.lesserEvil && show.lesserEvil.prompts) || [];
  if (!list.length) return;
  const banks = {};
  for (const p of list) { const b = p.bank || 'harmless'; (banks[b] = banks[b] || []).push(b === 'sudden_death' ? { for: p.for || p.text, against: p.against || p.text } : p.text); }
  frame.executeJavaScript(`(function(b){var P=window.LE_PROMPTS&&LE_PROMPTS.PROMPTS;if(!P)return 0;Object.keys(b).forEach(function(k){if(P[k])P[k]=b[k];});return 1;})(${JSON.stringify(banks)})`).catch(() => {});
}

// ---------------------------------------------------------------------------------------------
// Windows
const PRELOAD = path.join(__dirname, 'preload.js');
const webPrefs = { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false };

function makeConsole() {
  const b = settings.consoleBounds;
  consoleWin = new BrowserWindow(Object.assign({ width: 1440, height: 900, minWidth: 1100, minHeight: 700 }, b || {}, {
    title: 'Vessels Events', backgroundColor: '#0a0a0b', show: false, webPreferences: webPrefs,
  }));
  if (!b) consoleWin.maximize();
  consoleWin.loadFile(path.join(__dirname, '..', 'renderer', 'console', 'index.html'));
  consoleWin.once('ready-to-show', () => consoleWin.show());
  consoleWin.on('close', (e) => {
    if (app.quitting) return;
    const live = show && state && state.started;
    if (live && dialog.showMessageBoxSync(consoleWin, { type: 'warning', buttons: ['Keep running', 'Close the launcher'], defaultId: 0, cancelId: 0,
      message: 'Close Vessels Events?', detail: 'The show is running. Its place is saved, so reopening picks up on the same cue.' }) === 0) { e.preventDefault(); return; }
    settings.consoleBounds = consoleWin.getNormalBounds(); store.write('settings.json', settings);
    app.quitting = true; app.quit();
  });
}

function makeDisplay() {
  displayWin = new BrowserWindow({
    width: 960, height: 540, title: 'Vessels: audience display', backgroundColor: '#000000', show: false, autoHideMenuBar: true,
    // the game TVs play their music and video without anyone tapping the projector first
    webPreferences: Object.assign({}, webPrefs, { autoplayPolicy: 'no-user-gesture-required' }),
  });
  displayWin.setMenu(null);
  displayWin.loadFile(path.join(__dirname, '..', 'renderer', 'display', 'index.html'));
  displayWin.once('ready-to-show', () => { place(); displayWin.showInactive(); });
  displayWin.on('close', (e) => { if (!app.quitting) e.preventDefault(); });   // it lives as long as the console does
  // nothing in a game may open windows or take over the display
  displayWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  displayWin.webContents.on('will-navigate', (e) => e.preventDefault());
  displayWin.webContents.on('did-frame-finish-load', (_e, isMain, proc, routing) => {
    if (isMain) return;
    const f = webFrameMain.fromId(proc, routing);
    if (f && /\/lesser-evil-tv\.html/.test(f.url)) feedPrompts(f);
    if (f && music && /\/(lesser-evil-tv|tv)\.html/.test(f.url)) f.executeJavaScript(levelJs(music.gameLevel())).catch(() => {});
  });
}

// The music's hidden player. It plays through the laptop's main output (Josh, 2026-10-26: whatever Windows is set to).
function makeAudio() {
  audioWin = new BrowserWindow({ show: false, width: 320, height: 200, title: 'Vessels Events: music',
    webPreferences: Object.assign({}, webPrefs, { autoplayPolicy: 'no-user-gesture-required' }) });
  audioWin.loadFile(path.join(__dirname, '..', 'renderer', 'audio', 'index.html'));
  if (MUTE) audioWin.webContents.setAudioMuted(true);
  audioWin.on('close', (e) => { if (!app.quitting) e.preventDefault(); });
  // if it ever dies the music stops: say so, and start a fresh one
  audioWin.webContents.on('render-process-gone', () => { if (music) music.report({ type: 'gone' }); if (!app.quitting) setTimeout(() => audioWin && !audioWin.isDestroyed() && audioWin.reload(), 500); });
}
const toAudio = (m) => { if (audioWin && !audioWin.isDestroyed()) audioWin.webContents.send('music', m); };
// The duck and the volume reach the games as their own TV master volume (0 to 100): both TVs have the setter the
// captain's phone uses (apSetMasterVol in Vessels; Lesser Evil's leSetMasterVol, handed out by the le-tv:master-vol
// event patch since it lives inside the TV's script).
const levelJs = (v) => `(function(v){try{if(typeof apSetMasterVol==='function')apSetMasterVol(v);if(typeof window.__vlSetMasterVol==='function')window.__vlSetMasterVol(v);}catch(e){}return v;})(${+v})`;
function applyGameLevel(v) { for (const g of ['le', 'cv']) { const f = engineFrame(g); if (f) f.executeJavaScript(levelJs(v)).catch(() => {}); } }

// The music's commands (the console's music card, the Stream Deck)
function musicCmd(c) {
  if (!music) return { error: 'The music isn’t ready' };
  let r;
  switch (c.op) {
    case 'play': r = music.play(c.n); break;
    case 'fade': r = music.fade(); break;
    case 'duck': r = music.duck(); break;
    case 'vol': r = music.vol(c.n); break;
    case 'sting': r = music.stinger(c.n); break;
    case 'test': r = music.test(); break;
    default: r = { error: 'Unknown music command' };
  }
  if (r && r.ok && r.flash && state) state.flash = { text: r.flash, at: Date.now() };
  broadcast(r && r.error ? { error: r.error } : undefined);
  return r;
}

// The Stream Deck: each key, what it does. In test mode a key only lights its tile on the console's setup sheet.
async function deckPress(id) {
  if (deck.test) { deck.last = { id, at: Date.now() }; broadcast(); return { ok: true }; }
  const m = /^track(\d)$/.exec(id), s = /^sting(\d)$/.exec(id);
  if (m) return musicCmd({ op: 'play', n: +m[1] });
  if (s) return musicCmd({ op: 'sting', n: +s[1] });
  const inGame = !!(night && show && state && night.directorOn(curCue()));
  switch (id) {
    case 'go': return command({ type: 'go' }, true);
    case 'next': return command({ type: 'go', cue: true }, true);
    case 'back': return command(inGame ? { type: 'replay-back' } : { type: 'back' }, true);
    case 'live': return command(replayAt >= 0 ? { type: 'replay-live' } : { type: 'clear' }, true);
    case 'panic': return command({ type: 'safety', id: 'S1' }, true);
    case 'auto': {
      const d = night && show ? (night.snapshot(state, curCue(), true) || {}).director : null;
      return command({ type: 'director-mode', mode: d && d.mode === 'auto' ? 'manual' : 'auto' }, true);
    }
    case 'hold': return command({ type: 'director-hold' }, true);
    case 'close-vote': return command({ type: 'vote-close' }, true);
    case 'extend': return command({ type: 'safety', id: 'S5' }, true);
    case 'duck': return musicCmd({ op: 'duck' });
    case 'fade': return musicCmd({ op: 'fade' });
    case 'vol-down': return musicCmd({ op: 'vol', n: -1 });
    case 'vol-up': return musicCmd({ op: 'vol', n: 1 });
    default: return { error: 'Unknown Stream Deck key' };
  }
}
// The keys, system-wide: the Stream Deck types them into whatever window has the focus, so the launcher takes them
// from Windows itself. A key another app already holds is listed on the setup sheet.
function registerDeck() {
  deck.failed = [];
  if (process.argv.includes('--no-deck')) return;
  for (const s of Deck.SHORTCUTS) {
    let ok = false;
    try { ok = globalShortcut.register(s.accelerator, () => { deckPress(s.id).catch((e) => console.error('deck:', e)); }); } catch (e) { ok = false; }
    if (!ok) deck.failed.push(s.key);
  }
}

// Put the audience display on the projector, full screen; no projector: a preview window on the laptop.
function place() {
  if (!displayWin || displayWin.isDestroyed()) return;
  const all = screen.getAllDisplays(), primaryId = screen.getPrimaryDisplay().id;
  // --display=none (rehearsal on one screen, the smoke test) keeps it a preview window whatever is plugged in
  const target = arg('display') === 'none' ? null : Displays.pick(all, primaryId, settings.display);
  projector = target;
  if (target) {
    displayWin.setFullScreen(false);
    displayWin.setBounds(target.bounds);
    displayWin.setFocusable(false);   // clicks on the projector never steal the operator's keyboard
    displayWin.setFullScreen(true);
    displayWin.setTitle('Vessels: audience display');
  } else {
    displayWin.setFullScreen(false);
    displayWin.setFocusable(true);
    const wa = screen.getPrimaryDisplay().workArea;
    displayWin.setBounds({ x: wa.x + wa.width - 980, y: wa.y + wa.height - 580, width: 960, height: 540 });
    displayWin.setTitle('Vessels: audience display (preview, no projector)');
  }
  broadcast();
}

// ---------------------------------------------------------------------------------------------
// Commands from the windows
async function command(cmd, fromConsole) {
  switch (cmd && cmd.type) {
    case 'open-show': {
      if (!fromConsole) return { error: 'console only' };
      const r = await dialog.showOpenDialog(consoleWin, { title: 'Open a show file', properties: ['openFile'], filters: [{ name: 'Vessels show', extensions: ['json'] }],
        defaultPath: settings.showFile ? path.dirname(settings.showFile) : app.getPath('documents') });
      if (r.canceled || !r.filePaths[0]) return { ok: false };
      return { ok: loadShow(r.filePaths[0]) };
    }
    case 'reload-show': return settings.showFile ? { ok: loadShow(settings.showFile) } : { error: 'No show file yet' };
    case 'set-display': {
      if (!fromConsole) return { error: 'console only' };
      const all = screen.getAllDisplays();
      const d = cmd.id === 'none' ? null : all.find((x) => x.id === cmd.id);
      settings.display = cmd.id === 'none' ? { id: 'none' } : d ? { id: d.id, label: d.label, w: d.size.width, h: d.size.height } : null;
      store.write('settings.json', settings);
      place();
      return { ok: true };
    }
    case 'reset-show': {
      if (!fromConsole || !show) return { error: 'No show' };
      const r = await dialog.showMessageBox(consoleWin, { type: 'warning', buttons: ['Cancel', 'Start over'], defaultId: 0, cancelId: 0,
        message: 'Start the show over?', detail: 'Back to before the first cue. Seats marked by hand are cleared, and both games get fresh rooms (the cast phones follow).' });
      if (r.response !== 1) return { ok: false };
      return act({ type: 'reset' });
    }
    // GO. In a game cue it plays the game (the Director): the game's next screen; once the game is done there, the
    // next cue. {cue: true} (Shift+Space) always moves the cue list. While an earlier screen is showing again, GO
    // first returns to the live game.
    case 'go': {
      if (replayAt >= 0) return replayLive();
      if (!cmd.cue && show && state && onDebate()) { const r = debateGo(); if (r) return r; }
      if (!cmd.cue && night && show && state && night.directorOn(curCue())) {
        const r = await night.directorGo('operator');
        if (!r.cue) {
          if (r.ok && r.flash) state.flash = { text: r.flash, at: Date.now() };
          broadcast(r.error ? { error: r.error } : undefined);
          return r;
        }
      }
      return act({ type: 'go' });
    }
    // the Director's mode (A), Hold (H), Back (Shift+Backspace in a game) and back to live
    case 'director-mode': case 'director-hold': case 'replay-back': case 'replay-live': {
      if (!fromConsole) return { error: 'console only' };
      if (!night || !show) return { error: 'Offline: the games need the event database' };
      let r;
      if (cmd.type === 'director-mode') r = night.setDirMode(cmd.mode);
      else if (cmd.type === 'director-hold') r = night.holdDir();
      else if (cmd.type === 'replay-back') r = replayBack();
      else r = replayLive();
      if (r && r.ok && r.flash) state.flash = { text: r.flash, at: Date.now() };
      broadcast(r && r.error ? { error: r.error } : undefined);
      return r;
    }
    // the night: a game step (the game panel's extra buttons), the Core Vessels shortlist, closing a vote now,
    // picking the prize for its winner
    case 'engine': case 'nominee': case 'vote-close': case 'prize-pick': {
      if (!fromConsole) return { error: 'console only' };
      if (!night || !show) return { error: 'Offline: the games need the event database' };
      let r;
      if (cmd.type === 'engine') r = await night.engineStep(cmd.game || night.snapshot(state, curCue(), true).game, cmd.action);
      else if (cmd.type === 'nominee') r = night.toggleNominee(cmd.id);
      else if (cmd.type === 'prize-pick') r = await night.pickFor(cmd.role || null);
      else r = await night.closeVote('operator');
      if (r && r.flash) { state.flash = { text: r.flash, at: Date.now() }; }
      broadcast(r && r.error ? { error: r.error } : undefined);
      return r;
    }
    // the music card, the Stream Deck's setup sheet (test mode; a tile clicked does what its key does)
    case 'music': return fromConsole ? musicCmd(cmd) : { error: 'console only' };
    // the debate card: the pool, the topic, the side the toss winners call, the winner, next round, final results
    case 'debate': return fromConsole ? act(Object.assign({}, cmd, { type: 'debate' })) : { error: 'console only' };
    case 'debaters': return fromConsole ? debaters(cmd) : { error: 'console only' };
    case 'add-topic': return fromConsole ? addTopic(cmd) : { error: 'console only' };
    case 'edit-topic': return fromConsole ? editTopic(cmd) : { error: 'console only' };
    case 'remove-topic': return fromConsole ? removeTopic(cmd) : { error: 'console only' };
    case 'deck-test': {
      if (!fromConsole) return { error: 'console only' };
      deck.test = !!cmd.on; deck.last = null;
      broadcast();
      return { ok: true };
    }
    case 'deck-press': return fromConsole ? deckPress(String(cmd.id || '')) : { error: 'console only' };
    default:
      // the display window may only send the show keys (GO, safety, clear) when it's the preview on the laptop
      if (!fromConsole && !['go', 'safety', 'clear'].includes(cmd && cmd.type)) return { error: 'console only' };
      if (cmd && cmd.type === 'phones') return { error: 'console only' };   // only the event database says who's in
      return act(cmd);
  }
}

// ---------------------------------------------------------------------------------------------
app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  store = Store.make(app.getPath('userData'));
  settings = store.read('settings.json', {});
  ipcMain.handle('cmd', (e, cmd) => command(cmd, consoleWin && e.sender === consoleWin.webContents));
  ipcMain.on('hello', () => broadcast());
  // the music: its model, and what its player window says back
  music = Music.make({ send: toAudio, onChange: broadcastSoon, onLevel: applyGameLevel, url: fileUrl,
    notice: (text, bad) => { if (bad) broadcast({ error: text }); else if (state) { state.flash = { text, at: Date.now() }; broadcastSoon(); } } });
  ipcMain.on('music-report', (e, m) => { if (audioWin && e.sender === audioWin.webContents) music.report(m); });
  // the TVs' web server and the night (unless offline)
  const cfg = eventConfig();
  if (cfg) {
    if (!fs.existsSync(path.join(SITE, 'tv.html'))) siteProblem = 'The event build is missing (web/_site): run web\\deploy.ps1 once, then restart. The games can’t load until then.';
    try { web = await Server.start([SITE, PROD]); } catch (e) { siteProblem = 'The games’ web server didn’t start: ' + e.message; }
    nightAll = Night.make({ db: EV.make(cfg), EV, store, act: (a) => act(a), onChange: broadcastSoon, runInEngine, onScreen,
      log: (m) => console.log('[night] ' + m) });
  }
  makeConsole();
  makeDisplay();
  makeAudio();
  registerDeck();
  ['display-added', 'display-removed', 'display-metrics-changed'].forEach((ev) => screen.on(ev, () => place()));
  const file = arg('show') ? path.resolve(arg('show')) : settings.showFile;
  if (file) loadShow(file, { fresh: process.argv.includes('--fresh') });
  // timers count down in the windows themselves, from the state's start time (one laptop, one clock)
});
app.on('second-instance', () => { if (consoleWin) { if (consoleWin.isMinimized()) consoleWin.restore(); consoleWin.focus(); } });
app.on('before-quit', () => { app.quitting = true; save(true); if (night) night.stop(); });
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => globalShortcut.unregisterAll());
