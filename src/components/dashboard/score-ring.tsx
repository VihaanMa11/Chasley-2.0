import { cn } from "@/lib/utils";
import { scoreBand, type ScoreBand } from "./query";

const BAND_STROKE: Record<ScoreBand, string> = {
  good: "var(--st-done)",
  fair: "var(--st-pending)",
  low: "var(--st-overdue)",
  none: "transparent",
};

export const BAND_LABEL: Record<ScoreBand, string> = {
  good: "Good",
  fair: "Fair",
  low: "Low",
  none: "No tasks",
};

/** A ring filled to the score (0–100), coloured by band, with the number inside. */
export function ScoreRing({ score, size = 36, className }: { score: number | null; size?: number; className?: string }) {
  const band = scoreBand(score);
  const stroke = size >= 40 ? 4 : 3;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const filled = ((score ?? 0) / 100) * c;
  const mid = size / 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={score === null ? "No score" : `Score ${score} of 100 (${BAND_LABEL[band].toLowerCase()})`}
      className={cn("shrink-0", className)}
    >
      <circle
        cx={mid}
        cy={mid}
        r={r}
        fill="none"
        stroke={band === "none" ? "var(--border)" : `color-mix(in oklch, ${BAND_STROKE[band]} 22%, transparent)`}
        strokeWidth={stroke}
      />
      {score !== null && score > 0 && (
        <circle
          cx={mid}
          cy={mid}
          r={r}
          fill="none"
          stroke={BAND_STROKE[band]}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${filled} ${c}`}
          transform={`rotate(-90 ${mid} ${mid})`}
        />
      )}
      <text
        x="50%"
        y="50%"
        dominantBaseline="central"
        textAnchor="middle"
        className="fill-foreground font-semibold tabular-nums"
        style={{ fontSize: size >= 40 ? 13 : size >= 32 ? 11 : 9 }}
      >
        {score ?? "–"}
      </text>
    </svg>
  );
}

const SWATCH: Record<Exclude<ScoreBand, "none">, string> = {
  good: "bg-st-done",
  fair: "bg-st-pending",
  low: "bg-st-overdue",
};

export function ScoreLegend({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", className)}>
      <span title="Share of the tasks in this period that were completed on or before their due time">
        Score = % of tasks done on time
      </span>
      {(
        [
          ["good", "70–100"],
          ["fair", "40–69"],
          ["low", "0–39"],
        ] as const
      ).map(([b, range]) => (
        <span key={b} className="inline-flex items-center gap-1.5">
          <span className={cn("size-2 rounded-full", SWATCH[b])} />
          {BAND_LABEL[b]} {range}
        </span>
      ))}
    </div>
  );
}
