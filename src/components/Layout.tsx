import type { ReactNode } from 'react';
import { Link } from 'react-router';

type Props = {
  home?: boolean;
  children: ReactNode;
};

export default function Layout({ home = false, children }: Props) {
  return (
    <>
      <header className="site-header">
        {home ? (
          <h1 className="brand">Mask47631网页工具箱</h1>
        ) : (
          <Link className="brand" to="/">
            Mask47631网页工具箱
          </Link>
        )}
      </header>
      <main className="container">{children}</main>
    </>
  );
}
