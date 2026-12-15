import React from 'react';
import { Lock, Music, Sparkles } from 'lucide-react';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';

interface MusicBigScreenPanelProps {
  snapshot: LiveRoomSnapshot;
  isSv: boolean;
  utilityBar: React.ReactNode;
}

export const MusicBigScreenPanel: React.FC<MusicBigScreenPanelProps> = ({
  snapshot,
  isSv,
  utilityBar,
}) => {
  const track = snapshot.musicCurrentTrack;
  const trackIdx = snapshot.musicTrackIndex ?? snapshot.roundIndex;
  const total = snapshot.musicTotalTracks ?? snapshot.totalRounds;
  const statuses = snapshot.musicTeamStatuses ?? [];

  const isPart1 = snapshot.phase === 'music_part1';
  const isPart2 = snapshot.phase === 'music_part2';
  const isGrading = snapshot.phase === 'music_grading';
  const isReveal = snapshot.phase === 'reveal';

  // Räkna turordning för inlåsta svar
  const artistOrder = new Map<string, number>();
  [...statuses]
    .filter((s) => s.artistLockedAt !== null)
    .sort((a, b) => (a.artistLockedAt ?? 0) - (b.artistLockedAt ?? 0))
    .forEach((s, idx) => artistOrder.set(s.teamId, idx + 1));

  const titleOrder = new Map<string, number>();
  [...statuses]
    .filter((s) => s.titleLockedAt !== null)
    .sort((a, b) => (a.titleLockedAt ?? 0) - (b.titleLockedAt ?? 0))
    .forEach((s, idx) => titleOrder.set(s.teamId, idx + 1));

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'linear-gradient(145deg, #0f172a 0%, #1e1b4b 55%, #312e81 100%)',
        color: '#fff',
        padding: '24px 36px',
        display: 'flex',
        flexDirection: 'column',
        gap: '24px',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span
            style={{
              padding: '6px 14px',
              borderRadius: '10px',
              background: isReveal ? '#c59b27' : isPart2 ? '#2563eb' : '#7c3aed',
              color: '#fff',
              fontWeight: 900,
              fontSize: '0.96rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Music size={17} />
            {isSv ? `MUSIKQUIZ · LÅT ${trackIdx + 1}/${total}` : `MUSIC QUIZ · TRACK ${trackIdx + 1}/${total}`}
          </span>
          <span style={{ color: '#cbd5e1', fontWeight: 700, fontSize: '1rem' }}>{snapshot.name}</span>
        </div>
        {utilityBar}
      </header>

      {/* DEL 1 & DEL 2: LIVE LOCK-IN BOARD */}
      {(isPart1 || isPart2) && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '24px', maxWidth: '1200px', width: '100%', margin: '0 auto' }}>
          <div
            style={{
              textAlign: 'center',
              padding: '24px',
              borderRadius: '20px',
              background: 'rgba(255,255,255,0.07)',
              border: '1px solid rgba(255,255,255,0.16)',
            }}
          >
            <div style={{ fontSize: '0.9rem', fontWeight: 800, color: isPart1 ? '#c4b5fd' : '#93c5fd', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
              {isPart1
                ? isSv ? 'INTRO & VERS' : 'INTRO & VERSE'
                : isSv ? 'REFRÄNG' : 'CHORUS'}
            </div>
            <h1 className="serif-font" style={{ margin: '8px 0 10px', fontSize: '2.6rem', fontWeight: 900 }}>
              {isPart1
                ? isSv ? 'Vilken klassiker är det här?' : 'Which classic song is this?'
                : isSv ? 'Sista chansen — fyll i eller ändra!' : 'Chorus — lock in or update!'}
            </h1>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '16px', flexWrap: 'wrap', fontSize: '0.92rem', color: '#cbd5e1' }}>
              <span>🎤 Intro: <strong>300p</strong> · Refräng: <strong>200p</strong></span>
              <span>🎵 Intro: <strong>300p</strong> · Refräng: <strong>200p</strong></span>
              <span>⚡ Snabbast rätt: <strong>+200 / +175 / +150…</strong></span>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '14px' }}>
            {statuses.map((s) => {
              const hasArtist = isPart1 ? s.hasPart1Artist : s.hasPart2Artist || s.hasPart1Artist;
              const hasTitle = isPart1 ? s.hasPart1Title : s.hasPart2Title || s.hasPart1Title;
              const aRank = artistOrder.get(s.teamId);
              const tRank = titleOrder.get(s.teamId);
              const bothLocked = hasArtist && hasTitle;

              return (
                <div
                  key={s.teamId}
                  style={{
                    background: bothLocked ? 'rgba(34, 197, 94, 0.16)' : 'rgba(255,255,255,0.07)',
                    borderTop: `2px solid ${bothLocked ? '#22c55e' : 'rgba(255,255,255,0.14)'}`,
                    borderRight: `2px solid ${bothLocked ? '#22c55e' : 'rgba(255,255,255,0.14)'}`,
                    borderBottom: `2px solid ${bothLocked ? '#22c55e' : 'rgba(255,255,255,0.14)'}`,
                    borderLeft: `6px solid ${s.teamColor}`,
                    borderRadius: '16px',
                    padding: '16px 18px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ fontWeight: 900, fontSize: '1.15rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.teamName}
                    </span>
                    {bothLocked && <span style={{ fontSize: '1.1rem' }}>✅</span>}
                  </div>

                  <div style={{ display: 'flex', gap: '8px' }}>
                    <span
                      style={{
                        flex: 1,
                        padding: '6px 10px',
                        borderRadius: '9px',
                        fontSize: '0.82rem',
                        fontWeight: 800,
                        background: hasArtist ? 'rgba(34, 197, 94, 0.28)' : 'rgba(255,255,255,0.08)',
                        color: hasArtist ? '#bbf7d0' : '#94a3b8',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span>🎤 Artist</span>
                      <span>{hasArtist ? (aRank ? `#${aRank}` : '✓') : '…'}</span>
                    </span>
                    <span
                      style={{
                        flex: 1,
                        padding: '6px 10px',
                        borderRadius: '9px',
                        fontSize: '0.82rem',
                        fontWeight: 800,
                        background: hasTitle ? 'rgba(34, 197, 94, 0.28)' : 'rgba(255,255,255,0.08)',
                        color: hasTitle ? '#bbf7d0' : '#94a3b8',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span>🎵 {isSv ? 'Titel' : 'Title'}</span>
                      <span>{hasTitle ? (tRank ? `#${tRank}` : '✓') : '…'}</span>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* RÄTTNING */}
      {isGrading && (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div
            style={{
              maxWidth: '620px',
              width: '100%',
              textAlign: 'center',
              padding: '40px 32px',
              borderRadius: '24px',
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.18)',
            }}
          >
            <Lock size={54} style={{ color: '#fbbf24', marginBottom: '14px' }} />
            <h1 className="serif-font" style={{ margin: '0 0 10px', fontSize: '2.4rem' }}>
              {isSv ? 'Alla svar är låsta!' : 'All Answers Locked!'}
            </h1>
            <p style={{ margin: 0, fontSize: '1.15rem', color: '#cbd5e1' }}>
              {isSv ? 'Spelledaren går igenom och rättar svaren…' : 'Host is grading the answers…'}
            </p>
          </div>
        </div>
      )}

      {/* FACIT */}
      {isReveal && track && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '24px', maxWidth: '1220px', width: '100%', margin: '0 auto' }}>
          <div
            style={{
              padding: '28px',
              borderRadius: '22px',
              background: 'linear-gradient(135deg, rgba(197, 155, 39, 0.25), rgba(124, 58, 237, 0.25))',
              border: '2px solid #fbbf24',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '28px',
              flexWrap: 'wrap',
              textAlign: track.imageUrl ? 'left' : 'center',
            }}
          >
            {track.imageUrl && (
              <img
                src={track.imageUrl}
                alt={track.artist ?? ''}
                style={{
                  width: '140px',
                  height: '140px',
                  borderRadius: '50%',
                  objectFit: 'cover',
                  objectPosition: 'center 20%',
                  border: '3px solid #fbbf24',
                  boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
                  flexShrink: 0,
                }}
              />
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#fde68a', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                <Sparkles size={15} style={{ verticalAlign: '-2px', marginRight: '5px' }} />
                {isSv ? 'RÄTT SVAR' : 'CORRECT ANSWER'}
              </div>
              <h1 className="serif-font" style={{ margin: '8px 0 4px', fontSize: '2.8rem', fontWeight: 900 }}>
                {track.title}
              </h1>
              <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#e2e8f0' }}>{track.artist}</div>
              {track.note && (
                <div style={{ marginTop: '8px', fontSize: '0.95rem', color: '#cbd5e1' }}>{track.note}</div>
              )}
            </div>
          </div>

          {snapshot.musicGradingTeams && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '12px' }}>
              {snapshot.musicGradingTeams.map((row) => (
                <div
                  key={row.teamId}
                  style={{
                    background: 'rgba(255,255,255,0.08)',
                    borderTop: row.totalScore > 0 ? '1.5px solid rgba(34, 197, 94, 0.5)' : '1px solid rgba(255,255,255,0.14)',
                    borderRight: row.totalScore > 0 ? '1.5px solid rgba(34, 197, 94, 0.5)' : '1px solid rgba(255,255,255,0.14)',
                    borderBottom: row.totalScore > 0 ? '1.5px solid rgba(34, 197, 94, 0.5)' : '1px solid rgba(255,255,255,0.14)',
                    borderLeft: `6px solid ${row.teamColor}`,
                    borderRadius: '14px',
                    padding: '14px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontWeight: 900, fontSize: '1.1rem' }}>{row.teamName}</span>
                    <span style={{ fontWeight: 900, fontSize: '1.25rem', color: row.totalScore > 0 ? '#86efac' : '#94a3b8' }}>
                      +{row.totalScore} p
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', fontSize: '0.8rem' }}>
                    <span
                      style={{
                        padding: '4px 8px',
                        borderRadius: '7px',
                        background:
                          row.artistGrade === 'part1'
                            ? 'rgba(22, 163, 74, 0.35)'
                            : row.artistGrade === 'part2'
                              ? 'rgba(37, 99, 235, 0.35)'
                              : 'rgba(100, 116, 139, 0.3)',
                        fontWeight: 700,
                      }}
                    >
                      🎤 {row.artistGrade === 'part1' ? 'Intro' : row.artistGrade === 'part2' ? 'Refräng' : 'Fel'}
                      {row.artistSpeedBonus > 0 ? ` +${row.artistSpeedBonus}⚡` : ''}
                    </span>
                    <span
                      style={{
                        padding: '4px 8px',
                        borderRadius: '7px',
                        background:
                          row.titleGrade === 'part1'
                            ? 'rgba(22, 163, 74, 0.35)'
                            : row.titleGrade === 'part2'
                              ? 'rgba(37, 99, 235, 0.35)'
                              : 'rgba(100, 116, 139, 0.3)',
                        fontWeight: 700,
                      }}
                    >
                      🎵 {row.titleGrade === 'part1' ? 'Intro' : row.titleGrade === 'part2' ? 'Refräng' : 'Fel'}
                      {row.titleSpeedBonus > 0 ? ` +${row.titleSpeedBonus}⚡` : ''}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
