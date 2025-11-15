import { NextRequest } from "next/server";
import OpenAI from "openai";
import { Parser } from "expr-eval";
import * as cheerio from "cheerio";

export const runtime = "nodejs"; // Node runtime for outbound fetch

// Tool definitions for the model
const tools = [
  {
    type: "function" as const,
    function: {
      name: "web_get",
      description: "Fetch a web page by URL and return extracted text content.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "The absolute URL to fetch" },
        },
        required: ["url"],
      },
      strict: true,
    },
  },
  {
    type: "function" as const,
    function: {
      name: "calculate",
      description: "Safely evaluate a mathematical expression and return the result.",
      parameters: {
        type: "object",
        properties: {
          expression: { type: "string", description: "Mathematical expression, e.g., (2+3)*5" },
        },
        required: ["expression"],
      },
      strict: true,
    },
  },
  {
    type: "function" as const,
    function: {
      name: "system_info",
      description: "Return basic server runtime info (platform, node version, memory).",
      parameters: { type: "object", properties: {} },
      strict: true,
    },
  },
  {
    type: "function" as const,
    function: {
      name: "datetime_now",
      description: "Get the current date and time, optionally in a given IANA timezone.",
      parameters: {
        type: "object",
        properties: {
          timezone: { type: "string", description: "Optional IANA timezone like 'UTC' or 'America/New_York'" },
        },
      },
      strict: true,
    },
  },
];

async function callTool(name: string, args: any): Promise<{ name: string; content: string }> {
  if (name === "web_get") {
    const url = String(args?.url ?? "");
    if (!/^https?:\/\//i.test(url)) throw new Error("Invalid URL");
    const res = await fetch(url, { headers: { "User-Agent": "AgenticAssistant/1.0" } });
    const html = await res.text();
    const $ = cheerio.load(html);
    $("script, style, noscript").remove();
    const text = $("body").text().replace(/\s+/g, " ").trim();
    return { name: "web_get", content: text.slice(0, 6000) };
  }
  if (name === "calculate") {
    const expression = String(args?.expression ?? "");
    const result = new Parser().evaluate(expression);
    return { name: "calculate", content: String(result) };
  }
  if (name === "system_info") {
    const mem = process.memoryUsage();
    const info = {
      platform: process.platform,
      node: process.version,
      memoryMB: Math.round(mem.rss / 1024 / 1024),
      pid: process.pid,
    };
    return { name: "system_info", content: JSON.stringify(info) };
  }
  if (name === "datetime_now") {
    const tz = args?.timezone ? String(args.timezone) : undefined;
    const fmt = new Intl.DateTimeFormat("en-US", {
      dateStyle: "full",
      timeStyle: "long",
      timeZone: tz,
    });
    return { name: "datetime_now", content: fmt.format(new Date()) };
  }
  throw new Error(`Unknown tool: ${name}`);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const messages = (body?.messages ?? []) as Array<{ role: string; content: string }>;
    const apiKey = req.headers.get("x-openai-key") ?? process.env.OPENAI_API_KEY;
    if (!apiKey) return new Response("Missing OpenAI API key", { status: 400 });

    const client = new OpenAI({ apiKey });

    // Construct conversation for the model
    const system = {
      role: "system" as const,
      content:
        "You are a helpful, proactive personal AI agent. Use tools when helpful. Keep responses concise and task-focused.",
    };

    const chat = await client.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [system, ...messages] as any,
      tools,
      tool_choice: "auto",
      temperature: 0.2,
    });

    const events: Array<{ role: "tool" | "assistant"; content: string; name?: string }> = [];

    let choice = chat.choices[0];

    // Handle up to 3 tool-call rounds
    for (let i = 0; i < 3; i++) {
      const toolCalls = choice.message.tool_calls;
      if (!toolCalls || toolCalls.length === 0) break;

      for (const tc of toolCalls) {
        if (tc.type !== "function") continue;
        const args = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
        const result = await callTool(tc.function.name, args);
        events.push({ role: "tool", name: result.name, content: result.content });
      }

      const followup = await client.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          system,
          ...messages,
          { role: "assistant", content: choice.message.content ?? "", tool_calls: choice.message.tool_calls as any },
          ...events.map(e => ({ role: "tool" as const, content: e.content, name: e.name })),
        ] as any,
        tools,
        tool_choice: "auto",
        temperature: 0.2,
      });
      choice = followup.choices[0];
    }

    const finalContent = choice.message.content ?? "(no content)";
    events.push({ role: "assistant", content: finalContent });

    return Response.json({ events });
  } catch (err: any) {
    return new Response(`Agent error: ${err?.message ?? "unknown"}`, { status: 500 });
  }
}
