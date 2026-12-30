import Link from "next/link";
import type { ReactNode } from "react";

export const REPOSITORY = "https://github.com/sagarjcoder/workly";

export function PublicFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <nav className="public-nav public-pad" aria-label="Main">
        <Link href="/" className="flex items-center gap-2.5 text-base font-semibold text-white">
          <span className="brand-mark">W</span>
          Workly
        </Link>
        <Link href="/docs" className="wide-only">Installation docs</Link>
        <a href={REPOSITORY} className="wide-only">GitHub</a>
        <span className="flex-1" />
        <Link href="/login" className="font-medium">Log in</Link>
        <Link href="/register" className="btn btn-light">Create account</Link>
      </nav>
      <main>{children}</main>
      <footer className="public-foot public-pad">
        <a href={`${REPOSITORY}/blob/main/LICENSE`}>Workly, MIT License</a>
        <span className="flex-1" />
        <Link href="/docs">Installation docs</Link>
        <a href="/swagger-ui/">API reference</a>
        <a href={REPOSITORY}>GitHub</a>
        <a href={`${REPOSITORY}/issues`}>Report an issue</a>
        <a href="/third-party-notices.txt">Licenses</a>
        <Link href="/login">Log in</Link>
      </footer>
    </>
  );
}
