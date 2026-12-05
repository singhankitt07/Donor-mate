"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, apiRequest, User } from "@/lib/api";

const links = [
  { href: "/find-donors", label: "Find donors" },
  { href: "/request", label: "Request blood" },
  { href: "/about", label: "How it works" },
];

export default function SiteHeader() {
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<{ user: User }>("/api/auth/me")
      .then(({ user: currentUser }) => {
        if (active) setUser(currentUser);
      })
      .catch((error: unknown) => {
        if (active && error instanceof ApiError && error.status === 401) {
          setUser(null);
        }
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    async function updatePresence() {
      try {
        await apiRequest("/api/chat/presence", {
          method: "POST",
          body: JSON.stringify({}),
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          if (active) setUser(null);
          return;
        }
        console.error("Chat presence heartbeat failed:", error);
      }
    }
    void updatePresence();
    const interval = window.setInterval(() => void updatePresence(), 20000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [pathname, user]);

  const firstName = user?.name.trim().split(/\s+/)[0];

  return (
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
          {user && <Link href="/chat" prefetch>Community chat</Link>}
          {!user?.isAdmin && <Link href="/admin">Admin login</Link>}
        </nav>
        <details className="mobile-nav">
          <summary aria-label="Open navigation">Menu</summary>
          <nav aria-label="Mobile navigation">
            {links.map((link) => (
              <Link key={link.href} href={link.href}>{link.label}</Link>
            ))}
            {user && <Link href="/chat" prefetch>Community chat</Link>}
            <Link href="/admin">{user?.isAdmin ? "Admin dashboard" : "Admin login"}</Link>
          </nav>
        </details>
        <div className="header-actions">
          {user ? (
            <>
              {user.isAdmin && (
                <Link className="button button-outline header-admin" href="/admin">
                  Admin
                </Link>
              )}
              <Link className="button button-quiet header-login" href="/dashboard">
                Hello, {firstName}
              </Link>
            </>
          ) : (
            <>
              <Link className="button button-quiet header-login" href="/login">Log in</Link>
              <Link className="button button-primary header-join" href="/register">Join the community</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
