"use client";

import { useId, useState } from "react";
import { PauseCircle, PlayCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ladder/NativeSelect";
import { apiFetch, ApiError } from "@/lib/client/api";

const dateFormatter = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long" });

/** Pauzeduur-opties in weken, begrensd door `duo_pause_max_days` (platform_config). */
function pauseOptions(maxDays: number): number[] {
  const weeks = [7, 14, 21, 28, 42, 56].filter((d) => d <= maxDays);
  return weeks.length > 0 && weeks[weeks.length - 1] === maxDays ? weeks : [...weeks, maxDays];
}

function label(days: number) {
  if (days % 7 === 0) return days === 7 ? "1 week" : `${days / 7} weken`;
  return days === 1 ? "1 dag" : `${days} dagen`;
}

/**
 * Pauzestand per duo (akkoord PO 2026-12-02). Gepauzeerd = niet uitdagen en
 * niet uitgedaagd worden, dus ook geen forfeit. Regels en foutmeldingen
 * komen uit de API (actieve uitdaging, cooldown).
 */
export function DuoPauseControl({
  duoId,
  duoName,
  isPaused,
  pausedUntil,
  maxDays,
  onChanged,
}: {
  duoId: string;
  duoName: string;
  isPaused: boolean;
  pausedUntil: string | null;
  maxDays: number;
  onChanged: (pausedUntil: string | null) => void;
}) {
  const selectId = useId();
  const options = pauseOptions(maxDays);
  const [days, setDays] = useState(String(options[Math.min(1, options.length - 1)] ?? maxDays));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pause() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ pausedUntil: string }>(`/api/duos/${duoId}/pause`, {
        method: "POST",
        body: JSON.stringify({ days: Number(days) }),
      });
      setOpen(false);
      onChanged(res.pausedUntil);
      toast.success("Duo gepauzeerd");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Pauzeren is mislukt. Probeer het opnieuw.");
    } finally {
      setBusy(false);
    }
  }

  async function resume() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/duos/${duoId}/pause`, { method: "DELETE" });
      onChanged(new Date().toISOString());
      toast.success("Pauze gestopt");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Stoppen is mislukt. Probeer het opnieuw.");
    } finally {
      setBusy(false);
    }
  }

  if (isPaused && pausedUntil) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p className="text-warning">
          <span className="font-semibold">Gepauzeerd tot {dateFormatter.format(new Date(pausedUntil))}.</span>{" "}
          Jullie kunnen niet uitdagen of uitgedaagd worden.
        </p>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={resume} className="shrink-0">
          <PlayCircle aria-hidden />
          Pauze stoppen
        </Button>
        {error ? (
          <p role="alert" className="text-loss">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="self-start text-muted-foreground"
        onClick={() => setOpen(true)}
        aria-label={`${duoName} pauzeren`}
      >
        <PauseCircle aria-hidden />
        Even niet? Pauzeer jullie duo
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-background/60 p-3">
      <p className="text-sm text-muted-foreground">
        Tijdens een pauze kunnen jullie niet uitdagen of uitgedaagd worden en lopen jullie geen straf op. Rating en
        plek blijven staan.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-1.5 sm:w-48">
          <label htmlFor={selectId} className="text-xs font-semibold text-muted-foreground">
            Hoe lang?
          </label>
          <NativeSelect id={selectId} value={days} onChange={(e) => setDays(e.target.value)}>
            {options.map((d) => (
              <option key={d} value={d}>
                {label(d)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex gap-2">
          <Button type="button" disabled={busy} onClick={pause}>
            Pauze starten
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
            Annuleren
          </Button>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-loss">
          {error}
        </p>
      ) : null}
    </div>
  );
}
