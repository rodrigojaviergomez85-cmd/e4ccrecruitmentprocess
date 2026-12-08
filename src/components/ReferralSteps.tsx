import { Check, Circle, CircleDot, X } from "lucide-react";

import type { ReferralStep } from "@/lib/referrals";
import { cn } from "@/lib/utils";

const ICON = { passed: Check, failed: X, current: CircleDot, pending: Circle } as const;
const TONE = {
  passed: "text-success",
  failed: "text-destructive",
  current: "text-primary",
  pending: "text-muted-foreground/60",
} as const;

/** The referral's path in order: call, Recruitment, Manager, Training, certification. */
export function ReferralSteps({ steps, className }: { steps: ReferralStep[]; className?: string }) {
  return (
    <ol className={cn("space-y-1 text-xs", className)}>
      {steps.map((s, i) => {
        const Icon = ICON[s.state];
        return (
          <li key={s.key} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-1.5">
            <Icon className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", TONE[s.state])} aria-hidden />
            <span className={s.state === "pending" ? "text-muted-foreground" : "text-foreground"}>
              <span className="font-medium">{i + 1}. {s.label}:</span> {s.text}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
