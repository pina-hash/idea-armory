# Research: a student's own PIN, and first runs for new users (2026-12)

Done before building the own-PIN feature (PROFILES.md G11 to G14) and the first-run pass
(`docs/agent/screens/first-run-2026-12/`). Sources were read on 2026-12-07 with web search
and the pages themselves; scores are G2's as shown on those pages that day.

## (a) Per-person locks on a shared device

| App | What the person gets | Who sets it, and how it comes off | Forgot it | Source |
|---|---|---|---|---|
| Netflix Profile Lock | 4-digit PIN on one profile | Set from the profile; the app asks for the account password first. Removing in the app asks for the current PIN | "Forgot PIN?" on the lock screen, then the account page | [Netflix Help 114277](https://help.netflix.com/en/node/114277) |
| Disney+ Profile PIN | 4-digit PIN on one profile | Password or a one-time code before setting, changing or removing | "Forgot your PIN?" then the password or a code, then a new PIN | [Disney+ Help](https://help.disneyplus.com/en-GB/article/disneyplus-en-ma-parental-controls) |
| Windows Hello PIN | A PIN that works only on that one device | Set by the person; never sent to a server | "I forgot my PIN", then the account's real sign-in | [Microsoft Learn, Hello FAQ](https://learn.microsoft.com/en-us/windows/security/identity-protection/hello-for-business/faq) |
| Windows Hello wrong tries | A challenge after 3 wrong tries, then waits of 1, 2, 10 minutes that grow | Never a permanent lockout at the keyboard; the waits are the guard | Reset with the real account | same |
| Chrome profiles | Separate bookmarks and history, no lock at all | "If someone has your device, they can switch to any other Chrome profile on it." | n/a | [Chrome Help 2364824](https://support.google.com/chrome/answer/2364824?hl=en) |
| Google Family Link | A parent access code shown only in the parent's app | The code comes from the account owner, never by email or text | The parent's own Google sign-in | [Family Link Help 7307262](https://support.google.com/families/answer/7307262?hl=en) |

What they agree on:

1. **The person who owns the profile sets the lock, from inside their own session.** Nobody
   else's screen offers it. (Armory: only the student in use, from Settings or their own offer,
   never from the tiles.)
2. **4 digits.** Netflix and Disney+ both use exactly four. (Armory's PIN was already 4.)
3. **Turning it off proves you are you first.** Netflix asks for the current PIN; Disney+ for
   the password. (Armory: the PIN first, while it is in force.)
4. **Forgot your PIN = the real account sign-in, then a new PIN.** Every one of them. (Armory
   already did this; the own PIN reuses it unchanged.)
5. **Waits, not lockouts.** Windows' waits grow and never end in a permanent lock. (Armory's
   30 s doubling to 15 min, reused.)
6. **Honest about what it is.** Chrome says plainly that profiles are not a wall. (PROFILES.md
   "What the PIN does and does not protect" stays true for the own PIN.)

The one place Armory differs: Netflix lets the account owner remove any profile's lock from the
account page. Armory has no account owner per computer, so the nearest role, a mentor in use,
can remove the student from the computer (which forgets the PIN and the sign-in, never a
file) but cannot switch the student's PIN off for them (G13).

## (b) First runs praised for new users

| App | Score (G2) | What it is praised for | Source |
|---|---|---|---|
| Duolingo | not on G2 (consumer app) | Use the product before an account; ask the goal; progress bar; signup asked at a natural moment, never first | [Appcues GoodUX: Duolingo](https://goodux.appcues.com/blog/duolingo-user-onboarding) |
| Slack | not checked | Empty spaces hold the next tip; one small bar where the first message goes; three-step signup; hover names for controls | [UserGuiding: Slack teardown](https://userguiding.com/blog/slack-user-onboarding-teardown) |
| Notion | not checked | A Getting Started page that is itself a checklist you do; optional steps labeled optional; button words say what happens next | [Appcues GoodUX: Notion](https://goodux.appcues.com/blog/notions-lightweight-onboarding) |
| Figma | not checked | Short tooltips with a moving picture each; the tour covers the core job only | [Appcues GoodUX: Figma](https://goodux.appcues.com/blog/figmas-animated-onboarding-flow) |
| Dropbox | 4.4 of 5 (31,511 reviews) | Simple workflow, works on every device, large files | [G2: Dropbox](https://www.g2.com/products/dropbox/reviews) |
| Google Drive for desktop | n/a | Get started, Sign in (in the browser), then files are in one folder in File Explorer; a status tile and pause | [Drive Help 10838124](https://support.google.com/drive/answer/10838124?hl=en) |
| OneDrive | n/a | Every status is a picture plus one sentence and what to click ("Resume syncing") | [Microsoft Support: OneDrive icons](https://support.microsoft.com/en-us/onedrive/what-do-the-onedrive-icons-mean) |
| Onshape | 4.7 of 5; ease of use 9.0, ease of setup 9.3 | Nothing to install or configure; versioning built in | [G2: Onshape vs SolidWorks PDM](https://www.g2.com/compare/onshape-vs-solidworks-pdm) |
| GrabCAD Workbench | 4.4 of 5; ease of use 8.5, ease of setup 8.1 (6 answers) | Lighter than PDM for small teams | [G2: GrabCAD Workbench vs SolidWorks PDM](https://g2.com/compare/grabcad-workbench-vs-solidworks-pdm) |
| SolidWorks PDM | 4.2 of 5; ease of use 8.0, ease of setup 6.4 | The check in and check out model; setup is the weak score | same |

The PDM row is the lesson for Armory: the check out model itself is fine (PDM's ease of use is
8.0), and what costs the score is setup (6.4 against Onshape's 9.3). Armory's first run is
already one button and a browser sign-in; the work here is to keep every screen after that
just as plain.

## Decisions they drove

| Decision | Driven by |
|---|---|
| The own PIN is set only by the student in use, from Settings or their own one-time offer | Netflix, Disney+, Family Link: the owner sets it inside their own session |
| Turning it off or changing it asks for the PIN first | Netflix (current PIN), Disney+ (password) |
| The offer comes right after a pick, once, with Not now that never asks again | Duolingo: ask at a natural moment, not first; never nag |
| Forgot your PIN stays the Google sign-in as the same account | All five |
| Waits after wrong tries, never a lockout for good | Windows Hello |
| "Waiting for Google" wears a calm plate and a clock, not an amber warning triangle | OneDrive: each status picture means one thing; warning means act |
| The picker's tiles are centered and fit one row at 1366 wide; a lone Add a student sits under the sentence that names it | Slack and Notion: the next thing to do is where the eye already is |
| "Nobody uses Armory on this computer yet. Click Add a student to start." names the button | Notion: button words and instructions say what happens next |
| The UI says "protect my name", never "lock" | Armory's own word rule (check-ui refuses "lock"): to a student it means a file someone else has |

## Not verified

- Scores were read from G2 pages as shown on 2026-12-07; they move.
- No student was watched using either the own PIN or the changed first-run screens.
