"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Proposal } from "@/types";
import Link from "next/link";
import { useUser } from "@clerk/nextjs";
import ReactMarkdown from "react-markdown";

export default function ProposalsPage() {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [editingProposal, setEditingProposal] = useState<Proposal | null>(null);
  const [editContent, setEditContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'edit' | 'preview'>('edit');

  const { user } = useUser();

  const fetchProposals = async () => {
    try {
      const response = await api.get('/proposals');
      // ONLY show drafts. Once submitted, they disappear from this view.
      setProposals(response.data.filter((p: Proposal) => !p.status || p.status === 'draft' || p.status === 'edited'));
    } catch (error) {
      console.error("Failed to fetch proposals", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProposals();
  }, []);

  const handleEditClick = (proposal: Proposal) => {
    setEditingProposal(proposal);
    setEditContent(proposal.edited_content || proposal.draft_content);
    setActiveTab('edit'); 
  };

  const handleSave = async () => {
    if (!editingProposal) return;
    setSaving(true);
    try {
      await api.put(`/proposals/${encodeURIComponent(editingProposal.reference_number)}`, { edited_content: editContent });
      await fetchProposals();
      alert("Draft saved successfully!");
    } catch (error) {
      console.error(error);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    if (!editingProposal) return;
    if (!confirm("Are you sure you want to submit this to the Admin for review?")) return;
    
    setSaving(true);
    try {
      await api.put(`/proposals/${encodeURIComponent(editingProposal.reference_number)}`, { edited_content: editContent });
      await api.post(`/proposals/${encodeURIComponent(editingProposal.reference_number)}/submit`, { user_id: user?.id ?? "unknown" });
      
      setEditingProposal(null);
      await fetchProposals();
    } catch (error) {
      console.error(error);
      alert("Failed to submit.");
    } finally {
      setSaving(false);
    }
  };

  if (editingProposal) {
    return (
      <div className="max-w-5xl mx-auto pb-20">
        <button onClick={() => setEditingProposal(null)} className="text-muted hover:text-primary text-sm mb-6 inline-block">
          &larr; Back to List
        </button>
        
        <div className="card rounded-lg p-6 shadow-md">
          <div className="flex justify-between items-start border-b border-theme pb-4 mb-6">
            <div>
              <h2 className="text-xl font-bold text-primary">Edit Proposal</h2>
              <p className="text-accent text-sm mt-1 break-all">
                {editingProposal.reference_number.includes('tnid=') 
                ? `Tender ID: ${editingProposal.reference_number.split('tnid=')[1]?.split('&')[0]}` 
                : editingProposal.reference_number}
              </p>
            </div>
            <div className="flex gap-3">
              <button onClick={handleSave} disabled={saving} className="btn-outline-accent px-4 py-2 rounded text-sm font-medium">
                {saving ? "Saving..." : "Save Draft"}
              </button>
              <button onClick={handleSubmit} disabled={saving} className="btn-accent px-4 py-2 rounded text-sm font-medium">
                Submit to Admin
              </button>
            </div>
          </div>

          <div className="flex gap-6 border-b border-theme mb-4">
            <button 
              onClick={() => setActiveTab('edit')} 
              className={`pb-3 text-sm font-medium transition-colors ${activeTab === 'edit' ? 'text-accent border-b-2 border-(--accent) -mb-px' : 'text-muted hover:text-primary'}`}
            >
              Write & Edit
            </button>
            <button 
              onClick={() => setActiveTab('preview')} 
              className={`pb-3 text-sm font-medium transition-colors ${activeTab === 'preview' ? 'text-accent border-b-2 border-(--accent) -mb-px' : 'text-muted hover:text-primary'}`}
            >
              Live Document Preview
            </button>
          </div>

          {activeTab === 'edit' ? (
            <textarea
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              className="w-full h-150 input-theme p-5 rounded font-mono text-sm leading-relaxed resize-none focus:ring-1 focus:ring-(--accent) outline-none"
              placeholder="Edit your AI proposal here..."
            />
          ) : (
            <div className="w-full h-150 bg-surface border border-theme p-6 rounded overflow-y-auto">
              <div className="tiptap max-w-none">
                <ReactMarkdown>{editContent || ""}</ReactMarkdown>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-primary">Active Drafts</h1>
        <p className="text-muted mt-1">Review and refine AI-generated bid responses before submission</p>
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><div className="spinner w-8 h-8 rounded-full animate-spin"></div></div>
      ) : proposals.length === 0 ? (
        <div className="text-center py-20 card rounded-lg">
          <p className="text-lg text-primary">No active drafts.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {proposals.map((proposal) => (
            <div key={proposal.reference_number} className="card rounded-lg p-5 flex flex-col md:flex-row justify-between gap-4 hover:border-(--accent) transition-colors">
              <div className="flex-1 pr-4 min-w-0">
                <span className="text-accent text-sm font-medium break-all line-clamp-1">
                  {proposal.reference_number.includes('tnid=') 
                  ? `Tender ID: ${proposal.reference_number.split('tnid=')[1]?.split('&')[0]}` 
                  : proposal.reference_number}
                </span>
                <p className="text-xs text-muted mt-1 mb-3">Generated: {new Date(proposal.created_at).toLocaleDateString()}</p>
                <p className="text-sm text-secondary line-clamp-2">
                  {(proposal.edited_content || proposal.draft_content || "").substring(0, 150)}...
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Link href={`/tenders/${encodeURIComponent(proposal.reference_number)}`} className="px-4 py-2 text-sm bg-surface border border-theme text-primary rounded hover:bg-(--bg-card-hover) transition-colors">
                  View Tender
                </Link>
                <button onClick={() => handleEditClick(proposal)} className="btn-accent px-6 py-2 text-sm rounded font-medium shadow-sm">
                  Edit & Submit
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}