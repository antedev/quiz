import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Flag,
  ListMusic,
  Lock,
  Music,
  Play,
  Plus,
  SkipForward,
  Square,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import type { HostActionRequest, LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import {
  MUSIC_COUNTDOWN_SECONDS,
  normalizeMusicText,
  resolveMusicAudioUrl,
  resolveSpotifyTrackUrl,
  type MusicFieldGrade,
  type MusicGradingTeamRow,
} from '../../../shared/musicQuiz.ts';
import { useLiveCountdown } from '../../hooks/useLiveRoom.ts';

interface MusicHostPanelProps {
  snapshot: LiveRoomSnapshot;
  isSv: boolean;
  actionBusy: boolean;
  clockOffsetMs: number;
  onAction: (action: HostActionRequest) => Promise<void>;
}

type BoardViewMode = 'grouped' | 'teams';

interface AnswerGroupTeam {
  name: string;
  color: string;
  part: 'Intro' | 'Refräng';
  speedRank: number | null;
  speedBonus: number;
  speedLost: boolean;
  lockedAt: number | null;
}

interface AnswerGroupItem {
  norm: string;
  displayText: string;
  approved: boolean;
  isFuzzy: boolean;
  teams: AnswerGroupTeam[];
}

function formatRelativeLockTime(lockedAt: number | null, roundStartedAt: number | null): string | null {
  if (!lockedAt || !roundStartedAt) return null;
  const sec = Math.max(0, Math.round((lockedAt - roundStartedAt) / 1000));
  return formatAudioTime(sec);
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
    const speedRank = (field === 'artist' ? r.artistSpeedRank : r.titleSpeedRank) ?? null;
    const speedBonus = field === 'artist' ? r.artistSpeedBonus : r.titleSpeedBonus;
    const speedLost = field === 'artist' ? r.artistSpeedLost : r.titleSpeedLost;
    const lockedAt =
      part === 'Intro'
        ? (field === 'artist' ? r.part1ArtistAt : r.part1TitleAt)
        : (field === 'artist' ? r.part2ArtistAt ?? r.part1ArtistAt : r.part2TitleAt ?? r.part1TitleAt);

    const teamInfo: AnswerGroupTeam = {
      name: r.teamName,
      color: r.teamColor,
      part,
      speedRank,
      speedBonus,
      speedLost,
      lockedAt,
    };

    const existing = map.get(norm);
    if (existing) {
      existing.teams.push(teamInfo);
      if (isApproved) existing.approved = true;
    } else {
      map.set(norm, {
        norm,
        displayText: effective,
        approved: isApproved,
        isFuzzy: isApproved && norm !== targetNorm,
        teams: [teamInfo],
      });
    }
  }

  for (const item of map.values()) {
    item.teams.sort(
      (a, b) => (a.lockedAt ?? Number.MAX_SAFE_INTEGER) - (b.lockedAt ?? Number.MAX_SAFE_INTEGER)
    );
  }

  // Sortera: 1) Fel/ogodkända överst, 2) Nära-matchade, 3) Exakta längst ner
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
  clockOffsetMs,
  onAction,
}) => {
  const track = snapshot.musicCurrentTrack;
  const total = snapshot.musicTotalTracks ?? snapshot.totalRounds;
  const trackIdx = snapshot.musicTrackIndex ?? snapshot.roundIndex;
  const isLastMusicItem =
    snapshot.hasMoreQuestions !== undefined
      ? !snapshot.hasMoreQuestions
      : trackIdx + 1 >= total;
  const isUnified = Boolean(snapshot.hostPlaylist && snapshot.hostPlaylist.length > 0);
  const { remainingMs, remainingSeconds, isCountdownActive } = useLiveCountdown(
    snapshot,
    clockOffsetMs
  );
  const countdownDurationSec = snapshot.musicCountdownDurationSeconds || MUSIC_COUNTDOWN_SECONDS;
  const countdownProgressPct =
    isCountdownActive && countdownDurationSec > 0
      ? Math.min(100, Math.max(0, (remainingMs / (countdownDurationSec * 1000)) * 100))
      : 0;
  const isCountdownUrgent = isCountdownActive && remainingSeconds <= 10;

  // Lokal MP3-override + ljudspelare med tidsuppföljning
  const [localAudioUrls, setLocalAudioUrls] = useState<Record<string, string>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingPart, setPlayingPart] = useState<1 | 2 | null>(null);
  const [chorusAudioEnded, setChorusAudioEnded] = useState(false);
  const [audioCurrentSec, setAudioCurrentSec] = useState(0);
  const [audioDurationSec, setAudioDurationSec] = useState(0);
  const [audioError, setAudioError] = useState<string | null>(null);

  // Refs så audio.onended alltid läser färsk state utan utdaterade closures
  const phaseRef = useRef(snapshot.phase);
  phaseRef.current = snapshot.phase;
  const playingPartRef = useRef<1 | 2 | null>(playingPart);
  playingPartRef.current = playingPart;
  const isCountdownActiveRef = useRef(isCountdownActive);
  isCountdownActiveRef.current = isCountdownActive;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const [boardView, setBoardView] = useState<BoardViewMode>('grouped');
  const [confirmSkipTrack, setConfirmSkipTrack] = useState(false);
  const [showTrackQueue, setShowTrackQueue] = useState(false);
  const [confirmFinishEarly, setConfirmFinishEarly] = useState(false);
  const prevPhaseRef = useRef(snapshot.phase);
  const [forwardGuardActive, setForwardGuardActive] = useState(false);

  useEffect(() => {
    const order = ['music_part1', 'music_part2', 'music_grading', 'reveal', 'leaderboard', 'finished'];
    const prevIdx = order.indexOf(prevPhaseRef.current);
    const nextIdx = order.indexOf(snapshot.phase);
    prevPhaseRef.current = snapshot.phase;
    if (prevIdx !== -1 && nextIdx > prevIdx) {
      setForwardGuardActive(true);
      const timer = setTimeout(() => setForwardGuardActive(false), 1200);
      return () => clearTimeout(timer);
    }
    setForwardGuardActive(false);
  }, [snapshot.phase]);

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
    playingPartRef.current = null;
    setPlayingPart(null);
    setChorusAudioEnded(false);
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
    if (part === 1 && snapshot.phase === 'music_part1' && isCountdownActive) {
      void onAction({ action: 'cancel_music_countdown' });
    }
    if (part === 2) {
      setChorusAudioEnded(false);
    }
    if (!audioRef.current) {
      const audio = new Audio();
      audio.ontimeupdate = () => setAudioCurrentSec(audio.currentTime || 0);
      audio.onloadedmetadata = () => setAudioDurationSec(audio.duration || 0);
      audio.onended = () => {
        const finishedPart = playingPartRef.current;
        playingPartRef.current = null;
        setPlayingPart(null);
        setAudioCurrentSec(0);
        if (finishedPart === 1 && phaseRef.current === 'music_part1' && !isCountdownActiveRef.current) {
          void onActionRef.current({
            action: 'start_music_countdown',
            seconds: MUSIC_COUNTDOWN_SECONDS,
          });
        } else if (finishedPart === 2 && phaseRef.current === 'music_part2') {
          setChorusAudioEnded(true);
        }
      };
      audio.onerror = () => {
        const failedPart = playingPartRef.current;
        playingPartRef.current = null;
        setPlayingPart(null);
        setAudioError(
          isSv
            ? `Kunde inte ladda ${failedPart === 1 ? track?.part1File : track?.part2File}. Använd VLC eller välj lokal MP3.`
            : `Could not load ${failedPart === 1 ? track?.part1File : track?.part2File}. Use VLC or pick a local MP3.`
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
      playingPartRef.current = part;
      await audioRef.current.play();
      setPlayingPart(part);
    } catch {
      playingPartRef.current = null;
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
    playingPartRef.current = null;
    setPlayingPart(null);
    setAudioCurrentSec(0);
  };

  const steps = [
    { key: 'music_part1' as const, label: isSv ? '1. Intro' : '1. Intro' },
    { key: 'music_part2' as const, label: isSv ? '2. Refräng' : '2. Chorus' },
    { key: 'music_grading' as const, label: isSv ? '3. Rätta' : '3. Grade' },
    { key: 'reveal' as const, label: isSv ? '4. Facit' : '4. Reveal' },
    {
      key: 'leaderboard' as const,
      label:
        trackIdx + 1 >= total
          ? isSv ? '5. Slutresultat' : '5. Final'
          : isSv ? '5. Ställning' : '5. Standings',
    },
  ];

  const activeStepIdx =
    snapshot.phase === 'finished' ? 4 : steps.findIndex((s) => s.key === snapshot.phase);
  const prevPhaseMap: Partial<Record<typeof snapshot.phase, 'music_part1' | 'music_part2' | 'music_grading' | 'reveal'>> = {
    music_part2: 'music_part1',
    music_grading: 'music_part2',
    reveal: 'music_grading',
    leaderboard: 'reveal',
    finished: 'reveal',
  };
  const prevStepTarget = prevPhaseMap[snapshot.phase];
  const isFlowPhase =
    snapshot.phase === 'music_part1' ||
    snapshot.phase === 'music_part2' ||
    snapshot.phase === 'music_grading' ||
    snapshot.phase === 'reveal' ||
    snapshot.phase === 'leaderboard' ||
    snapshot.phase === 'finished';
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
      {/* 5-stegs förloppsindikator (klickbar för att hoppa fram/tillbaka) */}
      {snapshot.phase !== 'lobby' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: '6px' }}>
          {steps.map((st, idx) => {
            const isDone = activeStepIdx > idx;
            const isActive = activeStepIdx === idx;
            return (
              <button
                key={st.key}
                type="button"
                disabled={actionBusy || isActive}
                onClick={() => onAction({ action: 'set_music_phase', phase: st.key })}
                title={isActive ? undefined : isSv ? `Gå till ${st.label}` : `Go to ${st.label}`}
                style={{
                  padding: '7px 8px',
                  borderRadius: '9px',
                  textAlign: 'center',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  background: isActive ? '#7c3aed' : isDone ? '#dcfce7' : '#f1f5f9',
                  color: isActive ? '#ffffff' : isDone ? '#166534' : '#475569',
                  border: isActive
                    ? '1.5px solid #5b21b6'
                    : isDone
                      ? '1px solid #86efac'
                      : '1px solid #cbd5e1',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  cursor: actionBusy || isActive ? 'default' : 'pointer',
                }}
              >
                {isDone ? `✓ ${st.label.replace(/^\d+\.\s*/, '')}` : st.label}
              </button>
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
                : snapshot.currentRoundIsTest
                  ? isSv ? '🧪 TESTLÅT (0 P)' : '🧪 TEST TRACK (0 PTS)'
                  : isSv
                    ? `LÅT ${snapshot.questionNumber || trackIdx + 1} AV ${snapshot.totalQuestions ?? total}`
                    : `TRACK ${snapshot.questionNumber || trackIdx + 1} OF ${snapshot.totalQuestions ?? total}`}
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
            <span>{isSv ? 'Gå till Låt 1' : 'Go to Track 1'}</span>
            <ArrowRight size={17} />
          </button>
        </div>
      )}

      {/* ENABLAD 2-KOLUMNS SCEN: Samma fasta plats för nästa steg genom alla 5 steg */}
      {isFlowPhase && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px', alignItems: 'stretch' }}>
            {/* VÄNSTER KORT: Ljud / Status */}
            <div
              style={{
                background: '#f8fafc',
                border: '1.5px solid #cbd5e1',
                borderRadius: '12px',
                padding: '14px',
                minHeight: '148px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              {(snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2') && track ? (
                <>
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
                          : isSv ? `Spela Intro (${track.part1File || 'Intro'})` : 'Play Intro'
                        : playingPart === 2
                          ? isSv ? 'Spelar Refräng...' : 'Playing Chorus...'
                          : isSv ? `Spela Refräng (${track.part2File || 'Refräng'})` : 'Play Chorus'}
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

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: '20px' }}>
                    <div style={{ flex: 1, height: '6px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                      <div style={{ width: `${audioProgressPct}%`, height: '100%', background: '#7c3aed', transition: 'width 0.2s linear' }} />
                    </div>
                    <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.74rem', fontWeight: 700, color: '#64748b', minWidth: '72px', textAlign: 'right' }}>
                      {formatAudioTime(audioCurrentSec)} / {formatAudioTime(audioDurationSec)}
                    </span>
                  </div>
                </>
              ) : snapshot.phase === 'music_grading' ? (
                <>
                  <div style={{ fontSize: '0.74rem', fontWeight: 900, color: '#5b21b6', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {isSv ? 'Rättning · Ljudkontroll' : 'Grading · Audio Replay'}
                  </div>
                  <div style={{ fontSize: '0.84rem', color: '#475569' }}>
                    {isSv
                      ? 'Granska och justera svaren nedan, klicka sedan Godkänn & Visa Facit.'
                      : 'Review and adjust answers below, then approve to reveal.'}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    {track && (
                      <>
                        <button
                          type="button"
                          onClick={() => (playingPart === 1 ? stopClip() : playClip(1))}
                          style={{
                            padding: '7px 12px',
                            borderRadius: '8px',
                            border: '1px solid #cbd5e1',
                            background: playingPart === 1 ? '#7c3aed' : '#fff',
                            color: playingPart === 1 ? '#fff' : '#334155',
                            fontWeight: 700,
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                          }}
                        >
                          {playingPart === 1 ? <Square size={12} /> : <Play size={12} />}
                          Intro
                        </button>
                        <button
                          type="button"
                          onClick={() => (playingPart === 2 ? stopClip() : playClip(2))}
                          style={{
                            padding: '7px 12px',
                            borderRadius: '8px',
                            border: '1px solid #cbd5e1',
                            background: playingPart === 2 ? '#7c3aed' : '#fff',
                            color: playingPart === 2 ? '#fff' : '#334155',
                            fontWeight: 700,
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                          }}
                        >
                          {playingPart === 2 ? <Square size={12} /> : <Play size={12} />}
                          {isSv ? 'Refräng' : 'Chorus'}
                        </button>
                      </>
                    )}
                  </div>
                </>
              ) : snapshot.phase === 'reveal' ? (
                <>
                  <div style={{ fontSize: '0.74rem', fontWeight: 900, color: '#a16207', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {isSv ? 'Facit visas' : 'Reveal Shown'}
                  </div>
                  <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#334155' }}>
                    {isSv
                      ? 'Facit, artistporträtt och lagens poäng visas på storskärmen.'
                      : 'Answer, portrait, and team scores are shown on the big screen.'}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    {(() => {
                      const spotifyUrl = resolveSpotifyTrackUrl(track);
                      if (!spotifyUrl) return null;
                      return (
                        <a
                          href={spotifyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '5px 11px',
                            borderRadius: '999px',
                            background: '#1db954',
                            color: '#ffffff',
                            textDecoration: 'none',
                            fontWeight: 800,
                            fontSize: '0.76rem',
                          }}
                        >
                          <ExternalLink size={12} />
                          <span>{isSv ? 'Lyssna på Spotify' : 'Listen on Spotify'}</span>
                        </a>
                      );
                    })()}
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
                          fontSize: '0.78rem',
                          textDecoration: 'underline',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: 0,
                        }}
                      >
                        <SkipForward size={13} />
                        {isSv ? 'Hoppa direkt till nästa låt' : 'Skip to next track'}
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div style={{ fontSize: '0.74rem', fontWeight: 900, color: '#15803d', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {snapshot.phase === 'finished'
                      ? isSv ? 'Slutresultat' : 'Final Results'
                      : isSv ? 'Ställning' : 'Standings'}
                  </div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#334155' }}>
                    {snapshot.phase === 'finished'
                      ? isSv
                        ? 'Slutresultatet visas på storskärmen.'
                        : 'Final standings are shown on the big screen.'
                      : isSv
                        ? `Totalställningen visas på storskärmen. Redo för låt ${trackIdx + 2} av ${total}?`
                        : `Standings shown. Ready for track ${trackIdx + 2} of ${total}?`}
                  </div>
                  <div style={{ minHeight: '20px' }} />
                </>
              )}
            </div>

            {/* HÖGER KORT: Fast primärknapp på samma plats + Tillbaka */}
            <div
              className={
                (snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2') && isCountdownUrgent
                  ? 'music-countdown-urgent'
                  : undefined
              }
              style={{
                background:
                  (snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2') && isCountdownActive
                    ? isCountdownUrgent
                      ? '#fef2f2'
                      : '#fffbeb'
                    : snapshot.phase === 'music_part1'
                      ? '#eff6ff'
                      : snapshot.phase === 'music_part2'
                        ? '#fef2f2'
                        : snapshot.phase === 'reveal'
                          ? '#fefce8'
                          : '#f0fdf4',
                border: `1.5px solid ${
                  (snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2') && isCountdownActive
                    ? isCountdownUrgent
                      ? '#ef4444'
                      : '#f59e0b'
                    : snapshot.phase === 'music_part1'
                      ? '#93c5fd'
                      : snapshot.phase === 'music_part2'
                        ? '#fca5a5'
                        : snapshot.phase === 'reveal'
                          ? '#fde047'
                          : '#86efac'
                }`,
                borderRadius: '12px',
                padding: '14px',
                minHeight: '148px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <div
                    style={{
                      fontSize: '0.74rem',
                      fontWeight: 900,
                      color:
                        (snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2') && isCountdownActive
                          ? isCountdownUrgent
                            ? '#b91c1c'
                            : '#b45309'
                          : snapshot.phase === 'music_part1'
                            ? '#1d4ed8'
                            : snapshot.phase === 'music_part2'
                              ? '#b91c1c'
                              : snapshot.phase === 'reveal'
                                ? '#a16207'
                                : '#15803d',
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                    }}
                  >
                    {snapshot.phase === 'music_part1'
                      ? isCountdownActive
                        ? isSv ? '⏱ Nedräkning · Intro avslutas' : '⏱ Countdown · Ending intro'
                        : isSv ? 'Steg 2 · När introt är klart' : 'Step 2 · After intro'
                      : snapshot.phase === 'music_part2'
                        ? isCountdownActive
                          ? isSv ? '⏱ Nedräkning · Låser svar' : '⏱ Countdown · Locking answers'
                          : isSv ? 'Steg 2 · När alla skrivit klart' : 'Step 2 · When done writing'
                        : snapshot.phase === 'music_grading'
                          ? isSv ? 'Steg 3 · Visa facit' : 'Step 3 · Reveal'
                          : snapshot.phase === 'reveal'
                            ? isSv ? 'Steg 4 · Nästa steg' : 'Step 4 · Next step'
                            : isSv ? 'Steg 5 · Nästa låt' : 'Step 5 · Next track'}
                  </div>

                  {prevStepTarget && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => onAction({ action: 'set_music_phase', phase: prevStepTarget })}
                      style={{
                        padding: '3px 9px',
                        borderRadius: '7px',
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        color: '#475569',
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        cursor: actionBusy ? 'not-allowed' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <ArrowLeft size={12} />
                      {isSv ? 'Tillbaka' : 'Back'}
                    </button>
                  )}
                </div>

                <div style={{ fontSize: '0.82rem', color: '#334155', marginTop: '4px' }}>
                  {snapshot.phase === 'music_part1'
                    ? isCountdownActive
                      ? isSv
                        ? 'Intro låses automatiskt → Refräng när tiden når 0:00.'
                        : 'Intro locks automatically → Chorus at 0:00.'
                      : isSv
                        ? `${MUSIC_COUNTDOWN_SECONDS} s nedräkning startar automatiskt när introt spelats klart (eller starta manuellt).`
                        : `${MUSIC_COUNTDOWN_SECONDS}s countdown starts automatically when intro ends (or start manually).`
                    : snapshot.phase === 'music_part2'
                      ? isCountdownActive
                        ? isSv
                          ? 'Alla svar låses automatiskt → Rättning när tiden når 0:00.'
                          : 'All answers lock automatically → Grading at 0:00.'
                        : chorusAudioEnded
                          ? isSv
                            ? 'Refrängen har spelats klart! Starta nedräkningen när du vill runda av.'
                            : 'Chorus finished playing! Start the countdown when ready to wrap up.'
                          : isSv
                            ? `Ge lagen tid och starta ${MUSIC_COUNTDOWN_SECONDS} s nedräkning när du vill avsluta.`
                            : `Give teams time and start the ${MUSIC_COUNTDOWN_SECONDS}s countdown when ready.`
                      : snapshot.phase === 'music_grading'
                        ? isSv
                          ? 'Visar rätt svar, porträtt och rundpoäng på storskärmen.'
                          : 'Shows correct answer, portrait, and round points.'
                        : snapshot.phase === 'reveal'
                          ? trackIdx + 1 >= total
                            ? isSv ? 'Gå vidare till slutresultatet för hela quizet.' : 'Proceed to final quiz standings.'
                            : isSv ? 'Visar totalställningen efter denna låt.' : 'Shows overall standings after this track.'
                          : snapshot.phase === 'leaderboard'
                            ? isSv ? `Öppnar låt ${trackIdx + 2} (spelar inte upp ljud automatiskt).` : `Opens track ${trackIdx + 2} (does not auto-play).`
                            : isSv ? 'Quizet är avslutat. Du kan gå tillbaka till Facit vid behov.' : 'Quiz finished. You can step back to Reveal if needed.'}
                </div>
              </div>

              {snapshot.phase === 'music_part1' &&
                (isCountdownActive ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span
                        style={{
                          fontFamily: 'ui-monospace, monospace',
                          fontVariantNumeric: 'tabular-nums',
                          fontSize: '1.7rem',
                          fontWeight: 900,
                          color: isCountdownUrgent ? '#b91c1c' : '#b45309',
                          lineHeight: 1,
                        }}
                      >
                        {formatAudioTime(remainingSeconds)}
                      </span>
                      <div style={{ flex: 1, height: '8px', background: 'rgba(15,23,42,0.1)', borderRadius: '999px', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${countdownProgressPct}%`,
                            height: '100%',
                            background: isCountdownUrgent ? '#dc2626' : '#f59e0b',
                            transition: 'width 0.15s linear',
                          }}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => onAction({ action: 'add_time', seconds: 10 })}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: '1px solid #d97706',
                          background: '#ffffff',
                          color: '#b45309',
                          fontWeight: 800,
                          fontSize: '0.8rem',
                          cursor: actionBusy ? 'not-allowed' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <Plus size={13} />
                        <span>10 s</span>
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => onAction({ action: 'cancel_music_countdown' })}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: '1px solid #cbd5e1',
                          background: '#ffffff',
                          color: '#475569',
                          fontWeight: 800,
                          fontSize: '0.8rem',
                          cursor: actionBusy ? 'not-allowed' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <X size={13} />
                        <span>{isSv ? 'Avbryt' : 'Cancel'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => onAction({ action: 'start_music_part2' })}
                        style={{
                          flex: 1,
                          minWidth: '110px',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          border: 'none',
                          background: '#2563eb',
                          color: '#fff',
                          fontWeight: 900,
                          fontSize: '0.82rem',
                          cursor: actionBusy ? 'not-allowed' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '5px',
                        }}
                      >
                        <span>{isSv ? 'Lås nu' : 'Lock now'}</span>
                        <ArrowRight size={14} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <button
                      type="button"
                      disabled={actionBusy || forwardGuardActive}
                      onClick={() =>
                        onAction({ action: 'start_music_countdown', seconds: MUSIC_COUNTDOWN_SECONDS })
                      }
                      style={{
                        width: '100%',
                        padding: '12px 16px',
                        borderRadius: '10px',
                        border: 'none',
                        background: '#2563eb',
                        color: '#fff',
                        fontWeight: 900,
                        fontSize: '0.94rem',
                        cursor: actionBusy || forwardGuardActive ? 'not-allowed' : 'pointer',
                        opacity: forwardGuardActive ? 0.65 : 1,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '7px',
                      }}
                    >
                      <Clock size={16} />
                      <span>
                        {isSv
                          ? `Starta ${MUSIC_COUNTDOWN_SECONDS} s nedräkning → Refräng`
                          : `Start ${MUSIC_COUNTDOWN_SECONDS}s countdown → Chorus`}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy || forwardGuardActive}
                      onClick={() => onAction({ action: 'start_music_part2' })}
                      style={{
                        alignSelf: 'center',
                        border: 'none',
                        background: 'transparent',
                        color: '#1d4ed8',
                        fontWeight: 700,
                        fontSize: '0.76rem',
                        textDecoration: 'underline',
                        cursor: actionBusy || forwardGuardActive ? 'not-allowed' : 'pointer',
                        padding: '2px 6px',
                      }}
                    >
                      {isSv ? 'Lås Intro direkt (utan nedräkning)' : 'Lock Intro now (skip countdown)'}
                    </button>
                  </div>
                ))}

              {snapshot.phase === 'music_part2' &&
                (isCountdownActive ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span
                        style={{
                          fontFamily: 'ui-monospace, monospace',
                          fontVariantNumeric: 'tabular-nums',
                          fontSize: '1.7rem',
                          fontWeight: 900,
                          color: isCountdownUrgent ? '#b91c1c' : '#b45309',
                          lineHeight: 1,
                        }}
                      >
                        {formatAudioTime(remainingSeconds)}
                      </span>
                      <div style={{ flex: 1, height: '8px', background: 'rgba(15,23,42,0.1)', borderRadius: '999px', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${countdownProgressPct}%`,
                            height: '100%',
                            background: isCountdownUrgent ? '#dc2626' : '#f59e0b',
                            transition: 'width 0.15s linear',
                          }}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => onAction({ action: 'add_time', seconds: 10 })}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: '1px solid #d97706',
                          background: '#ffffff',
                          color: '#b45309',
                          fontWeight: 800,
                          fontSize: '0.8rem',
                          cursor: actionBusy ? 'not-allowed' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <Plus size={13} />
                        <span>10 s</span>
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => onAction({ action: 'cancel_music_countdown' })}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: '1px solid #cbd5e1',
                          background: '#ffffff',
                          color: '#475569',
                          fontWeight: 800,
                          fontSize: '0.8rem',
                          cursor: actionBusy ? 'not-allowed' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <X size={13} />
                        <span>{isSv ? 'Avbryt' : 'Cancel'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => onAction({ action: 'lock_music_round' })}
                        style={{
                          flex: 1,
                          minWidth: '110px',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          border: 'none',
                          background: '#dc2626',
                          color: '#fff',
                          fontWeight: 900,
                          fontSize: '0.82rem',
                          cursor: actionBusy ? 'not-allowed' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '5px',
                        }}
                      >
                        <Lock size={13} />
                        <span>{isSv ? 'Lås nu' : 'Lock now'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <button
                      type="button"
                      disabled={actionBusy || forwardGuardActive}
                      onClick={() =>
                        onAction({ action: 'start_music_countdown', seconds: MUSIC_COUNTDOWN_SECONDS })
                      }
                      style={{
                        width: '100%',
                        padding: '12px 16px',
                        borderRadius: '10px',
                        border: 'none',
                        background: '#dc2626',
                        color: '#fff',
                        fontWeight: 900,
                        fontSize: '0.94rem',
                        cursor: actionBusy || forwardGuardActive ? 'not-allowed' : 'pointer',
                        opacity: forwardGuardActive ? 0.65 : 1,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '7px',
                      }}
                    >
                      <Clock size={16} />
                      <span>
                        {isSv
                          ? `Starta ${MUSIC_COUNTDOWN_SECONDS} s nedräkning → Lås svar`
                          : `Start ${MUSIC_COUNTDOWN_SECONDS}s countdown → Lock`}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy || forwardGuardActive}
                      onClick={() => onAction({ action: 'lock_music_round' })}
                      style={{
                        alignSelf: 'center',
                        border: 'none',
                        background: 'transparent',
                        color: '#b91c1c',
                        fontWeight: 700,
                        fontSize: '0.76rem',
                        textDecoration: 'underline',
                        cursor: actionBusy || forwardGuardActive ? 'not-allowed' : 'pointer',
                        padding: '2px 6px',
                      }}
                    >
                      {isSv ? 'Lås alla svar direkt (utan nedräkning)' : 'Lock all answers now (skip countdown)'}
                    </button>
                  </div>
                ))}

              {snapshot.phase === 'music_grading' && (
                <button
                  type="button"
                  disabled={actionBusy || forwardGuardActive}
                  onClick={() => onAction({ action: 'reveal_music_round' })}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#16a34a',
                    color: '#fff',
                    fontWeight: 900,
                    fontSize: '0.94rem',
                    cursor: actionBusy || forwardGuardActive ? 'not-allowed' : 'pointer',
                    opacity: forwardGuardActive ? 0.65 : 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '7px',
                  }}
                >
                  <Check size={16} />
                  <span>{isSv ? 'Godkänn & Visa Facit →' : 'Approve & Reveal →'}</span>
                </button>
              )}

              {snapshot.phase === 'reveal' && (
                <button
                  type="button"
                  disabled={actionBusy || forwardGuardActive}
                  onClick={() => onAction({ action: 'show_leaderboard' })}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #c59b27, #9a7618)',
                    color: '#fff',
                    fontWeight: 900,
                    fontSize: '0.94rem',
                    cursor: actionBusy || forwardGuardActive ? 'not-allowed' : 'pointer',
                    opacity: forwardGuardActive ? 0.65 : 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '7px',
                  }}
                >
                  <Trophy size={16} />
                  <span>
                    {isLastMusicItem
                      ? isSv ? 'Visa Slutresultat →' : 'Show Final Results →'
                      : isSv ? 'Visa Ställning →' : 'Show Standings →'}
                  </span>
                </button>
              )}

              {snapshot.phase === 'leaderboard' && (
                <button
                  type="button"
                  disabled={actionBusy || forwardGuardActive}
                  onClick={() => onAction({ action: 'next_round' })}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#16a34a',
                    color: '#fff',
                    fontWeight: 900,
                    fontSize: '0.94rem',
                    cursor: actionBusy || forwardGuardActive ? 'not-allowed' : 'pointer',
                    opacity: forwardGuardActive ? 0.65 : 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '7px',
                  }}
                >
                  <span>
                    {isUnified
                      ? isSv ? 'Nästa punkt i batteriet' : 'Next item'
                      : isSv ? `Gå till Låt ${trackIdx + 2}` : `Go to Track ${trackIdx + 2}`}
                  </span>
                  <ArrowRight size={16} />
                </button>
              )}
            </div>
          </div>

          {(snapshot.phase === 'music_part1' ||
            snapshot.phase === 'music_part2' ||
            snapshot.phase === 'music_grading' ||
            ((snapshot.phase === 'reveal' || snapshot.phase === 'leaderboard') && trackIdx + 1 < total)) && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              {(snapshot.phase === 'music_part1' ||
                snapshot.phase === 'music_part2' ||
                snapshot.phase === 'music_grading') &&
                (confirmSkipTrack ? (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 10px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#991b1b' }}>
                      {isSv
                        ? `Hoppa över "${track?.title ?? 'denna låt'}" och gå vidare?`
                        : `Skip "${track?.title ?? 'this track'}" and move on?`}
                    </span>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => {
                        setConfirmSkipTrack(false);
                        void onAction({ action: 'skip_music_track' });
                      }}
                      style={{ border: 'none', background: '#dc2626', color: '#fff', borderRadius: '6px', padding: '4px 10px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer' }}
                    >
                      {isSv ? 'Ja, hoppa över' : 'Yes, skip'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmSkipTrack(false)}
                      style={{ border: '1px solid #cbd5e1', background: '#fff', color: '#475569', borderRadius: '6px', padding: '4px 9px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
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
                      border: '1px solid #cbd5e1',
                      background: '#f8fafc',
                      color: '#475569',
                      borderRadius: '8px',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      padding: '5px 11px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}
                  >
                    <SkipForward size={13} />
                    {isSv ? 'Hoppa över denna låt' : 'Skip this track'}
                  </button>
                ))}

              {(snapshot.phase === 'reveal' || snapshot.phase === 'leaderboard' || trackIdx > 0) &&
                trackIdx + 1 < total &&
                (confirmFinishEarly ? (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 10px', borderRadius: '8px', background: '#fffbeb', border: '1px solid #fde68a', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#92400e' }}>
                      {isSv ? 'Avsluta efter spelade låtar och visa slutresultat?' : 'End quiz now and show final results?'}
                    </span>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => {
                        setConfirmFinishEarly(false);
                        void onAction({ action: 'finish_music_quiz' });
                      }}
                      style={{ border: 'none', background: '#b45309', color: '#fff', borderRadius: '6px', padding: '4px 10px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer' }}
                    >
                      {isSv ? 'Ja, visa slutresultat' : 'Yes, finish now'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmFinishEarly(false)}
                      style={{ border: '1px solid #cbd5e1', background: '#fff', color: '#475569', borderRadius: '6px', padding: '4px 9px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {isSv ? 'Avbryt' : 'Cancel'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setConfirmFinishEarly(true)}
                    style={{
                      border: '1px solid #fde68a',
                      background: '#fffbeb',
                      color: '#92400e',
                      borderRadius: '8px',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      padding: '5px 11px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      marginLeft: 'auto',
                    }}
                  >
                    <Flag size={13} />
                    {isSv ? 'Avsluta quiz nu (Slutresultat)' : 'End quiz early (Final Results)'}
                  </button>
                ))}
            </div>
          )}

          {snapshot.musicHostTracks && snapshot.musicHostTracks.length > 0 && snapshot.phase !== 'finished' && (() => {
            const queueTracks = snapshot.musicHostTracks.filter((tr) => tr.index > trackIdx);
            return (
              <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
                <button
                  type="button"
                  onClick={() => setShowTrackQueue((v) => !v)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#475569',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    padding: '2px 0',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <ListMusic size={14} style={{ color: '#7c3aed' }} />
                  <span>
                    {isSv
                      ? `Kommande låtar (${queueTracks.length} kvar i kön)`
                      : `Upcoming tracks (${queueTracks.length} remaining)`}
                  </span>
                  {showTrackQueue ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>

                {showTrackQueue && (
                  <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '220px', overflowY: 'auto' }}>
                    {queueTracks.length === 0 ? (
                      <div style={{ fontSize: '0.78rem', color: '#94a3b8', fontStyle: 'italic' }}>
                        {isSv ? 'Inga fler låtar i kön efter denna.' : 'No more tracks in queue after this one.'}
                      </div>
                    ) : (
                      queueTracks.map((tr) => {
                        const isTestTrack = Boolean(tr.isTest);
                        return (
                        <div
                          key={tr.id + tr.index}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            padding: '6px 10px',
                            borderRadius: '9px',
                            background: isTestTrack ? '#fffbeb' : '#f8fafc',
                            border: `1px solid ${isTestTrack ? '#f59e0b' : '#e2e8f0'}`,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <span style={{ fontSize: '0.74rem', fontWeight: 800, color: isTestTrack ? '#b45309' : '#7c3aed', width: '24px', flexShrink: 0 }}>
                              {isTestTrack ? '🧪' : `#${tr.index + 1}`}
                            </span>
                            {tr.imageUrl && (
                              <img
                                src={tr.imageUrl}
                                alt={tr.artist ?? ''}
                                style={{
                                  width: '26px',
                                  height: '26px',
                                  borderRadius: '50%',
                                  objectFit: 'cover',
                                  objectPosition: 'center 20%',
                                  flexShrink: 0,
                                }}
                              />
                            )}
                            <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {tr.title} <span style={{ color: '#64748b', fontWeight: 600 }}>— {tr.artist}</span>
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void onAction({ action: 'toggle_test_round', trackIndex: tr.index })}
                              title={isSv ? 'Växla testlåt (0 p)' : 'Toggle test track (0 pts)'}
                              style={{
                                padding: '3px 7px',
                                borderRadius: '6px',
                                border: `1px solid ${isTestTrack ? '#f59e0b' : '#cbd5e1'}`,
                                background: isTestTrack ? '#fef3c7' : '#fff',
                                color: isTestTrack ? '#92400e' : '#64748b',
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                cursor: actionBusy ? 'not-allowed' : 'pointer',
                                flexShrink: 0,
                              }}
                            >
                              🧪
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void onAction({ action: 'skip_music_track', trackIndex: tr.index })}
                              style={{
                                padding: '3px 9px',
                                borderRadius: '6px',
                                border: '1px solid #fca5a5',
                                background: '#fef2f2',
                                color: '#b91c1c',
                                fontSize: '0.74rem',
                                fontWeight: 800,
                                cursor: actionBusy ? 'not-allowed' : 'pointer',
                                flexShrink: 0,
                              }}
                            >
                              {isSv ? 'Hoppa över' : 'Skip'}
                            </button>
                          </div>
                        </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })()}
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
                  ? `Live-rättning · ${boardData.answeredCount}/${boardData.rows.length} lag svarat (Artist: ${boardData.artistRightCount} rätt · Låttitel: ${boardData.titleRightCount} rätt)`
                  : `Live Grading · ${boardData.answeredCount}/${boardData.rows.length} answered (Artist: ${boardData.artistRightCount} · Title: ${boardData.titleRightCount})`}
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
                {isSv ? 'Grupperad' : 'Grouped'}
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
              <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                {isSv
                  ? 'Sorterad för snabb rättning: Fel överst → Nära match → Exakt träff'
                  : 'Sorted for quick review: Wrong first → Close match → Exact match'}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '12px' }}>
                {/* Vänster: Artister */}
                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#334155', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <span>🎤 Artist</span>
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
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', minWidth: 0, flex: 1 }}>
                          <span
                            style={{
                              padding: '2px 7px',
                              borderRadius: '6px',
                              fontSize: '0.72rem',
                              fontWeight: 900,
                              background: g.approved ? '#16a34a' : '#dc2626',
                              color: '#fff',
                              flexShrink: 0,
                              marginTop: '2px',
                            }}
                          >
                            {g.approved ? '✓' : '✗'}
                          </span>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              <span>{g.displayText}</span>
                              {g.isFuzzy && (
                                <span
                                  title={isSv ? 'Godkänd som nära matchning mot facit — klicka för att ändra' : 'Approved as close match — click to toggle'}
                                  style={{ fontSize: '0.7rem', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' }}
                                >
                                  ≈ {isSv ? 'Nära' : 'Close'}
                                </span>
                              )}
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '4px' }}>
                              {g.teams.map((t) => (
                                <span
                                  key={t.name}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '2px 7px',
                                    borderRadius: '6px',
                                    background: '#ffffff',
                                    border: '1px solid #e2e8f0',
                                    fontSize: '0.76rem',
                                    fontWeight: 800,
                                    color: '#0f172a',
                                  }}
                                >
                                  <span style={{ width: '7px', height: '7px', borderRadius: '999px', background: t.color, flexShrink: 0 }} />
                                  <span>{t.name}</span>
                                  <span style={{ color: '#64748b', fontWeight: 600 }}>({t.part})</span>
                                  {t.speedRank && t.speedBonus > 0 && (
                                    <span style={{ color: t.speedRank === 1 ? '#b45309' : '#0369a1', fontWeight: 900 }}>
                                      #{t.speedRank} ⚡+{t.speedBonus}
                                    </span>
                                  )}
                                  {t.speedLost && (
                                    <span style={{ color: '#b45309', fontWeight: 800 }}>⚡0</span>
                                  )}
                                </span>
                              ))}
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
                    <span>🎵 {isSv ? 'Låttitel' : 'Song Title'}</span>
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
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', minWidth: 0, flex: 1 }}>
                          <span
                            style={{
                              padding: '2px 7px',
                              borderRadius: '6px',
                              fontSize: '0.72rem',
                              fontWeight: 900,
                              background: g.approved ? '#16a34a' : '#dc2626',
                              color: '#fff',
                              flexShrink: 0,
                              marginTop: '2px',
                            }}
                          >
                            {g.approved ? '✓' : '✗'}
                          </span>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              <span>{g.displayText}</span>
                              {g.isFuzzy && (
                                <span
                                  title={isSv ? 'Godkänd som nära matchning mot facit — klicka för att ändra' : 'Approved as close match — click to toggle'}
                                  style={{ fontSize: '0.7rem', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' }}
                                >
                                  ≈ {isSv ? 'Nära' : 'Close'}
                                </span>
                              )}
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '4px' }}>
                              {g.teams.map((t) => (
                                <span
                                  key={t.name}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '2px 7px',
                                    borderRadius: '6px',
                                    background: '#ffffff',
                                    border: '1px solid #e2e8f0',
                                    fontSize: '0.76rem',
                                    fontWeight: 800,
                                    color: '#0f172a',
                                  }}
                                >
                                  <span style={{ width: '7px', height: '7px', borderRadius: '999px', background: t.color, flexShrink: 0 }} />
                                  <span>{t.name}</span>
                                  <span style={{ color: '#64748b', fontWeight: 600 }}>({t.part})</span>
                                  {t.speedRank && t.speedBonus > 0 && (
                                    <span style={{ color: t.speedRank === 1 ? '#b45309' : '#0369a1', fontWeight: 900 }}>
                                      #{t.speedRank} ⚡+{t.speedBonus}
                                    </span>
                                  )}
                                  {t.speedLost && (
                                    <span style={{ color: '#b45309', fontWeight: 800 }}>⚡0</span>
                                  )}
                                </span>
                              ))}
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
                    const aChanged = Boolean(
                      row.part1Artist && row.part2Artist && row.part1Artist !== row.part2Artist
                    );
                    const aFinal = row.part2Artist || row.part1Artist;
                    const tChanged = Boolean(
                      row.part1Title && row.part2Title && row.part1Title !== row.part2Title
                    );
                    const tFinal = row.part2Title || row.part1Title;

                    return (
                      <tr key={row.teamId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '6px 8px', fontWeight: 800, whiteSpace: 'nowrap' }}>
                          <span style={{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '999px', background: row.teamColor, marginRight: '6px' }} />
                          {row.teamName}
                        </td>
                        <td style={{ padding: '5px 8px' }}>
                          {!aFinal ? (
                            <span style={{ color: '#94a3b8' }}>—</span>
                          ) : (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => toggleTeamField(row, 'artist')}
                              title={
                                (() => {
                                  const ts = formatRelativeLockTime(
                                    row.artistGrade === 'part1' ? row.part1ArtistAt : row.part2ArtistAt ?? row.part1ArtistAt,
                                    snapshot.roundStartedAt
                                  );
                                  return ts ? `${isSv ? 'Låst vid' : 'Locked at'} ${ts}` : undefined;
                                })()
                              }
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
                                textAlign: 'left',
                              }}
                            >
                              <span style={{ fontWeight: 900, color: row.artistGrade !== 'wrong' ? '#16a34a' : '#dc2626', flexShrink: 0 }}>
                                {row.artistGrade === 'part1' ? '✓ Intro' : row.artistGrade === 'part2' ? '✓ Refräng' : '✗'}
                              </span>
                              {aChanged ? (
                                <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.2 }}>
                                  <span style={{ fontSize: '0.7rem', color: '#64748b', textDecoration: 'line-through', textDecorationColor: '#ef4444', fontWeight: 600 }}>
                                    {row.part1Artist}
                                  </span>
                                  <span style={{ fontWeight: 800, color: '#0f172a' }}>{row.part2Artist}</span>
                                </span>
                              ) : (
                                <span>{aFinal}</span>
                              )}
                              {row.artistSpeedRank && row.artistSpeedBonus > 0 && (
                                <span
                                  style={{
                                    fontSize: '0.68rem',
                                    fontWeight: 900,
                                    padding: '1px 5px',
                                    borderRadius: '999px',
                                    background: row.artistSpeedRank === 1 ? '#fef3c7' : '#e0f2fe',
                                    color: row.artistSpeedRank === 1 ? '#92400e' : '#075985',
                                  }}
                                >
                                  #{row.artistSpeedRank} ⚡+{row.artistSpeedBonus}
                                </span>
                              )}
                              {row.artistSpeedLost && (
                                <span
                                  title={isSv ? 'Snabbhetsbonus förbrukad (fel i Intro)' : 'Speed bonus lost (wrong in Intro)'}
                                  style={{ fontSize: '0.68rem', color: '#b45309', fontWeight: 800 }}
                                >
                                  ⚡0
                                </span>
                              )}
                            </button>
                          )}
                        </td>
                        <td style={{ padding: '5px 8px' }}>
                          {!tFinal ? (
                            <span style={{ color: '#94a3b8' }}>—</span>
                          ) : (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => toggleTeamField(row, 'title')}
                              title={
                                (() => {
                                  const ts = formatRelativeLockTime(
                                    row.titleGrade === 'part1' ? row.part1TitleAt : row.part2TitleAt ?? row.part1TitleAt,
                                    snapshot.roundStartedAt
                                  );
                                  return ts ? `${isSv ? 'Låst vid' : 'Locked at'} ${ts}` : undefined;
                                })()
                              }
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
                                textAlign: 'left',
                              }}
                            >
                              <span style={{ fontWeight: 900, color: row.titleGrade !== 'wrong' ? '#16a34a' : '#dc2626', flexShrink: 0 }}>
                                {row.titleGrade === 'part1' ? '✓ Intro' : row.titleGrade === 'part2' ? '✓ Refräng' : '✗'}
                              </span>
                              {tChanged ? (
                                <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.2 }}>
                                  <span style={{ fontSize: '0.7rem', color: '#64748b', textDecoration: 'line-through', textDecorationColor: '#ef4444', fontWeight: 600 }}>
                                    {row.part1Title}
                                  </span>
                                  <span style={{ fontWeight: 800, color: '#0f172a' }}>{row.part2Title}</span>
                                </span>
                              ) : (
                                <span>{tFinal}</span>
                              )}
                              {row.titleSpeedRank && row.titleSpeedBonus > 0 && (
                                <span
                                  style={{
                                    fontSize: '0.68rem',
                                    fontWeight: 900,
                                    padding: '1px 5px',
                                    borderRadius: '999px',
                                    background: row.titleSpeedRank === 1 ? '#fef3c7' : '#e0f2fe',
                                    color: row.titleSpeedRank === 1 ? '#92400e' : '#075985',
                                  }}
                                >
                                  #{row.titleSpeedRank} ⚡+{row.titleSpeedBonus}
                                </span>
                              )}
                              {row.titleSpeedLost && (
                                <span
                                  title={isSv ? 'Snabbhetsbonus förbrukad (fel i Intro)' : 'Speed bonus lost (wrong in Intro)'}
                                  style={{ fontSize: '0.68rem', color: '#b45309', fontWeight: 800 }}
                                >
                                  ⚡0
                                </span>
                              )}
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
        </div>
      )}
    </section>
  );
};
