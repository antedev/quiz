/**
 * Server-side state, atomisk filpersistens och SSE-realtidssynk för Nyårsquiz (/api/nyar/*).
 * Samma beprövade SSE-mönster som juljakt (X-Accel-Buffering: no + 20 s heartbeat).
 */

import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  CONFIDENCE_MARGIN_TIERS,
  MAX_NYAR_ANNOUNCEMENT_LENGTH,
  MAX_NYAR_PIN_LENGTH,
  MAX_NYAR_PROMPT_LENGTH,
  MAX_NYAR_TEAM_NAME_LENGTH,
  MAX_NYAR_TITLE_LENGTH,
  MAX_NYAR_UNIT_LENGTH,
  NEW_YEAR_TEAM_COLORS,
  NYAR_GAME_CODE_ALPHABET,
  NYAR_GAME_CODE_LENGTH,
  computeCompetitionRanks,
  computeConfidenceInterval,
  formatNyarNumber,
  getConfidenceRevealTimings,
  getMatchRevealDurationMs,
  getPortraitStepPoints,
  isPortraitGuessCorrect,
  isValidConfidenceMargin,
  isValidNewYearPhase,
  normalizeNewYearGameCode,
  sanitizeNyarText,
  scoreConfidenceGuess,
  scoreMatchMapping,
  type ConfidenceSubmission,
  type ConfidenceTeamResult,
  type CreateNewYearGameRequest,
  type CreateNewYearGameResponse,
  type JoinNewYearTeamResponse,
  type MatchPairItem,
  type MatchPublicWork,
  type MatchSubmission,
  type MatchTeamResult,
  type NewYearAdminAction,
  type NewYearAnnouncement,
  type NewYearConfidenceQuestion,
  type NewYearConfidenceRoundView,
  type NewYearConfidenceStatus,
  type NewYearGamePublicInfo,
  type NewYearMatchRoundView,
  type NewYearMatchSet,
  type NewYearMatchStatus,
  type NewYearPhase,
  type NewYearPortraitQuestion,
  type NewYearPortraitRoundView,
  type NewYearPortraitStatus,
  type NewYearRole,
  type NewYearRoundHistoryEntry,
  type NewYearRoundTeamOutcome,
  type NewYearSnapshot,
  type NewYearTeam,
  type PortraitStep,
  type PortraitSubmission,
  type PortraitTeamResult,
} from '../shared/newYearQuiz.ts';

const SSE_HEARTBEAT_MS = 20_000;
const MAX_TEAMS = 16;
const MAX_GAMES = 64;
const GAME_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface NewYearAdminAuth {
  pin?: string;
  hostToken?: string;
}

export class NewYearHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface StoredTeam {
  id: string;
  name: string;
  color: string;
  score: number;
  isKidsTeam?: boolean;
  token: string;
  joinedAt: number;
}

interface StoredConfidenceRound {
  questionId: string;
  prompt: string;
  unit: string;
  hint?: string;
  explanation?: string;
  answer: number;
  allowNegative?: boolean;
  status: NewYearConfidenceStatus;
  startedAt: number;
  endsAt: number | null;
  revealNonce: number;
  revealAnswerAt: number | null;
  submissions: Record<string, ConfidenceSubmission>;
  results: ConfidenceTeamResult[] | null;
  scored: boolean;
}

interface StoredPortraitRound {
  questionId: string;
  name: string;
  aliases: string[];
  lifespan: string;
  memorialLabel?: string;
  imageUrl: string;
  clues: [string, string, string];
  summary: string;
  status: NewYearPortraitStatus;
  step: PortraitStep;
  startedAt: number;
  submissions: Record<string, PortraitSubmission>;
  results: PortraitTeamResult[] | null;
  scored: boolean;
}

interface StoredMatchRound {
  setId: string;
  title: string;
  subtitle: string;
  pairs: MatchPairItem[];
  distractors: MatchPublicWork[];
  workOrder: string[];
  status: NewYearMatchStatus;
  timeLimitSec: number | null;
  startedAt: number;
  endsAt: number | null;
  revealNonce: number;
  revealAnswerAt: number | null;
  submissions: Record<string, MatchSubmission>;
  results: MatchTeamResult[] | null;
  scored: boolean;
}

interface StoredGameState {
  code: string;
  adminPin: string;
  hostToken: string;
  version: number;
  title: string;
  subtitle: string;
  phase: NewYearPhase;
  teams: StoredTeam[];
  announcement: NewYearAnnouncement | null;
  roundHistory: NewYearRoundHistoryEntry[];
  confidenceQuestions: NewYearConfidenceQuestion[];
  portraitQuestions: NewYearPortraitQuestion[];
  matchSets: NewYearMatchSet[];
  activeConfidenceRound: StoredConfidenceRound | null;
  activePortraitRound: StoredPortraitRound | null;
  activeMatchRound: StoredMatchRound | null;
  createdAt: number;
  updatedAt: number;
}

interface StoredRegistry {
  schemaVersion: 2;
  games: Record<string, StoredGameState>;
}

interface SseClient {
  id: string;
  role: NewYearRole;
  teamId?: string;
  res: ServerResponse;
}

export interface NewYearManagerOptions {
  /** Sökväg till JSON-fil för persistens. Sätt till null för rent minnesläge (t.ex. i tester). */
  statePath?: string | null;
  /** Admin-PIN för /nyar/admin (standard: process.env.NYAR_ADMIN_PIN ?? '2027'). */
  adminPin?: string;
  now?: () => number;
}

const DEFAULT_CONFIDENCE_QUESTIONS: NewYearConfidenceQuestion[] = [
  // Musik, film & popkultur 2026
  {
    id: 'conf-2026-esc-points',
    kind: 'confidence',
    prompt: 'Bulgarien (Dara – "Bangaranga") vann Eurovision Song Contest 2026. Hur många poäng fick vinnarlåten totalt?',
    unit: 'poäng',
    answer: 516,
    explanation: 'Bulgarien vann Eurovision 2026 med 516 poäng (204 från jurygrupperna + 312 från tittarna).',
  },
  {
    id: 'conf-2026-esc-countries',
    kind: 'confidence',
    prompt: 'Hur många länder deltog i Eurovision Song Contest 2026?',
    unit: 'länder',
    answer: 35,
    explanation: '35 länder deltog i Eurovision Song Contest 2026.',
  },
  {
    id: 'conf-2026-mello-points',
    kind: 'confidence',
    prompt: 'Felicia vann Melodifestivalen 2026 med "My System". Hur många poäng fick hon totalt i finalen?',
    unit: 'poäng',
    answer: 161,
    explanation: 'Felicia samlade ihop 161 poäng i finalen (71 från internationella juryer + 90 från tittarna).',
  },
  {
    id: 'conf-2026-oscars-runtime',
    kind: 'confidence',
    prompt: 'Hur många minuter lång var den 98:e Oscarsgalan i mars 2026 (ledd av Conan O\'Brien)?',
    unit: 'minuter',
    answer: 220,
    explanation: 'Oscarsgalan 2026 pågick i 3 timmar och 40 minuter — exakt 220 minuter.',
  },
  {
    id: 'conf-2026-odyssey-runtime',
    kind: 'confidence',
    prompt: 'Christopher Nolans epos "The Odyssey" var en av 2026 års största biosuccéer. Hur många minuter lång är filmen?',
    unit: 'minuter',
    answer: 172,
    explanation: 'Christopher Nolans "The Odyssey" är 2 timmar och 52 minuter lång (172 minuter).',
  },
  {
    id: 'conf-2026-gtavi-wait',
    kind: 'confidence',
    prompt: 'I november 2026 släpptes äntligen "Grand Theft Auto VI". Hur många månader gick det mellan släppet av GTA V (september 2013) och GTA VI?',
    unit: 'månader',
    answer: 158,
    explanation: 'Det gick 13 år och 2 månader mellan GTA V (17 sep 2013) och GTA VI (19 nov 2026) — 158 månader.',
  },

  // Sport 2026
  {
    id: 'conf-2026-wc-goals',
    kind: 'confidence',
    prompt: 'Hur många mål gjordes totalt under hela fotbolls-VM 2026 (där Spanien slog Argentina i finalen)?',
    unit: 'mål',
    answer: 308,
    explanation: 'Det gjordes 308 mål på 104 matcher i fotbolls-VM 2026 (ett snitt på 2,96 mål per match).',
  },
  {
    id: 'conf-2026-wc-matches',
    kind: 'confidence',
    prompt: 'Fotbolls-VM 2026 var det första mästerskapet med 48 lag. Hur många matcher spelades totalt i turneringen?',
    unit: 'matcher',
    answer: 104,
    explanation: 'Med det nya 48-lagsformatet utökades fotbolls-VM från 64 till 104 matcher.',
  },
  {
    id: 'conf-2026-os-norway',
    kind: 'confidence',
    prompt: 'Norge satte historiskt rekord i vinter-OS i Milano-Cortina 2026. Hur många medaljer tog de totalt?',
    unit: 'medaljer',
    answer: 41,
    explanation: 'Norge toppade medaljligan med rekordstora 41 medaljer (18 guld, 12 silver, 11 brons). Sverige tog 18.',
  },
  {
    id: 'conf-2026-os-events',
    kind: 'confidence',
    prompt: 'Hur många medaljgrenar tävlades det i totalt under vinter-OS i Milano-Cortina 2026?',
    unit: 'grenar',
    answer: 116,
    explanation: 'Totalt avgjordes 116 medaljgrenar fördelade på 8 sporter och 16 discipliner i Milano-Cortina 2026.',
  },
  {
    id: 'conf-2026-mondo-wr',
    kind: 'confidence',
    prompt: 'Hur högt hoppade Armand "Mondo" Duplantis när han satte nytt världsrekord i Uppsala i mars 2026 (i centimeter)?',
    unit: 'cm',
    answer: 631,
    explanation: 'Mondo Duplantis klarade 6,31 meter (631 cm) på Mondo Classic i Uppsala — hans 15:e världsrekord.',
  },
  {
    id: 'conf-2026-vasaloppet-time',
    kind: 'confidence',
    prompt: 'Oskar Kardin vann Vasaloppet 2026. Hur många minuter tog det för honom att åka de 9 milen (avrundat till närmaste hel minut)?',
    unit: 'minuter',
    answer: 255,
    explanation: 'Oskar Kardin gick i mål på 4 timmar, 14 minuter och 45 sekunder — alltså 255 minuter.',
  },

  // Sverige 2026
  {
    id: 'conf-2026-musikhjalpen',
    kind: 'confidence',
    prompt: 'Hur många miljoner kronor samlade svenska folket in i Musikhjälpen 2026 i Linköping (avrundat till hel miljon)?',
    unit: 'miljoner kr',
    answer: 72,
    explanation: 'Musikhjälpen 2026 samlade in 71 586 556 kr (≈ 72 miljoner kr) för psykisk hälsa i krig och kris.',
  },
  {
    id: 'conf-2026-nyord',
    kind: 'confidence',
    prompt: 'Den 28 december släppte Språkrådet 2026 års nyordslista (med bl.a. "slopaganda" och "helveteslarv"). Hur många ord kom med på listan?',
    unit: 'ord',
    answer: 23,
    explanation: 'Språkrådets nyordslista för 2026 innehåller 23 nya ord och uttryck.',
  },
  {
    id: 'conf-2026-sommar-p1',
    kind: 'confidence',
    prompt: 'Hur många sommarpratare sände i "Sommar i P1" sommaren 2026?',
    unit: 'sommarpratare',
    answer: 58,
    explanation: 'Totalt 58 sommarvärdar sände dagligen från midsommardagen den 20 juni till den 16 augusti 2026.',
  },
  {
    id: 'conf-2026-val-s-mandat',
    kind: 'confidence',
    prompt: 'Socialdemokraterna blev största parti i riksdagsvalet 2026. Hur många mandat (av 349) fick de?',
    unit: 'mandat',
    answer: 99,
    explanation: 'Socialdemokraterna fick 28,02 % av rösterna och precis 99 mandat i riksdagsvalet 2026.',
  },
  {
    id: 'conf-2026-val-turnout',
    kind: 'confidence',
    prompt: 'Hur många procent av de röstberättigade röstade i riksdagsvalet 2026 (avrundat till närmaste heltal)?',
    unit: '%',
    answer: 85,
    explanation: 'Valdeltagandet i riksdagsvalet 2026 landade på 84,89 % — upp från 84,22 % år 2022.',
  },

  // Världen, rymden & kuriosa 2026
  {
    id: 'conf-2026-sagrada-years',
    kind: 'confidence',
    prompt: 'I februari 2026 nådde Sagrada Família i Barcelona sin slutliga topphöjd (172,5 m) och blev världens högsta kyrka. Hur många år efter byggstarten skedde det?',
    unit: 'år',
    answer: 144,
    explanation: 'Byggstarten var den 19 mars 1882 — 144 år innan det centrala tornet nådde sin slutliga höjd 2026.',
  },
  {
    id: 'conf-2026-artemis2-hours',
    kind: 'confidence',
    prompt: 'I april 2026 flög astronauterna i "Artemis II" runt månen. Hur många timmar varade hela rymdresan (avrundat till närmaste hel timme)?',
    unit: 'timmar',
    answer: 218,
    explanation: 'Artemis II varade i 9 dygn, 1 timme och 32 minuter — ungefär 218 timmar från uppskjutning till landning i Stilla havet.',
  },
  {
    id: 'conf-2026-nobel-peace-age',
    kind: 'confidence',
    prompt: 'Den sydafrikanska juristen Navi Pillay fick Nobels fredspris 2026. Hur gammal var hon när hon tilldelades priset?',
    unit: 'år',
    answer: 85,
    explanation: 'Navi Pillay är född den 4 september 1941 och var 85 år gammal när hon tilldelades fredspriset 2026.',
  },
];

const WIKI_THUMB_BASE = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/';
const WIKI_UPLOAD_BASE = 'https://upload.wikimedia.org/wikipedia/commons/';
const WIKI_THUMB_QS = '?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail';

const DEFAULT_PORTRAIT_QUESTIONS: NewYearPortraitQuestion[] = [
  {
    id: 'portrait-sam-neill',
    kind: 'portrait',
    name: 'Sam Neill',
    aliases: ['Neill', 'Sir Sam Neill', 'Alan Grant'],
    lifespan: '1947–2026',
    memorialLabel: 'In Memoriam',
    imageUrl: `${WIKI_THUMB_BASE}f/f3/Sir_Sam_Neill_2022.jpg/500px-Sir_Sam_Neill_2022.jpg${WIKI_THUMB_QS}`,
    clues: [
      'Född 1947 på Nordirland men växte upp i Nya Zeeland — drev även sin egen vingård i Central Otago',
      'Skådespelare som synts i både "Jakten på Röd Oktober", "Pianot" och som kommissarie i "Peaky Blinders"',
      'Mest känd världen över som paleontologen Dr. Alan Grant i "Jurassic Park"',
    ],
    summary: 'Nyzeeländsk skådespelare, mest känd från Jurassic Park, Pianot och Peaky Blinders.',
  },
  {
    id: 'portrait-clint-eastwood',
    kind: 'portrait',
    name: 'Clint Eastwood',
    aliases: ['Eastwood', 'Clintan'],
    lifespan: '1930–2026',
    memorialLabel: 'In Memoriam',
    imageUrl: `${WIKI_THUMB_BASE}7/7e/Clint_Eastwood_at_2010_New_York_Film_Festival.jpg/500px-Clint_Eastwood_at_2010_New_York_Film_Festival.jpg${WIKI_THUMB_QS}`,
    clues: [
      'Född 1930 i San Francisco — blev på 1980-talet borgmästare i den lilla staden Carmel',
      'Flerfaldig Oscarsvinnare som först slog igenom i spaghettivästerns på 1960-talet',
      'Spelade kommissarie Dirty Harry och regisserade "Unforgiven" och "Million Dollar Baby"',
    ],
    summary: 'Hollywoodlegend både framför och bakom kameran med över sju decennier i filmhistorien.',
  },
  {
    id: 'portrait-chuck-norris',
    kind: 'portrait',
    name: 'Chuck Norris',
    aliases: ['Norris', 'Carlos Ray Norris'],
    lifespan: '1940–2026',
    memorialLabel: 'In Memoriam',
    imageUrl: `${WIKI_THUMB_BASE}d/d6/Chuck_Norris%2C_The_Delta_Force_1986_%28slight_cropped%29.jpg/500px-Chuck_Norris%2C_The_Delta_Force_1986_%28slight_cropped%29.jpg${WIKI_THUMB_QS}`,
    clues: [
      'Född 1940 i Oklahoma — tjänstgjorde i amerikanska flygvapnet i Sydkorea där han började träna kampsport',
      'Sexfaldig världsmästare i karate som sedan blev en av 1980-talets största actionhjältar',
      'Huvudrollen i "Walker, Texas Ranger" — och föremål för tusentals skämtsamma "fakta" på nätet',
    ],
    summary: 'Världsmästare i karate, actionstjärna och internetkultur-ikon.',
  },
  {
    id: 'portrait-harald-v',
    kind: 'portrait',
    name: 'Harald V av Norge',
    aliases: ['Harald V', 'Kung Harald', 'Kong Harald', 'Harald', 'Harald 5', 'Kung Harald V'],
    lifespan: '1937–2026',
    memorialLabel: 'In Memoriam',
    imageUrl: `${WIKI_THUMB_BASE}d/d1/Harald_V_of_Norway_in_Slovenia_in_2011_%28crop%29.jpg/500px-Harald_V_of_Norway_in_Slovenia_in_2011_%28crop%29.jpg${WIKI_THUMB_QS}`,
    clues: [
      'Född 1937 — tävlade i segling i tre olika olympiska spel (1964, 1968 och 1972)',
      'Väntade i nästan tio år på tillstånd att få gifta sig med sin Sonja 1968',
      'Tillträdde 1991 som vårt västra grannlands kung',
    ],
    summary: 'Norges omtyckte kung sedan 1991, gift med drottning Sonja.',
  },
  {
    id: 'portrait-michael-caine',
    kind: 'portrait',
    name: 'Michael Caine',
    aliases: ['Caine', 'Sir Michael Caine'],
    lifespan: '1933–2026',
    memorialLabel: 'In Memoriam',
    imageUrl: `${WIKI_UPLOAD_BASE}f/f4/Sir_Michael_Caine%2C_28th_EFA_Awards_2015%2C_Berlin_%28cropped%29.jpg`,
    clues: [
      'Född 1933 i södra London under namnet Maurice Micklewhite — tog sitt artistnamn från en gammal film',
      'Brittisk karaktärsskådespelare med två Oscars för bästa biroll och över 160 filmer',
      'Spelade butlern Alfred i Christopher Nolans Batman-filmer och huvudrollen i "The Italian Job"',
    ],
    summary: 'En av Storbritanniens mest älskade skådespelare genom tiderna.',
  },
  {
    id: 'portrait-patrick-stewart',
    kind: 'portrait',
    name: 'Patrick Stewart',
    aliases: ['Stewart', 'Sir Patrick Stewart', 'Picard'],
    lifespan: '1940–2026',
    memorialLabel: 'In Memoriam',
    imageUrl: `${WIKI_THUMB_BASE}c/cd/Patrick_Stewart_1999_%28retouch%29.jpg/500px-Patrick_Stewart_1999_%28retouch%29.jpg${WIKI_THUMB_QS}`,
    clues: [
      'Född 1940 i Yorkshire — tillbringade nästan tre decennier på scen med Royal Shakespeare Company',
      'Brittisk skådespelare som slog igenom sent i Hollywood i två av världens största sci-fi-serier',
      'Kapten Jean-Luc Picard i "Star Trek" och Professor X i "X-Men"',
    ],
    summary: 'Klassiskt skolad brittisk skådespelare som blev sci-fi- och superhjälteikon.',
  },
  {
    id: 'portrait-warren-buffett',
    kind: 'portrait',
    name: 'Warren Buffett',
    aliases: ['Buffett', 'Buffet'],
    lifespan: '1930–2026',
    memorialLabel: 'In Memoriam',
    imageUrl: `${WIKI_THUMB_BASE}d/d4/Warren_Buffett_at_the_2015_SelectUSA_Investment_Summit_%28cropped%29.jpg/500px-Warren_Buffett_at_the_2015_SelectUSA_Investment_Summit_%28cropped%29.jpg${WIKI_THUMB_QS}`,
    clues: [
      'Född 1930 i Nebraska — köpte sin första aktie som elvaåring och bodde kvar i samma hus från 1958',
      'En av världens rikaste personer som lovade att skänka bort 99 % av sin förmögenhet',
      'Kallades "Oraklet från Omaha" och ledde investmentbolaget Berkshire Hathaway',
    ],
    summary: 'Legendarisk värdeinvesterare och långvarig VD för Berkshire Hathaway.',
  },
  {
    id: 'portrait-ali-khamenei',
    kind: 'portrait',
    name: 'Ali Khamenei',
    aliases: ['Khamenei', 'Ayatollah Khamenei', 'Ayatolla Khamenei'],
    lifespan: '1939–2026',
    imageUrl: `${WIKI_THUMB_BASE}e/e2/Ali_Khamenei_Nowruz_message_official_portrait_1397_02.jpg/500px-Ali_Khamenei_Nowruz_message_official_portrait_1397_02.jpg${WIKI_THUMB_QS}`,
    clues: [
      'Född 1939 i Mashhad — skadades svårt i ett bombattentat 1981 som förlamade hans högra arm',
      'Var först sitt lands president under 1980-talet innan han tog över den mäktigaste posten 1989',
      'Irans högste religiöse och politiske ledare i över 35 år',
    ],
    summary: 'Irans högste ledare från 1989 till sin död 2026.',
  },
];

const MATCH_PAIR_POOL: readonly MatchPairItem[] = [
  {
    id: 'robert-duvall',
    name: 'Robert Duvall',
    lifespan: '1931–2026',
    imageUrl: `${WIKI_THUMB_BASE}f/f9/Robert_Duvall_%28actor%2C_at_home%2C_New_York_City_apartment%2C_1984%29_%28cropped%29.jpg/500px-Robert_Duvall_%28actor%2C_at_home%2C_New_York_City_apartment%2C_1984%29_%28cropped%29.jpg${WIKI_THUMB_QS}`,
    workLabel: 'Gudfadern',
  },
  {
    id: 'dolly-parton',
    name: 'Dolly Parton',
    lifespan: '1946–2026',
    imageUrl: `${WIKI_THUMB_BASE}d/d8/Dolly_Parton_accepting_Liseberg_Applause_Award_2010_portrait.jpg/500px-Dolly_Parton_accepting_Liseberg_Applause_Award_2010_portrait.jpg${WIKI_THUMB_QS}`,
    workLabel: 'Jolene',
  },
  {
    id: 'tim-curry',
    name: 'Tim Curry',
    lifespan: '1946–2026',
    imageUrl: `${WIKI_THUMB_BASE}5/58/Tim_Curry_cropped.jpg/500px-Tim_Curry_cropped.jpg${WIKI_THUMB_QS}`,
    workLabel: 'Rocky Horror Picture Show',
  },
  {
    id: 'bonnie-tyler',
    name: 'Bonnie Tyler',
    lifespan: '1951–2026',
    imageUrl: `${WIKI_THUMB_BASE}0/02/2016_Bonnie_Tyler_-_by_2eight_-_DSC8647.jpg/500px-2016_Bonnie_Tyler_-_by_2eight_-_DSC8647.jpg${WIKI_THUMB_QS}`,
    workLabel: 'Total Eclipse of the Heart',
  },
  {
    id: 'staffan-westerberg',
    name: 'Staffan Westerberg',
    lifespan: '1934–2026',
    imageUrl: `${WIKI_THUMB_BASE}2/20/Staffan_Westerberg_1967-07-05.jpg/500px-Staffan_Westerberg_1967-07-05.jpg${WIKI_THUMB_QS}`,
    workLabel: 'Vilse i pannkakan',
  },
  {
    id: 'scott-adams',
    name: 'Scott Adams',
    lifespan: '1957–2026',
    imageUrl: `${WIKI_THUMB_BASE}0/07/Scott_Adams_2017.png/500px-Scott_Adams_2017.png${WIKI_THUMB_QS}`,
    workLabel: 'Dilbert',
  },
  {
    id: 'frank-miller',
    name: 'Frank Miller',
    lifespan: '1957–2026',
    imageUrl: `${WIKI_THUMB_BASE}e/e7/Frank_Miller_on_stage_3_-_Singapore_Comic_Con_2026_-_04_Dec_-_RSKY_%28cropped%29.jpg/500px-Frank_Miller_on_stage_3_-_Singapore_Comic_Con_2026_-_04_Dec_-_RSKY_%28cropped%29.jpg${WIKI_THUMB_QS}`,
    workLabel: 'Sin City',
  },
  {
    id: 'ted-turner',
    name: 'Ted Turner',
    lifespan: '1938–2026',
    imageUrl: `${WIKI_THUMB_BASE}d/db/Ted_Turner_April_1985_%28cropped%29.jpg/500px-Ted_Turner_April_1985_%28cropped%29.jpg${WIKI_THUMB_QS}`,
    workLabel: 'CNN',
  },
];

const SET1_DISTRACTORS: MatchPublicWork[] = [
  { workId: 'fake-scarface', workLabel: 'Scarface' },
  { workId: 'fake-i-will-survive', workLabel: 'I Will Survive' },
];

const SET2_DISTRACTORS: MatchPublicWork[] = [
  { workId: 'fake-fem-myror', workLabel: 'Fem myror är fler än fyra elefanter' },
  { workId: 'fake-watchmen', workLabel: 'Watchmen' },
];

const DEFAULT_MATCH_SETS: NewYearMatchSet[] = [
  {
    id: 'match-set-1',
    kind: 'match',
    title: 'Para ihop 1: Film & Musik',
    subtitle: '4 ansikten, 6 verk — två är villospår!',
    pairs: MATCH_PAIR_POOL.slice(0, 4).map((p) => ({ ...p })),
    distractors: SET1_DISTRACTORS.map((d) => ({ ...d })),
  },
  {
    id: 'match-set-2',
    kind: 'match',
    title: 'Para ihop 2: Serier, TV & Media',
    subtitle: '4 ansikten, 6 verk — två är villospår!',
    pairs: MATCH_PAIR_POOL.slice(4, 8).map((p) => ({ ...p })),
    distractors: SET2_DISTRACTORS.map((d) => ({ ...d })),
  },
  {
    id: 'match-set-all',
    kind: 'match',
    title: 'Stora utmaningen: Alla 8 på en gång',
    subtitle: '8 ansikten, 12 verk — fyra är villospår!',
    pairs: MATCH_PAIR_POOL.map((p) => ({ ...p })),
    distractors: [...SET1_DISTRACTORS, ...SET2_DISTRACTORS].map((d) => ({ ...d })),
  },
];

function shuffleWorkIds(ids: readonly string[]): string[] {
  const arr = [...ids];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  // Undvik att ordningen av en slump blir identisk med porträttordningen
  if (arr.length > 1 && arr.every((id, idx) => id === ids[idx])) {
    arr.push(arr.shift()!);
  }
  return arr;
}

function randomId(bytes = 6): string {
  return randomBytes(bytes).toString('hex');
}

function randomGameCode(): string {
  const bytes = randomBytes(NYAR_GAME_CODE_LENGTH);
  let code = '';
  for (let i = 0; i < NYAR_GAME_CODE_LENGTH; i++) {
    code += NYAR_GAME_CODE_ALPHABET[bytes[i]! % NYAR_GAME_CODE_ALPHABET.length]!;
  }
  return code;
}

function randomNumericPin(): string {
  const bytes = randomBytes(4);
  let pin = '';
  for (let i = 0; i < 4; i++) {
    pin += String(bytes[i]! % 10);
  }
  return pin;
}

function createInitialGameState(
  code: string,
  adminPin: string,
  now: number,
  meta?: { title?: string; subtitle?: string }
): StoredGameState {
  return {
    code,
    adminPin,
    hostToken: randomId(16),
    version: 1,
    title: meta?.title || 'Nyårsquiz 2026',
    subtitle: meta?.subtitle ?? 'Året som gick — på ett lite roligare sätt',
    phase: 'lobby',
    teams: [],
    announcement: null,
    roundHistory: [],
    confidenceQuestions: DEFAULT_CONFIDENCE_QUESTIONS.map((q) => ({ ...q })),
    portraitQuestions: DEFAULT_PORTRAIT_QUESTIONS.map((q) => ({
      ...q,
      aliases: [...q.aliases],
      clues: [...q.clues] as [string, string, string],
    })),
    matchSets: DEFAULT_MATCH_SETS.map((s) => ({
      ...s,
      pairs: s.pairs.map((p) => ({ ...p })),
      ...(s.distractors ? { distractors: s.distractors.map((d) => ({ ...d })) } : {}),
    })),
    activeConfidenceRound: null,
    activePortraitRound: null,
    activeMatchRound: null,
    createdAt: now,
    updatedAt: now,
  };
}

function hydrateGameState(
  raw: Partial<StoredGameState>,
  code: string,
  fallbackPin: string,
  now: number
): StoredGameState {
  const initial = createInitialGameState(code, fallbackPin, now);
  const customConfidenceQuestions = Array.isArray(raw.confidenceQuestions)
    ? raw.confidenceQuestions.filter(
        (q) =>
          typeof q?.id === 'string' &&
          !q.id.startsWith('demo-conf-') &&
          !initial.confidenceQuestions.some((d) => d.id === q.id)
      )
    : [];

  return {
    code,
    adminPin:
      typeof raw.adminPin === 'string' && raw.adminPin.trim()
        ? raw.adminPin.trim()
        : fallbackPin,
    hostToken:
      typeof raw.hostToken === 'string' && raw.hostToken.trim()
        ? raw.hostToken.trim()
        : initial.hostToken,
    version: typeof raw.version === 'number' ? raw.version : initial.version,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : initial.title,
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : initial.subtitle,
    phase: isValidNewYearPhase(raw.phase) ? raw.phase : initial.phase,
    teams: Array.isArray(raw.teams) ? raw.teams : [],
    announcement:
      raw.announcement && typeof raw.announcement.text === 'string'
        ? raw.announcement
        : null,
    roundHistory: Array.isArray(raw.roundHistory) ? raw.roundHistory : [],
    confidenceQuestions: [...customConfidenceQuestions, ...initial.confidenceQuestions],
    // Använd alltid uppdaterad kod-lista för porträtt- & matchningsfrågor tills redigerings-UI byggs
    portraitQuestions: initial.portraitQuestions,
    matchSets: initial.matchSets,
    activeConfidenceRound: raw.activeConfidenceRound ?? null,
    activePortraitRound: raw.activePortraitRound ?? null,
    activeMatchRound: raw.activeMatchRound ?? null,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now,
  };
}

export class NewYearQuizManager {
  private readonly statePath: string | null;
  private readonly masterPin: string;
  private readonly now: () => number;
  private readonly games = new Map<string, StoredGameState>();
  private readonly clientsByGame = new Map<string, Map<string, SseClient>>();
  private readonly heartbeatTimer: ReturnType<typeof setInterval>;

  constructor(options: NewYearManagerOptions = {}) {
    this.statePath = options.statePath === undefined ? null : options.statePath;
    this.masterPin = (options.adminPin ?? process.env.NYAR_ADMIN_PIN ?? '2027').trim() || '2027';
    this.now = options.now ?? (() => Date.now());
    this.loadRegistry();

    this.heartbeatTimer = setInterval(() => {
      for (const clients of this.clientsByGame.values()) {
        for (const [id, client] of clients) {
          if (client.res.writableEnded) {
            clients.delete(id);
            continue;
          }
          try {
            client.res.write(': ping\n\n');
          } catch {
            clients.delete(id);
          }
        }
      }
    }, SSE_HEARTBEAT_MS);
    this.heartbeatTimer.unref();
  }

  private loadRegistry(): void {
    if (!this.statePath || !existsSync(this.statePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.statePath, 'utf8')) as
        | Partial<StoredRegistry>
        | Partial<StoredGameState>;
      const now = this.now();

      if (
        parsed &&
        typeof parsed === 'object' &&
        'schemaVersion' in parsed &&
        parsed.schemaVersion === 2 &&
        parsed.games &&
        typeof parsed.games === 'object'
      ) {
        for (const [rawKey, rawGame] of Object.entries(parsed.games)) {
          const code = normalizeNewYearGameCode(rawGame?.code ?? rawKey);
          if (!code || !rawGame) continue;
          this.games.set(code, hydrateGameState(rawGame, code, this.masterPin, now));
        }
        this.pruneExpiredGames();
        return;
      }

      // Migrera äldre singel-spelsfil (v1) till rumskod NYAR om den innehåller lag
      const legacy = parsed as Partial<StoredGameState>;
      if (Array.isArray(legacy?.teams) && legacy.teams.length > 0) {
        this.games.set('NYAR', hydrateGameState(legacy, 'NYAR', this.masterPin, now));
      }
    } catch (err) {
      console.warn('[nyar] Kunde inte läsa sparad nyårsstatus, startar rent:', err);
    }
  }

  private persist(): void {
    if (!this.statePath) return;
    try {
      mkdirSync(dirname(this.statePath), { recursive: true });
      const registry: StoredRegistry = {
        schemaVersion: 2,
        games: Object.fromEntries(this.games.entries()),
      };
      const tmpPath = `${this.statePath}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(registry, null, 2), 'utf8');
      renameSync(tmpPath, this.statePath);
    } catch (err) {
      console.error('[nyar] Kunde inte spara nyårsstatus:', err);
    }
  }

  private pruneExpiredGames(): void {
    const now = this.now();
    for (const [code, game] of this.games) {
      const activeClients = this.clientsByGame.get(code)?.size ?? 0;
      if (activeClients === 0 && now - game.updatedAt > GAME_TTL_MS) {
        this.games.delete(code);
        this.clientsByGame.delete(code);
      }
    }
    if (this.games.size > MAX_GAMES) {
      const sorted = [...this.games.values()].sort((a, b) => a.updatedAt - b.updatedAt);
      for (const game of sorted) {
        if (this.games.size <= MAX_GAMES) break;
        const activeClients = this.clientsByGame.get(game.code)?.size ?? 0;
        if (activeClients === 0) {
          this.games.delete(game.code);
          this.clientsByGame.delete(game.code);
        }
      }
    }
  }

  private requireGame(rawCode: string): StoredGameState {
    const code = normalizeNewYearGameCode(rawCode);
    if (!code) {
      throw new NewYearHttpError(400, 'Ogiltig rumskod (ska vara 4 tecken)');
    }
    const game = this.games.get(code);
    if (!game) {
      throw new NewYearHttpError(404, `Spelet ${code} hittades inte`);
    }
    return game;
  }

  private getGameClients(code: string): Map<string, SseClient> {
    let map = this.clientsByGame.get(code);
    if (!map) {
      map = new Map<string, SseClient>();
      this.clientsByGame.set(code, map);
    }
    return map;
  }

  public createGame(req: CreateNewYearGameRequest = {}): CreateNewYearGameResponse {
    this.pruneExpiredGames();

    let code = '';
    for (let attempt = 0; attempt < 40; attempt++) {
      const candidate = randomGameCode();
      if (!this.games.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      throw new NewYearHttpError(503, 'Kunde inte generera en ledig rumskod');
    }

    const title = sanitizeNyarText(req.title, MAX_NYAR_TITLE_LENGTH) || 'Nyårsquiz 2026';
    const subtitle =
      req.subtitle !== undefined
        ? sanitizeNyarText(req.subtitle, MAX_NYAR_ANNOUNCEMENT_LENGTH)
        : 'Året som gick — på ett lite roligare sätt';
    const requestedPin = sanitizeNyarText(req.adminPin, MAX_NYAR_PIN_LENGTH);
    const adminPin = requestedPin || randomNumericPin();

    const game = createInitialGameState(code, adminPin, this.now(), { title, subtitle });
    this.games.set(code, game);
    this.persist();

    return {
      code,
      adminPin,
      hostToken: game.hostToken,
      snapshot: this.buildSnapshot(game, 'admin'),
    };
  }

  public getPublicInfo(rawCode: string): NewYearGamePublicInfo | null {
    const code = normalizeNewYearGameCode(rawCode);
    if (!code) return null;
    const game = this.games.get(code);
    if (!game) return null;
    return {
      code: game.code,
      title: game.title,
      subtitle: game.subtitle,
      phase: game.phase,
      teamCount: game.teams.length,
      createdAt: game.createdAt,
      updatedAt: game.updatedAt,
    };
  }

  private getConnectedTeamIds(code: string): Set<string> {
    const connected = new Set<string>();
    const clients = this.clientsByGame.get(code);
    if (!clients) return connected;
    for (const client of clients.values()) {
      if (client.role === 'team' && client.teamId) {
        connected.add(client.teamId);
      }
    }
    return connected;
  }

  private getConnectedScreenCount(code: string): number {
    const clients = this.clientsByGame.get(code);
    if (!clients) return 0;
    let count = 0;
    for (const client of clients.values()) {
      if (client.role === 'screen') count++;
    }
    return count;
  }

  private projectConfidenceRound(
    game: StoredGameState,
    role: NewYearRole,
    teamId?: string
  ): NewYearConfidenceRoundView | null {
    const round = game.activeConfidenceRound;
    if (!round) return null;

    const revealed = round.status === 'revealed';
    const guessesRevealed = round.status === 'guesses_revealed';
    const view: NewYearConfidenceRoundView = {
      questionId: round.questionId,
      prompt: round.prompt,
      unit: round.unit,
      ...(round.hint ? { hint: round.hint } : {}),
      ...(round.allowNegative ? { allowNegative: true } : {}),
      status: round.status,
      startedAt: round.startedAt,
      endsAt: round.endsAt,
      revealNonce: round.revealNonce,
      revealAnswerAt: round.revealAnswerAt ?? null,
      answeredTeamIds: Object.keys(round.submissions),
    };

    if (role === 'team' && teamId) {
      view.mySubmission = round.submissions[teamId] ?? null;
    }

    if (role === 'admin' || revealed) {
      view.answer = round.answer;
      if (round.explanation) view.explanation = round.explanation;
    }

    if (revealed && round.results) {
      view.results = round.results;
    } else if (guessesRevealed) {
      // Skicka lagens gissningar & intervall UTAN facit eller träff-status!
      view.results = this.buildGuessPreviewResults(game, round);
    }

    return view;
  }

  private buildGuessPreviewResults(
    game: StoredGameState,
    round: StoredConfidenceRound
  ): ConfidenceTeamResult[] {
    const list: ConfidenceTeamResult[] = [];
    for (const team of game.teams) {
      const sub = round.submissions[team.id];
      if (!sub) continue;
      const interval = computeConfidenceInterval(sub.value, sub.marginPct, {
        allowNegative: round.allowNegative,
      });
      list.push({
        teamId: team.id,
        teamName: team.name,
        teamColor: team.color,
        value: sub.value,
        marginPct: sub.marginPct,
        low: interval.low,
        high: interval.high,
        points: interval.points,
      });
    }
    return list;
  }

  private projectPortraitRound(
    game: StoredGameState,
    role: NewYearRole,
    teamId?: string
  ): NewYearPortraitRoundView | null {
    const round = game.activePortraitRound;
    if (!round) return null;

    const revealed = round.status === 'revealed';
    const visibleCount = revealed ? 3 : round.step;
    const view: NewYearPortraitRoundView = {
      questionId: round.questionId,
      imageUrl: round.imageUrl,
      status: round.status,
      step: round.step,
      visibleClues: round.clues.slice(0, visibleCount),
      startedAt: round.startedAt,
      lockedTeams: Object.values(round.submissions).map((s) => ({
        teamId: s.teamId,
        lockedStep: s.lockedStep,
      })),
    };

    if (role === 'team' && teamId) {
      view.mySubmission = round.submissions[teamId] ?? null;
    }

    if (role === 'admin' || revealed) {
      view.answerName = round.name;
      view.lifespan = round.lifespan;
      if (round.memorialLabel) view.memorialLabel = round.memorialLabel;
      view.summary = round.summary;
    }

    if (revealed && round.results) {
      view.results = round.results;
    } else if (role === 'admin') {
      // Admin kan se lagens inlåsta svar live i kontrollpanelen
      view.results = this.evaluatePortraitSubmissions(game, round);
    }

    return view;
  }

  private evaluatePortraitSubmissions(
    game: StoredGameState,
    round: StoredPortraitRound
  ): PortraitTeamResult[] {
    const list: PortraitTeamResult[] = [];
    for (const team of game.teams) {
      const sub = round.submissions[team.id];
      if (!sub) continue;
      const correct = isPortraitGuessCorrect(sub.guess, round.name, round.aliases);
      const points = correct ? getPortraitStepPoints(sub.lockedStep) : 0;
      list.push({
        teamId: team.id,
        teamName: team.name,
        teamColor: team.color,
        guess: sub.guess,
        lockedStep: sub.lockedStep,
        correct,
        points,
      });
    }
    return list;
  }

  private projectMatchRound(
    game: StoredGameState,
    role: NewYearRole,
    teamId?: string
  ): NewYearMatchRoundView | null {
    const round = game.activeMatchRound;
    if (!round) return null;

    const revealed = round.status === 'revealed';
    const isIntro = round.status === 'intro';
    const workById = new Map<string, MatchPublicWork>();
    for (const p of round.pairs) {
      workById.set(p.id, { workId: p.id, workLabel: p.workLabel });
    }
    for (const d of round.distractors ?? []) {
      workById.set(d.workId, d);
    }

    const view: NewYearMatchRoundView = {
      setId: round.setId,
      title: round.title,
      subtitle: round.subtitle,
      status: round.status,
      startedAt: round.startedAt,
      endsAt: round.endsAt,
      revealNonce: round.revealNonce,
      revealAnswerAt: round.revealAnswerAt ?? null,
      pairCount: round.pairs.length,
      workCount: round.pairs.length + (round.distractors?.length ?? 0),
      portraits: isIntro ? [] : round.pairs.map((p) => ({ id: p.id, imageUrl: p.imageUrl })),
      works: isIntro
        ? []
        : round.workOrder
            .map((id) => workById.get(id))
            .filter((w): w is MatchPublicWork => Boolean(w)),
      answeredTeamIds: Object.keys(round.submissions),
    };

    if (role === 'team' && teamId) {
      view.mySubmission = round.submissions[teamId] ?? null;
    }

    if (role === 'admin' || revealed) {
      view.solutionPairs = round.pairs;
      view.distractorLabels = (round.distractors ?? []).map((d) => d.workLabel);
    }

    if (revealed && round.results) {
      view.results = round.results;
    }

    return view;
  }

  private buildSnapshot(
    game: StoredGameState,
    role: NewYearRole = 'screen',
    teamId?: string
  ): NewYearSnapshot {
    const connectedTeams = this.getConnectedTeamIds(game.code);
    const teams: NewYearTeam[] = game.teams.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      score: t.score,
      ...(t.isKidsTeam ? { isKidsTeam: true } : {}),
      connected: connectedTeams.has(t.id),
      joinedAt: t.joinedAt,
    }));

    return {
      code: game.code,
      version: game.version,
      title: game.title,
      subtitle: game.subtitle,
      phase: game.phase,
      teams,
      announcement: game.announcement,
      roundHistory: game.roundHistory,
      activeConfidenceRound: this.projectConfidenceRound(game, role, teamId),
      activePortraitRound: this.projectPortraitRound(game, role, teamId),
      activeMatchRound: this.projectMatchRound(game, role, teamId),
      ...(role === 'admin'
        ? {
            adminPin: game.adminPin,
            confidenceQuestions: game.confidenceQuestions,
            portraitQuestions: game.portraitQuestions,
            matchSets: game.matchSets,
          }
        : {}),
      connectedScreens: this.getConnectedScreenCount(game.code),
      createdAt: game.createdAt,
      updatedAt: game.updatedAt,
    };
  }

  public getSnapshot(rawCode: string, role: NewYearRole = 'screen', teamId?: string): NewYearSnapshot {
    const game = this.requireGame(rawCode);
    return this.buildSnapshot(game, role, teamId);
  }

  private broadcast(game: StoredGameState): void {
    const clients = this.clientsByGame.get(game.code);
    if (!clients) return;
    for (const [id, client] of clients) {
      if (client.res.writableEnded) {
        clients.delete(id);
        continue;
      }
      try {
        const snap = this.buildSnapshot(game, client.role, client.teamId);
        client.res.write(`event: state\ndata: ${JSON.stringify(snap)}\n\n`);
      } catch {
        clients.delete(id);
      }
    }
  }

  private touchAndBroadcast(game: StoredGameState): void {
    game.version += 1;
    game.updatedAt = this.now();
    this.persist();
    this.broadcast(game);
  }

  public verifyAdminAuth(rawCode: string, auth: NewYearAdminAuth): void {
    const game = this.requireGame(rawCode);
    const token = auth.hostToken?.trim();
    if (token && token === game.hostToken) return;
    const pin = auth.pin?.trim();
    if (pin && (pin === game.adminPin || pin === this.masterPin)) return;
    throw new NewYearHttpError(401, 'Fel admin-PIN för detta spel');
  }

  public joinTeam(
    rawCode: string,
    rawName: unknown,
    rawColor?: unknown,
    rawIsKidsTeam?: unknown
  ): JoinNewYearTeamResponse {
    const game = this.requireGame(rawCode);
    const name = sanitizeNyarText(rawName, MAX_NYAR_TEAM_NAME_LENGTH);
    if (!name) {
      throw new NewYearHttpError(400, 'Ange ett lagnamn');
    }
    if (game.teams.length >= MAX_TEAMS) {
      throw new NewYearHttpError(409, 'Max antal lag är redan anslutna');
    }

    const duplicate = game.teams.find(
      (t) => t.name.toLocaleLowerCase('sv-SE') === name.toLocaleLowerCase('sv-SE')
    );
    if (duplicate) {
      throw new NewYearHttpError(409, 'Det finns redan ett lag med det namnet');
    }

    const requestedColor = typeof rawColor === 'string' ? rawColor.trim() : '';
    const palette: readonly string[] = NEW_YEAR_TEAM_COLORS;
    const color = palette.includes(requestedColor)
      ? requestedColor
      : NEW_YEAR_TEAM_COLORS[game.teams.length % NEW_YEAR_TEAM_COLORS.length]!;

    const stored: StoredTeam = {
      id: randomId(6),
      name,
      color,
      score: 0,
      ...(rawIsKidsTeam === true ? { isKidsTeam: true } : {}),
      token: randomId(16),
      joinedAt: this.now(),
    };

    game.teams.push(stored);
    this.touchAndBroadcast(game);

    const snapshot = this.buildSnapshot(game, 'team', stored.id);
    const team = snapshot.teams.find((t) => t.id === stored.id)!;
    return { team, teamToken: stored.token, snapshot };
  }

  public submitConfidenceAnswer(
    rawCode: string,
    teamToken: string | undefined,
    rawTeamId: unknown,
    rawValue: unknown,
    rawMarginPct: unknown
  ): NewYearSnapshot {
    const game = this.requireGame(rawCode);
    const teamId = typeof rawTeamId === 'string' ? rawTeamId.trim() : '';
    const team = game.teams.find((t) => t.id === teamId);
    if (!team) {
      throw new NewYearHttpError(404, 'Laget hittades inte');
    }
    if (!teamToken || teamToken.trim() !== team.token) {
      throw new NewYearHttpError(401, 'Ogiltig lag-session');
    }

    const round = game.activeConfidenceRound;
    if (!round) {
      throw new NewYearHttpError(409, 'Ingen aktiv fråga just nu');
    }
    if (round.status !== 'answering') {
      throw new NewYearHttpError(409, 'Frågan är låst');
    }

    const existing = round.submissions[team.id];
    const timerExpired = round.endsAt !== null && this.now() >= round.endsAt;
    if (timerExpired && existing) {
      throw new NewYearHttpError(409, 'Tiden har gått ut — ditt skickade svar är låst');
    }

    const value = Number(rawValue);
    if (!Number.isFinite(value)) {
      throw new NewYearHttpError(400, 'Ange ett giltigt tal');
    }
    if (!round.allowNegative && value < 0) {
      throw new NewYearHttpError(400, 'Talet kan inte vara negativt');
    }
    if (!isValidConfidenceMargin(rawMarginPct)) {
      throw new NewYearHttpError(400, 'Ogiltig marginal');
    }

    round.submissions[team.id] = {
      teamId: team.id,
      value: Math.round(value),
      marginPct: rawMarginPct,
      submittedAt: this.now(),
    };

    this.touchAndBroadcast(game);
    return this.buildSnapshot(game, 'team', team.id);
  }

  public submitPortraitAnswer(
    rawCode: string,
    teamToken: string | undefined,
    rawTeamId: unknown,
    rawGuess: unknown
  ): NewYearSnapshot {
    const game = this.requireGame(rawCode);
    const teamId = typeof rawTeamId === 'string' ? rawTeamId.trim() : '';
    const team = game.teams.find((t) => t.id === teamId);
    if (!team) {
      throw new NewYearHttpError(404, 'Laget hittades inte');
    }
    if (!teamToken || teamToken.trim() !== team.token) {
      throw new NewYearHttpError(401, 'Ogiltig lag-session');
    }

    const round = game.activePortraitRound;
    if (!round) {
      throw new NewYearHttpError(409, 'Ingen aktiv porträttfråga just nu');
    }
    if (round.status !== 'active') {
      throw new NewYearHttpError(409, 'Porträttfrågan är redan avslöjad');
    }
    if (round.submissions[team.id]) {
      throw new NewYearHttpError(409, 'Ert lag har redan låst in sitt svar');
    }

    const guess = sanitizeNyarText(rawGuess, 80);
    if (!guess) {
      throw new NewYearHttpError(400, 'Skriv ett namn innan ni låser in');
    }

    round.submissions[team.id] = {
      teamId: team.id,
      guess,
      lockedStep: round.step,
      submittedAt: this.now(),
    };

    this.touchAndBroadcast(game);
    return this.buildSnapshot(game, 'team', team.id);
  }

  public submitMatchAnswer(
    rawCode: string,
    teamToken: string | undefined,
    rawTeamId: unknown,
    rawMapping: unknown
  ): NewYearSnapshot {
    const game = this.requireGame(rawCode);
    const teamId = typeof rawTeamId === 'string' ? rawTeamId.trim() : '';
    const team = game.teams.find((t) => t.id === teamId);
    if (!team) {
      throw new NewYearHttpError(404, 'Laget hittades inte');
    }
    if (!teamToken || teamToken.trim() !== team.token) {
      throw new NewYearHttpError(401, 'Ogiltig lag-session');
    }

    const round = game.activeMatchRound;
    if (!round) {
      throw new NewYearHttpError(409, 'Ingen aktiv matchningsrunda just nu');
    }
    if (round.status !== 'answering') {
      throw new NewYearHttpError(409, 'Matchningsrundan är låst');
    }

    const existing = round.submissions[team.id];
    const timerExpired = round.endsAt !== null && this.now() >= round.endsAt;
    if (timerExpired && existing) {
      throw new NewYearHttpError(409, 'Tiden har gått ut — ert skickade svar är låst');
    }

    if (!rawMapping || typeof rawMapping !== 'object' || Array.isArray(rawMapping)) {
      throw new NewYearHttpError(400, 'Ogiltig ihopparning');
    }

    const validPortraitIds = new Set(round.pairs.map((p) => p.id));
    const validWorkIds = new Set([
      ...round.pairs.map((p) => p.id),
      ...(round.distractors ?? []).map((d) => d.workId),
    ]);
    const cleanMapping: Record<string, string> = {};
    const usedWorks = new Set<string>();
    for (const [portraitId, workId] of Object.entries(rawMapping as Record<string, unknown>)) {
      if (typeof workId !== 'string') continue;
      if (!validPortraitIds.has(portraitId) || !validWorkIds.has(workId)) continue;
      if (usedWorks.has(workId)) {
        throw new NewYearHttpError(400, 'Varje verk kan bara kopplas till ett porträtt');
      }
      usedWorks.add(workId);
      cleanMapping[portraitId] = workId;
    }

    if (Object.keys(cleanMapping).length === 0) {
      throw new NewYearHttpError(400, 'Para ihop minst ett par innan ni skickar');
    }

    round.submissions[team.id] = {
      teamId: team.id,
      mapping: cleanMapping,
      submittedAt: this.now(),
    };

    this.touchAndBroadcast(game);
    return this.buildSnapshot(game, 'team', team.id);
  }

  public adminAction(
    rawCode: string,
    auth: NewYearAdminAuth,
    action: NewYearAdminAction
  ): NewYearSnapshot {
    this.verifyAdminAuth(rawCode, auth);
    const game = this.requireGame(rawCode);

    if (!action || typeof action !== 'object' || typeof action.type !== 'string') {
      throw new NewYearHttpError(400, 'Ogiltig åtgärd');
    }

    switch (action.type) {
      case 'set_phase': {
        if (!isValidNewYearPhase(action.phase)) {
          throw new NewYearHttpError(400, 'Ogiltig fas');
        }
        game.phase = action.phase;
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'show_standings': {
        game.activeConfidenceRound = null;
        game.activePortraitRound = null;
        game.activeMatchRound = null;
        if (game.phase === 'lobby') {
          game.phase = 'active';
        }
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'set_meta': {
        if (action.title !== undefined) {
          const cleanTitle = sanitizeNyarText(action.title, MAX_NYAR_TITLE_LENGTH);
          if (cleanTitle) game.title = cleanTitle;
        }
        if (action.subtitle !== undefined) {
          game.subtitle = sanitizeNyarText(action.subtitle, MAX_NYAR_ANNOUNCEMENT_LENGTH);
        }
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'announce': {
        const text = sanitizeNyarText(action.text, MAX_NYAR_ANNOUNCEMENT_LENGTH);
        if (!text) {
          throw new NewYearHttpError(400, 'Meddelandet kan inte vara tomt');
        }
        game.announcement = {
          id: randomId(4),
          text,
          sentAt: this.now(),
        };
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'clear_announcement': {
        game.announcement = null;
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'adjust_score': {
        const team = game.teams.find((t) => t.id === action.teamId);
        if (!team) throw new NewYearHttpError(404, 'Laget hittades inte');
        const delta = Number(action.delta);
        if (!Number.isFinite(delta)) throw new NewYearHttpError(400, 'Ogiltig poängändring');
        team.score = Math.max(0, Math.round(team.score + delta));
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'remove_team': {
        const idx = game.teams.findIndex((t) => t.id === action.teamId);
        if (idx === -1) throw new NewYearHttpError(404, 'Laget hittades inte');
        const [removed] = game.teams.splice(idx, 1);
        if (removed && game.activeConfidenceRound) {
          delete game.activeConfidenceRound.submissions[removed.id];
        }
        if (removed && game.activePortraitRound) {
          delete game.activePortraitRound.submissions[removed.id];
        }
        if (removed && game.activeMatchRound) {
          delete game.activeMatchRound.submissions[removed.id];
        }
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'add_confidence_question': {
        const prompt = sanitizeNyarText(action.prompt, MAX_NYAR_PROMPT_LENGTH);
        const unit = sanitizeNyarText(action.unit, MAX_NYAR_UNIT_LENGTH) || 'st';
        const answer = Number(action.answer);
        if (!prompt) throw new NewYearHttpError(400, 'Ange en frågetext');
        if (!Number.isFinite(answer)) throw new NewYearHttpError(400, 'Ange ett giltigt sifferfacit');
        const hint = sanitizeNyarText(action.hint, MAX_NYAR_ANNOUNCEMENT_LENGTH) || undefined;
        const explanation = sanitizeNyarText(action.explanation, MAX_NYAR_PROMPT_LENGTH) || undefined;

        const created: NewYearConfidenceQuestion = {
          id: `custom-${randomId(4)}`,
          kind: 'confidence',
          prompt,
          unit,
          answer: Math.round(answer),
          ...(hint ? { hint } : {}),
          ...(explanation ? { explanation } : {}),
          ...(answer < 0 ? { allowNegative: true } : {}),
        };
        game.confidenceQuestions.unshift(created);
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'start_confidence_round': {
        const q = game.confidenceQuestions.find((item) => item.id === action.questionId);
        if (!q) throw new NewYearHttpError(404, 'Frågan hittades inte');
        const now = this.now();
        const limitSec =
          typeof action.timeLimitSec === 'number' && Number.isFinite(action.timeLimitSec) && action.timeLimitSec > 0
            ? Math.min(300, Math.round(action.timeLimitSec))
            : null;

        game.phase = 'active';
        game.activePortraitRound = null;
        game.activeMatchRound = null;
        game.activeConfidenceRound = {
          questionId: q.id,
          prompt: q.prompt,
          unit: q.unit,
          ...(q.hint ? { hint: q.hint } : {}),
          ...(q.explanation ? { explanation: q.explanation } : {}),
          answer: q.answer,
          ...(q.allowNegative ? { allowNegative: true } : {}),
          status: 'answering',
          startedAt: now,
          endsAt: limitSec ? now + limitSec * 1000 : null,
          revealNonce: 0,
          revealAnswerAt: null,
          submissions: {},
          results: null,
          scored: false,
        };
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'lock_confidence_round': {
        const round = game.activeConfidenceRound;
        if (!round) throw new NewYearHttpError(409, 'Ingen aktiv fråga');
        if (round.status === 'answering') {
          round.status = 'locked';
          this.touchAndBroadcast(game);
        }
        return this.buildSnapshot(game, 'admin');
      }
      case 'reveal_confidence_guesses': {
        const round = game.activeConfidenceRound;
        if (!round) throw new NewYearHttpError(409, 'Ingen aktiv fråga');
        if (round.status === 'revealed') {
          throw new NewYearHttpError(409, 'Facit är redan avslöjat');
        }
        round.status = 'guesses_revealed';
        round.revealNonce += 1;
        round.revealAnswerAt = null;
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'reveal_confidence_round': {
        const round = game.activeConfidenceRound;
        if (!round) throw new NewYearHttpError(409, 'Ingen aktiv fråga');

        const guessesAlreadyShown = round.status === 'guesses_revealed';

        if (!round.scored) {
          const rankBeforeByTeam = computeCompetitionRanks(game.teams);
          const results: ConfidenceTeamResult[] = [];
          const outcomes: NewYearRoundTeamOutcome[] = [];
          for (const team of game.teams) {
            const sub = round.submissions[team.id];
            if (!sub) {
              outcomes.push({ teamId: team.id, points: 0, scored: false });
              continue;
            }
            const { interval, hit, exactHit, points } = scoreConfidenceGuess(
              sub.value,
              sub.marginPct,
              round.answer,
              { allowNegative: round.allowNegative }
            );
            if (points > 0) {
              team.score += points;
            }
            results.push({
              teamId: team.id,
              teamName: team.name,
              teamColor: team.color,
              value: sub.value,
              marginPct: sub.marginPct,
              low: interval.low,
              high: interval.high,
              hit,
              ...(exactHit ? { exactHit: true } : {}),
              points,
            });
            outcomes.push({
              teamId: team.id,
              points,
              scored: hit && points > 0,
              marginPct: sub.marginPct,
              ...(exactHit ? { exactHit: true } : {}),
            });
          }
          const rankAfterByTeam = computeCompetitionRanks(game.teams);
          const shortTitle =
            round.prompt.length > 64 ? `${round.prompt.slice(0, 61).trimEnd()}…` : round.prompt;
          game.roundHistory.push({
            roundNumber: game.roundHistory.length + 1,
            kind: 'confidence',
            questionId: round.questionId,
            title: shortTitle,
            answerSummary: `${formatNyarNumber(round.answer)} ${round.unit}`,
            revealedAt: this.now(),
            rankBeforeByTeam,
            rankAfterByTeam,
            outcomes,
          });
          round.results = results;
          round.scored = true;
        }

        const maxTierIndex = (round.results ?? []).reduce((max, r) => {
          const idx = CONFIDENCE_MARGIN_TIERS.findIndex((t) => t.marginPct === r.marginPct);
          return Math.max(max, idx);
        }, 0);
        const timings = getConfidenceRevealTimings(
          round.results?.length ?? 0,
          maxTierIndex,
          guessesAlreadyShown
        );
        round.status = 'revealed';
        round.revealNonce += 1;
        round.revealAnswerAt = this.now() + timings.scorePopMs;
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'close_confidence_round': {
        game.activeConfidenceRound = null;
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'start_portrait_round': {
        const q = game.portraitQuestions.find((item) => item.id === action.questionId);
        if (!q) throw new NewYearHttpError(404, 'Porträttfrågan hittades inte');
        game.phase = 'active';
        game.activeConfidenceRound = null;
        game.activeMatchRound = null;
        game.activePortraitRound = {
          questionId: q.id,
          name: q.name,
          aliases: [...q.aliases],
          lifespan: q.lifespan,
          ...(q.memorialLabel ? { memorialLabel: q.memorialLabel } : {}),
          imageUrl: q.imageUrl,
          clues: [...q.clues] as [string, string, string],
          summary: q.summary,
          status: 'active',
          step: 1,
          startedAt: this.now(),
          submissions: {},
          results: null,
          scored: false,
        };
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'advance_portrait_step': {
        const round = game.activePortraitRound;
        if (!round) throw new NewYearHttpError(409, 'Ingen aktiv porträttfråga');
        if (round.status !== 'active') throw new NewYearHttpError(409, 'Frågan är redan avslöjad');
        if (round.step < 3) {
          round.step = (round.step + 1) as PortraitStep;
          this.touchAndBroadcast(game);
        }
        return this.buildSnapshot(game, 'admin');
      }
      case 'reveal_portrait_round': {
        const round = game.activePortraitRound;
        if (!round) throw new NewYearHttpError(409, 'Ingen aktiv porträttfråga');
        if (!round.scored) {
          const rankBeforeByTeam = computeCompetitionRanks(game.teams);
          const results = this.evaluatePortraitSubmissions(game, round);
          const resultByTeam = new Map(results.map((r) => [r.teamId, r]));
          const outcomes: NewYearRoundTeamOutcome[] = [];
          for (const team of game.teams) {
            const r = resultByTeam.get(team.id);
            if (r && r.points > 0) {
              team.score += r.points;
            }
            outcomes.push({
              teamId: team.id,
              points: r?.points ?? 0,
              scored: Boolean(r?.correct && r.points > 0),
              ...(r ? { lockedStep: r.lockedStep } : {}),
            });
          }
          const rankAfterByTeam = computeCompetitionRanks(game.teams);
          game.roundHistory.push({
            roundNumber: game.roundHistory.length + 1,
            kind: 'portrait',
            questionId: round.questionId,
            title: round.name,
            answerSummary: `${round.name} (${round.lifespan})`,
            revealedAt: this.now(),
            rankBeforeByTeam,
            rankAfterByTeam,
            outcomes,
          });
          round.results = results;
          round.scored = true;
        }
        round.status = 'revealed';
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'close_portrait_round': {
        game.activePortraitRound = null;
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'start_match_round': {
        const set = game.matchSets.find((s) => s.id === action.setId);
        if (!set) throw new NewYearHttpError(404, 'Matchningspaketet hittades inte');
        const now = this.now();
        const limitSec =
          typeof action.timeLimitSec === 'number' && Number.isFinite(action.timeLimitSec) && action.timeLimitSec > 0
            ? Math.min(300, Math.round(action.timeLimitSec))
            : null;

        const distractors = (set.distractors ?? []).map((d) => ({ ...d }));
        const allWorkIds = [
          ...set.pairs.map((p) => p.id),
          ...distractors.map((d) => d.workId),
        ];

        game.phase = 'active';
        game.activeConfidenceRound = null;
        game.activePortraitRound = null;
        game.activeMatchRound = {
          setId: set.id,
          title: set.title,
          subtitle: set.subtitle,
          pairs: set.pairs.map((p) => ({ ...p })),
          distractors,
          workOrder: shuffleWorkIds(allWorkIds),
          status: 'intro',
          timeLimitSec: limitSec,
          startedAt: now,
          endsAt: null,
          revealNonce: 0,
          revealAnswerAt: null,
          submissions: {},
          results: null,
          scored: false,
        };
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'begin_match_answering': {
        const round = game.activeMatchRound;
        if (!round) throw new NewYearHttpError(409, 'Ingen aktiv matchningsrunda');
        if (round.status === 'intro') {
          const now = this.now();
          round.status = 'answering';
          round.startedAt = now;
          round.endsAt = round.timeLimitSec ? now + round.timeLimitSec * 1000 : null;
          this.touchAndBroadcast(game);
        }
        return this.buildSnapshot(game, 'admin');
      }
      case 'lock_match_round': {
        const round = game.activeMatchRound;
        if (!round) throw new NewYearHttpError(409, 'Ingen aktiv matchningsrunda');
        if (round.status === 'answering') {
          round.status = 'locked';
          this.touchAndBroadcast(game);
        }
        return this.buildSnapshot(game, 'admin');
      }
      case 'reveal_match_round': {
        const round = game.activeMatchRound;
        if (!round) throw new NewYearHttpError(409, 'Ingen aktiv matchningsrunda');
        if (!round.scored) {
          const rankBeforeByTeam = computeCompetitionRanks(game.teams);
          const pairIds = round.pairs.map((p) => p.id);
          const results: MatchTeamResult[] = [];
          const outcomes: NewYearRoundTeamOutcome[] = [];
          for (const team of game.teams) {
            const sub = round.submissions[team.id];
            if (!sub) {
              outcomes.push({
                teamId: team.id,
                points: 0,
                scored: false,
                correctCount: 0,
                totalPairs: pairIds.length,
              });
              continue;
            }
            const scored = scoreMatchMapping(sub.mapping, pairIds);
            if (scored.points > 0) {
              team.score += scored.points;
            }
            results.push({
              teamId: team.id,
              teamName: team.name,
              teamColor: team.color,
              correctPairIds: scored.correctPairIds,
              correctCount: scored.correctCount,
              totalPairs: pairIds.length,
              fullSweep: scored.fullSweep,
              points: scored.points,
            });
            outcomes.push({
              teamId: team.id,
              points: scored.points,
              scored: scored.points > 0,
              correctCount: scored.correctCount,
              totalPairs: pairIds.length,
              ...(scored.fullSweep ? { fullSweep: true } : {}),
            });
          }
          const rankAfterByTeam = computeCompetitionRanks(game.teams);
          game.roundHistory.push({
            roundNumber: game.roundHistory.length + 1,
            kind: 'match',
            questionId: round.setId,
            title: round.title,
            answerSummary: `${pairIds.length} par`,
            revealedAt: this.now(),
            rankBeforeByTeam,
            rankAfterByTeam,
            outcomes,
          });
          round.results = results;
          round.scored = true;
        }
        round.status = 'revealed';
        round.revealNonce += 1;
        round.revealAnswerAt = this.now() + getMatchRevealDurationMs(round.pairs.length);
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'close_match_round': {
        game.activeMatchRound = null;
        this.touchAndBroadcast(game);
        return this.buildSnapshot(game, 'admin');
      }
      case 'reset': {
        const prevTeams = action.keepTeams
          ? game.teams.map((t) => ({ ...t, score: 0 }))
          : [];
        const resetGame: StoredGameState = {
          ...createInitialGameState(game.code, game.adminPin, this.now(), {
            title: game.title,
            subtitle: game.subtitle,
          }),
          hostToken: game.hostToken,
          createdAt: game.createdAt,
          version: game.version,
          teams: prevTeams,
          confidenceQuestions: game.confidenceQuestions,
          portraitQuestions: game.portraitQuestions,
          matchSets: game.matchSets,
        };
        this.games.set(game.code, resetGame);
        this.touchAndBroadcast(resetGame);
        return this.buildSnapshot(resetGame, 'admin');
      }
      default:
        throw new NewYearHttpError(400, 'Okänd admin-åtgärd');
    }
  }

  public subscribe(
    rawCode: string,
    role: NewYearRole,
    teamId: string | undefined,
    req: IncomingMessage,
    res: ServerResponse
  ): void {
    const game = this.requireGame(rawCode);
    const clients = this.getGameClients(game.code);

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const clientId = randomId(8);
    const validTeamId =
      role === 'team' && teamId && game.teams.some((t) => t.id === teamId)
        ? teamId
        : undefined;

    clients.set(clientId, { id: clientId, role, teamId: validTeamId, res });

    // Skicka nuvarande state direkt och uppdatera närvaro till övriga i samma spel
    res.write(`event: state\ndata: ${JSON.stringify(this.buildSnapshot(game, role, validTeamId))}\n\n`);
    this.broadcast(game);

    req.on('close', () => {
      if (clients.delete(clientId)) {
        const currentGame = this.games.get(game.code);
        if (currentGame) {
          this.broadcast(currentGame);
        }
      }
    });
  }

  public dispose(): void {
    clearInterval(this.heartbeatTimer);
    for (const clients of this.clientsByGame.values()) {
      for (const client of clients.values()) {
        try {
          client.res.end();
        } catch {
          // ignore
        }
      }
      clients.clear();
    }
    this.clientsByGame.clear();
  }
}
