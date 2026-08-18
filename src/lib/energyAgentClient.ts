import { analyzeEnergy, answerWithLocalModels } from './energyModels';
import { runPythonAgent } from './energyApi';
import type { AgentApiResult, AgentSource, ChatMessage, EnergyAnalysis, ToolTraceEvent } from '../types/energy';

type AgentResponse = {
  text: string;
  source: AgentSource;
  sourceNote?: string | null;
  toolTrace?: AgentApiResult['toolTrace'];
  actions?: AgentApiResult['actions'];
};

export async function runEnergyAgent(params: {
  question: string;
  history: ChatMessage[];
  analysis: EnergyAnalysis;
  asOf?: string;
  onEvent?: (event: ToolTraceEvent) => void;
}): Promise<AgentResponse> {
  try {
    const python = await runPythonAgent(
      params.question,
      params.asOf ?? params.analysis.snapshot.asOf,
      params.onEvent
    );
    if (python.summary.trim()) {
      return {
        text: python.summary,
        source: python.source,
        sourceNote: python.sourceNote ?? (python.source === 'llm' ? 'Groq tool calls' : null),
        toolTrace: python.toolTrace,
        actions: python.actions
      };
    }
  } catch {
    // Python API offline — try the Vite mock, then local facts.
  }

  try {
    const res = await fetch('/api/energy-agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: params.question,
        history: params.history.map(({ role, text }) => ({ role, text })),
        snapshot: params.analysis.snapshot,
        analysis: params.analysis
      })
    });

    if (!res.ok) {
      throw new Error(`Agent HTTP ${res.status}`);
    }

    const data = (await res.json()) as { text?: string; source?: AgentSource; sourceNote?: string | null };
    if (data.text?.trim()) {
      return {
        text: data.text.trim(),
        source: data.source ?? 'llm',
        sourceNote: data.sourceNote ?? (data.source === 'llm' ? 'Groq tool calls' : null)
      };
    }
  } catch {
    // Dev server without a key, or preview without the plugin — local models still run.
  }

  return {
    text: answerWithLocalModels(params.question, params.analysis),
    source: 'local'
  };
}

export { analyzeEnergy };
