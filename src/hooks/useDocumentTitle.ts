import { useEffect } from 'react';

export const DEFAULT_DOCUMENT_TITLE = 'Ante Quiz';
export const MUSIC_QUIZ_DOCUMENT_TITLE = 'Ante Quiz';

export function useMusicDocumentTitle(isMusic: boolean): void {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = isMusic ? MUSIC_QUIZ_DOCUMENT_TITLE : DEFAULT_DOCUMENT_TITLE;
    return () => {
      document.title = DEFAULT_DOCUMENT_TITLE;
    };
  }, [isMusic]);
}
