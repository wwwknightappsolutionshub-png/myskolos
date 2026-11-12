export type StoryCard = { title: string; body: string };

export type StoryLink = { href: string; title: string; body: string };

export type FeatureStory = {
  crumb: string;
  title: string;
  lede: string;
  pains: StoryCard[];
  offers: StoryCard[];
  steps: StoryCard[];
  questions: { question: string; answer: string }[];
  related: StoryLink[];
};

const links: StoryLink[] = [
  {
    href: '/features-fees',
    title: 'Fees and payments',
    body: 'Class fees, part payments, and receipts on the same learner bill.',
  },
  {
    href: '/features-results',
    title: 'Results and report sheets',
    body: 'CA, exams, totals, and report sheets released when the school is ready.',
  },
  {
    href: '/features-attendance',
    title: 'Attendance',
    body: 'A class register that stays with the day, and a pattern the office can see.',
  },
  {
    href: '/features-parents',
    title: 'Parent portal',
    body: 'Guardians see the children linked to them, and the school sends one update.',
  },
  {
    href: '/features-people',
    title: 'Students and staff',
    body: 'Enrolment, classes, and staff access on one searchable record.',
  },
];

function relatedTo(href: string) {
  return links.filter((link) => link.href !== href);
}

export const featureStories: Record<string, FeatureStory> = {
  'features-fees': {
    crumb: 'Fees & payments',
    title: 'Fees & payments',
    lede: 'Class fees, invoices, part payments, and receipts on the same learner bill.',
    pains: [
      {
        title: '“I already paid that.”',
        body: 'A parent is sure the fee is settled. The office is still scrolling bank alerts and chat screenshots to prove it either way.',
      },
      {
        title: 'The balance lives in one notebook',
        body: 'Part payments, sibling reductions, and amounts carried from last term sit in a sheet only one person can explain.',
      },
      {
        title: 'Resumption week at the hatch',
        body: 'Families queue with cash. Every receipt is written by hand, and the line is still there at break.',
      },
      {
        title: 'Three versions of the same child',
        body: 'The class list, the bursar’s book, and the parent’s phone each show a different amount for one learner.',
      },
      {
        title: 'A transfer with no name',
        body: 'Money arrives. The narration does not say which child it belongs to, so the bill stays open.',
      },
      {
        title: 'The reduction that never reached the bill',
        body: 'A discount was agreed at the office. The invoice the parent sees still shows the full amount.',
      },
      {
        title: '“Please send the receipt again”',
        body: 'The payment was weeks ago. The carbon copy is gone, and the parent needs proof for work.',
      },
      {
        title: 'What did we collect this term?',
        body: 'The proprietor asks in the evening. The answer is still being added up from books and alerts.',
      },
    ],
    offers: [
      {
        title: 'Fee items for the class and term',
        body: 'Set tuition, levies, and other charges by class and term, then raise each learner’s bill from that list.',
      },
      {
        title: 'The payment lands on the right bill',
        body: 'Record what arrived against that learner. The open balance stays on the same record.',
      },
      {
        title: 'Part payments stay visible',
        body: 'A family can pay in parts. The amount still owed is on the bill, not in a side note.',
      },
      {
        title: 'A receipt on the same record',
        body: 'Each recorded payment can be shown again without hunting a receipt booklet.',
      },
      {
        title: 'Cash and transfers in the same ledger',
        body: 'Cash and direct transfers are recorded beside any online option the school turns on, so the bill is complete either way.',
      },
      {
        title: 'The term in one view',
        body: 'See what was billed, what arrived, and what is still open for the term.',
      },
    ],
    steps: [
      { title: 'Set the fee items', body: 'Enter the charges for each class and term once.' },
      { title: 'Invoice the learners', body: 'Raise bills for a class from that list.' },
      {
        title: 'Record what arrived',
        body: 'Match the payment to the bill. The balance updates, and the receipt stays with the learner.',
      },
    ],
    questions: [
      {
        question: 'How are school fees recorded?',
        answer:
          'Set the fee list for the class and term, raise each learner’s bill from it, and record each payment against that bill.',
      },
      {
        question: 'Can a family pay in parts?',
        answer: 'Yes. Record each part against the same bill. The amount still owed stays visible.',
      },
      {
        question: 'Can the office record cash and bank transfers?',
        answer: 'Yes. Both can be recorded on the bill, so the ledger is complete whichever way the family pays.',
      },
      {
        question: 'What about paying online?',
        answer:
          'Online payment is available only when the school turns it on during setup. Until then, cash and transfers are still recorded on the bill.',
      },
      {
        question: 'Who can see a child’s balance?',
        answer:
          'Staff with the fee role see the school bills. A parent sees the children linked to them, not another family’s bill.',
      },
    ],
    related: relatedTo('/features-fees'),
  },
  'features-results': {
    crumb: 'Results & report sheets',
    title: 'Results and report sheets',
    lede: 'CA and exam scores, totals, grades, and report sheets that leave the office only when the school says so.',
    pains: [
      {
        title: 'The score that lived in a notebook',
        body: 'CA was taken weeks ago. The figure the report needs is still in one teacher’s book.',
      },
      {
        title: 'Three totals for one child',
        body: 'The mark book, the spreadsheet, and the printed sheet do not agree, and nobody is sure which one was checked.',
      },
      {
        title: 'Positions argued at the staff meeting',
        body: 'Two learners share a score. The ranking was done by hand, and the argument starts again every term.',
      },
      {
        title: 'The sheet that went out early',
        body: 'A draft left the office before review. Families already have a number the school did not mean to release.',
      },
      {
        title: 'Comments copied from last term',
        body: 'The remark on the sheet still describes a different term, because the template was never cleared.',
      },
      {
        title: 'Where is this child’s result?',
        body: 'A parent asks at the gate. The class teacher, the exam officer, and the office each start a separate search.',
      },
    ],
    offers: [
      {
        title: 'CA and exams on one record',
        body: 'Subject scores sit with the learner, so the report is not rebuilt from loose sheets.',
      },
      {
        title: 'Totals that follow the school’s rules',
        body: 'Weights and totals use the rules the school set. Staff are not re-adding columns by hand.',
      },
      {
        title: 'Grades and positions in the same pass',
        body: 'Once the scores are in, grades and positions come from that record, including shared scores.',
      },
      {
        title: 'A remark that belongs to this term',
        body: 'Comments stay with this term’s result, so last term’s wording does not travel by accident.',
      },
      {
        title: 'Release when review is done',
        body: 'The sheet stays with the school until someone with the result role releases it.',
      },
      {
        title: 'The same learner as the bill',
        body: 'Results use the enrolment record, so the name on the sheet matches the name on the class list.',
      },
    ],
    steps: [
      { title: 'Enter the scores', body: 'Record CA and exams against the class and subject.' },
      { title: 'Check the totals', body: 'Review grades, positions, and remarks before anything leaves the office.' },
      { title: 'Release the sheet', body: 'Open the report when the school is ready, on the same learner record.' },
    ],
    questions: [
      {
        question: 'Who can change a score after it is entered?',
        answer: 'Staff with the result role can update a score before release. A released sheet is not quietly rewritten.',
      },
      {
        question: 'Can two learners share a position?',
        answer: 'Yes. Shared scores keep a shared position, so the ranking does not invent a gap.',
      },
      {
        question: 'When can a family see the report?',
        answer: 'When the school releases it. Until then it stays with the staff who are still reviewing it.',
      },
      {
        question: 'Does this replace the class teacher’s review?',
        answer: 'No. Teachers and the exam office still check the record. The sheet waits for that review.',
      },
    ],
    related: relatedTo('/features-results'),
  },
  'features-attendance': {
    crumb: 'Attendance',
    title: 'Attendance',
    lede: 'Mark who is in, see who has been away, and tell families only when the school chooses to send that note.',
    pains: [
      {
        title: 'The register is still on the desk',
        body: 'The class was marked. The office will not see it until someone carries the book across.',
      },
      {
        title: 'A name marked present by habit',
        body: 'The same tick is copied down the column. A child who was away is already recorded as in.',
      },
      {
        title: 'Three days away, and nobody noticed',
        body: 'Each day looked ordinary. The pattern only shows up when a parent calls.',
      },
      {
        title: 'The absence note in a chat',
        body: 'A family explained the absence on WhatsApp. The register still says nothing.',
      },
      {
        title: 'Who was in on Tuesday?',
        body: 'A question from the proprietor. The answer depends on which teacher still has the sheet.',
      },
      {
        title: 'The follow-up that never left the phone',
        body: 'Someone meant to tell the parent. The message stayed in a personal chat, not on the school record.',
      },
    ],
    offers: [
      {
        title: 'A register for the class day',
        body: 'Mark the class from the enrolment list, so names are not retyped each morning.',
      },
      {
        title: 'Late and absent stay distinct',
        body: 'The day can show who was in, who was late, and who was away, without a second notebook.',
      },
      {
        title: 'A pattern across the week',
        body: 'Repeated absence is visible to staff who are allowed to see the class, not only to the class teacher.',
      },
      {
        title: 'A note on the same day',
        body: 'The reason for an absence can sit with that mark, instead of in a separate chat.',
      },
      {
        title: 'Families hear when the school sends it',
        body: 'A parent update goes out only if the school chooses to send it. The mark itself is already on the record.',
      },
      {
        title: 'The same child as fees and results',
        body: 'Attendance uses the learner record, so the register, the bill, and the report name the same person.',
      },
    ],
    steps: [
      { title: 'Open the class', body: 'Start from the learners already enrolled in that class.' },
      { title: 'Mark the day', body: 'Record who is in, late, or away, and add a note when there is one.' },
      { title: 'Follow the pattern', body: 'Staff with access see repeated absence, and the school decides what families hear.' },
    ],
    questions: [
      {
        question: 'Can a teacher correct a mark later the same day?',
        answer: 'Yes. Staff with the attendance role can update the day’s mark. The change stays on that class day.',
      },
      {
        question: 'Do parents get a message for every absence?',
        answer: 'Only when the school sends one. Marking the register does not by itself message every family.',
      },
      {
        question: 'Who can see another class?',
        answer: 'A teacher sees the class they are marking. Broader access follows the role the school assigned.',
      },
      {
        question: 'What if a learner is not on the list?',
        answer: 'They need to be enrolled in the class first. The register does not invent a name that is not on the record.',
      },
    ],
    related: relatedTo('/features-attendance'),
  },
  'features-parents': {
    crumb: 'Parent portal',
    title: 'Parent portal',
    lede: 'Guardians see the children linked to them, and the school can send one announcement instead of a chain of personal chats.',
    pains: [
      {
        title: 'The same question in five chats',
        body: 'Fees, results, and attendance each get a separate thread, and staff answer them one phone at a time.',
      },
      {
        title: 'A parent who can see the wrong child',
        body: 'A forwarded screenshot shows another family’s balance, because the group chat has no boundary.',
      },
      {
        title: 'The announcement that missed half the class',
        body: 'It went to the numbers someone had saved. The families who changed phones never saw it.',
      },
      {
        title: 'A reply that disappeared',
        body: 'A parent answered a teacher’s personal chat. When that teacher is away, the reply is gone with the phone.',
      },
      {
        title: '“Did you get my transfer?”',
        body: 'The parent is asking the class teacher about a bill the teacher does not hold.',
      },
      {
        title: 'Too many voices, one child',
        body: 'Mother, father, and a guardian each get a different version of the same update.',
      },
    ],
    offers: [
      {
        title: 'Only the linked children',
        body: 'A guardian account shows the learners the school linked to them, not the rest of the class.',
      },
      {
        title: 'Fees, results, and attendance in one view',
        body: 'The family sees the records the school has opened for them, from the same learner.',
      },
      {
        title: 'One announcement, one list',
        body: 'The school sends an update to the families who should receive it, instead of forwarding a chat.',
      },
      {
        title: 'A reply that stays on the record',
        body: 'A response comes back to the school thread, so it is not trapped on one staff phone.',
      },
      {
        title: 'The right staff see the message',
        body: 'Access follows the role. A class teacher is not handed the whole fee ledger just to answer a parent.',
      },
      {
        title: 'More than one guardian, one child',
        body: 'Linked guardians see the same opened records, so the family is not given three versions.',
      },
    ],
    steps: [
      { title: 'Link the guardian', body: 'Connect each adult to the children they are allowed to see.' },
      { title: 'Open the views', body: 'Choose what that family can see: fees, results, attendance, or an announcement.' },
      { title: 'Keep the reply', body: 'Answers come back on the school record, not into a private chat.' },
    ],
    questions: [
      {
        question: 'Can a parent see another family’s child?',
        answer: 'No. The portal shows only the learners linked to that guardian.',
      },
      {
        question: 'Does every update go out automatically?',
        answer: 'No. The school decides what is opened and what is sent. A record can exist without a message.',
      },
      {
        question: 'Can two guardians share one child?',
        answer: 'Yes. Each linked guardian sees the records the school has opened for that learner.',
      },
      {
        question: 'Who replies to a parent?',
        answer: 'Staff whose role includes that conversation. The reply stays with the school, not on a personal phone.',
      },
    ],
    related: relatedTo('/features-parents'),
  },
  'features-people': {
    crumb: 'Students & staff',
    title: 'Students and staff',
    lede: 'Enrol learners, place them in classes, and give each member of staff only the access their work needs.',
    pains: [
      {
        title: 'The new child is in two lists',
        body: 'Admission wrote one spelling. The class teacher wrote another. Fees and results now disagree on the name.',
      },
      {
        title: 'A teacher who can open every bill',
        body: 'Access was shared because it was faster. The fee record is now visible to people who do not collect fees.',
      },
      {
        title: 'Who is in JSS2 this term?',
        body: 'The answer is a spreadsheet from September. Moves between classes never made it back.',
      },
      {
        title: 'A staff member who left, still signed in',
        body: 'The person is gone. The account still opens the records they used last term.',
      },
      {
        title: 'The class list in someone’s downloads',
        body: 'A copy left the office months ago. The live class has already changed.',
      },
      {
        title: 'The same person, three roles',
        body: 'One teacher also covers the office. Their access is either too small for the day or too wide for the year.',
      },
    ],
    offers: [
      {
        title: 'One learner record',
        body: 'Name, class, and guardians start here, so fees, results, and attendance are not retyping the child.',
      },
      {
        title: 'A class list that can move',
        body: 'Place learners in a class for the term. A move updates the list people actually open.',
      },
      {
        title: 'Roles that match the work',
        body: 'A teacher, a bursar, and an office lead do not have to share one all-access account.',
      },
      {
        title: 'Access you can close',
        body: 'When someone leaves, their sign-in can be closed without rewriting the records they touched.',
      },
      {
        title: 'A search instead of a folder',
        body: 'Find a learner or a member of staff from the school record, not from a downloaded sheet.',
      },
      {
        title: 'An export when you need a file',
        body: 'Staff with permission can take a file out. The live list stays the one on the record.',
      },
    ],
    steps: [
      { title: 'Add the person', body: 'Enrol the learner, or add the member of staff, once.' },
      { title: 'Place them', body: 'Put the learner in a class, and give the staff member the role their work needs.' },
      { title: 'Keep it current', body: 'Moves, new roles, and closed sign-ins stay on the same record.' },
    ],
    questions: [
      {
        question: 'Can the same email exist for two people in one school?',
        answer: 'No. Inside one school, each sign-in is unique. Another school keeps its own separate accounts.',
      },
      {
        question: 'Does a class teacher see the whole school?',
        answer: 'No. The role limits what they can open. Broader access is a separate assignment.',
      },
      {
        question: 'What happens to records when a staff account is closed?',
        answer: 'The learner and class records stay. The closed account can no longer open them.',
      },
      {
        question: 'Can we move a learner to another class mid-term?',
        answer: 'Yes. The class placement is updated on the learner record, so later marks and bills use the new class.',
      },
    ],
    related: relatedTo('/features-people'),
  },
};

export function featureStoryLayout(story: FeatureStory) {
  return [
    {
      blockType: 'pageHero',
      title: story.title,
      lede: story.lede,
      breadcrumbLabel: story.crumb,
    },
    { blockType: 'storyCarousel', heading: 'What happens today', cards: story.pains },
    { blockType: 'storyOffers', heading: 'What we offer', cards: story.offers },
    {
      blockType: 'storySteps',
      anchorId: 'how',
      heading: "We've simplified the process",
      steps: story.steps,
    },
    {
      blockType: 'faq',
      anchorId: 'faq',
      heading: 'Frequently asked questions',
      items: story.questions,
    },
    {
      blockType: 'storyRelated',
      heading: 'See More possibilities',
      cards: story.related.map((card) => ({ ...card, linkLabel: 'Learn more →' })),
    },
    {
      blockType: 'centeredCta',
      heading: 'Ready to try this with your school?',
      body: 'Join the early-access list and we will help you take the next step.',
      buttonLabel: 'Request early access',
      buttonHref: '/#join',
      buttonStyle: 'onDark',
    },
  ];
}
