import type { ChatMessage, EnergyAnalysis, EnergySnapshot } from '../types/energy';

export const ENERGY_AGENT_SYSTEM_PROMPT = `You are an AI Energy Optimization Agent designed to analyze grid and building energy consumption and provide actionable insights.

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

---

### EXAMPLE STYLE:

⚠️ Issue:
Energy spike detected at 3 PM

📊 Insight:
High temperature and peak occupancy are increasing HVAC load

💡 Recommendations:
1. Increase thermostat by 2°C
2. Shift heavy equipment usage to off-peak hours

💰 Estimated Savings:
- Energy: 12%
- Cost: ₹2,400/day

🌱 Impact:
Reduced carbon emissions and improved efficiency

CRITICAL GROUNDING RULES:
- Use ONLY the provided INPUT DATA and COMPUTED MODEL FACTS.
- Never invent MW, MWh, %, temperatures, timestamps, or ₹ values.
- Copy numeric facts from COMPUTED MODEL FACTS exactly (you may round ₹ to the nearest 10).
- If the user asks a follow-up, answer that question first with the same facts, then keep the STRICT format if it still fits. Stay concise.`;

export function fillEnergyAgentPrompt(snapshot: EnergySnapshot): string {
  const unit = snapshot.unit;
  const temp =
    snapshot.temperatureC == null ? 'not in feed' : `${snapshot.temperatureC}°C`;
  const feats = snapshot.features;
  return `### INPUT DATA:
- Current Energy Usage: ${snapshot.currentUsage} ${unit}
- Predicted Peak Time: ${snapshot.peakTimeLabel}
- Predicted Increase: ${snapshot.percentageIncrease}%
- Anomaly Detected: ${snapshot.anomalyStatus}
- Temperature: ${temp}
- Time of Day: ${snapshot.timeOfDayLabel} (${snapshot.timeOfDay})
- Day Type: ${snapshot.dayType}${snapshot.isHoliday ? ' (US federal holiday)' : ''}
- Hour / lags: hour=${feats?.hour ?? 'n/a'}, lag_1=${feats?.lag1 ?? 'n/a'}, lag_24=${feats?.lag24 ?? 'n/a'}, lag_168=${feats?.lag168 ?? 'n/a'}
- System: ${snapshot.campus}
- As of: ${snapshot.asOf}
- Source: ${snapshot.source}`;
}

export function buildAgentUserMessage(params: {
  snapshot: EnergySnapshot;
  analysis: EnergyAnalysis;
  question: string;
  history: ChatMessage[];
}): string {
  const historyBlock =
    params.history.length > 0
      ? params.history
          .slice(-8)
          .map((m) => `${m.role === 'user' ? 'User' : 'Agent'}: ${m.text}`)
          .join('\n')
      : '(none)';

  const modelFacts = {
    ...params.analysis.facts,
    issue: params.analysis.issue,
    insightNarrative: params.analysis.insightNarrative,
    recommendations: params.analysis.recommendations,
    impact: params.analysis.impact,
    energySavingsPct: params.analysis.energySavingsPct,
    costSavingsInrPerDay: params.analysis.costSavingsInrPerDay
  };

  return `${fillEnergyAgentPrompt(params.snapshot)}

### COMPUTED MODEL FACTS (authoritative — do not contradict):
${JSON.stringify(modelFacts, null, 2)}

### CONVERSATION SO FAR:
${historyBlock}

### USER QUESTION:
${params.question.trim() || 'Run the full energy optimization analysis for right now.'}`;
}
