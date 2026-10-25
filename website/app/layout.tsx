import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Donor Mate | Blood donation, closer to care",
  description:
    "A community platform to connect blood donors, people in need, and care organizations across India.",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: "/icon.svg",
    apple: "/icon.svg",
  },
};

const links = [
  { href: "/find-donors", label: "Find donors" },
  { href: "/request", label: "Request blood" },
  { href: "/about", label: "How it works" },
];

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-IN">
      <body>
        <header className="site-header">
          <div className="header-inner">
            <Link className="brand" href="/" aria-label="Donor Mate home">
              <span className="brand-mark" aria-hidden="true">+</span>
              <span>donor<span className="brand-accent">mate</span></span>
            </Link>
            <nav className="main-nav" aria-label="Main navigation">
              {links.map((link) => (
                <Link key={link.href} href={link.href}>{link.label}</Link>
              ))}
            </nav>
            <details className="mobile-nav">
              <summary aria-label="Open navigation">Menu</summary>
              <nav aria-label="Mobile navigation">
                {links.map((link) => (
                  <Link key={link.href} href={link.href}>{link.label}</Link>
                ))}
              </nav>
            </details>
            <div className="header-actions">
              <Link className="button button-quiet header-login" href="/login">Log in</Link>
              <Link className="button button-primary header-join" href="/register">Join the community</Link>
            </div>
          </div>
        </header>
        <main>{children}</main>
        <footer className="site-footer">
          <div className="footer-inner">
            <div>
              <Link className="brand footer-brand" href="/">
                <span className="brand-mark" aria-hidden="true">+</span>
                <span>donor<span className="brand-accent">mate</span></span>
              </Link>
              <p>Bringing willing donors and people in need closer to care.</p>
            </div>
            <div className="footer-links">
              <Link href="/find-donors">Find donors</Link>
              <Link href="/request">Request blood</Link>
              <Link href="/register">Become a donor</Link>
              <Link href="/about">About</Link>
            </div>
            <p className="footer-note">For emergencies, contact your local hospital or emergency services.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
