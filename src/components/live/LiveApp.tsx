import React, { useMemo } from 'react';
import type { Lang, Person } from '../../types/person.ts';
import type { LiveRoute } from '../../engine/liveClient.ts';
import { LiveHubView } from './LiveHubView.tsx';
import { LiveBigScreenView } from './LiveBigScreenView.tsx';
import { LiveHostView } from './LiveHostView.tsx';
import { LiveTeamView } from './LiveTeamView.tsx';

interface LiveAppProps {
  route: LiveRoute;
  allPeople: Person[];
  lang: Lang;
  onToggleLang: () => void;
  onNavigate: (path: string) => void;
  onExitLive: () => void;
}

export const LiveApp: React.FC<LiveAppProps> = ({
  route,
  allPeople,
  lang,
  onToggleLang,
  onNavigate,
  onExitLive,
}) => {
  const peopleById = useMemo(() => new Map(allPeople.map((p) => [p.id, p])), [allPeople]);

  if (route.view === 'hub') {
    return (
      <LiveHubView
        allPeople={allPeople}
        lang={lang}
        presetQuizId={route.presetQuizId}
        onToggleLang={onToggleLang}
        onNavigate={onNavigate}
        onExitLive={onExitLive}
      />
    );
  }

  if (route.view === 'screen') {
    return (
      <LiveBigScreenView
        code={route.code}
        peopleById={peopleById}
        lang={lang}
        onToggleLang={onToggleLang}
      />
    );
  }

  if (route.view === 'host') {
    return (
      <LiveHostView
        code={route.code}
        tokenFromUrl={route.tokenFromUrl}
        peopleById={peopleById}
        lang={lang}
        onToggleLang={onToggleLang}
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <LiveTeamView
      code={route.code}
      allPeople={allPeople}
      peopleById={peopleById}
      lang={lang}
      onToggleLang={onToggleLang}
      onNavigate={onNavigate}
    />
  );
};
