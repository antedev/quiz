import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, ExternalLink, KeyRound, Lock, Music, Send } from 'lucide-react';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import {
  MUSIC_COUNTDOWN_SECONDS,
  MUSIC_PART1_FIELD_POINTS,
  MUSIC_PART2_FIELD_POINTS,
  formatMusicOrdinal,
  isMusicSpeedBonusLost,
  resolveSpotifyTrackUrl,
} from '../../../shared/musicQuiz.ts';
import { formatLiveActionError, sendTeamMusicAnswer } from '../../engine/liveClient.ts';
import { useLiveCountdown } from '../../hooks/useLiveRoom.ts';
import { TestQuestionBanner } from './TestQuestionBanner.tsx';

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

interface MusicTeamPanelProps {
  snapshot: LiveRoomSnapshot;
  teamToken: string;
  isSv: boolean;
  clockOffsetMs: number;
  onSnapshotUpdate: (snap: LiveRoomSnapshot) => void;
  onToggleLang: () => void;
  lang: 'sv' | 'en';
}

export const MusicTeamPanel: React.FC<MusicTeamPanelProps> = ({
  snapshot,
  teamToken,
  isSv,
  clockOffsetMs,
  onSnapshotUpdate,
  onToggleLang,
  lang,
}) => {
  const self = snapshot.selfTeam!;
  const ans = snapshot.musicSelfAnswer;
  const track = snapshot.musicCurrentTrack;
  const trackIdx = snapshot.musicTrackIndex ?? snapshot.roundIndex;
  const total = snapshot.musicTotalTracks ?? snapshot.totalRounds;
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
  const isAutoLocking = Boolean(
    isCountdownActive &&
      (snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2') &&
      snapshot.roundEndsAt !== null &&
      remainingMs <= 600
  );

  const [artistInput, setArtistInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showPin, setShowPin] = useState(false);
  const prevTrackKeyRef = useRef<string>('');
  const prevPhaseRef = useRef<string>(snapshot.phase);
  const artistInputRef = useRef(artistInput);
  artistInputRef.current = artistInput;
  const titleInputRef = useRef(titleInput);
  titleInputRef.current = titleInput;
  const submittingRef = useRef(submitting);
  submittingRef.current = submitting;
  const isDirtyRef = useRef(false);
  const autoSubmittedKeyRef = useRef<string>('');
  const trackKey = `${trackIdx}:${track?.id ?? ''}`;

  const isPart1Active = snapshot.phase === 'music_part1';
  const currentSavedArtistLive = isPart1Active
    ? (ans?.part1Artist ?? '')
    : (ans?.part2Artist || ans?.part1Artist || '');
  const currentSavedTitleLive = isPart1Active
    ? (ans?.part1Title ?? '')
    : (ans?.part2Title || ans?.part1Title || '');
  isDirtyRef.current =
    artistInput.trim() !== currentSavedArtistLive.trim() ||
    titleInput.trim() !== currentSavedTitleLive.trim();

  // Synka fält vid ny låt eller bakåt-navigering, men bevara osparad text när Del 1 -> Del 2 öppnas
  useEffect(() => {
    const isNewTrack = prevTrackKeyRef.current !== trackKey;
    const prevPhase = prevPhaseRef.current;
    prevTrackKeyRef.current = trackKey;
    prevPhaseRef.current = snapshot.phase;

    if (isNewTrack) {
      if (!ans) {
        setArtistInput('');
        setTitleInput('');
      } else if (snapshot.phase === 'music_part1') {
        setArtistInput(ans.part1Artist || '');
        setTitleInput(ans.part1Title || '');
      } else if (snapshot.phase === 'music_part2') {
        setArtistInput(ans.part2Artist || ans.part1Artist || '');
        setTitleInput(ans.part2Title || ans.part1Title || '');
      }
      setSavedAt(null);
      setSubmitError(null);
      autoSubmittedKeyRef.current = '';
      return;
    }

    if (snapshot.phase === 'music_part1' && prevPhase !== 'music_part1') {
      setArtistInput(ans?.part1Artist || '');
      setTitleInput(ans?.part1Title || '');
      setSubmitError(null);
      return;
    }

    if (snapshot.phase === 'music_part2') {
      if (prevPhase === 'music_part1') {
        setArtistInput((prev) => (prev.trim() ? prev : ans?.part2Artist || ans?.part1Artist || ''));
        setTitleInput((prev) => (prev.trim() ? prev : ans?.part2Title || ans?.part1Title || ''));
      } else if (prevPhase !== 'music_part2') {
        setArtistInput(ans?.part2Artist || ans?.part1Artist || '');
        setTitleInput(ans?.part2Title || ans?.part1Title || '');
      }
      setSubmitError(null);
    }
  }, [trackKey, snapshot.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const submitAnswer = async (artistVal: string, titleVal: string, isAuto = false) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const updated = await sendTeamMusicAnswer(
        snapshot.code,
        teamToken,
        artistVal,
        titleVal
      );
      onSnapshotUpdate(updated);
      setSavedAt(Date.now());
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!(isAuto && msg === 'Music answers are currently locked')) {
        setSubmitError(formatLiveActionError(err, isSv));
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (snapshot.roundEndsAt === null) {
      autoSubmittedKeyRef.current = '';
    }
  }, [snapshot.roundEndsAt, snapshot.phase]);

  // Skicka automatiskt in osparad text precis innan nedräkningen når 0
  useEffect(() => {
    if (!isAutoLocking || snapshot.roundEndsAt === null) return;
    const key = `${snapshot.phase}:${snapshot.roundEndsAt}`;
    if (autoSubmittedKeyRef.current === key) return;
    autoSubmittedKeyRef.current = key;
    if (isDirtyRef.current && !submittingRef.current) {
      void submitAnswer(artistInputRef.current, titleInputRef.current, true);
    }
  }, [isAutoLocking, snapshot.phase, snapshot.roundEndsAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitAnswer(artistInput, titleInput, false);
  };

  const topBar = (
    <>
    <header
      style={{
        background: '#0f172a',
        color: '#fff',
        padding: '10px 14px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '10px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
        <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: self.color, flexShrink: 0 }} />
        <span style={{ fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {self.name}
        </span>
        <button
          type="button"
          onClick={() => setShowPin((v) => !v)}
          style={{
            padding: '2px 7px',
            borderRadius: '6px',
            border: '1px solid rgba(255,255,255,0.2)',
            background: 'rgba(255,255,255,0.08)',
            color: '#cbd5e1',
            fontSize: '0.7rem',
            fontFamily: 'monospace',
            fontWeight: 800,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '3px',
            flexShrink: 0,
            cursor: 'pointer',
          }}
        >
          <KeyRound size={11} />
          {showPin ? self.pin : 'PIN'}
        </button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
        <span style={{ fontWeight: 900, color: '#fbbf24' }}>{self.totalScore} p</span>
        <button
          type="button"
          onClick={onToggleLang}
          style={{
            padding: '4px 9px',
            borderRadius: '7px',
            border: '1px solid rgba(255,255,255,0.25)',
            background: 'transparent',
            color: '#fff',
            fontWeight: 700,
            fontSize: '0.78rem',
            cursor: 'pointer',
          }}
        >
          {lang.toUpperCase()}
        </button>
      </div>
    </header>
    {snapshot.currentRoundIsTest &&
      snapshot.phase !== 'lobby' &&
      snapshot.phase !== 'leaderboard' &&
      snapshot.phase !== 'finished' && (
        <div style={{ padding: '6px 10px', background: '#0f172a', flexShrink: 0 }}>
          <TestQuestionBanner variant="mobile" isSv={isSv} />
        </div>
      )}
    </>
  );

  // LOBBY
  if (snapshot.phase === 'lobby') {
    return (
      <div style={{ minHeight: '100dvh', background: '#f5f0e6', display: 'flex', flexDirection: 'column' }}>
        {topBar}
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <div
            style={{
              maxWidth: '420px',
              width: '100%',
              background: '#fff',
              borderRadius: '18px',
              padding: '26px',
              textAlign: 'center',
              border: '2px solid #ddd6fe',
              boxShadow: '0 10px 30px rgba(0,0,0,0.06)',
            }}
          >
            <div style={{ fontSize: '2.4rem', marginBottom: '8px' }}>🎵</div>
            <h2 style={{ margin: '0 0 8px', fontSize: '1.5rem', fontWeight: 900 }}>
              {isSv ? 'Redo för Musikquiz!' : 'Ready for Music Quiz!'}
            </h2>
            <p style={{ margin: '0 0 14px', color: '#475569', fontSize: '0.94rem' }}>
              {self.totalScore > 0
                ? isSv
                  ? `${total} låtar väntar. Ni behåller era ${self.totalScore} poäng från tidigare.`
                  : `${total} tracks ahead. You keep your ${self.totalScore} points.`
                : isSv
                  ? `${total} låtar väntar. Gör er redo!`
                  : `${total} tracks ahead. Get ready!`}
            </p>
            <div
              style={{
                textAlign: 'left',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                padding: '12px 14px',
                marginBottom: '14px',
                fontSize: '0.82rem',
                lineHeight: 1.48,
                color: '#334155',
                display: 'flex',
                flexDirection: 'column',
                gap: '7px',
              }}
            >
              <div style={{ fontWeight: 900, fontSize: '0.76rem', color: '#5b21b6', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                📜 {isSv ? 'Regler' : 'Rules'}
              </div>
              <div>
                {isSv ? (
                  <>
                    Svenska låtar har översatts till <strong>engelska</strong> och fått ny AI-musik (ny genre/röst). Gissa den{' '}
                    <strong>ursprungliga svenska artisten</strong> och <strong>låttiteln</strong>!
                  </>
                ) : (
                  <>
                    Swedish songs were translated to <strong>English</strong> and re-imagined with AI (new genre/voice). Guess the{' '}
                    <strong>original Swedish artist</strong> and <strong>song title</strong>!
                  </>
                )}
              </div>
              <div>
                🎧{' '}
                {isSv ? (
                  <>
                    <strong>8 p</strong> per rätt fält i Intro (bryts före refrängen) · <strong>4 p</strong> i Refräng.
                  </>
                ) : (
                  <>
                    <strong>8 p</strong> per correct field in Intro · <strong>4 p</strong> in Chorus.
                  </>
                )}
              </div>
              <div>
                ⚡{' '}
                {isSv ? (
                  <>
                    <strong>Snabbhetsbonus</strong> per fält: <strong>+2 / +1 p</strong>
                  </>
                ) : (
                  <>
                    <strong>Speed bonus</strong> per field: <strong>+2 / +1 p</strong>
                  </>
                )}
              </div>
              <div>
                ✏️{' '}
                {isSv ? (
                  <>
                    <strong>Våga gissa i Introt!</strong> Ni kan alltid ändra i Refrängen — då nollställs bara tiden för det fältet, och fel i Introt kostar bara snabbhetsbonusen.
                  </>
                ) : (
                  <>
                    <strong>Go for it in Intro!</strong> You can always update in Chorus — editing only resets that field’s speed time, and a wrong Intro guess only forfeits that field’s speed bonus.
                  </>
                )}
              </div>
            </div>
            <div
              style={{
                padding: '10px 14px',
                borderRadius: '10px',
                background: '#f5f3ff',
                color: '#5b21b6',
                fontWeight: 700,
                fontSize: '0.88rem',
              }}
            >
              {isSv ? 'Väntar på att spelledaren startar låt 1...' : 'Waiting for host to start track 1...'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // DEL 1 ELLER DEL 2: SVARSFORMULÄR
  if (snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2') {
    const isPart1 = snapshot.phase === 'music_part1';
    const currentSavedArtist = isPart1 ? (ans?.part1Artist ?? '') : (ans?.part2Artist || ans?.part1Artist || '');
    const currentSavedTitle = isPart1 ? (ans?.part1Title ?? '') : (ans?.part2Title || ans?.part1Title || '');
    const artistDirty = artistInput.trim() !== currentSavedArtist.trim();
    const titleDirty = titleInput.trim() !== currentSavedTitle.trim();
    const isDirty = artistDirty || titleDirty;

    return (
      <div style={{ minHeight: '100dvh', background: '#f5f0e6', display: 'flex', flexDirection: 'column' }}>
        {topBar}
        <div style={{ flex: 1, padding: '18px 16px', maxWidth: '500px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {isCountdownActive && (
            <div
              key={snapshot.roundEndsAt ?? 'cd'}
              className={`music-countdown-start-flash${isCountdownUrgent ? ' music-countdown-urgent' : ''}`}
              style={{
                background: isCountdownUrgent ? '#fef2f2' : '#fffbeb',
                border: `2px solid ${isCountdownUrgent ? '#dc2626' : '#f59e0b'}`,
                borderRadius: '14px',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 900, fontSize: '0.86rem', color: isCountdownUrgent ? '#b91c1c' : '#b45309' }}>
                  <Clock size={16} />
                  <span>
                    {isPart1
                      ? isSv ? 'Introt är slut! Lås in för 8 p:' : 'Intro ended! Lock in for 8 p:'
                      : isSv ? 'Sista chansen! Svaren låses om:' : 'Last chance! Answers lock in:'}
                  </span>
                </div>
                <span
                  style={{
                    fontFamily: 'ui-monospace, monospace',
                    fontVariantNumeric: 'tabular-nums',
                    fontSize: '1.5rem',
                    fontWeight: 900,
                    color: isCountdownUrgent ? '#dc2626' : '#b45309',
                    lineHeight: 1,
                  }}
                >
                  {formatCountdown(remainingSeconds)}
                </span>
              </div>
              <div style={{ height: '7px', background: 'rgba(15,23,42,0.1)', borderRadius: '999px', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${countdownProgressPct}%`,
                    height: '100%',
                    background: isCountdownUrgent ? '#dc2626' : '#f59e0b',
                    transition: 'width 0.15s linear',
                  }}
                />
              </div>
              {isDirty && (
                <div style={{ fontSize: '0.76rem', fontWeight: 700, color: isCountdownUrgent ? '#991b1b' : '#92400e' }}>
                  {isSv
                    ? 'Osparad text skickas in automatiskt vid 0:00 — eller tryck Lås in nu för snabbhetsbonus!'
                    : 'Unsaved text auto-submits at 0:00 — or tap Lock In now for speed bonus!'}
                </div>
              )}
            </div>
          )}

          <div
            style={{
              background: isPart1 ? '#ede9fe' : '#dbeafe',
              border: `1.5px solid ${isPart1 ? '#c4b5fd' : '#93c5fd'}`,
              borderRadius: '14px',
              padding: '14px 16px',
            }}
          >
            <div style={{ fontSize: '0.78rem', fontWeight: 800, color: isPart1 ? '#6d28d9' : '#1d4ed8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              <Music size={14} style={{ verticalAlign: '-2px', marginRight: '5px' }} />
              {isPart1
                ? snapshot.currentRoundIsTest
                  ? isSv ? '🧪 Testlåt (0 p) · Intro / Vers' : '🧪 Test track (0 pts) · Intro'
                  : isSv
                    ? `Låt ${snapshot.questionNumber || trackIdx + 1}/${snapshot.totalQuestions ?? total} · Intro / Vers`
                    : `Track ${snapshot.questionNumber || trackIdx + 1}/${snapshot.totalQuestions ?? total} · Intro`
                : snapshot.currentRoundIsTest
                  ? isSv ? '🧪 Testlåt (0 p) · Refräng' : '🧪 Test track (0 pts) · Chorus'
                  : isSv
                    ? `Låt ${snapshot.questionNumber || trackIdx + 1}/${snapshot.totalQuestions ?? total} · Refräng`
                    : `Track ${snapshot.questionNumber || trackIdx + 1}/${snapshot.totalQuestions ?? total} · Chorus`}
            </div>
            <p style={{ margin: '6px 0 0', fontSize: '0.86rem', color: '#334155' }}>
              {isPart1
                ? isSv
                  ? 'Rätt i Intro ger 8 p per fält (+2/+1 p i snabbhetsbonus). Du kan alltid ändra i refrängen!'
                  : 'Correct in Intro earns 8 p per field (+2/+1 p speed bonus). You can always update in the chorus!'
                : isSv
                  ? 'Nu spelas refrängen! Behåll dina rätta svar från Intro eller fyll i / ändra nedan.'
                  : 'Chorus playing! Keep your Intro answers or update below.'}
            </p>
          </div>

          {!isPart1 && (ans?.part1Artist || ans?.part1Title) && (
            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '12px',
                padding: '10px 14px',
                fontSize: '0.84rem',
                color: '#475569',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Lock size={15} style={{ flexShrink: 0, color: '#64748b' }} />
              <div>
                <strong>{isSv ? 'Låst i Intro:' : 'Locked in Intro:'}</strong>{' '}
                {ans.part1Artist || '—'} / {ans.part1Title || '—'}
              </div>
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            style={{
              background: '#fff',
              borderRadius: '16px',
              padding: '18px',
              border: '1.5px solid #e2e8f0',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              boxShadow: '0 8px 24px rgba(0,0,0,0.05)',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                <label style={{ fontWeight: 800, fontSize: '0.88rem', color: '#0f172a' }}>
                  🎤 Artist
                </label>
                {currentSavedArtist.trim() && !artistDirty && (
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#15803d', background: '#dcfce7', padding: '1px 7px', borderRadius: '999px' }}>
                    {isSv ? '✓ Låst' : '✓ Locked'}
                  </span>
                )}
              </div>
              <input
                type="text"
                value={artistInput}
                onChange={(e) => setArtistInput(e.target.value)}
                disabled={isAutoLocking}
                placeholder={isSv ? 'Skriv artist eller band...' : 'Artist or band...'}
                maxLength={100}
                autoComplete="off"
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: '2px solid #cbd5e1',
                  fontSize: '1.05rem',
                  fontWeight: 600,
                  boxSizing: 'border-box',
                }}
              />
              {artistDirty && Boolean(currentSavedArtist.trim()) && (
                <div style={{ marginTop: '5px', fontSize: '0.76rem', fontWeight: 700, color: '#b45309' }}>
                  {isSv
                    ? 'Ändrar du svaret nollställs snabbhetstiden för Artist (Låttitel behåller sin tid).'
                    : 'Editing resets your speed timestamp for Artist (Song Title keeps its time).'}
                </div>
              )}
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                <label style={{ fontWeight: 800, fontSize: '0.88rem', color: '#0f172a' }}>
                  🎵 {isSv ? 'Låttitel' : 'Song Title'}
                </label>
                {currentSavedTitle.trim() && !titleDirty && (
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#15803d', background: '#dcfce7', padding: '1px 7px', borderRadius: '999px' }}>
                    {isSv ? '✓ Låst' : '✓ Locked'}
                  </span>
                )}
              </div>
              <input
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                disabled={isAutoLocking}
                placeholder={isSv ? 'Skriv låtens titel...' : 'Song title...'}
                maxLength={100}
                autoComplete="off"
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: '2px solid #cbd5e1',
                  fontSize: '1.05rem',
                  fontWeight: 600,
                  boxSizing: 'border-box',
                }}
              />
              {titleDirty && Boolean(currentSavedTitle.trim()) && (
                <div style={{ marginTop: '5px', fontSize: '0.76rem', fontWeight: 700, color: '#b45309' }}>
                  {isSv
                    ? 'Ändrar du svaret nollställs snabbhetstiden för Låttitel (Artist behåller sin tid).'
                    : 'Editing resets your speed timestamp for Song Title (Artist keeps its time).'}
                </div>
              )}
            </div>

            {submitError && (
              <div style={{ color: '#dc2626', fontSize: '0.85rem', fontWeight: 700 }}>{submitError}</div>
            )}

            <button
              type="submit"
              disabled={submitting || isAutoLocking}
              style={{
                padding: '14px',
                borderRadius: '12px',
                border: 'none',
                background: isAutoLocking ? '#64748b' : isDirty ? '#16a34a' : '#2563eb',
                color: '#fff',
                fontWeight: 900,
                fontSize: '1.05rem',
                cursor: submitting || isAutoLocking ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <Send size={17} />
              {isAutoLocking
                ? isSv ? 'Låser in svar...' : 'Locking answers...'
                : submitting
                  ? isSv ? 'Sparar...' : 'Saving...'
                  : isDirty
                    ? isSv ? 'Lås in svar' : 'Lock In Answer'
                    : isSv ? 'Uppdatera svar' : 'Update Answer'}
            </button>

            {(savedAt || currentSavedArtist || currentSavedTitle) && !isDirty && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  color: '#15803d',
                  fontWeight: 800,
                  fontSize: '0.86rem',
                }}
              >
                <CheckCircle2 size={16} />
                {isSv ? 'Svar sparat och tidsstämplat!' : 'Answer saved & timestamped!'}
              </div>
            )}
          </form>
        </div>
      </div>
    );
  }

  // RÄTTNING
  if (snapshot.phase === 'music_grading') {
    const finalArtist = ans?.part2Artist || ans?.part1Artist || '—';
    const finalTitle = ans?.part2Title || ans?.part1Title || '—';
    return (
      <div style={{ minHeight: '100dvh', background: '#f5f0e6', display: 'flex', flexDirection: 'column' }}>
        {topBar}
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <div
            style={{
              maxWidth: '420px',
              width: '100%',
              background: '#fff',
              borderRadius: '18px',
              padding: '24px',
              textAlign: 'center',
              border: '2px solid #e2e8f0',
            }}
          >
            <Lock size={34} style={{ color: '#64748b', marginBottom: '10px' }} />
            <h2 style={{ margin: '0 0 8px', fontWeight: 800 }}>
              {isSv ? 'Svaren är låsta!' : 'Answers Locked!'}
            </h2>
            <p style={{ margin: '0 0 16px', color: '#475569', fontSize: '0.92rem' }}>
              {isSv ? 'Spelledaren rättar era svar...' : 'Host is grading answers...'}
            </p>
            <div style={{ background: '#f8fafc', borderRadius: '12px', padding: '12px', textAlign: 'left', fontSize: '0.9rem' }}>
              <div><strong>Artist:</strong> {finalArtist}</div>
              <div style={{ marginTop: '4px' }}><strong>{isSv ? 'Titel:' : 'Title:'}</strong> {finalTitle}</div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // FACIT (REVEAL)
  const spotifyUrl = resolveSpotifyTrackUrl(track);
  return (
    <div style={{ minHeight: '100dvh', background: '#f5f0e6', display: 'flex', flexDirection: 'column' }}>
      {topBar}
      <div style={{ flex: 1, padding: '20px 16px', maxWidth: '480px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ background: '#fff', borderRadius: '16px', padding: '20px', border: '2px solid #c59b27', textAlign: 'center' }}>
          {track?.imageUrl && (
            <img
              src={track.imageUrl}
              alt={track.artist ?? ''}
              style={{
                width: '84px',
                height: '84px',
                borderRadius: '50%',
                objectFit: 'cover',
                objectPosition: 'center 20%',
                border: '2.5px solid #c59b27',
                marginBottom: '10px',
              }}
            />
          )}
          <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#a16207', textTransform: 'uppercase' }}>
            {isSv ? `FACIT · LÅT ${trackIdx + 1}/${total}` : `ANSWER · TRACK ${trackIdx + 1}/${total}`}
          </div>
          <h2 style={{ margin: '6px 0 4px', fontSize: '1.6rem', fontWeight: 900 }}>
            {track?.title ?? '—'}
          </h2>
          <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#475569' }}>{track?.artist ?? '—'}</div>
          {spotifyUrl && (
            <div style={{ marginTop: '12px' }}>
              <a
                href={spotifyUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '999px',
                  background: '#1db954',
                  color: '#ffffff',
                  textDecoration: 'none',
                  fontWeight: 800,
                  fontSize: '0.84rem',
                  boxShadow: '0 2px 8px rgba(29, 185, 84, 0.28)',
                }}
              >
                <ExternalLink size={14} />
                <span>{isSv ? 'Lyssna på Spotify' : 'Listen on Spotify'}</span>
              </a>
            </div>
          )}
        </div>

        {ans && (
          <div style={{ background: '#fff', borderRadius: '16px', padding: '18px', border: '1.5px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <span style={{ fontWeight: 800, color: '#334155' }}>{isSv ? 'Er poäng denna låt' : 'Your round score'}</span>
              <span style={{ fontWeight: 900, fontSize: '1.4rem', color: ans.totalScore > 0 ? '#16a34a' : '#64748b' }}>
                +{ans.totalScore} p
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {([
                {
                  key: 'artist',
                  icon: '🎤',
                  label: 'Artist',
                  part1: ans.part1Artist,
                  part2: ans.part2Artist,
                  grade: ans.artistGrade,
                  speedBonus: ans.artistSpeedBonus,
                  speedRank: ans.artistSpeedRank ?? null,
                },
                {
                  key: 'title',
                  icon: '🎵',
                  label: isSv ? 'Låttitel' : 'Song Title',
                  part1: ans.part1Title,
                  part2: ans.part2Title,
                  grade: ans.titleGrade,
                  speedBonus: ans.titleSpeedBonus,
                  speedRank: ans.titleSpeedRank ?? null,
                },
              ] as const).map((item) => {
                const basePts =
                  item.grade === 'part1'
                    ? MUSIC_PART1_FIELD_POINTS
                    : item.grade === 'part2'
                      ? MUSIC_PART2_FIELD_POINTS
                      : 0;
                const fieldTotal = basePts + item.speedBonus;
                const speedLost = isMusicSpeedBonusLost(item.part1, item.grade);
                const hasChanged = Boolean(item.part1 && item.part2 && item.part1 !== item.part2);
                const submittedText = item.part2 || item.part1 || '';
                const rankLabel = item.speedRank ? formatMusicOrdinal(item.speedRank, isSv) : null;

                let reason = '';
                if (item.grade === 'part1') {
                  reason = isSv
                    ? `Del 1 – Intro (${MUSIC_PART1_FIELD_POINTS} p)`
                    : `Part 1 – Intro (${MUSIC_PART1_FIELD_POINTS} p)`;
                } else if (item.grade === 'part2') {
                  reason = isSv
                    ? `Del 2 – Refräng (${MUSIC_PART2_FIELD_POINTS} p)`
                    : `Part 2 – Chorus (${MUSIC_PART2_FIELD_POINTS} p)`;
                } else {
                  reason = submittedText
                    ? isSv ? 'Fel svar (0 p)' : 'Wrong answer (0 p)'
                    : isSv ? 'Ej svarat (0 p)' : 'No answer (0 p)';
                }

                if (item.speedBonus > 0) {
                  reason += isSv
                    ? ` + ${item.speedBonus} p (${rankLabel ? `${rankLabel} rätta svar` : 'snabbhetsbonus'})`
                    : ` + ${item.speedBonus} p (${rankLabel ? `${rankLabel} fastest` : 'speed bonus'})`;
                } else if (speedLost) {
                  reason += isSv
                    ? ' · Ingen snabbhetsbonus (fel i Intro)'
                    : ' · No speed bonus (wrong in Intro)';
                }

                return (
                  <div
                    key={item.key}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '11px',
                      background: '#f8fafc',
                      border: `1px solid ${fieldTotal > 0 ? '#bbf7d0' : '#e2e8f0'}`,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: hasChanged ? 'flex-start' : 'baseline', gap: '8px' }}>
                      <div style={{ fontSize: '0.9rem', color: '#0f172a', minWidth: 0, flex: 1 }}>
                        <span style={{ fontWeight: 800 }}>
                          {item.icon} {item.label}:{' '}
                        </span>
                        {hasChanged ? (
                          <div style={{ marginTop: '3px', display: 'flex', flexDirection: 'column', gap: '1px' }}>
                            <div
                              style={{
                                fontSize: '0.82rem',
                                color: '#94a3b8',
                                textDecoration: 'line-through',
                                textDecorationColor: '#ef4444',
                                wordBreak: 'break-word',
                              }}
                            >
                              {item.part1}
                            </div>
                            <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0f172a', wordBreak: 'break-word' }}>
                              {item.part2}
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontWeight: 700, color: submittedText ? '#0f172a' : '#94a3b8', wordBreak: 'break-word' }}>
                            {submittedText || (isSv ? 'Ej svarat' : 'No answer')}
                          </span>
                        )}
                      </div>
                      <span
                        style={{
                          fontWeight: 900,
                          fontSize: '0.95rem',
                          color: fieldTotal > 0 ? '#16a34a' : '#64748b',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {fieldTotal} p
                      </span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '3px', fontWeight: 600 }}>
                      {reason}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
