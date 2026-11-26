// The projector's VOTE NOW cue (renderer/shared/screens.js). Phones sleep between votes, so for the first seconds of
// every vote the screen says VOTE NOW / Unlock your phone, then goes back to the question. If this breaks, either the
// room is never told to pick their phones up, or the cue sits over the question for the whole vote.
// screens.js is a browser script: it is run here in a bare context with just enough of `window` and `document`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { window: {}, document: { currentScript: null } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'renderer/shared/screens.js'), 'utf8'), ctx);
const S = ctx.window.VesselsScreens;

const T0 = 1e12;
const CAST = [{ id: 'c1', name: 'Ava' }, { id: 'c2', name: 'Bram' }, { id: 'c3', name: 'Cleo' }];
const vote = (over) => Object.assign({ id: 84, cue: '560', game: 'cv', state: 'open', candidates: ['c1', 'c2', 'c3'], total: 0,
  prompt: 'Who leaves the house?', opensAt: T0, closesAt: T0 + 30000 }, over);
const state = (now, lv, cue) => ({
  now, state: {}, live: { vote: lv },
  view: { current: cue || { id: '560', screen: { type: 'vote' } } },
  show: { cast: CAST, audience: { qr: '<svg class="qr"></svg>', url: 'https://vessels-events.netlify.app/vote' } }
});
function draw(p) {
  const stage = { classList: { toggle() {} }, querySelectorAll: () => [] };
  S.render(stage, p);
  return stage.innerHTML;
}

test('the cue runs for the first VOTE_CUE_MS of a vote, and only then', () => {
  assert.equal(S.VOTE_CUE_MS, 6000);
  assert.equal(S.voteCue(T0, T0), true);
  assert.equal(S.voteCue(T0, T0 + 5999), true);
  assert.equal(S.voteCue(T0, T0 + 6000), false);
  assert.equal(S.voteCue(T0, T0 - 500), true, 'a laptop clock a little behind still shows it');
  assert.equal(S.voteCue(T0, T0 - 5000), false);
  assert.equal(S.voteCue(0, T0), false);
  assert.equal(S.voteCue(undefined, T0), false);
});

test('a vote that just opened draws VOTE NOW and Unlock your phone, already on', () => {
  const html = draw(state(T0 + 1000, vote()));
  assert.match(html, /<h2 class="vhead swap cue" data-vote-open="1000000000000">/);
  assert.match(html, /<span class="vn">Vote now<\/span>/);
  assert.match(html, /<div class="kick swap cue"[^>]*><span class="q">The audience decides<\/span><span class="vn">Unlock your phone<\/span>/);
  assert.match(html, /<span class="q">Who leaves the house\?<\/span>/, 'the question is still there to fade back to');
});

test('a few seconds in, the same screen draws with the cue off', () => {
  const html = draw(state(T0 + 9000, vote()));
  assert.match(html, /<h2 class="vhead swap" data-vote-open=/);
  assert.doesNotMatch(html, /swap cue/);
});

test('closed votes, and vote screens with no live vote, draw exactly as before', () => {
  const closed = draw(state(T0 + 1000, vote({ state: 'closed', result: { counts: {}, total: 0 }, revealAt: T0 + 5000 })));
  assert.doesNotMatch(closed, /data-vote-open/);
  assert.match(closed, /<h2>The votes are in<\/h2>/);
  const offline = draw(state(T0 + 1000, null));
  assert.doesNotMatch(offline, /data-vote-open/);
});

test('Lesser Evil\'s vote panel pulses Vote now and reads Unlock your phone', () => {
  const lv = vote({ game: 'le', auto: true, cue: null });
  const game = { id: '330', screen: { type: 'game', theme: 'lesser-evil' } };
  const html = draw(state(T0 + 1000, lv, game));
  assert.match(html, /<div class="votepanel le"><div class="vp-k swap cue"/);
  assert.match(html, /<div class="cap swap cue"[^>]*><span class="q">Scan to vote<\/span><span class="vn">Unlock your phone<\/span>/);
  const later = draw(state(T0 + 9000, lv, game));
  assert.doesNotMatch(later, /swap cue/);
});
