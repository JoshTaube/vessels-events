# Vessels Events

The desktop show launcher for live Vessels nights (Dojo Disco). The operator runs it on a laptop: the console on the
laptop screen, the audience display full screen on the projector. The plan for every phase is in
[docs/launcher-plan.md](docs/launcher-plan.md).

**Status: Phase 5** (the load test: 500 audience phones), on top of Phase 4 (the music and the Stream Deck), Phase 3
(the host's phone), Phase 2 with the Director (the games, played by the launcher; the cast phones; the audience vote)
and Phase 1 (two windows, projector detection, show files, the cue engine with GO, loops, locks and safety cues). What
the load test found is in the plan, "Phase 5: what's built".

What Phase 2 does:
- **The games run in the projector window.** The launcher hosts Lesser Evil and Vessels (the event build of
  production's own TV pages) from a small web server on the laptop, so their video and music come off the disk. A
  `game` cue uncovers the game; titles, votes, safety cards and the corner QR draw on top.
- **Two rooms a night**, made by those TVs, kept across restarts (a room is never created twice).
- **Cast phones**: each cast member enters their private code at **vessels-events.netlify.app/cast**. Their seat
  lights on the console. When the show reaches a game, every cast phone moves into that room and takes its seat under
  the cast member's exact name, no typing. A reload or a new phone gets the same seat back.
- **The launcher plays the games (the Director).** Neither game changes screen by itself: not when a clock runs
  out, not when the players finish their part. In a game cue **Space** moves the game to its next screen (start
  the race, start Ava's clock, open the night, reveal the dawn...); the game panel shows what's on screen, whether
  it's ready, its clock, what Space does next and the screens so far. **A** switches Manual (everything waits for
  Space) and Auto (each screen moves on once it's ready and has been up for its time; Auto never starts a game,
  ends one, or picks suspects). **H** holds Auto on a screen. **Shift+Backspace** shows the previous screen on the
  projector again (Space or Esc returns to the live game). **Shift+Space** moves the cue list at any time; when a
  game is over, Space does too.
- **The audience votes** at **vessels-events.netlify.app/vote** (the QR on screen). The practice vote opens on its
  cue; Core Vessels' vote opens from the day's discussion (pick 2 or 3 suspects, then Space) and its vote screen
  covers the game until the verdict; Lesser Evil opens its own ballots, which reach every phone by themselves.
  During a Lesser Evil ballot the projector keeps the game's own ballot screen (each candidate's position and
  slogan, its clock, how many in the audience have voted) with a vote QR panel beside it; the vote closes when that
  clock runs out. The console sees live counts; the room sees only how many have voted. **V** closes a vote early
  (or it closes on its timer, or by leaving its cue). Everyone gets the result at the same moment, and the game
  takes the audience's count as its own.
- **The prize**: Lesser Evil's winner picks their Vessels role on their phone (Demon allowed, never the Final
  Girl). The first Vessels deal waits for the pick and seats it; a replay deals at random.
- **The MVP** (cue 610): the best Vessels skill points of the night, from the game's own scoring. A tie shows
  co-MVPs.
- **The host's phone** at **vessels-events.netlify.app/host** with the show's host code (once; the phone remembers
  it): the cue and the line to say, big; what's next; the cue's clock; a safety card that's on the projector, and
  who's reconnecting; the game's screen and what Space does next; the audience vote's live counts, and who won a few
  seconds before the room sees it; the Lesser Evil prize (the winner's pick stays behind a hold-to-see button); the
  MVP; the roles in play. During Core Vessels' discussion the host taps 2 or 3 suspects right there, and the console
  sees them at once. The screen stays on while the page is open (where the phone allows it). The console's host card
  says whether the host's phone is in, and gives its address and code. On a tablet the page goes two columns: the
  script on the left (the cue, what's next, the game), the room on the right (the vote, the suspects, the prize).
- **The music** (Phase 4): the music card under the projector preview plays the show file's 8 tracks (a new one
  crossfades over the last; they loop unless the file says otherwise), 4 stingers over them, **Fade**, **Duck** (12 dB
  down for the host's mic) and the volume (3 dB steps). It plays through the laptop's main output: pick the PA in
  Windows' sound settings and the launcher follows (the card shows which output it's on). **The games keep their own
  music**: a track fades out when a game goes on the projector, and no track starts while one is up; Duck and the
  volume reach the games too, and stingers play over them. The stingers play a quarter louder than their files
  (through a limiter, so they never clip), loaded ahead so they hit on the instant.
- **The Stream Deck** (Phase 4, a 15-key MK.2 with Elgato's stock Hotkey action, no plugin): GO, Next cue, Back,
  Live, Panic, Auto, Hold, Close vote, +30 s, Duck, Fade and three stingers on the main page; the 8 tracks, the volume,
  the fourth stinger and GO again in a Music folder. The keys are F13 to F23 (Shift or Ctrl for the music), which
  nothing else uses, and the launcher hears them whichever window has the focus. **Stream Deck & sound** on the music
  card shows both pages with the night's names, how to set the Deck up, and a test mode (press a key: its tile
  lights, nothing happens in the show).
- **No Scholar** on event nights: their power is a second vote, and the cast doesn't vote. A full table of 12 is
  Demon, Priest, Nun, Anointed, Vanquisher and seven Townsfolk. (Production keeps its Scholar.)

## Lesser Evil's debate night

A night of Lesser Evil on its own (`shows/lesser-evil-night/show.json`), in green and purple (`"palette": "green-purple"`)
instead of red and blue, made of rounds of 2 v 2 and decided by the
room's cheers. It needs no cast, no phones and no internet: the launcher runs it offline, with no QR on screen.

Its projector screens are Claude Design's (December 2026): `renderer/shared/le-debate.css`, every rule under `.led` so it
can't touch the Vessels screens, drawn by `ledHTML` in `renderer/shared/screens.js`. To take a new version of the design,
regenerate the stylesheet from its `styles.css` with `node tools/scope-design-css.js <styles.css>
renderer/shared/le-debate.css`. Its fonts (Barlow Condensed, Fraunces) are bundled in `renderer/fonts`.

- **The debaters:** type them in on the console's first debate card (one at a time, or several with commas). They're
  saved straight away (`debaters.json` in the launcher's data folder, per show file) and are there next time; × takes
  someone off the list, tapping a name sits them out tonight. Once you've typed any in, they replace `debate.names` in
  the show file.
- **The topics** (`debate.topics`) are crowd-friendly questions, each with its two positions:
  `{"q": "Should pineapple go on pizza?", "for": "Pineapple belongs on pizza", "against": "Pineapple does NOT belong on
  pizza", "bank": "classic"}`. The question is the headline; each side's position goes up with them. Add, cut or reword
  them in the show file.
- **The console is one panel** (a night with no phones gets it; the Vessels night keeps the full console). A strip
  across the top shows where the night is; click any tab to go there (any screen of the night, any step the round has
  reached: going back keeps what was decided, so going forward again lands where you were). The card says what's on the screen, what to do now and what to say, with one
  big button that does it (the same as Space). Two-way choices (For or Against, which side won) are two big buttons.
  The music and the emergency screens (Hold, Technical difficulties, Be right back: keys 1-3, Esc takes them down) sit
  along the bottom. There is no projector preview: watch the real screen.
- **The debate cue (301)**, step by step:
  1. **Draw:** four names from the ticked pool, in two random pairs. Everyone goes once before anyone goes twice;
     spare seats go to repeats, at random. Or **choose the four**: a dropdown per seat (Pair 1 vs Pair 2); seats left on
     Random are drawn. Untick anyone who isn't here. Before the toss, **Redraw at random** or **Choose the four** again.
     On the projector GO then puts the four up one at a time: left 1, left 2, VS, right 1, right 2 (each pops in).
  **＋ Topic** (top of the console, any time, even mid-debate) adds a topic to tonight's list without touching the round on
  now. Under the form, tonight's topics (with a search): **✎** loads one into the form to change it, **✕** (twice) takes it
  off; the topic in play this round is locked until the round's over. Added, changed and removed topics are saved per show
  file (topics.json in the launcher's data folder, never the show file itself) and come back on the next start.
  2. **Topic:** one is cued up at random with the draw (one not argued yet tonight); **↻** on it cues another, or choose
     one from the list (with a search). **Reveal** puts the question up; until then the projector stays on the four,
     whatever you pick. Used topics are greyed out but can still be picked. Or type **your own**: the question, what the For side says and what the Against side says (**Copy**
     drops the For line into the Against box to change a word; left blank, Against is the For line with "not" after
     should, must, can, will, is or are). The Sides screen shows each team's position under its label, and each speech
     shows its side's, with its own words lit (on the Against side, just the "not").
  3. **Coin toss:** a light chase between the two pairs (about 5 s) stops on the winners, who then have the screen to
     themselves while they choose. Tap **For** or **Against** for them.
  4. **Sides:** For is green on the left, Against is purple on the right, always. Full names stack, first over last.
  5. **Speeches:** green opener 30 s, purple opener 30 s, green closer 60 s, purple closer 60 s (`debate.times`).
     Before the openers and again before the closers, GO gives both teams **a minute to prepare** (`debate.times.prep`):
     a countdown on the projector, +15 s on the card. Each speech then opens on GET READY; GO starts its clock.
     5 (S5) adds 30 s, and the card can add 15 s or reset the clock (stopped, full time).
  6. **Cheer:** "Who made the more compelling argument?" **Highlight green** / **Highlight purple** puts one side
     forward (a bit bigger, the other greyed, its waveform on) to get the room going; tap it again, or **Show both**, to clear
     it. **←** and **→** on the keyboard do the same. The winner screen then shows only the winners, centred. Tap **Green wins** or **Purple wins** (tap the other to
     change it).
  7. **Next round** draws the next four. **Final results** puts up every round's topic, its winners and their side.
     After that, Space moves on to the next cue.
- **The music plays itself** (`debate.music`): the main theme (`lobby`) for the doors, the 2v2 track (`setup`) from
  the draw to the sides, Sudden Death (`opener`) from the openers' minute of prep, the Final (`closer`) from the closings' minute of prep, the
  voting music (`vote`) while the room cheers, the lobby again once a winner is crowned, and the champion music under the final results. **The sounds**
  (`debate.sounds`) play on the topic, the coin, a speaker's time running out and the winner.

```
npm.cmd start -- --show=shows/lesser-evil-night/show.json
```

## Run it

```
npm install              # once (Electron + the test drivers)
npm run start:sample     # opens the sample night
npm start                # opens the last show file you loaded (or asks for one)
```

On Josh's PowerShell `npm` is blocked by the execution policy: use `npm.cmd run start:sample`.

The launcher goes online when `config/event.local.json` is there (the event database's address and keys; it holds
the **operator key**, so it never leaves this laptop and is never committed). Without it, or with `--offline`, it's
the Phase 1 launcher: cues and safety only, no games.

Command line options: `--show=<file>` loads that show file, `--display=none` keeps the audience display a preview
window even with a second screen plugged in, `--fresh` ignores the saved position, `--user-data=<dir>` keeps settings
and the saved show somewhere else, `--offline` never touches the event database.

## Before a show

1. **Build and deploy the event site** for the night's show file (the phone pages, /cast, /vote, the roster and the
   cast photos). The launcher serves the game TVs from the same build (`web/_site`), so run this after every show
   file change and every production update:

   ```
   npm.cmd run deploy
   ```

   (or `powershell -ExecutionPolicy Bypass -File web\deploy.ps1 -Show shows\<night>\show.json`). It refuses to upload
   anything that still points at production.
2. Open the launcher on the night's show. The game panel turns **Online** and the Lesser Evil lobby appears.
3. Hand each cast member their code card. Seats light as they check in. Click a seat to mark a dead phone by hand.
4. Give the host the host page and code (the console's host card shows both). The card turns *host phone live*.
5. Set Windows' sound output to the PA, then **Stream Deck & sound** → **Test sound**. Plug the Stream Deck in and
   press every key in test mode.

## Try Phase 2 (about 20 minutes, with 3 or 4 phones)

1. `npm.cmd run start:sample`. Check the game panel says Online and *Lobby: 0 seated*.
2. On three or four phones open vessels-events.netlify.app/cast and enter sample codes (in
   `shows/sample-show/show.json`, e.g. `ASH-7Q2`, `BONE-4T8`). Their seats light. Mark the rest by hand.
3. GO through the welcome to **230 Practice vote**. On another phone scan the QR (or open /vote): vote. The console
   counts it. GO on closes it and shows the result.
4. GO to **301 Lesser Evil**. The cast phones jump into the race. Each types a campaign slogan; the game panel says
   *Ready*. GO to **310 The race**: the race's lobby is on the projector. Short of phones? **Add a bot** on the game
   panel seats a test racer ("Bot Basil"...) with a slogan; three bots make a race on their own. A bot never has to
   do anything (GO picks its position, runs its clocks), and if a bot wins there's no prize.
5. Keep pressing **Space**: it plays the intro (Space again skips it), shows the line-ups, starts each debate, each
   speaker's clock, ends each speech. Nothing moves until you press it (a speech whose clock runs out waits, Ready).
   When a ballot opens, the projector shows the game's ballot (the positions) with the vote QR beside it, and every
   audience phone gets the ballot. Vote, then Space or **V** (or let the game's clock run out; **5** adds 30 s).
6. When the race crowns its winner, the game panel shows *Prize: X won Lesser Evil*; their phone offers the roles.
   Lock one in (or pick for them on the console). Space at the results moves on to **390**, which shows the winner.
7. Double-click **401 Intermission**: the Vessels TV opens its room and the cast phones follow into its lobby. GO to
   **505 The game**, press **A** for Auto and Space to deal. Auto plays the game screen by screen (the story, the
   reveal, each introduction, the night, the dawn, the testimony) and stops at the discussion: pick 2 or 3 suspects
   on the console (or tap them on the host's phone) and press Space. The audience votes; the vote closes on its
   clock and the game eliminates their pick. **H** holds Auto on a screen; **Shift+Backspace** shows the previous
   screen again; **A** back to Manual.
8. **610** shows the MVP once a game of Vessels has ended.

Add a host phone any time: open vessels-events.netlify.app/host and enter `HOST-9KX` (the sample's host code). It
follows every step above: the line to say, the vote counts, the game's screen, and the suspects to tap at the
discussion.

## Tests

```
npm test                 # unit tests (cue engine, show file, night, web server, event build, vote rules)
npm run smoke            # the real app, offline: drives the console, checks the projector, restarts it
npm run check:phones     # the live site: /cast check-in, follow into a room, /vote
npm run check:night      # the whole night online: the real launcher, the event database, phones on the live site
npm run load             # 500 audience phones, 12 cast phones and the host against the real stack (a throwaway show)
```

The tests launch the app with `--mute`: the music and the games play, silently.

`check:night` plays the night the way the operator does: the practice vote, a full Lesser Evil race with Space
alone on Manual (checking nothing moves on its own), the prize pick, then Core Vessels on Auto up to and through its
first audience vote, with Hold and Back. A host phone follows along and picks the suspects. It takes several
minutes. Screenshots land in `screenshots/night-*.png`.
The smoke test always uses a throwaway data folder and `--display=none`, so it never takes over a second monitor.

## Show files

One JSON per night (format `vessels-show/1`): the cast (names, photos, private codes), the host code (`hostCode`,
for /host), the Lesser Evil prompts, the music bank, the media, the cue list. Paths are relative to the file. See
`shows/sample-show/show.json` and section 4 of the plan. Phase 2 adds, per cue: `engine` (a game step taken on
entry, e.g. `"start"` on each game's first cue) and `cast` (`"le"`, `"cv"` or `"none"`: where the cast phones go,
otherwise decided by the segment). `lesserEvil.prompts` replace the game's own topics bank by bank;
`lesserEvil.voteSecs` is how long each Lesser Evil ballot stays open (30). `music.tracks`: up to 8, on
`button` 1 to 8, each with `name` and `file` and `"loop": false` for one that plays once; `music.stingers`: up to 4
(`name`, `file`). A `title` screen with `"winner": "le"`
shows Lesser Evil's champion. `director` sets how the games are played: `"mode": "manual"` or `"auto"` to start
the night in, and `"times"`: the seconds Auto gives each kind of screen (`read`, `podium`, `pickHold`, `grace`,
`story`, `rolesHold`, `rolesMax`, `introHold`, `introMax`, `nightfall`, `windowMax`, `nightDone`, `dawn`,
`testimonyHold`, `testimonyMax`, `coin`, `verdict`, and `vote`, how long Core Vessels' audience vote stays open).
Defaults are in `main/director.js`.

## Where things are

- `main/`: Electron main process (windows, projector, saving, commands, the replay pictures), `night.js` (the
  online side: rooms, check-in, the engines, votes, the prize, the MVP, Manual / Auto), `director.js` (each game's
  screens: what's on, whether it's ready, what GO does, when Auto moves on), `server.js` (the TVs' web server),
  `ev.js` (the event database), `music.js` (the music: tracks, crossfades, Duck, the volume, stingers, the games'
  level), `deck.js` (the Stream Deck's keys)
- `src/`: the cue engine and the show file loader (no Electron, unit-tested)
- `renderer/`: the console, the audience display, the hidden music player (`audio/`), the shared Vessels look and
  screens, bundled fonts and logos
- `web/`: the event site build (`build-event.js` generates it from production, `event-patches.js` are the anchored
  patches, `site/` the event-only pages /cast, /vote and /host, `functions/` the cached current-vote function (the audience's fallback), `sql/` the
  event database, in order)
- `shows/`: show files
- `tools/`: the smoke test, the live checks, `ev-cli.mjs` (the event database from the command line)
- `docs/`: the plan
