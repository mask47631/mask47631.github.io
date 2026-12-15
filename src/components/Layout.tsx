import type { ReactNode } from 'react';
import { Link } from 'react-router';

type Props = {
  home?: boolean;
  /** 宽屏布局：工具需要更大空间时使用 */
  wide?: boolean;
  children: ReactNode;
};

export default function Layout({ home = false, wide = false, children }: Props) {
  return (
    <>
      <header className={wide ? 'site-header container-wide' : 'site-header'}>
        {home ? (
          <h1 className="brand">Mask47631网页工具箱</h1>
        ) : (
          <Link className="brand" to="/">
            Mask47631网页工具箱
          </Link>
        )}
      </header>
      <main className={wide ? 'container container-wide' : 'container'}>{children}</main>
    </>
  );
}
