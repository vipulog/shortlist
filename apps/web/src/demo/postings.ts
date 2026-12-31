import type { ApplicationStatus } from '@shortlist/contracts';

export const profiles = {
  backend: {
    label: 'Backend Engineer',
    experience:
      'Migrated 12 million order records to PostgreSQL without downtime. Built Node.js APIs for checkout and added idempotent webhook retries. Cut p95 latency from 430 to 190 ms with query plans and Redis caching.',
  },
  fullStack: {
    label: 'Full Stack Developer',
    experience:
      'Shipped a React and TypeScript returns portal backed by Node.js and PostgreSQL. Designed the refund API, paired with support staff on usability tests and added Playwright coverage for the full checkout flow.',
  },
  frontend: {
    label: 'Frontend Developer',
    experience:
      'Built a React component library in TypeScript for four product teams. Tested keyboard navigation and screen reader support, then added accessible charts and a virtualized orders table to the merchant dashboard.',
  },
};

export type Posting = {
  title: string;
  company: string;
  location: string;
  score: number;
  resume: keyof typeof profiles | null;
  years: number | null;
  description: string;
  reasoning: string;
  risks?: string[];
  manual?: boolean;
  status?: ApplicationStatus;
  followUpDays?: number;
  notes?: string;
};

// Each group represents a search session, newest first. Manual entries
// appear alongside the search but do not contribute to discovery counts.
export const sessions: Posting[][] = [
  [
    {
      title: 'Backend Engineer',
      company: 'Northstar Labs',
      location: 'Bengaluru',
      score: 94,
      resume: 'backend',
      years: 3,
      description:
        'Move our billing service from a legacy database to PostgreSQL while keeping checkout available. You will own the Node.js API and investigate slow queries with our payments team.\n\nThis role includes rotating night shifts. New hires sign a two-year employment bond. Training lasts six weeks.',
      reasoning:
        'The Backend Engineer resume documents a zero-downtime migration of 12 million orders and a measurable drop in API latency. Both directly address the billing migration. The Full Stack version focuses more on the returns portal.',
      risks: [
        'Rotating night shifts are required.',
        'New hires must sign a two-year employment bond.',
        'Pay during the six weeks of training is unspecified.',
      ],
    },
    {
      title: 'Full Stack Developer',
      company: 'Acorn Systems',
      location: 'Remote, India',
      score: 89,
      resume: 'fullStack',
      years: 2,
      description:
        'Build a self-service exchange portal from the React screens through to the refund API. Interview store managers, test with Playwright and ship weekly. Flexible daytime hours.',
      reasoning:
        'The returns portal is a close match. The Full Stack resume covers both the refund API and user testing with support staff, plus end-to-end tests.',
    },
    {
      title: 'UI Engineer',
      company: 'Mosaic Grove',
      location: 'Pune',
      score: 91,
      resume: 'frontend',
      years: 3,
      description:
        'Lead the accessibility pass on a React design system. Partner with designers to document keyboard interactions for tables and menus.',
      reasoning:
        'The Frontend resume highlights keyboard and screen reader testing on a library shared by four teams.',
    },
    {
      title: 'API Engineer',
      company: 'Orbit Foundry',
      location: 'Hyderabad',
      score: 86,
      resume: 'backend',
      years: null,
      description:
        'Design reliable webhooks for a shipping platform. Support merchants during their first integration and document retry behavior.',
      reasoning:
        'Idempotent webhook retries in the checkout service provide a clear example of handling duplicate deliveries.',
      manual: true,
    },
    {
      title: 'Platform Engineer',
      company: 'Cloudhaven',
      location: 'Remote, India',
      score: 68,
      resume: 'backend',
      years: 4,
      description:
        'Operate a Kubernetes fleet and help teams tune PostgreSQL workloads. Join a weekly on-call rotation.',
      reasoning:
        'Database tuning is a strength. The resume does not show Kubernetes operations or four years of experience.',
      risks: ['Ask how often on-call requires overnight work.'],
    },
    {
      title: 'Engineering Manager',
      company: 'Harbor Digital',
      location: 'Mumbai',
      score: 32,
      resume: null,
      years: 8,
      description:
        'Manage two engineering teams, own headcount planning and coach managers. Prior experience hiring and managing six or more engineers required.',
      reasoning:
        'None of the resumes show people management or hiring responsibility. This is a management role despite the engineering title.',
    },
    {
      title: 'Product Engineer',
      company: 'Relay Works',
      location: 'Chennai',
      score: 82,
      resume: 'fullStack',
      years: 2,
      description:
        'Take a merchant analytics feature from prototype to launch using TypeScript, React and SQL.',
      reasoning:
        'The returns project shows ownership of a merchant workflow across the UI and API.',
    },
    {
      title: 'Frontend Developer',
      company: 'Copper Finch',
      location: 'Bengaluru',
      score: 78,
      resume: 'frontend',
      years: 3,
      description:
        'Develop live reporting charts in React. The first month is an unpaid evaluation.',
      reasoning: 'Accessible dashboard charts are relevant, though real-time streaming is a gap.',
      risks: ['The first month is unpaid.'],
    },
  ],
  [
    {
      title: 'Node.js Developer',
      company: 'Parcel Mint',
      location: 'Noida',
      score: 87,
      resume: 'backend',
      years: 3,
      description: 'Build rate-limited Node.js endpoints and use Redis to cache carrier quotes.',
      reasoning:
        'The latency reduction from Redis caching is a useful example for carrier lookups.',
    },
    {
      title: 'React Engineer',
      company: 'Paper Bridge',
      location: 'Remote, India',
      score: 85,
      resume: 'frontend',
      years: null,
      description:
        'Own the accessible grid in a browser-based accounting tool. Handle large spreadsheets without blocking input.',
      reasoning:
        'The virtualized orders table and keyboard testing are directly relevant to large grids.',
    },
    {
      title: 'Data Engineer',
      company: 'Timber Loop',
      location: 'Mumbai',
      score: 46,
      resume: null,
      years: 5,
      description:
        'Maintain Spark pipelines and a Python data warehouse for inventory forecasting.',
      reasoning:
        'The PostgreSQL migration alone does not cover distributed processing or Python pipelines.',
    },
    {
      title: 'Software Engineer II',
      company: 'Cedar Bay',
      location: 'Bengaluru',
      score: 80,
      resume: 'fullStack',
      years: 3,
      description: 'Build TypeScript tools for refund disputes with our customer care team.',
      reasoning: 'The collaboration with support staff on returns maps well to dispute resolution.',
    },
    {
      title: 'Developer Experience Engineer',
      company: 'Fern Circuit',
      location: 'Pune',
      score: 65,
      resume: 'frontend',
      years: 3,
      description:
        'Build a component documentation site and maintain a CLI for scaffolding new web applications.',
      reasoning: 'Sharing a component library across teams is relevant. CLI tooling is missing.',
    },
    {
      title: 'Senior Backend Developer',
      company: 'Tidal Map',
      location: 'Kochi',
      score: 61,
      resume: 'backend',
      years: 6,
      description:
        'Design event-driven order processing with Kafka and PostgreSQL. Mentor three developers.',
      reasoning:
        'Order migrations and webhook reliability transfer well. Kafka and formal mentoring are gaps.',
    },
    {
      title: 'Web Developer',
      company: 'Blue Orchard',
      location: 'Delhi',
      score: 54,
      resume: 'fullStack',
      years: null,
      description:
        'Work across our web properties and take on other duties as needed. Specific team and stack assigned after joining.',
      reasoning: 'Broad web experience fits, but there is too little detail to assess the stack.',
      risks: ['Team and technical scope are unspecified until after joining.'],
    },
    {
      title: 'Design Systems Engineer',
      company: 'Quiet Kite',
      location: 'Remote, India',
      score: 92,
      resume: 'frontend',
      years: 2,
      description:
        'Create accessible React primitives and help four product teams adopt shared TypeScript components.',
      reasoning:
        'The Frontend resume describes a library adopted by four teams and hands-on accessibility work.',
    },
    {
      title: 'Integration Developer',
      company: 'Slate Harbor',
      location: 'Gurugram',
      score: 76,
      resume: 'backend',
      years: 3,
      description:
        'Connect checkout webhooks to warehouse systems and troubleshoot missing events.',
      reasoning: 'The checkout retry work is strong evidence for reliable integration delivery.',
    },
    {
      title: 'Mobile Engineer',
      company: 'Signal Pine',
      location: 'Pune',
      score: 38,
      resume: null,
      years: 4,
      description: 'Ship native Android applications using Kotlin and Jetpack Compose.',
      reasoning: 'The resumes cover web development. None show native Android delivery.',
    },
  ],
  [
    {
      title: 'Checkout Engineer',
      company: 'Ripple Cart',
      location: 'Remote, India',
      score: 90,
      resume: 'fullStack',
      years: 3,
      description: 'Build a React checkout and protect payment paths with browser tests.',
      reasoning: 'The resume covers the complete checkout test suite plus refund API ownership.',
      status: 'saved',
      notes: 'Tailor the opening paragraph around checkout tests.',
    },
    {
      title: 'Accessibility Engineer',
      company: 'Olive Lane',
      location: 'Chennai',
      score: 84,
      resume: 'frontend',
      years: 2,
      description: 'Audit React forms and fix keyboard and screen reader issues.',
      reasoning:
        'The component library accessibility work is a strong starting point for form audits.',
      status: 'saved',
    },
    {
      title: 'Database Developer',
      company: 'Quartz Hill',
      location: 'Bengaluru',
      score: 81,
      resume: 'backend',
      years: 3,
      description: 'Tune PostgreSQL queries for retail reports and plan online schema changes.',
      reasoning: 'The migration and query plan analysis cover both key responsibilities.',
      status: 'saved',
    },
    {
      title: 'TypeScript Developer',
      company: 'Peach Ledger',
      location: 'Jaipur',
      score: 77,
      resume: 'fullStack',
      years: null,
      description: 'Own the customer portal and integrate a Node.js invoice service.',
      reasoning: 'Cross-stack portal delivery matches the mix of UI and API work.',
      status: 'saved',
    },
    {
      title: 'Software Developer',
      company: 'Green Canal',
      location: 'Hyderabad',
      score: 73,
      resume: 'backend',
      years: 4,
      description: 'Build Node.js services for order reconciliation and export data to BigQuery.',
      reasoning: 'Strong order processing background, with no direct BigQuery example.',
      status: 'saved',
    },
  ],
  [
    {
      title: 'Payments Engineer',
      company: 'Lime Avenue',
      location: 'Bengaluru',
      score: 88,
      resume: 'backend',
      years: 3,
      description: 'Add duplicate protection to a payments API and improve checkout reliability.',
      reasoning: 'Idempotent webhooks are a good foundation for duplicate payment protection.',
      status: 'interview',
      followUpDays: 1,
      notes: 'Technical interview at 10 am. Walk through the migration rollback plan.',
    },
    {
      title: 'Web Platform Engineer',
      company: 'Redwood Studio',
      location: 'Remote, India',
      score: 83,
      resume: 'frontend',
      years: 3,
      description: 'Support teams migrating to a shared React toolkit.',
      reasoning: 'The shared component library demonstrates work across product teams.',
      status: 'interview',
      followUpDays: -1,
      notes: 'Ask the recruiter for feedback on the component exercise.',
    },
    {
      title: 'Product Developer',
      company: 'Golden Field',
      location: 'Pune',
      score: 85,
      resume: 'fullStack',
      years: 2,
      description: 'Design, implement and test a self-service onboarding flow.',
      reasoning: 'The returns project shows customer research and end-to-end delivery.',
      status: 'interview',
      followUpDays: 3,
      notes: 'Prepare a short demo of the returns portal.',
    },
    {
      title: 'Services Engineer',
      company: 'Swift River',
      location: 'Kochi',
      score: 79,
      resume: 'backend',
      years: 3,
      description: 'Own shipping label APIs and monitor Redis performance.',
      reasoning: 'API latency tuning and caching are relevant to shipping labels.',
      status: 'screening',
      followUpDays: -2,
      notes: 'Confirm the team’s working hours before scheduling.',
    },
    {
      title: 'UI Developer',
      company: 'Harbor Loom',
      location: 'Mumbai',
      score: 82,
      resume: 'frontend',
      years: 2,
      description: 'Create a responsive merchant dashboard with interactive charts.',
      reasoning: 'The merchant dashboard example is a close match.',
      status: 'screening',
    },
    {
      title: 'Application Developer',
      company: 'Meadow Line',
      location: 'Remote, India',
      score: 84,
      resume: 'fullStack',
      years: 3,
      description: 'Develop internal tools for customer service in React and Node.js.',
      reasoning: 'Work with the support team on the refund workflow is directly relevant.',
      status: 'applied',
    },
    {
      title: 'PostgreSQL Engineer',
      company: 'Plum Square',
      location: 'Delhi',
      score: 75,
      resume: 'backend',
      years: 3,
      description: 'Improve query performance on a large subscription database.',
      reasoning: 'The Backend resume quantifies the impact of query tuning.',
      status: 'applied',
    },
    {
      title: 'Commerce Engineer',
      company: 'Blue Lantern',
      location: 'Remote, India',
      score: 93,
      resume: 'fullStack',
      years: 3,
      description: 'Own returns and exchanges across the store UI and order API.',
      reasoning: 'The self-service returns portal covers both halves of this role.',
      status: 'offer',
      followUpDays: 2,
      notes: 'Review the equity schedule and confirm the start date.',
    },
  ],
  [
    {
      title: 'Night Operations Developer',
      company: 'Moon Mill',
      location: 'Bengaluru',
      score: 69,
      resume: 'backend',
      years: 2,
      description: 'Maintain order APIs on a permanent overnight shift.',
      reasoning: 'API support is relevant. Incident response experience is unclear.',
      risks: ['Permanent night shift.'],
      status: 'dismissed',
    },
    {
      title: 'Senior React Engineer',
      company: 'Amber Field',
      location: 'Pune',
      score: 66,
      resume: 'frontend',
      years: 6,
      description: 'Lead a React architecture group and mentor new team leads.',
      reasoning: 'Strong React background but less leadership experience than requested.',
      status: 'rejected',
      notes: 'Feedback highlighted team leadership. Revisit next year.',
    },
    {
      title: 'Dashboard Developer',
      company: 'Mango Press',
      location: 'Mumbai',
      score: 79,
      resume: 'frontend',
      years: 3,
      description: 'Build reporting dashboards. Five days on site each week.',
      reasoning: 'Accessible charts map well to the reporting focus.',
      status: 'withdrawn',
      notes: 'Commute would take two hours each way.',
    },
    {
      title: 'Systems Programmer',
      company: 'Rain Circuit',
      location: 'Chennai',
      score: 27,
      resume: null,
      years: 5,
      description: 'Write embedded Linux drivers in C for handheld terminals.',
      reasoning: 'None of the resumes include embedded systems experience.',
      status: 'dismissed',
    },
    {
      title: 'Portal Developer',
      company: 'Echo Stone',
      location: 'Remote, India',
      score: 81,
      resume: 'fullStack',
      years: 2,
      description: 'Build a partner portal with React and Node.js.',
      reasoning: 'The returns portal demonstrates the same stack.',
      status: 'ghosted',
    },
    {
      title: 'Backend Specialist',
      company: 'Drift Vale',
      location: 'Hyderabad',
      score: 80,
      resume: 'backend',
      years: 3,
      description:
        'Plan online migrations for a logistics service. Includes a one-year service agreement.',
      reasoning: 'The order migration is a close technical match.',
      risks: ['One-year service agreement.'],
      status: 'declined',
    },
    {
      title: 'Software Engineer I',
      company: 'Oak Parcel',
      location: 'Delhi',
      score: 71,
      resume: 'fullStack',
      years: 1,
      description: 'Build shipping forms during a three-month unpaid trial.',
      reasoning: 'Portal work is relevant but the role offers limited ownership.',
      risks: ['Three-month unpaid trial.'],
      status: 'dismissed',
    },
  ],
];
