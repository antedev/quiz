/**
 * Gemensamma poäng- och ledtrådsregler för GeoGuesser.
 *
 * Delas mellan klienten (src/) och API-servern (server/), så filen får inte ha några
 * beroenden utanför shared/.
 */

export type ScoringTier = 'easy' | 'standard' | 'hard' | 'very_hard';

export type ClueType = 'profile' | 'occupation' | 'initials' | 'wikiSummary' | 'portrait';

export const CLUE_COSTS: Record<ClueType, number> = {
  profile: 75,
  occupation: 150,
  initials: 200,
  wikiSummary: 300,
  portrait: 350,
};

export const TIER_BASE_POINTS: Record<ScoringTier, number> = {
  easy: 800,
  standard: 1000,
  hard: 1200,
  very_hard: 1500,
};

export const MAX_BASE_POINTS = 1500;
export const MIN_SOLVED_ROUND_SCORE = 100;
export const WRONG_GUESS_PENALTY = 100;
/** Alla ledtrådskostnader (75/150/200/300/350) och felgissningsavdraget (100) är jämnt delbara med 25. */
export const SCORE_STEP = 25;

export function getBasePoints(tier: string): number {
  if (tier === 'very_hard') return TIER_BASE_POINTS.very_hard;
  if (tier === 'hard' || tier === 'medium') return TIER_BASE_POINTS.hard;
  if (tier === 'easy') return TIER_BASE_POINTS.easy;
  return TIER_BASE_POINTS.standard;
}

/**
 * Ledtrådar som ges gratis från start. Nu levande personer saknar dödsår och dödsort på kartan,
 * vilket gör dem betydligt svårare. Som kompensation får de Profil-ledtråden gratis.
 */
export function getFreeClues(person: { deathDate: unknown | null }): ClueType[] {
  return person.deathDate ? [] : ['profile'];
}

export function computeRoundDeductions(
  purchasedClues: Iterable<ClueType>,
  wrongGuessesCount: number
): { cluesCost: number; wrongCost: number } {
  let cluesCost = 0;
  for (const clue of purchasedClues) {
    cluesCost += CLUE_COSTS[clue] ?? 0;
  }
  const wrongCost = Math.max(0, wrongGuessesCount) * WRONG_GUESS_PENALTY;
  return { cluesCost, wrongCost };
}

export function computeRoundScore(
  tier: string,
  purchasedClues: Iterable<ClueType>,
  wrongGuessesCount: number
): number {
  const { cluesCost, wrongCost } = computeRoundDeductions(purchasedClues, wrongGuessesCount);
  return Math.max(MIN_SOLVED_ROUND_SCORE, getBasePoints(tier) - cluesCost - wrongCost);
}
