import Chat from "@/components/Chat";

export default function Page() {
  return (
    <div className="container">
      <div className="card">
        <h1 className="h1">Your Personal AI Agent</h1>
        <p className="small">Provide your OpenAI API key to enable the agent. All tool calls run server-side. Keys are stored locally in your browser.</p>
        <Chat />
      </div>
    </div>
  );
}
