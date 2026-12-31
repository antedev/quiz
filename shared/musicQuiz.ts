/**
 * Delade typer, fuzzy-matchning och poängmotor för Live Musikquiz (/live).
 *
 * Kompatibel med Node 22 --experimental-strip-types (inga enums eller parameter properties).
 */

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  /** Filnamn eller URL för Del 1 (intro/vers), t.ex. "/music/01_intro.mp3" eller "01_intro.mp3" */
  part1File?: string;
  /** Filnamn eller URL för Del 2 (refräng), t.ex. "/music/01_chorus.mp3" eller "01_chorus.mp3" */
  part2File?: string;
  /** Valfri notering som visas vid facit (t.ex. originalår eller kul fakta) */
  note?: string;
  imageUrl?: string;
  spotifyUrl?: string;
  acceptedTitles?: string[];
  acceptedArtists?: string[];
  /** Markerar låten som en övnings-/testlåt som inte ger riktiga poäng. */
  isTest?: boolean;
}

export type MusicFieldGrade = 'part1' | 'part2' | 'wrong';

export interface MusicTextOverrides {
  artist: Record<string, boolean>;
  title: Record<string, boolean>;
}

export interface MusicTeamRoundAnswer {
  part1Artist: string;
  part1Title: string;
  part1ArtistAt: number | null;
  part1TitleAt: number | null;
  part2Artist: string;
  part2Title: string;
  part2ArtistAt: number | null;
  part2TitleAt: number | null;
  artistGrade: MusicFieldGrade;
  titleGrade: MusicFieldGrade;
  manualArtistGrade?: MusicFieldGrade;
  manualTitleGrade?: MusicFieldGrade;
  artistSpeedBonus: number;
  titleSpeedBonus: number;
  artistSpeedRank?: number | null;
  titleSpeedRank?: number | null;
  baseScore: number;
  totalScore: number;
}

export interface MusicTrackPublic {
  id: string;
  index: number;
  title?: string;
  artist?: string;
  part1File?: string;
  part2File?: string;
  note?: string;
  imageUrl?: string;
  spotifyUrl?: string;
  isTest?: boolean;
}

export interface MusicTeamStatusPublic {
  teamId: string;
  teamName: string;
  teamColor: string;
  hasPart1Artist: boolean;
  hasPart1Title: boolean;
  hasPart2Artist: boolean;
  hasPart2Title: boolean;
  artistLockedAt: number | null;
  titleLockedAt: number | null;
}

export interface MusicGradingTeamRow {
  teamId: string;
  teamName: string;
  teamColor: string;
  part1Artist: string;
  part1Title: string;
  part1ArtistAt: number | null;
  part1TitleAt: number | null;
  part2Artist: string;
  part2Title: string;
  part2ArtistAt: number | null;
  part2TitleAt: number | null;
  artistGrade: MusicFieldGrade;
  titleGrade: MusicFieldGrade;
  artistSpeedLost: boolean;
  titleSpeedLost: boolean;
  artistSpeedBonus: number;
  titleSpeedBonus: number;
  artistSpeedRank?: number | null;
  titleSpeedRank?: number | null;
  baseScore: number;
  totalScore: number;
}

export interface MusicRoundHistorySummary {
  roundIndex: number;
  trackId: string;
  title: string;
  artist: string;
  imageUrl?: string;
  spotifyUrl?: string;
  solvedBothCount: number;
  solvedAnyCount: number;
  totalTeams: number;
  topTeamName?: string;
  topTeamColor?: string;
  topScore?: number;
}

export const MUSIC_PART1_FIELD_POINTS = 8;
export const MUSIC_PART2_FIELD_POINTS = 4;
export const MUSIC_PART1_COMBO_BONUS = 0;
export const MUSIC_PART2_COMBO_BONUS = 0;
export const MUSIC_SPEED_BONUS_START = 2;
export const MUSIC_SPEED_BONUS_STEP = 1;
export const MAX_MUSIC_TRACKS = 30;
export const MAX_MUSIC_ANSWER_LENGTH = 100;
export const MUSIC_COUNTDOWN_SECONDS = 20;
export const MUSIC_COUNTDOWN_MIN_SECONDS = 5;
export const MUSIC_COUNTDOWN_MAX_SECONDS = 120;

export function createEmptyMusicAnswer(): MusicTeamRoundAnswer {
  return {
    part1Artist: '',
    part1Title: '',
    part1ArtistAt: null,
    part1TitleAt: null,
    part2Artist: '',
    part2Title: '',
    part2ArtistAt: null,
    part2TitleAt: null,
    artistGrade: 'wrong',
    titleGrade: 'wrong',
    artistSpeedBonus: 0,
    titleSpeedBonus: 0,
    artistSpeedRank: null,
    titleSpeedRank: null,
    baseScore: 0,
    totalScore: 0,
  };
}

export function sanitizeMusicInput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_MUSIC_ANSWER_LENGTH);
}

/** Normaliserar text för stavningstolerant jämförelse (gemener, inga accenter/skiljetecken). */
export function normalizeMusicText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const base = trimmed
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const stripped = base
    .replace(/&/g, ' och ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(the|a|an|en|ett)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped) return stripped;

  const alnum = base.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (alnum) return alnum;

  return trimmed.toLowerCase().replace(/\s+/g, ' ');
}

function compactAlnumMusicText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min((prev[j] ?? 0) + 1, (curr[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[b.length] ?? 0;
}

/**
 * Tolerant matchning för förslag vid rättning (t.ex. "Karola" ≈ "Carola").
 * Spelledaren kan alltid överrida manuellt med ett klick.
 */
export function fuzzyMatchMusicAnswer(
  guess: string,
  target: string,
  aliases: string[] = []
): boolean {
  const g = normalizeMusicText(guess);
  if (!g) return false;
  const gCompact = compactAlnumMusicText(guess);

  const rawCandidates = [target, ...aliases];
  for (const rawCandidate of rawCandidates) {
    const tCompact = compactAlnumMusicText(rawCandidate);
    if (gCompact.length >= 2 && gCompact === tCompact) return true;

    const t = normalizeMusicText(rawCandidate);
    if (!t) continue;
    if (g === t) return true;
    const maxLen = Math.max(g.length, t.length);
    const minLen = Math.min(g.length, t.length);

    // Exakt delsträng om svaret är rimligt långt (t.ex. "Carola Häggkvist" vs "Carola")
    if (minLen >= 5 && (t.includes(g) || g.includes(t)) && minLen / maxLen >= 0.55) {
      return true;
    }

    const dist = levenshteinDistance(g, t);
    if (maxLen <= 3) {
      if (dist === 0) return true;
    } else if (maxLen <= 6) {
      if (dist <= 1) return true;
    } else if (maxLen <= 12) {
      if (dist <= 2) return true;
    } else {
      if (dist <= Math.min(3, Math.floor(maxLen * 0.22))) return true;
    }
  }
  return false;
}

/**
 * Kontrollerar om en text godkänns, med hänsyn till spelledarens manuella text-overrides.
 */
export function isMusicTextApproved(
  guess: string,
  target: string,
  aliases: string[] = [],
  fieldOverrides?: Record<string, boolean>
): boolean {
  const norm = normalizeMusicText(guess);
  if (!norm) return false;
  if (fieldOverrides && Object.prototype.hasOwnProperty.call(fieldOverrides, norm)) {
    return Boolean(fieldOverrides[norm]);
  }
  return fuzzyMatchMusicAnswer(guess, target, aliases);
}

/**
 * Förifyller artistGrade och titleGrade baserat på Del 1- och Del 2-svaren (och ev. text-overrides).
 * Respekterar manuella per-lag-overrides (manualArtistGrade / manualTitleGrade).
 */
export function autoGradeMusicAnswer(
  track: MusicTrack,
  ans: MusicTeamRoundAnswer,
  overrides?: MusicTextOverrides
): void {
  if (!ans.manualArtistGrade) {
    const p1ArtistOk = isMusicTextApproved(
      ans.part1Artist,
      track.artist,
      track.acceptedArtists,
      overrides?.artist
    );
    const p2ArtistText = ans.part2Artist.trim();
    const p2ArtistOk = p2ArtistText
      ? isMusicTextApproved(
          p2ArtistText,
          track.artist,
          track.acceptedArtists,
          overrides?.artist
        )
      : p1ArtistOk;

    if (p1ArtistOk && p2ArtistOk) {
      ans.artistGrade = 'part1';
    } else if (p2ArtistText && p2ArtistOk) {
      ans.artistGrade = 'part2';
    } else {
      ans.artistGrade = 'wrong';
    }
  } else {
    ans.artistGrade = ans.manualArtistGrade;
  }

  if (!ans.manualTitleGrade) {
    const p1TitleOk = isMusicTextApproved(
      ans.part1Title,
      track.title,
      track.acceptedTitles,
      overrides?.title
    );
    const p2TitleText = ans.part2Title.trim();
    const p2TitleOk = p2TitleText
      ? isMusicTextApproved(
          p2TitleText,
          track.title,
          track.acceptedTitles,
          overrides?.title
        )
      : p1TitleOk;

    if (p1TitleOk && p2TitleOk) {
      ans.titleGrade = 'part1';
    } else if (p2TitleText && p2TitleOk) {
      ans.titleGrade = 'part2';
    } else {
      ans.titleGrade = 'wrong';
    }
  } else {
    ans.titleGrade = ans.manualTitleGrade;
  }
}

/**
 * Kontrollerar om ett lag förbrukat sin snabbhetsbonus för ett fält genom att gissa fel i Del 1.
 */
export function isMusicSpeedBonusLost(
  part1Text: string,
  grade: MusicFieldGrade
): boolean {
  return grade === 'part2' && part1Text.trim().length > 0;
}

/**
 * Beräknar baspoäng, kombo-bonus och ranking-baserad snabbhetsbonus (+50, +40, +30...)
 * för alla lag i en musikrunda. Muterar respektive MusicTeamRoundAnswer in-place.
 */
export function scoreMusicRound(
  entries: Array<{ teamId: string; answer: MusicTeamRoundAnswer }>
): void {
  // Nollställ bonusar först
  for (const { answer } of entries) {
    answer.artistSpeedBonus = 0;
    answer.titleSpeedBonus = 0;
    answer.artistSpeedRank = null;
    answer.titleSpeedRank = null;
  }

  // Ranking-snabbhetsbonus för Artist
  const eligibleArtists = entries
    .filter(({ answer }) => {
      if (answer.artistGrade === 'wrong') return false;
      if (isMusicSpeedBonusLost(answer.part1Artist, answer.artistGrade)) return false;
      return true;
    })
    .map(({ teamId, answer }, idx) => ({
      teamId,
      answer,
      idx,
      ts:
        answer.artistGrade === 'part1'
          ? (answer.part1ArtistAt ?? Number.MAX_SAFE_INTEGER)
          : (answer.part2ArtistAt ?? answer.part1ArtistAt ?? Number.MAX_SAFE_INTEGER),
    }))
    .sort((a, b) => a.ts - b.ts || a.idx - b.idx);

  eligibleArtists.forEach((item, rankIdx) => {
    item.answer.artistSpeedRank = rankIdx + 1;
    item.answer.artistSpeedBonus = Math.max(
      0,
      MUSIC_SPEED_BONUS_START - rankIdx * MUSIC_SPEED_BONUS_STEP
    );
  });

  // Ranking-snabbhetsbonus för Titel
  const eligibleTitles = entries
    .filter(({ answer }) => {
      if (answer.titleGrade === 'wrong') return false;
      if (isMusicSpeedBonusLost(answer.part1Title, answer.titleGrade)) return false;
      return true;
    })
    .map(({ teamId, answer }, idx) => ({
      teamId,
      answer,
      idx,
      ts:
        answer.titleGrade === 'part1'
          ? (answer.part1TitleAt ?? Number.MAX_SAFE_INTEGER)
          : (answer.part2TitleAt ?? answer.part1TitleAt ?? Number.MAX_SAFE_INTEGER),
    }))
    .sort((a, b) => a.ts - b.ts || a.idx - b.idx);

  eligibleTitles.forEach((item, rankIdx) => {
    item.answer.titleSpeedRank = rankIdx + 1;
    item.answer.titleSpeedBonus = Math.max(
      0,
      MUSIC_SPEED_BONUS_START - rankIdx * MUSIC_SPEED_BONUS_STEP
    );
  });

  // Summera baspoäng + kombo + snabbhetsbonus
  for (const { answer } of entries) {
    const artistBase =
      answer.artistGrade === 'part1'
        ? MUSIC_PART1_FIELD_POINTS
        : answer.artistGrade === 'part2'
          ? MUSIC_PART2_FIELD_POINTS
          : 0;
    const titleBase =
      answer.titleGrade === 'part1'
        ? MUSIC_PART1_FIELD_POINTS
        : answer.titleGrade === 'part2'
          ? MUSIC_PART2_FIELD_POINTS
          : 0;
    const combo = 0;

    answer.baseScore = artistBase + titleBase + combo;
    answer.totalScore = answer.baseScore + answer.artistSpeedBonus + answer.titleSpeedBonus;
  }
}

export function formatMusicOrdinal(rank: number, isSv: boolean): string {
  const n = Math.max(1, Math.floor(rank));
  if (isSv) {
    const mod100 = n % 100;
    const mod10 = n % 10;
    return (mod10 === 1 || mod10 === 2) && mod100 !== 11 && mod100 !== 12
      ? `${n}:a`
      : `${n}:e`;
  }
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

export function resolveSpotifyTrackUrl(
  track?: { spotifyUrl?: string; title?: string; artist?: string } | null
): string | null {
  if (!track) return null;
  const raw = track.spotifyUrl?.trim();
  if (raw && raw.startsWith('https://open.spotify.com/')) {
    return raw;
  }
  const title = track.title?.trim();
  const artist = track.artist?.trim();
  if (title && artist) {
    return `https://open.spotify.com/search/${encodeURIComponent(`${artist} ${title}`)}`;
  }
  return null;
}

export function resolveMusicAudioUrl(file: string | undefined): string | null {
  if (!file) return null;
  const trimmed = file.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('blob:') || trimmed.startsWith('/')) {
    return trimmed;
  }
  const segments = trimmed.split('/').filter(Boolean);
  if (segments.length === 0 || segments.some((seg) => seg === '.' || seg === '..')) {
    return null;
  }
  return `/music/${segments.map(encodeURIComponent).join('/')}`;
}
