/**
 * Läser in och validerar inbyggda frågebatterier (data/packs/*.json)
 * och slår ihop dem med användarskapade batterier i SQLite.
 *
 * Kompatibel med Node 22 --experimental-strip-types (inga enums eller parameter properties).
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { QuizStore } from './db.ts';
import {
  isValidPackId,
  summarizeQuizPack,
  validateQuizPackPayload,
  type QuizPack,
  type QuizPackSummary,
} from '../shared/quizPack.ts';

export class PackLoader {
  private packsDir: string;
  private knownPersonIds?: Set<string>;
  private builtinPacks = new Map<string, QuizPack>();

  constructor(options: { packsDir?: string; knownPersonIds?: Set<string> } = {}) {
    this.packsDir = options.packsDir ?? resolve('data/packs');
    this.knownPersonIds = options.knownPersonIds;
    this.reload();
  }

  reload(): void {
    this.builtinPacks.clear();
    if (!existsSync(this.packsDir)) return;

    const files = readdirSync(this.packsDir)
      .filter((f) => f.toLowerCase().endsWith('.json'))
      .sort((a, b) => a.localeCompare(b));

    for (const file of files) {
      const fullPath = join(this.packsDir, file);
      try {
        const raw = JSON.parse(readFileSync(fullPath, 'utf8')) as Record<string, unknown>;
        const idCandidate =
          typeof raw.id === 'string' && raw.id.trim()
            ? raw.id.trim()
            : file.replace(/\.json$/i, '');
        if (!isValidPackId(idCandidate)) {
          console.warn(`[packs] Skipping ${file}: invalid id "${idCandidate}"`);
          continue;
        }
        const validated = validateQuizPackPayload(raw, {
          knownPersonIds: this.knownPersonIds,
        });
        if (!validated.ok) {
          console.warn(`[packs] Skipping ${file}: ${validated.error}`);
          continue;
        }
        const nowIso = new Date().toISOString();
        const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt : nowIso;
        const updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : createdAt;
        this.builtinPacks.set(idCandidate, {
          id: idCandidate,
          name: validated.value.name,
          subtitle: validated.value.subtitle,
          description: validated.value.description,
          source: 'builtin',
          ...(validated.value.extraSearchNames.length > 0
            ? { extraSearchNames: validated.value.extraSearchNames }
            : {}),
          items: validated.value.items,
          createdAt,
          updatedAt,
        });
      } catch (err) {
        console.warn(`[packs] Failed to read ${file}:`, err);
      }
    }
  }

  listBuiltinSummaries(): QuizPackSummary[] {
    return [...this.builtinPacks.values()].map(summarizeQuizPack);
  }

  listAllSummaries(store?: QuizStore): { builtin: QuizPackSummary[]; custom: QuizPackSummary[] } {
    return {
      builtin: this.listBuiltinSummaries(),
      custom: store ? store.listCustomQuizPackSummaries() : [],
    };
  }

  getPackById(id: string, store?: QuizStore): QuizPack | null {
    if (!isValidPackId(id)) return null;
    const builtin = this.builtinPacks.get(id);
    if (builtin) return builtin;
    return store ? store.getCustomQuizPack(id) : null;
  }
}
