import { cn } from "@/lib/utils";

type ScoreGaugeProps = {
  score: number | null;
  size?: number;
  className?: string;
  label?: string;
};

/**
 * Thresholds match the inline score panel used in the client-page
 * hero so a 76 reads the same in both places.
 */
function scoreColor(score: number | null) {
  if (score === null) return { stroke: "var(--muted-foreground)", text: "text-muted-foreground" };
  if (score >= 75) return { stroke: "var(--primary)", text: "text-foreground" };
  if (score >= 50) return { stroke: "var(--muted-foreground)", text: "text-foreground" };
  return { stroke: "var(--destructive)", text: "text-foreground" };
}

export function ScoreGauge({
  score,
  size = 156,
  className,
  label = "Health score",
}: ScoreGaugeProps) {
  const radius = size / 2 - 10;
  const circumference = 2 * Math.PI * radius;
  const value = score ?? 0;
  const offset = circumference - (value / 100) * circumference;
  const colors = scoreColor(score);

  return (
    <div
      className={cn(
        "relative inline-flex items-center justify-center",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="var(--border)"
          strokeWidth="10"
          fill="none"
        />
        {score !== null && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={colors.stroke}
            strokeWidth="10"
            fill="none"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
          />
        )}
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div
          className={cn(
            "text-[40px] font-semibold leading-none tracking-tight",
            colors.text,
          )}
        >
          {score ?? "—"}
        </div>
        <div className="mt-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </div>
      </div>
    </div>
  );
}
