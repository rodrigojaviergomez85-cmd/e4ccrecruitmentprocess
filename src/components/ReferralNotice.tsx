import { UserPlus } from "lucide-react";

import type { ReferralNote } from "@/lib/referrals";

const HOW: Record<ReferralNote["match"], string> = { linked: "linked in Referrals", phone: "same phone number", name: "same name" };

/** Staff reminder that this candidate was referred by a coach. */
export function ReferralNotice({ notes }: { notes: ReferralNote[] | undefined }) {
  if (!notes?.length) return null;
  return (
    <div className="mt-3 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm" role="note">
      <p className="flex items-center gap-2 font-semibold text-primary">
        <UserPlus className="h-4 w-4 shrink-0" /> Referred candidate
      </p>
      <ul className="mt-1 space-y-1">
        {notes.map((n) => (
          <li key={n.id} className="text-foreground">
            Referred through our referral form by{" "}
            <span className="font-medium">{n.referrerName || "unknown"}</span>
            {n.employeeId ? ` (ID ${n.employeeId})` : ""}
            {n.referrerPhone ? ` · ${n.referrerPhone}` : ""}
            {n.submittedAt ? ` · ${new Date(n.submittedAt).toLocaleDateString()}` : ""}
            <span className="text-muted-foreground"> — {HOW[n.match]}{n.match === "name" ? `: “${n.referredName}”, please confirm` : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
