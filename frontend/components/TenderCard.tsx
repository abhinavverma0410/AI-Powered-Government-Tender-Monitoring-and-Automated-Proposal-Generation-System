import { Tender } from "@/types";
import Link from "next/link";

// Parses CPPP date strings like "14-Jun-2025 18:00:00 IST"
// Also handles plain formats like "2025-06-14"
function parseClosingDate(dateStr: string): Date | null {
  if (!dateStr || dateStr === "N/A") return null;

  // Format: "14-Jun-2025 18:00:00 IST"
  const cpppMatch = dateStr.match(
    /(\d{2})-([A-Za-z]{3})-(\d{4})/
  );
  if (cpppMatch) {
    const [, day, month, year] = cpppMatch;
    return new Date(`${month} ${day}, ${year}`);
  }

  // Fallback: try native parse
  const parsed = new Date(dateStr);
  return isNaN(parsed.getTime()) ? null : parsed;
}

type UrgencyLevel = "critical" | "warning" | "soon" | "normal" | "unknown";

function getUrgency(dateStr: string): { level: UrgencyLevel; label: string } {
  const closing = parseClosingDate(dateStr);
  if (!closing) return { level: "unknown", label: "N/A" };

  const now = new Date();
  const diffMs = closing.getTime() - now.getTime();
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays < 0)  return { level: "critical", label: "Closed" };
  if (diffDays === 0) return { level: "critical", label: "Closes today" };
  if (diffDays === 1) return { level: "critical", label: "1 day left" };
  if (diffDays <= 3)  return { level: "critical", label: `${diffDays} days left` };
  if (diffDays <= 7)  return { level: "warning",  label: `${diffDays} days left` };
  if (diffDays <= 14) return { level: "soon",     label: `${diffDays} days left` };
  return { level: "normal", label: `${diffDays} days left` };
}

const urgencyStyles: Record<UrgencyLevel, string> = {
  critical: "bg-red-500/15 text-red-500 border border-red-500/30",
  warning:  "bg-amber-500/15 text-amber-500 border border-amber-500/30",
  soon:     "bg-blue-500/15 text-blue-500 border border-blue-500/30",
  normal:   "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20",
  unknown:  "bg-gray-500/10 text-muted border border-theme",
};

export default function TenderCard({ tender }: { tender: Tender }) {
  const safeId = encodeURIComponent(tender.reference_number);
  const { level, label } = getUrgency(tender.closing_date);

  return (
    <div className="card rounded-lg p-5 flex flex-col justify-between h-full">
      <div>
        {/* Reference + urgency badge on same row */}
        <div className="flex justify-between items-start mb-3 gap-2">
          <Link
            href={`/tenders/${safeId}`}
            className="text-accent text-xs font-medium hover:underline cursor-pointer break-all line-clamp-2"
          >
            {tender.reference_number.includes("tnid=")
              ? `Tender ID: ${tender.reference_number.split("tnid=")[1]?.split("&")[0]}`
              : tender.reference_number}
          </Link>

          {/* Urgency badge */}
          <span
            className={`shrink-0 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap ${urgencyStyles[level]}`}
          >
            {label}
          </span>
        </div>

        <Link href={`/tenders/${safeId}`}>
          <h3 className="font-semibold text-lg text-primary mb-4 line-clamp-2 hover:text-(--accent) transition-colors cursor-pointer mt-2">
            {tender.title}
          </h3>
        </Link>
      </div>

      <div className="mt-auto pt-4 border-t border-theme flex flex-col gap-3 min-w-0 w-full">
        <div className="w-full min-w-0">
          <span
            className="text-xs font-medium text-muted truncate block w-full"
            title={tender.organization}
          >
            {tender.organization}
          </span>
        </div>

        <div className="flex justify-between items-center text-xs text-secondary w-full gap-2 min-w-0">
          <span className="truncate">Opened: {tender.epublished_date || "N/A"}</span>
          <span className="truncate text-right">Closes: {tender.closing_date}</span>
        </div>
      </div>
    </div>
  );
}