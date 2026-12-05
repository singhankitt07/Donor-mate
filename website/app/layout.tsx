import type { Metadata } from "next";
import Link from "next/link";
import SiteHeader from "./site-header";
import PwaRegister from "./pwa-register";
import "./globals.css";

export const metadata: Metadata = {
  title: "Donor Mate | Blood donation, closer to care",
  description:
    "A community platform to connect blood donors, people in need, and care organizations across India.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: "/icon.svg",
    apple: "/icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-IN">
      <body>
        <PwaRegister />
        <a className="skip-link" href="#main-content">Skip to main content</a>
        <SiteHeader />
        <main id="main-content">{children}</main>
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
