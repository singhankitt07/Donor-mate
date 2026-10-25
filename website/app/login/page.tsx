"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, User, apiRequest } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    setLoading(true);
    try {
      const { user } = await apiRequest<{ user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: form.get("email"),
          password: form.get("password"),
        }),
      });
      const nextPath = new URLSearchParams(window.location.search).get("next");
      router.replace(nextPath === "/admin" && user.isAdmin ? "/admin" : "/dashboard");
      router.refresh();
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 503) {
        setError(`${reason.message} The site administrator needs to configure the session secret.`);
      } else {
        setError(reason instanceof Error ? reason.message : "Sign-in could not be completed.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="content-page">
      <div className="page-heading">
        <p className="eyebrow">Welcome back</p>
        <h1>Log in to your account.</h1>
        <p>Manage your profile, requests, availability, and in-app notifications.</p>
      </div>
      <form className="form-card auth-card" onSubmit={submit}>
        <div className="form-grid">
          <div className="field field-full">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" autoComplete="email" required />
          </div>
          <div className="field field-full">
            <label htmlFor="password">Password</label>
            <input id="password" name="password" type="password" autoComplete="current-password" required />
          </div>
        </div>
        {error && <p className="form-message form-error" role="alert">{error}</p>}
        <button className="button button-primary form-submit" type="submit" disabled={loading}>
          {loading ? "Signing in…" : "Log in"}
        </button>
        <p className="auth-switch">New to Donor Mate? <Link href="/register">Create an account</Link></p>
      </form>
    </section>
  );
}
