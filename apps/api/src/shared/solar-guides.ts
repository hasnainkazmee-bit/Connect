/** Public editorial content. Keep HTML, Markdown and schema on this same source. */
export type GuideLink = { label: string; path: string };
export type SolarGuide = {
  slug: string;
  title: string;
  summary: string;
  published: string;
  modified: string;
  sections: {
    id: string;
    title: string;
    paragraphs: string[];
    items?: string[];
    links?: GuideLink[];
  }[];
  action: GuideLink;
};

// Editorial dates change only when the guide changes, never on each request.
export const solarGuides: SolarGuide[] = [
  {
    slug: "find-solar-companies",
    title: "How to find the right company for a solar project",
    summary:
      "Start with the work you need, then check service coverage, relevant projects and the evidence behind each company’s claims. Colabb lets you compare installers, manufacturers, developers and other solar businesses before you contact them.",
    published: "2026-12-10",
    modified: "2026-12-10",
    sections: [
      {
        id: "company-or-service",
        title: "Should I search by company type or by service?",
        paragraphs: [
          "Use company type to find a part of the industry: installers, manufacturers, distributors, developers or EPC companies. Use a service when you already know the work you need, such as installation, electrical work, roofing, design, battery storage or maintenance.",
          "A manufacturer may make equipment without installing it. An installer may install equipment from several brands. A developer may organize a project and hire other companies to deliver it. Check the listed services instead of assuming a company’s type covers your entire scope.",
        ],
        links: [
          { label: "Browse company types", path: "/providers/types" },
          { label: "Browse services and locations", path: "/services" },
        ],
      },
      {
        id: "service-area",
        title: "Does a nearby office mean the company serves my site?",
        paragraphs: [
          "No. A headquarters address and a service area describe different things. Colabb’s service pages include companies based in the selected location or with recorded coverage for that service. Confirm the actual project address, scope and availability with the company.",
          "For example, the Ohio solar installation page is a starting point for an Ohio project. A company listed there is not automatically available in every Ohio city. City pages use a recorded city location or explicit city coverage, rather than treating every statewide provider as local to every city.",
        ],
        links: [
          {
            label: "Find solar installation companies in Ohio",
            path: "/services/solar-installation/ohio",
          },
        ],
      },
      {
        id: "compare-evidence",
        title: "What should I compare on a company profile?",
        paragraphs: [
          "Compare the information that relates to your own project. A complete profile gives you more to evaluate; its position in the directory is not an endorsement or a guarantee of suitability.",
        ],
        items: [
          "Scope: the specific services offered and the work the company excludes.",
          "Experience: projects with a similar system, site type or delivery requirement, plus the company’s role in that work.",
          "Coverage: the service area and the team’s availability for your dates.",
          "Credentials: the named holder, issuer, scope and expiry, checked against the source where available.",
          "Equipment: the named product family and manufacturing-origin source, rather than a general assumption about the whole brand.",
        ],
        links: [
          {
            label: "Understand profile marks and credentials",
            path: "/help/trust",
          },
        ],
      },
      {
        id: "manufacturer",
        title: "How do I find panel, battery or inverter manufacturers?",
        paragraphs: [
          "Open Manufacturers and choose the product category. Colabb’s product-category lists use researched product-line records. On the profile, look for the product description, origin note, linked source and the date the source was checked.",
          "An origin note or certification can apply to one product family, factory or model. Confirm the exact equipment, current documentation and commercial terms directly with the manufacturer or supplier before purchasing.",
        ],
        links: [
          {
            label: "Solar panel manufacturers",
            path: "/providers/types/manufacturers/solar-panels",
          },
          {
            label: "Battery manufacturers",
            path: "/providers/types/manufacturers/batteries",
          },
          {
            label: "Inverter manufacturers",
            path: "/providers/types/manufacturers/inverters",
          },
        ],
      },
      {
        id: "next-step",
        title: "What should I send when I contact a company?",
        paragraphs: [
          "Describe the location, system size, work package, target dates and the information you already have. For example: installation and commissioning for a 250 kW DC warehouse project in Cleveland, with design complete and a planned operating shutdown. This is an illustrative brief, not an available Colabb job.",
          "Post a job when the work is defined. Use an RFP when you need companies to propose an approach as well as commercial terms. Colabb’s jobs are company-to-company work opportunities, not employee vacancies.",
        ],
        links: [
          {
            label: "Choose between a job and an RFP",
            path: "/guides/solar-job-or-rfp",
          },
        ],
      },
    ],
    action: { label: "Find a company", path: "/providers" },
  },
  {
    slug: "solar-job-or-rfp",
    title: "Should you post a solar job or an RFP?",
    summary:
      "Post a job for a defined work package that companies can quote. Use an RFP when you need a proposed technical approach, deliverables, schedule and commercial proposal. Both let your company review responses before choosing who to work with.",
    published: "2026-12-10",
    modified: "2026-12-10",
    sections: [
      {
        id: "job",
        title: "When is a job the right fit?",
        paragraphs: [
          "Choose a job when you can describe the work clearly enough for a company to quote. Examples include an installation crew for a defined rooftop scope, electrical work against supplied drawings, or maintenance on a specified system. These examples describe possible scopes, not work currently available on Colabb.",
          "Add the scope, location, timing, files, questions and work checklist. Review the company matches, invite companies to quote and compare their proposals. Matching helps you find candidates; it does not award the job for you.",
        ],
        links: [{ label: "See how hiring a company works", path: "/hire" }],
      },
      {
        id: "rfp",
        title: "When do you need a request for proposals?",
        paragraphs: [
          "Use an RFP when the way a company will deliver the work matters alongside its price. A commercial solar-and-storage project may need a proposed solution, engineering assumptions, project team, delivery plan and supporting documents before you can compare responses fairly.",
          "Colabb’s RFP builder has five steps: Overview, Scope, Submission, Schedule and Review. Build the brief in Colabb or upload an existing RFP document as the main reference. You still set the submission requirements, dates and evaluation criteria.",
        ],
        links: [{ label: "Browse public RFPs", path: "/network/rfps" }],
      },
      {
        id: "scope",
        title: "What belongs in the solar RFP scope?",
        paragraphs: [
          "Separate the work you are asking for from the equipment and site conditions that constrain it. In Colabb, select the applicable scope areas: Design, Procurement, Construction, Commissioning and O&M. Add concrete deliverables so respondents can explain what they will hand over.",
        ],
        items: [
          "Project and site: title, project type, system size with units, and location.",
          "Deliverables: for example, a design package, installation plan, commissioning results or handover documents.",
          "Technical requirements: modules, inverter and storage requirements where applicable.",
          "Site constraints: access, operating shutdowns and interconnection conditions.",
          "Reference files: plans, layouts and the existing RFP document if you have one.",
        ],
      },
      {
        id: "submissions",
        title: "How do you make proposals easier to compare?",
        paragraphs: [
          "Ask every respondent for the same information. Colabb lets you require a technical approach, team and experience, delivery schedule, commercial proposal and supporting documents. Describe assumptions or exclusions you want them to state explicitly.",
          "Set the proposal deadline, selection decision and target mobilisation dates. The RFP also records evaluation weights for experience, approach and commercial terms. Choose weights that reflect your project, and use them consistently when reviewing proposals.",
        ],
      },
      {
        id: "review",
        title: "What happens before you select a company?",
        paragraphs: [
          "Review the full scope and audience before publishing. Public briefs can be read without signing in; invite-only work has a restricted audience. Keep confidential details out of public descriptions and confirm who can access each attachment.",
          "Compare the responses, clarify omissions and agree the scope with the selected company. Payments are arranged between companies; Colabb does not provide escrow or process card payments.",
        ],
        links: [
          {
            label: "Read about agreements and payments",
            path: "/help/payments",
          },
          {
            label: "Understand public and private information",
            path: "/help/privacy",
          },
        ],
      },
    ],
    action: { label: "Post a job", path: "/jobs/new" },
  },
  {
    slug: "colabb-for-solar-companies",
    title: "What can your solar company do on Colabb?",
    summary:
      "Colabb is Sunhub’s professional network for the solar industry. Your company can show its services and projects, share updates, join discussions, find work and hire other companies. The same company profile supports both hiring and getting hired.",
    published: "2026-12-10",
    modified: "2026-12-10",
    sections: [
      {
        id: "browse",
        title: "Do you need an account to browse?",
        paragraphs: [
          "No. Visitors can read public company profiles, posts, project examples and public community discussions. You do not need to follow a company to read its public posts. Sign in to follow, react, comment, publish, join a community or respond to work.",
          "The public directory includes both company-managed profiles and unclaimed listings. An unclaimed listing does not mean that the business has joined or endorsed Colabb. The On Colabb mark identifies a managed account; it is not a professional certification.",
        ],
        links: [
          { label: "Read public discussions", path: "/network/posts" },
          { label: "Explore communities", path: "/network/communities" },
        ],
      },
      {
        id: "join",
        title: "How do you join your company’s team?",
        paragraphs: [
          "Create an account and verify your email. During setup, look for your company. Colabb can suggest companies matching your work email domain, but a domain match does not automatically give you control of a company.",
          "If the profile is already managed, request to join or ask an owner or administrator for an invitation. They review team requests. If the listing is unclaimed, use the claim process. If your company is missing, create it. You can also continue on your own.",
        ],
        links: [{ label: "Claim your company profile", path: "/claim" }],
      },
      {
        id: "profile",
        title: "What helps another company understand your work?",
        paragraphs: [
          "Write an overview that says what you do, for whom and where. Add your actual services, service areas, company logo and relevant project examples. Explain your role in each project, the scope you delivered and the outcome you can substantiate.",
          "More complete profiles have greater visibility in the company directory. Completeness is not a quality rating. Credentials should identify their issuer and scope, and product or manufacturing claims should include the applicable source.",
        ],
        links: [
          {
            label: "See what buyers compare",
            path: "/guides/find-solar-companies",
          },
        ],
      },
      {
        id: "network",
        title: "How do project updates and communities help?",
        paragraphs: [
          "A profile explains what your company offers. Posts show what you are working on: a completed installation, equipment experience or a useful question. Add a clear caption to images or video so readers can understand the project and your contribution.",
          "Communities bring discussions around a shared topic together. Public discussions can be read and shared outside Colabb. Private discussions require access. Choose the right audience before sharing client details, project documents or site information.",
        ],
        links: [{ label: "Open the public feed", path: "/network" }],
      },
      {
        id: "hire-and-get-hired",
        title: "Can the same company hire and get hired?",
        paragraphs: [
          "Yes. Your company can respond to jobs and RFPs while posting work for other businesses. For example, an installer might hire an electrical contractor on one project and provide installation services on another.",
          "Browse the available scope and requirements before preparing a response. Publishing a profile or following a company does not guarantee enquiries, invitations or work. Keep your profile current and use a proposal to explain why your team fits that particular project.",
        ],
        links: [
          { label: "Find company-to-company work", path: "/jobs" },
          { label: "Choose a job or an RFP", path: "/guides/solar-job-or-rfp" },
        ],
      },
    ],
    action: { label: "Set up your company", path: "/signup" },
  },
];

export const findSolarGuide = (slug: string) =>
  solarGuides.find((guide) => guide.slug === slug);
