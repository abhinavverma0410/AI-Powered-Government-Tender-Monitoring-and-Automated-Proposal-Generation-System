"use client";
import { useEffect, useState, useMemo } from "react";
import { api } from "@/lib/api";
import { Tender } from "@/types";
import TenderCard from "@/components/TenderCard";

type SortOption = "closing_asc" | "closing_desc" | "newest";
type StatusFilter = "all" | "drafted" | "not_drafted";

// Same parser as TenderCard — kept local so this file has no extra imports
function parseClosingDate(dateStr: string): Date {
    if (!dateStr || dateStr === "N/A") return new Date(0);
    const m = dateStr.match(/(\d{2})-([A-Za-z]{3})-(\d{4})/);
    if (m) return new Date(`${m[2]} ${m[1]}, ${m[3]}`);
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? new Date(0) : d;
}

export default function DashboardPage() {
    const [tenders, setTenders] = useState<Tender[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [sortBy, setSortBy] = useState<SortOption>("closing_asc");
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

    const fetchTenders = async () => {
        try {
            const response = await api.get("/tenders");
            setTenders(response.data);
        } catch (error) {
            console.error("Failed to fetch tenders", error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { fetchTenders(); }, []);

    const handleRefresh = async () => {
        setRefreshing(true);
        try {
            await api.post("/scrape");
            await fetchTenders();
        } catch (error) {
            console.error("Scraping failed", error);
        } finally {
            setRefreshing(false);
        }
    };

    // Filter → sort pipeline, memoised so it only reruns when deps change
    const processedTenders = useMemo(() => {
        let result = tenders.filter((t) => {
            const matchesSearch =
                t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                t.organization.toLowerCase().includes(searchQuery.toLowerCase());

            const matchesStatus =
                statusFilter === "all"
                    ? true
                    : statusFilter === "drafted"
                        ? t.proposal_drafted
                        : !t.proposal_drafted;

            return matchesSearch && matchesStatus;
        });

        result = [...result].sort((a, b) => {
            if (sortBy === "closing_asc") {
                return parseClosingDate(a.closing_date).getTime() - parseClosingDate(b.closing_date).getTime();
            }
            if (sortBy === "closing_desc") {
                return parseClosingDate(b.closing_date).getTime() - parseClosingDate(a.closing_date).getTime();
            }
            // newest — by created_at desc
            return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });

        return result;
    }, [tenders, searchQuery, sortBy, statusFilter]);

    const draftedCount = tenders.filter((t) => t.proposal_drafted).length;

    // Closing soonest (non-closed) for the summary card
    const closingSoonCount = tenders.filter((t) => {
        const d = parseClosingDate(t.closing_date);
        const diffDays = Math.ceil((d.getTime() - Date.now()) / 86400000);
        return diffDays >= 0 && diffDays <= 7;
    }).length;

    return (
        <div>
            {/* Header */}
            <div className="flex justify-between items-start mb-8">
                <div>
                    <h1 className="text-2xl font-bold text-primary">Tender Opportunities</h1>
                    <p className="text-muted mt-1">Indian government procurement — live from GeM / CPPP</p>
                </div>
                <button
                    onClick={handleRefresh}
                    disabled={refreshing}
                    suppressHydrationWarning
                    className="btn-accent px-4 py-2 rounded-md shadow-sm font-medium"
                >
                    {refreshing ? "Scraping..." : "Refresh Now"}
                </button>
            </div>

            {/* Stats row — now 3 cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8 mt-6">
                <div className="card rounded-lg p-6 flex flex-col justify-center">
                    <p className="text-3xl font-bold text-primary">{tenders.length}</p>
                    <p className="text-sm text-muted mt-1">Total Tenders</p>
                </div>

                <div className="card rounded-lg p-6 flex flex-col justify-center">
                    <p className="text-3xl font-bold text-emerald-500">{draftedCount}</p>
                    <p className="text-sm text-muted mt-1">Drafted</p>
                </div>

                <div className="card rounded-lg p-6 flex flex-col justify-center">
                    <p className="text-3xl font-bold text-amber-500">{closingSoonCount}</p>
                    <p className="text-sm text-muted mt-1">Closing within 7 days</p>
                </div>
            </div>

            {/* Search + Filter + Sort row */}
            <div className="flex flex-col sm:flex-row gap-3 mb-6">
                {/* Search */}
                <input
                    type="text"
                    placeholder="Search by title or organization..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    suppressHydrationWarning
                    className="flex-1 input-theme rounded-md px-4 py-3 text-sm"
                />

                {/* Status filter */}
                <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                    suppressHydrationWarning
                    className="input-theme rounded-md px-3 py-3 text-sm cursor-pointer"
                >
                    <option value="all">All statuses</option>
                    <option value="not_drafted">Not drafted</option>
                    <option value="drafted">Drafted</option>
                </select>

                {/* Sort */}
                <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    suppressHydrationWarning
                    className="input-theme rounded-md px-3 py-3 text-sm cursor-pointer"
                >
                    <option value="closing_asc">Closing: soonest first</option>
                    <option value="closing_desc">Closing: latest first</option>
                    <option value="newest">Newest added</option>
                </select>
            </div>

            {/* Results count */}
            {!loading && (
                <p className="text-xs text-muted mb-4">
                    Showing {processedTenders.length} of {tenders.length} tenders
                </p>
            )}

            {/* Grid */}
            {loading ? (
                <div className="flex justify-center py-20">
                    <div className="spinner w-8 h-8 rounded-full animate-spin" />
                </div>
            ) : processedTenders.length === 0 ? (
                <div className="text-center py-20">
                    <p className="text-lg text-primary mb-2">No tenders found</p>
                    <p className="text-accent cursor-pointer hover:underline" onClick={handleRefresh}>
                        Click Refresh Now to scrape tenders
                    </p>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {processedTenders.map((tender) => (
                        <TenderCard key={tender.reference_number} tender={tender} />
                    ))}
                </div>
            )}
        </div>
    );
}