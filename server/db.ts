/**
 * SQLite-lagring för egna quiz och deras topplistor (node:sqlite, inga npm-beroenden).
 */

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import type { CustomQuiz, CustomQuizRoundResult, LeaderboardEntry } from '../shared/customQuiz.ts';
import {
  summarizeQuizPack,
  type QuizPack,
  type QuizPackSummary,
  type ValidatedQuizPackPayload,
} from '../shared/quizPack.ts';

const ID_ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Kort, URL-vänligt ID utan förväxlingsbara tecken (0/O, 1/l/I). */
export function generateQuizId(length = 8): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += ID_ALPHABET[bytes[i]! % ID_ALPHABET.length];
  return out;
}

interface QuizRow {
  id: string;
  name: string;
  person_ids: string;
  created_at: string;
}

interface ScoreRow {
  id: string;
  player_name: string;
  total_score: number;
  solved_count: number;
  created_at: string;
}

interface LiveRoomRow {
  code: string;
  state_json: string;
  updated_at: number;
}

interface QuizPackRow {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  edit_token: string;
  pack_json: string;
  created_at: string;
  updated_at: string;
}

export class QuizStore {
  private db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS quizzes (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL,
        person_ids  TEXT NOT NULL,
        created_at  TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS scores (
        id            TEXT PRIMARY KEY,
        quiz_id       TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
        player_name   TEXT NOT NULL,
        total_score   INTEGER NOT NULL,
        solved_count  INTEGER NOT NULL,
        rounds        TEXT NOT NULL,
        created_at    TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_scores_quiz_rank ON scores (quiz_id, total_score DESC, created_at ASC);
      CREATE TABLE IF NOT EXISTS live_rooms (
        code        TEXT PRIMARY KEY,
        state_json  TEXT NOT NULL,
        updated_at  INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_live_rooms_updated ON live_rooms (updated_at);
      CREATE TABLE IF NOT EXISTS quiz_packs (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL,
        subtitle    TEXT NOT NULL,
        description TEXT NOT NULL,
        edit_token  TEXT NOT NULL,
        pack_json   TEXT NOT NULL,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_quiz_packs_updated ON quiz_packs (updated_at DESC);
    `);
  }

  createQuiz(name: string, personIds: string[]): CustomQuiz {
    const createdAt = new Date().toISOString();
    const insert = this.db.prepare('INSERT INTO quizzes (id, name, person_ids, created_at) VALUES (?, ?, ?, ?)');
    for (let attempt = 0; attempt < 5; attempt++) {
      const id = generateQuizId();
      try {
        insert.run(id, name, JSON.stringify(personIds), createdAt);
        return { id, name, personIds, createdAt };
      } catch (err) {
        if (!String(err).includes('UNIQUE')) throw err;
      }
    }
    throw new Error('Could not allocate a unique quiz id');
  }

  getQuiz(id: string): CustomQuiz | null {
    const row = this.db.prepare('SELECT id, name, person_ids, created_at FROM quizzes WHERE id = ?').get(id) as
      | QuizRow
      | undefined;
    if (!row) return null;
    return { id: row.id, name: row.name, personIds: JSON.parse(row.person_ids) as string[], createdAt: row.created_at };
  }

  addScore(
    quizId: string,
    playerName: string,
    totalScore: number,
    solvedCount: number,
    rounds: CustomQuizRoundResult[]
  ): { entry: LeaderboardEntry; rank: number; totalEntries: number } {
    const entry: LeaderboardEntry = {
      id: randomUUID(),
      playerName,
      totalScore,
      solvedCount,
      createdAt: new Date().toISOString(),
    };
    this.db
      .prepare(
        'INSERT INTO scores (id, quiz_id, player_name, total_score, solved_count, rounds, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(entry.id, quizId, playerName, totalScore, solvedCount, JSON.stringify(rounds), entry.createdAt);

    const { better } = this.db
      .prepare(
        'SELECT COUNT(*) AS better FROM scores WHERE quiz_id = ? AND (total_score > ? OR (total_score = ? AND created_at < ?))'
      )
      .get(quizId, totalScore, totalScore, entry.createdAt) as { better: number };
    return { entry, rank: Number(better) + 1, totalEntries: this.countScores(quizId) };
  }

  countScores(quizId: string): number {
    const { n } = this.db.prepare('SELECT COUNT(*) AS n FROM scores WHERE quiz_id = ?').get(quizId) as { n: number };
    return Number(n);
  }

  getLeaderboard(quizId: string, limit: number): LeaderboardEntry[] {
    const rows = this.db
      .prepare(
        `SELECT id, player_name, total_score, solved_count, created_at
           FROM scores WHERE quiz_id = ?
           ORDER BY total_score DESC, created_at ASC
           LIMIT ?`
      )
      .all(quizId, limit) as unknown as ScoreRow[];
    return rows.map((r) => ({
      id: r.id,
      playerName: r.player_name,
      totalScore: Number(r.total_score),
      solvedCount: Number(r.solved_count),
      createdAt: r.created_at,
    }));
  }

  saveLiveRoom(code: string, stateJson: string, updatedAt: number): void {
    this.db
      .prepare(
        `INSERT INTO live_rooms (code, state_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`
      )
      .run(code, stateJson, updatedAt);
  }

  loadActiveLiveRooms(minUpdatedAt: number): Array<{ code: string; stateJson: string; updatedAt: number }> {
    const rows = this.db
      .prepare('SELECT code, state_json, updated_at FROM live_rooms WHERE updated_at >= ? ORDER BY updated_at DESC')
      .all(minUpdatedAt) as unknown as LiveRoomRow[];
    return rows.map((r) => ({
      code: r.code,
      stateJson: r.state_json,
      updatedAt: Number(r.updated_at),
    }));
  }

  pruneExpiredLiveRooms(minUpdatedAt: number): void {
    this.db.prepare('DELETE FROM live_rooms WHERE updated_at < ?').run(minUpdatedAt);
  }

  deleteLiveRoom(code: string): void {
    this.db.prepare('DELETE FROM live_rooms WHERE code = ?').run(code);
  }

  createQuizPack(payload: ValidatedQuizPackPayload): { pack: QuizPack; editToken: string } {
    const nowIso = new Date().toISOString();
    const editToken = randomBytes(18).toString('hex');
    const packJson = JSON.stringify({
      items: payload.items,
      extraSearchNames: payload.extraSearchNames,
    });
    const insert = this.db.prepare(
      `INSERT INTO quiz_packs (id, name, subtitle, description, edit_token, pack_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (let attempt = 0; attempt < 5; attempt++) {
      const id = `p-${generateQuizId(8)}`;
      try {
        insert.run(id, payload.name, payload.subtitle, payload.description, editToken, packJson, nowIso, nowIso);
        const pack: QuizPack = {
          id,
          name: payload.name,
          subtitle: payload.subtitle,
          description: payload.description,
          source: 'custom',
          ...(payload.extraSearchNames.length > 0 ? { extraSearchNames: payload.extraSearchNames } : {}),
          items: payload.items,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        return { pack, editToken };
      } catch (err) {
        if (!String(err).includes('UNIQUE')) throw err;
      }
    }
    throw new Error('Could not allocate a unique pack id');
  }

  updateQuizPack(
    id: string,
    editToken: string,
    payload: ValidatedQuizPackPayload
  ): { ok: true; pack: QuizPack } | { ok: false; status: 403 | 404; error: string } {
    const row = this.db
      .prepare('SELECT id, edit_token, created_at FROM quiz_packs WHERE id = ?')
      .get(id) as Pick<QuizPackRow, 'id' | 'edit_token' | 'created_at'> | undefined;
    if (!row) return { ok: false, status: 404, error: 'Pack not found' };
    if (!editToken || editToken !== row.edit_token) {
      return { ok: false, status: 403, error: 'Invalid pack edit token' };
    }
    const updatedAt = new Date().toISOString();
    const packJson = JSON.stringify({
      items: payload.items,
      extraSearchNames: payload.extraSearchNames,
    });
    this.db
      .prepare(
        `UPDATE quiz_packs
            SET name = ?, subtitle = ?, description = ?, pack_json = ?, updated_at = ?
          WHERE id = ?`
      )
      .run(payload.name, payload.subtitle, payload.description, packJson, updatedAt, id);

    return {
      ok: true,
      pack: {
        id,
        name: payload.name,
        subtitle: payload.subtitle,
        description: payload.description,
        source: 'custom',
        ...(payload.extraSearchNames.length > 0 ? { extraSearchNames: payload.extraSearchNames } : {}),
        items: payload.items,
        createdAt: row.created_at,
        updatedAt,
      },
    };
  }

  getCustomQuizPack(id: string): QuizPack | null {
    const row = this.db
      .prepare(
        'SELECT id, name, subtitle, description, pack_json, created_at, updated_at FROM quiz_packs WHERE id = ?'
      )
      .get(id) as Omit<QuizPackRow, 'edit_token'> | undefined;
    if (!row) return null;
    try {
      const parsed = JSON.parse(row.pack_json) as {
        items?: QuizPack['items'];
        extraSearchNames?: string[];
      };
      return {
        id: row.id,
        name: row.name,
        subtitle: row.subtitle,
        description: row.description,
        source: 'custom',
        ...(Array.isArray(parsed.extraSearchNames) && parsed.extraSearchNames.length > 0
          ? { extraSearchNames: parsed.extraSearchNames }
          : {}),
        items: Array.isArray(parsed.items) ? parsed.items : [],
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    } catch {
      return null;
    }
  }

  listCustomQuizPackSummaries(limit = 50): QuizPackSummary[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, subtitle, description, pack_json, created_at, updated_at
           FROM quiz_packs
           ORDER BY updated_at DESC
           LIMIT ?`
      )
      .all(limit) as unknown as Array<Omit<QuizPackRow, 'edit_token'>>;
    const out: QuizPackSummary[] = [];
    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.pack_json) as {
          items?: QuizPack['items'];
          extraSearchNames?: string[];
        };
        out.push(
          summarizeQuizPack({
            id: row.id,
            name: row.name,
            subtitle: row.subtitle,
            description: row.description,
            source: 'custom',
            items: Array.isArray(parsed.items) ? parsed.items : [],
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          })
        );
      } catch {
        // skip corrupt row
      }
    }
    return out;
  }

  close(): void {
    this.db.close();
  }
}
