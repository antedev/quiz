import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FolderOpen,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { loc, type Lang, type Person } from '../../types/person.ts';
import {
  DEFAULT_PORTRAIT_STEP_SECONDS,
  DEFAULT_TRUE_FALSE_POINTS,
  DEFAULT_TRUE_FALSE_SECONDS,
  MAX_TRUE_FALSE_POINTS,
  MIN_TRUE_FALSE_POINTS,
  buildDefaultIntro,
  type IntroTarget,
  type TrueFalseStyle,
} from '../../../shared/partyMechanics.ts';
import {
  createSampleTestItem,
  getQuizItemKindLabel,
  getQuizItemLabel,
  insertSectionIntros,
  validateQuizPackPayload,
  type LiveItemKind,
  type LiveQuizItem,
  type QuizPackSummary,
} from '../../../shared/quizPack.ts';
import {
  createCustomQuizPack,
  fetchQuizPack,
  fetchQuizPacks,
  loadMyPacks,
  rememberMyPack,
  updateCustomQuizPack,
  uploadQuizImage,
  type SavedPackRef,
} from '../../engine/liveClient.ts';
import { createPersonSearchIndex, searchPeopleForgiving } from '../../engine/fuzzySearch.ts';
import { useDragReorder } from '../../hooks/useDragReorder.tsx';

interface PackEditorSectionProps {
  allPeople: Person[];
  lang: Lang;
  presetPackId: string | null;
  onStartPackRoom: (data: {
    name: string;
    items: LiveQuizItem[];
    extraSearchNames: string[];
  }) => Promise<void>;
  creating: boolean;
}

const KIND_ICONS: Record<LiveItemKind, string> = {
  intro: '✨',
  geo: '🗺️',
  music: '🎵',
  confidence: '🎯',
  portrait: '🖼️',
  match: '🔗',
  true_false: '⚖️',
};

function makeEmptyItem(kind: LiveItemKind, lang: Lang, existingItems: LiveQuizItem[] = []): LiveQuizItem {
  const id = `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  if (kind === 'intro') {
    const def = buildDefaultIntro('custom', lang);
    return { id, kind: 'intro', introFor: 'custom', eyebrow: def.eyebrow, title: def.title, body: def.body, bullets: [] };
  }
  if (kind === 'geo') {
    return { id, kind: 'geo', personId: 'Q937', roundDurationSeconds: 120 };
  }
  if (kind === 'music') {
    return { id, kind: 'music', title: '', artist: '', part1File: '', part2File: '' };
  }
  if (kind === 'confidence') {
    return { id, kind: 'confidence', prompt: '', unit: 'st', answer: 100, timeLimitSec: 45 };
  }
  if (kind === 'portrait') {
    return {
      id,
      kind: 'portrait',
      name: '',
      aliases: [],
      lifespan: '',
      imageUrl: '',
      clues: ['', '', ''],
      summary: '',
      stepDurationSec: DEFAULT_PORTRAIT_STEP_SECONDS,
    };
  }
  if (kind === 'true_false') {
    const prevTf = [...existingItems]
      .reverse()
      .find((it): it is Extract<LiveQuizItem, { kind: 'true_false' }> => it.kind === 'true_false');
    return {
      id,
      kind: 'true_false',
      statement: '',
      style: 'statement',
      attribution: '',
      answer: true,
      explanation: '',
      points: prevTf?.points ?? DEFAULT_TRUE_FALSE_POINTS,
      timeLimitSec: prevTf !== undefined ? prevTf.timeLimitSec : DEFAULT_TRUE_FALSE_SECONDS,
    };
  }
  return {
    id,
    kind: 'match',
    title: 'Para ihop',
    subtitle: 'Para ihop rätt ansikte med rätt verk',
    timeLimitSec: 60,
    pairs: [
      { id: 'p1', name: '', lifespan: '', imageUrl: '', workLabel: '' },
      { id: 'p2', name: '', lifespan: '', imageUrl: '', workLabel: '' },
    ],
    distractors: [],
  };
}

export const PackEditorSection: React.FC<PackEditorSectionProps> = ({
  allPeople,
  lang,
  presetPackId,
  onStartPackRoom,
  creating,
}) => {
  const isSv = lang === 'sv';
  const [builtinPacks, setBuiltinPacks] = useState<QuizPackSummary[]>([]);
  const [customPacks, setCustomPacks] = useState<QuizPackSummary[]>([]);
  const [myPacks, setMyPacks] = useState<SavedPackRef[]>(() => loadMyPacks());
  const [activePackId, setActivePackId] = useState<string | null>(null);
  const [activeEditToken, setActiveEditToken] = useState<string | null>(null);

  const [packName, setPackName] = useState('');
  const [packSubtitle, setPackSubtitle] = useState('');
  const [packDescription, setPackDescription] = useState('');
  const [extraNamesText, setExtraNamesText] = useState('');
  const [items, setItems] = useState<LiveQuizItem[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [uploadingIntroId, setUploadingIntroId] = useState<string | null>(null);
  const [introUploadError, setIntroUploadError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [importJson, setImportJson] = useState('');

  const [personQuery, setPersonQuery] = useState('');
  const searchIndex = useMemo(() => createPersonSearchIndex(allPeople), [allPeople]);
  const personSuggestions = useMemo(() => {
    if (personQuery.trim().length < 2) return [];
    return searchPeopleForgiving(personQuery, searchIndex, 8);
  }, [personQuery, searchIndex]);

  const peopleById = useMemo(() => new Map(allPeople.map((p) => [p.id, p])), [allPeople]);

  const refreshPackList = () => {
    fetchQuizPacks()
      .then((res) => {
        setBuiltinPacks(res.builtin);
        setCustomPacks(res.custom);
      })
      .catch(() => {});
  };

  useEffect(() => {
    refreshPackList();
  }, []);

  const loadPack = async (id: string) => {
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const pack = await fetchQuizPack(id);
      setActivePackId(pack.source === 'custom' ? pack.id : null);
      const saved = loadMyPacks().find((p) => p.id === pack.id);
      setActiveEditToken(saved?.editToken ?? null);
      setPackName(pack.name);
      setPackSubtitle(pack.subtitle);
      setPackDescription(pack.description);
      setExtraNamesText((pack.extraSearchNames ?? []).join(', '));
      setItems(pack.items);
      setExpandedId(null);
      setStatusMsg(isSv ? `Laddade "${pack.name}" (${pack.items.filter((i) => i.kind !== 'intro').length} frågor).` : `Loaded "${pack.name}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isSv ? 'Kunde inte ladda batteriet.' : 'Failed to load pack.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (presetPackId) {
      void loadPack(presetPackId);
    }
  }, [presetPackId]);

  const extraSearchNames = useMemo(
    () =>
      extraNamesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [extraNamesText]
  );

  const handleSave = async (asCopy = false) => {
    setErrorMsg(null);
    setStatusMsg(null);
    const validated = validateQuizPackPayload({
      name: packName.trim() || (isSv ? 'Mitt frågebatteri' : 'My Quiz Pack'),
      subtitle: packSubtitle,
      description: packDescription,
      extraSearchNames,
      items,
    });
    if (!validated.ok) {
      setErrorMsg(validated.error);
      return;
    }
    setSaving(true);
    try {
      if (!asCopy && activePackId && activeEditToken) {
        const res = await updateCustomQuizPack(activePackId, activeEditToken, validated.value);
        rememberMyPack({ id: res.pack.id, name: res.pack.name, editToken: activeEditToken });
        setStatusMsg(isSv ? `Uppdaterade "${res.pack.name}" (ID: ${res.pack.id}).` : `Updated "${res.pack.name}".`);
      } else {
        const res = await createCustomQuizPack(validated.value);
        setActivePackId(res.pack.id);
        setActiveEditToken(res.editToken);
        rememberMyPack({ id: res.pack.id, name: res.pack.name, editToken: res.editToken });
        setStatusMsg(isSv ? `Sparade nytt batteri "${res.pack.name}" (ID: ${res.pack.id}).` : `Saved "${res.pack.name}".`);
      }
      setMyPacks(loadMyPacks());
      refreshPackList();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isSv ? 'Kunde inte spara.' : 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportJson = () => {
    const slug = (packName.trim() || 'quiz-pack')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'quiz-pack';
    const data = {
      id: activePackId ?? slug,
      name: packName.trim() || 'Quiz Pack',
      subtitle: packSubtitle,
      description: packDescription,
      ...(extraSearchNames.length > 0 ? { extraSearchNames } : {}),
      items,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (rawText: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const validated = validateQuizPackPayload(parsed);
      if (!validated.ok) {
        setErrorMsg(validated.error);
        return;
      }
      setActivePackId(null);
      setActiveEditToken(null);
      setPackName(validated.value.name);
      setPackSubtitle(validated.value.subtitle);
      setPackDescription(validated.value.description);
      setExtraNamesText(validated.value.extraSearchNames.join(', '));
      setItems(validated.value.items);
      setShowImport(false);
      setImportJson('');
      setStatusMsg(isSv ? `Importerade "${validated.value.name}" (${validated.value.items.length} poster).` : `Imported "${validated.value.name}".`);
    } catch {
      setErrorMsg(isSv ? 'Ogiltig JSON — kontrollera syntaxen.' : 'Invalid JSON.');
    }
  };

  const updateItem = (idx: number, next: LiveQuizItem) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? next : it)));
  };

  const moveItem = (idx: number, dir: -1 | 1) => {
    setItems((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target]!, copy[idx]!];
      return copy;
    });
  };

  const packDrag = useDragReorder({
    items,
    onReorder: setItems,
    getLabel: (item) => {
      if (item.kind === 'geo') {
        const p = peopleById.get(item.personId);
        return p ? loc(p.name, lang) : item.personId;
      }
      return getQuizItemLabel(item) || (isSv ? '(namnlös)' : '(untitled)');
    },
    isSv,
  });

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '8px 10px',
    borderRadius: '9px',
    border: '1px solid #cbd5e1',
    fontSize: '0.86rem',
    color: '#0f172a',
    background: '#fff',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Välj befintligt batteri */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <FolderOpen size={14} />
          {isSv ? 'Välj färdigt frågebatteri (eller bygg ett eget nedan)' : 'Choose a Question Pack'}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '8px' }}>
          {[...builtinPacks, ...customPacks].map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={loading}
              onClick={() => void loadPack(p.id)}
              style={{
                padding: '10px 12px',
                borderRadius: '12px',
                border: '1.5px solid #cbd5e1',
                background: '#f8fafc',
                textAlign: 'left',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '3px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                <span style={{ fontWeight: 800, fontSize: '0.88rem', color: '#0f172a' }}>{p.name}</span>
                <span
                  style={{
                    fontSize: '0.66rem',
                    fontWeight: 800,
                    padding: '1px 6px',
                    borderRadius: '999px',
                    background: p.source === 'builtin' ? '#dbeafe' : '#f3e8ff',
                    color: p.source === 'builtin' ? '#1e40af' : '#6b21a8',
                  }}
                >
                  {p.source === 'builtin' ? (isSv ? 'Inbyggt' : 'Built-in') : (isSv ? 'Eget' : 'Custom')}
                </span>
              </div>
              <div style={{ fontSize: '0.76rem', color: '#475569' }}>
                {p.totalQuestions} {isSv ? 'frågor' : 'questions'}
                {p.subtitle ? ` · ${p.subtitle}` : ''}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '2px' }}>
                {(['true_false', 'confidence', 'portrait', 'match', 'music', 'geo'] as LiveItemKind[]).map((k) => {
                  const cnt = p.countsByKind[k];
                  if (!cnt) return null;
                  return (
                    <span
                      key={k}
                      title={`${getQuizItemKindLabel(k, lang)}: ${cnt}`}
                      style={{
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        padding: '1px 6px',
                        borderRadius: '999px',
                        background: '#e2e8f0',
                        color: '#334155',
                      }}
                    >
                      {KIND_ICONS[k]} {cnt}
                    </span>
                  );
                })}
              </div>
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          <button
            type="button"
            onClick={() => {
              setActivePackId(null);
              setActiveEditToken(null);
              setPackName(isSv ? 'Nytt eget quiz' : 'New Custom Quiz');
              setPackSubtitle('');
              setPackDescription('');
              setExtraNamesText('');
              setItems([]);
              setStatusMsg(null);
              setErrorMsg(null);
            }}
            style={{ padding: '6px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
          >
            <Plus size={13} />
            {isSv ? 'Nytt tomt batteri' : 'New empty pack'}
          </button>
          <button
            type="button"
            onClick={() => setShowImport((v) => !v)}
            style={{ padding: '6px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
          >
            <Upload size={13} />
            {isSv ? 'Importera JSON' : 'Import JSON'}
          </button>
          <button
            type="button"
            disabled={items.length === 0}
            onClick={handleExportJson}
            style={{ padding: '6px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
          >
            <Download size={13} />
            {isSv ? 'Exportera JSON' : 'Export JSON'}
          </button>
          {myPacks.length > 0 && (
            <span style={{ fontSize: '0.72rem', color: '#64748b', alignSelf: 'center' }}>
              {isSv ? `Dina sparade: ${myPacks.length}` : `Saved: ${myPacks.length}`}
            </span>
          )}
        </div>
      </div>

      {showImport && (
        <div style={{ padding: '12px', borderRadius: '12px', background: '#f8fafc', border: '1.5px solid #93c5fd', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
            <span style={{ fontWeight: 800, fontSize: '0.84rem' }}>
              {isSv ? 'Klistra in JSON eller välj en .json-fil' : 'Paste JSON or pick a .json file'}
            </span>
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                file.text().then(handleImportJson).catch(() => setErrorMsg('Could not read file'));
              }}
            />
          </div>
          <textarea
            rows={5}
            value={importJson}
            onChange={(e) => setImportJson(e.target.value)}
            placeholder='{ "name": "Mitt quiz", "items": [ ... ] }'
            style={{ ...inputStyle, fontFamily: 'ui-monospace, monospace', fontSize: '0.78rem' }}
          />
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              onClick={() => handleImportJson(importJson)}
              disabled={!importJson.trim()}
              style={{ padding: '7px 14px', borderRadius: '9px', border: 'none', background: '#2563eb', color: '#fff', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
            >
              {isSv ? 'Läs in JSON' : 'Load JSON'}
            </button>
            <button
              type="button"
              onClick={() => setShowImport(false)}
              style={{ padding: '7px 12px', borderRadius: '9px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}
            >
              {isSv ? 'Avbryt' : 'Cancel'}
            </button>
          </div>
        </div>
      )}

      {/* Metadata + Redigering */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' }}>
        <input
          type="text"
          value={packName}
          onChange={(e) => setPackName(e.target.value)}
          placeholder={isSv ? 'Namn på frågebatteriet' : 'Pack name'}
          style={{ ...inputStyle, fontWeight: 800 }}
        />
        <input
          type="text"
          value={packSubtitle}
          onChange={(e) => setPackSubtitle(e.target.value)}
          placeholder={isSv ? 'Underrubrik (valfritt)' : 'Subtitle (optional)'}
          style={inputStyle}
        />
      </div>

      {/* Lägg till poster + 1-klicks startsidor */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
        <button
          type="button"
          onClick={() => setItems((prev) => insertSectionIntros(prev, packName.trim() || undefined, lang))}
          disabled={items.length === 0}
          style={{
            padding: '6px 11px',
            borderRadius: '9px',
            border: '1.5px solid #93c5fd',
            background: '#eff6ff',
            color: '#1e3a8a',
            fontWeight: 800,
            fontSize: '0.78rem',
            cursor: items.length === 0 ? 'default' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
          }}
        >
          <Sparkles size={13} />
          {isSv ? 'Infoga startsidor inför varje frågetyp' : 'Insert section intros'}
        </button>

        {(['intro', 'true_false', 'confidence', 'portrait', 'match', 'music', 'geo'] as LiveItemKind[]).map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => {
              const next = makeEmptyItem(kind, lang, items);
              setItems((prev) => [...prev, next]);
              setExpandedId(next.id);
            }}
            style={{
              padding: '5px 10px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#fff',
              color: '#0f172a',
              fontWeight: 700,
              fontSize: '0.76rem',
              cursor: 'pointer',
            }}
          >
            + {KIND_ICONS[kind]} {getQuizItemKindLabel(kind, lang)}
          </button>
        ))}
      </div>

      {/* Snabb-knappar för färdiga testfrågor (0 p) */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '5px',
          alignItems: 'center',
          padding: '7px 10px',
          borderRadius: '10px',
          background: '#fffbeb',
          border: '1px solid #fcd34d',
        }}
      >
        <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#92400e', marginRight: '2px' }}>
          🧪 {isSv ? 'Lägg till färdig testfråga (0 p):' : 'Add sample test question (0 pts):'}
        </span>
        {(['true_false', 'confidence', 'portrait', 'match', 'music', 'geo'] as Array<Exclude<LiveItemKind, 'intro'>>).map(
          (kind) => (
            <button
              key={`test-${kind}`}
              type="button"
              onClick={() => {
                const fallbackId = peopleById.has('Q302') ? 'Q302' : (allPeople[0]?.id ?? 'Q302');
                const sample = createSampleTestItem(kind, lang, fallbackId);
                setItems((prev) => [sample, ...prev]);
                setExpandedId(sample.id);
              }}
              style={{
                padding: '4px 8px',
                borderRadius: '7px',
                border: '1px solid #f59e0b',
                background: '#fff',
                color: '#92400e',
                fontWeight: 700,
                fontSize: '0.72rem',
                cursor: 'pointer',
              }}
            >
              + {KIND_ICONS[kind]} {getQuizItemKindLabel(kind, lang)}
            </button>
          )
        )}
      </div>

      {/* Spellista */}
      <div
        ref={packDrag.setContainerEl}
        style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '440px', overflowY: 'auto', paddingRight: '4px' }}
      >
        {items.length === 0 ? (
          <div style={{ padding: '18px', textAlign: 'center', borderRadius: '12px', border: '1.5px dashed #cbd5e1', color: '#64748b', fontSize: '0.86rem' }}>
            {isSv
              ? 'Välj ett färdigt batteri ovan eller klicka på + för att börja bygga ett eget.'
              : 'Pick a pack above or click + to add questions.'}
          </div>
        ) : (
          items.map((item, idx) => {
            const isExpanded = expandedId === item.id;
            const label =
              item.kind === 'geo'
                ? (() => {
                    const p = peopleById.get(item.personId);
                    return p ? `${loc(p.name, lang)} (${item.personId})` : item.personId;
                  })()
                : getQuizItemLabel(item) || (isSv ? '(namnlös)' : '(untitled)');

            const isTestItem = item.kind !== 'intro' && Boolean(item.isTest);
            return (
              <div
                key={item.id}
                data-reorder-idx={idx}
                style={{
                  flexShrink: 0,
                  borderRadius: '10px',
                  border: `1.5px solid ${item.kind === 'intro' ? '#93c5fd' : isTestItem ? '#f59e0b' : '#cbd5e1'}`,
                  background: item.kind === 'intro' ? '#eff6ff' : isTestItem ? '#fffbeb' : '#fff',
                  overflow: 'hidden',
                  ...packDrag.getRowStyle(idx, items.length),
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px' }}>
                  {packDrag.renderHandle(idx)}
                  <span style={{ fontSize: '0.86rem' }}>{KIND_ICONS[item.kind]}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedId(isExpanded ? null : item.id);
                      setPersonQuery('');
                    }}
                    style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 'none', background: 'none', padding: 0, cursor: 'pointer' }}
                  >
                    <div style={{ fontWeight: 800, fontSize: '0.84rem', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {isTestItem && (
                        <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', background: '#fef3c7', border: '1px solid #f59e0b', color: '#92400e', flexShrink: 0 }}>
                          🧪 {isSv ? 'Testfråga (0 p)' : 'Test (0 pts)'}
                        </span>
                      )}
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
                    </div>
                    <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700 }}>
                      {getQuizItemKindLabel(item.kind, lang)}
                      {item.kind === 'intro' ? ` · ${item.introFor}${item.backgroundUrl ? ' · 🖼️' : ''}` : ''}
                      {item.kind === 'true_false'
                        ? ` · ${item.answer ? (isSv ? '✓ Sant' : '✓ True') : (isSv ? '✗ Falskt' : '✗ False')} · ${item.points ?? DEFAULT_TRUE_FALSE_POINTS} p${item.timeLimitSec === null ? (isSv ? ' · Ingen timer' : ' · No timer') : ` · ${item.timeLimitSec ?? DEFAULT_TRUE_FALSE_SECONDS} s`}`
                        : ''}
                    </div>
                  </button>

                  {item.kind !== 'intro' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (item.isTest) {
                          const { isTest: _omit, ...rest } = item;
                          updateItem(idx, rest as LiveQuizItem);
                        } else {
                          updateItem(idx, { ...item, isTest: true } as LiveQuizItem);
                        }
                      }}
                      title={isSv ? 'Markera som testfråga (0 riktiga poäng)' : 'Mark as test question (0 real points)'}
                      style={{
                        border: `1px solid ${isTestItem ? '#f59e0b' : '#cbd5e1'}`,
                        background: isTestItem ? '#fef3c7' : '#fff',
                        color: isTestItem ? '#92400e' : '#64748b',
                        borderRadius: '7px',
                        padding: '3px 7px',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      🧪 {isSv ? 'Test' : 'Test'}
                    </button>
                  )}

                  <button type="button" disabled={idx === 0} onClick={() => moveItem(idx, -1)} style={{ border: '1px solid #e2e8f0', background: '#fff', borderRadius: '6px', padding: '3px', cursor: idx === 0 ? 'default' : 'pointer' }}>
                    <ArrowUp size={13} />
                  </button>
                  <button type="button" disabled={idx === items.length - 1} onClick={() => moveItem(idx, 1)} style={{ border: '1px solid #e2e8f0', background: '#fff', borderRadius: '6px', padding: '3px', cursor: idx === items.length - 1 ? 'default' : 'pointer' }}>
                    <ArrowDown size={13} />
                  </button>
                  <button type="button" onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))} style={{ border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', borderRadius: '6px', padding: '3px', cursor: 'pointer' }}>
                    <Trash2 size={13} />
                  </button>
                </div>

                {isExpanded && (
                  <div style={{ padding: '10px', borderTop: '1px solid #e2e8f0', background: '#fff', display: 'flex', flexDirection: 'column', gap: '7px' }}>
                    {item.kind === 'intro' && (
                      <>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                          <select
                            value={item.introFor}
                            onChange={(e) => {
                              const nextFor = e.target.value as IntroTarget;
                              const def = buildDefaultIntro(nextFor, lang);
                              updateItem(idx, { ...item, introFor: nextFor, eyebrow: def.eyebrow, title: def.title, body: def.body, bullets: def.bullets });
                            }}
                            style={inputStyle}
                          >
                            <option value="quiz">{isSv ? 'Hela quizet (Välkomstsida)' : 'Whole quiz welcome'}</option>
                            <option value="geo">Livslinjen (Geo)</option>
                            <option value="music">Musikquiz</option>
                            <option value="confidence">Intervallgissning</option>
                            <option value="portrait">Vem är det?</option>
                            <option value="match">Para ihop</option>
                            <option value="true_false">{isSv ? 'Sant eller falskt' : 'True or False'}</option>
                            <option value="custom">{isSv ? 'Egen sektion' : 'Custom section'}</option>
                          </select>
                          <input
                            type="text"
                            value={item.eyebrow ?? ''}
                            onChange={(e) => updateItem(idx, { ...item, eyebrow: e.target.value })}
                            placeholder="Överrubrik (t.ex. ROND 1)"
                            style={inputStyle}
                          />
                        </div>
                        <input
                          type="text"
                          value={item.title}
                          onChange={(e) => updateItem(idx, { ...item, title: e.target.value })}
                          placeholder="Rubrik"
                          style={{ ...inputStyle, fontWeight: 700 }}
                        />
                        <textarea
                          rows={2}
                          value={item.body}
                          onChange={(e) => updateItem(idx, { ...item, body: e.target.value })}
                          placeholder="Förklarande text eller temahälsning..."
                          style={inputStyle}
                        />
                        <textarea
                          rows={3}
                          value={(item.bullets ?? []).join('\n')}
                          onChange={(e) => updateItem(idx, { ...item, bullets: e.target.value.split('\n').filter(Boolean) })}
                          placeholder="Regelpunkter (en per rad)"
                          style={inputStyle}
                        />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '8px', borderRadius: '9px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                          <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155' }}>
                            🖼️ {isSv ? 'Bakgrundsbild (högupplöst, valfritt)' : 'Background image (high-res, optional)'}
                          </div>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                            <input
                              type="text"
                              value={item.backgroundUrl ?? ''}
                              onChange={(e) => {
                                setIntroUploadError(null);
                                const val = e.target.value.trim();
                                if (val) {
                                  updateItem(idx, { ...item, backgroundUrl: val });
                                } else {
                                  const { backgroundUrl: _omit, ...rest } = item;
                                  updateItem(idx, rest);
                                }
                              }}
                              placeholder={isSv ? 'https://... eller ladda upp bild →' : 'https://... or upload image →'}
                              style={{ ...inputStyle, flex: 1, minWidth: '180px' }}
                            />
                            <label
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '7px 10px',
                                borderRadius: '8px',
                                border: '1px solid #93c5fd',
                                background: '#eff6ff',
                                color: '#1e3a8a',
                                fontWeight: 800,
                                fontSize: '0.76rem',
                                cursor: uploadingIntroId === item.id ? 'wait' : 'pointer',
                                flexShrink: 0,
                              }}
                            >
                              <span>
                                {uploadingIntroId === item.id
                                  ? isSv ? 'Laddar upp...' : 'Uploading...'
                                  : isSv ? '📷 Ladda upp' : '📷 Upload'}
                              </span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                style={{ display: 'none' }}
                                disabled={uploadingIntroId === item.id}
                                onChange={async (e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = '';
                                  if (!file) return;
                                  setIntroUploadError(null);
                                  setUploadingIntroId(item.id);
                                  try {
                                    const res = await uploadQuizImage(file);
                                    updateItem(idx, { ...item, backgroundUrl: res.url });
                                  } catch (err) {
                                    setIntroUploadError(
                                      err instanceof Error
                                        ? err.message
                                        : isSv
                                          ? 'Kunde inte ladda upp bilden.'
                                          : 'Failed to upload image.'
                                    );
                                  } finally {
                                    setUploadingIntroId(null);
                                  }
                                }}
                              />
                            </label>
                            {item.backgroundUrl && (
                              <button
                                type="button"
                                onClick={() => {
                                  setIntroUploadError(null);
                                  const { backgroundUrl: _omit, ...rest } = item;
                                  updateItem(idx, rest);
                                }}
                                style={{
                                  padding: '7px 9px',
                                  borderRadius: '8px',
                                  border: '1px solid #fecaca',
                                  background: '#fef2f2',
                                  color: '#b91c1c',
                                  fontWeight: 700,
                                  fontSize: '0.74rem',
                                  cursor: 'pointer',
                                  flexShrink: 0,
                                }}
                              >
                                {isSv ? 'Ta bort' : 'Remove'}
                              </button>
                            )}
                          </div>
                          {introUploadError && (
                            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#b91c1c' }}>
                              {introUploadError}
                            </div>
                          )}
                          {item.backgroundUrl && (
                            <div
                              style={{
                                position: 'relative',
                                height: '120px',
                                borderRadius: '10px',
                                overflow: 'hidden',
                                background: '#070b14',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '10px',
                              }}
                            >
                              <img
                                src={item.backgroundUrl}
                                alt=""
                                style={{
                                  position: 'absolute',
                                  inset: 0,
                                  width: '100%',
                                  height: '100%',
                                  objectFit: 'cover',
                                  objectPosition: 'center',
                                }}
                              />
                              <div
                                style={{
                                  position: 'relative',
                                  zIndex: 1,
                                  maxWidth: '90%',
                                  padding: '10px 16px',
                                  borderRadius: '12px',
                                  background: 'linear-gradient(160deg, rgba(15, 20, 32, 0.74) 0%, rgba(9, 13, 24, 0.84) 100%)',
                                  backdropFilter: 'blur(14px) saturate(130%)',
                                  WebkitBackdropFilter: 'blur(14px) saturate(130%)',
                                  border: '1px solid rgba(255, 255, 255, 0.24)',
                                  textAlign: 'center',
                                  color: '#fff',
                                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
                                }}
                              >
                                <div style={{ fontSize: '0.62rem', fontWeight: 800, color: '#fbbf24', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                                  {item.eyebrow || (isSv ? 'NÄSTA MOMENT' : 'UP NEXT')}
                                </div>
                                <div style={{ fontSize: '0.92rem', fontWeight: 900, lineHeight: 1.2, marginTop: '2px' }}>
                                  {item.title || (isSv ? 'Rubrik' : 'Title')}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    {item.kind === 'true_false' && (
                      <>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', background: '#f1f5f9', padding: '3px', borderRadius: '9px' }}>
                            {(['statement', 'quote'] as TrueFalseStyle[]).map((st) => {
                              const active = (item.style ?? 'statement') === st;
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() => updateItem(idx, { ...item, style: st })}
                                  style={{
                                    padding: '6px 8px',
                                    borderRadius: '7px',
                                    border: 'none',
                                    background: active ? '#fff' : 'transparent',
                                    color: active ? '#0f172a' : '#64748b',
                                    fontWeight: active ? 800 : 600,
                                    fontSize: '0.78rem',
                                    boxShadow: active ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                                    cursor: 'pointer',
                                  }}
                                >
                                  {st === 'statement'
                                    ? isSv ? 'Påstående' : 'Statement'
                                    : isSv ? '❝ Citat' : '❝ Quote'}
                                </button>
                              );
                            })}
                          </div>

                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
                            <button
                              type="button"
                              onClick={() => updateItem(idx, { ...item, answer: true })}
                              style={{
                                padding: '6px 10px',
                                borderRadius: '9px',
                                border: `1.5px solid ${item.answer ? '#16a34a' : '#cbd5e1'}`,
                                background: item.answer ? '#dcfce7' : '#fff',
                                color: item.answer ? '#166534' : '#475569',
                                fontWeight: 800,
                                fontSize: '0.8rem',
                                cursor: 'pointer',
                              }}
                            >
                              ✓ {isSv ? 'Sant' : 'True'}
                            </button>
                            <button
                              type="button"
                              onClick={() => updateItem(idx, { ...item, answer: false })}
                              style={{
                                padding: '6px 10px',
                                borderRadius: '9px',
                                border: `1.5px solid ${!item.answer ? '#dc2626' : '#cbd5e1'}`,
                                background: !item.answer ? '#fee2e2' : '#fff',
                                color: !item.answer ? '#991b1b' : '#475569',
                                fontWeight: 800,
                                fontSize: '0.8rem',
                                cursor: 'pointer',
                              }}
                            >
                              ✗ {isSv ? 'Falskt' : 'False'}
                            </button>
                          </div>
                        </div>

                        <textarea
                          rows={2}
                          value={item.statement}
                          onChange={(e) => updateItem(idx, { ...item, statement: e.target.value })}
                          placeholder={
                            item.style === 'quote'
                              ? isSv ? 'Skriv citatet här...' : 'Enter the quote...'
                              : isSv ? 'Skriv påståendet här...' : 'Enter the statement...'
                          }
                          style={inputStyle}
                        />

                        <input
                          type="text"
                          value={item.attribution ?? ''}
                          onChange={(e) => updateItem(idx, { ...item, attribution: e.target.value })}
                          placeholder={
                            item.style === 'quote'
                              ? isSv ? 'Vem tillskrivs citatet? (valfritt, t.ex. Albert Einstein)' : 'Attribution (optional)'
                              : isSv ? 'Kategori / källa (valfritt, t.ex. Geografi)' : 'Category / source (optional)'
                          }
                          style={inputStyle}
                        />

                        <div style={{ display: 'grid', gridTemplateColumns: '110px 140px 1fr', gap: '6px', alignItems: 'end' }}>
                          <label style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '0.7rem', fontWeight: 800, color: '#475569' }}>
                            <span>{isSv ? 'Poäng' : 'Points'}</span>
                            <input
                              type="number"
                              min={MIN_TRUE_FALSE_POINTS}
                              max={MAX_TRUE_FALSE_POINTS}
                              value={item.points ?? DEFAULT_TRUE_FALSE_POINTS}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                updateItem(idx, {
                                  ...item,
                                  points: Number.isFinite(n)
                                    ? Math.min(MAX_TRUE_FALSE_POINTS, Math.max(MIN_TRUE_FALSE_POINTS, Math.round(n)))
                                    : DEFAULT_TRUE_FALSE_POINTS,
                                });
                              }}
                              placeholder={isSv ? 'Poäng' : 'Points'}
                              style={inputStyle}
                            />
                          </label>
                          <label style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '0.7rem', fontWeight: 800, color: '#475569' }}>
                            <span>{isSv ? 'Tid (s, tom = ingen)' : 'Time (s, empty = none)'}</span>
                            <input
                              type="number"
                              min={0}
                              max={300}
                              value={item.timeLimitSec === null ? '' : (item.timeLimitSec ?? DEFAULT_TRUE_FALSE_SECONDS)}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                if (!raw || Number(raw) <= 0) {
                                  updateItem(idx, { ...item, timeLimitSec: null });
                                } else {
                                  updateItem(idx, { ...item, timeLimitSec: Math.min(300, Math.max(5, Math.round(Number(raw)))) });
                                }
                              }}
                              placeholder={isSv ? 'Ingen timer' : 'No timer'}
                              style={inputStyle}
                            />
                          </label>
                          <label style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '0.7rem', fontWeight: 800, color: '#475569' }}>
                            <span>{isSv ? 'Förklaring vid facit (valfritt)' : 'Explanation on reveal (optional)'}</span>
                            <input
                              type="text"
                              value={item.explanation ?? ''}
                              onChange={(e) => updateItem(idx, { ...item, explanation: e.target.value })}
                              placeholder={isSv ? 'Kort fakta som visas vid facit...' : 'Short fact shown on reveal...'}
                              style={inputStyle}
                            />
                          </label>
                        </div>
                      </>
                    )}

                    {item.kind === 'confidence' && (
                      <>
                        <input
                          type="text"
                          value={item.prompt}
                          onChange={(e) => updateItem(idx, { ...item, prompt: e.target.value })}
                          placeholder="Fråga..."
                          style={inputStyle}
                        />
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                          <input type="number" value={item.answer} onChange={(e) => updateItem(idx, { ...item, answer: Number(e.target.value) })} placeholder="Facit" style={inputStyle} />
                          <input type="text" value={item.unit} onChange={(e) => updateItem(idx, { ...item, unit: e.target.value })} placeholder="Enhet" style={inputStyle} />
                          <input type="number" value={item.timeLimitSec ?? 45} onChange={(e) => updateItem(idx, { ...item, timeLimitSec: Number(e.target.value) || null })} placeholder="Sekunder" style={inputStyle} />
                        </div>
                        <input type="text" value={item.explanation ?? ''} onChange={(e) => updateItem(idx, { ...item, explanation: e.target.value })} placeholder="Förklaring vid facit (valfritt)" style={inputStyle} />
                      </>
                    )}

                    {item.kind === 'portrait' && (
                      <>
                        <div style={{ position: 'relative' }}>
                          <input
                            type="text"
                            value={personQuery}
                            onChange={(e) => setPersonQuery(e.target.value)}
                            placeholder={isSv ? 'Snabbvälj från Livslinjen (8 072 personer)...' : 'Pick from Livslinjen...'}
                            style={inputStyle}
                          />
                          {personSuggestions.length > 0 && (
                            <div style={{ position: 'absolute', left: 0, right: 0, top: '100%', zIndex: 20, background: '#fff', border: '1px solid #93c5fd', borderRadius: '9px', maxHeight: '150px', overflowY: 'auto', boxShadow: '0 8px 20px rgba(0,0,0,0.12)' }}>
                              {personSuggestions.map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => {
                                    const lifespan = p.deathDate ? `${p.birthDate.year}–${p.deathDate.year}` : `${p.birthDate.year}–`;
                                    updateItem(idx, {
                                      ...item,
                                      personId: p.id,
                                      name: loc(p.name, lang),
                                      lifespan,
                                      imageUrl: p.image?.thumb ?? item.imageUrl,
                                    });
                                    setPersonQuery('');
                                  }}
                                  style={{ width: '100%', textAlign: 'left', padding: '7px 10px', border: 'none', borderBottom: '1px solid #f1f5f9', background: '#fff', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 700 }}
                                >
                                  {loc(p.name, lang)} ({p.id})
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 80px', gap: '6px' }}>
                          <input type="text" value={item.name} onChange={(e) => updateItem(idx, { ...item, name: e.target.value })} placeholder="Namn" style={inputStyle} />
                          <input type="text" value={item.lifespan} onChange={(e) => updateItem(idx, { ...item, lifespan: e.target.value })} placeholder="1879–1955 el. 1947–" style={inputStyle} />
                          <input type="number" value={item.stepDurationSec ?? 15} onChange={(e) => updateItem(idx, { ...item, stepDurationSec: Number(e.target.value) || null })} placeholder="s/steg" style={inputStyle} />
                        </div>
                        <input type="text" value={item.imageUrl} onChange={(e) => updateItem(idx, { ...item, imageUrl: e.target.value })} placeholder="Bild-URL (https://...)" style={inputStyle} />
                        {[0, 1, 2].map((cIdx) => (
                          <input
                            key={cIdx}
                            type="text"
                            value={item.clues[cIdx]}
                            onChange={(e) => {
                              const nextClues = [...item.clues] as [string, string, string];
                              nextClues[cIdx] = e.target.value;
                              updateItem(idx, { ...item, clues: nextClues });
                            }}
                            placeholder={`Ledtråd ${cIdx + 1} (Steg ${cIdx + 1})`}
                            style={inputStyle}
                          />
                        ))}
                        <input type="text" value={item.summary} onChange={(e) => updateItem(idx, { ...item, summary: e.target.value })} placeholder="Kort sammanfattning vid facit" style={inputStyle} />
                      </>
                    )}

                    {item.kind === 'geo' && (
                      <div style={{ position: 'relative' }}>
                        <input
                          type="text"
                          value={personQuery}
                          onChange={(e) => setPersonQuery(e.target.value)}
                          placeholder={isSv ? 'Sök person i Livslinjen...' : 'Search person...'}
                          style={inputStyle}
                        />
                        {personSuggestions.length > 0 && (
                          <div style={{ background: '#fff', border: '1px solid #93c5fd', borderRadius: '9px', maxHeight: '150px', overflowY: 'auto', marginTop: '4px' }}>
                            {personSuggestions.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => {
                                  updateItem(idx, { ...item, personId: p.id, isLiving: !p.deathDate });
                                  setPersonQuery('');
                                }}
                                style={{ width: '100%', textAlign: 'left', padding: '7px 10px', border: 'none', borderBottom: '1px solid #f1f5f9', background: '#fff', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 700 }}
                              >
                                {loc(p.name, lang)} ({p.id})
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {item.kind === 'music' && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '6px' }}>
                        <input type="text" value={item.title} onChange={(e) => updateItem(idx, { ...item, title: e.target.value })} placeholder="Låttitel" style={inputStyle} />
                        <input type="text" value={item.artist} onChange={(e) => updateItem(idx, { ...item, artist: e.target.value })} placeholder="Artist" style={inputStyle} />
                        <input type="text" value={item.part1File ?? ''} onChange={(e) => updateItem(idx, { ...item, part1File: e.target.value })} placeholder="1A.mp3" style={inputStyle} />
                        <input type="text" value={item.part2File ?? ''} onChange={(e) => updateItem(idx, { ...item, part2File: e.target.value })} placeholder="1B.mp3" style={inputStyle} />
                      </div>
                    )}

                    {item.kind === 'match' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.8rem', color: '#475569' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 90px', gap: '6px' }}>
                          <input
                            type="text"
                            value={item.title}
                            onChange={(e) => updateItem(idx, { ...item, title: e.target.value })}
                            placeholder="Titel"
                            style={{ ...inputStyle, fontWeight: 700 }}
                          />
                          <input
                            type="text"
                            value={item.subtitle}
                            onChange={(e) => updateItem(idx, { ...item, subtitle: e.target.value })}
                            placeholder="Underrubrik"
                            style={inputStyle}
                          />
                          <input
                            type="number"
                            value={item.timeLimitSec ?? 60}
                            onChange={(e) => updateItem(idx, { ...item, timeLimitSec: Number(e.target.value) || null })}
                            placeholder="Sekunder"
                            style={inputStyle}
                          />
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155' }}>
                            {isSv ? `Par (${item.pairs.length})` : `Pairs (${item.pairs.length})`}
                          </div>
                          {item.pairs.map((pair, pIdx) => (
                            <div
                              key={pair.id}
                              style={{ display: 'grid', gridTemplateColumns: '1fr 86px 1fr 1fr auto', gap: '5px', alignItems: 'center' }}
                            >
                              <input
                                type="text"
                                value={pair.name}
                                onChange={(e) => {
                                  const pairs = item.pairs.map((p, i) => (i === pIdx ? { ...p, name: e.target.value } : p));
                                  updateItem(idx, { ...item, pairs });
                                }}
                                placeholder="Namn"
                                style={inputStyle}
                              />
                              <input
                                type="text"
                                value={pair.lifespan}
                                onChange={(e) => {
                                  const pairs = item.pairs.map((p, i) => (i === pIdx ? { ...p, lifespan: e.target.value } : p));
                                  updateItem(idx, { ...item, pairs });
                                }}
                                placeholder="År"
                                style={inputStyle}
                              />
                              <input
                                type="text"
                                value={pair.workLabel}
                                onChange={(e) => {
                                  const pairs = item.pairs.map((p, i) => (i === pIdx ? { ...p, workLabel: e.target.value } : p));
                                  updateItem(idx, { ...item, pairs });
                                }}
                                placeholder="Verk"
                                style={inputStyle}
                              />
                              <input
                                type="text"
                                value={pair.imageUrl}
                                onChange={(e) => {
                                  const pairs = item.pairs.map((p, i) => (i === pIdx ? { ...p, imageUrl: e.target.value } : p));
                                  updateItem(idx, { ...item, pairs });
                                }}
                                placeholder="Bild-URL (https://...)"
                                style={inputStyle}
                              />
                              <button
                                type="button"
                                disabled={item.pairs.length <= 2}
                                onClick={() => {
                                  if (item.pairs.length <= 2) return;
                                  updateItem(idx, { ...item, pairs: item.pairs.filter((_, i) => i !== pIdx) });
                                }}
                                title={isSv ? 'Ta bort par' : 'Remove pair'}
                                style={{ border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', borderRadius: '6px', padding: '5px', cursor: item.pairs.length <= 2 ? 'default' : 'pointer', opacity: item.pairs.length <= 2 ? 0.4 : 1 }}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          ))}
                          <div>
                            <button
                              type="button"
                              onClick={() => {
                                const pid = `p-${Date.now().toString(36)}-${item.pairs.length + 1}`;
                                updateItem(idx, {
                                  ...item,
                                  pairs: [...item.pairs, { id: pid, name: '', lifespan: '', imageUrl: '', workLabel: '' }],
                                });
                              }}
                              style={{ padding: '4px 9px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontWeight: 700, fontSize: '0.74rem', cursor: 'pointer' }}
                            >
                              + {isSv ? 'Lägg till par' : 'Add pair'}
                            </button>
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155' }}>
                            {isSv ? 'Villospår (ett per rad, valfritt)' : 'Distractors (one per line, optional)'}
                          </div>
                          <textarea
                            rows={2}
                            value={(item.distractors ?? []).map((d) => d.workLabel).join('\n')}
                            onChange={(e) => {
                              const lines = e.target.value
                                .split('\n')
                                .map((l) => l.trim())
                                .filter(Boolean);
                              const distractors = lines.map((workLabel, dIdx) => ({
                                workId: item.distractors?.[dIdx]?.workId || `fake-${dIdx + 1}`,
                                workLabel,
                              }));
                              updateItem(idx, { ...item, distractors });
                            }}
                            placeholder={isSv ? 't.ex. Scarface\nI Will Survive' : 'e.g. Scarface'}
                            style={inputStyle}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      {packDrag.dragOverlay}

      {errorMsg && (
        <div style={{ padding: '8px 12px', borderRadius: '9px', background: '#fef2f2', color: '#991b1b', fontSize: '0.82rem', fontWeight: 700 }}>
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div style={{ padding: '8px 12px', borderRadius: '9px', background: '#f0fdf4', color: '#166534', fontSize: '0.82rem', fontWeight: 700 }}>
          ✓ {statusMsg}
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center' }}>
        <button
          type="button"
          disabled={saving || items.length === 0}
          onClick={() => void handleSave(false)}
          style={{
            padding: '9px 14px',
            borderRadius: '10px',
            border: '1.5px solid #cbd5e1',
            background: '#fff',
            color: '#0f172a',
            fontWeight: 800,
            fontSize: '0.84rem',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <Save size={14} />
          {saving ? (isSv ? 'Sparar...' : 'Saving...') : activePackId && activeEditToken ? (isSv ? 'Uppdatera batteri' : 'Update Pack') : isSv ? 'Spara i databas' : 'Save Pack'}
        </button>

        <button
          type="button"
          disabled={creating || items.length === 0}
          onClick={() =>
            void onStartPackRoom({
              name: packName.trim() || (isSv ? 'Live Quiz' : 'Live Quiz'),
              items,
              extraSearchNames,
            })
          }
          style={{
            padding: '11px 20px',
            borderRadius: '12px',
            border: 'none',
            background: items.length === 0 ? '#94a3b8' : 'linear-gradient(135deg, #1e3a8a, #2563eb)',
            color: '#fff',
            fontWeight: 900,
            fontSize: '0.94rem',
            cursor: items.length === 0 ? 'default' : 'pointer',
          }}
        >
          {creating ? (isSv ? 'Skapar rum...' : 'Creating...') : isSv ? '🚀 Starta Live-rum med batteriet' : '🚀 Host Live Room'}
        </button>
      </div>
    </div>
  );
};
