import { Rocket } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

/** Lanceerstatus zoals GET /api/regions hem levert (JSON: datums als string). */
export type RegionLaunchJson = {
  isOpen: boolean;
  launchedAt: string | null;
  activeDuoCount: number;
  threshold: number | null;
  deadline: string | null;
  duosToGo: number;
  progress: number | null;
};

const dateFormatter = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", year: "numeric" });

function duos(n: number) {
  return n === 1 ? "duo" : "duo's";
}

/**
 * Pre-launch-teller (akkoord PO 2026-12-02): hoeveel duo's er al zijn, hoeveel
 * er nog nodig zijn en de uiterlijke openingsdatum. Rendert niets voor een
 * regio die al open is.
 */
export function RegionLaunchCard({
  launch,
  regionName,
  className,
}: {
  launch: RegionLaunchJson;
  regionName: string;
  className?: string;
}) {
  if (launch.isOpen) return null;
  const deadline = launch.deadline ? dateFormatter.format(new Date(launch.deadline)) : null;
  const percentage = launch.progress === null ? null : Math.round(launch.progress * 100);

  return (
    <section
      aria-labelledby="region-launch-title"
      className={cn("flex flex-col gap-3 rounded-xl border border-primary/25 bg-primary-soft/60 p-4 sm:p-5", className)}
    >
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Rocket aria-hidden className="size-4" />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id="region-launch-title" className="font-display text-lg leading-tight font-bold">
            {regionName} gaat binnenkort open
          </h2>
          <p className="text-sm text-muted-foreground">
            {launch.threshold !== null && launch.duosToGo > 0
              ? `Nog ${launch.duosToGo} ${duos(launch.duosToGo)} nodig, dan begint het uitdagen.`
              : "Uitdagen kan zodra de regio opengaat."}{" "}
            {deadline ? `Uiterlijk op ${deadline} gaat hij hoe dan ook open.` : null}
          </p>
        </div>
      </div>
      {launch.threshold !== null && percentage !== null ? (
        <div className="flex flex-col gap-1.5">
          <Progress value={percentage} aria-label={`Voortgang tot de opening van ${regionName}`} />
          <p className="flex justify-between text-xs text-muted-foreground tabular">
            <span>
              <span className="font-semibold text-foreground">{launch.activeDuoCount}</span>{" "}
              {duos(launch.activeDuoCount)} ingeschreven
            </span>
            <span>doel {launch.threshold}</span>
          </p>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground tabular">
          <span className="font-semibold text-foreground">{launch.activeDuoCount}</span>{" "}
          {duos(launch.activeDuoCount)} ingeschreven
        </p>
      )}
    </section>
  );
}
