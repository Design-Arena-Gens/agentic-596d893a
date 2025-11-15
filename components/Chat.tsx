"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Message = {
  role: "user" | "assistant" | "tool";
  content: string;
  name?: string;
};

export default function Chat() {
  const [apiKey, setApiKey] = useState("");
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [messages, setMessages] = useState<Message[]>([{
    role: "assistant",
    content: "Hi! I am your personal AI agent. Ask me to browse a url, calculate, check system info, or plan tasks.",
  }]);

  useEffect(() => {
    const saved = localStorage.getItem("openai_key");
    if (saved) setApiKey(saved);
  }, []);

  const canSend = useMemo(() => apiKey.trim().startsWith("sk-") && input.trim().length > 0, [apiKey, input]);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  function saveKey(value: string) {
    setApiKey(value);
    localStorage.setItem("openai_key", value);
  }

  async function send() {
    if (!canSend) return;
    const nextMessages = [...messages, { role: "user" as const, content: input }];
    setMessages(nextMessages);
    setInput("");
    setIsLoading(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-openai-key": apiKey,
        },
        body: JSON.stringify({ messages: nextMessages }),
      });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      const merged: Message[] = [...nextMessages];
      for (const item of data.events as Message[]) {
        merged.push(item);
      }
      setMessages(merged);
    } catch (err: any) {
      setMessages(m => [...m, { role: "assistant", content: `Error: ${err?.message ?? "failed"}` }]);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div>
      <div className="keybar">
        <input className="input keyinput" placeholder="OpenAI API Key (starts with sk-)" value={apiKey} onChange={e => saveKey(e.target.value)} />
        <button className="button" onClick={() => saveKey("")}>Clear</button>
      </div>
      <div className="messages">
        {messages.map((m, idx) => (
          <div key={idx} className={`message ${m.role}`}> {m.role === "tool" && m.name ? (<strong>{m.name}: </strong>) : null}{m.content}</div>
        ))}
        <div ref={endRef} />
      </div>
      <div style={{ height: 12 }} />
      <div className="row">
        <input className="input" value={input} onChange={e => setInput(e.target.value)} placeholder="Ask me to do something? (e.g., Fetch https://example.com and summarize)" onKeyDown={(e) => { if (e.key === "Enter") send(); }} />
        <button className="button" disabled={!canSend || isLoading} onClick={send}>{isLoading ? "Thinking?" : "Send"}</button>
      </div>
      <p className="small">Tools: web_get(url), calculate(expression), system_info(), datetime_now(timezone?)</p>
    </div>
  );
}
