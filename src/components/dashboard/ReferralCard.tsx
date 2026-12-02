"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiFetch } from "@/lib/client/api";

type Referral = { code: string; referredCount: number };

const SHARE_TEXT =
  "Doe je mee met de padel-ladder? Vorm een duo, daag duo's van je niveau uit en speel je plek omhoog. Gratis, in je browser.";

/**
 * Persoonlijke groepslink (akkoord PO 2026-12-02): om te delen in de
 * app-groep van een club of vriendengroep. Toont alleen een aantal
 * aanmeldingen, nooit namen of e-mailadressen.
 */
export function ReferralCard() {
  const [referral, setReferral] = useState<Referral | null | "error">(null);
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
    apiFetch<Referral>("/api/me/referral")
      .then((data) => !cancelled && setReferral(data))
      .catch(() => !cancelled && setReferral("error"));
    return () => {
      cancelled = true;
    };
  }, []);

  if (referral === "error" || referral === null) return null;
  const link = `${window.location.origin}/register?ref=${referral.code}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Geen klembord (bijv. onveilige context): de link staat zichtbaar in het veld.
    }
  }

  async function share() {
    try {
      await navigator.share({ title: "Padel Ladder", text: SHARE_TEXT, url: link });
    } catch {
      // Gebruiker annuleerde het deelvenster.
    }
  }

  return (
    <section aria-labelledby="referral-title" className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-card sm:p-5">
      <div className="flex flex-col gap-1">
        <h2 id="referral-title" className="font-display text-xl leading-tight font-bold">
          Jouw groepslink
        </h2>
        <p className="text-sm text-muted-foreground">
          Deel hem in de app-groep van je club of vriendengroep. Hoe meer duo&apos;s, hoe eerder je regio opengaat
          en hoe meer tegenstanders op je niveau.
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor="referral-link">
          Groepslink
        </label>
        <Input
          id="referral-link"
          readOnly
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1"
        />
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={copy} className="flex-1 sm:flex-none">
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? "Gekopieerd" : "Kopieer link"}
          </Button>
          {canShare ? (
            <Button type="button" onClick={share} className="flex-1 sm:flex-none">
              <Share2 aria-hidden />
              Delen
            </Button>
          ) : null}
        </div>
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {referral.referredCount === 0
          ? "Nog niemand aangemeld via jouw link."
          : `${referral.referredCount} ${referral.referredCount === 1 ? "speler" : "spelers"} aangemeld via jouw link.`}
      </p>
    </section>
  );
}
