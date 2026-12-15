import React from 'react';
import { ExternalLink, Lock, Music, Sparkles, Trophy } from 'lucide-react';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import { resolveSpotifyTrackUrl } from '../../../shared/musicQuiz.ts';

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

      {/* DEL 1 & DEL 2: LIVE LOCK-IN BOARD + STÄLLNING SIDEBAR */}
      {(isPart1 || isPart2) && (
        <div
          style={{
            flex: 1,
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) 310px',
            gap: '22px',
            maxWidth: '1400px',
            width: '100%',
            margin: '0 auto',
            alignItems: 'start',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', minWidth: 0 }}>
            <div
              style={{
                textAlign: 'center',
                padding: '22px 24px',
                borderRadius: '20px',
                background: 'rgba(255,255,255,0.07)',
                border: '1px solid rgba(255,255,255,0.16)',
              }}
            >
              <div style={{ fontSize: '0.88rem', fontWeight: 800, color: isPart1 ? '#c4b5fd' : '#93c5fd', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                {isPart1
                  ? isSv ? 'DEL 1 · INTRO & VERS' : 'PART 1 · INTRO & VERSE'
                  : isSv ? 'DEL 2 · REFRÄNG' : 'PART 2 · CHORUS'}
              </div>
              <h1 className="serif-font" style={{ margin: '8px 0 6px', fontSize: '2.5rem', fontWeight: 900 }}>
                {isPart1
                  ? isSv ? `Låt ${trackIdx + 1} av ${total} · Intro` : `Track ${trackIdx + 1} of ${total} · Intro`
                  : isSv ? `Låt ${trackIdx + 1} av ${total} · Refräng` : `Track ${trackIdx + 1} of ${total} · Chorus`}
              </h1>
              {isPart2 && (
                <div style={{ fontSize: '1.02rem', fontWeight: 700, color: '#bfdbfe', marginBottom: '10px' }}>
                  {isSv ? 'Sista chansen — fyll i eller ändra!' : 'Last chance — lock in or update!'}
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '0.88rem', color: '#e2e8f0', marginTop: isPart1 ? '10px' : '4px' }}>
                <span style={{ padding: '4px 10px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.12)' }}>
                  🎤 <strong>Artist</strong>: {isSv ? '300 p (Intro) · 200 p (Refräng)' : '300 p (Intro) · 200 p (Chorus)'}
                </span>
                <span style={{ padding: '4px 10px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.12)' }}>
                  🎵 <strong>{isSv ? 'Låttitel' : 'Song Title'}</strong>: {isSv ? '300 p (Intro) · 200 p (Refräng)' : '300 p (Intro) · 200 p (Chorus)'}
                </span>
                <span style={{ padding: '4px 10px', borderRadius: '999px', background: 'rgba(245,158,11,0.16)', border: '1px solid rgba(245,158,11,0.35)', color: '#fde68a' }}>
                  ⚡ {isSv
                    ? 'Snabbhetsbonus per fält: +200 / +175 / +150… (fel i Intro ger ingen bonus)'
                    : 'Speed bonus per field: +200 / +175 / +150… (wrong in Intro forfeits bonus)'}
                </span>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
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
                      borderRadius: '18px',
                      padding: '20px 22px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '14px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                      <span style={{ fontWeight: 900, fontSize: '1.3rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {s.teamName}
                      </span>
                      {bothLocked && <span style={{ fontSize: '1.2rem', flexShrink: 0 }}>✅</span>}
                    </div>

                    <div style={{ display: 'flex', gap: '10px' }}>
                      <span
                        style={{
                          flex: 1,
                          padding: '9px 12px',
                          borderRadius: '10px',
                          fontSize: '0.92rem',
                          fontWeight: 800,
                          background: hasArtist ? 'rgba(34, 197, 94, 0.28)' : 'rgba(255,255,255,0.08)',
                          color: hasArtist ? '#bbf7d0' : '#94a3b8',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <span style={{ whiteSpace: 'nowrap' }}>🎤 Artist</span>
                        <span style={{ whiteSpace: 'nowrap', fontWeight: 900 }}>{hasArtist ? (aRank ? `#${aRank}` : '✓') : '…'}</span>
                      </span>
                      <span
                        style={{
                          flex: 1,
                          padding: '9px 12px',
                          borderRadius: '10px',
                          fontSize: '0.92rem',
                          fontWeight: 800,
                          background: hasTitle ? 'rgba(34, 197, 94, 0.28)' : 'rgba(255,255,255,0.08)',
                          color: hasTitle ? '#bbf7d0' : '#94a3b8',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <span style={{ whiteSpace: 'nowrap' }}>🎵 {isSv ? 'Låttitel' : 'Title'}</span>
                        <span style={{ whiteSpace: 'nowrap', fontWeight: 900 }}>{hasTitle ? (tRank ? `#${tRank}` : '✓') : '…'}</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* HÖGER SIDEBAR: Aktuell ställning */}
          <aside
            style={{
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              borderRadius: '18px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 900, color: '#fbbf24', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              <Trophy size={14} />
              <span>{isSv ? 'Ställning' : 'Standings'}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
              {snapshot.teams.map((t) => (
                <div
                  key={t.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '8px 10px',
                    borderRadius: '10px',
                    background: t.rank === 1 ? 'rgba(251, 191, 36, 0.14)' : 'rgba(15, 23, 42, 0.45)',
                    border: t.rank === 1 ? '1px solid rgba(251, 191, 36, 0.45)' : '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                    <span style={{ fontWeight: 900, fontSize: '0.84rem', color: t.rank === 1 ? '#fbbf24' : '#94a3b8', width: '22px', flexShrink: 0 }}>
                      #{t.rank}
                    </span>
                    <span style={{ width: '9px', height: '9px', borderRadius: '999px', background: t.color, flexShrink: 0 }} />
                    <span style={{ fontWeight: 800, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t.name}
                    </span>
                  </div>
                  <span style={{ fontWeight: 900, fontSize: '0.9rem', color: '#e2e8f0', flexShrink: 0 }}>
                    {t.totalScore} p
                  </span>
                </div>
              ))}
            </div>
          </aside>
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
              {(() => {
                const spotifyUrl = resolveSpotifyTrackUrl(track);
                if (!spotifyUrl) return null;
                return (
                  <div style={{ marginTop: '12px' }}>
                    <a
                      href={spotifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '6px 14px',
                        borderRadius: '999px',
                        background: '#1db954',
                        color: '#ffffff',
                        textDecoration: 'none',
                        fontWeight: 800,
                        fontSize: '0.86rem',
                        boxShadow: '0 4px 12px rgba(29, 185, 84, 0.35)',
                      }}
                    >
                      <ExternalLink size={14} />
                      <span>{isSv ? 'Lyssna på Spotify' : 'Listen on Spotify'}</span>
                    </a>
                  </div>
                );
              })()}
            </div>
          </div>

          {snapshot.musicGradingTeams && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '14px' }}>
              {snapshot.musicGradingTeams.map((row) => {
                const artistText =
                  row.part1Artist && row.part2Artist && row.part1Artist !== row.part2Artist
                    ? `${row.part1Artist} → ${row.part2Artist}`
                    : row.part2Artist || row.part1Artist || '';
                const titleText =
                  row.part1Title && row.part2Title && row.part1Title !== row.part2Title
                    ? `${row.part1Title} → ${row.part2Title}`
                    : row.part2Title || row.part1Title || '';

                const fields = [
                  {
                    key: 'artist',
                    icon: '🎤',
                    label: 'Artist',
                    text: artistText,
                    grade: row.artistGrade,
                    speedBonus: row.artistSpeedBonus,
                    speedRank: row.artistSpeedRank ?? null,
                  },
                  {
                    key: 'title',
                    icon: '🎵',
                    label: isSv ? 'Låttitel' : 'Title',
                    text: titleText,
                    grade: row.titleGrade,
                    speedBonus: row.titleSpeedBonus,
                    speedRank: row.titleSpeedRank ?? null,
                  },
                ] as const;

                return (
                  <div
                    key={row.teamId}
                    style={{
                      background: 'rgba(255,255,255,0.08)',
                      borderTop: row.totalScore > 0 ? '1.5px solid rgba(34, 197, 94, 0.5)' : '1px solid rgba(255,255,255,0.14)',
                      borderRight: row.totalScore > 0 ? '1.5px solid rgba(34, 197, 94, 0.5)' : '1px solid rgba(255,255,255,0.14)',
                      borderBottom: row.totalScore > 0 ? '1.5px solid rgba(34, 197, 94, 0.5)' : '1px solid rgba(255,255,255,0.14)',
                      borderLeft: `6px solid ${row.teamColor}`,
                      borderRadius: '16px',
                      padding: '16px 18px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                      <span style={{ fontWeight: 900, fontSize: '1.22rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {row.teamName}
                      </span>
                      <span style={{ fontWeight: 900, fontSize: '1.3rem', color: row.totalScore > 0 ? '#86efac' : '#94a3b8', whiteSpace: 'nowrap' }}>
                        +{row.totalScore} p
                      </span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                      {fields.map((f) => {
                        const isRight = f.grade !== 'wrong';
                        const badgeBg =
                          f.grade === 'part1'
                            ? 'rgba(22, 163, 74, 0.35)'
                            : f.grade === 'part2'
                              ? 'rgba(37, 99, 235, 0.35)'
                              : 'rgba(100, 116, 139, 0.3)';
                        return (
                          <div
                            key={f.key}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '10px',
                              padding: '7px 10px',
                              borderRadius: '10px',
                              background: 'rgba(15, 23, 42, 0.45)',
                              border: `1px solid ${isRight ? 'rgba(134, 239, 172, 0.25)' : 'rgba(255, 255, 255, 0.08)'}`,
                            }}
                          >
                            <div style={{ minWidth: 0, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              <span style={{ color: '#94a3b8', fontWeight: 700 }}>
                                {f.icon} {f.label}:{' '}
                              </span>
                              <span
                                style={{
                                  fontWeight: 800,
                                  color: f.text ? (isRight ? '#ffffff' : '#fca5a5') : '#64748b',
                                  fontStyle: f.text ? 'normal' : 'italic',
                                }}
                                title={f.text || undefined}
                              >
                                {f.text || (isSv ? 'Ej svarat' : 'No answer')}
                              </span>
                            </div>
                            <span
                              style={{
                                padding: '3px 8px',
                                borderRadius: '7px',
                                background: badgeBg,
                                color: isRight ? '#dcfce7' : '#cbd5e1',
                                fontSize: '0.78rem',
                                fontWeight: 800,
                                whiteSpace: 'nowrap',
                                flexShrink: 0,
                              }}
                            >
                              {f.grade === 'part1' ? 'Intro' : f.grade === 'part2' ? (isSv ? 'Refräng' : 'Chorus') : (isSv ? 'Fel' : 'Wrong')}
                              {f.speedBonus > 0
                                ? ` (${f.speedRank ? `#${f.speedRank} ` : ''}+${f.speedBonus}⚡)`
                                : ''}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
