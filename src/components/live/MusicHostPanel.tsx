import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Music,
  Play,
  SkipForward,
  Square,
  Trophy,
  Upload,
} from 'lucide-react';
import type { HostActionRequest, LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import {
  resolveMusicAudioUrl,
  type MusicFieldGrade,
} from '../../../shared/musicQuiz.ts';

interface MusicHostPanelProps {
  snapshot: LiveRoomSnapshot;
  isSv: boolean;
  actionBusy: boolean;
  onAction: (action: HostActionRequest) => Promise<void>;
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

  // Lokal MP3-override om fil saknas på servern (t.ex. 7A/7B eller offline-backup)
  const [localAudioUrls, setLocalAudioUrls] = useState<Record<string, string>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingPart, setPlayingPart] = useState<1 | 2 | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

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
    setAudioError(null);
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
      audioRef.current = new Audio();
      audioRef.current.onended = () => setPlayingPart(null);
      audioRef.current.onerror = () => {
        setPlayingPart(null);
        setAudioError(
          isSv
            ? `Kunde inte ladda ${part === 1 ? track?.part1File : track?.part2File}. Använd VLC eller välj lokal MP3 nedan.`
            : `Could not load ${part === 1 ? track?.part1File : track?.part2File}. Use VLC or pick a local MP3 below.`
        );
      };
    }
    try {
      audioRef.current.pause();
      audioRef.current.src = src;
      audioRef.current.currentTime = 0;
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
  };

  const phaseLabel =
    snapshot.phase === 'lobby'
      ? isSv ? 'LOBBY · MUSIKQUIZ' : 'LOBBY · MUSIC QUIZ'
      : snapshot.phase === 'music_part1'
      ? isSv ? `LÅT ${trackIdx + 1}/${total} · DEL 1 (INTRO/VERS)` : `TRACK ${trackIdx + 1}/${total} · PART 1`
      : snapshot.phase === 'music_part2'
      ? isSv ? `LÅT ${trackIdx + 1}/${total} · DEL 2 (REFRÄNG)` : `TRACK ${trackIdx + 1}/${total} · PART 2`
      : snapshot.phase === 'music_grading'
      ? isSv ? `LÅT ${trackIdx + 1}/${total} · RÄTTNING` : `TRACK ${trackIdx + 1}/${total} · GRADING`
      : snapshot.phase === 'reveal'
      ? isSv ? `FACIT · LÅT ${trackIdx + 1}/${total}` : `ANSWER · TRACK ${trackIdx + 1}/${total}`
      : snapshot.phase === 'leaderboard'
      ? isSv ? `STÄLLNING EFTER ${trackIdx + 1}/${total}` : `STANDINGS AFTER ${trackIdx + 1}/${total}`
      : isSv ? 'SLUTRESULTAT' : 'FINAL RESULTS';

  const gradeBtnStyle = (active: boolean, grade: MusicFieldGrade): React.CSSProperties => {
    const activeBg =
      grade === 'part1'
        ? '#16a34a'
        : grade === 'part2'
          ? '#2563eb'
          : '#dc2626';
    return {
      padding: '5px 9px',
      borderRadius: '7px',
      border: active ? `1.5px solid ${activeBg}` : '1px solid #cbd5e1',
      background: active ? activeBg : '#ffffff',
      color: active ? '#ffffff' : '#334155',
      fontWeight: 800,
      fontSize: '0.76rem',
      cursor: 'pointer',
    };
  };

  return (
    <section
      style={{
        background: '#ffffff',
        border: '1.5px solid #e2e8f0',
        borderRadius: '14px',
        padding: '18px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      {/* Fas-header & manuell stegning */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#7c3aed', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            🎵 {phaseLabel}
          </div>
          {track ? (
            <div style={{ fontSize: '1.22rem', fontWeight: 900, marginTop: '2px', color: '#0f172a' }}>
              {track.title} <span style={{ color: '#64748b', fontWeight: 700 }}>— {track.artist}</span>
            </div>
          ) : (
            <div style={{ fontSize: '1.1rem', fontWeight: 800, marginTop: '2px', color: '#0f172a' }}>
              {isSv ? `${total} låtar redo` : `${total} tracks ready`}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {snapshot.phase === 'lobby' && (
            <button
              type="button"
              disabled={actionBusy || snapshot.teams.length === 0}
              onClick={() => onAction({ action: 'start' })}
              style={{
                padding: '10px 18px',
                borderRadius: '10px',
                border: 'none',
                background: snapshot.teams.length === 0 ? '#cbd5e1' : '#16a34a',
                color: '#fff',
                fontWeight: 800,
                cursor: snapshot.teams.length === 0 ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Play size={16} />
              {isSv ? 'Starta Låt 1 (Del 1)' : 'Start Track 1 (Part 1)'}
            </button>
          )}

          {snapshot.phase === 'music_part1' && (
            <>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => onAction({ action: 'start_music_part2' })}
                style={{
                  padding: '10px 16px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#2563eb',
                  color: '#fff',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <ArrowRight size={16} />
                {isSv ? 'Lås Del 1 & Starta Del 2 (Refräng)' : 'Lock Part 1 & Start Part 2'}
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => onAction({ action: 'lock_music_round' })}
                style={{
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: '1.5px solid #cbd5e1',
                  background: '#fff',
                  color: '#334155',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {isSv ? 'Hoppa till Rättning' : 'Skip to Grading'}
              </button>
            </>
          )}

          {snapshot.phase === 'music_part2' && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => onAction({ action: 'lock_music_round' })}
              style={{
                padding: '10px 18px',
                borderRadius: '10px',
                border: 'none',
                background: '#dc2626',
                color: '#fff',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Square size={15} />
              {isSv ? 'Lås alla svar & Rätta' : 'Lock All Answers & Grade'}
            </button>
          )}

          {snapshot.phase === 'music_grading' && (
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
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Check size={16} />
              {isSv ? 'Visa Facit på storskärm' : 'Reveal Answer on Screen'}
            </button>
          )}

          {snapshot.phase === 'reveal' && (
            <>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => onAction({ action: 'show_leaderboard' })}
                style={{
                  padding: '10px 16px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#c59b27',
                  color: '#fff',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Trophy size={16} />
                {trackIdx + 1 >= total
                  ? isSv ? 'Visa Slutresultat' : 'Show Final Results'
                  : isSv ? 'Visa Ställning' : 'Show Standings'}
              </button>
              {trackIdx + 1 < total && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => onAction({ action: 'next_round' })}
                  style={{
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: '1.5px solid #cbd5e1',
                    background: '#fff',
                    color: '#1e293b',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <SkipForward size={15} />
                  {isSv ? 'Direkt till nästa låt' : 'Next Track'}
                </button>
              )}
            </>
          )}

          {snapshot.phase === 'leaderboard' && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => onAction({ action: 'next_round' })}
              style={{
                padding: '10px 18px',
                borderRadius: '10px',
                border: 'none',
                background: '#16a34a',
                color: '#fff',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <ArrowRight size={16} />
              {isSv ? `Starta Låt ${trackIdx + 2}` : `Start Track ${trackIdx + 2}`}
            </button>
          )}
        </div>
      </div>

      {/* Ljudspelare (endast hos spelledaren — VLC funkar alltid som backup) */}
      {track && (snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2' || snapshot.phase === 'reveal') && (
        <div
          style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderRadius: '12px',
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <Music size={17} style={{ color: '#7c3aed' }} />
            <button
              type="button"
              onClick={() => playClip(1)}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                border: 'none',
                background: playingPart === 1 ? '#7c3aed' : '#1e293b',
                color: '#fff',
                fontWeight: 800,
                fontSize: '0.84rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <Play size={14} />
              {playingPart === 1
                ? isSv ? 'Spelar Del 1...' : 'Playing Part 1...'
                : isSv ? `Spela Del 1 (${track.part1File || 'Intro'})` : `Play Part 1 (${track.part1File || 'Intro'})`}
            </button>
            <button
              type="button"
              onClick={() => playClip(2)}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                border: 'none',
                background: playingPart === 2 ? '#7c3aed' : '#2563eb',
                color: '#fff',
                fontWeight: 800,
                fontSize: '0.84rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <Play size={14} />
              {playingPart === 2
                ? isSv ? 'Spelar Del 2...' : 'Playing Part 2...'
                : isSv ? `Spela Del 2 (${track.part2File || 'Refräng'})` : `Play Part 2 (${track.part2File || 'Chorus'})`}
            </button>
            {playingPart !== null && (
              <button
                type="button"
                onClick={stopClip}
                style={{
                  padding: '7px 11px',
                  borderRadius: '8px',
                  border: '1px solid #dc2626',
                  background: '#fef2f2',
                  color: '#b91c1c',
                  fontWeight: 800,
                  fontSize: '0.84rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <Square size={13} />
                {isSv ? 'Stopp' : 'Stop'}
              </button>
            )}
          </div>

          <label
            style={{
              padding: '6px 10px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#fff',
              color: '#475569',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <Upload size={13} />
            {isSv ? 'Välj lokala MP3 (backup)' : 'Pick local MP3s'}
            <input
              type="file"
              accept="audio/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => handleLocalFiles(e.target.files)}
            />
          </label>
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>
              {isSv ? 'Inkomna svar just nu (visas bara för dig)' : 'Submitted answers so far (host only)'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '8px' }}>
              {snapshot.musicGradingTeams.map((row) => {
                const curArtist = snapshot.phase === 'music_part1' ? row.part1Artist : row.part2Artist || row.part1Artist;
                const curTitle = snapshot.phase === 'music_part1' ? row.part1Title : row.part2Title || row.part1Title;
                return (
                  <div
                    key={row.teamId}
                    style={{
                      border: '1px solid #e2e8f0',
                      borderLeft: `4px solid ${row.teamColor}`,
                      borderRadius: '10px',
                      padding: '8px 10px',
                      background: '#f8fafc',
                      fontSize: '0.84rem',
                    }}
                  >
                    <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: '3px' }}>{row.teamName}</div>
                    <div style={{ color: curArtist ? '#0f172a' : '#94a3b8' }}>
                      <strong>Artist:</strong> {curArtist || '—'}
                    </div>
                    <div style={{ color: curTitle ? '#0f172a' : '#94a3b8' }}>
                      <strong>{isSv ? 'Titel:' : 'Title:'}</strong> {curTitle || '—'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

      {/* Rättningsbord (1-klicks justering av Del 1 / Del 2 / Fel) */}
      {snapshot.phase === 'music_grading' && snapshot.musicGradingTeams && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              background: '#f5f3ff',
              border: '1px solid #ddd6fe',
              fontSize: '0.85rem',
              color: '#4c1d95',
            }}
          >
            {isSv
              ? 'Auto-matchning har förifyllt förslag. Klicka Del 1 / Del 2 / Fel om du vill godkänna stavfel (t.ex. Karola → Carola). Tidig felgissning i Del 1 ger 0 i snabbhetsbonus.'
              : 'Auto-match prefilled suggestions. Click Part 1 / Part 2 / Wrong to override typos. An early wrong guess in Part 1 forfeits speed bonus.'}
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                  <th style={{ padding: '8px 6px' }}>{isSv ? 'Lag' : 'Team'}</th>
                  <th style={{ padding: '8px 6px' }}>Artist ({track?.artist})</th>
                  <th style={{ padding: '8px 6px' }}>{isSv ? 'Låttitel' : 'Title'} ({track?.title})</th>
                  <th style={{ padding: '8px 6px', textAlign: 'right' }}>{isSv ? 'Poäng' : 'Pts'}</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.musicGradingTeams.map((row) => (
                  <tr key={row.teamId} style={{ borderBottom: '1px solid #f1f5f9', verticalAlign: 'top' }}>
                    <td style={{ padding: '10px 6px', fontWeight: 800, whiteSpace: 'nowrap' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          width: '9px',
                          height: '9px',
                          borderRadius: '999px',
                          background: row.teamColor,
                          marginRight: '6px',
                        }}
                      />
                      {row.teamName}
                    </td>

                    <td style={{ padding: '10px 6px', minWidth: '210px' }}>
                      <div style={{ marginBottom: '4px' }}>
                        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b' }}>D1: </span>
                        <span style={{ fontWeight: 700 }}>{row.part1Artist || '—'}</span>
                        {row.part2Artist && row.part2Artist !== row.part1Artist && (
                          <div style={{ marginTop: '2px' }}>
                            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#2563eb' }}>D2: </span>
                            <span style={{ fontWeight: 700 }}>{row.part2Artist}</span>
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' }}>
                        {(['part1', 'part2', 'wrong'] as MusicFieldGrade[]).map((g) => (
                          <button
                            key={g}
                            type="button"
                            disabled={actionBusy}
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
                            +{row.artistSpeedBonus} ⚡
                          </span>
                        )}
                        {row.artistSpeedLost && (
                          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#b45309' }}>
                            {isSv ? '(tappad bonus)' : '(bonus lost)'}
                          </span>
                        )}
                      </div>
                    </td>

                    <td style={{ padding: '10px 6px', minWidth: '210px' }}>
                      <div style={{ marginBottom: '4px' }}>
                        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b' }}>D1: </span>
                        <span style={{ fontWeight: 700 }}>{row.part1Title || '—'}</span>
                        {row.part2Title && row.part2Title !== row.part1Title && (
                          <div style={{ marginTop: '2px' }}>
                            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#2563eb' }}>D2: </span>
                            <span style={{ fontWeight: 700 }}>{row.part2Title}</span>
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' }}>
                        {(['part1', 'part2', 'wrong'] as MusicFieldGrade[]).map((g) => (
                          <button
                            key={g}
                            type="button"
                            disabled={actionBusy}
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
                            +{row.titleSpeedBonus} ⚡
                          </span>
                        )}
                        {row.titleSpeedLost && (
                          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#b45309' }}>
                            {isSv ? '(tappad bonus)' : '(bonus lost)'}
                          </span>
                        )}
                      </div>
                    </td>

                    <td style={{ padding: '10px 6px', textAlign: 'right', fontWeight: 900, fontSize: '1rem', whiteSpace: 'nowrap' }}>
                      {row.totalScore} p
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
