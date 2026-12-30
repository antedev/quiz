/**
 * Delade typer, konstanter, poängregler och startsidemallar för Live-lägets
 * sällskapsspel: Intervallgissning, "Vem är det?" (porträtt) och Para ihop.
 *
 * Alla poäng är satta på den enhetliga 20 p-heltalsskalan (matchar Livslinjen Live
 * och Musikquiz efter skalning ÷ 25).
 *
 * Kompatibel med Node 22 --experimental-strip-types (inga enums eller parameter properties).
 */

export type ConfidenceMarginPct = 0 | 5 | 10 | 20 | 35 | 50 | 75;

export interface ConfidenceMarginTier {
  marginPct: ConfidenceMarginPct;
  points: number;
  label: string;
}

export const CONFIDENCE_MARGIN_TIERS: readonly ConfidenceMarginTier[] = [
  { marginPct: 0, points: 30, label: 'Exakt' },
  { marginPct: 5, points: 20, label: '±5%' },
  { marginPct: 10, points: 16, label: '±10%' },
  { marginPct: 20, points: 12, label: '±20%' },
  { marginPct: 35, points: 8, label: '±35%' },
  { marginPct: 50, points: 4, label: '±50%' },
  { marginPct: 75, points: 2, label: '±75%' },
] as const;

export const CONFIDENCE_EXACT_BONUS = 2;

export function isValidConfidenceMargin(raw: unknown): raw is ConfidenceMarginPct {
  return CONFIDENCE_MARGIN_TIERS.some((t) => t.marginPct === raw);
}

export function getConfidenceMarginPoints(marginPct: ConfidenceMarginPct): number {
  return CONFIDENCE_MARGIN_TIERS.find((t) => t.marginPct === marginPct)?.points ?? 0;
}

export interface ConfidenceInterval {
  low: number;
  high: number;
  marginPct: ConfidenceMarginPct;
  points: number;
}

/**
 * Beräknar avrundat konfidensintervall [low, high] kring ett gissat tal.
 * - 0% kräver exakt träff.
 * - >0% rundar utåt till heltal (floor/ceil) så även små tal (t.ex. 5 med 5%) får ett synligt spann.
 * - Kläms till >= 0 för icke-negativa kvantiteter om allowNegative inte är true.
 */
export function computeConfidenceInterval(
  value: number,
  marginPct: ConfidenceMarginPct,
  options: { allowNegative?: boolean } = {}
): ConfidenceInterval {
  const points = getConfidenceMarginPoints(marginPct);
  const roundedValue = Math.round(value);
  if (marginPct === 0) {
    return { low: roundedValue, high: roundedValue, marginPct, points };
  }

  const rawDelta = Math.abs(roundedValue) * (marginPct / 100);
  const effectiveDelta = rawDelta === 0 ? 1 : rawDelta;
  let low = Math.floor(roundedValue - effectiveDelta);
  const high = Math.ceil(roundedValue + effectiveDelta);
  if (!options.allowNegative && roundedValue >= 0 && low < 0) {
    low = 0;
  }

  return { low, high, marginPct, points };
}

export function isConfidenceHit(
  answer: number,
  interval: Pick<ConfidenceInterval, 'low' | 'high'>
): boolean {
  return answer >= interval.low && answer <= interval.high;
}

export function scoreConfidenceGuess(
  value: number,
  marginPct: ConfidenceMarginPct,
  answer: number,
  options: { allowNegative?: boolean } = {}
): { interval: ConfidenceInterval; hit: boolean; exactHit: boolean; points: number } {
  const interval = computeConfidenceInterval(value, marginPct, options);
  const hit = isConfidenceHit(answer, interval);
  const exactHit = Math.round(value) === Math.round(answer);
  const points = hit ? interval.points + (exactHit ? CONFIDENCE_EXACT_BONUS : 0) : 0;
  return { interval, hit, exactHit, points };
}

export function formatQuizNumber(n: number, lang: 'sv' | 'en' = 'sv'): string {
  return new Intl.NumberFormat(lang === 'sv' ? 'sv-SE' : 'en-US', {
    maximumFractionDigits: 2,
  }).format(n);
}

export type LiveConfidenceStatus = 'answering' | 'locked' | 'guesses_revealed' | 'revealed';

export interface ConfidenceSubmission {
  teamId: string;
  value: number;
  marginPct: ConfidenceMarginPct;
  submittedAt: number;
}

export interface ConfidenceTeamResult {
  teamId: string;
  teamName: string;
  teamColor: string;
  value: number;
  marginPct: ConfidenceMarginPct;
  low: number;
  high: number;
  hit?: boolean;
  exactHit?: boolean;
  points: number;
}

export interface LiveConfidenceRoundView {
  questionId: string;
  prompt: string;
  unit: string;
  hint?: string;
  allowNegative?: boolean;
  status: LiveConfidenceStatus;
  startedAt: number;
  endsAt: number | null;
  pausedRemainingMs?: number | null;
  revealNonce: number;
  /** Tidpunkt (ms epoch) då storskärmens animation avslöjat facit, så mobilen väntar tills dess. */
  revealAnswerAt: number | null;
  answeredTeamIds: string[];
  /** Endast tillgängligt för det egna laget i team-vyn. */
  mySubmission?: ConfidenceSubmission | null;
  /** Endast ifyllt för quizmaster, eller för alla när status === 'revealed'. */
  answer?: number;
  explanation?: string;
  /** Ifyllt när status === 'guesses_revealed' (utan hit) eller 'revealed' (med hit & poäng). */
  results?: ConfidenceTeamResult[];
}

export interface ConfidenceRevealTimings {
  firstDotMs: number;
  dotStepMs: number;
  firstGrowthMs: number;
  growthStepMs: number;
  answerLineMs: number;
  scorePopMs: number;
}

export function getConfidenceRevealTimings(
  teamCount: number,
  maxTierIndex = 6,
  guessesAlreadyShown = false
): ConfidenceRevealTimings {
  if (guessesAlreadyShown) {
    return {
      firstDotMs: 0,
      dotStepMs: 0,
      firstGrowthMs: 0,
      growthStepMs: 0,
      answerLineMs: 250,
      scorePopMs: 1100,
    };
  }
  const count = Math.max(1, teamCount);
  const firstDotMs = 350;
  const dotStepMs = 420;
  const lastDotMs = firstDotMs + (count - 1) * dotStepMs;
  const firstGrowthMs = lastDotMs + 950;
  const growthStepMs = 950;
  const tiers = Math.max(0, maxTierIndex);
  const growthEndMs = firstGrowthMs + tiers * growthStepMs;
  const answerLineMs = growthEndMs + 1100;
  const scorePopMs = answerLineMs + 850;
  return {
    firstDotMs,
    dotStepMs,
    firstGrowthMs,
    growthStepMs,
    answerLineMs,
    scorePopMs,
  };
}

/* --- Vem är det? (tidigare Porträtt-klarnaren · 3 steg à 15 s) --- */

export type PortraitStep = 1 | 2 | 3;

export interface PortraitStepConfig {
  step: PortraitStep;
  points: number;
  label: string;
  /** Antal mosaikpixlar i bredd för pixlingseffekten (fler = klarare bild). */
  pixelCols: number;
  /** Mjuk fallback-blur om CORS-pixling inte kan ritas. */
  blurPx: number;
  scale: number;
}

export const DEFAULT_PORTRAIT_STEP_SECONDS = 15;

export const PORTRAIT_STEPS: readonly PortraitStepConfig[] = [
  { step: 1, points: 20, label: 'Steg 1', pixelCols: 13, blurPx: 12, scale: 1.06 },
  { step: 2, points: 12, label: 'Steg 2', pixelCols: 24, blurPx: 6, scale: 1.03 },
  { step: 3, points: 6, label: 'Steg 3', pixelCols: 44, blurPx: 2.5, scale: 1.01 },
] as const;

export function getPortraitStepPoints(step: PortraitStep): number {
  return PORTRAIT_STEPS.find((s) => s.step === step)?.points ?? 0;
}

export function normalizePortraitGuess(raw: string): string {
  return raw
    .toLocaleLowerCase('sv-SE')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array<number>(n + 1);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n]!;
}

/**
 * Svarskontroll för "Vem är det?":
 * - Om både gissat personId och målpersonens personId finns, avgör exakt ID-träff direkt.
 * - Annars godkänns exakt namn, definierade alias samt mindre stavfel (Levenshtein <= 1–2).
 */
export function isPortraitGuessCorrect(
  rawGuess: string,
  answerName: string,
  aliases: readonly string[] = [],
  guessPersonId?: string,
  targetPersonId?: string
): boolean {
  if (guessPersonId && targetPersonId) {
    if (guessPersonId === targetPersonId) return true;
  }

  const guess = normalizePortraitGuess(rawGuess);
  if (!guess || guess.length < 3) return false;

  const candidates = [answerName, ...aliases]
    .map(normalizePortraitGuess)
    .filter(Boolean);

  for (const cand of candidates) {
    if (guess === cand) return true;
    const maxDist = cand.length >= 10 ? 2 : cand.length >= 5 ? 1 : 0;
    if (maxDist > 0 && Math.abs(guess.length - cand.length) <= maxDist) {
      if (levenshtein(guess, cand) <= maxDist) return true;
    }
  }
  return false;
}

export type LivePortraitStatus = 'active' | 'locked' | 'revealed';

export interface PortraitSubmission {
  teamId: string;
  guess: string;
  personId?: string;
  submittedStep: PortraitStep;
  submittedAt: number;
}

export interface PortraitTeamResult {
  teamId: string;
  teamName: string;
  teamColor: string;
  guess: string;
  personId?: string;
  submittedStep: PortraitStep;
  correct: boolean;
  points: number;
}

export interface LivePortraitRoundView {
  questionId: string;
  imageUrl: string;
  status: LivePortraitStatus;
  step: PortraitStep;
  stepDurationSec: number | null;
  stepEndsAt: number | null;
  pausedRemainingMs: number | null;
  /** Ledtrådar avslöjade hittills (1..step, eller alla 3 vid revealed). */
  visibleClues: string[];
  startedAt: number;
  answeredTeams: Array<{ teamId: string; submittedStep: PortraitStep }>;
  /** Endast tillgängligt för det egna laget i team-vyn. */
  mySubmission?: PortraitSubmission | null;
  /** Endast ifyllt för quizmaster, eller för alla när status === 'revealed'. */
  answerName?: string;
  personId?: string;
  lifespan?: string;
  memorialLabel?: string;
  summary?: string;
  /** Endast ifyllt när status === 'revealed' (eller för quizmaster som förhandsvisning). */
  results?: PortraitTeamResult[];
}

/* --- Para ihop (Ansikte <-> Verk · 4 p per rätt par, ingen full-pott-bonus) --- */

export const MATCH_POINTS_PER_PAIR = 4;

export interface MatchPairItem {
  id: string;
  name: string;
  lifespan: string;
  imageUrl: string;
  workLabel: string;
  workHint?: string;
}

export interface MatchPublicPortrait {
  id: string;
  imageUrl: string;
}

export interface MatchPublicWork {
  workId: string;
  workLabel: string;
  workHint?: string;
}

export interface MatchSubmission {
  teamId: string;
  /** Mappning portraitId -> workId (där rätt svar är workId === portraitId). */
  mapping: Record<string, string>;
  submittedAt: number;
}

export interface MatchTeamResult {
  teamId: string;
  teamName: string;
  teamColor: string;
  correctPairIds: string[];
  correctCount: number;
  totalPairs: number;
  fullSweep: boolean;
  points: number;
}

export type LiveMatchStatus = 'answering' | 'locked' | 'revealed';

export interface LiveMatchRoundView {
  setId: string;
  title: string;
  subtitle: string;
  status: LiveMatchStatus;
  startedAt: number;
  endsAt: number | null;
  pausedRemainingMs?: number | null;
  revealNonce: number;
  revealAnswerAt: number | null;
  pairCount: number;
  workCount: number;
  portraits: MatchPublicPortrait[];
  /** Blandad ordning på verken så ordningen inte avslöjar facit. */
  works: MatchPublicWork[];
  answeredTeamIds: string[];
  mySubmission?: MatchSubmission | null;
  /** Ifyllt för quizmaster, eller för alla när status === 'revealed'. */
  solutionPairs?: MatchPairItem[];
  distractorLabels?: string[];
  results?: MatchTeamResult[];
}

export function scoreMatchMapping(
  mapping: Record<string, string>,
  pairIds: readonly string[]
): { correctPairIds: string[]; correctCount: number; fullSweep: boolean; points: number } {
  const correctPairIds: string[] = [];
  for (const id of pairIds) {
    if (mapping[id] === id) {
      correctPairIds.push(id);
    }
  }
  const correctCount = correctPairIds.length;
  const fullSweep = pairIds.length > 0 && correctCount === pairIds.length;
  const points = correctCount * MATCH_POINTS_PER_PAIR;
  return { correctPairIds, correctCount, fullSweep, points };
}

export function getMatchRevealDurationMs(pairCount: number): number {
  const count = Math.max(1, pairCount);
  // 450 ms start + 1450 ms per par + 650 ms slutsummering
  return 450 + count * 1450 + 650;
}

/* --- Sant eller falskt (Påstående / Citat · standard 10 p för rätt svar) --- */

export const DEFAULT_TRUE_FALSE_POINTS = 10;
export const MIN_TRUE_FALSE_POINTS = 1;
export const MAX_TRUE_FALSE_POINTS = 50;
export const DEFAULT_TRUE_FALSE_SECONDS = 20;

export type TrueFalseStyle = 'statement' | 'quote';
export type LiveTrueFalseStatus = 'answering' | 'locked' | 'answers_revealed' | 'revealed';

export interface TrueFalseSubmission {
  teamId: string;
  choice: boolean;
  submittedAt: number;
}

export interface TrueFalseTeamResult {
  teamId: string;
  teamName: string;
  teamColor: string;
  choice: boolean;
  correct?: boolean;
  points: number;
}

export interface LiveTrueFalseRoundView {
  questionId: string;
  statement: string;
  style: TrueFalseStyle;
  attribution?: string;
  points: number;
  status: LiveTrueFalseStatus;
  startedAt: number;
  endsAt: number | null;
  pausedRemainingMs?: number | null;
  revealNonce: number;
  /** Tidpunkt (ms epoch) då storskärmens animation avslöjat facit, så mobilen väntar tills dess. */
  revealAnswerAt: number | null;
  answeredTeamIds: string[];
  /** Endast tillgängligt för det egna laget i team-vyn. */
  mySubmission?: TrueFalseSubmission | null;
  /** Endast ifyllt för quizmaster, eller för alla när status === 'revealed'. */
  answer?: boolean;
  explanation?: string;
  /** Ifyllt när status === 'answers_revealed' (utan correct) eller 'revealed' (med correct & poäng), samt för quizmaster. */
  results?: TrueFalseTeamResult[];
}

export interface TrueFalseRevealTimings {
  choicesMs: number;
  verdictMs: number;
  scorePopMs: number;
}

export function scoreTrueFalseChoice(
  choice: boolean,
  answer: boolean,
  points = DEFAULT_TRUE_FALSE_POINTS
): { correct: boolean; points: number } {
  const correct = choice === answer;
  return { correct, points: correct ? Math.max(0, Math.round(points)) : 0 };
}

export function getTrueFalseRevealTimings(answersAlreadyShown = false): TrueFalseRevealTimings {
  if (answersAlreadyShown) {
    return {
      choicesMs: 0,
      verdictMs: 300,
      scorePopMs: 900,
    };
  }
  return {
    choicesMs: 250,
    verdictMs: 1200,
    scorePopMs: 1850,
  };
}

/* --- Generaliserade Startsidor (Quiz & per frågetyp) --- */

export type IntroTarget =
  | 'quiz'
  | 'geo'
  | 'music'
  | 'confidence'
  | 'portrait'
  | 'match'
  | 'true_false'
  | 'custom';

export interface DefaultIntroContent {
  eyebrow: string;
  title: string;
  body: string;
  bullets: string[];
}

export function buildDefaultIntro(
  introFor: IntroTarget,
  lang: 'sv' | 'en' = 'sv',
  customTitle?: string
): DefaultIntroContent {
  const isSv = lang === 'sv';

  switch (introFor) {
    case 'quiz':
      return isSv
        ? {
            eyebrow: 'VÄLKOMNA',
            title: customTitle || 'Dags för kvällens quiz!',
            body: 'Diskutera ihop i laget och svara direkt via mobilen. Mellan ronderna ser ni ställningen på storskärmen.',
            bullets: [
              'En mobil per lag räcker fint',
              'En fullträff ger ungefär 20 poäng i varje speltyp',
              'Titta på storskärmen för ledtrådar, ljud och avslöjanden',
            ],
          }
        : {
            eyebrow: 'WELCOME',
            title: customTitle || "Time for tonight's quiz!",
            body: 'Discuss together in your team and submit answers from your phone. Standings appear on the big screen between rounds.',
            bullets: [
              'One phone per team is enough',
              'A standard perfect answer scores around 20 points',
              'Watch the big screen for clues, audio, and reveals',
            ],
          };

    case 'geo':
      return isSv
        ? {
            eyebrow: 'ROND · LIVSLINJEN',
            title: customTitle || 'Vem har levt här?',
            body: 'Ni ser en persons livslinje på världskartan. Lista ut vem det är — ju färre ledtrådar ni öppnar, desto fler poäng!',
            bullets: [
              'Baspoäng: Lätt 16 p · Standard 20 p · Svår 24 p · Mycket svår 30 p',
              'Ledtrådar kostar 2–7 p (Profil är gratis för nu levande)',
              'Felgissning ger -2 p · Först med rätt svar får +2 p bonus',
            ],
          }
        : {
            eyebrow: 'ROUND · LIVSLINJEN',
            title: customTitle || 'Who lived this life?',
            body: "You'll see a mystery person's life trajectory on the world map. Figure out who it is with as few clues as possible!",
            bullets: [
              'Base points: Easy 16 · Standard 20 · Hard 24 · Very hard 30',
              'Clues cost 2–7 pts (Profile is free for living figures)',
              'Wrong guess -2 pts · First team to solve gets +2 pts bonus',
            ],
          };

    case 'music':
      return isSv
        ? {
            eyebrow: 'ROND · MUSIKQUIZ',
            title: customTitle || 'Artist & Låttitel',
            body: 'Varje låt spelas i två delar: först ett kort intro och sedan refrängen. Lås in både artist och titel så tidigt ni vågar!',
            bullets: [
              'Rätt på introt: 8 p per fält (artist / titel)',
              'Rätt på refrängen: 4 p per fält',
              'Snabbhetsbonus per fält: 1:a +2 p · 2:a +1 p (gissar ni fel i introt förloras snabbhetsbonusen)',
            ],
          }
        : {
            eyebrow: 'ROUND · MUSIC QUIZ',
            title: customTitle || 'Artist & Song Title',
            body: 'Each song plays in two parts: first a short intro, then the chorus. Lock in artist and title as early as you dare!',
            bullets: [
              'Correct on intro: 8 pts per field (artist / title)',
              'Correct on chorus: 4 pts per field',
              'Speed bonus per field: 1st +2 pts · 2nd +1 pt (wrong intro guess forfeits speed bonus)',
            ],
          };

    case 'confidence':
      return isSv
        ? {
            eyebrow: 'ROND · INTERVALLGISSNING',
            title: customTitle || 'Hur säkra är ni?',
            body: 'Skriv in er bästa siffergissning och välj sedan hur brett intervall ni vågar chansa med. Smalt intervall ger mycket poäng — brett är säkrare!',
            bullets: [
              'Steg 1: Skriv ert tal i mobilen',
              'Steg 2: Välj bredd på intervallet (2 p till 30 p)',
              'Exakt träff ger alltid +2 p bonus ovanpå!',
            ],
          }
        : {
            eyebrow: 'ROUND · CONFIDENCE INTERVAL',
            title: customTitle || 'How confident are you?',
            body: 'Enter your best numerical guess, then pick how wide your interval should be. Narrow earns big points — wide plays it safe!',
            bullets: [
              'Step 1: Enter your number on your phone',
              'Step 2: Choose your interval width (2 pts up to 30 pts)',
              'An exact hit always awards +2 bonus pts!',
            ],
          };

    case 'portrait':
      return isSv
        ? {
            eyebrow: 'ROND · VEM ÄR DET?',
            title: customTitle || 'Vem döljer sig bakom pixlarna?',
            body: 'Ett porträtt klarnar i tre steg med 15 sekunder per nivå och en ny ledtråd varje steg. Sök fram personens namn på mobilen!',
            bullets: [
              'Steg 1 (15 s): 20 p · Steg 2 (15 s): 12 p · Steg 3 (15 s): 6 p',
              'Ni kan söka i hela namndatabasen — slipp stavningsfällor',
              'Ni får byta svar på nästa nivå, men BARA ert sista svar räknas!',
            ],
          }
        : {
            eyebrow: 'ROUND · WHO IS IT?',
            title: customTitle || 'Who is behind the pixels?',
            body: 'A portrait clears in three 15-second steps, revealing a new clue each step. Search for the person on your phone!',
            bullets: [
              'Step 1 (15 s): 20 pts · Step 2 (15 s): 12 pts · Step 3 (15 s): 6 pts',
              'Search the full name list — no spelling traps',
              'You may change your guess on the next step, but ONLY your last answer counts!',
            ],
          };

    case 'match':
      return isSv
        ? {
            eyebrow: 'ROND · PARA IHOP',
            title: customTitle || 'Ansikte möter verk',
            body: 'Para ihop varje porträtt med rätt verk på mobilen innan tiden tar slut. Se upp — det kan finnas villospår bland alternativen!',
            bullets: [
              'Varje rätt ihopparat par ger 4 poäng',
              'Varje verk kan bara kopplas till en person',
              'Skicka in och uppdatera fritt tills svaren låses',
            ],
          }
        : {
            eyebrow: 'ROUND · MATCH UP',
            title: customTitle || 'Match face to work',
            body: 'Pair each portrait with the correct work on your phone before time runs out. Watch out — there may be distractors!',
            bullets: [
              'Each correct pair scores 4 points',
              'Each work can only be paired with one person',
              'Update freely until answers are locked',
            ],
          };

    case 'true_false':
      return isSv
        ? {
            eyebrow: 'ROND · SANT ELLER FALSKT',
            title: customTitle || 'Sant eller falskt?',
            body: 'Ett påstående eller citat visas på skärmen. Diskutera snabbt i laget och svara Sant eller Falskt på mobilen!',
            bullets: [
              `Rätt svar ger vanligtvis ${DEFAULT_TRUE_FALSE_POINTS} poäng`,
              'Fel svar ger 0 poäng — inget minus!',
              'Ni kan ändra ert val ända tills svaren låses',
            ],
          }
        : {
            eyebrow: 'ROUND · TRUE OR FALSE',
            title: customTitle || 'True or False?',
            body: 'A statement or quote appears on screen. Discuss quickly with your team and pick True or False on your phone!',
            bullets: [
              `A correct answer typically awards ${DEFAULT_TRUE_FALSE_POINTS} points`,
              'Wrong answers score 0 — no penalty!',
              'You can change your choice until answers are locked',
            ],
          };

    case 'custom':
    default:
      return isSv
        ? {
            eyebrow: 'NÄSTA MOMENT',
            title: customTitle || 'Gör er redo!',
            body: 'Här presenterar quizmastern vad som väntar härnäst.',
            bullets: [],
          }
        : {
            eyebrow: 'UP NEXT',
            title: customTitle || 'Get ready!',
            body: 'The quizmaster will introduce what comes next.',
            bullets: [],
          };
  }
}
