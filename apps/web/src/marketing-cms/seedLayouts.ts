/** Phase 2 seed layouts for the apps/web marketing home. */

export const homeLayout = [
  {
    blockType: 'landingHero',
    eyebrow: '',
    lineOne: 'Fees, results, families.',
    lineTwo: 'One school record.',
    brandInLineTwo: false,
    support:
      'MySkolOS keeps admissions, teaching, fees, and family updates on the same student record, so staff are not chasing the same question in three places.',
    primaryCtaLabel: 'Request early access',
    primaryCtaHref: '#join',
    secondaryCtaLabel: 'Tour the platform →',
    secondaryCtaHref: '#platform',
    micro: 'Join the waitlist. No card needed to begin.',
    trustItems: [
      { text: 'Built for Nigerian school rhythms' },
      { text: 'Leaders, staff and families aligned' },
    ],
    lanes: [
      { label: 'Admit', detail: 'Intake applications, reviews and enrolment into the same learner record.' },
      { label: 'Teach', detail: 'Attendance, assessments and report sheets stay with the class day.' },
      { label: 'Settle', detail: 'Fee structures, invoices and balances that match what was billed.' },
      { label: 'Families', detail: 'Parent updates and portal views scoped to their linked children.' },
    ],
    caption: 'Hover a lane to see what it covers.',
  },
  {
    blockType: 'atlasCarousel',
    anchorId: 'whole',
    kicker: 'The whole school picture',
    heading: 'A school is more than billing and report sheets.',
    lede: 'Keep intake, the store, families, classwork, and campus routines on records people can actually open.',
    lanes: [
      {
        lane: 'Admission',
        title: 'Intake without rekeying',
        body: 'Families apply once. Review files, note assessments and admit from the same learner thread.',
        tone: 'paper',
      },
      {
        lane: 'Class Work',
        title: 'Classwork that travels',
        body: 'Typed or photo submissions, question banks, and paper exports, with teacher review before anything leaves the desk.',
        tone: 'feature',
      },
      {
        lane: 'Family',
        title: 'Families in the loop',
        body: 'Shared inbox for private parent messages, announcements out, and replies back for school events.',
        tone: 'paper',
      },
      {
        lane: 'People',
        title: 'People, printable and clear',
        body: 'QR-checkable ID cards, staff roles that match the work, and exports in Excel, PDF or CSV when you need them.',
        tone: 'ink',
      },
      {
        lane: 'Store',
        title: 'Stock that matches the bill',
        body: 'Uniforms, books, and extras issued against the right learner, instead of a separate WhatsApp tally.',
        tone: 'paper',
      },
      {
        lane: 'Branches',
        title: 'Multi-arm without mix-ups',
        body: 'Each campus keeps its own record boundary while you still see the group picture you need.',
        tone: 'feature',
      },
    ],
  },
  {
    blockType: 'spineSection',
    anchorId: 'platform',
    kicker: 'The school day, rethreaded',
    heading: 'Fees and results should share a spine.',
    lede: 'When billing and learning sit on the same learner record, staff stop reconciling three versions of the truth, and families get one answer that holds.',
    panels: [
      {
        tag: 'Finance thread',
        title: 'Bills that stay attached',
        body: 'Raise term charges once. Log what arrived. Leave the open balance on the learner, where it can be checked, questioned, and closed.',
        ticks: [
          { label: 'Structure', value: 'set' },
          { label: 'Invoices', value: 'issued' },
          { label: 'Balance', value: 'live', live: true },
        ],
        ctaLabel: 'Ask about fees →',
        ctaHref: '#join',
      },
      {
        tag: 'Learning thread',
        title: 'Scores that finish clean',
        body: 'Capture CA and exams in the same place the report grows. Totals follow your rules. Release when the school says go.',
        cascade: [{ label: 'Enter' }, { label: 'Total' }, { label: 'Review' }, { label: 'Release' }],
        ctaLabel: 'Ask about results →',
        ctaHref: '#join',
      },
    ],
  },
  {
    blockType: 'howItWorks',
    anchorId: 'how',
    kicker: 'It is as easy as A. B. C.',
    heading: 'How it works',
    lede: "You don't have to change everything in one morning. Onboard the school, enrol students, then let staff and families stay updated from the same record.",
    ctaLabel: 'Request early access',
    ctaHref: '#join',
    steps: [
      {
        title: 'Get Onboarded',
        body: 'Set school details, academic year, classes and fee structure so MySkolOS matches how your school already runs.',
      },
      {
        title: 'Enroll your students',
        body: 'Add student records, classes and guardian links so attendance, results and bills share one identity.',
        focus: true,
      },
      {
        title: 'Everyone stays updated',
        body: 'Teachers, bursars, and parents pick up where work left off, with the view that matches their role.',
      },
    ],
  },
  {
    blockType: 'joinWaitlist',
    anchorId: 'join',
    kicker: 'A clearer school day starts here',
    heading: 'Be one of our pioneer schools',
    pitch: 'Join schools exploring MySkolOS and get priority onboarding support.',
    panelTitle: 'Join MySkolOS early access.',
    panelCopy:
      "Leave your email and, if you'd like, your WhatsApp number. We'll help you take the next step with your school.",
    submitLabel: 'Join early access',
    formNote:
      'By joining, you agree to our Terms of Service and Privacy Policy. This demo form stores nothing on a server. It confirms locally only.',
  },
  {
    blockType: 'pricingPlans',
    anchorId: 'pricing',
    kicker: 'Room to start. Room to grow.',
    heading: 'Pay for the seats you fill',
    headingEmphasis: 'not a skyscraper licence.',
    lede: 'Start free for up to 100 students. Compare what is included before you choose a paid plan. Figures below are illustrative for early access, and they do not start a live checkout.',
    plans: [
      {
        eyebrow: 'Get started free',
        name: 'Free',
        priceTerm: '₦0',
        priceYear: '₦0',
        cap: 'Up to 100 students',
        features: [
          { text: 'School dashboard' },
          { text: 'Student records (up to 100)' },
          { text: 'Attendance tracking' },
          { text: 'Basic fee tracking' },
          { text: 'Digital receipts' },
          { text: 'Termly report sheets' },
          { text: 'Parent communication', missing: true },
        ],
        ctaLabel: 'Get started free',
        ctaHref: '#join',
      },
      {
        eyebrow: 'Most popular',
        name: 'Starter',
        priceTerm: '₦45,000',
        priceYear: '₦162,000',
        cap: 'Up to 200 students',
        featured: true,
        features: [
          { text: 'Everything in Free' },
          { text: 'Fee collection recorded on the student bill' },
          { text: 'Instant digital receipts' },
          { text: 'Report sheets with your school identity' },
          { text: 'Parent communication' },
          { text: 'Staff roles & access' },
          { text: 'Finance overview' },
          { text: 'Works through everyday school rhythms' },
        ],
        ctaLabel: 'Get started',
        ctaHref: '#join',
        note: 'Choose the plan that fits your school.',
      },
      {
        eyebrow: 'Scale with confidence',
        name: 'Growth',
        priceTerm: '₦90,000',
        priceYear: '₦324,000',
        cap: 'Up to 600 students',
        features: [
          { text: 'Everything in Starter' },
          { text: 'Priority onboarding support' },
          { text: 'Deeper finance overview' },
          { text: 'Bulk operations' },
          { text: 'Multi-class management' },
        ],
        ctaLabel: 'Get started',
        ctaHref: '#join',
        note: 'Choose the plan that fits your school.',
      },
    ],
  },
  {
    blockType: 'faq',
    anchorId: 'faq',
    kicker: 'Before you commit the term',
    heading: 'Straight answers.',
    headingEmphasis: 'No sales fog.',
    lede: 'Still deciding? Talk to us on early access.',
    items: [
      {
        question: 'How safe is student data?',
        answer:
          'Each school keeps its own operational record. Access is role-based, sessions stay with the school that signed in, and support access is explicit and time-limited when it is used. We do not invent certifications we have not earned.',
      },
      {
        question: 'Do I pay for a demo?',
        answer:
          'Early access starts with a conversation. Join the waitlist and we will help you take the next step with your school, without a surprise demo fee in the signup form.',
      },
      {
        question: 'Can I use it for multiple schools?',
        answer:
          'Yes. Each school is set up as its own space so records, staff access and family portals stay separated. Ask during onboarding if you run more than one campus.',
      },
      {
        question: 'How do I collect school fees online?',
        answer:
          'Set your fee structure, invoice students, and record payments against the right balances. Online payment options depend on what your school enables during setup. Cash and transfers can still be recorded so the ledger stays complete.',
      },
      {
        question: 'Is MySkolOS live, or do I need to join a waitlist?',
        answer: 'Pioneer schools join through early access. Leave your details below and we will help you take the next step.',
      },
    ],
  },
  {
    blockType: 'guideRail',
    anchorId: 'guides',
    kicker: 'Guides for school owners',
    heading: 'Practical reading before you switch.',
    guides: [
      {
        title: 'Managing tuition without the chaos',
        body: 'What to look for when balances, part payments and receipts keep living in WhatsApp threads.',
        linkLabel: 'Get the guide →',
        linkHref: '#join',
      },
      {
        title: 'Improving parent communication',
        body: 'How schools keep families informed without flooding every staff phone with the same update.',
        linkLabel: 'Get the guide →',
        linkHref: '#join',
      },
      {
        title: 'Going digital without a big-bang cutover',
        body: 'Start with one everyday task, such as attendance, a bill, or results, then widen term by term.',
        linkLabel: 'Get the guide →',
        linkHref: '#join',
      },
    ],
  },
  {
    blockType: 'voiceRail',
    anchorId: 'voices',
    kicker: 'Voice of the platform',
    heading: 'What pioneer schools care about.',
    quotes: [
      {
        quote: '“We needed one place for fees and report sheets, instead of another folder of bank alerts.”',
        attribution: 'Head of School, evaluating MySkolOS',
      },
      {
        quote: '“Parents kept asking for updates we already had. The portal keeps that conversation calm.”',
        attribution: 'School administrator, early access',
      },
      {
        quote: '“The win is starting small: set fees, enrol a class, then bring the rest of the term along.”',
        attribution: 'Proprietor, multi-arm school',
      },
    ],
  },
];

export const featuresLayout = [
  {
    blockType: 'pageHero',
    eyebrow: 'Features',
    title: 'One system for the whole school day',
    breadcrumbLabel: 'Features',
    lede: "Everything a Nigerian private school runs on: fees, results, attendance, parents and records. Built to work together, and to keep working when the network doesn't.",
    primaryCtaLabel: 'Join pioneer schools',
    primaryCtaHref: '/#join',
    secondaryCtaLabel: 'See pricing',
    secondaryCtaHref: '/#pricing',
  },
  {
    blockType: 'featureCatalogue',
    cards: [
      {
        title: 'Fees & payments',
        body: 'Invoices, part payments, receipts and outstanding balances on the same student bill, so bursars stop reconciling three ledgers.',
        href: '/features-fees',
        linkLabel: 'Learn more →',
      },
      {
        title: 'Results & report sheets',
        body: 'CA and exam scores, automatic totals, grades and positions, and report sheets that finish when the school says go.',
        href: '/features-results',
        linkLabel: 'Learn more →',
      },
      {
        title: 'Attendance',
        body: 'Mark attendance in seconds, spot patterns early, and keep families informed when a child is away.',
        href: '/features-attendance',
        linkLabel: 'Learn more →',
      },
      {
        title: 'Parent portal & communication',
        body: 'Receipts, results and announcements delivered to parents through the views your school opens, without flooding every staff phone.',
        href: '/features-parents',
        linkLabel: 'Learn more →',
      },
      {
        title: 'Students & staff',
        body: 'Student records, enrolment, classes and staff roles in one searchable school record with access that matches the work.',
        href: '/features-people',
        linkLabel: 'Learn more →',
      },
    ],
  },
  {
    blockType: 'featureBoard',
    panels: [
      {
        key: 'fees',
        tabLabel: 'Fees',
        kicker: '01. Fees and payments',
        title: 'One bill. One balance. No WhatsApp archaeology.',
        body: 'Structure fees by class and term, invoice once, and keep receipts on the same student thread.',
        ctaLabel: 'Open fees in detail →',
        ctaHref: '/features-fees',
        steps: [{ label: 'Invoices' }, { label: 'Part pay' }, { label: 'Receipts' }, { label: 'Balances' }],
      },
      {
        key: 'results',
        tabLabel: 'Results',
        kicker: '02. Results and report sheets',
        title: 'Scores that total clean and release on purpose.',
        body: 'CA and exams in one place. Totals follow your rules. Release when review is done.',
        ctaLabel: 'Open results in detail →',
        ctaHref: '/features-results',
        steps: [{ label: 'CA' }, { label: 'Exams' }, { label: 'Totals' }, { label: 'Release' }],
      },
      {
        key: 'attendance',
        tabLabel: 'Attendance',
        kicker: '03. Attendance',
        title: 'The register that stays with the class day.',
        body: 'Teachers mark who is in. Leaders see patterns. Families hear when your school sends it.',
        ctaLabel: 'Open attendance in detail →',
        ctaHref: '/features-attendance',
        steps: [{ label: 'Mark' }, { label: 'Patterns' }, { label: 'Notify' }],
      },
      {
        key: 'parents',
        tabLabel: 'Parents',
        kicker: '04. Parent portal and communication',
        title: 'Keep families close without the group-chat chaos.',
        body: 'Guardians see only their linked children. Announcements go out once. Replies stay on record.',
        ctaLabel: 'Open parent portal in detail →',
        ctaHref: '/features-parents',
        steps: [{ label: 'Portal' }, { label: 'Announce' }, { label: 'Replies' }],
      },
      {
        key: 'people',
        tabLabel: 'People',
        kicker: '05. Students and staff',
        title: 'People, roles and classes on one searchable record.',
        body: 'Enrol learners, assign classes, and give staff only the access their work needs.',
        ctaLabel: 'Open students & staff in detail →',
        ctaHref: '/features-people',
        steps: [{ label: 'Enrol' }, { label: 'Roles' }, { label: 'Export' }],
      },
    ],
  },
  {
    blockType: 'centeredCta',
    heading: 'Free for schools with up to 100 students',
    body: 'Join pioneer schools on early access. No card needed to begin.',
    buttonLabel: 'Join early access',
    buttonHref: '/#join',
  },
];

export const freeToolsLayout = [
  {
    blockType: 'pageHero',
    eyebrow: 'Free tools',
    title: 'Free tools for Nigerian schools',
    breadcrumbLabel: 'Free tools',
    lede: 'Quick calculators for teachers, bursars and school owners. Free, no sign-up, and nothing you type leaves your browser.',
  },
  {
    blockType: 'toolCards',
    cards: [
      {
        title: 'Student result calculator',
        body: 'Enter CA and exam scores for one subject. Totals, grades and positions update as you type, with Nigerian-style tie ranking. Paste from Excel and export CSV when you need a sheet.',
        href: '/free-tools-results',
        linkLabel: 'Open the tool →',
      },
      {
        title: 'School fees calculator',
        body: 'Build a term schedule, separate every-term and once-a-session items, plan instalments and sibling discount, and see first-term, session and school-wide collection figures live.',
        href: '/free-tools-fees',
        linkLabel: 'Open the tool →',
      },
    ],
  },
  {
    blockType: 'centeredCta',
    heading: 'Want the whole school day automated?',
    body: 'MySkolOS runs fees, results, attendance and parent updates on one record. Free for up to 100 students on early access.',
    buttonLabel: 'Explore MySkolOS',
    buttonHref: '/features',
  },
];

export const resultsToolLayout = [
  {
    blockType: 'pageHero',
    eyebrow: 'Free tools',
    title: 'Student result calculator',
    breadcrumbLabel: 'Results calculator',
    lede: 'CA + exam → total, grade and competition ranking. Browser-only.',
    secondaryCtaLabel: 'All free tools',
    secondaryCtaHref: '/free-tools',
  },
  { blockType: 'freeToolEmbed', tool: 'results' },
];

export const feesToolLayout = [
  {
    blockType: 'pageHero',
    eyebrow: 'Free tools',
    title: 'School fees calculator',
    breadcrumbLabel: 'Fees calculator',
    lede: 'Term schedule, instalments, and sibling discount, with live totals in your browser.',
    secondaryCtaLabel: 'All free tools',
    secondaryCtaHref: '/free-tools',
  },
  { blockType: 'freeToolEmbed', tool: 'fees' },
];

export function featureDetailLayout(opts: {
  title: string;
  crumb: string;
  lede: string;
  body: string;
}) {
  return [
    {
      blockType: 'pageHero',
      eyebrow: 'Features',
      title: opts.title,
      breadcrumbLabel: opts.crumb,
      lede: opts.lede,
      primaryCtaLabel: 'Join pioneer schools',
      primaryCtaHref: '/#join',
      secondaryCtaLabel: 'All features',
      secondaryCtaHref: '/features',
    },
    {
      blockType: 'richText',
      content: {
        root: {
          type: 'root',
          children: [
            {
              type: 'paragraph',
              children: [{ type: 'text', text: opts.body }],
              version: 1,
            },
          ],
          direction: 'ltr',
          format: '',
          indent: 0,
          version: 1,
        },
      },
    },
    {
      blockType: 'centeredCta',
      heading: 'Ready to try this with your school?',
      body: 'Join early access. This form confirms locally until email is connected.',
      buttonLabel: 'Join early access',
      buttonHref: '/#join',
    },
  ];
}
