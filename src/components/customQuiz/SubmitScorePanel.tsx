import React, { useState } from 'react';
import { Send, Dices } from 'lucide-react';
import {
  MAX_PLAYER_NAME_LENGTH,
  generateRandomPlayerName,
  loadPreferredPlayerName,
  rememberMyEntryId,
  savePreferredPlayerName,
  submitQuizScore,
  type CustomQuizRoundResult,
  type SubmitScoreResponse,
} from '../../engine/customQuiz.ts';
import { QuizLeaderboard } from './QuizLeaderboard.tsx';

interface SubmitScorePanelProps {
  quizId: string;
  lang: 'sv' | 'en';
  rounds: CustomQuizRoundResult[];
  /** Resultat som redan skickats för denna genomspelning (så att man inte skickar dubbelt). */
  submitted: SubmitScoreResponse | null;
  onSubmitted: (res: SubmitScoreResponse) => void;
}

/**
 * Låter spelaren skicka in sitt resultat till quizets topplista. Om inget namn anges tilldelas
 * ett slumpat namn (à la Kahoot/Mural), t.ex. "Brave Mammoth".
 */
export const SubmitScorePanel: React.FC<SubmitScorePanelProps> = ({ quizId, lang, rounds, submitted, onSubmitted }) => {
  const isSv = lang === 'sv';
  const [name, setName] = useState(() => loadPreferredPlayerName());
  const [placeholderName, setPlaceholderName] = useState(() => generateRandomPlayerName());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending || submitted) return;
    const typed = name.trim();
    // Inget namn valt -> använd det slumpade namnet som visas i fältet
    const finalName = typed || placeholderName;
    setSending(true);
    setError(null);
    try {
      const res = await submitQuizScore(quizId, finalName, rounds);
      if (typed) savePreferredPlayerName(typed);
      rememberMyEntryId(res.entry.id);
      onSubmitted(res);
    } catch (err) {
      const status = (err as { status?: number }).status;
      setError(
        status === 429
          ? isSv ? 'För många inskick – försök igen om en stund.' : 'Too many submissions – please try again later.'
          : isSv ? 'Kunde inte skicka resultatet. Försök igen.' : 'Could not submit your score. Please try again.'
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {submitted ? (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: '12px',
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
            color: '#166534',
            fontSize: '0.86rem',
            fontWeight: 700,
          }}
        >
          {isSv
            ? `Sparat som "${submitted.entry.playerName}" – plats ${submitted.rank} av ${submitted.totalEntries}!`
            : `Saved as "${submitted.entry.playerName}" – rank ${submitted.rank} of ${submitted.totalEntries}!`}
        </div>
      ) : (
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)' }}>
            {isSv ? 'Ditt namn på topplistan' : 'Your name on the leaderboard'}
          </label>
          <div style={{ display: 'flex', gap: '6px' }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <input
                type="text"
                value={name}
                maxLength={MAX_PLAYER_NAME_LENGTH}
                onChange={(e) => setName(e.target.value)}
                placeholder={placeholderName}
                style={{
                  width: '100%',
                  padding: '9px 36px 9px 12px',
                  borderRadius: '10px',
                  border: '1px solid var(--border-color)',
                  fontSize: '0.9rem',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                onClick={() => {
                  setName('');
                  setPlaceholderName(generateRandomPlayerName());
                }}
                title={isSv ? 'Slumpa ett nytt namn' : 'Roll a new random name'}
                style={{
                  position: 'absolute',
                  right: '6px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--accent-gold-dark)',
                  display: 'flex',
                  padding: '4px',
                }}
              >
                <Dices size={16} />
              </button>
            </div>
            <button
              type="submit"
              disabled={sending}
              style={{
                padding: '9px 14px',
                borderRadius: '10px',
                border: 'none',
                background: 'linear-gradient(135deg, #b45309, #d97706)',
                color: '#fff',
                fontWeight: 800,
                fontSize: '0.85rem',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: sending ? 'wait' : 'pointer',
                opacity: sending ? 0.7 : 1,
              }}
            >
              <Send size={14} />
              {isSv ? 'Skicka' : 'Submit'}
            </button>
          </div>
          {!name.trim() && (
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              {isSv
                ? `Lämnar du fältet tomt blir du "${placeholderName}".`
                : `Leave it empty and you'll appear as "${placeholderName}".`}
            </div>
          )}
          {error && <div style={{ fontSize: '0.8rem', color: '#b91c1c' }}>{error}</div>}
        </form>
      )}

      <QuizLeaderboard
        quizId={quizId}
        lang={lang}
        refreshKey={submitted ? 1 : 0}
        highlightEntryId={submitted?.entry.id ?? null}
        maxHeight="220px"
      />
    </div>
  );
};
