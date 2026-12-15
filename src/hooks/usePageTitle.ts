import { useEffect } from 'react';

const SITE_NAME = 'Mask47631网页工具箱';

export function usePageTitle(title?: string): void {
  useEffect(() => {
    document.title = title ? `${title} - ${SITE_NAME}` : SITE_NAME;
  }, [title]);
}
