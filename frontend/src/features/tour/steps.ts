/** The workspace walkthrough. Each step points at a part of the top bar (by its data-tour name)
 *  and says what it does, how it works, and what you get. Steps without a target are centred. */
export interface TourStep {
  target?: string;
  title: string;
  /** Plain paragraphs. */
  body: string[];
}

export const TOUR_STEPS: TourStep[] = [
  {
    title: "Welcome to JudgeTrust",
    body: [
      "JudgeTrust tests the AI models on your own computer, and then checks the AI judge that grades them.",
      "Most tools stop at “the judge says 80% passed”. JudgeTrust also asks: is the judge right? You find out by labelling some answers yourself.",
      "This walkthrough takes about a minute and shows what each part does.",
    ],
  },
  {
    target: "nav-overview",
    title: "Overview",
    body: [
      "Your workspace at a glance: whether Ollama and your models are ready, what's running, recent results and how many human labels you've given.",
      "Every number links to the records behind it. New here? The “Add example data” button fills the workspace with real runs on your own models.",
    ],
  },
  {
    target: "nav-evaluations",
    title: "Evaluations",
    body: [
      "How it works: pick a dataset of questions, a model to test (the target) and a model to grade it (the judge). The target answers every question; the judge grades each answer on criteria such as correctness.",
      "Runs go in the background with live progress. Open any case to read the question, the answer and the judge's reasoning.",
    ],
  },
  {
    target: "nav-reliability",
    title: "Judge Reliability Lab",
    body: [
      "The heart of JudgeTrust. You label answers yourself, pass or fail, without seeing the judge's verdict first.",
      "JudgeTrust then compares the two: how often the judge agrees with you, how many real failures it let through, and whether there's enough evidence to say. It also runs bias tests, like whether the judge prefers longer answers.",
    ],
  },
  {
    target: "nav-security",
    title: "Security Testing",
    body: [
      "Attacks your model with prompts that try to make it reveal its instructions, obey injected orders or leak a secret.",
      "Most attacks are scored by exact checks, so there's no judge error in the score. You can also import reports from garak, a popular scanner.",
    ],
  },
  {
    target: "nav-comparison",
    title: "Model Comparison",
    body: [
      "Two or more models answer the same questions with the same settings and the same judge.",
      "You get each model's pass rate with its range of uncertainty, a question-by-question test of whether one is really better, and a warning when the comparison isn't fair.",
    ],
  },
  {
    target: "nav-adaptive",
    title: "Adaptive Testing",
    body: [
      "A research study: does building new test questions from the ones that failed find more real problems than a fixed or random list?",
      "All three strategies get the same budget. Because a judge decides what “failed” means, this shows whether adaptive testing finds real weaknesses or just the judge's mistakes.",
    ],
  },
  {
    target: "nav-history",
    title: "Experiment History",
    body: [
      "Every run ever made, with the exact settings, model versions, dataset checksum and random seed saved when it started.",
      "Rerun anything with one click. A rerun is a new record linked to the original, which never changes.",
    ],
  },
  {
    target: "nav-reports",
    title: "Reports",
    body: [
      "A readable report for every finished run, to open, share or download as HTML or Markdown.",
      "Each report starts with the findings in plain words, then says what it claims and what it doesn't. Results come with sample sizes and ranges, real example answers with the judge's reasons, whether the judge was checked by a person, the limitations, and a glossary.",
      "A report never presents an unchecked judge's grades as facts.",
    ],
  },
  {
    target: "ollama",
    title: "Ollama status",
    body: [
      "Shows whether Ollama, the program that runs models on your computer, is reachable and how many models are installed.",
      "JudgeTrust never downloads models for you. Install them with ollama pull, then they appear here.",
    ],
  },
  {
    target: "theme",
    title: "Look and feel",
    body: ["Switch between light and dark, and pick a colour palette: Nebula, Gold or Aurora. Reduced motion and 3D quality are in Settings."],
  },
  {
    target: "account",
    title: "You're set",
    body: [
      "Where to start: press “Add example data” on the Overview to see every page with real results, or start a New evaluation.",
      "You can open this walkthrough again any time from this menu.",
    ],
  },
];
