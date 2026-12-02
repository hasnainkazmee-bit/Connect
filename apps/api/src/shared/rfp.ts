/** RFP contracts. All company identifiers are server-derived; clients cannot impersonate them. */
export type RfpScope =
  "Design" | "Procurement" | "Construction" | "Commissioning" | "O&M";
export type RfpFile = {
  id: string;
  name: string;
  bytes: number;
  type: string;
  url: string;
};
export type RfpBrief = {
  title: string;
  projectType: string;
  description: string;
  systemSize: string;
  systemUnit: string;
  site: string;
  scope: RfpScope[];
  deliverables: { id: string; text: string }[];
  module: string;
  inverter: string;
  storage: string;
  access: string;
  shutdown: string;
  interconnection: string;
  fileIds: string[];
  mode: "build" | "upload";
  submission: {
    approach: boolean;
    team: boolean;
    schedule: boolean;
    commercial: boolean;
    documents: boolean;
  };
  deadline: string;
  decision: string;
  mobilisation: string;
  clarification: string;
  notes: string;
  weights: { experience: number; approach: number; commercial: number };
  visibility: "public" | "invite_only";
};
export type RfpCompany = {
  id: string;
  name: string;
  logo_url: string;
  location: string;
  services: string[];
  type: string;
};
export type RfpRecord = RfpBrief & {
  id: string;
  company: string;
  publisherCompany: string;
  companyDetails: RfpCompany;
  status: "draft" | "open" | "closed" | "selected";
  version: number;
  files: RfpFile[];
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  selectedCompany: string | null;
  selectedProposalId: string | null;
  invited: boolean;
  saved: boolean;
  invitationCount: number;
  proposalCount: number;
  canManage: boolean;
  canRespond: boolean;
};
export type RfpProposalInput = {
  approach: string;
  team: string;
  schedule: string;
  commercial: string;
  fileIds: string[];
};
export type RfpProposal = RfpProposalInput & {
  id: string;
  rfpId: string;
  company: string;
  companyDetails: RfpCompany;
  files: RfpFile[];
  version: number;
  revision: number;
  status: "draft" | "submitted" | "selected" | "not_selected";
  submittedAt: string | null;
  hasUnsubmittedChanges: boolean;
  createdAt: string;
  updatedAt: string;
};
