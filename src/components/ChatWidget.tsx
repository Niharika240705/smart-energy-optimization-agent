import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MessageSquareIcon, SendIcon, SparklesIcon, XIcon } from 'lucide-react';
import { chatSuggestions } from '../data/energy';
import { useEnergy } from '../context/useEnergy';
import { ToolTraceList } from './ToolTraceList';
import type { ChatMessage } from '../types/energy';

type ChatWidgetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const initialMessages: ChatMessage[] = [
  {
    id: 'm0',
    role: 'agent',
    source: 'local',
    text: "I call forecast(), detect_anomaly(), and recommend() on the PJM hourly feed (replay of 2018-01-01 14:00). Ask about tonight's peak, anomalies, or ₹ savings."
  }
];

export function ChatWidget({ open, onOpenChange }: ChatWidgetProps) {
  const { runAgent, agentRun } = useEnergy();
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, thinking, open]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onOpenChange(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onOpenChange]);

  async function send(text: string) {
    const value = text.trim();
    if (!value || thinking) return;

    const userMessage: ChatMessage = { id: `u${Date.now()}`, role: 'user', text: value };
    const history = [...messages, userMessage];
    setMessages(history);
    setDraft('');
    setThinking(true);

    try {
      const reply = await runAgent(
        value,
        history.filter((m) => m.id !== 'm0')
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `a${Date.now()}`,
          role: 'agent',
          text: reply.summary,
          source: reply.source,
          toolTrace: reply.toolTrace
        }
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a${Date.now()}`,
          role: 'agent',
          source: 'local',
          text: 'The energy agent could not complete that request. Check the feed and try again.'
        }
      ]);
    } finally {
      setThinking(false);
    }
  }

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            key="panel"
            role="dialog"
            aria-label="AI energy assistant"
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            className="fixed bottom-4 right-4 z-50 flex h-[min(560px,80vh)] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-ink-900/20 sm:bottom-6 sm:right-6">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#06213f] px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                <SparklesIcon className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                <p className="text-sm font-semibold">AI Assistant</p>
              </div>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="Close assistant"
                className="rounded-md p-1 transition-colors duration-150 ease-out-expo hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">
                <XIcon className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-slate-50 px-4 py-4">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                  <div
                    className={`max-w-[85%] rounded-lg px-3 py-2 ${
                      m.role === 'user'
                        ? 'bg-energy-blue text-white'
                        : 'border border-slate-200 bg-white text-ink-700'
                    }`}>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{m.text}</p>
                    {m.role === 'agent' && m.toolTrace && m.toolTrace.length > 0 && (
                      <div className="mt-2 border-t border-slate-100 pt-2">
                        <ToolTraceList events={m.toolTrace.filter((e) => e.type !== 'assistant')} />
                      </div>
                    )}
                    {m.role === 'agent' && m.source && m.id !== 'm0' && (
                      <p className="mt-2 text-[10px] font-medium uppercase tracking-wide text-ink-500">
                        {m.sourceNote ?? (m.source === 'llm' ? 'Groq tool calls' : 'Local energy models')}
                      </p>
                    )}
                  </div>
                </div>
              ))}
              {thinking && (
                <div className="flex justify-start">
                  <div className="max-w-[85%] rounded-lg border border-slate-200 bg-white px-3 py-2">
                    {agentRun.toolTrace.length > 0 ? (
                      <ToolTraceList events={agentRun.toolTrace} />
                    ) : (
                      <p className="text-sm text-ink-500">Running energy models…</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 bg-white px-4 py-3">
              <div className="flex flex-wrap gap-2 pb-3">
                {chatSuggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void send(s)}
                    className="rounded-full border border-slate-200 px-3 py-1 text-xs font-medium text-ink-700 transition-colors duration-150 ease-out-expo hover:border-energy-blue hover:text-energy-blue focus:outline-none focus-visible:ring-2 focus-visible:ring-energy-blue">
                    {s}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(draft);
                }}
                className="flex items-center gap-2">
                <label htmlFor="chat-input" className="sr-only">
                  Ask about energy usage
                </label>
                <input
                  id="chat-input"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Ask about energy usage..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm text-ink-900 placeholder:text-ink-300 focus:border-energy-blue focus:outline-none focus:ring-1 focus:ring-energy-blue"
                />
                <button
                  type="submit"
                  aria-label="Send message"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-energy-blue text-white transition-colors duration-150 ease-out-expo hover:bg-[#1559c9] focus:outline-none focus-visible:ring-2 focus-visible:ring-energy-blue focus-visible:ring-offset-2 disabled:opacity-50"
                  disabled={!draft.trim() || thinking}>
                  <SendIcon className="h-4 w-4" aria-hidden="true" />
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {!open && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-full bg-[#06213f] px-5 py-3 text-sm font-semibold text-white shadow-xl shadow-ink-900/25 transition-transform duration-150 ease-out-expo hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-energy-blue focus-visible:ring-offset-2 sm:bottom-6 sm:right-6">
          <MessageSquareIcon className="h-4 w-4" aria-hidden="true" />
          Ask AI
        </button>
      )}
    </>
  );
}
