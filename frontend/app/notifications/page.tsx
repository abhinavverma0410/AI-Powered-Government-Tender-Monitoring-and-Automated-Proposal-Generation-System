"use client";
import { useEffect, useState, useCallback } from "react";
import { useUser } from "@clerk/nextjs";
import { api } from "@/lib/api";
import Link from "next/link";

// ── Types ────────────────────────────────────────────────────────────────────

interface Notification {
    reference_number: string;
    tender_title: string;
    status: "submitted" | "approved" | "rejected";
    event_time: string;
    submitted_at: string | null;
    rejected_at: string | null;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function timeAgo(dateStr: string | null): string {
    if (!dateStr) return "some time ago";
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins} minute${mins > 1 ? "s" : ""} ago`;
    if (hours < 24) return `${hours} hour${hours > 1 ? "s" : ""} ago`;
    return `${days} day${days > 1 ? "s" : ""} ago`;
}

function truncateTitle(title: string, max = 72): string {
    return title.length > max ? title.slice(0, max) + "…" : title;
}

// ── Status config ─────────────────────────────────────────────────────────────

const STATUS_CONFIG = {
    approved: {
        icon: "✅",
        label: "Approved",
        badge: "bg-emerald-500/10 text-emerald-500 border-emerald-500/30",
        border: "border-l-emerald-500",
        message: "Your proposal was approved by the admin.",
    },
    rejected: {
        icon: "❌",
        label: "Rejected",
        badge: "bg-red-500/10 text-red-500 border-red-500/30",
        border: "border-l-red-500",
        message: "Your proposal was rejected. You can view it in the Recycle Bin.",
    },
    submitted: {
        icon: "🕐",
        label: "Pending Review",
        badge: "bg-amber-500/10 text-amber-500 border-amber-500/30",
        border: "border-l-amber-500",
        message: "Your proposal is awaiting admin review.",
    },
} as const;

// ── Component ─────────────────────────────────────────────────────────────────

export default function NotificationsPage() {
    const { user, isLoaded } = useUser();
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [loading, setLoading] = useState(true);
    const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
    const [isPolling, setIsPolling] = useState(false);

    const fetchNotifications = useCallback(async (silent = false) => {
        if (!user?.id) return;
        if (!silent) setLoading(true);
        else setIsPolling(true);

        try {
            const res = await api.get("/notifications", {
                params: { user_id: user.id },
            });
            setNotifications(res.data);
            setLastRefresh(new Date());
        } catch (err) {
            console.error("Failed to fetch notifications", err);
        } finally {
            setLoading(false);
            setIsPolling(false);
        }
    }, [user?.id]);

    // Initial fetch once Clerk user is loaded
    useEffect(() => {
        if (isLoaded && user?.id) {
            fetchNotifications();
        }
    }, [isLoaded, user?.id, fetchNotifications]);

    // Poll every 30 seconds — silent refresh so UI doesn't flicker
    useEffect(() => {
        if (!isLoaded || !user?.id) return;
        const interval = setInterval(() => fetchNotifications(true), 30000);
        return () => clearInterval(interval);
    }, [isLoaded, user?.id, fetchNotifications]);

    // ── Render ────────────────────────────────────────────────────────────────

    if (!isLoaded || loading) {
        return (
            <div className="flex justify-center py-20">
                <div className="spinner w-8 h-8 rounded-full animate-spin" />
            </div>
        );
    }

    const approved = notifications.filter((n) => n.status === "approved").length;
    const rejected = notifications.filter((n) => n.status === "rejected").length;
    const pending = notifications.filter((n) => n.status === "submitted").length;

    return (
        <div className="max-w-3xl mx-auto pb-20">

            {/* Header */}
            <div className="flex justify-between items-start mb-8">
                <div>
                    <h1 className="text-2xl font-bold text-primary">Notifications</h1>
                    <p className="text-muted mt-1">
                        Status updates for your submitted proposals
                    </p>
                </div>

                <div className="flex items-center gap-3">
                    {/* Live polling indicator */}
                    <div className="flex items-center gap-2 text-xs text-muted">
                        <span
                            className={`w-2 h-2 rounded-full ${isPolling ? "bg-blue-400 animate-ping" : "bg-emerald-500 animate-pulse"
                                }`}
                        />
                        {isPolling
                            ? "Refreshing…"
                            : lastRefresh
                                ? `Updated ${timeAgo(lastRefresh.toISOString())}`
                                : ""}
                    </div>

                    <button
                        onClick={() => fetchNotifications()}
                        className="btn-accent px-3 py-1.5 rounded text-xs font-medium"
                    >
                        Refresh
                    </button>
                </div>
            </div>

            {/* Summary strip */}
            {notifications.length > 0 && (
                <div className="grid grid-cols-3 gap-4 mb-8">
                    <div className="card rounded-lg p-4 text-center">
                        <p className="text-2xl font-bold text-emerald-500">{approved}</p>
                        <p className="text-xs text-muted mt-1">Approved</p>
                    </div>
                    <div className="card rounded-lg p-4 text-center">
                        <p className="text-2xl font-bold text-amber-500">{pending}</p>
                        <p className="text-xs text-muted mt-1">Pending</p>
                    </div>
                    <div className="card rounded-lg p-4 text-center">
                        <p className="text-2xl font-bold text-red-500">{rejected}</p>
                        <p className="text-xs text-muted mt-1">Rejected</p>
                    </div>
                </div>
            )}

            {/* Notification feed */}
            {notifications.length === 0 ? (
                <div className="card rounded-lg py-20 text-center">
                    <p className="text-4xl mb-4">📭</p>
                    <p className="text-lg font-medium text-primary mb-2">No notifications yet</p>
                    <p className="text-sm text-muted mb-6">
                        Submit a proposal and its status updates will appear here.
                    </p>
                    <Link
                        href="/"
                        className="btn-accent px-5 py-2 rounded-md text-sm font-medium inline-block"
                    >
                        Browse Tenders
                    </Link>
                </div>
            ) : (
                <div className="space-y-3">
                    {notifications.map((n) => {
                        const config = STATUS_CONFIG[n.status];
                        return (
                            <div
                                key={n.reference_number}
                                className={`card rounded-lg p-5 border-l-4 ${config.border} transition-colors`}
                            >
                                <div className="flex items-start justify-between gap-4">
                                    <div className="flex-1 min-w-0">

                                        {/* Status badge + time */}
                                        <div className="flex items-center gap-2 mb-2">
                                            <span
                                                className={`text-xs font-medium px-2 py-0.5 rounded-full border ${config.badge}`}
                                            >
                                                {config.icon} {config.label}
                                            </span>
                                            <span className="text-xs text-muted">
                                                {timeAgo(n.event_time)}
                                            </span>
                                        </div>

                                        {/* Tender title */}
                                        <p className="text-sm font-semibold text-primary mb-1">
                                            {truncateTitle(n.tender_title)}
                                        </p>

                                        {/* Message */}
                                        <p className="text-xs text-muted">{config.message}</p>

                                        {/* Reference */}
                                        <p className="text-xs text-muted mt-2 opacity-60 font-mono truncate">
                                            Ref:{" "}
                                            {n.reference_number.includes("tnid=")
                                                ? `Tender ID: ${n.reference_number.split("tnid=")[1]?.split("&")[0]}`
                                                : n.reference_number}
                                        </p>
                                    </div>

                                    {/* View tender link */}
                                    <Link
                                        href={`/tenders/${encodeURIComponent(n.reference_number)}`}
                                        className="shrink-0 text-xs text-accent hover:underline"
                                    >
                                        View Tender →
                                    </Link>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Footer note */}
            {notifications.length > 0 && (
                <p className="text-center text-xs text-muted mt-8 opacity-60">
                    Auto-refreshes every 30 seconds · {notifications.length} total notification{notifications.length > 1 ? "s" : ""}
                </p>
            )}
        </div>
    );
}