"use client";
import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import { api } from "@/lib/api";
import { Tender } from "@/types";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

export default function TenderDetailsPage() {
  const params = useParams();
  const router = useRouter();
  const id = decodeURIComponent(params.id as string);

  const [tender, setTender] = useState<Tender | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [generatedDraft, setGeneratedDraft] = useState<string | null>(null);

  useEffect(() => {
    const fetchTender = async () => {
      try {
        const response = await api.get(`/tenders/${encodeURIComponent(id)}`);
        setTender(response.data);
      } catch (error) {
        console.error("Failed to fetch tender", error);
      } finally {
        setLoading(false);
      }
    };
    if (id) fetchTender();
  }, [id]);

  const handleGenerate = async () => {
    setGenerating(true);
    setGeneratedDraft(null);
    try {
      // THE FIX: Sending the ID safely in the JSON body to the clean endpoint
      const response = await api.post('/generate-draft', {
        reference_number: id
      });
      
      setGeneratedDraft(response.data.draft_content);
    } catch (error) {
      console.error(error);
      alert("Generation failed. Check browser console.");
    } finally {
      setGenerating(false);
    }
  };

  if (loading) return <div className="flex justify-center py-20"><div className="spinner w-8 h-8 rounded-full animate-spin"></div></div>;
  if (!tender) return <div className="text-center py-20 text-primary">Tender not found.</div>;

  return (
    <div className="max-w-4xl mx-auto pb-20">
      <Link href="/" className="text-muted hover:text-primary text-sm mb-6 inline-block">
        &larr; Back to Tenders
      </Link>

      <div className="card rounded-lg p-6 mb-6">
        <div className="flex justify-between items-start mb-4 gap-2">
          <span className="text-accent text-sm font-medium break-all pr-4">{tender.reference_number}</span>
        </div>

        <h1 className="text-2xl font-bold text-primary mb-6">{tender.title}</h1>

        <div className="grid grid-cols-2 gap-6 text-sm pt-4 border-t border-theme">
          <div className="col-span-2 md:col-span-1 min-w-0">
            <span className="block text-muted mb-1">Organization</span>
            <span className="text-primary block truncate" title={tender.organization}>{tender.organization}</span>
          </div>
          <div className="col-span-2 md:col-span-1">
            <span className="block text-muted mb-1">Timeline</span>
            <span className="text-primary block">Opened: {tender.epublished_date || "N/A"}</span>
            <span className="text-primary block mt-1">Closes: {tender.closing_date}</span>
          </div>
        </div>
      </div>

      <div className="card rounded-lg p-6 mb-6">
        <h2 className="text-lg font-bold text-primary mb-1">AI Proposal Draft</h2>
        <p className="text-muted text-sm mb-6">Generate a structured proposal response using Gemini AI</p>

        <button 
          onClick={handleGenerate}
          disabled={generating}
          className="w-full btn-accent py-3 rounded-md font-medium"
        >
          {generating ? "Generating Draft..." : "Generate Proposal Draft"}
        </button>
      </div>

      {generatedDraft && (
        <div className="card rounded-lg p-6 border-(--accent) ring-1 ring-(--accent) shadow-lg mt-6">
          <div className="flex justify-between items-center mb-6">
            <h3 className="text-xl font-bold text-primary">Draft Generated Successfully</h3>
            <span className="px-3 py-1 bg-emerald-500/10 text-emerald-500 border border-emerald-500/30 rounded text-xs font-medium">Ready for Review</span>
          </div>
          
          <div className="bg-surface p-6 rounded border border-theme h-96 overflow-y-auto">
            <div className="tiptap max-w-none text-sm text-secondary">
              <ReactMarkdown>
                {generatedDraft || ""}
              </ReactMarkdown>
            </div>
          </div>

          <button 
            onClick={() => router.push('/proposals')}
            className="w-full btn-accent py-3 rounded-md font-medium mt-6 shadow-sm"
          >
            Continue to Edit & Submit &rarr;
          </button>
        </div>
      )}
    </div>
  );
}