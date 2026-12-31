import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Plus,
  Search,
  ArrowUp,
  ArrowDown,
  Trash2,
  Dices,
  Copy,
  Check,
  Share2,
  Play,
  Save,
  ListChecks,
  ChevronDown,
  ChevronUp,
  Users,
} from 'lucide-react';
import { loc, type Person, type Tier } from '../../types/person.ts';
import { createPersonSearchIndex, searchPeopleForgiving } from '../../engine/fuzzySearch.ts';
import {
  MAX_QUIZ_NAME_LENGTH,
  MAX_QUIZ_PERSONS,
  createCustomQuiz,
  forgetMyQuiz,
  generateRandomQuizName,
  getQuizShareUrl,
  loadMyQuizzes,
  rememberMyQuiz,
  type CustomQuiz,
  type SavedQuizRef,
} from '../../engine/customQuiz.ts';
import { QuizLeaderboard } from './QuizLeaderboard.tsx';
import { ModalShell } from '../common/ModalShell.tsx';
import { useDragReorder } from '../../hooks/useDragReorder.tsx';
import { useIsMobile } from '../../hooks/useMediaQuery.ts';

interface CustomQuizBuilderProps {
  isOpen: boolean;
  onClose: () => void;
  allPeople: Person[];
  lang: 'sv' | 'en';
  /** Starta ett quiz direkt (ID). */
  onPlayQuiz: (quizId: string) => void;
  /** Starta ett live-lagspel från detta quiz. */
  onHostLiveQuiz?: (quizId: string) => void;
}

type Tab = 'create' | 'mine';

const TIER_BADGE: Record<Tier, { sv: string; en: string; bg: string; color: string }> = {
  easy: { sv: '🌱 Lätt', en: '🌱 Easy', bg: '#dcfce7', color: '#166534' },
  standard: { sv: '⭐ Standard', en: '⭐ Standard', bg: '#fef9c3', color: '#854d0e' },
  hard: { sv: '🔥 Svår', en: '🔥 Hard', bg: '#ffedd5', color: '#9a3412' },
  very_hard: { sv: '⚡ Mycket svår', en: '⚡ Very hard', bg: '#ede9fe', color: '#5b21b6' },
};

/** Bara personer som kan visas på kartan går att lägga till (samma krav som GeoGuesser). */
const isPlayable = (p: Person) => !!(p.birthPlace?.coord || p.deathPlace?.coord);

function useCopy(): [string | null, (key: string, text: string) => void] {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (key: string, text: string) => {
    const done = () => {
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, () => window.prompt('', text));
    } else {
      window.prompt('', text);
    }
  };
  return [copied, copy];
}

export const CustomQuizBuilder: React.FC<CustomQuizBuilderProps> = ({ isOpen, onClose, allPeople, lang, onPlayQuiz, onHostLiveQuiz }) => {
  const isSv = lang === 'sv';
  const isMobile = useIsMobile();
  const [tab, setTab] = useState<Tab>('create');
  const [quizName, setQuizName] = useState('');
  const [placeholderName, setPlaceholderName] = useState(() => generateRandomQuizName());
  const [selected, setSelected] = useState<Person[]>([]);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedQuiz, setSavedQuiz] = useState<CustomQuiz | null>(null);
  const [myQuizzes, setMyQuizzes] = useState<SavedQuizRef[]>(() => loadMyQuizzes());
  const [expandedQuizId, setExpandedQuizId] = useState<string | null>(null);
  const [confirmRemoveQuizId, setConfirmRemoveQuizId] = useState<string | null>(null);
  const [copied, copy] = useCopy();

  useEffect(() => {
    if (isOpen) {
      setMyQuizzes(loadMyQuizzes());
      setConfirmRemoveQuizId(null);
    }
  }, [isOpen]);

  const playablePeople = useMemo(() => allPeople.filter(isPlayable), [allPeople]);
  const playableSearchIndex = useMemo(() => createPersonSearchIndex(playablePeople), [playablePeople]);
  const selectedIds = useMemo(() => new Set(selected.map((p) => p.id)), [selected]);
  const isFull = selected.length >= MAX_QUIZ_PERSONS;

  const suggestions = useMemo(() => {
    if (query.trim().length < 2) return [];
    return searchPeopleForgiving(query, playableSearchIndex, 12).filter((p) => !selectedIds.has(p.id)).slice(0, 8);
  }, [query, playableSearchIndex, selectedIds]);

  if (!isOpen) return null;

  const addPerson = (p: Person) => {
    if (isFull || selectedIds.has(p.id)) return;
    setSelected((prev) => [...prev, p]);
    setQuery('');
    setError(null);
  };

  const addRandomPerson = () => {
    if (isFull) return;
    const pool = playablePeople.filter((p) => !selectedIds.has(p.id) && (p.tier === 'easy' || p.tier === 'standard'));
    const source = pool.length > 0 ? pool : playablePeople.filter((p) => !selectedIds.has(p.id));
    const pick = source[Math.floor(Math.random() * source.length)];
    if (pick) addPerson(pick);
  };

  const move = (idx: number, delta: number) => {
    setSelected((prev) => {
      const next = [...prev];
      const target = idx + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target]!, next[idx]!];
      return next;
    });
  };

  const selectedDrag = useDragReorder({
    items: selected,
    onReorder: setSelected,
    getLabel: (p) => loc(p.name, lang),
    isSv,
  });

  const resetForm = () => {
    setQuizName('');
    setPlaceholderName(generateRandomQuizName());
    setSelected([]);
    setQuery('');
    setError(null);
    setSavedQuiz(null);
  };

  const handleSave = async () => {
    if (selected.length === 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      // Inget namn valt -> det slumpade namnet som visas i fältet används
      const quiz = await createCustomQuiz(quizName.trim() || placeholderName, selected.map((p) => p.id));
      setSavedQuiz(quiz);
      setMyQuizzes(rememberMyQuiz(quiz));
    } catch (err) {
      const status = (err as { status?: number }).status;
      setError(
        status === 429
          ? isSv ? 'Du har skapat många quiz på kort tid – försök igen senare.' : 'You have created many quizzes recently – try again later.'
          : (err as Error).message === 'network' || status === 502 || status === 503 || status === 504
          ? isSv ? 'Kunde inte nå servern. Kontrollera anslutningen och försök igen.' : 'Could not reach the server. Check your connection and try again.'
          : isSv ? `Kunde inte spara quizet (${(err as Error).message}).` : `Could not save the quiz (${(err as Error).message}).`
      );
    } finally {
      setSaving(false);
    }
  };

  const share = async (quiz: { id: string; name: string }) => {
    const url = getQuizShareUrl(quiz.id);
    const text = isSv ? `Kan du lista ut vilka de här personerna är? Spela "${quiz.name}"!` : `Can you figure out who these people are? Play "${quiz.name}"!`;
    if (navigator.share) {
      try {
        await navigator.share({ title: quiz.name, text, url });
        return;
      } catch {
        // Avbrutet av användaren eller inte tillåtet – falla tillbaka på kopiering
      }
    }
    copy(`share-${quiz.id}`, `${text} ${url}`);
  };

  const btn = (variant: 'primary' | 'secondary' | 'gold'): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    padding: '9px 14px',
    borderRadius: '10px',
    fontWeight: 800,
    fontSize: '0.85rem',
    cursor: 'pointer',
    border: variant === 'secondary' ? '1px solid var(--border-color)' : 'none',
    background:
      variant === 'primary'
        ? 'linear-gradient(135deg, #1e3a8a, #2563eb)'
        : variant === 'gold'
        ? 'linear-gradient(135deg, #b45309, #d97706)'
        : '#fff',
    color: variant === 'secondary' ? 'var(--text-primary)' : '#fff',
  });

  const renderShareBox = (quiz: { id: string; name: string }) => {
    const url = getQuizShareUrl(quiz.id);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            style={{
              flex: 1,
              minWidth: 0,
              padding: '9px 12px',
              borderRadius: '10px',
              border: '1px solid #bfdbfe',
              background: '#eff6ff',
              fontFamily: 'monospace',
              fontSize: '0.85rem',
              color: '#1e3a8a',
            }}
          />
          <button type="button" onClick={() => copy(`link-${quiz.id}`, url)} style={btn('secondary')} title={isSv ? 'Kopiera länk' : 'Copy link'}>
            {copied === `link-${quiz.id}` ? <Check size={15} style={{ color: '#16a34a' }} /> : <Copy size={15} />}
            {copied === `link-${quiz.id}` ? (isSv ? 'Kopierad!' : 'Copied!') : isSv ? 'Kopiera' : 'Copy'}
          </button>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => share(quiz)} style={{ ...btn('gold'), flex: 1 }}>
            {copied === `share-${quiz.id}` ? <Check size={15} /> : <Share2 size={15} />}
            {copied === `share-${quiz.id}` ? (isSv ? 'Inbjudan kopierad!' : 'Invite copied!') : isSv ? 'Skicka ut' : 'Send it out'}
          </button>
          <button
            type="button"
            onClick={() => {
              onPlayQuiz(quiz.id);
              onClose();
            }}
            style={{ ...btn('primary'), flex: 1 }}
          >
            <Play size={15} />
            {isSv ? 'Spela nu' : 'Play now'}
          </button>
          {onHostLiveQuiz && (
            <button
              type="button"
              onClick={() => {
                onHostLiveQuiz(quiz.id);
                onClose();
              }}
              style={{ ...btn('secondary'), flex: 1, borderColor: '#1e3a8a', color: '#1e3a8a' }}
            >
              <Users size={15} />
              {isSv ? 'Spela live i lag' : 'Host Live Game'}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      zIndex={3000}
      isMobile={isMobile}
      alignBottomOnMobile
      maxWidth="620px"
      maxHeight="92vh"
      borderRadius="20px"
      backdropBg="rgba(0, 0, 0, 0.6)"
      padding={isMobile ? '0' : '12px'}
      ariaLabel={isSv ? 'Skapa ditt eget quiz' : 'Create your own quiz'}
      contentStyle={{ boxShadow: '0 24px 60px rgba(0,0,0,0.35)' }}
    >
        {/* Header */}
        <div style={{ padding: isMobile ? '6px 16px 0' : '18px 20px 0', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexShrink: 0 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: isMobile ? '1.12rem' : '1.3rem', fontWeight: 900, color: 'var(--text-primary)' }}>
              {isSv ? '✏️ Skapa ditt eget quiz' : '✏️ Create your own quiz'}
            </h2>
            <p style={{ margin: '3px 0 0', fontSize: isMobile ? '0.78rem' : '0.84rem', color: 'var(--text-secondary)' }}>
              {isSv
                ? `Välj upp till ${MAX_QUIZ_PERSONS} personer och skicka länken till dina vänner.`
                : `Pick up to ${MAX_QUIZ_PERSONS} people and share the link with friends.`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isSv ? 'Stäng' : 'Close'}
            style={{
              background: isMobile ? '#f1f5f9' : 'none',
              border: 'none',
              borderRadius: '50%',
              width: isMobile ? '44px' : undefined,
              height: isMobile ? '44px' : undefined,
              flexShrink: 0,
              cursor: 'pointer',
              color: 'var(--text-muted)',
              padding: isMobile ? 0 : '4px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            title={isSv ? 'Stäng' : 'Close'}
          >
            <X size={20} />
          </button>
        </div>

        {/* Flikar */}
        <div style={{ display: 'flex', gap: '4px', padding: isMobile ? '10px 16px 0' : '14px 20px 0', borderBottom: '1px solid var(--border-color)', flexShrink: 0 }}>
          {(
            [
              ['create', isSv ? 'Nytt quiz' : 'New quiz'],
              ['mine', `${isSv ? 'Mina quiz' : 'My quizzes'}${myQuizzes.length ? ` (${myQuizzes.length})` : ''}`],
            ] as [Tab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              style={{
                flex: isMobile ? 1 : undefined,
                minHeight: isMobile ? '44px' : undefined,
                padding: '8px 14px',
                border: 'none',
                borderBottom: `3px solid ${tab === key ? 'var(--accent-blue)' : 'transparent'}`,
                background: 'none',
                fontWeight: tab === key ? 800 : 600,
                color: tab === key ? 'var(--accent-blue)' : 'var(--text-secondary)',
                fontSize: '0.88rem',
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div
          style={{
            padding: isMobile ? '14px 16px 16px' : '16px 20px 20px',
            overflowY: 'auto',
            WebkitOverflowScrolling: 'touch',
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          {tab === 'create' && savedQuiz && (
            <>
              <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div style={{ fontSize: '2rem' }}>🎉</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 900, color: 'var(--text-primary)' }}>{savedQuiz.name}</div>
                <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  {isSv
                    ? `Quizet är sparat med ${savedQuiz.personIds.length} ${savedQuiz.personIds.length === 1 ? 'person' : 'personer'}. Dela länken nedan!`
                    : `Your quiz is saved with ${savedQuiz.personIds.length} ${savedQuiz.personIds.length === 1 ? 'person' : 'people'}. Share the link below!`}
                </div>
              </div>
              {renderShareBox(savedQuiz)}
              <QuizLeaderboard quizId={savedQuiz.id} lang={lang} />
              <button type="button" onClick={resetForm} style={{ ...btn('secondary'), minHeight: isMobile ? '44px' : undefined }}>
                <Plus size={15} />
                {isSv ? 'Skapa ett till quiz' : 'Create another quiz'}
              </button>
            </>
          )}

          {tab === 'create' && !savedQuiz && (
            <>
              {/* Namn */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)' }}>{isSv ? 'Namn på quizet' : 'Quiz name'}</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type="text"
                    value={quizName}
                    maxLength={MAX_QUIZ_NAME_LENGTH}
                    onChange={(e) => setQuizName(e.target.value)}
                    placeholder={placeholderName}
                    style={{
                      width: '100%',
                      minHeight: isMobile ? '44px' : undefined,
                      padding: '10px 44px 10px 12px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color)',
                      fontSize: '0.92rem',
                      outline: 'none',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setQuizName('');
                      setPlaceholderName(generateRandomQuizName());
                    }}
                    aria-label={isSv ? 'Slumpa ett nytt namn' : 'Roll a new random name'}
                    title={isSv ? 'Slumpa ett nytt namn' : 'Roll a new random name'}
                    style={{
                      position: 'absolute',
                      right: '2px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      width: '40px',
                      height: '40px',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--accent-gold-dark)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Dices size={18} />
                  </button>
                </div>
                {!quizName.trim() && (
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    {isSv ? `Inget namn? Då heter quizet "${placeholderName}".` : `No name? Then your quiz will be called "${placeholderName}".`}
                  </div>
                )}
              </div>

              {/* Sök & lägg till */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)' }}>{isSv ? 'Personer' : 'People'}</label>
                  <span style={{ fontSize: '0.78rem', fontWeight: 800, color: isFull ? '#b45309' : 'var(--text-muted)' }}>
                    {selected.length} / {MAX_QUIZ_PERSONS}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                    <Search size={16} style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                    <input
                      type="text"
                      value={query}
                      disabled={isFull}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && suggestions[0]) {
                          e.preventDefault();
                          addPerson(suggestions[0]);
                        }
                      }}
                      placeholder={
                        isFull
                          ? isSv ? `Max ${MAX_QUIZ_PERSONS} personer valda` : `Maximum of ${MAX_QUIZ_PERSONS} people reached`
                          : isSv ? 'Sök person...' : 'Search person...'
                      }
                      style={{
                        width: '100%',
                        minHeight: isMobile ? '44px' : undefined,
                        padding: '10px 12px 10px 34px',
                        borderRadius: '10px',
                        border: '1px solid var(--border-color)',
                        fontSize: '0.9rem',
                        outline: 'none',
                        background: isFull ? '#f1f5f9' : '#fff',
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={addRandomPerson}
                    disabled={isFull}
                    style={{
                      ...btn('secondary'),
                      minHeight: isMobile ? '44px' : undefined,
                      flexShrink: 0,
                      opacity: isFull ? 0.5 : 1,
                    }}
                    title={isSv ? 'Lägg till en slumpad person' : 'Add a random person'}
                  >
                    <Dices size={15} />
                    {isSv ? 'Slumpa' : 'Random'}
                  </button>
                </div>

                {suggestions.length > 0 && (
                  <div style={{ border: '1px solid var(--border-color)', borderRadius: '10px', overflow: 'hidden' }}>
                    {suggestions.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => addPerson(p)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          width: '100%',
                          minHeight: isMobile ? '50px' : undefined,
                          padding: '8px 10px',
                          border: 'none',
                          borderBottom: '1px solid #f1f5f9',
                          background: '#fff',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <PersonThumb person={p} lang={lang} size={32} />
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: 'block', fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>{loc(p.name, lang)}</span>
                          <span style={{ display: 'block', fontSize: '0.74rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {p.birthDate.year}–{p.deathDate?.year ?? ''} {loc(p.description, lang) ? `· ${loc(p.description, lang)}` : ''}
                          </span>
                        </span>
                        <Plus size={16} style={{ color: 'var(--accent-blue)', flexShrink: 0 }} />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Valda personer */}
              {selected.length === 0 ? (
                <div style={{ padding: '18px', textAlign: 'center', border: '1px dashed var(--border-color)', borderRadius: '12px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                  {isSv ? 'Inga personer valda ännu. Sök ovan eller tryck på "Slumpa".' : 'No people picked yet. Search above or press "Random".'}
                </div>
              ) : (
                <>
                <ol
                  ref={selectedDrag.setContainerEl}
                  style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '5px' }}
                >
                  {selected.map((p, idx) => {
                    const badge = TIER_BADGE[p.tier];
                    return (
                      <li
                        key={p.id}
                        data-reorder-idx={idx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 8px',
                          borderRadius: '10px',
                          background: '#f8fafc',
                          border: '1px solid #eef2f7',
                          ...selectedDrag.getRowStyle(idx, selected.length),
                        }}
                      >
                        {selectedDrag.renderHandle(idx)}
                        <span style={{ width: '20px', textAlign: 'right', fontWeight: 800, fontSize: '0.8rem', color: 'var(--text-muted)' }}>{idx + 1}.</span>
                        <PersonThumb person={p} lang={lang} size={32} />
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: 'block', fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {loc(p.name, lang)}
                          </span>
                          <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '1px 6px', borderRadius: '999px', background: badge.bg, color: badge.color }}>
                            {isSv ? badge.sv : badge.en}
                          </span>
                        </span>
                        <IconBtn title={isSv ? 'Flytta upp' : 'Move up'} disabled={idx === 0} onClick={() => move(idx, -1)}>
                          <ArrowUp size={15} />
                        </IconBtn>
                        <IconBtn title={isSv ? 'Flytta ned' : 'Move down'} disabled={idx === selected.length - 1} onClick={() => move(idx, 1)}>
                          <ArrowDown size={15} />
                        </IconBtn>
                        <IconBtn title={isSv ? 'Ta bort' : 'Remove'} danger onClick={() => setSelected((prev) => prev.filter((x) => x.id !== p.id))}>
                          <Trash2 size={15} />
                        </IconBtn>
                      </li>
                    );
                  })}
                </ol>
                {selectedDrag.dragOverlay}
                </>
              )}
            </>
          )}

          {tab === 'mine' &&
            (myQuizzes.length === 0 ? (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                <ListChecks size={32} style={{ marginBottom: '6px', color: 'var(--border-focus)' }} />
                <div>{isSv ? 'Du har inte skapat några quiz på den här enheten än.' : "You haven't created any quizzes on this device yet."}</div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {myQuizzes.map((q) => {
                  const expanded = expandedQuizId === q.id;
                  return (
                    <div key={q.id} style={{ border: '1px solid var(--border-color)', borderRadius: '12px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <button
                        type="button"
                        onClick={() => setExpandedQuizId(expanded ? null : q.id)}
                        style={{ display: 'flex', alignItems: 'center', gap: '10px', background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', width: '100%' }}
                      >
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: 'block', fontWeight: 800, fontSize: '0.92rem', color: 'var(--text-primary)' }}>{q.name}</span>
                          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            {q.personCount} {isSv ? (q.personCount === 1 ? 'person' : 'personer') : q.personCount === 1 ? 'person' : 'people'} ·{' '}
                            {new Date(q.createdAt).toLocaleDateString(isSv ? 'sv-SE' : 'en-GB')}
                          </span>
                        </span>
                        {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                      </button>
                      {expanded && (
                        <>
                          {renderShareBox(q)}
                          <QuizLeaderboard quizId={q.id} lang={lang} />
                          {confirmRemoveQuizId === q.id ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                                {isSv ? 'Ta bort från denna enhet? (Länken fungerar fortfarande.)' : 'Remove from this device? (Link still works.)'}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setMyQuizzes(forgetMyQuiz(q.id));
                                  setConfirmRemoveQuizId(null);
                                }}
                                style={{ background: 'var(--accent-red)', border: 'none', color: '#fff', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', padding: '3px 9px', borderRadius: '6px' }}
                              >
                                {isSv ? 'Ja, ta bort' : 'Yes, remove'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveQuizId(null)}
                                style={{ background: 'none', border: '1px solid var(--border-color)', color: 'var(--text-secondary)', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', padding: '3px 9px', borderRadius: '6px' }}
                              >
                                {isSv ? 'Avbryt' : 'Cancel'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveQuizId(q.id)}
                              style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: 'var(--accent-red)', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}
                            >
                              {isSv ? 'Ta bort från listan' : 'Remove from list'}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
        </div>

        {tab === 'create' && !savedQuiz && (
          <div
            style={{
              flexShrink: 0,
              borderTop: '1px solid var(--border-color)',
              background: '#fcfaf6',
              padding: isMobile ? '10px 16px calc(14px + env(safe-area-inset-bottom, 0px))' : '12px 20px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            {error && (
              <div style={{ fontSize: '0.84rem', color: '#b91c1c', padding: '8px 10px', background: '#fef2f2', borderRadius: '10px' }}>
                {error}
              </div>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={selected.length === 0 || saving}
              style={{
                ...btn('primary'),
                width: '100%',
                minHeight: '48px',
                padding: '12px',
                fontSize: '0.92rem',
                opacity: selected.length === 0 || saving ? 0.5 : 1,
                cursor: selected.length === 0 ? 'not-allowed' : saving ? 'wait' : 'pointer',
              }}
            >
              <Save size={16} />
              {saving
                ? isSv ? 'Sparar…' : 'Saving…'
                : isSv
                ? `Spara quiz & skapa länk (${selected.length} ${selected.length === 1 ? 'person' : 'personer'})`
                : `Save quiz & create link (${selected.length} ${selected.length === 1 ? 'person' : 'people'})`}
            </button>
          </div>
        )}
    </ModalShell>
  );
};

const PersonThumb: React.FC<{ person: Person; lang: 'sv' | 'en'; size: number }> = ({ person, lang, size }) =>
  person.image?.thumb ? (
    <img src={person.image.thumb} alt={loc(person.name, lang)} style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
  ) : (
    <span style={{ width: size, height: size, borderRadius: '50%', background: '#e2e8f0', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.8rem', flexShrink: 0 }}>👤</span>
  );

const IconBtn: React.FC<{ title: string; disabled?: boolean; danger?: boolean; onClick: () => void; children: React.ReactNode }> = ({ title, disabled, danger, onClick, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    disabled={disabled}
    onClick={onClick}
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      minWidth: '38px',
      minHeight: '38px',
      padding: '6px',
      borderRadius: '9px',
      border: 'none',
      background: 'none',
      cursor: disabled ? 'default' : 'pointer',
      color: danger ? 'var(--accent-red)' : 'var(--text-secondary)',
      opacity: disabled ? 0.3 : 1,
    }}
  >
    {children}
  </button>
);
