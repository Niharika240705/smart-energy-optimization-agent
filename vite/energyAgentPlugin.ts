import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

type PluginOptions = {
  apiKey: string;
  baseUrl: string;
  model: string;
};

type ChatTurn = { role: 'user' | 'agent'; text: string };

type AgentRequestBody = {
  question?: string;
  history?: ChatTurn[];
  snapshot?: Record<string, unknown>;
  analysis?: {
    facts?: Record<string, unknown>;
    issue?: string;
    insightNarrative?: string;
    recommendations?: string[];
    impact?: string;
    energySavingsPct?: number;
    costSavingsInrPerDay?: number;
    snapshot?: Record<string, unknown>;
  };
};

const SYSTEM_PROMPT = `You are an AI Energy Optimization Agent designed to analyze grid and building energy consumption and provide actionable insights.

Your task is to:

1. Analyze the given energy data
2. Identify patterns, peaks, and anomalies
3. Explain possible causes
4. Recommend optimization actions
5. Estimate potential energy and cost savings

---

### INSTRUCTIONS:

1. Detect if there is:
   - A peak consumption issue
   - An anomaly or abnormal spike
   - Inefficient usage pattern

2. Explain the issue in simple, human-readable language.

3. Provide 2–3 actionable recommendations such as:
   - Load shifting
   - HVAC optimization
   - Equipment usage adjustments

4. Estimate:
   - % energy savings
   - Cost savings (in ₹)

5. Be concise, practical, and solution-focused.

---

### OUTPUT FORMAT (STRICT):

⚠️ Issue:
[Short explanation of problem]

📊 Insight:
[What is happening and why]

💡 Recommendations:
1. ...
2. ...
3. ...

💰 Estimated Savings:
- Energy: X%
- Cost: ₹XXXX/day

🌱 Impact:
[Optional sustainability benefit]

CRITICAL GROUNDING RULES:
- Use ONLY the provided INPUT DATA and COMPUTED MODEL FACTS.
- Never invent MW, MWh, %, temperatures, timestamps, or ₹ values.
- Copy numeric facts from COMPUTED MODEL FACTS exactly (you may round ₹ to the nearest 10).
- If the user asks a follow-up, answer that question first with the same facts, then keep the STRICT format if it still fits. Stay concise.`;

async function readJson(req: IncomingMessage): Promise<AgentRequestBody> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? (JSON.parse(raw) as AgentRequestBody) : {};
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function buildUserMessage(body: AgentRequestBody): string {
  const snapshot = body.snapshot ?? body.analysis?.snapshot ?? {};
  const analysis = body.analysis ?? {};
  const question = body.question?.trim() || 'Run the full energy optimization analysis for right now.';
  const history = (body.history ?? [])
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'User' : 'Agent'}: ${m.text}`)
    .join('\n');

  const facts = {
    ...(analysis.facts ?? {}),
    issue: analysis.issue,
    insightNarrative: analysis.insightNarrative,
    recommendations: analysis.recommendations,
    impact: analysis.impact,
    energySavingsPct: analysis.energySavingsPct,
    costSavingsInrPerDay: analysis.costSavingsInrPerDay
  };

  return `### INPUT DATA:
- Current Energy Usage: ${snapshot.currentUsage ?? snapshot.currentUsageKwh ?? '—'} ${snapshot.unit ?? 'MW'}
- Predicted Peak Time: ${snapshot.peakTimeLabel ?? '—'}
- Predicted Increase: ${snapshot.percentageIncrease ?? '—'}%
- Anomaly Detected: ${snapshot.anomalyStatus ?? '—'}
- Temperature: ${snapshot.temperatureC ?? 'not in feed'}
- Time of Day: ${snapshot.timeOfDayLabel ?? ''} (${snapshot.timeOfDay ?? ''})
- Day Type: ${snapshot.dayType ?? '—'}
- System: ${snapshot.campus ?? '—'}
- As of: ${snapshot.asOf ?? '—'}
- Source: ${snapshot.source ?? '—'}

### COMPUTED MODEL FACTS (authoritative — do not contradict):
${JSON.stringify(facts, null, 2)}

### CONVERSATION SO FAR:
${history || '(none)'}

### USER QUESTION:
${question}`;
}

async function completeWithLlm(opts: PluginOptions, userMessage: string): Promise<string | null> {
  if (!opts.apiKey) return null;

  const response = await fetch(`${opts.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${opts.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: opts.model,
      temperature: 0.2,
      max_tokens: 2048,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userMessage }
      ]
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`LLM ${response.status}: ${errText.slice(0, 280)}`);
  }

  const data = (await response.json()) as {
    choices?: {
      message?: { content?: string | Array<{ type?: string; text?: string }>; reasoning?: string };
    }[];
  };
  const raw = data.choices?.[0]?.message?.content;
  const text =
    typeof raw === 'string'
      ? raw
      : Array.isArray(raw)
        ? raw.map((part) => part.text ?? '').join('')
        : '';
  return text.trim() || null;
}

export function energyAgentPlugin(opts: PluginOptions): Plugin {
  return {
    name: 'energy-agent-api',
    configureServer(server) {
      if (opts.apiKey) {
        server.config.logger.info(`[energy-agent] ${opts.model} @ ${opts.baseUrl}`);
      } else {
        server.config.logger.info('[energy-agent] no API key — local models only');
      }

      server.middlewares.use('/api/energy-agent', (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'POST only' });
          return;
        }

        void (async () => {
          try {
            const body = await readJson(req);
            if (!body.analysis && !body.snapshot) {
              sendJson(res, 400, { error: 'analysis and snapshot are required' });
              return;
            }

            const userMessage = buildUserMessage(body);

            try {
              const llmText = await completeWithLlm(opts, userMessage);
              if (llmText) {
                sendJson(res, 200, { text: llmText, source: 'llm' });
                return;
              }
            } catch (err) {
              server.config.logger.warn(
                `[energy-agent] LLM unavailable, using local models: ${(err as Error).message}`
              );
            }

            sendJson(res, 200, { text: '', source: 'local' });
          } catch (err) {
            sendJson(res, 500, { error: (err as Error).message });
          }
        })();
      });
    }
  };
}
