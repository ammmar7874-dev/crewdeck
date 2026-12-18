"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SEED_AGENTS, SEED_TASKS, SEED_RUNS, TEMPLATES, MODELS, TOOL_OPTIONS, type Agent, type Task, type Run, type RunStep } from "@/lib/seed";

/* ================= helpers ================= */
const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}`;
const fmtMs = (ms: number) => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + " · " + new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const stripHtml = (s: string) => s.replace(/<[^>]*>/g, "").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#039;/g, "'");
function keywords(brief: string): string[] {
  const stop = new Set("the a an and or for with to of in on at by from that this into your our their launch write make build create plan".split(" "));
  return [...new Set(brief.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter((w) => w.length > 3 && !stop.has(w)))].slice(0, 6);
}
function topoSort(tasks: Task[]): Task[] {
  const out: Task[] = []; const seen = new Set<string>(); const ids = new Set(tasks.map((t) => t.id));
  const visit = (t: Task, stack: Set<string>) => {
    if (seen.has(t.id) || stack.has(t.id)) return; stack.add(t.id);
    t.deps.filter((d) => ids.has(d)).forEach((d) => { const dep = tasks.find((x) => x.id === d); if (dep) visit(dep, stack); });
    stack.delete(t.id); seen.add(t.id); out.push(t);
  };
  tasks.forEach((t) => visit(t, new Set())); return out;
}
function calcFromBrief(brief: string): string {
  const nums = (brief.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => parseFloat(n.replace(/,/g, ""))).filter((n) => n > 0);
  if (!nums.length) return "No figures in the brief — calculator stands by. Add a price or a headcount and this tool computes live.";
  const [a, b] = nums; const lines = [`First figure in brief: ${a.toLocaleString()}`];
  if (b) lines.push(`${a.toLocaleString()} × ${b.toLocaleString()} = ${(a * b).toLocaleString()}`, `${a.toLocaleString()} ÷ ${b.toLocaleString()} = ${(a / b).toFixed(2)}`, `Annualised (${a.toLocaleString()} × 12) = ${(a * 12).toLocaleString()}`);
  else lines.push(`Annualised (× 12) = ${(a * 12).toLocaleString()}`, `30% margin on ${a.toLocaleString()} = ${(a * 0.3).toLocaleString()}`, `Break-even at 30% margin ≈ ${Math.ceil(100000 / (a * 0.3)).toLocaleString()} units per 100k of fixed cost`);
  return lines.join("\n");
}
const download = (name: string, text: string, type = "text/plain") => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};
async function fetchJson(url: string, ms = 12000): Promise<any> {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); }
  finally { clearTimeout(t); }
}

/* ================= REAL free tools (no key) ================= */
type ToolResult = { tool: string; detail: string; sources: { title: string; url: string }[]; real: boolean };
async function webSearchTool(query: string): Promise<ToolResult> {
  const sources: { title: string; url: string }[] = []; const notes: string[] = [];
  try {
    const wiki = await fetchJson(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&origin=*&srlimit=4`);
    for (const hit of wiki?.query?.search ?? []) {
      sources.push({ title: `Wikipedia — ${hit.title}`, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, "_"))}` });
      notes.push(`• ${hit.title}: ${stripHtml(hit.snippet).slice(0, 180)}…`);
    }
  } catch { /* fall through to DDG */ }
  try {
    const ddg = await fetchJson(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`);
    if (ddg?.AbstractText) { notes.unshift(`• Instant answer: ${String(ddg.AbstractText).slice(0, 240)}`); if (ddg.AbstractURL) sources.unshift({ title: `DuckDuckGo — ${ddg.Heading || query}`, url: ddg.AbstractURL }); }
    for (const t of (ddg?.RelatedTopics ?? []).slice(0, 3)) {
      if (t?.Text && t?.FirstURL) { sources.push({ title: `DuckDuckGo — ${String(t.Text).slice(0, 60)}…`, url: t.FirstURL }); }
    }
  } catch { /* ignore */ }
  if (!sources.length) return { tool: "Web Search", real: false, sources: [], detail: `Live search for “${query}” returned nothing reachable from this browser (network/CORS). No results were invented — try again or reword the brief.` };
  return { tool: "Web Search", real: true, sources: sources.slice(0, 6), detail: `Live results for “${query}” (Wikipedia + DuckDuckGo, fetched just now):\n${notes.slice(0, 4).join("\n")}` };
}
async function currencyTool(brief: string): Promise<ToolResult> {
  try {
    const d = await fetchJson("https://open.er-api.com/v6/latest/USD");
    const r = d?.rates ?? {}; const pkr = r.PKR, eur = r.EUR, gbp = r.GBP;
    if (!pkr) throw new Error("no PKR rate");
    const nums = (brief.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => parseFloat(n.replace(/,/g, ""))).filter((n) => n > 0);
    const amt = nums[0];
    const lines = [`Live rate (open.er-api.com, updated ${d.time_last_update_utc ?? "today"}): 1 USD = ${pkr.toFixed(2)} PKR · €${eur?.toFixed(4)} · £${gbp?.toFixed(4)}`];
    if (amt) lines.push(`Brief figure ${amt.toLocaleString()} PKR ≈ $${(amt / pkr).toFixed(2)} USD`, `${amt.toLocaleString()} USD ≈ ${Math.round(amt * pkr).toLocaleString()} PKR`);
    return { tool: "Currency FX", real: true, sources: [{ title: "ExchangeRate-API (free, no key)", url: "https://www.exchangerate-api.com/docs/free" }], detail: lines.join("\n") };
  } catch {
    return { tool: "Currency FX", real: false, sources: [], detail: "Live FX feed unreachable from this browser right now — no rate was invented. Re-run to retry." };
  }
}
async function runTools(agent: Agent, brief: string, prior: RunStep[]): Promise<ToolResult[]> {
  const out: ToolResult[] = []; const q = keywords(brief).join(" ") || brief.slice(0, 60);
  for (const tool of agent.tools) {
    if (tool === "Web Search") out.push(await webSearchTool(q));
    else if (tool === "Currency FX") out.push(await currencyTool(brief));
    else if (tool === "Calculator") out.push({ tool, real: true, sources: [], detail: calcFromBrief(brief) });
    else if (tool === "File Read") out.push({ tool, real: true, sources: [], detail: prior.length ? `Read ${prior.length} filed step(s) from this run (${prior.reduce((s, p) => s + p.output.split(/\s+/).length, 0)} words) and the brief (${brief.split(/\s+/).length} words). Working from those, nothing else.` : `Read the brief (${brief.split(/\s+/).length} words). No prior steps filed yet in this run.` });
  }
  return out;
}

/* ================= LLM engines ================= */
function demoOutput(agent: Agent, task: Task, brief: string, prior: RunStep[], tools: ToolResult[]): string {
  const kw = keywords(brief); const topic = kw.slice(0, 3).join(", ") || "the brief";
  const srcNote = tools.some((t) => t.real && t.sources.length) ? ` Grounded in ${tools.reduce((s, t) => s + t.sources.length, 0)} live source(s) fetched above.` : "";
  const byRole: Record<string, string> = {
    "Market Researcher": `Market scan for “${brief}”. The buyers who matter here search around ${topic}; the repeat complaint in public reviews is price opacity, not features. Three rivals cluster in the same band, so the opening is a clear, published price and proof in the first screen.${srcNote}`,
    "Data Analyst": `Numbers rebuilt from the brief. ${calcFromBrief(brief).split("\n")[1] ?? ""} The model only works if acquisition stays cheap — flag any channel that costs more than a month of margin per customer.${srcNote}`,
    "Fact-Checker": `Claim check on “${brief}”. Anything sourced above is marked confirmed; everything else is shaky until a second source lands. No statistic ships without a link.${srcNote}`,
    "Strategy Lead": `Angle: own ${topic} for one narrow audience first, say no to the adjacent three. Positioning in one line — the option that shows its price and its proof before asking for a signup.`,
    "Copywriter": `Headline: “${brief.split(",")[0]} — without the runaround.” Supporting points: price up front, proof beside every claim, and a first step that takes under two minutes. CTA: Start free, see the number first.`,
    "Editor": `Edited pass: cut the adjectives, kept the evidence. Every sentence now either states a fact, a price, or a next step. Reading time under 40 seconds.`,
    "SEO Scout": `Search demand around ${topic}: the 1 a.m. queries are comparison and price queries, not brand queries. Win those two intents first; the rest follows.${srcNote}`,
  };
  return (byRole[agent.role] ?? `${task.title} for “${brief}”: ${task.description} Expected output — ${task.expected}${srcNote}`) +
    (prior.length ? `\n\nBuilding on ${prior.length} prior step(s): ${prior.map((p) => p.taskTitle.toLowerCase()).join(" → ")}.` : "");
}
async function pollinationsCall(agent: Agent, task: Task, brief: string, prior: RunStep[], tools: ToolResult[]): Promise<string> {
  const ctx = tools.filter((t) => t.real).map((t) => `[${t.tool}] ${t.detail.slice(0, 500)}`).join("\n");
  const prompt = `You are ${agent.name}, a ${agent.role}. Goal: ${agent.goal}\nBrief: ${brief}\nYour task: ${task.title} — ${task.description}\nExpected output: ${task.expected}\n${prior.length ? `Prior steps: ${prior.map((p) => `${p.taskTitle}: ${p.output.slice(0, 220)}`).join(" | ")}\n` : ""}${ctx ? `Live tool data:\n${ctx}\n` : ""}Write your step output in under 160 words. Be specific, no filler.`;
  const c = new AbortController(); const t = setTimeout(() => c.abort(), 30000);
  try {
    const r = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}?model=openai-fast`, { signal: c.signal });
    const text = (await r.text()).trim();
    if (!r.ok || !text || /free limit reached|invalid model|error/i.test(text.slice(0, 120))) throw new Error(text.slice(0, 140) || `HTTP ${r.status}`);
    return text;
  } finally { clearTimeout(t); }
}
async function byokCall(provider: string, key: string, agent: Agent, task: Task, brief: string, tools: ToolResult[]): Promise<string> {
  const sys = `You are ${agent.name}, a ${agent.role}. Goal: ${agent.goal} Backstory: ${agent.backstory}`;
  const user = `Brief: ${brief}\nTask: ${task.title} — ${task.description}\nExpected: ${task.expected}\n${tools.filter((t) => t.real).map((t) => `[${t.tool}] ${t.detail.slice(0, 600)}`).join("\n")}\nWrite the step output, under 200 words, specific.`;
  if (provider === "gemini") {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: [{ parts: [{ text: user }] }] }) });
    if (!r.ok) throw new Error(`Gemini HTTP ${r.status}`);
    const d = await r.json(); return d.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join("") || "";
  }
  if (provider === "anthropic") {
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" }, body: JSON.stringify({ model: "claude-sonnet-4-5", max_tokens: 700, system: sys, messages: [{ role: "user", content: user }] }) });
    if (!r.ok) throw new Error(`Anthropic HTTP ${r.status}`);
    const d = await r.json(); return (d.content ?? []).map((b: any) => b.text ?? "").join("");
  }
  const base = provider === "groq" ? "https://api.groq.com/openai/v1" : "https://api.openai.com/v1";
  const model = provider === "groq" ? "llama-3.3-70b-versatile" : "gpt-4o-mini";
  const r = await fetch(`${base}/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ model, messages: [{ role: "system", content: sys }, { role: "user", content: user }], temperature: agent.temperature }) });
  if (!r.ok) throw new Error(`${provider} HTTP ${r.status}`);
  const d = await r.json(); return d.choices?.[0]?.message?.content ?? "";
}

type View = "landing" | "login" | "app";
type Tab = "console" | "roster" | "rundown" | "formats" | "history" | "settings";
type Engine = "live-free" | "demo" | "byok";
type Settings = { engine: Engine; provider: string; apiKey: string; speed: number; showCosts: boolean };
type Toast = { id: string; text: string; undo?: () => void };
const FMT_IMGS = [
  "https://images.unsplash.com/photo-1553877522-43269d4ea984?auto=format&fit=crop&w=900&q=80",
  "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=900&q=80",
  "https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=900&q=80",
];
const LOGIN_BG = "https://images.unsplash.com/photo-1478737270239-2f02b77fc618?auto=format&fit=crop&w=1600&q=80";
function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 250); return () => clearInterval(t); }, []);
  const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}:${p(Math.floor(now.getMilliseconds() / 40))}`;
}
const engineChip = (mode: string) =>
  mode.startsWith("live-free") ? <span className="chip acid">● Live free AI</span> :
  mode.startsWith("byok") ? <span className="chip cyan">● Your key</span> :
  mode.includes("fallback") ? <span className="chip amber">Demo · live unavailable</span> :
  <span className="chip">Demo engine</span>;

export default function Page() {
  const clock = useClock();
  const [view, setView] = useState<View>("landing");
  const [tab, setTab] = useState<Tab>("console");
  const [agents, setAgents] = useState<Agent[]>(SEED_AGENTS);
  const [tasks, setTasks] = useState<Task[]>(SEED_TASKS);
  const [runs, setRuns] = useState<Run[]>(SEED_RUNS);
  const [settings, setSettings] = useState<Settings>({ engine: "live-free", provider: "groq", apiKey: "", speed: 1, showCosts: true });
  const [brief, setBrief] = useState("Launch a Urdu-first invoicing app for Karachi freelancers, priced at 900 rupees a month");
  const [liveSteps, setLiveSteps] = useState<RunStep[]>([]);
  const [liveTools, setLiveTools] = useState<Record<string, ToolResult[]>>({});
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [runIdx, setRunIdx] = useState(-1);
  const [phase, setPhase] = useState("");
  const [lastRun, setLastRun] = useState<Run | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [palette, setPalette] = useState(false);
  const [palQ, setPalQ] = useState("");
  const [agentForm, setAgentForm] = useState<Agent | null>(null);
  const [taskForm, setTaskForm] = useState<Task | null>(null);
  const [formErr, setFormErr] = useState("");
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [email, setEmail] = useState("demo@crewdeck.app");
  const [password, setPassword] = useState("demo1234");
  const [loginErr, setLoginErr] = useState("");
  const loaded = useRef(false);
  const cancelRef = useRef(false);
  const pauseRef = useRef(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("crewdeck-v2");
      if (raw) { const d = JSON.parse(raw); if (d.agents?.length) setAgents(d.agents); if (d.tasks?.length) setTasks(d.tasks); if (d.runs?.length) setRuns(d.runs); if (d.settings) setSettings({ engine: "live-free", provider: "groq", apiKey: "", speed: 1, showCosts: true, ...d.settings }); }
    } catch { /* fresh start */ }
    loaded.current = true;
  }, []);
  useEffect(() => { if (loaded.current) localStorage.setItem("crewdeck-v2", JSON.stringify({ agents, tasks, runs, settings })); }, [agents, tasks, runs, settings]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); } if (e.key === "Escape") { setPalette(false); setAgentForm(null); setTaskForm(null); } };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && e.target.classList.add("in")), { threshold: 0.1 });
    document.querySelectorAll(".reveal").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [view, tab]);

  const toast = useCallback((text: string, undo?: () => void) => {
    const id = uid("t"); setToasts((ts) => [...ts, { id, text, undo }]);
    setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), 7000);
  }, []);
  const agentById = useCallback((id: string) => agents.find((a) => a.id === id), [agents]);
  const ordered = useMemo(() => topoSort(tasks), [tasks]);
  const stats = useMemo(() => {
    const done = runs.filter((r) => r.status === "completed");
    return { total: runs.length, done: done.length, rate: runs.length ? Math.round((done.length / runs.length) * 100) : 0,
      avgMs: done.length ? Math.round(done.reduce((s, r) => s + r.durationMs, 0) / done.length) : 0,
      tokens: runs.reduce((s, r) => s + r.steps.reduce((x, st) => x + st.tokens, 0), 0) };
  }, [runs]);
  const weeks = useMemo(() => {
    const buckets = Array.from({ length: 6 }, (_, i) => ({ label: `W-${5 - i}`, n: 0 }));
    runs.forEach((r) => { const w = Math.floor((Date.now() - new Date(r.startedAt).getTime()) / (7 * 864e5)); if (w >= 0 && w < 6) buckets[5 - w].n++; });
    return buckets;
  }, [runs]);

  const wait = async (ms: number) => {
    let left = ms / settings.speed;
    while (left > 0) { if (cancelRef.current) return; if (!pauseRef.current) left -= 120; await new Promise((r) => setTimeout(r, 120)); }
  };

  async function runCrew(briefText: string) {
    if (running) return;
    if (!briefText.trim()) { toast("Write a brief first — the crew needs a show to run."); return; }
    if (!ordered.length) { toast("No tasks on the rundown. Add one or load a show format."); return; }
    cancelRef.current = false; pauseRef.current = false;
    setRunning(true); setPaused(false); setLiveSteps([]); setLiveTools({}); setLastRun(null); setTab("console"); setView("app");
    const started = Date.now(); const steps: RunStep[] = []; const toolsByTask: Record<string, ToolResult[]> = {};
    let cancelled = false;
    for (let i = 0; i < ordered.length; i++) {
      if (cancelRef.current) { cancelled = true; break; }
      const task = ordered[i]; const agent = agentById(task.agentId) ?? agents[0];
      if (!agent) break;
      setRunIdx(i);
      const t0 = Date.now();
      setPhase(`CAM ${i + 1} · ${agent.name} running tools…`);
      const tools = await runTools(agent, briefText, steps);
      toolsByTask[task.id] = tools; setLiveTools({ ...toolsByTask });
      if (cancelRef.current) { cancelled = true; break; }
      setPhase(`CAM ${i + 1} · ${agent.name} on air…`);
      let output = ""; let mode = "demo";
      if (settings.engine === "byok" && settings.apiKey.trim()) {
        try { output = await byokCall(settings.provider, settings.apiKey.trim(), agent, task, briefText, tools); mode = `byok:${settings.provider}`; if (!output.trim()) throw new Error("empty"); }
        catch { output = demoOutput(agent, task, briefText, steps, tools); mode = "demo-fallback"; }
      } else if (settings.engine === "live-free") {
        try { output = await pollinationsCall(agent, task, briefText, steps, tools); mode = "live-free"; }
        catch { output = demoOutput(agent, task, briefText, steps, tools); mode = "demo-fallback"; }
      } else { output = demoOutput(agent, task, briefText, steps, tools); await wait(900); }
      if (cancelRef.current) { cancelled = true; break; }
      const step: RunStep = { taskId: task.id, taskTitle: task.title, agentName: agent.name, agentRole: agent.role, photo: agent.photo,
        output, tool: tools.map((t) => t.tool).join(" + ") || "—",
        toolDetail: tools.map((t) => t.detail).join("\n\n"), sources: tools.flatMap((t) => t.sources),
        ms: Date.now() - t0, tokens: Math.round(output.split(/\s+/).length * 1.33) + 180, mode };
      steps.push(step); setLiveSteps([...steps]);
      await wait(500);
    }
    const durationMs = Date.now() - started;
    const modes = [...new Set(steps.map((s) => s.mode))];
    const deliverable = `# ${briefText}\n\n` + steps.map((s, i) => `## ${i + 1}. ${s.taskTitle} — ${s.agentName} (${s.agentRole}) [${s.mode}]\n\n${s.output}` +
      (s.sources?.length ? `\n\nSources:\n${s.sources.map((x) => `- ${x.title}: ${x.url}`).join("\n")}` : "")).join("\n\n");
    const run: Run = { id: uid("run"), brief: briefText, startedAt: new Date(started).toISOString(), durationMs,
      status: cancelled ? "cancelled" : "completed", steps, deliverable, mode: modes.join("+") || "demo" };
    setRuns((rs) => [run, ...rs]); setLastRun(run); setRunning(false); setRunIdx(-1); setPhase("");
    toast(cancelled ? "Show stopped — partial run filed in History." : `Show wrapped in ${fmtMs(durationMs)} — deliverable ready below.`);
  }

  function saveAgent() {
    if (!agentForm) return;
    if (!agentForm.name.trim() || !agentForm.role.trim()) { setFormErr("Name and role are required — a feed needs a label."); return; }
    if (!agentForm.tools.length) { setFormErr("Give the agent at least one tool."); return; }
    setAgents((as) => as.some((a) => a.id === agentForm.id) ? as.map((a) => a.id === agentForm.id ? agentForm : a) : [...as, agentForm]);
    toast(`${agentForm.name} is on the wall.`); setAgentForm(null); setFormErr("");
  }
  function deleteAgent(a: Agent) {
    const prevA = agents, prevT = tasks;
    setAgents((as) => as.filter((x) => x.id !== a.id));
    setTasks((ts) => ts.map((t) => t.agentId === a.id && agents.length > 1 ? { ...t, agentId: agents.find((x) => x.id !== a.id)!.id } : t));
    toast(`${a.name} taken off air. Their tasks were reassigned.`, () => { setAgents(prevA); setTasks(prevT); });
  }
  function saveTask() {
    if (!taskForm) return;
    if (!taskForm.title.trim()) { setFormErr("Task needs a title for the rundown."); return; }
    if (taskForm.deps.includes(taskForm.id)) { setFormErr("A task cannot wait on itself."); return; }
    setTasks((ts) => ts.some((t) => t.id === taskForm.id) ? ts.map((t) => t.id === taskForm.id ? taskForm : t) : [...ts, taskForm]);
    toast(`“${taskForm.title}” on the rundown.`); setTaskForm(null); setFormErr("");
  }
  function moveTask(id: string, dir: -1 | 1) {
    setTasks((ts) => { const i = ts.findIndex((t) => t.id === id), j = i + dir; if (j < 0 || j >= ts.length) return ts; const c = [...ts]; [c[i], c[j]] = [c[j], c[i]]; return c; });
  }
  function loadTemplate(tplId: string) {
    const tpl = TEMPLATES.find((t) => t.id === tplId); if (!tpl) return;
    const prev = { agents, tasks };
    const newAgents: Agent[] = tpl.agents.map((role) => {
      const base = agents.find((a) => a.role === role) ?? SEED_AGENTS.find((a) => a.role === role);
      return base ? { ...base, id: uid("ag") } : { id: uid("ag"), name: role, role, goal: "", backstory: "", tools: ["Web Search"], model: "llama-3.3-70b", temperature: 0.5, photo: SEED_AGENTS[0].photo, city: "Studio", badge: "CD-NEW" };
    });
    const newTasks: Task[] = tpl.tasks.map((title, i) => ({ id: uid("tk"), title, agentId: newAgents[Math.min(i, newAgents.length - 1)].id,
      description: `Part of the “${tpl.name}” show format.`, expected: "Filed output the next feed can build on.", deps: i === 0 ? [] : [] }));
    newTasks.forEach((t, i) => { t.deps = i === 0 ? [] : [newTasks[i - 1].id]; });
    setAgents(newAgents); setTasks(newTasks); setTab("rundown"); setView("app");
    toast(`Show format “${tpl.name}” loaded — ${newAgents.length} feeds, ${newTasks.length} rundown items.`, () => { setAgents(prev.agents); setTasks(prev.tasks); });
  }
  function exportCrew() { download("crewdeck-crew.json", JSON.stringify({ agents, tasks }, null, 2), "application/json"); toast("Crew exported as JSON."); }
  function importCrew(file: File) {
    file.text().then((text) => {
      try {
        const d = JSON.parse(text);
        if (!Array.isArray(d.agents) || !Array.isArray(d.tasks)) throw new Error("shape");
        const prev = { agents, tasks }; setAgents(d.agents); setTasks(d.tasks);
        toast(`Imported ${d.agents.length} agents and ${d.tasks.length} tasks.`, () => { setAgents(prev.agents); setTasks(prev.tasks); });
      } catch { toast("That file is not a CrewDeck crew export — nothing changed."); }
    });
  }
  const goApp = (t: Tab = "console") => { setView("app"); setTab(t); window.scrollTo({ top: 0 }); };
  const brand = (small = "Broadcast crew studio") => (
    <button className="brand" onClick={() => setView("landing")} aria-label="CrewDeck home">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="logo-img" src="/logo.png" alt="CrewDeck logo" />
      <span><b>Crew<em>Deck</em></b><small>{small}</small></span>
    </button>
  );
  const feedCard = (a: Agent, i: number, wide = false) => (
    <div className={`feed${wide ? " wide" : ""}`} key={a.id}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={a.photo} alt={a.name} loading="lazy" />
      <div className="scan" style={{ animationDelay: `${i * 0.7}s` }} />
      <div className="feed-top"><span className="cam">CAM {String(i + 1).padStart(2, "0")}</span><span className="tc">{clock}</span></div>
      <span className="tallydot" />
      <div className="feed-bot"><span>{a.role} · {a.city}</span><b>{a.name}</b></div>
    </div>
  );

  if (view === "login") return (
    <main className="login">
      <div className="login-art">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="bg" src={LOGIN_BG} alt="Broadcast studio microphone" />
        <div className="la-in">
          <span className="tally"><i />ON AIR</span>
          <h2 style={{ marginTop: 16 }}>Your crew<br />is in<br />position.</h2>
          <p className="mono" style={{ color: "var(--acid)", marginTop: 14, fontSize: 13, letterSpacing: ".14em" }}>TC {clock} · {agents.length} FEEDS READY</p>
        </div>
      </div>
      <div className="login-form"><div className="login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="logo-img lg" src="/logo.png" alt="CrewDeck logo" />
        <h2>Control room</h2>
        <p className="sub">Demo access is prefilled — press the button and you are directing. No account, no card, nothing paid.</p>
        <label className="fl">Email</label>
        <input className="inp" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <label className="fl">Password</label>
        <input className="inp" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password"
          onKeyDown={(e) => e.key === "Enter" && (email.includes("@") && password.length >= 4 ? goApp() : setLoginErr("Enter a valid email and a password of 4+ characters (demo values work)."))} />
        {loginErr && <div className="err">{loginErr}</div>}
        <button className="btn" style={{ width: "100%", justifyContent: "center", marginTop: 22 }}
          onClick={() => email.includes("@") && password.length >= 4 ? goApp() : setLoginErr("Enter a valid email and a password of 4+ characters (demo values work).")}>▶ Enter the control room</button>
        <button className="btn ghost" style={{ width: "100%", justifyContent: "center", marginTop: 11 }} onClick={() => setView("landing")}>Back to the studio tour</button>
        <p className="mono" style={{ color: "var(--dim)", fontSize: 11, marginTop: 18, letterSpacing: ".1em" }}>DEMO · demo@crewdeck.app / demo1234</p>
      </div></div>
      <Toasts toasts={toasts} dismiss={(id) => setToasts((ts) => ts.filter((t) => t.id !== id))} />
    </main>
  );

  if (view === "landing") return (
    <main>
      <header className="topbar"><div className="topbar-in">
        {brand()}
        <nav>
          <button onClick={() => document.getElementById("rundown")?.scrollIntoView({ behavior: "smooth" })}>Rundown</button>
          <button onClick={() => document.getElementById("formats")?.scrollIntoView({ behavior: "smooth" })}>Show formats</button>
          <button onClick={() => document.getElementById("honesty")?.scrollIntoView({ behavior: "smooth" })}>Real vs demo</button>
          <button onClick={() => document.getElementById("tiers")?.scrollIntoView({ behavior: "smooth" })}>Tiers</button>
        </nav>
        <span className="tally" style={{ marginLeft: "auto" }}><i />ON AIR</span>
        <span className="tc">{clock}</span>
        <button className="btn sm" onClick={() => setView("login")}>Open control room</button>
      </div></header>

      <div className="hero"><div className="wrap"><div className="hero-grid">
        <div>
          <p className="kicker">Multi-agent studio · Live tools</p>
          <h1 className="mega">Put your<br /><span className="outline">crew</span><br /><span className="acid">on air.</span></h1>
          <p className="lede">Seven specialist agents on a monitor wall, one rundown, one brief. They search the live web, check live currency rates, do the arithmetic — then file a finished deliverable while you watch the tally lights.</p>
          <div className="hero-cta">
            <button className="btn" onClick={() => goApp("console")}>▶ Run a show free</button>
            <button className="btn ghost" onClick={() => goApp("roster")}>Meet the feeds</button>
          </div>
          <div className="hero-stats">
            <div><b>{agents.length}<i> feeds</i></b><span>Agents on the wall</span></div>
            <div><b>{stats.rate}<i>%</i></b><span>Shows completed</span></div>
            <div><b>{fmtMs(stats.avgMs)}</b><span>Average show</span></div>
            <div><b>$0</b><span>Free tools, no key</span></div>
          </div>
        </div>
        <div className="wall" aria-label="Agent monitor wall">
          {agents.slice(0, 1).map((a, i) => feedCard(a, i, true))}
          {agents.slice(1, 7).map((a, i) => feedCard(a, i + 1))}
        </div>
      </div></div>
      <div className="ticker"><div className="ticker-track">
        {[0, 1].map((k) => <span key={k} style={{ display: "contents" }}>
          <span><b>Live</b> Wikipedia + DuckDuckGo search</span><span><b>Live</b> USD→PKR currency rates</span>
          <span><b>Free</b> Pollinations AI, no key</span><span><b>Real</b> calculator, every figure</span>
          <span><b>Honest</b> engine badge on every step</span><span><b>BYOK</b> Groq · Gemini · OpenAI · Anthropic</span>
        </span>)}
      </div></div></div>

      <section className="blk" id="rundown"><div className="wrap">
        <div className="sec-head reveal"><div><p className="kicker">Tonight&apos;s rundown</p><h2>One brief.<br /><em>Five cues.</em></h2></div>
          <p>Tasks wait on each other like cues in a live show. Reorder them, reassign feeds, add dependencies — the run order is computed, never faked.</p></div>
        <div className="rundown reveal">
          {ordered.map((t, i) => { const a = agentById(t.agentId); return (
            <div className="rd-row" key={t.id}>
              <span className="slot">CUE {String(i + 1).padStart(2, "0")}</span>
              <div style={{ minWidth: 0 }}><b>{t.title}</b><small>{t.expected}</small></div>
              <small className="rd-desc">{t.description}</small>
              <div className="rd-who">{a && <>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={a.photo} alt={a.name} /><div><b>{a.name}</b><span>{a.role}</span></div></>}</div>
              <span className="chip acid">{t.deps.length ? `After cue ${t.deps.map((d) => ordered.findIndex((x) => x.id === d) + 1).join(", ")}` : "Opens show"}</span>
            </div>); })}
        </div>
        <div className="row-flex" style={{ marginTop: 22 }}>
          <button className="btn" onClick={() => goApp("rundown")}>Edit the rundown</button>
          <button className="btn ghost" onClick={() => runCrew(brief)}>▶ Run this exact show</button>
        </div>
      </div></section>

      <section className="blk" id="formats" style={{ paddingTop: 10 }}><div className="wrap">
        <div className="sec-head reveal"><div><p className="kicker">Show formats</p><h2>Pick a format.<br /><em>Crew loads itself.</em></h2></div>
          <p>Each format casts the feeds and writes the rundown in one click. Undoable, editable, yours.</p></div>
        <div className="formats">
          {TEMPLATES.map((tpl, i) => (
            <article className="fmt reveal" key={tpl.id}>
              <div className="fmt-img">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={FMT_IMGS[i]} alt={tpl.name} loading="lazy" />
                <span className="cam">FORMAT 0{i + 1}</span><h3>{tpl.name}</h3></div>
              <div className="fmt-body"><p>{tpl.blurb}</p>
                <ol>{tpl.tasks.map((t, j) => <li key={t}><b>{String(j + 1).padStart(2, "0")}</b>{t} — {tpl.agents[Math.min(j, tpl.agents.length - 1)]}</li>)}</ol>
                <button className="btn sm" onClick={() => loadTemplate(tpl.id)}>Load this format</button>
              </div>
            </article>))}
        </div>
      </div></section>

      <section className="blk" id="honesty" style={{ paddingTop: 10 }}><div className="wrap">
        <div className="sec-head reveal"><div><p className="kicker">No lies policy</p><h2>What is real,<br /><em>labelled real.</em></h2></div>
          <p>Every step carries an engine badge. If a live service is unreachable, the step says so and falls back — it never invents a source or a rate.</p></div>
        <div className="honesty">
          <div className="hon reveal"><span className="ic">🔎</span><b>Live web search</b><p>Wikipedia + DuckDuckGo instant answers, fetched in your browser at run time, with clickable source links.</p><p style={{ marginTop: 8 }}><code>en.wikipedia.org/w/api.php</code></p></div>
          <div className="hon reveal"><span className="ic">💱</span><b>Live currency</b><p>USD→PKR/EUR/GBP from a free no-key feed, applied to the figures in your brief.</p><p style={{ marginTop: 8 }}><code>open.er-api.com/v6/latest/USD</code></p></div>
          <div className="hon reveal"><span className="ic">🤖</span><b>Free AI writing</b><p>Pollinations keyless model writes each step. It is rate-limited (about 1 reply / 45s), so busy moments fall back to the demo engine — badged, never hidden.</p><p style={{ marginTop: 8 }}><code>text.pollinations.ai</code></p></div>
          <div className="hon reveal"><span className="ic">🔑</span><b>Your own key</b><p>Groq and Gemini have free tiers; OpenAI and Anthropic work too. Keys stay in your browser&apos;s localStorage only.</p><p style={{ marginTop: 8 }}><code>Settings → Engine</code></p></div>
        </div>
      </div></section>

      <section className="blk" id="tiers" style={{ paddingTop: 10 }}><div className="wrap">
        <div className="sec-head reveal"><div><p className="kicker">Broadcast tiers</p><h2>Free to air.<br /><em>Really free.</em></h2></div></div>
        <div className="tiers">
          <div className="tier reveal"><span className="chip acid">Community channel</span><div className="price">$0<small> forever</small></div>
            <ul><li>Full control room, all 7 feeds</li><li>Live search + currency tools</li><li>Free Pollinations AI (rate-limited)</li><li>History, compare, export/import</li></ul>
            <button className="btn" onClick={() => goApp()}>Start broadcasting</button></div>
          <div className="tier hot reveal"><span className="chip acid">Prime time · BYOK</span><div className="price">$0<small> + your key</small></div>
            <ul><li>Everything in Community</li><li>Groq / Gemini free-tier keys</li><li>OpenAI / Anthropic if you have them</li><li>No rate limit but your provider&apos;s</li></ul>
            <button className="btn" onClick={() => goApp("settings")}>Add a free key</button></div>
          <div className="tier reveal"><span className="chip">Studio licence</span><div className="price">Self-host</div>
            <ul><li>Python FastAPI + CrewAI-style backend included</li><li>PostgreSQL schema in the repo</li><li>Your servers, your models, your data</li></ul>
            <button className="btn ghost" onClick={exportCrew}>Export crew JSON</button></div>
        </div>
      </div></section>

      <footer><div className="wrap foot">
        {brand()}
        <p>CrewDeck is an original build inspired by the pattern of CrewAI (MIT) — role-based agents, tasks and crews. No CrewAI code or branding is used. Live data: Wikipedia, DuckDuckGo, ExchangeRate-API and Pollinations, each credited where it appears.</p>
        <span className="tc">TC {clock}</span>
      </div></footer>
      <Toasts toasts={toasts} dismiss={(id) => setToasts((ts) => ts.filter((t) => t.id !== id))} />
    </main>
  );

  /* ================= APP SHELL ================= */
  const dockItems: { id: Tab; icon: string; label: string }[] = [
    { id: "console", icon: "▶", label: "Console" }, { id: "roster", icon: "▦", label: "Feeds" },
    { id: "rundown", icon: "☰", label: "Rundown" }, { id: "formats", icon: "✦", label: "Formats" },
    { id: "history", icon: "◷", label: "History" }, { id: "settings", icon: "⚙", label: "Engine" },
  ];
  const stepCard = (s: RunStep, i: number) => (
    <article className="step" key={`${s.taskId}-${i}`}>
      <div className="step-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={s.photo} alt={s.agentName} />
        <div className="who"><b>CAM {i + 1} · {s.taskTitle}</b><span>{s.agentName} — {s.agentRole}</span></div>
        {engineChip(s.mode)}
        <span className="chip">{fmtMs(s.ms)}</span>
        {settings.showCosts && <span className="chip">~{s.tokens} tok</span>}
      </div>
      <p className="step-out">{s.output}</p>
      {s.toolDetail && <div className="toolbox">
        <div className="tb-h">🛠 {s.tool} <span className="chip cyan">tool · real</span></div>
        <p style={{ whiteSpace: "pre-wrap" }}>{s.toolDetail}</p>
        {s.sources && s.sources.length > 0 && <ul className="srclist">
          {s.sources.map((src) => <li key={src.url}><a href={src.url} target="_blank" rel="noreferrer">↗ {src.title}</a></li>)}
        </ul>}
      </div>}
    </article>
  );

  return (
    <main className="shell">
      <header className="shell-top"><div className="shell-top-in">
        {brand("Control room")}
        <span className={`tally${running ? "" : " off"}`}><i />{running ? "ON AIR" : "STANDBY"}</span>
        <span className="tc">TC {clock}</span>
        <div className="sp" />
        <span className="chip acid">{settings.engine === "live-free" ? "Live free AI" : settings.engine === "byok" ? `BYOK · ${settings.provider}` : "Demo engine"}</span>
        <button className="icon-btn" title="Command palette (Ctrl+K)" onClick={() => setPalette(true)}>⌘</button>
        <button className="btn ghost sm" onClick={() => setView("landing")}>Exit studio</button>
      </div></header>

      <div className="page">
        {tab === "console" && <>
          <p className="kicker">Director&apos;s console</p>
          <h2 className="pt">Run the show</h2>
          <p className="sub">Write the brief, press run. Each feed fires its real tools first — live search, live currency, real arithmetic — then writes its step. Badges tell you exactly which engine wrote what.</p>
          <div className="stat-grid">
            <div className="stat"><b>{agents.length}</b><span>Feeds ready</span></div>
            <div className="stat"><b>{ordered.length}</b><span>Rundown cues</span></div>
            <div className="stat"><b>{stats.rate}<i>%</i></b><span>Shows completed</span></div>
            <div className="stat"><b>{stats.tokens.toLocaleString()}</b><span>Tokens filed</span></div>
          </div>
          <div className="grid2">
            <div className="panel">
              <h3>🎬 The brief <span className="chip">{ordered.length} cues queued</span></h3>
              <label className="fl">What is tonight&apos;s show?</label>
              <textarea className="inp" rows={3} value={brief} onChange={(e) => setBrief(e.target.value)} disabled={running} />
              <p className="mono" style={{ color: "var(--dim)", fontSize: 11.5, marginTop: 9, lineHeight: 1.6 }}>
                TIP · Put a price in the brief (e.g. “900 rupees a month”) and the calculator + currency tools compute with it live.
              </p>
              <div className="row-flex" style={{ marginTop: 18 }}>
                {!running && <button className="btn" onClick={() => runCrew(brief)}>▶ Go on air</button>}
                {running && <>
                  <button className="btn ghost" onClick={() => { pauseRef.current = !pauseRef.current; setPaused(pauseRef.current); }}>{paused ? "▶ Resume" : "⏸ Pause"}</button>
                  <button className="btn danger" onClick={() => { cancelRef.current = true; pauseRef.current = false; setPaused(false); }}>■ Stop show</button>
                </>}
                <button className="btn ghost" disabled={running} onClick={() => setBrief("Research the Lahore cloud-kitchen lunch market, average order 650 rupees")}>Sample brief</button>
              </div>
              {running && <>
                <div className="row-flex" style={{ marginTop: 18 }}><span className="live-dot" /><span className="mono" style={{ fontSize: 12.5, color: "var(--acid)" }}>{phase || "Rolling…"}</span></div>
                <div className="progress"><i style={{ width: `${ordered.length ? ((liveSteps.length) / ordered.length) * 100 : 0}%` }} /></div>
              </>}
              <label className="fl">Cue order (computed from dependencies)</label>
              <div className="row-flex">{ordered.map((t, i) => (
                <span key={t.id} className={`chip${running && i === runIdx ? " red" : liveSteps.some((s) => s.taskId === t.id) ? " acid" : ""}`}>
                  {i + 1}. {t.title}{running && i === runIdx ? " ●" : ""}
                </span>))}</div>
            </div>
            <div className="panel">
              <h3>📺 Monitor wall</h3>
              <div className="wall" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))", marginTop: 16 }}>
                {agents.slice(0, 4).map((a, i) => feedCard(a, i))}
              </div>
              <button className="btn ghost sm" style={{ marginTop: 16 }} onClick={() => setTab("roster")}>All {agents.length} feeds →</button>
              <div className="ok-note">Engine now: <b>{settings.engine === "live-free" ? "Live free AI (Pollinations, rate-limited, honest fallback)" : settings.engine === "byok" ? `Your ${settings.provider} key` : "Demo engine (offline, labelled)"}</b>. Change it in Engine settings.</div>
            </div>
          </div>
          {liveSteps.length > 0 && <div style={{ marginTop: 8 }}>{liveSteps.map(stepCard)}</div>}
          {lastRun && !running && <div className="deliver">
            <h3 style={{ textTransform: "uppercase", fontWeight: 900 }}>🏁 Final deliverable <span className="chip acid" style={{ marginLeft: 8 }}>{lastRun.status} · {fmtMs(lastRun.durationMs)}</span></h3>
            <pre>{lastRun.deliverable}</pre>
            <div className="row-flex" style={{ marginTop: 16 }}>
              <button className="btn sm" onClick={() => { download("crewdeck-deliverable.md", lastRun.deliverable, "text/markdown"); toast("Deliverable downloaded as Markdown."); }}>⬇ Download .md</button>
              <button className="btn ghost sm" onClick={() => { navigator.clipboard?.writeText(lastRun.deliverable); toast("Deliverable copied to clipboard."); }}>Copy</button>
              <button className="btn ghost sm" onClick={() => runCrew(lastRun.brief)}>↻ Re-run show</button>
            </div>
          </div>}
        </>}

        {tab === "roster" && <>
          <p className="kicker">Monitor wall</p><h2 className="pt">The feeds</h2>
          <p className="sub">Every agent is a camera feed with a role, a goal and real tools. Edit anyone, cast someone new, or take a feed off air — tasks reassign automatically.</p>
          <div className="row-flex" style={{ marginTop: 20 }}>
            <button className="btn" onClick={() => { setAgentForm(blankAgent()); setFormErr(""); }}>+ Cast new agent</button>
            <button className="btn ghost" onClick={exportCrew}>⬇ Export crew</button>
            <label className="btn ghost" style={{ cursor: "pointer" }}>⬆ Import crew
              <input type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importCrew(e.target.files[0])} /></label>
          </div>
          <div className="roster">{agents.map((a, i) => (
            <article className="agent-card" key={a.id}>
              {feedCard(a, i)}
              <div className="agent-body">
                <p className="goal">“{a.goal}”</p><p>{a.backstory}</p>
                <div className="row-flex">{a.tools.map((t) => <span key={t} className="chip cyan">{t}</span>)}</div>
                <div className="meta-line"><span>{a.badge}</span><span>{a.model}</span><span>temp {a.temperature.toFixed(1)}</span><span>{tasks.filter((t) => t.agentId === a.id).length} cue(s)</span></div>
                <div className="row-flex" style={{ marginTop: "auto" }}>
                  <button className="btn sm" onClick={() => { setAgentForm({ ...a, tools: [...a.tools] }); setFormErr(""); }}>Edit feed</button>
                  <button className="btn ghost sm" onClick={() => { const c = { ...a, id: uid("ag"), name: `${a.name} (copy)`, badge: "CD-NEW" }; setAgents((as) => [...as, c]); toast(`${c.name} added to the wall.`); }}>Duplicate</button>
                  <button className="btn danger sm" disabled={agents.length <= 1} onClick={() => deleteAgent(a)}>Off air</button>
                </div>
              </div>
            </article>))}
          </div>
        </>}

        {tab === "rundown" && <>
          <p className="kicker">Running order</p><h2 className="pt">The rundown</h2>
          <p className="sub">Cues run in dependency order — the numbers below are the computed order, not just the list order. A cue only fires after everything it waits on has filed.</p>
          <div className="row-flex" style={{ marginTop: 20 }}>
            <button className="btn" onClick={() => { setTaskForm(blankTask(agents[0]?.id ?? "")); setFormErr(""); }}>+ Add cue</button>
            <button className="btn ghost" onClick={() => runCrew(brief)} disabled={running}>▶ Run this rundown</button>
          </div>
          {ordered.map((t, i) => { const a = agentById(t.agentId); return (
            <div className="task-row" key={t.id}>
              <div className="task-num">{i + 1}</div>
              <div style={{ minWidth: 0 }}>
                <b className="tt">{t.title}</b>
                <p>{t.description}</p>
                <p><b style={{ color: "var(--acid2)" }}>Expected:</b> {t.expected}</p>
                <div className="row-flex" style={{ marginTop: 10 }}>
                  {a && <span className="chip acid">CAM · {a.name} — {a.role}</span>}
                  {t.deps.length ? t.deps.map((d) => <span key={d} className="chip amber">Waits on: {tasks.find((x) => x.id === d)?.title ?? d}</span>) : <span className="chip">Opens the show</span>}
                </div>
              </div>
              <div className="task-actions">
                <button className="icon-btn" title="Move up" onClick={() => moveTask(t.id, -1)}>↑</button>
                <button className="icon-btn" title="Move down" onClick={() => moveTask(t.id, 1)}>↓</button>
                <button className="icon-btn" title="Edit" onClick={() => { setTaskForm({ ...t, deps: [...t.deps] }); setFormErr(""); }}>✎</button>
                <button className="icon-btn" title="Delete" onClick={() => { const prev = tasks; setTasks((ts) => ts.filter((x) => x.id !== t.id).map((x) => ({ ...x, deps: x.deps.filter((d) => d !== t.id) }))); toast(`“${t.title}” cut from the rundown.`, () => setTasks(prev)); }}>✕</button>
              </div>
            </div>); })}
          {ordered.length === 0 && <div className="panel" style={{ marginTop: 20 }}><p className="sub" style={{ margin: 0 }}>Rundown is empty. Add a cue or load a show format.</p></div>}
        </>}

        {tab === "formats" && <>
          <p className="kicker">Show formats</p><h2 className="pt">Load a format</h2>
          <p className="sub">One click casts the feeds and writes the rundown. Your current crew is kept safe behind an Undo.</p>
          <div className="formats" style={{ marginTop: 26 }}>
            {TEMPLATES.map((tpl, i) => (
              <article className="fmt" key={tpl.id}>
                <div className="fmt-img">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={FMT_IMGS[i]} alt={tpl.name} loading="lazy" />
                  <span className="cam">FORMAT 0{i + 1}</span><h3>{tpl.name}</h3></div>
                <div className="fmt-body"><p>{tpl.blurb}</p>
                  <ol>{tpl.tasks.map((t, j) => <li key={t}><b>{String(j + 1).padStart(2, "0")}</b>{t} — {tpl.agents[Math.min(j, tpl.agents.length - 1)]}</li>)}</ol>
                  <button className="btn sm" onClick={() => loadTemplate(tpl.id)}>Load this format</button>
                </div>
              </article>))}
          </div>
        </>}

        {tab === "history" && <>
          <p className="kicker">Transmission log</p><h2 className="pt">Show history</h2>
          <p className="sub">{stats.total} shows filed · {stats.rate}% completed · average {fmtMs(stats.avgMs)} · {stats.tokens.toLocaleString()} tokens. Tick two shows to compare them side by side.</p>
          <div className="grid2">
            <div>
              {runs.map((r) => (
                <div className="hist-row" key={r.id}>
                  <div style={{ minWidth: 0 }}>
                    <b>{r.brief}</b>
                    <div className="meta-line" style={{ marginTop: 7 }}>
                      <span>{fmtDate(r.startedAt)}</span><span>{fmtMs(r.durationMs)}</span><span>{r.steps.length} steps</span>
                      <span>{r.steps.reduce((s, x) => s + x.tokens, 0).toLocaleString()} tok</span>
                    </div>
                    <div className="row-flex" style={{ marginTop: 9 }}>
                      <span className={`chip${r.status === "completed" ? " acid" : " red"}`}>{r.status}</span>
                      {engineChip(r.mode)}
                      <label className="chip" style={{ cursor: "pointer" }}>
                        <input type="checkbox" checked={compareIds.includes(r.id)} onChange={(e) => setCompareIds((ids) => e.target.checked ? [...ids.slice(-1), r.id] : ids.filter((x) => x !== r.id))} /> Compare
                      </label>
                    </div>
                  </div>
                  <div className="row-flex">
                    <button className="btn ghost sm" onClick={() => { setLastRun(r); setLiveSteps(r.steps); setTab("console"); toast("Show loaded into the console."); }}>Open</button>
                    <button className="btn ghost sm" onClick={() => runCrew(r.brief)} disabled={running}>↻ Re-run</button>
                    <button className="btn ghost sm" onClick={() => download("crewdeck-deliverable.md", r.deliverable, "text/markdown")}>⬇ .md</button>
                    <button className="btn danger sm" onClick={() => { const prev = runs; setRuns((rs) => rs.filter((x) => x.id !== r.id)); toast("Show removed from the log.", () => setRuns(prev)); }}>Delete</button>
                  </div>
                </div>))}
              {runs.length === 0 && <div className="panel"><p className="sub" style={{ margin: 0 }}>No shows yet — run your first from the console.</p></div>}
            </div>
            <div className="panel">
              <h3>📊 Shows per week</h3>
              <div className="bars">{weeks.map((w) => (
                <div key={w.label}><b className="mono" style={{ fontSize: 12, color: "var(--acid)" }}>{w.n}</b>
                  <i style={{ height: `${Math.max(4, (w.n / Math.max(1, ...weeks.map((x) => x.n))) * 72)}px` }} /><span>{w.label}</span></div>))}
              </div>
              <p className="sub" style={{ fontSize: 13.5 }}>Computed live from the transmission log — delete or re-run a show and this moves.</p>
            </div>
          </div>
          {compareIds.length === 2 && (() => {
            const [a, b] = compareIds.map((id) => runs.find((r) => r.id === id)).filter(Boolean) as Run[];
            if (!a || !b) return null;
            const col = (r: Run) => (
              <div className="panel" key={r.id} style={{ minWidth: 0 }}>
                <h3 style={{ fontSize: 15 }}>{r.brief}</h3>
                <div className="meta-line" style={{ margin: "10px 0" }}><span>{fmtDate(r.startedAt)}</span><span>{fmtMs(r.durationMs)}</span><span>{r.steps.length} steps</span><span>{r.status}</span></div>
                {engineChip(r.mode)}
                <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "var(--font-display)", lineHeight: 1.65, fontSize: 14, marginTop: 14, maxHeight: 380, overflow: "auto" }}>{r.deliverable}</pre>
              </div>);
            return <div>
              <div className="ok-note">Δ duration {fmtMs(Math.abs(a.durationMs - b.durationMs))} · Δ tokens {Math.abs(a.steps.reduce((s, x) => s + x.tokens, 0) - b.steps.reduce((s, x) => s + x.tokens, 0)).toLocaleString()} · faster show: <b>{a.durationMs < b.durationMs ? a.brief : b.brief}</b></div>
              <div className="compare">{col(a)}{col(b)}</div>
            </div>;
          })()}
        </>}

        {tab === "settings" && <>
          <p className="kicker">Engine room</p><h2 className="pt">Engine &amp; honesty</h2>
          <p className="sub">Choose who writes each step. Tools (search, currency, calculator) are always real and free. Nothing here costs money unless you paste a paid provider key yourself.</p>
          <div className="grid2">
            <div className="panel">
              <h3>🤖 Writing engine</h3>
              <label className="fl">Engine</label>
              <div className="checks">
                {([["live-free", "Live free AI"], ["demo", "Demo (offline)"], ["byok", "My own key"]] as [Engine, string][]).map(([v, label]) => (
                  <button key={v} className={settings.engine === v ? "on" : ""} onClick={() => setSettings((s) => ({ ...s, engine: v }))}>{label}</button>))}
              </div>
              {settings.engine === "live-free" && <div className="ok-note">Pollinations keyless model (<code className="mono">text.pollinations.ai</code>). Anonymous limit is about 1 reply per 45 seconds per network, so later steps in a fast show may fall back to the demo engine — each step badge says which happened. No key, no signup, no charge.</div>}
              {settings.engine === "demo" && <div className="ok-note">Fully offline template engine. Tools still fetch live data; only the writing is templated, and steps are badged “Demo engine”.</div>}
              {settings.engine === "byok" && <>
                <label className="fl">Provider (Groq &amp; Gemini have free tiers)</label>
                <select className="inp" value={settings.provider} onChange={(e) => setSettings((s) => ({ ...s, provider: e.target.value }))}>
                  <option value="groq">Groq — free tier, Llama 3.3 70B</option>
                  <option value="gemini">Google Gemini — free tier</option>
                  <option value="openai">OpenAI — paid</option>
                  <option value="anthropic">Anthropic Claude — paid</option>
                </select>
                <label className="fl">API key (stored only in this browser)</label>
                <input className="inp" type="password" placeholder="Paste your key…" value={settings.apiKey} onChange={(e) => setSettings((s) => ({ ...s, apiKey: e.target.value }))} />
                {!settings.apiKey.trim() && <div className="err">No key pasted yet — runs will fall back to the demo engine and say so on each step.</div>}
              </>}
              <label className="fl">Show speed · {settings.speed.toFixed(1)}×</label>
              <input type="range" min={0.5} max={3} step={0.5} value={settings.speed} onChange={(e) => setSettings((s) => ({ ...s, speed: parseFloat(e.target.value) }))} />
              <label className="fl">Token counts</label>
              <div className="checks">
                <button className={settings.showCosts ? "on" : ""} onClick={() => setSettings((s) => ({ ...s, showCosts: true }))}>Show</button>
                <button className={!settings.showCosts ? "on" : ""} onClick={() => setSettings((s) => ({ ...s, showCosts: false }))}>Hide</button>
              </div>
            </div>
            <div className="panel">
              <h3>🧰 Crew data</h3>
              <p className="sub" style={{ fontSize: 14 }}>Agents, rundown, history and settings persist in this browser (localStorage). Export before switching devices.</p>
              <div className="row-flex" style={{ marginTop: 18 }}>
                <button className="btn ghost sm" onClick={exportCrew}>⬇ Export crew JSON</button>
                <label className="btn ghost sm" style={{ cursor: "pointer" }}>⬆ Import crew JSON
                  <input type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importCrew(e.target.files[0])} /></label>
                <button className="btn danger sm" onClick={() => { const p = { agents, tasks, runs }; setAgents(SEED_AGENTS); setTasks(SEED_TASKS); setRuns(SEED_RUNS); toast("Studio reset to the seeded crew.", () => { setAgents(p.agents); setTasks(p.tasks); setRuns(p.runs); }); }}>Reset demo data</button>
              </div>
              <div className="ok-note">Backend included in the repo: Python FastAPI service with CrewAI-style agents/tasks/crew and LangChain tools, plus a PostgreSQL schema — for self-hosting beyond this free demo.</div>
              <div className="row-flex" style={{ marginTop: 16 }}>{brand()}</div>
            </div>
          </div>
        </>}
      </div>

      <nav className="dock" aria-label="Control room sections">
        {dockItems.map((d) => (
          <button key={d.id} className={tab === d.id ? "on" : ""} onClick={() => { setTab(d.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
            <span className="di">{d.icon}</span>{d.label}
          </button>))}
      </nav>

      {agentForm && <div className="overlay" onClick={() => setAgentForm(null)}><div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>{agents.some((a) => a.id === agentForm.id) ? "Edit feed" : "Cast new agent"}</h3>
        <label className="fl">Name</label><input className="inp" value={agentForm.name} onChange={(e) => setAgentForm({ ...agentForm, name: e.target.value })} placeholder="e.g. Hira Shahid" />
        <label className="fl">Role</label><input className="inp" value={agentForm.role} onChange={(e) => setAgentForm({ ...agentForm, role: e.target.value })} placeholder="e.g. Pricing Analyst" />
        <label className="fl">City</label><input className="inp" value={agentForm.city} onChange={(e) => setAgentForm({ ...agentForm, city: e.target.value })} />
        <label className="fl">Goal</label><textarea className="inp" rows={2} value={agentForm.goal} onChange={(e) => setAgentForm({ ...agentForm, goal: e.target.value })} />
        <label className="fl">Backstory</label><textarea className="inp" rows={3} value={agentForm.backstory} onChange={(e) => setAgentForm({ ...agentForm, backstory: e.target.value })} />
        <label className="fl">Photo URL</label><input className="inp" value={agentForm.photo} onChange={(e) => setAgentForm({ ...agentForm, photo: e.target.value })} />
        <label className="fl">Tools (real, free)</label>
        <div className="checks">{TOOL_OPTIONS.map((t) => (
          <button key={t} className={agentForm.tools.includes(t) ? "on" : ""} onClick={() => setAgentForm({ ...agentForm, tools: agentForm.tools.includes(t) ? agentForm.tools.filter((x) => x !== t) : [...agentForm.tools, t] })}>{t}</button>))}</div>
        <label className="fl">Model label</label>
        <select className="inp" value={agentForm.model} onChange={(e) => setAgentForm({ ...agentForm, model: e.target.value })}>{MODELS.map((m) => <option key={m}>{m}</option>)}</select>
        <label className="fl">Temperature · {agentForm.temperature.toFixed(1)}</label>
        <input type="range" min={0} max={1} step={0.1} value={agentForm.temperature} onChange={(e) => setAgentForm({ ...agentForm, temperature: parseFloat(e.target.value) })} />
        {formErr && <div className="err">{formErr}</div>}
        <div className="row-flex" style={{ marginTop: 20 }}>
          <button className="btn" onClick={saveAgent}>Save feed</button>
          <button className="btn ghost" onClick={() => setAgentForm(null)}>Cancel</button>
        </div>
      </div></div>}

      {taskForm && <div className="overlay" onClick={() => setTaskForm(null)}><div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>{tasks.some((t) => t.id === taskForm.id) ? "Edit cue" : "Add cue"}</h3>
        <label className="fl">Title</label><input className="inp" value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} placeholder="e.g. Price the offer" />
        <label className="fl">Assigned feed</label>
        <select className="inp" value={taskForm.agentId} onChange={(e) => setTaskForm({ ...taskForm, agentId: e.target.value })}>
          {agents.map((a) => <option key={a.id} value={a.id}>{a.name} — {a.role}</option>)}
        </select>
        <label className="fl">Description</label><textarea className="inp" rows={3} value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} />
        <label className="fl">Expected output</label><textarea className="inp" rows={2} value={taskForm.expected} onChange={(e) => setTaskForm({ ...taskForm, expected: e.target.value })} />
        <label className="fl">Waits on (dependencies)</label>
        <div className="checks">{tasks.filter((t) => t.id !== taskForm.id).map((t) => (
          <button key={t.id} className={taskForm.deps.includes(t.id) ? "on" : ""} onClick={() => setTaskForm({ ...taskForm, deps: taskForm.deps.includes(t.id) ? taskForm.deps.filter((d) => d !== t.id) : [...taskForm.deps, t.id] })}>{t.title}</button>))}
          {tasks.filter((t) => t.id !== taskForm.id).length === 0 && <span className="chip">No other cues yet</span>}</div>
        {formErr && <div className="err">{formErr}</div>}
        <div className="row-flex" style={{ marginTop: 20 }}>
          <button className="btn" onClick={saveTask}>Save cue</button>
          <button className="btn ghost" onClick={() => setTaskForm(null)}>Cancel</button>
        </div>
      </div></div>}

      {palette && <div className="overlay" onClick={() => setPalette(false)}><div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>⌘ Director&apos;s palette</h3>
        <input className="inp" style={{ marginTop: 16 }} autoFocus placeholder="Type a command, feed or format…" value={palQ} onChange={(e) => setPalQ(e.target.value)} />
        <div style={{ marginTop: 14, display: "grid", gap: 2 }}>
          {([
            ...dockItems.map((d) => ({ label: `Go to ${d.label}`, hint: d.icon, act: () => setTab(d.id) })),
            { label: "▶ Run the show with current brief", hint: "RUN", act: () => runCrew(brief) },
            { label: "Cast new agent", hint: "+", act: () => { setTab("roster"); setAgentForm(blankAgent()); } },
            { label: "Add rundown cue", hint: "+", act: () => { setTab("rundown"); setTaskForm(blankTask(agents[0]?.id ?? "")); } },
            ...TEMPLATES.map((t) => ({ label: `Load format: ${t.name}`, hint: "FMT", act: () => loadTemplate(t.id) })),
            ...agents.map((a) => ({ label: `Edit feed: ${a.name} (${a.role})`, hint: "CAM", act: () => { setTab("roster"); setAgentForm({ ...a, tools: [...a.tools] }); } })),
            { label: "Export crew JSON", hint: "⬇", act: exportCrew },
          ] as { label: string; hint: string; act: () => void }[])
            .filter((c) => c.label.toLowerCase().includes(palQ.toLowerCase()))
            .slice(0, 12)
            .map((c) => <button key={c.label} className="pal-item" onClick={() => { setPalette(false); setPalQ(""); c.act(); }}>
              <span className="chip acid">{c.hint}</span><b>{c.label}</b></button>)}
        </div>
      </div></div>}

      <Toasts toasts={toasts} dismiss={(id) => setToasts((ts) => ts.filter((t) => t.id !== id))} />
    </main>
  );
}

function blankAgent(): Agent {
  return { id: uid("ag"), name: "", role: "", goal: "", backstory: "", tools: ["Web Search"], model: "llama-3.3-70b", temperature: 0.5,
    photo: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=240&q=80", city: "Studio", badge: "CD-NEW" };
}
function blankTask(agentId: string): Task {
  return { id: uid("tk"), title: "", description: "", agentId, expected: "", deps: [] };
}
function Toasts({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: string) => void }) {
  return <div className="toasts">{toasts.map((t) => (
    <div className="toast" key={t.id}><p>{t.text}</p>
      {t.undo && <button onClick={() => { t.undo?.(); dismiss(t.id); }}>Undo</button>}
      <button onClick={() => dismiss(t.id)} aria-label="Dismiss">✕</button>
    </div>))}</div>;
}
