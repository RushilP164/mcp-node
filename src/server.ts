import "dotenv/config";
import express from "express";
import { z } from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const PORT = Number(process.env.PORT || 8787);
const MCP_COMMAND = process.env.MCP_COMMAND || "uvx";
const MCP_ARGS = (process.env.MCP_ARGS || "awslabs.lambda-tool-mcp-server@latest").split(" ");

const passEnvKeys = [
	"AWS_PROFILE",
	"AWS_REGION",
	"FUNCTION_PREFIX",
	"FUNCTION_LIST",
	"FUNCTION_TAG_KEY",
	"FUNCTION_TAG_VALUE",
	"FUNCTION_INPUT_SCHEMA_ARN_TAG_KEY",
] as const;

// --- connect to local AWS Lambda MCP server (stdio) ---
const transport = new StdioClientTransport({
	command: MCP_COMMAND,
	args: MCP_ARGS,
	env: Object.fromEntries(passEnvKeys.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k] as string])),
});

const client = new Client(
	{ name: "Node Exporter", version: "0.1.0" },
	{ capabilities: { tools: {} } } // we only need tools for this POC
);

async function connect() {
	await client.connect(transport);
	console.log("[mcp] connected to AWS Lambda MCP (stdio)");
}
connect().catch((err) => {
	console.error("[mcp] connect failed:", err);
	process.exit(1);
});

// --- minimal Express API that “exports” tools as-is ---
const app = express();
app.use(express.json({ limit: "1mb" }));

// health
app.get("/health", (_req, res) => res.json({ ok: true }));

// list tools (Lambda functions)
app.get("/tools", async (_req, res) => {
	try {
		const tools = await client.listTools();
		res.json({ tools });
	} catch (e: any) {
		console.error("listTools error:", e);
		res.status(500).json({ error: String(e?.message || e) });
	}
});

// invoke tool
const Body = z.object({
	tool: z.string().min(1),
	args: z.record(z.any()).default({}),
});
app.post("/call", async (req, res) => {
	const parsed = Body.safeParse(req.body);
	if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

	try {
		const out = await client.callTool(parsed.data.tool, parsed.data.args);
		res.json({ result: out });
	} catch (e: any) {
		console.error("callTool error:", e);
		res.status(500).json({ error: String(e?.message || e) });
	}
});

app.listen(PORT, () => {
	console.log(`[server] listening on http://127.0.0.1:${PORT}`);
	console.log(`[server] endpoints: GET /tools, POST /call`);
});
