"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  AreaChart, Area, CartesianGrid, Cell,
} from "recharts";

// ---- types ----------------------------------------------------------------

interface Summary {
  total_proposals: number;
  total_tenders: number;
  approved: number;
  win_rate: number;
  avg_response_hours: number;
  rag_embeddings: number;
}

interface AnalyticsData {
  summary: Summary;
  status_breakdown: { status: string; count: number }[];
  proposals_over_time: { month: string; count: number }[];
  top_organizations: { organization: string; tenders: number }[];
}

// ---- colour helpers -------------------------------------------------------

const STATUS_COLORS: Record<string, string> = {
  approved:  "#10b981",   // emerald
  submitted: "#f59e0b",   // amber
  draft:     "#6366f1",   // indigo
  edited:    "#3b82f6",   // blue
  rejected:  "#ef4444",   // red
};

function statusColor(status: string) {
  return STATUS_COLORS[status] ?? "#888";
}

// Format hours into a readable string: "2h 30m" or "45m"
function formatHours(hours: number): string {
  if (hours === 0) return "—";
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

// ---- sub-components -------------------------------------------------------

function StatCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string | number;
  sub?: string;
  accent?: string;
}) {
  return (
    <div className="card rounded-lg p-6 flex flex-col justify-center">
      <p className={`text-3xl font-bold ${accent ?? "text-primary"}`}>{value}</p>
      <p className="text-sm text-muted mt-1">{label}</p>
      {sub && <p className="text-xs text-muted mt-1 opacity-60">{sub}</p>}
    </div>
  );
}

// Custom tooltip that matches the dark/light theme
function ChartTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="card rounded-md px-3 py-2 text-xs shadow-lg">
      <p className="text-muted mb-1">{label}</p>
      {payload.map((p: any) => (
        <p key={p.name} style={{ color: p.color ?? p.fill }} className="font-medium">
          {p.value} {p.name}
        </p>
      ))}
    </div>
  );
}

// ---- main page ------------------------------------------------------------

export default function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get("/admin/analytics")
      .then((res) => setData(res.data))
      .catch(() => setError("Failed to load analytics. Is the backend running?"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <div className="spinner w-8 h-8 rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="text-center py-20">
        <p className="text-lg text-primary mb-2">Could not load analytics</p>
        <p className="text-muted text-sm">{error}</p>
      </div>
    );
  }

  const { summary, status_breakdown, proposals_over_time, top_organizations } = data;

  return (
    <div className="pb-20">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-primary">Analytics</h1>
        <p className="text-muted mt-1">Pipeline performance across all tenders and proposals</p>
      </div>

      {/* ── Summary stat cards ── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-10">
        <StatCard label="Total Tenders"    value={summary.total_tenders} />
        <StatCard label="Total Proposals"  value={summary.total_proposals} />
        <StatCard
          label="Approved"
          value={summary.approved}
          accent="text-emerald-500"
        />
        <StatCard
          label="Win Rate"
          value={`${summary.win_rate}%`}
          sub="approved / reviewed"
          accent={summary.win_rate >= 50 ? "text-emerald-500" : "text-amber-500"}
        />
        <StatCard
          label="Avg Response Time"
          value={formatHours(summary.avg_response_hours)}
          sub="draft → submitted"
        />
        <StatCard
          label="RAG Embeddings"
          value={summary.rag_embeddings}
          sub="approved proposals indexed"
          accent="text-blue-400"
        />
      </div>

      {/* ── Charts row ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">

        {/* Proposals over time */}
        <div className="card rounded-lg p-6">
          <h2 className="text-base font-semibold text-primary mb-1">Proposals over time</h2>
          <p className="text-xs text-muted mb-6">Last 6 months</p>
          {proposals_over_time.length === 0 ? (
            <p className="text-muted text-sm text-center py-10">No data yet</p>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={proposals_over_time} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#6366f1" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0}   />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border, #333)" opacity={0.3} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: "var(--tw-text-opacity, #888)" }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip content={<ChartTooltip />} />
                <Area
                  type="monotone"
                  dataKey="count"
                  name="proposals"
                  stroke="#6366f1"
                  strokeWidth={2}
                  fill="url(#areaGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Status breakdown */}
        <div className="card rounded-lg p-6">
          <h2 className="text-base font-semibold text-primary mb-1">Status breakdown</h2>
          <p className="text-xs text-muted mb-6">All proposals by current status</p>
          {status_breakdown.length === 0 ? (
            <p className="text-muted text-sm text-center py-10">No data yet</p>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart
                data={status_breakdown}
                margin={{ top: 4, right: 4, left: -20, bottom: 0 }}
                barSize={36}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border, #333)" opacity={0.3} vertical={false} />
                <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip content={<ChartTooltip />} />
                <Bar dataKey="count" name="proposals" radius={[4, 4, 0, 0]}>
                  {status_breakdown.map((entry) => (
                    <Cell key={entry.status} fill={statusColor(entry.status)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* ── Top organizations ── */}
      <div className="card rounded-lg p-6">
        <h2 className="text-base font-semibold text-primary mb-1">Top organizations</h2>
        <p className="text-xs text-muted mb-6">By number of tenders scraped</p>
        {top_organizations.length === 0 ? (
          <p className="text-muted text-sm text-center py-10">No tender data yet — run a scrape first</p>
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart
              data={top_organizations}
              layout="vertical"
              margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
              barSize={20}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border, #333)" opacity={0.3} horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
              <YAxis
                type="category"
                dataKey="organization"
                width={180}
                tick={{ fontSize: 11 }}
                tickFormatter={(v: string) => v.length > 28 ? v.slice(0, 28) + "…" : v}
              />
              <Tooltip content={<ChartTooltip />} />
              <Bar dataKey="tenders" name="tenders" fill="#6366f1" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* ── RAG health card ── */}
      <div className="mt-6 card rounded-lg p-5 flex items-center gap-4">
        <div className={`w-3 h-3 rounded-full shrink-0 ${summary.rag_embeddings > 0 ? "bg-emerald-500 animate-pulse" : "bg-gray-500"}`} />
        <div>
          <p className="text-sm font-medium text-primary">
            RAG system — {summary.rag_embeddings > 0 ? "active" : "no embeddings yet"}
          </p>
          <p className="text-xs text-muted mt-0.5">
            {summary.rag_embeddings > 0
              ? `${summary.rag_embeddings} approved proposal${summary.rag_embeddings > 1 ? "s" : ""} indexed. New drafts will use these as context.`
              : "Approve proposals in the Admin panel to start building the RAG knowledge base."}
          </p>
        </div>
      </div>
    </div>
  );
}