"""CrewDeck API — FastAPI service mirroring the studio's crew model.

Original code written for CrewDeck. The agents/tasks/crew structure follows
the widely-used CrewAI pattern (CrewAI is MIT-licensed); no CrewAI source is
copied. When crewai + langchain are installed and a provider key is set, the
/run endpoint executes a real crew; otherwise it returns a deterministic
demo filing so the service works with zero paid keys.

Run:  uvicorn main:app --reload --port 8000
"""
from __future__ import annotations

import os
import re
import time
from typing import Optional

from fastapi import FastAPI
from pydantic import BaseModel, Field

app = FastAPI(title="CrewDeck API", version="1.0.0")


# ---------------------------------------------------------------- models
class AgentIn(BaseModel):
    name: str
    role: str
    goal: str
    backstory: str = ""
    tools: list[str] = Field(default_factory=lambda: ["Web Search"])
    model: str = "llama-3.3-70b"
    temperature: float = 0.5


class TaskIn(BaseModel):
    title: str
    description: str
    agent: str  # agent name
    expected_output: str = "A filed section ready for the deliverable."
    depends_on: list[str] = Field(default_factory=list)  # task titles


class RunIn(BaseModel):
    brief: str
    agents: list[AgentIn]
    tasks: list[TaskIn]
    provider: Optional[str] = None  # groq | gemini | openai | anthropic
    api_key: Optional[str] = None


SEED_AGENTS = [
    AgentIn(name="Sana Qureshi", role="Market Researcher",
            goal="Find what buyers actually pay for.",
            backstory="Pricing interviews at a Saddar wholesale market, Karachi.",
            tools=["Web Search", "File Read"], temperature=0.4),
    AgentIn(name="Tomas Lindqvist", role="Fact-Checker",
            goal="Kill every number that cannot survive a second source.",
            backstory="Former newspaper corrections editor, Gothenburg.",
            tools=["Web Search", "Calculator"], temperature=0.1),
    AgentIn(name="Priya Raghavan", role="Copywriter",
            goal="Sentences a tired human finishes reading.",
            backstory="Radio jingles in Malayalam and English, Kochi.",
            tools=["File Read"], model="gemini-2.0-flash", temperature=0.8),
    AgentIn(name="Diego Fuentes", role="Data Analyst",
            goal="Boring, correct, unarguable arithmetic.",
            backstory="Port logistics modelling, Valparaiso.",
            tools=["Calculator", "File Read"], model="llama-3.1-8b", temperature=0.2),
    AgentIn(name="Amara Okafor", role="Strategy Lead",
            goal="Decide what we are NOT doing, then defend it.",
            backstory="Go-to-market through currency swings, Lagos.",
            tools=["Web Search", "Calculator"], model="claude-sonnet", temperature=0.5),
]


# ---------------------------------------------------------------- tools
def calculator_tool(expression: str) -> str:
    """LangChain-style tool: safe arithmetic only."""
    if not re.fullmatch(r"[0-9\.\+\-\*/\(\)\s%]+", expression or ""):
        return "calculator: refused non-arithmetic input"
    try:
        return f"calculator: {expression} = {eval(expression, {'__builtins__': {}}, {})}"  # noqa: S307 - charset-restricted
    except Exception as exc:  # pragma: no cover
        return f"calculator error: {exc}"


def build_langchain_tools(names: list[str]):
    """Return LangChain tools when langchain is installed, else plain callables."""
    try:
        from langchain_core.tools import tool

        @tool
        def calculator(expression: str) -> str:
            """Evaluate a basic arithmetic expression, e.g. '1240*0.18'."""
            return calculator_tool(expression)

        @tool
        def web_search(query: str) -> str:
            """Placeholder search hook — wire a free provider (e.g. DuckDuckGo) here."""
            return f"web_search stub for: {query}"

        @tool
        def file_read(path: str) -> str:
            """Read a UTF-8 text file from the workspace."""
            with open(path, encoding="utf-8") as fh:
                return fh.read()[:8000]

        registry = {"Calculator": calculator, "Web Search": web_search, "File Read": file_read}
        return [registry[n] for n in names if n in registry]
    except ImportError:
        return []


def topo_sort(tasks: list[TaskIn]) -> list[TaskIn]:
    by_title = {t.title: t for t in tasks}
    out: list[TaskIn] = []
    seen: set[str] = set()

    def visit(task: TaskIn, stack: set[str]) -> None:
        if task.title in seen or task.title in stack:
            return
        stack.add(task.title)
        for dep in task.depends_on:
            if dep in by_title:
                visit(by_title[dep], stack)
        seen.add(task.title)
        out.append(task)

    for t in tasks:
        visit(t, set())
    return out


def demo_step(agent: AgentIn, task: TaskIn, brief: str) -> str:
    return (f"{agent.name} ({agent.role}) filed “{task.title}” against the brief "
            f"“{brief}”. Goal kept in view: {agent.goal} Expected output met: "
            f"{task.expected_output}")


def run_real_crew(payload: RunIn) -> Optional[dict]:
    """Execute with CrewAI when installed + key present; None => demo mode."""
    key = payload.api_key or os.getenv("GROQ_API_KEY") or os.getenv("OPENAI_API_KEY")
    if not key:
        return None
    try:
        from crewai import Agent, Crew, Process, Task
    except ImportError:
        return None

    agents = {
        a.name: Agent(role=a.role, goal=a.goal, backstory=a.backstory or a.goal,
                      tools=build_langchain_tools(a.tools), verbose=False)
        for a in payload.agents
    }
    tasks = [
        Task(description=f"Brief: {payload.brief}\n{t.description}",
             expected_output=t.expected_output,
             agent=agents.get(t.agent) or next(iter(agents.values())))
        for t in topo_sort(payload.tasks)
    ]
    result = Crew(agents=list(agents.values()), tasks=tasks,
                  process=Process.sequential).kickoff()
    return {"mode": "crewai", "deliverable": str(result)}


# ---------------------------------------------------------------- routes
@app.get("/health")
def health() -> dict:
    return {"ok": True, "service": "crewdeck-api",
            "crewai_installed": _installed("crewai"),
            "langchain_installed": _installed("langchain_core")}


def _installed(module: str) -> bool:
    try:
        __import__(module)
        return True
    except ImportError:
        return False


@app.get("/agents")
def agents() -> dict:
    return {"count": len(SEED_AGENTS), "agents": [a.model_dump() for a in SEED_AGENTS]}


@app.post("/run")
def run(payload: RunIn) -> dict:
    started = time.time()
    real = run_real_crew(payload)
    if real:
        return {**real, "duration_ms": int((time.time() - started) * 1000)}
    by_name = {a.name: a for a in payload.agents}
    steps = []
    for task in topo_sort(payload.tasks):
        agent = by_name.get(task.agent) or payload.agents[0]
        tool = agent.tools[0] if agent.tools else "Web Search"
        detail = calculator_tool("1240*0.18") if tool == "Calculator" else f"{tool} (demo)"
        steps.append({"task": task.title, "agent": agent.name, "role": agent.role,
                      "output": demo_step(agent, task, payload.brief),
                      "tool": tool, "tool_detail": detail, "mode": "demo"})
    deliverable = f"# {payload.brief}\n\n" + "\n\n".join(
        f"## {s['task']} — {s['agent']}\n\n{s['output']}" for s in steps)
    return {"mode": "demo", "steps": steps, "deliverable": deliverable,
            "duration_ms": int((time.time() - started) * 1000)}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000)
