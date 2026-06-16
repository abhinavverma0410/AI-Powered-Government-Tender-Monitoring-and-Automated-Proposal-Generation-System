"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Proposal } from "@/types";
import ReactMarkdown from "react-markdown";

export default function AdminPage() {
  const [submitted, setSubmitted] = useState<Proposal[]>([]);
  const [recycleBin, setRecycleBin] = useState<any[]>([]); 
  const [selected, setSelected] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'submitted' | 'recycle'>('submitted');

  const fetchData = async () => {
    setLoading(true);
    try {
      // Fetch both endpoints concurrently to keep the tab counters in sync
      const [adminRes, recycleRes] = await Promise.all([
        api.get('/admin/proposals'),
        api.get('/admin/recycle-bin')
      ]);

      const activeAdmin = adminRes.data.filter((p: Proposal) => p.status !== 'rejected');
      setSubmitted(activeAdmin);
      setRecycleBin(recycleRes.data);

      if (activeTab === 'submitted') {
        if (activeAdmin.length > 0 && (!selected || selected.status === 'rejected')) setSelected(activeAdmin[0]);
        else if (activeAdmin.length === 0) setSelected(null);
      } else {
        if (recycleRes.data.length > 0 && (!selected || selected.status !== 'rejected')) setSelected(recycleRes.data[0]);
        else if (recycleRes.data.length === 0) setSelected(null);
      }
    } catch (error) {
      console.error("Failed to fetch admin data", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const handleStatusUpdate = async (status: 'approved' | 'rejected') => {
    if (!selected) return;
    try {
      await api.put(`/admin/proposals/${encodeURIComponent(selected.reference_number)}/status`, { status });
      await fetchData(); 
    } catch (error) {
      console.error(error);
      alert(`Failed to mark as ${status}`);
    }
  };

  const handleRestore = async () => {
    if (!selected) return;
    try {
      await api.put(`/admin/proposals/${encodeURIComponent(selected.reference_number)}/restore`);
      await fetchData();
    } catch (error) {
      console.error(error);
      alert("Failed to restore.");
    }
  };

  const handlePermanentDelete = async () => {
    if (!selected) return;
    if (!confirm("Are you sure? This will delete the proposal permanently.")) return;
    try {
      await api.delete(`/admin/proposals/${encodeURIComponent(selected.reference_number)}`);
      await fetchData();
    } catch (error) {
      console.error(error);
      alert("Failed to delete permanently.");
    }
  };

  const activeList = activeTab === 'submitted' ? submitted : recycleBin;

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <span className="px-2 py-1 bg-red-500/10 text-red-500 border border-red-500/30 text-xs font-semibold rounded">Admin Only</span>
        <h1 className="text-3xl font-bold text-primary">Admin Panel</h1>
      </div>
      <p className="text-muted mb-8">Review, approve, reject and manage submitted proposals</p>

      {/* The Grid now contains EVERYTHING (Buttons + List + Detail View) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* LEFT COLUMN: Buttons + Scrollable List */}
        <div className="col-span-1 flex flex-col h-150">
          
          {/* BUTTONS MOVED HERE: Now the right box will perfectly align with this row */}
          <div className="flex gap-2 mb-4 shrink-0">
            <button 
              onClick={() => setActiveTab('submitted')}
              className={`px-4 py-2 text-sm font-medium rounded shadow-sm transition-colors ${
                activeTab === 'submitted' ? 'btn-accent' : 'border border-theme text-muted bg-surface hover:text-primary'
              }`}
            >
              Submitted <span className="ml-1 bg-white/20 px-1.5 py-0.5 rounded-full text-xs">{submitted.length}</span>
            </button>
            <button 
              onClick={() => setActiveTab('recycle')}
              className={`px-4 py-2 text-sm font-medium rounded shadow-sm transition-colors ${
                activeTab === 'recycle' ? 'btn-accent' : 'border border-theme text-muted bg-surface hover:text-primary'
              }`}
            >
              Recycle Bin <span className="ml-1 bg-white/20 px-1.5 py-0.5 rounded-full text-xs">{recycleBin.length}</span>
            </button>
          </div>

          {/* SCROLLABLE LIST */}
          <div className="space-y-3 overflow-y-auto pr-2 flex-1">
            {loading ? (
              <div className="flex justify-center py-10"><div className="spinner w-6 h-6 rounded-full animate-spin"></div></div>
            ) : activeList.length === 0 ? (
              <p className="text-muted">No proposals in this view.</p>
            ) : (
              activeList.map((prop) => (
                <div 
                  key={prop.reference_number}
                  onClick={() => setSelected(prop)}
                  className={`card p-4 rounded-lg cursor-pointer transition-colors ${
                    selected?.reference_number === prop.reference_number ? 'border-(--accent) ring-1 ring-(--accent) bg-(--bg-card-hover)' : ''
                  }`}
                >
                  <div className="text-accent text-sm font-medium mb-2 break-all line-clamp-1">
                    {prop.reference_number.includes('tnid=') 
                      ? `Tender ID: ${prop.reference_number.split('tnid=')[1]?.split('&')[0]}` 
                      : prop.reference_number}
                  </div>
                  
                  <span className={`px-2 py-0.5 text-xs rounded border ${
                    prop.status === 'approved' ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30' : 
                    prop.status === 'rejected' ? 'bg-red-500/10 text-red-500 border-red-500/30' : 
                    'bg-amber-500/10 text-amber-500 border-amber-500/30'
                  }`}>
                    {prop.status || 'submitted'}
                  </span>
                  
                  <div className="flex justify-between items-end mt-2">
                    <div className="text-xs text-muted">
                      {new Date(prop.created_at).toLocaleDateString()}
                    </div>
                    {activeTab === 'recycle' && prop.days_remaining !== undefined && (
                      <div className="text-xs text-red-400">
                        {prop.days_remaining} days left
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Detail View */}
        {/* CSS FIX: Dynamic classes. When empty, it uses `h-32 self-start` to stay small. When selected, it expands to `h-[600px]` */}
        <div className={`col-span-1 lg:col-span-2 card rounded-lg p-6 flex flex-col transition-all duration-300 ${
          selected ? 'h-150' : 'h-32 self-start items-center justify-center'
        }`}>
          {selected ? (
            <>
              <div className="flex justify-between items-start border-b border-theme pb-4 mb-4">
                <div className="pr-4 min-w-0">
                  <div className="text-accent font-medium mb-1 break-all">
                    {selected.reference_number.includes('tnid=') 
                      ? `Tender ID: ${selected.reference_number.split('tnid=')[1]?.split('&')[0]}` 
                      : selected.reference_number}
                  </div>
                  <div className="text-xs text-muted">Submitted by: {selected.submitted_by || "user_system"}</div>
                </div>
                
                <div className="flex gap-2 shrink-0">
                  {activeTab === 'submitted' ? (
                    <>
                      <button onClick={() => handleStatusUpdate('rejected')} className="px-4 py-2 bg-red-500/10 text-red-500 border border-red-500/30 rounded text-sm hover:bg-red-500/20 transition-colors">
                        Reject
                      </button>
                      <button onClick={() => handleStatusUpdate('approved')} className="px-4 py-2 bg-emerald-500/10 text-emerald-500 border border-emerald-500/30 rounded text-sm hover:bg-emerald-500/20 transition-colors">
                        Approve
                      </button>
                    </>
                  ) : (
                    <>
                      <button onClick={handlePermanentDelete} className="px-4 py-2 bg-red-500/10 text-red-500 border border-red-500/30 rounded text-sm hover:bg-red-500/20 transition-colors">
                        Delete Immediately
                      </button>
                      <button onClick={handleRestore} className="px-4 py-2 bg-emerald-500/10 text-emerald-500 border border-emerald-500/30 rounded text-sm hover:bg-emerald-500/20 transition-colors">
                        Restore
                      </button>
                    </>
                  )}
                </div>
              </div>
              
              <div className="flex-1 overflow-y-auto pr-2">
                <div className="tiptap max-w-none">
                  <ReactMarkdown>
                    {selected.edited_content || selected.draft_content || ""}
                  </ReactMarkdown>
                </div>
              </div>
            </>
          ) : (
            <div className="text-muted">Select a proposal to review</div>
          )}
        </div>
      </div>
    </div>
  );
}