/**
 * Slumpade "Kahoot-/Mural-liknande" namn.
 *
 * Används när en spelare inte anger något namn till topplistan, eller när den som skapar ett
 * eget quiz lämnar quiznamnet tomt. Namnen är alltid på engelska.
 *
 * Delas mellan klienten (src/) och API-servern (server/), så filen får inte ha några beroenden.
 */

const ADJECTIVES = [
  'Brave', 'Clever', 'Curious', 'Daring', 'Eager', 'Fearless', 'Gentle', 'Happy', 'Jolly', 'Keen',
  'Lucky', 'Mighty', 'Nimble', 'Noble', 'Plucky', 'Quick', 'Quiet', 'Radiant', 'Sly', 'Swift',
  'Witty', 'Wise', 'Zesty', 'Bold', 'Cosmic', 'Dapper', 'Fuzzy', 'Golden', 'Hidden', 'Humble',
  'Merry', 'Mystic', 'Restless', 'Silver', 'Sneaky', 'Sunny', 'Tiny', 'Wandering', 'Wild', 'Zealous',
] as const;

const ANIMALS = [
  'Otter', 'Mammoth', 'Falcon', 'Badger', 'Panda', 'Lynx', 'Walrus', 'Penguin', 'Fox', 'Owl',
  'Moose', 'Hedgehog', 'Raven', 'Beaver', 'Koala', 'Narwhal', 'Puffin', 'Squirrel', 'Tiger', 'Wolf',
  'Dolphin', 'Gecko', 'Heron', 'Ibex', 'Jaguar', 'Lemur', 'Meerkat', 'Octopus', 'Pelican', 'Yak',
  'Bison', 'Camel', 'Dragon', 'Ferret', 'Gorilla', 'Llama', 'Mongoose', 'Platypus', 'Reindeer', 'Sloth',
] as const;

const QUIZ_ADJECTIVES = [
  'Forgotten', 'Golden', 'Legendary', 'Lost', 'Secret', 'Ancient', 'Hidden', 'Mysterious', 'Grand',
  'Curious', 'Epic', 'Timeless', 'Wandering', 'Silent', 'Royal', 'Restless', 'Brilliant', 'Shadowy',
] as const;

const QUIZ_NOUNS = [
  'Voyagers', 'Pioneers', 'Dreamers', 'Rebels', 'Explorers', 'Inventors', 'Monarchs', 'Pathfinders',
  'Legends', 'Visionaries', 'Wanderers', 'Mavericks', 'Trailblazers', 'Icons', 'Masters', 'Navigators',
] as const;

const QUIZ_SUFFIXES = ['Quiz', 'Challenge', 'Expedition', 'Mystery', 'Showdown', 'Quest'] as const;

function pick<T>(list: readonly T[], rand: () => number): T {
  return list[Math.floor(rand() * list.length) % list.length]!;
}

/** Slumpat spelarnamn, t.ex. "Brave Mammoth". */
export function generateRandomPlayerName(rand: () => number = Math.random): string {
  return `${pick(ADJECTIVES, rand)} ${pick(ANIMALS, rand)}`;
}

/** Slumpat quiznamn, t.ex. "The Forgotten Pioneers Challenge". */
export function generateRandomQuizName(rand: () => number = Math.random): string {
  return `The ${pick(QUIZ_ADJECTIVES, rand)} ${pick(QUIZ_NOUNS, rand)} ${pick(QUIZ_SUFFIXES, rand)}`;
}
