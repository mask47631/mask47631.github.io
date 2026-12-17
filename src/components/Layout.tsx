import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { APP_VERSION } from '../lib/version';

type Props = {
  home?: boolean;
  /** 宽屏布局：工具需要更大空间时使用 */
  wide?: boolean;
  children: ReactNode;
};

const REPO_URL = 'https://github.com/mask47631/mask47631.github.io';

/** 站名，后面跟着版本号 */
const brand = (
  <>
    Mask47631网页工具箱
    <span className="version">v{APP_VERSION}</span>
  </>
);

export default function Layout({ home = false, wide = false, children }: Props) {
  return (
    <>
      <header className={wide ? 'site-header container-wide' : 'site-header'}>
        {home ? (
          <h1 className="brand">{brand}</h1>
        ) : (
          <Link className="brand" to="/">
            {brand}
          </Link>
        )}
        <a
          className="github-link"
          href={REPO_URL}
          target="_blank"
          rel="noopener"
          aria-label="GitHub 仓库"
        >
          <svg viewBox="0 0 16 16" width="22" height="22" fill="currentColor" aria-hidden="true">
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
          </svg>
        </a>
      </header>
      <main className={wide ? 'container container-wide' : 'container'}>{children}</main>
    </>
  );
}
