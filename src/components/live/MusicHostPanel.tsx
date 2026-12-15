import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Lock,
  Music,
  Play,
  RotateCcw,
  SkipForward,
  Square,
  Trophy,
  Upload,
} from 'lucide-react';
import type { HostActionRequest, LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import {
  normalizeMusicText,
  resolveMusicAudioUrl,
  type MusicFieldGrade,
  type MusicGradingTeamRow,
} from '../../../shared/musicQuiz.ts';

interface MusicHostPanelProps {
  snapshot: LiveRoomSnapshot;
  isSv: boolean;
  actionBusy: boolean;
  onAction: (action: HostActionRequest) => Promise<void>;
}

type BoardViewMode = 'grouped' | 'teams';

interface AnswerGroupItem {
  norm: string;
  displayText: string;
  approved: boolean;
  isFuzzy: boolean;
  teams: Array<{ name: string; part: 'Intro' | 'Refräng' }>;
}

function formatAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function buildAnswerGroups(
  rows: MusicGradingTeamRow[],
  field: 'artist' | 'title',
  target: string
): AnswerGroupItem[] {
  const targetNorm = normalizeMusicText(target);
  const map = new Map<string, AnswerGroupItem>();

  for (const r of rows) {
    const p1 = (field === 'artist' ? r.part1Artist : r.part1Title).trim();
    const p2 = (field === 'artist' ? r.part2Artist : r.part2Title).trim();
    const effective = p2 || p1;
    if (!effective) continue;

    const norm = normalizeMusicText(effective);
    if (!norm) continue;

    const grade = field === 'artist' ? r.artistGrade : r.titleGrade;
    const isApproved = grade !== 'wrong';
    const part: 'Intro' | 'Refräng' = grade === 'part1' || (!p2 && Boolean(p1)) ? 'Intro' : 'Refräng';

    const existing = map.get(norm);
    if (existing) {
      existing.teams.push({ name: r.teamName, part });
      if (isApproved) existing.approved = true;
    } else {
      map.set(norm, {
        norm,
        displayText: effective,
        approved: isApproved,
        isFuzzy: isApproved && norm !== targetNorm,
        teams: [{ name: r.teamName, part }],
      });
    }
  }

  // Sortera: 1) Fel/ogodkända överst, 2) Fuzzy-matchade, 3) Exakta längst ner
  return [...map.values()].sort((a, b) => {
    const rank = (x: AnswerGroupItem) => (!x.approved ? 0 : x.isFuzzy ? 1 : 2);
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return b.teams.length - a.teams.length;
  });
}

export const MusicHostPanel: React.FC<MusicHostPanelProps> = ({
  snapshot,
  isSv,
  actionBusy,
  onAction,
}) => {
  const track = snapshot.musicCurrentTrack;
  const total = snapshot.musicTotalTracks ?? snapshot.totalRounds;
  const trackIdx = snapshot.musicTrackIndex ?? snapshot.roundIndex;

  // Lokal MP3-override + ljudspelare med tidsuppföljning
  const [localAudioUrls, setLocalAudioUrls] = useState<Record<string, string>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingPart, setPlayingPart] = useState<1 | 2 | null>(null);
  const [audioCurrentSec, setAudioCurrentSec] = useState(0);
  const [audioDurationSec, setAudioDurationSec] = useState(0);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [boardView, setBoardView] = useState<BoardViewMode>('grouped');
  const [confirmSkipTrack, setConfirmSkipTrack] = useState(false);

  const part1Src =
    (track?.part1File && localAudioUrls[track.part1File]) ||
    resolveMusicAudioUrl(track?.part1File);
  const part2Src =
    (track?.part2File && localAudioUrls[track.part2File]) ||
    resolveMusicAudioUrl(track?.part2File);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlayingPart(null);
    setAudioCurrentSec(0);
    setAudioDurationSec(0);
    setAudioError(null);
    setConfirmSkipTrack(false);
  }, [trackIdx, track?.id, snapshot.phase]);

  const handleLocalFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setLocalAudioUrls((prev) => {
      const next = { ...prev };
      for (const f of Array.from(files)) {
        next[f.name] = URL.createObjectURL(f);
      }
      return next;
    });
    setAudioError(null);
  };

  const playClip = async (part: 1 | 2) => {
    const src = part === 1 ? part1Src : part2Src;
    if (!src) {
      setAudioError(
        isSv
          ? `Ingen ljudfil angiven för Del ${part}. Spela i VLC eller välj fil lokalt.`
          : `No audio file set for Part ${part}. Play in VLC or pick a local file.`
      );
      return;
    }
    setAudioError(null);
    if (!audioRef.current) {
      const audio = new Audio();
      audio.ontimeupdate = () => setAudioCurrentSec(audio.currentTime || 0);
      audio.onloadedmetadata = () => setAudioDurationSec(audio.duration || 0);
      audio.onended = () => {
        setPlayingPart(null);
        setAudioCurrentSec(0);
      };
      audio.onerror = () => {
        setPlayingPart(null);
        setAudioError(
          isSv
            ? `Kunde inte ladda ${part === 1 ? track?.part1File : track?.part2File}. Använd VLC eller välj lokal MP3.`
            : `Could not load ${part === 1 ? track?.part1File : track?.part2File}. Use VLC or pick a local MP3.`
        );
      };
      audioRef.current = audio;
    }
    try {
      audioRef.current.pause();
      audioRef.current.src = src;
      audioRef.current.currentTime = 0;
      setAudioCurrentSec(0);
      setAudioDurationSec(0);
      await audioRef.current.play();
      setPlayingPart(part);
    } catch {
      setPlayingPart(null);
      setAudioError(
        isSv
          ? 'Webbläsaren blockerade uppspelning eller filen saknas – spela i VLC eller klicka igen.'
          : 'Playback failed or file missing – play in VLC or try again.'
      );
    }
  };

  const stopClip = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlayingPart(null);
    setAudioCurrentSec(0);
  };

  const steps = [
    { key: 'music_part1', label: isSv ? '1. Intro' : '1. Intro' },
    { key: 'music_part2', label: isSv ? '2. Refräng' : '2. Chorus' },
    { key: 'music_grading', label: isSv ? '3. Rätta' : '3. Grade' },
    { key: 'reveal', label: isSv ? '4. Facit' : '4. Reveal' },
    { key: 'leaderboard', label: isSv ? '5. Ställning' : '5. Standings' },
  ] as const;

  const activeStepIdx = steps.findIndex((s) => s.key === snapshot.phase);
  const showLiveBoard =
    snapshot.phase === 'music_part1' ||
    snapshot.phase === 'music_part2' ||
    snapshot.phase === 'music_grading';

  const boardData = useMemo(() => {
    const rows = snapshot.musicGradingTeams ?? [];
    const artistGroups = buildAnswerGroups(rows, 'artist', track?.artist ?? '');
    const titleGroups = buildAnswerGroups(rows, 'title', track?.title ?? '');
    const notAnsweredTeams: string[] = [];
    let answeredCount = 0;
    let artistRightCount = 0;
    let titleRightCount = 0;

    for (const r of rows) {
      const hasA = Boolean(r.part2Artist.trim() || r.part1Artist.trim());
      const hasT = Boolean(r.part2Title.trim() || r.part1Title.trim());
      if (hasA || hasT) {
        answeredCount++;
      } else {
        notAnsweredTeams.push(r.teamName);
      }
      if (r.artistGrade !== 'wrong') artistRightCount++;
      if (r.titleGrade !== 'wrong') titleRightCount++;
    }

    return {
      rows,
      artistGroups,
      titleGroups,
      notAnsweredTeams,
      answeredCount,
      artistRightCount,
      titleRightCount,
    };
  }, [snapshot.musicGradingTeams, track?.artist, track?.title]);

  const audioProgressPct =
    audioDurationSec > 0 ? Math.min(100, Math.round((audioCurrentSec / audioDurationSec) * 100)) : 0;

  const toggleTeamField = (row: MusicGradingTeamRow, field: 'artist' | 'title') => {
    const p1 = (field === 'artist' ? row.part1Artist : row.part1Title).trim();
    const p2 = (field === 'artist' ? row.part2Artist : row.part2Title).trim();
    const curGrade = field === 'artist' ? row.artistGrade : row.titleGrade;
    let nextGrade: MusicFieldGrade;
    if (curGrade !== 'wrong') {
      nextGrade = 'wrong';
    } else {
      nextGrade = p1 && (!p2 || p2 === p1) ? 'part1' : 'part2';
    }
    onAction({
      action: 'grade_music_field',
      teamId: row.teamId,
      field,
      grade: nextGrade,
    });
  };

  return (
    <section
      style={{
        background: '#ffffff',
        border: '1.5px solid #e2e8f0',
        borderRadius: '16px',
        padding: '18px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        boxShadow: 'var(--shadow-sm)',
      }}
    >
      {/* 5-stegs förloppsindikator */}
      {snapshot.phase !== 'lobby' && snapshot.phase !== 'finished' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: '6px' }}>
          {steps.map((st, idx) => {
            const isDone = activeStepIdx > idx;
            const isActive = activeStepIdx === idx;
            return (
              <div
                key={st.key}
                style={{
                  padding: '7px 8px',
                  borderRadius: '9px',
                  textAlign: 'center',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  background: isActive ? '#7c3aed' : isDone ? '#dcfce7' : '#f1f5f9',
                  color: isActive ? '#ffffff' : isDone ? '#166534' : '#64748b',
                  border: isActive
                    ? '1.5px solid #5b21b6'
                    : isDone
                      ? '1px solid #86efac'
                      : '1px solid #e2e8f0',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {isDone ? `✓ ${st.label.replace(/^\d+\.\s*/, '')}` : st.label}
              </div>
            );
          })}
        </div>
      )}

      {/* Låtkort med artistporträtt + rätt svar (endast för spelledaren) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          paddingBottom: '12px',
          borderBottom: '1px solid #f1f5f9',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
          {track?.imageUrl ? (
            <img
              src={track.imageUrl}
              alt={track.artist ?? ''}
              style={{
                width: '50px',
                height: '50px',
                borderRadius: '50%',
                objectFit: 'cover',
                objectPosition: 'center 20%',
                border: '2px solid #c4b5fd',
                flexShrink: 0,
              }}
            />
          ) : (
            <div
              style={{
                width: '46px',
                height: '46px',
                borderRadius: '50%',
                background: '#f5f3ff',
                color: '#7c3aed',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Music size={22} />
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#7c3aed', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              {snapshot.phase === 'lobby'
                ? isSv ? `MUSIKQUIZ · ${total} LÅTAR REDO` : `MUSIC QUIZ · ${total} TRACKS READY`
                : isSv ? `LÅT ${trackIdx + 1} AV ${total}` : `TRACK ${trackIdx + 1} OF ${total}`}
            </div>
            {track ? (
              <div style={{ fontSize: '1.22rem', fontWeight: 900, color: '#0f172a', marginTop: '1px' }}>
                {track.title}{' '}
                <span style={{ color: '#64748b', fontWeight: 700 }}>— {track.artist}</span>
              </div>
            ) : (
              <div style={{ fontSize: '1.08rem', fontWeight: 800, color: '#0f172a', marginTop: '1px' }}>
                {isSv ? 'Väntar på start' : 'Waiting to start'}
              </div>
            )}
          </div>
        </div>

        {/* Kompakt ljudreplay + primärknapp i rättningsvyn */}
        {snapshot.phase === 'music_grading' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {track && (
              <>
                <button
                  type="button"
                  onClick={() => (playingPart === 1 ? stopClip() : playClip(1))}
                  style={{
                    padding: '7px 10px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    background: playingPart === 1 ? '#7c3aed' : '#f8fafc',
                    color: playingPart === 1 ? '#fff' : '#334155',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  {playingPart === 1 ? <Square size={12} /> : <Play size={12} />}
                  Intro
                </button>
                <button
                  type="button"
                  onClick={() => (playingPart === 2 ? stopClip() : playClip(2))}
                  style={{
                    padding: '7px 10px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    background: playingPart === 2 ? '#7c3aed' : '#f8fafc',
                    color: playingPart === 2 ? '#fff' : '#334155',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  {playingPart === 2 ? <Square size={12} /> : <Play size={12} />}
                  {isSv ? 'Refräng' : 'Chorus'}
                </button>
              </>
            )}
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => onAction({ action: 'reveal_music_round' })}
              style={{
                padding: '10px 18px',
                borderRadius: '10px',
                border: 'none',
                background: '#16a34a',
                color: '#fff',
                fontWeight: 900,
                fontSize: '0.9rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Check size={16} />
              {isSv ? 'Godkänn & Visa Facit →' : 'Approve & Reveal →'}
            </button>
          </div>
        )}
      </div>

      {/* LOBBY */}
      {snapshot.phase === 'lobby' && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#475569' }}>
            {snapshot.teams.length === 0
              ? isSv ? 'Väntar på att lag ska ansluta...' : 'Waiting for teams to join...'
              : isSv ? `${snapshot.teams.length} lag redo! Tryck när alla är inne.` : `${snapshot.teams.length} teams ready!`}
          </div>
          <button
            type="button"
            disabled={actionBusy || snapshot.teams.length === 0}
            onClick={() => onAction({ action: 'start' })}
            style={{
              padding: '12px 22px',
              borderRadius: '11px',
              border: 'none',
              background: snapshot.teams.length === 0 ? '#cbd5e1' : '#16a34a',
              color: '#fff',
              fontWeight: 900,
              fontSize: '0.98rem',
              cursor: snapshot.teams.length === 0 ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
            }}
          >
            <Play size={17} />
            {isSv ? 'Starta Låt 1 (Intro)' : 'Start Track 1 (Intro)'}
          </button>
        </div>
      )}

      {/* DEL 1 & DEL 2: Steg 1 Spela -> Steg 2 Gå vidare */}
      {(snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2') && track && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px' }}>
            <div
              style={{
                background: '#f8fafc',
                border: '1.5px solid #cbd5e1',
                borderRadius: '12px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '0.74rem', fontWeight: 900, color: '#5b21b6', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {snapshot.phase === 'music_part1'
                    ? isSv ? 'Steg 1 · Spela Intro / Vers' : 'Step 1 · Play Intro / Verse'
                    : isSv ? 'Steg 1 · Spela Refräng' : 'Step 1 · Play Chorus'}
                </span>
                <label
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color: '#64748b',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <Upload size={12} />
                  {isSv ? 'Lokal MP3' : 'Local MP3'}
                  <input
                    type="file"
                    accept="audio/*"
                    multiple
                    style={{ display: 'none' }}
                    onChange={(e) => handleLocalFiles(e.target.files)}
                  />
                </label>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => playClip(snapshot.phase === 'music_part1' ? 1 : 2)}
                  style={{
                    flex: 1,
                    minWidth: '180px',
                    padding: '11px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    background: playingPart === (snapshot.phase === 'music_part1' ? 1 : 2) ? '#7c3aed' : '#1e293b',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: '0.92rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '7px',
                  }}
                >
                  <Play size={16} />
                  {snapshot.phase === 'music_part1'
                    ? playingPart === 1
                      ? isSv ? 'Spelar Intro...' : 'Playing Intro...'
                      : isSv ? `Spela Intro (${track.part1File || 'Intro'})` : `Play Intro`
                    : playingPart === 2
                      ? isSv ? 'Spelar Refräng...' : 'Playing Chorus...'
                      : isSv ? `Spela Refräng (${track.part2File || 'Refräng'})` : `Play Chorus`}
                </button>

                {playingPart !== null && (
                  <button
                    type="button"
                    onClick={stopClip}
                    style={{
                      padding: '11px 13px',
                      borderRadius: '10px',
                      border: '1.5px solid #dc2626',
                      background: '#fef2f2',
                      color: '#b91c1c',
                      fontWeight: 800,
                      fontSize: '0.86rem',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}
                  >
                    <Square size={14} />
                    {isSv ? 'Stopp' : 'Stop'}
                  </button>
                )}
              </div>

              {(playingPart !== null || audioDurationSec > 0) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ flex: 1, height: '6px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                    <div style={{ width: `${audioProgressPct}%`, height: '100%', background: '#7c3aed', transition: 'width 0.2s linear' }} />
                  </div>
                  <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.74rem', fontWeight: 700, color: '#475569' }}>
                    {formatAudioTime(audioCurrentSec)} / {formatAudioTime(audioDurationSec)}
                  </span>
                </div>
              )}

              {snapshot.phase === 'music_part2' && (
                <div>
                  <button
                    type="button"
                    onClick={() => playClip(1)}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      color: '#64748b',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    <RotateCcw size={11} />
                    {isSv ? 'Spela Intro igen' : 'Replay Intro'}
                  </button>
                </div>
              )}
            </div>

            <div
              style={{
                background: snapshot.phase === 'music_part1' ? '#eff6ff' : '#fef2f2',
                border: `1.5px solid ${snapshot.phase === 'music_part1' ? '#93c5fd' : '#fca5a5'}`,
                borderRadius: '12px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: '0.74rem',
                    fontWeight: 900,
                    color: snapshot.phase === 'music_part1' ? '#1d4ed8' : '#b91c1c',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                  }}
                >
                  {snapshot.phase === 'music_part1'
                    ? isSv ? 'Steg 2 · När introt är klart' : 'Step 2 · After intro'
                    : isSv ? 'Steg 2 · När alla skrivit klart' : 'Step 2 · When done writing'}
                </div>
                <div style={{ fontSize: '0.82rem', color: '#334155', marginTop: '3px' }}>
                  {snapshot.phase === 'music_part1'
                    ? isSv
                      ? 'Fryser Intro-svaren med tidsstämpel och öppnar för refrängen.'
                      : 'Freezes Intro answers and opens Chorus.'
                    : isSv
                      ? 'Låser alla inmatningsfält inför rättning & facit.'
                      : 'Locks all inputs before grading & reveal.'}
                </div>
              </div>

              {snapshot.phase === 'music_part1' ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => onAction({ action: 'start_music_part2' })}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#2563eb',
                    color: '#fff',
                    fontWeight: 900,
                    fontSize: '0.94rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '7px',
                  }}
                >
                  <span>{isSv ? 'Lås Intro & Starta Refräng' : 'Lock Intro & Start Chorus'}</span>
                  <ArrowRight size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => onAction({ action: 'lock_music_round' })}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#dc2626',
                    color: '#fff',
                    fontWeight: 900,
                    fontSize: '0.94rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '7px',
                  }}
                >
                  <Lock size={15} />
                  <span>{isSv ? 'Lås alla svar & Gå till Rättning →' : 'Lock All Answers & Grade →'}</span>
                </button>
              )}
            </div>
          </div>

          {(snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2') && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              {confirmSkipTrack ? (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 8px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca' }}>
                  <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#991b1b' }}>
                    {isSv ? 'Ta bort denna låt ur quizet?' : 'Remove this track from quiz?'}
                  </span>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => {
                      setConfirmSkipTrack(false);
                      void onAction({ action: 'skip_music_track' });
                    }}
                    style={{ border: 'none', background: '#dc2626', color: '#fff', borderRadius: '6px', padding: '3px 9px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    {isSv ? 'Ja, hoppa över' : 'Yes, skip'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmSkipTrack(false)}
                    style={{ border: '1px solid #cbd5e1', background: '#fff', color: '#475569', borderRadius: '6px', padding: '3px 8px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}
                  >
                    {isSv ? 'Avbryt' : 'Cancel'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => setConfirmSkipTrack(true)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#94a3b8',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    textDecoration: 'underline',
                    cursor: 'pointer',
                    padding: '2px 4px',
                  }}
                >
                  {isSv ? 'Hoppa över låt (trasig/saknad fil)' : 'Skip track (broken/missing audio)'}
                </button>
              )}

              {snapshot.phase === 'music_part1' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => onAction({ action: 'lock_music_round' })}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#64748b',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    textDecoration: 'underline',
                    cursor: 'pointer',
                    padding: '2px 4px',
                  }}
                >
                  {isSv ? 'Hoppa direkt till Rättning (skippa Refräng)' : 'Skip Chorus & go to Grading'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* FACIT & STÄLLNING */}
      {snapshot.phase === 'reveal' && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#475569' }}>
            {isSv
              ? 'Facit, artistporträtt och lagens poäng visas på storskärmen.'
              : 'Answer, portrait, and team scores are shown on the big screen.'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => onAction({ action: 'show_leaderboard' })}
              style={{
                padding: '12px 20px',
                borderRadius: '11px',
                border: 'none',
                background: 'linear-gradient(135deg, #c59b27, #9a7618)',
                color: '#fff',
                fontWeight: 900,
                fontSize: '0.96rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
              }}
            >
              <Trophy size={16} />
              {trackIdx + 1 >= total
                ? isSv ? 'Visa Slutresultat →' : 'Show Final Results →'
                : isSv ? 'Visa Ställning →' : 'Show Standings →'}
            </button>
            {trackIdx + 1 < total && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => onAction({ action: 'next_round' })}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: '#64748b',
                  fontWeight: 700,
                  fontSize: '0.8rem',
                  textDecoration: 'underline',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <SkipForward size={13} />
                {isSv ? 'Hoppa direkt till nästa låt' : 'Skip to next track'}
              </button>
            )}
          </div>
        </div>
      )}

      {snapshot.phase === 'leaderboard' && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#475569' }}>
            {isSv
              ? `Totalställningen visas på storskärmen. Redo för låt ${trackIdx + 2} av ${total}?`
              : `Standings shown. Ready for track ${trackIdx + 2} of ${total}?`}
          </div>
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => onAction({ action: 'next_round' })}
            style={{
              padding: '12px 22px',
              borderRadius: '11px',
              border: 'none',
              background: '#16a34a',
              color: '#fff',
              fontWeight: 900,
              fontSize: '0.98rem',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
            }}
          >
            <Play size={16} />
            {isSv ? `Starta Låt ${trackIdx + 2} (Intro) →` : `Start Track ${trackIdx + 2} (Intro) →`}
          </button>
        </div>
      )}

      {audioError && (
        <div
          style={{
            padding: '8px 12px',
            borderRadius: '8px',
            background: '#fffbeb',
            border: '1px solid #fcd34d',
            color: '#92400e',
            fontSize: '0.84rem',
            fontWeight: 700,
          }}
        >
          {audioError}
        </div>
      )}

      {/* LIVE SVAR & RÄTTNINGSTAVLA (visas redan under Del 1 & Del 2 + Rättning) */}
      {showLiveBoard && snapshot.musicGradingTeams && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingTop: '10px', borderTop: '1px solid #e2e8f0' }}>
          {/* Tavla-header med live-räknare + vy-växlare */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <div style={{ fontSize: '0.84rem', fontWeight: 900, color: '#0f172a' }}>
                {isSv
                  ? `Live-rättning · ${boardData.answeredCount}/${boardData.rows.length} lag svarat (🎤 ${boardData.artistRightCount} rätt · 🎵 ${boardData.titleRightCount} rätt)`
                  : `Live Grading · ${boardData.answeredCount}/${boardData.rows.length} answered (🎤 ${boardData.artistRightCount} · 🎵 ${boardData.titleRightCount})`}
              </div>
              <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                {isSv
                  ? 'Klicka på valfritt svar nedan för att växla Rätt / Fel — du kan rätta allt eftersom låten spelar!'
                  : 'Click any answer below to toggle Correct / Wrong — grade live while the song plays!'}
              </div>
            </div>

            <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: '3px', borderRadius: '9px', border: '1px solid #e2e8f0' }}>
              <button
                type="button"
                onClick={() => setBoardView('grouped')}
                style={{
                  padding: '5px 10px',
                  borderRadius: '7px',
                  border: 'none',
                  background: boardView === 'grouped' ? '#ffffff' : 'transparent',
                  color: boardView === 'grouped' ? '#5b21b6' : '#64748b',
                  fontWeight: 800,
                  fontSize: '0.76rem',
                  cursor: 'pointer',
                  boxShadow: boardView === 'grouped' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                }}
              >
                {isSv ? 'Grupperad (snabbast)' : 'Grouped (fastest)'}
              </button>
              <button
                type="button"
                onClick={() => setBoardView('teams')}
                style={{
                  padding: '5px 10px',
                  borderRadius: '7px',
                  border: 'none',
                  background: boardView === 'teams' ? '#ffffff' : 'transparent',
                  color: boardView === 'teams' ? '#5b21b6' : '#64748b',
                  fontWeight: 800,
                  fontSize: '0.76rem',
                  cursor: 'pointer',
                  boxShadow: boardView === 'teams' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                }}
              >
                {isSv ? 'Per lag (tabell)' : 'Per team (table)'}
              </button>
            </div>
          </div>

          {boardView === 'grouped' ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '12px' }}>
                {/* Vänster: Artister */}
                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#334155', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <span>🎤 {isSv ? 'Artister' : 'Artists'}</span>
                    <span style={{ color: '#64748b', fontWeight: 700 }}>{isSv ? 'Facit:' : 'Key:'} {track?.artist}</span>
                  </div>

                  {boardData.artistGroups.length === 0 ? (
                    <div style={{ fontSize: '0.8rem', color: '#94a3b8', fontStyle: 'italic', padding: '8px 0' }}>
                      {isSv ? 'Inga artister inskickade ännu...' : 'No artists submitted yet...'}
                    </div>
                  ) : (
                    boardData.artistGroups.map((g) => (
                      <button
                        key={g.norm}
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          onAction({
                            action: 'grade_music_text',
                            field: 'artist',
                            text: g.displayText,
                            approved: !g.approved,
                          })
                        }
                        title={g.teams.map((t) => `${t.name} (${t.part})`).join(', ')}
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          padding: '8px 10px',
                          borderRadius: '9px',
                          border: g.approved ? '1.5px solid #86efac' : '1.5px solid #fca5a5',
                          background: g.approved ? '#f0fdf4' : '#fef2f2',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                          <span
                            style={{
                              padding: '2px 7px',
                              borderRadius: '6px',
                              fontSize: '0.72rem',
                              fontWeight: 900,
                              background: g.approved ? '#16a34a' : '#dc2626',
                              color: '#fff',
                              flexShrink: 0,
                            }}
                          >
                            {g.approved ? '✓' : '✗'}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 800, fontSize: '0.88rem', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                              <span>{g.displayText}</span>
                              {g.isFuzzy && (
                                <span style={{ fontSize: '0.68rem', padding: '1px 5px', borderRadius: '999px', background: '#fef3c7', color: '#92400e' }}>
                                  ≈
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '0.71rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {g.teams.map((t) => `${t.name} (${t.part})`).join(', ')}
                            </div>
                          </div>
                        </div>
                        <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', background: '#ffffff', padding: '2px 7px', borderRadius: '999px', border: '1px solid #e2e8f0', flexShrink: 0 }}>
                          {g.teams.length} {isSv ? 'lag' : 't'}
                        </span>
                      </button>
                    ))
                  )}
                </div>

                {/* Höger: Låttitlar */}
                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#334155', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <span>🎵 {isSv ? 'Låttitlar' : 'Song Titles'}</span>
                    <span style={{ color: '#64748b', fontWeight: 700 }}>{isSv ? 'Facit:' : 'Key:'} {track?.title}</span>
                  </div>

                  {boardData.titleGroups.length === 0 ? (
                    <div style={{ fontSize: '0.8rem', color: '#94a3b8', fontStyle: 'italic', padding: '8px 0' }}>
                      {isSv ? 'Inga titlar inskickade ännu...' : 'No titles submitted yet...'}
                    </div>
                  ) : (
                    boardData.titleGroups.map((g) => (
                      <button
                        key={g.norm}
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          onAction({
                            action: 'grade_music_text',
                            field: 'title',
                            text: g.displayText,
                            approved: !g.approved,
                          })
                        }
                        title={g.teams.map((t) => `${t.name} (${t.part})`).join(', ')}
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          padding: '8px 10px',
                          borderRadius: '9px',
                          border: g.approved ? '1.5px solid #86efac' : '1.5px solid #fca5a5',
                          background: g.approved ? '#f0fdf4' : '#fef2f2',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                          <span
                            style={{
                              padding: '2px 7px',
                              borderRadius: '6px',
                              fontSize: '0.72rem',
                              fontWeight: 900,
                              background: g.approved ? '#16a34a' : '#dc2626',
                              color: '#fff',
                              flexShrink: 0,
                            }}
                          >
                            {g.approved ? '✓' : '✗'}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 800, fontSize: '0.88rem', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                              <span>{g.displayText}</span>
                              {g.isFuzzy && (
                                <span style={{ fontSize: '0.68rem', padding: '1px 5px', borderRadius: '999px', background: '#fef3c7', color: '#92400e' }}>
                                  ≈
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '0.71rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {g.teams.map((t) => `${t.name} (${t.part})`).join(', ')}
                            </div>
                          </div>
                        </div>
                        <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', background: '#ffffff', padding: '2px 7px', borderRadius: '999px', border: '1px solid #e2e8f0', flexShrink: 0 }}>
                          {g.teams.length} {isSv ? 'lag' : 't'}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>

              {boardData.notAnsweredTeams.length > 0 && (
                <div style={{ fontSize: '0.76rem', color: '#64748b', padding: '4px 2px' }}>
                  <strong>{isSv ? `Ej svarat ännu (${boardData.notAnsweredTeams.length}):` : `No answer yet (${boardData.notAnsweredTeams.length}):`}</strong>{' '}
                  {boardData.notAnsweredTeams.join(', ')}
                </div>
              )}
            </>
          ) : (
            /* Kompakt 1-rad-per-lag tabell */
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                    <th style={{ padding: '6px 8px' }}>{isSv ? 'Lag' : 'Team'}</th>
                    <th style={{ padding: '6px 8px' }}>🎤 Artist</th>
                    <th style={{ padding: '6px 8px' }}>🎵 {isSv ? 'Titel' : 'Title'}</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>{isSv ? 'Poäng' : 'Pts'}</th>
                  </tr>
                </thead>
                <tbody>
                  {boardData.rows.map((row) => {
                    const aText = row.part2Artist && row.part2Artist !== row.part1Artist && row.part1Artist
                      ? `${row.part1Artist} → ${row.part2Artist}`
                      : (row.part2Artist || row.part1Artist);
                    const tText = row.part2Title && row.part2Title !== row.part1Title && row.part1Title
                      ? `${row.part1Title} → ${row.part2Title}`
                      : (row.part2Title || row.part1Title);

                    return (
                      <tr key={row.teamId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '6px 8px', fontWeight: 800, whiteSpace: 'nowrap' }}>
                          <span style={{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '999px', background: row.teamColor, marginRight: '6px' }} />
                          {row.teamName}
                        </td>
                        <td style={{ padding: '5px 8px' }}>
                          {!aText ? (
                            <span style={{ color: '#94a3b8' }}>—</span>
                          ) : (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => toggleTeamField(row, 'artist')}
                              style={{
                                padding: '4px 8px',
                                borderRadius: '7px',
                                border: row.artistGrade !== 'wrong' ? '1px solid #86efac' : '1px solid #fca5a5',
                                background: row.artistGrade !== 'wrong' ? '#f0fdf4' : '#fef2f2',
                                color: '#0f172a',
                                fontWeight: 700,
                                fontSize: '0.78rem',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                              }}
                            >
                              <span style={{ fontWeight: 900, color: row.artistGrade !== 'wrong' ? '#16a34a' : '#dc2626' }}>
                                {row.artistGrade === 'part1' ? '✓ Intro' : row.artistGrade === 'part2' ? '✓ Refräng' : '✗'}
                              </span>
                              <span>{aText}</span>
                              {row.artistSpeedLost && <span style={{ fontSize: '0.68rem', color: '#b45309' }}>⚡0</span>}
                            </button>
                          )}
                        </td>
                        <td style={{ padding: '5px 8px' }}>
                          {!tText ? (
                            <span style={{ color: '#94a3b8' }}>—</span>
                          ) : (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => toggleTeamField(row, 'title')}
                              style={{
                                padding: '4px 8px',
                                borderRadius: '7px',
                                border: row.titleGrade !== 'wrong' ? '1px solid #86efac' : '1px solid #fca5a5',
                                background: row.titleGrade !== 'wrong' ? '#f0fdf4' : '#fef2f2',
                                color: '#0f172a',
                                fontWeight: 700,
                                fontSize: '0.78rem',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                              }}
                            >
                              <span style={{ fontWeight: 900, color: row.titleGrade !== 'wrong' ? '#16a34a' : '#dc2626' }}>
                                {row.titleGrade === 'part1' ? '✓ Intro' : row.titleGrade === 'part2' ? '✓ Refräng' : '✗'}
                              </span>
                              <span>{tText}</span>
                              {row.titleSpeedLost && <span style={{ fontSize: '0.68rem', color: '#b45309' }}>⚡0</span>}
                            </button>
                          )}
                        </td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 900, color: row.totalScore > 0 ? '#16a34a' : '#94a3b8', whiteSpace: 'nowrap' }}>
                          {row.totalScore} p
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {snapshot.phase === 'music_grading' && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '4px' }}>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => onAction({ action: 'reveal_music_round' })}
                style={{
                  padding: '12px 22px',
                  borderRadius: '11px',
                  border: 'none',
                  background: '#16a34a',
                  color: '#fff',
                  fontWeight: 900,
                  fontSize: '0.96rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                }}
              >
                <Check size={17} />
                {isSv ? 'Godkänn & Visa Facit på storskärm →' : 'Approve & Reveal on Screen →'}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
