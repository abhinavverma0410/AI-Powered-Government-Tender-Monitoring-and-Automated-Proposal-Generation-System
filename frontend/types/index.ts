export interface Tender {
    reference_number: string;
    title: string;
    organization: string;
    closing_date: string;
    source_link: string;
    proposal_drafted: boolean;
    created_at: string;
    corrigendum_status: string; 
    epublished_date: string;    
    opening_date: string;       
}

export interface Proposal {
    reference_number: string;     // Changed from id/tender_reference_number
    draft_content: string;        // Changed from content
    edited_content?: string;
    status?: string;
    created_at: string;
    submitted_by?: string;
    submitted_at?: string;
}