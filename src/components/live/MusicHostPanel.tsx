import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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

type GradingFilter = 'all' | 'review' | 'answered' | 'scored';

function formatAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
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

  // Rättningsfilter & expanderade tomma fält
  const [gradingFilter, setGradingFilter] = useState<GradingFilter>('all');
  const [expandedBlanks, setExpandedBlanks] = useState<Record<string, boolean>>({});
  const [batchBusy, setBatchBusy] = useState(false);

  const part1Src =
    (track?.part1File && localAudioUrls[track.part1File]) ||
    resolveMusicAudioUrl(track?.part1File);
  const part2Src =
    (track?.part2File && localAudioUrls[track.part2File]) ||
    resolveMusicAudioUrl(track?.part2File);

  // Stoppa ljudet automatiskt när vi byter låt eller lämnar spelande fas
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlayingPart(null);
    setAudioCurrentSec(0);
    setAudioDurationSec(0);
    setAudioError(null);
  }, [trackIdx, snapshot.phase]);

  // Återställ rättningsfilter när vi går in i ny rättning
  useEffect(() => {
    setGradingFilter('all');
    setExpandedBlanks({});
  }, [trackIdx, snapshot.phase]);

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

  // 5-stegs förloppsindikator
  const steps = [
    { key: 'music_part1', label: isSv ? '1. Del 1 (Intro)' : '1. Part 1' },
    { key: 'music_part2', label: isSv ? '2. Del 2 (Refräng)' : '2. Part 2' },
    { key: 'music_grading', label: isSv ? '3. Rätta' : '3. Grade' },
    { key: 'reveal', label: isSv ? '4. Facit' : '4. Reveal' },
    { key: 'leaderboard', label: isSv ? '5. Ställning' : '5. Standings' },
  ] as const;

  const activeStepIdx = steps.findIndex((s) => s.key === snapshot.phase);

  // Rättningsanalys (för snabb scanning, sortering och batch-godkännande)
  const gradingData = useMemo(() => {
    const rows = snapshot.musicGradingTeams ?? [];
    const targetArtistNorm = normalizeMusicText(track?.artist ?? '');
    const targetTitleNorm = normalizeMusicText(track?.title ?? '');

    const duplicateArtistCounts = new Map<string, MusicGradingTeamRow[]>();
    const duplicateTitleCounts = new Map<string, MusicGradingTeamRow[]>();

    for (const r of rows) {
      const aNorm = normalizeMusicText(r.part2Artist || r.part1Artist);
      if (aNorm) {
        const list = duplicateArtistCounts.get(aNorm) ?? [];
        list.push(r);
        duplicateArtistCounts.set(aNorm, list);
      }
      const tNorm = normalizeMusicText(r.part2Title || r.part1Title);
      if (tNorm) {
        const list = duplicateTitleCounts.get(tNorm) ?? [];
        list.push(r);
        duplicateTitleCounts.set(tNorm, list);
      }
    }

    const analyzed = rows.map((row) => {
      const artistBlank = !row.part1Artist.trim() && !row.part2Artist.trim();
      const titleBlank = !row.part1Title.trim() && !row.part2Title.trim();
      const artistMatched = row.artistGrade === 'part1' ? row.part1Artist : row.part2Artist || row.part1Artist;
      const titleMatched = row.titleGrade === 'part1' ? row.part1Title : row.part2Title || row.part1Title;

      const artistWrittenWrong = !artistBlank && row.artistGrade === 'wrong';
      const titleWrittenWrong = !titleBlank && row.titleGrade === 'wrong';
      const artistFuzzy =
        row.artistGrade !== 'wrong' &&
        normalizeMusicText(artistMatched) !== targetArtistNorm;
      const titleFuzzy =
        row.titleGrade !== 'wrong' &&
        normalizeMusicText(titleMatched) !== targetTitleNorm;

      const needsReview = artistWrittenWrong || titleWrittenWrong || artistFuzzy || titleFuzzy;
      const allBlank = artistBlank && titleBlank;
      const hasScore = row.totalScore > 0;

      const aNorm = normalizeMusicText(row.part2Artist || row.part1Artist);
      const tNorm = normalizeMusicText(row.part2Title || row.part1Title);
      const sameArtistRows = aNorm ? (duplicateArtistCounts.get(aNorm) ?? []) : [];
      const sameTitleRows = tNorm ? (duplicateTitleCounts.get(tNorm) ?? []) : [];

      return {
        row,
        artistBlank,
        titleBlank,
        artistWrittenWrong,
        titleWrittenWrong,
        artistFuzzy,
        titleFuzzy,
        needsReview,
        allBlank,
        hasScore,
        sameArtistRows,
        sameTitleRows,
      };
    });

    // Sortera: 1) Behöver koll överst, 2) Övriga som svarat/fått poäng, 3) Helt blanka längst ner
    const sorted = [...analyzed].sort((a, b) => {
      const rank = (x: typeof a) => (x.needsReview ? 0 : !x.allBlank ? 1 : 2);
      return rank(a) - rank(b);
    });

    const reviewCount = analyzed.filter((x) => x.needsReview).length;
    const answeredCount = analyzed.filter((x) => !x.allBlank).length;
    const scoredCount = analyzed.filter((x) => x.hasScore).length;
    const artistRightCount = analyzed.filter((x) => x.row.artistGrade !== 'wrong').length;
    const titleRightCount = analyzed.filter((x) => x.row.titleGrade !== 'wrong').length;
    const writtenWrongFields = analyzed.reduce(
      (acc, x) => acc + (x.artistWrittenWrong ? 1 : 0) + (x.titleWrittenWrong ? 1 : 0),
      0
    );

    const filtered = sorted.filter((item) => {
      if (gradingFilter === 'review') return item.needsReview;
      if (gradingFilter === 'answered') return !item.allBlank;
      if (gradingFilter === 'scored') return item.hasScore;
      return true;
    });

    return {
      filtered,
      totalTeams: analyzed.length,
      reviewCount,
      answeredCount,
      scoredCount,
      artistRightCount,
      titleRightCount,
      writtenWrongFields,
    };
  }, [snapshot.musicGradingTeams, track?.artist, track?.title, gradingFilter]);

  const handleBatchApprove = async (
    matchingRows: MusicGradingTeamRow[],
    field: 'artist' | 'title'
  ) => {
    if (batchBusy || actionBusy) return;
    setBatchBusy(true);
    try {
      for (const r of matchingRows) {
        const p1Text = field === 'artist' ? r.part1Artist.trim() : r.part1Title.trim();
        const targetGrade: MusicFieldGrade = p1Text ? 'part1' : 'part2';
        const curGrade = field === 'artist' ? r.artistGrade : r.titleGrade;
        if (curGrade !== targetGrade) {
          await onAction({
            action: 'grade_music_field',
            teamId: r.teamId,
            field,
            grade: targetGrade,
          });
        }
      }
    } finally {
      setBatchBusy(false);
    }
  };

  const gradeBtnStyle = (active: boolean, grade: MusicFieldGrade): React.CSSProperties => {
    const activeBg =
      grade === 'part1'
        ? '#16a34a'
        : grade === 'part2'
          ? '#2563eb'
          : '#dc2626';
    return {
      minHeight: '34px',
      padding: '6px 11px',
      borderRadius: '8px',
      border: active ? `1.5px solid ${activeBg}` : '1px solid #cbd5e1',
      background: active ? activeBg : '#ffffff',
      color: active ? '#ffffff' : '#334155',
      fontWeight: 800,
      fontSize: '0.78rem',
      cursor: 'pointer',
    };
  };

  const audioProgressPct =
    audioDurationSec > 0 ? Math.min(100, Math.round((audioCurrentSec / audioDurationSec) * 100)) : 0;

  // Räkna inkomna svar i Del 1 / Del 2
  const liveSubmissionCounts = useMemo(() => {
    const rows = snapshot.musicGradingTeams ?? [];
    let artistCount = 0;
    let titleCount = 0;
    let bothCount = 0;
    for (const r of rows) {
      const a = Boolean(r.part2Artist.trim() || r.part1Artist.trim());
      const t = Boolean(r.part2Title.trim() || r.part1Title.trim());
      if (a) artistCount++;
      if (t) titleCount++;
      if (a && t) bothCount++;
    }
    return { total: rows.length, artistCount, titleCount, bothCount };
  }, [snapshot.musicGradingTeams]);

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
      {/* 5-stegs förloppsindikator (visas när låt pågår) */}
      {snapshot.phase !== 'lobby' && snapshot.phase !== 'finished' && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
            gap: '6px',
          }}
        >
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
                  background: isActive
                    ? '#7c3aed'
                    : isDone
                      ? '#dcfce7'
                      : '#f1f5f9',
                  color: isActive
                    ? '#ffffff'
                    : isDone
                      ? '#166534'
                      : '#64748b',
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

        {/* Kompakt ljudreplay i rättningsvyn + snabb-knapp för Facit */}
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
                  Del 1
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
                  Del 2
                </button>
              </>
            )}
            <button
              type="button"
              disabled={actionBusy || batchBusy}
              onClick={() => onAction({ action: 'reveal_music_round' })}
              style={{
                padding: '9px 16px',
                borderRadius: '10px',
                border: 'none',
                background: '#16a34a',
                color: '#fff',
                fontWeight: 800,
                fontSize: '0.88rem',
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

      {/* LOBBY: Enkel startknapp */}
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
            {isSv ? 'Starta Låt 1 (Del 1: Intro/Vers)' : 'Start Track 1 (Part 1)'}
          </button>
        </div>
      )}

      {/* DEL 1 & DEL 2: Tydlig 2-stegs ordning (Spela nu -> Nästa steg) */}
      {(snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2') && track && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: '12px',
            }}
          >
            {/* STEG A: Spela rätt ljudklipp för denna fas */}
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
                {snapshot.phase === 'music_part1' ? (
                  <button
                    type="button"
                    onClick={() => playClip(1)}
                    style={{
                      flex: 1,
                      minWidth: '180px',
                      padding: '11px 14px',
                      borderRadius: '10px',
                      border: 'none',
                      background: playingPart === 1 ? '#7c3aed' : '#1e293b',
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
                    {playingPart === 1
                      ? isSv ? 'Spelar Del 1...' : 'Playing Part 1...'
                      : isSv ? `Spela Del 1 (${track.part1File || 'Intro'})` : `Play Part 1 (${track.part1File || 'Intro'})`}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => playClip(2)}
                    style={{
                      flex: 1,
                      minWidth: '180px',
                      padding: '11px 14px',
                      borderRadius: '10px',
                      border: 'none',
                      background: playingPart === 2 ? '#7c3aed' : '#1e293b',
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
                    {playingPart === 2
                      ? isSv ? 'Spelar Del 2...' : 'Playing Part 2...'
                      : isSv ? `Spela Del 2 (${track.part2File || 'Refräng'})` : `Play Part 2 (${track.part2File || 'Chorus'})`}
                  </button>
                )}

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

              {/* Förloppsindikator för ljudklipp */}
              {(playingPart !== null || audioDurationSec > 0) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ flex: 1, height: '6px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${audioProgressPct}%`,
                        height: '100%',
                        background: '#7c3aed',
                        transition: 'width 0.2s linear',
                      }}
                    />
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
                    {isSv ? 'Spela Del 1 igen' : 'Replay Part 1'}
                  </button>
                </div>
              )}
            </div>

            {/* STEG B: Gå vidare till nästa fas */}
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
                      ? 'Fryser lagens Del 1-svar med tidsstämpel och öppnar för refrängen.'
                      : 'Freezes Part 1 answers and opens Part 2.'
                    : isSv
                      ? 'Låser alla inmatningsfält och kör automatisk rättning.'
                      : 'Locks all inputs and runs auto-grading.'}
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
                  <span>{isSv ? 'Lås Del 1 & Starta Del 2 (Refräng)' : 'Lock Part 1 & Start Part 2'}</span>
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

          {snapshot.phase === 'music_part1' && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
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
                {isSv ? 'Hoppa direkt till Rättning (skippa Del 2)' : 'Skip Part 2 & go to Grading'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* FACIT & STÄLLNING: Tydliga huvudknappar */}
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
            {isSv ? `Starta Låt ${trackIdx + 2} (Del 1) →` : `Start Track ${trackIdx + 2} (Part 1) →`}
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

      {/* Live-översikt av inskickade svar under Del 1 & Del 2 */}
      {(snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2') &&
        snapshot.musicGradingTeams && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '6px', borderTop: '1px solid #f1f5f9' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>
                {isSv ? 'Inkomna svar just nu (hemligt för lagen)' : 'Submitted answers so far (host only)'}
              </span>
              <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#334155' }}>
                {liveSubmissionCounts.bothCount}/{liveSubmissionCounts.total}{' '}
                {isSv ? 'kompletta' : 'complete'} · 🎤 {liveSubmissionCounts.artistCount} · 🎵 {liveSubmissionCounts.titleCount}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '8px' }}>
              {snapshot.musicGradingTeams.map((row) => {
                const curArtist = snapshot.phase === 'music_part1' ? row.part1Artist : row.part2Artist || row.part1Artist;
                const curTitle = snapshot.phase === 'music_part1' ? row.part1Title : row.part2Title || row.part1Title;
                const artistIsD2 = snapshot.phase === 'music_part2' && Boolean(row.part2Artist) && row.part2Artist !== row.part1Artist;
                const titleIsD2 = snapshot.phase === 'music_part2' && Boolean(row.part2Title) && row.part2Title !== row.part1Title;
                const bothFilled = Boolean(curArtist.trim() && curTitle.trim());

                return (
                  <div
                    key={row.teamId}
                    style={{
                      border: bothFilled ? '1.5px solid #86efac' : '1px solid #e2e8f0',
                      borderLeft: `4px solid ${row.teamColor}`,
                      borderRadius: '10px',
                      padding: '8px 10px',
                      background: bothFilled ? '#f0fdf4' : '#f8fafc',
                      fontSize: '0.82rem',
                    }}
                  >
                    <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: '3px', display: 'flex', justifyContent: 'space-between' }}>
                      <span>{row.teamName}</span>
                      {bothFilled && <span>✅</span>}
                    </div>
                    <div style={{ color: curArtist ? '#0f172a' : '#94a3b8' }}>
                      <strong>🎤:</strong> {curArtist || '—'}
                      {artistIsD2 && <span style={{ marginLeft: '5px', fontSize: '0.7rem', fontWeight: 800, color: '#2563eb' }}>D2</span>}
                    </div>
                    <div style={{ color: curTitle ? '#0f172a' : '#94a3b8' }}>
                      <strong>🎵:</strong> {curTitle || '—'}
                      {titleIsD2 && <span style={{ marginLeft: '5px', fontSize: '0.7rem', fontWeight: 800, color: '#2563eb' }}>D2</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

      {/* RÄTTNINGSVY (optimerad för många lag) */}
      {snapshot.phase === 'music_grading' && snapshot.musicGradingTeams && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Filterflikar + sammanfattning */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'all', label: `${isSv ? 'Alla' : 'All'} (${gradingData.totalTeams})` },
                  {
                    id: 'review',
                    label: `⚠️ ${isSv ? 'Behöver koll' : 'Needs Review'} (${gradingData.reviewCount})`,
                    highlight: gradingData.reviewCount > 0,
                  },
                  { id: 'answered', label: `${isSv ? 'Svarade' : 'Answered'} (${gradingData.answeredCount})` },
                  { id: 'scored', label: `✅ ${isSv ? 'Rätt' : 'Scored'} (${gradingData.scoredCount})` },
                ] as Array<{ id: GradingFilter; label: string; highlight?: boolean }>
              ).map((tab) => {
                const active = gradingFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setGradingFilter(tab.id)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '999px',
                      border: active
                        ? '1.5px solid #5b21b6'
                        : tab.highlight
                          ? '1.5px solid #f59e0b'
                          : '1px solid #cbd5e1',
                      background: active
                        ? '#7c3aed'
                        : tab.highlight
                          ? '#fffbeb'
                          : '#fff',
                      color: active ? '#fff' : tab.highlight ? '#92400e' : '#334155',
                      fontWeight: 800,
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: '10px', fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
              <span>🎤 {gradingData.artistRightCount} {isSv ? 'rätt' : 'ok'}</span>
              <span>🎵 {gradingData.titleRightCount} {isSv ? 'rätt' : 'ok'}</span>
              {gradingData.writtenWrongFields > 0 && (
                <span style={{ color: '#b45309' }}>
                  <AlertTriangle size={12} style={{ verticalAlign: '-1px', marginRight: '3px' }} />
                  {gradingData.writtenWrongFields} {isSv ? 'skrivna fel' : 'written wrong'}
                </span>
              )}
            </div>
          </div>

          {/* Rättningslista */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {gradingData.filtered.length === 0 ? (
              <div style={{ padding: '20px', textAlign: 'center', color: '#64748b', fontSize: '0.88rem', background: '#f8fafc', borderRadius: '10px' }}>
                {isSv ? 'Inga lag matchar det här filtret.' : 'No teams match this filter.'}
              </div>
            ) : (
              gradingData.filtered.map((item) => {
                const { row } = item;
                const showArtistBlankEditor = expandedBlanks[`${row.teamId}:artist`] ?? false;
                const showTitleBlankEditor = expandedBlanks[`${row.teamId}:title`] ?? false;

                const canBatchArtist =
                  item.sameArtistRows.length >= 2 &&
                  item.sameArtistRows.some((r) => r.artistGrade === 'wrong');
                const canBatchTitle =
                  item.sameTitleRows.length >= 2 &&
                  item.sameTitleRows.some((r) => r.titleGrade === 'wrong');

                const cellStyle = (
                  grade: MusicFieldGrade,
                  isBlank: boolean,
                  isWrittenWrong: boolean
                ): React.CSSProperties => ({
                  padding: '10px',
                  borderRadius: '10px',
                  background: isBlank
                    ? '#f8fafc'
                    : isWrittenWrong
                      ? '#fefce8'
                      : grade === 'part1'
                        ? '#f0fdf4'
                        : '#eff6ff',
                  border: isWrittenWrong
                    ? '1.5px solid #f59e0b'
                    : isBlank
                      ? '1px solid #e2e8f0'
                      : grade === 'part1'
                        ? '1px solid #bbf7d0'
                        : '1px solid #bfdbfe',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  minWidth: 0,
                });

                return (
                  <div
                    key={row.teamId}
                    style={{
                      border: item.needsReview ? '1.5px solid #fbbf24' : '1px solid #e2e8f0',
                      borderLeft: `5px solid ${row.teamColor}`,
                      borderRadius: '12px',
                      padding: '10px 12px',
                      background: '#ffffff',
                      display: 'grid',
                      gridTemplateColumns: 'minmax(120px, 0.8fr) minmax(200px, 1.5fr) minmax(200px, 1.5fr) 72px',
                      gap: '10px',
                      alignItems: 'center',
                    }}
                  >
                    {/* Lagnamn */}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 900, fontSize: '0.94rem', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {row.teamName}
                      </div>
                      {item.needsReview && (
                        <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#b45309' }}>
                          ⚠️ {isSv ? 'Kolla stavning' : 'Check spelling'}
                        </span>
                      )}
                    </div>

                    {/* Artist-cell */}
                    <div style={cellStyle(row.artistGrade, item.artistBlank, item.artistWrittenWrong)}>
                      {item.artistBlank && !showArtistBlankEditor ? (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                          <span style={{ fontSize: '0.8rem', color: '#94a3b8', fontStyle: 'italic' }}>
                            🎤 {isSv ? 'Inget svar' : 'No answer'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedBlanks((prev) => ({ ...prev, [`${row.teamId}:artist`]: true }))
                            }
                            style={{
                              padding: '3px 8px',
                              borderRadius: '6px',
                              border: '1px solid #cbd5e1',
                              background: '#fff',
                              color: '#64748b',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {isSv ? 'Ändra' : 'Edit'}
                          </button>
                        </div>
                      ) : (
                        <>
                          <div style={{ fontSize: '0.84rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                            <div style={{ minWidth: 0 }}>
                              <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#64748b' }}>🎤 D1: </span>
                              <span style={{ fontWeight: 800, color: '#0f172a' }}>{row.part1Artist || '—'}</span>
                              {row.part2Artist && row.part2Artist !== row.part1Artist && (
                                <span style={{ marginLeft: '6px' }}>
                                  <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#2563eb' }}>D2: </span>
                                  <span style={{ fontWeight: 800, color: '#0f172a' }}>{row.part2Artist}</span>
                                </span>
                              )}
                            </div>
                            {item.artistFuzzy && (
                              <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', background: '#fef3c7', color: '#92400e' }}>
                                ≈ Fuzzy
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' }}>
                            {(['part1', 'part2', 'wrong'] as MusicFieldGrade[]).map((g) => (
                              <button
                                key={g}
                                type="button"
                                disabled={actionBusy || batchBusy}
                                onClick={() =>
                                  onAction({
                                    action: 'grade_music_field',
                                    teamId: row.teamId,
                                    field: 'artist',
                                    grade: g,
                                  })
                                }
                                style={gradeBtnStyle(row.artistGrade === g, g)}
                              >
                                {g === 'part1' ? 'Del 1' : g === 'part2' ? 'Del 2' : isSv ? 'Fel' : 'Wrong'}
                              </button>
                            ))}
                            {row.artistSpeedBonus > 0 && (
                              <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#16a34a' }}>
                                +{row.artistSpeedBonus}⚡
                              </span>
                            )}
                            {row.artistSpeedLost && (
                              <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#b45309' }}>
                                {isSv ? '(tappad bonus)' : '(bonus lost)'}
                              </span>
                            )}
                            {canBatchArtist && (
                              <button
                                type="button"
                                disabled={batchBusy || actionBusy}
                                onClick={() => handleBatchApprove(item.sameArtistRows, 'artist')}
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: '6px',
                                  border: '1px solid #16a34a',
                                  background: '#dcfce7',
                                  color: '#166534',
                                  fontSize: '0.7rem',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                {isSv ? `Godkänn alla ${item.sameArtistRows.length} lika` : `Approve all ${item.sameArtistRows.length}`}
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    {/* Titel-cell */}
                    <div style={cellStyle(row.titleGrade, item.titleBlank, item.titleWrittenWrong)}>
                      {item.titleBlank && !showTitleBlankEditor ? (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                          <span style={{ fontSize: '0.8rem', color: '#94a3b8', fontStyle: 'italic' }}>
                            🎵 {isSv ? 'Inget svar' : 'No answer'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedBlanks((prev) => ({ ...prev, [`${row.teamId}:title`]: true }))
                            }
                            style={{
                              padding: '3px 8px',
                              borderRadius: '6px',
                              border: '1px solid #cbd5e1',
                              background: '#fff',
                              color: '#64748b',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {isSv ? 'Ändra' : 'Edit'}
                          </button>
                        </div>
                      ) : (
                        <>
                          <div style={{ fontSize: '0.84rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                            <div style={{ minWidth: 0 }}>
                              <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#64748b' }}>🎵 D1: </span>
                              <span style={{ fontWeight: 800, color: '#0f172a' }}>{row.part1Title || '—'}</span>
                              {row.part2Title && row.part2Title !== row.part1Title && (
                                <span style={{ marginLeft: '6px' }}>
                                  <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#2563eb' }}>D2: </span>
                                  <span style={{ fontWeight: 800, color: '#0f172a' }}>{row.part2Title}</span>
                                </span>
                              )}
                            </div>
                            {item.titleFuzzy && (
                              <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', background: '#fef3c7', color: '#92400e' }}>
                                ≈ Fuzzy
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' }}>
                            {(['part1', 'part2', 'wrong'] as MusicFieldGrade[]).map((g) => (
                              <button
                                key={g}
                                type="button"
                                disabled={actionBusy || batchBusy}
                                onClick={() =>
                                  onAction({
                                    action: 'grade_music_field',
                                    teamId: row.teamId,
                                    field: 'title',
                                    grade: g,
                                  })
                                }
                                style={gradeBtnStyle(row.titleGrade === g, g)}
                              >
                                {g === 'part1' ? 'Del 1' : g === 'part2' ? 'Del 2' : isSv ? 'Fel' : 'Wrong'}
                              </button>
                            ))}
                            {row.titleSpeedBonus > 0 && (
                              <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#16a34a' }}>
                                +{row.titleSpeedBonus}⚡
                              </span>
                            )}
                            {row.titleSpeedLost && (
                              <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#b45309' }}>
                                {isSv ? '(tappad bonus)' : '(bonus lost)'}
                              </span>
                            )}
                            {canBatchTitle && (
                              <button
                                type="button"
                                disabled={batchBusy || actionBusy}
                                onClick={() => handleBatchApprove(item.sameTitleRows, 'title')}
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: '6px',
                                  border: '1px solid #16a34a',
                                  background: '#dcfce7',
                                  color: '#166534',
                                  fontSize: '0.7rem',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                {isSv ? `Godkänn alla ${item.sameTitleRows.length} lika` : `Approve all ${item.sameTitleRows.length}`}
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    {/* Poäng */}
                    <div style={{ textAlign: 'right', fontWeight: 900, fontSize: '1.05rem', color: row.totalScore > 0 ? '#16a34a' : '#94a3b8', whiteSpace: 'nowrap' }}>
                      {row.totalScore} p
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Tydlig primärknapp längst ner också så man slipper scrolla upp */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '6px' }}>
            <button
              type="button"
              disabled={actionBusy || batchBusy}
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
        </div>
      )}
    </section>
  );
};
