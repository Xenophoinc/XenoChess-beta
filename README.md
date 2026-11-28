# XENO GUARD: fair-play review for Xeno Chess

> **A flag is a request for a person to look. It is not proof of cheating.**
> XENO GUARD never bans, blocks or restricts anyone. It has no code or database field that could.

It is **off** until you (the site owner) set it up **and** a player turns it on.

## 1. Parts

| File | What it does |
|---|---|
| `guard-core.js` | The signal rules. No network, page or storage access. |
| `guard-client.js` | Recorder and privacy controls inside the game (built into `index.html`). |
| `guard-api.js` | The few Supabase requests. No third-party library. |
| `guard-analyzer.js` | Re-analyzes stored moves in the reviewer's browser. |
| `guard-admin.js`, `admin.src.html` | Source of the review dashboard (`admin.html`). |
| `schema.sql` | Tables, access rules and server functions. |
| `guard-config.js` | Your project address and publishable key. |

To change a rule, edit `guard-core.js` (`T` holds the thresholds), raise `VERSION`, and rebuild.
The source files need the project's build script; editing the copies here does not change `index.html` or `admin.html`.

## 2. Set it up

The claude.ai artifact page blocks outside connections, so this works only on your own HTTPS site, such as GitHub Pages.

1. Create a project at supabase.com. It can be the same one used for any later cloud saves; all names here start with `guard_`.
2. In **SQL Editor**, paste all of `schema.sql` and run it once.
3. In the **Authentication** settings, turn on **Anonymous sign-ins**. Players use a random account, with no email or name.
4. Create your reviewer account (**Authentication → Users → Add user**, with a long unique password). Copy its user ID, then run:
   ```sql
   insert into public.guard_admins (user_id) values ('PASTE-YOUR-USER-ID');
   ```
   If you don't want other people creating email accounts, turn email sign-up off. They could not become reviewers anyway.
   Turn on multi-factor sign-in for your Supabase dashboard account.
5. Edit `guard-config.js`: add the project address and the **publishable** key (or old `anon` key).
   **Never use a `secret` or `service_role` key.** Anything in this file is public. The code refuses those keys, but by then the file may already be public: if that happens, replace the key in Supabase immediately.
6. Upload `index.html`, `admin.html` and `guard-config.js` to the same folder of your site.
7. Test with your own account: in the game open **Settings → XENO GUARD**, turn it on, finish a Play Bots game, then open `…/admin.html`, sign in and press **Analyze new games**.

`admin.html` is reachable by anyone who knows the address. That is expected: the database, not the page, decides who can read.

**CAPTCHA:** Supabase recommends CAPTCHA for anonymous sign-ins. This game does **not** send CAPTCHA tokens yet, so turning it on will stop recording. Until that is added, keep Supabase's sign-in rate limit on and watch the number of users.

## 3. How a game gets flagged

**Which moves are judged.** Only the player's moves. Skipped: the first 4 moves each, positions found in the opening list, only-legal moves, obvious recaptures (when it was also the engine's first choice), and positions already clearly won or lost.

**Which games count.** At least 15 judged moves, with no in-game Hint or Undo.

| Evidence type | Signal | Starting rule |
|---|---|---|
| Move choices (accuracy, consistency) | engine agreement | first choice ≥ 70% and average loss ≤ 2.0 |
| | critical precision | ≥ 85% of at least 4 positions where one move stands out |
| | no slips | ≥ 25 judged moves, none losing 6 or more |
| Timing | even timing | spread ÷ average ≤ 0.35, median at least 1.5 s |
| | flat on hard moves | stand-out moves found in under 3 s, with no extra time |
| Change over time | sudden change | much stronger than the player's own earlier games (needs 5) |

"Loss" is in estimated win-chance points (0 to 100), not rating points. "Spread" is the standard deviation.

**A game is flagged only if all of these are true:**
1. The player has at least **5** counted games (the newest 20 are used).
2. At least **3** of them show a move-choice signal.
3. This game shows a move-choice signal **and** a second evidence type (timing or change).

Several signals of the same type count as one, because they measure related things.
Players with repeated high accuracy and nothing else are listed as **"high accuracy only, not flagged."**

## 4. Reviewing fairly

- Replay the game. Read the "other possible explanations" shown with every flag.
- One flagged game, or several flags built from the same games, is not several independent proofs.
- Decisions are **No concern**, **Inconclusive** or **Concern noted (not proof)**. Each needs a written reason and is added to a history.
- Re-analysis never changes a human decision. If later games stop supporting a flag, it is marked, not deleted.
- Don't publicly accuse or name anyone from this data. If you ever act on a concern, do it yourself, with a way for the player to respond.

## 5. Privacy

**Recorded, only after the player agrees.** When a Play Bots game starts: bot rating, color, time control and start time (kept even if the game is abandoned). After it finishes: moves, the player's time per move, bot rating, color, time control, result, whether Hint or Undo was used, recorder version, and timestamps. A random account ID links one browser's games.

**Not recorded:** other tabs or sites, window focus or switching, mouse, keyboard, clipboard, camera, microphone, files, device fingerprint, player name, saved progress, moves from unfinished games, Coach games, puzzles, lessons or the calculator. The recorder adds no event listeners.

**Outside XENO GUARD's records:** Supabase, like any host, processes ordinary connection data such as IP addresses, and its sign-in tables and logs follow Supabase's own settings. Your web host does too.

**Player controls:** off by default; turn off at any time; **Show my records**; **Delete my records**. "Show" covers stored games. It does not include start records of unfinished games, analysis, flags or review notes; handle requests about those yourself.
Delete removes start records, games, analyses, flags and review notes. It leaves the empty anonymous account. To remove old anonymous accounts (this also removes their records), run in the SQL Editor:
```sql
delete from auth.users where is_anonymous is true and created_at < now() - interval '180 days';
```
If you use the same project for cloud saves with anonymous accounts, this also deletes their cloud saves.

**Retention:** use **Data → Delete old records** (at least 30 days old). Nothing is deleted automatically.

The browser keeps the random sign-in and any unsent games under `xeno.guard` in local storage. It is separate from the progress save and is not in progress exports. Turning recording off clears unsent games.

**You are responsible** for a privacy notice and for the laws where you and your players are. Be especially careful if children may play: parental consent rules may apply. Get advice before collecting real players' data. This guide is not legal advice.

## 6. Security

- Row Level Security is on for every table. Players cannot read or write tables directly.
- Players write only through checked functions: own session only, validated moves and times, 60 game starts per hour per account, and a stored game cannot be replaced.
- Only accounts listed in `guard_admins` (and not anonymous) can read records, save analysis or review. Reviewers cannot edit game records or review history through the app. The project owner can still change anything in the Supabase dashboard.
- The reviewer sign-in is kept only for the browser tab. Sign out on shared computers.
- Data is sent over HTTPS. Encryption at rest and backups depend on Supabase and your plan. Deleted data may remain in the host's backups for a while.
- This has **not** had an independent security audit.

## 7. Limitations (read these)

**Accuracy**
- The thresholds are **untested starting guesses**. They were not calibrated on real, labeled games. **The false-alarm rate and the miss rate are unknown.**
- Strong, careful or improving players can be flagged. A steady move rhythm plus clean play is enough.
- The reviewer uses an old, light engine (Stockfish 10 at depth 14, top 3 moves). It can be wrong.
- Matching the engine is a weak test. In a trial where this same engine at depth 14 chose **every** player move, the reviewer's check agreed on the first choice only about **37–61%** of the time, because comparing several moves changes the search. Those trial games were flagged because of the "no slips" signal plus artificially even timing.
- There is no model of what is normal for each rating, position or time control. Weak bots can make good moves easy.

**Easy ways around it**
- Not turning recording on. Opt-in means it cannot cover everyone. If you add ranked play later, you could require consent for ranked games only.
- Using an engine only on a few moves, using a weaker engine, or varying move times. **Engine help with human-like timing and no weak earlier history will not be flagged.**
- Using the claude.ai copy or a modified copy of the game.
- Leaving a game before it ends (its moves are never sent or reviewed).
- Making a new anonymous ID by clearing site data, which also resets the history.
- Deleting records, including flagged ones. Privacy was chosen over keeping evidence.

**Trust**
- The game runs on the player's device, so **moves, think times, results and the Hint/Undo marker can be faked**. The server checks only format and that total think time fits within its own elapsed time. Padding that elapsed time is possible.
- The reviewer's browser checks that moves are legal and that a final checkmate matches the result. It cannot check resignations or time-outs, or that a real bot made the replies.
- Because of this, don't use these records for prizes, money or public rankings. That needs a server that runs the games and clocks itself.
- Xeno Chess has no player-versus-player games. This reviews games against bots only.

**Operations**
- Analysis happens only when a reviewer presses **Analyze new games** and keeps the tab open (40 games per press).
- The dashboard shows the newest 200 games/flags, up to 40 players in the player list, and uses up to 60 recent games per player.
- If a game cannot be registered when it starts (for example, offline), it is not recorded. If only the final upload fails, up to 20 games wait in the browser and are retried when the game page loads or another game finishes.
- Spam is possible: anyone with the public key can create anonymous accounts and fake games. They cannot write under another player's account.

## 8. What was tested

- Database rules and functions on a real Postgres engine (PGlite) with stand-ins for Supabase sign-in.
- Flagging rules with made-up histories, including cases that must **not** be flagged.
- The whole flow in a desktop test browser against a **local stand-in** for Supabase running the real `schema.sql`.

**It has not been run on a real Supabase project.** Do the setup test in step 7 before inviting anyone.
