import Link from "next/link";

const footerLinks = {
  Product: [
    { name: "Features", href: "/#features" },
    { name: "Installation", href: "/docs" },
  ],
  Resources: [
    { name: "GitHub", href: "https://github.com/sagarjcoder/workly" },
    { name: "API reference", href: "/swagger-ui/" },
  ],
  Project: [
    { name: "Third-party notices", href: "/third-party-notices.txt" },
    { name: "Report an issue", href: "https://github.com/sagarjcoder/workly/issues" },
    { name: "MIT License", href: "https://github.com/sagarjcoder/workly/blob/main/LICENSE" },
  ],
};

export function Footer() {
  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
          <div className="col-span-2 lg:col-span-1">
            <Link href="/" className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary">
                <span className="text-sm font-bold text-primary-foreground">W</span>
              </div>
              <span className="text-xl font-bold tracking-tight text-foreground">Workly</span>
            </Link>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              Free, open-source project management. Self-hosted with full data ownership.
            </p>
          </div>
          {Object.entries(footerLinks).map(([category, links]) => (
            <div key={category}>
              <h3 className="text-sm font-semibold text-foreground">{category}</h3>
              <ul className="mt-4 space-y-3">
                {links.map((link) => (
                  <li key={link.name}>
                    <Link
                      href={link.href}
                      className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {link.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-border pt-8 md:flex-row">
          <p className="text-sm text-muted-foreground">
            &copy; {new Date().getFullYear()} Workly contributors.
          </p>
        </div>
      </div>
    </footer>
  );
}
