import type { ToolTraceEvent } from '../types/energy';

function preview(value: unknown): string {
  try {
    const text = JSON.stringify(value);
    return text.length > 220 ? `${text.slice(0, 217)}…` : text;
  } catch {
    return String(value);
  }
}

export function ToolTraceList({ events }: { events: ToolTraceEvent[] }) {
  if (!events.length) return null;

  return (
    <ol className="space-y-1.5 font-mono text-[11px] leading-relaxed text-ink-700">
      {events.map((event, index) => {
        if (event.type === 'tool_call') {
          return (
            <li key={`${event.name}-${index}`}>
              <span className="font-semibold text-energy-blue">→ {event.name}</span>{' '}
              <span className="text-ink-500">{preview(event.arguments ?? {})}</span>
            </li>
          );
        }
        if (event.type === 'tool_result') {
          return (
            <li key={`${event.name}-out-${index}`}>
              <span className="font-semibold text-energy-green">← {event.name}</span>{' '}
              <span className="text-ink-500">{preview(event.result)}</span>
            </li>
          );
        }
        if (event.type === 'assistant') {
          return (
            <li key={`assistant-${index}`} className="font-sans text-xs text-ink-900">
              {event.text}
            </li>
          );
        }
        if (event.type === 'done') {
          return null;
        }
        return (
          <li key={`${event.type}-${index}`} className="italic text-ink-500">
            {event.text ?? event.type}
          </li>
        );
      })}
    </ol>
  );
}
