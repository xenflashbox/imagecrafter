"use client";

import { useState, FormEvent } from "react";
import { Check, Loader2 } from "lucide-react";

export default function NewsletterSignup({
  placement = "homepage",
}: { placement?: "homepage" | "pet-portraits" }) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!email) return;

    setStatus("loading");
    setErrorMsg("");

    try {
      const res = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, placement }),
      });

      if (res.ok) {
        setStatus("success");
        setEmail("");
      } else {
        const data = await res.json().catch(() => ({}));
        setErrorMsg(data.error || "Something went wrong. Please try again.");
        setStatus("error");
      }
    } catch {
      setErrorMsg("Network error. Please check your connection.");
      setStatus("error");
    }
  }

  if (status === "success") {
    return (
      <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-surface border border-rim text-positive text-sm" role="status">
        <Check className="w-4 h-4 shrink-0" />
        <span>
          You&apos;re on the list. Enter <strong>WELCOME10</strong> at checkout for 10% off your first portrait.
        </span>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <div className="flex gap-2">
        <input
          type="email"
          autoComplete="email"
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          placeholder="your@email.com"
          disabled={status === "loading"}
          className="min-w-0 flex-1 px-3 py-2 rounded-lg bg-surface border border-rim text-sm text-ink placeholder-ink-faint focus:outline-none focus:border-accent-rim transition-colors disabled:opacity-50"
          aria-label="Email address for newsletter"
        />
        <button
          type="submit"
          disabled={status === "loading" || !email}
          className="px-4 py-2 rounded-xl bg-accent text-canvas hover:bg-accent transition-colors text-sm font-medium whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          {status === "loading" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Subscribe
        </button>
      </div>
      {status === "error" && (
        <p className="text-xs text-danger" role="alert">{errorMsg}</p>
      )}
    </form>
  );
}
