# Livslinjen — Product & Technical Backlog

Future feature concepts preserved from architectural cleanups so the active codebase stays lean while keeping the designs ready to revive.

---

## 1. Tidskedjan (Timeline Relay Card Game)

*Preserved from removed `src/engine/chain.ts` and `src/engine/storage.ts`.*

### Core Concept
A chronological "relay race" across history where players chain historical figures together from the Renaissance/Early Modern era toward the present day, minimizing overlap/gap penalties (golf-style scoring: lowest penalty wins).

### Mechanics & Scoring Rules
- **Starter Selection**: Pick a `standard` or `hard` figure born between `1350` and `1650` with a known death date.
- **Turn Loop (4-Card Draft)**: On each step from `currentPerson` (with `currentDeath = current.deathDate?.year ?? currentYear`), draft 4 candidate cards not yet used in the chain:
  1. **Dream Card (`0–15` yr overlap)**: Born `0–15` years before `currentDeath` and outlives `currentPerson`.
  2. **Safe Card (`16–50` yr overlap)**: Born `16–50` years before `currentDeath` and outlives `currentPerson`.
  3. **Trap / Gap Card**: Born `1–35` years *after* `currentDeath` (breaks the chain).
  4. **Wildcard**: Another forward-moving figure (or a living person once `currentDeath >= 1950`).
- **Transition Evaluation**:
  - `overlap = currentDeath - nextBirth`
  - **Valid link (`overlap >= 0`)**: `penalty = overlap * 1` (`0` penalty for an exact birth-year/death-year handover).
  - **Time gap (`overlap < 0`)**: `penalty = Math.abs(overlap) * 3 + 25`.

---

## 2. Region-Adapted Difficulty ("Home Country" / Locale Presets)

*Option 4B from the architectural review.*

### Existing Foundation
`src/engine/classification.ts` already implements a generalized familiarity engine (`computeKandisScore`, `determineTier`, `LOCALE_PRESETS`, `WIKI_EDITION_NORMS`, `COUNTRY_WIKI_AUDIENCE_SHARE`) covering `SE`, `FI`, `DE`, `AT`, `CH`, `US`, `GB`, `AU`, `CA`, `FR`, `ES`, `IT`, compensating for Wikipedia edition sizes and shared-language audience dilution (e.g., US/GB/AU on `en.wikipedia`).

### Why It Is Deferred
Currently, tiers (`standard` = 1,000 p, `hard` = 1,200 p, `very_hard` = 1,500 p) are fixed from the default Swedish perspective so that every player sees identical difficulty pools and identical point ceilings on shared custom-quiz leaderboards regardless of UI language (`SV`/`EN`).

### Required Work to Enable Later
1. **Profile Setting**: Add a `familiarityRegion` (e.g. `'SE' | 'US' | 'GB' | ...`) preference to `PlayerProfile` in `src/engine/profileStore.ts`.
2. **Pipeline Pageviews**: Extend `WIKI_LANGS` in `pipeline/03b-pageviews.ts` beyond `['sv', 'en']` to `['sv', 'en', 'de', 'fr', 'es', 'it']` so `pageviews` in `people.json` carries readership data for all preset languages.
3. **Custom Quiz Fairness**: Snapshot each person's tier (or max points) when a custom quiz is created on the server (`server/db.ts`), or lock custom quizzes to canonical base points, so players in different regions compete on equal scoring terms.
