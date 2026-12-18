export type Agent = {
  id: string; name: string; role: string; goal: string; backstory: string;
  tools: string[]; model: string; temperature: number; photo: string; city: string; badge: string;
};
export type Task = {
  id: string; title: string; description: string; agentId: string;
  expected: string; deps: string[];
};
export type RunStep = {
  taskId: string; taskTitle: string; agentName: string; agentRole: string; photo: string;
  output: string; tool: string; toolDetail: string; ms: number; tokens: number; mode: string;
  sources?: { title: string; url: string }[];
};
export type Run = {
  id: string; brief: string; startedAt: string; durationMs: number;
  status: "completed" | "cancelled" | "failed"; steps: RunStep[]; deliverable: string; mode: string;
};

const px = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=240&q=80`;

export const SEED_AGENTS: Agent[] = [
  { id: "ag-sana", name: "Sana Qureshi", role: "Market Researcher", city: "Karachi, PK", badge: "CD-0147",
    goal: "Find what buyers actually pay for, not what decks claim they want.",
    backstory: "Ran pricing interviews at a Saddar wholesale market for six years before moving into desk research. Trusts receipts over roadmaps.",
    tools: ["Web Search", "File Read"], model: "llama-3.3-70b", temperature: 0.4, photo: px("photo-1494790108377-be9c29b29330") },
  { id: "ag-tomas", name: "Tomas Lindqvist", role: "Fact-Checker", city: "Gothenburg, SE", badge: "CD-0083",
    goal: "Kill every number that cannot survive a second source.",
    backstory: "Former newspaper corrections editor. Keeps a spreadsheet of claims he has personally debunked; it has 1,214 rows.",
    tools: ["Web Search", "Calculator"], model: "llama-3.3-70b", temperature: 0.1, photo: px("photo-1507003211169-0a1dd7228f2d") },
  { id: "ag-priya", name: "Priya Raghavan", role: "Copywriter", city: "Kochi, IN", badge: "CD-0219",
    goal: "Turn research into sentences a tired human finishes reading.",
    backstory: "Wrote radio jingles in Malayalam and English for a decade. Believes every headline should survive being read aloud in a bus.",
    tools: ["File Read"], model: "gemini-2.0-flash", temperature: 0.8, photo: px("photo-1531123897727-8f129e1688ce") },
  { id: "ag-diego", name: "Diego Fuentes", role: "Data Analyst", city: "Valparaíso, CL", badge: "CD-0061",
    goal: "Make the arithmetic boring, correct and impossible to argue with.",
    backstory: "Modelled port logistics on the Chilean coast; once found a 4.7% margin hiding in forklift idle time.",
    tools: ["Calculator", "Currency FX", "File Read"], model: "llama-3.1-8b", temperature: 0.2, photo: px("photo-1500648767791-00dcc994a43e") },
  { id: "ag-amara", name: "Amara Okafor", role: "Strategy Lead", city: "Lagos, NG", badge: "CD-0007",
    goal: "Decide what we are NOT doing, then defend that decision.",
    backstory: "Led go-to-market for two fintechs through currency swings. Writes the one-page memo nobody wants to write.",
    tools: ["Web Search", "Calculator", "Currency FX"], model: "claude-sonnet", temperature: 0.5, photo: px("photo-1438761681033-6461ffad8d80") },
  { id: "ag-felix", name: "Felix Braun", role: "Editor", city: "Leipzig, DE", badge: "CD-0112",
    goal: "Cut 30% of the words and keep 100% of the meaning.",
    backstory: "Edited a cycling magazine for nine years. Owns four red pens and strong opinions about em dashes.",
    tools: ["File Read"], model: "gpt-4o-mini", temperature: 0.3, photo: px("photo-1472099645785-5658abf4ff4e") },
  { id: "ag-yuki", name: "Yuki Tanaka", role: "SEO Scout", city: "Kyoto, JP", badge: "CD-0176",
    goal: "Find the exact phrases strangers type at 1 a.m.",
    backstory: "Started in a Kyoto bookshop recommending titles by what people whispered at the counter. Search queries are the same whisper, typed.",
    tools: ["Web Search"], model: "gemini-2.0-flash", temperature: 0.6, photo: px("photo-1544005313-94ddf0286df2") },
];

export const SEED_TASKS: Task[] = [
  { id: "tk-1", title: "Scan the market", agentId: "ag-sana", deps: [],
    description: "Map competitors, price points and the complaints buyers repeat in public.",
    expected: "A one-page market scan with named rivals and price bands." },
  { id: "tk-2", title: "Check the numbers", agentId: "ag-diego", deps: ["tk-1"],
    description: "Rebuild the unit economics from the scan; flag anything that only works on a slide.",
    expected: "A small table of costs, margins and the break-even point." },
  { id: "tk-3", title: "Verify every claim", agentId: "ag-tomas", deps: ["tk-1"],
    description: "Second-source each statistic from the scan. Mark anything unverifiable.",
    expected: "Claim-by-claim verdicts: confirmed, shaky or killed." },
  { id: "tk-4", title: "Set the angle", agentId: "ag-amara", deps: ["tk-2", "tk-3"],
    description: "Pick the positioning the evidence supports and name what we deliberately skip.",
    expected: "A positioning statement plus a not-doing list." },
  { id: "tk-5", title: "Write and edit the piece", agentId: "ag-priya", deps: ["tk-4"],
    description: "Draft the launch copy from the angle, then hand it to the editor's red pen.",
    expected: "Headline, three supporting points and a call to action." },
];

function seedRun(id: string, brief: string, daysAgo: number, dur: number, status: Run["status"], n: number): Run {
  const names: [string, string][] = [["Sana Qureshi","Market Researcher"],["Diego Fuentes","Data Analyst"],["Tomas Lindqvist","Fact-Checker"],["Amara Okafor","Strategy Lead"],["Priya Raghavan","Copywriter"]];
  const steps: RunStep[] = names.slice(0, n).map(([agentName, agentRole], i) => ({
    taskId: `tk-${i + 1}`, taskTitle: SEED_TASKS[i].title, agentName, agentRole,
    photo: SEED_AGENTS.find((a) => a.name === agentName)?.photo ?? "",
    output: `Filed notes on “${brief}” — step ${i + 1} of the assignment, checked against the brief before sign-off.`,
    tool: i % 2 ? "Calculator" : "Web Search", toolDetail: i % 2 ? "recomputed the margin table" : "compared 6 public sources",
    ms: Math.round(dur / n) + i * 137, tokens: 412 + i * 187, mode: "demo",
  }));
  return { id, brief, startedAt: new Date(Date.now() - daysAgo * 864e5).toISOString(),
    durationMs: dur, status, steps, mode: "demo",
    deliverable: `# ${brief}\n\nCrew deliverable assembled from ${n} filed steps. Full text regenerates on re-run.` };
}

export const SEED_RUNS: Run[] = [
  seedRun("run-1041", "Launch a Urdu-first invoicing app for Karachi freelancers", 1, 48200, "completed", 5),
  seedRun("run-1038", "Research the Lahore cloud-kitchen lunch market", 3, 39750, "completed", 5),
  seedRun("run-1033", "Grant proposal for a girls' coding bootcamp in Multan", 6, 55100, "completed", 4),
  seedRun("run-1029", "Competitor teardown: three Gulf remittance apps", 9, 44900, "completed", 5),
  seedRun("run-1024", "Pricing page rewrite for a Faisalabad textile exporter", 13, 31200, "cancelled", 3),
  seedRun("run-1019", "Newsletter launch plan for home bakers in Islamabad", 17, 42300, "completed", 5),
  seedRun("run-1012", "App-store listing for a prayer-times widget", 24, 36800, "completed", 4),
];

export const TEMPLATES = [
  { id: "tpl-launch", name: "Launch a product", kicker: "Assignment 01",
    blurb: "From market scan to launch copy in one sitting. The desk's most-requested crew: researcher, analyst, fact-checker, strategist, copywriter.",
    agents: ["Market Researcher", "Data Analyst", "Fact-Checker", "Strategy Lead", "Copywriter"],
    tasks: ["Scan the market", "Check the numbers", "Verify every claim", "Set the angle", "Write and edit the piece"] },
  { id: "tpl-rival", name: "Research a competitor", kicker: "Assignment 02",
    blurb: "A teardown that separates what the rival ships from what their landing page promises — pricing, reviews, hiring signals, weak spots.",
    agents: ["Market Researcher", "SEO Scout", "Fact-Checker", "Strategy Lead"],
    tasks: ["Map the rival's offer", "Mine search demand", "Verify their claims", "Write the weak-spot memo"] },
  { id: "tpl-grant", name: "Write a grant proposal", kicker: "Assignment 03",
    blurb: "Evidence first, adjectives last. Budget arithmetic that survives a reviewer, outcomes stated in numbers a funder can audit.",
    agents: ["Market Researcher", "Data Analyst", "Copywriter", "Editor"],
    tasks: ["Gather the evidence base", "Build the budget table", "Draft the narrative", "Edit for the reviewer"] },
];

export const MODELS = ["llama-3.3-70b", "llama-3.1-8b", "gemini-2.0-flash", "gpt-4o-mini", "gpt-4o", "claude-sonnet", "claude-haiku"];
export const TOOL_OPTIONS = ["Web Search", "Calculator", "Currency FX", "File Read"];
