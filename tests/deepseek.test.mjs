import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { probeCodex, smokePrompt } from "../scripts/deepseek.mjs";

test("the pinned Codex SDK uses the DeepSeek provider through Responses", { timeout: 45_000 }, async () => {
  const calls = [];
  const message = {
    id: "msg_local_fixture",
    type: "message",
    role: "assistant",
    status: "completed",
    content: [{ type: "output_text", text: "GBD_OK", annotations: [] }],
  };
  const server = createServer(async (req, res) => {
    try {
      if (req.method !== "POST" || req.url !== "/responses") {
        res.writeHead(404).end();
        return;
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      calls.push({ authorization: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString()) });
      res.writeHead(200, { "content-type": "text/event-stream" });
      const push = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      push("response.created", { response: { id: "resp_fixture", output: [] } });
      push("response.output_item.added", {
        output_index: 0,
        item: { ...message, status: "in_progress", content: [] },
      });
      push("response.output_text.delta", { output_index: 0, content_index: 0, item_id: message.id, delta: "GBD_OK" });
      push("response.output_item.done", { output_index: 0, item: message });
      push("response.completed", { response: {
        id: "resp_fixture", status: "completed", output: [message],
        usage: { input_tokens: 10, output_tokens: 3, total_tokens: 13 },
      } });
      res.end();
    } catch {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    const reply = await probeCodex({
      apiKey: "fixture-not-a-credential",
      endpoint: `http://127.0.0.1:${server.address().port}`,
      signal: AbortSignal.timeout(35_000),
    });
    assert.equal(reply, "GBD_OK");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].authorization, "Bearer fixture-not-a-credential");
    assert.equal(calls[0].body.model, "deepseek-flash");
    assert.equal(calls[0].body.stream, true);
    assert.ok(JSON.stringify(calls[0].body.input).includes(smokePrompt));
    assert.doesNotMatch(JSON.stringify(calls[0].body.tools), /"name":"(?:shell|shell_command|exec_command|apply_patch|web_search)"/);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
