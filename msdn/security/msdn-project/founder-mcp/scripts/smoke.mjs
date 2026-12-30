import assert from "node:assert/strict";
import worker from "../src/index.js";

const env = {
  FOUNDER_API_BASE_URL: "https://founder.test",
  MEMBER_API_BASE_URL: "https://member.test"
};

async function call(body, headers = {}) {
  const request = new Request("https://mcp.test/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
  const response = await worker.fetch(request, env);
  return { response, data: response.status === 202 ? null : await response.json() };
}

const health = await worker.fetch(new Request("https://mcp.test/health"), env);
assert.equal(health.status, 200);
assert.equal((await health.json()).status, "ok");

const listed = await call({ jsonrpc: "2.0", id: 1, method: "tools/list" });
assert.equal(listed.data.result.tools.length, 5);
const names = listed.data.result.tools.map(tool => tool.name);
assert.ok(names.includes("msdn_list_public_courses"));
assert.ok(names.includes("msdn_list_public_tasks"));
assert.ok(names.includes("msdn_founder_overview"));

const originalFetch = globalThis.fetch;
try {
  const publicCalls = [];
  globalThis.fetch = async (url, init = {}) => {
    publicCalls.push({ url: String(url), init });
    if (String(url).includes("/courses")) {
      return Response.json({ data: [
        { id: "course-1", title: "Formation publique", description: "Description", category: "Formation", privateEmail: "must-not-leak" },
        { id: "course-2", title: "Autre formation", description: "Autre", internalNotes: "must-not-leak" }
      ] });
    }
    if (String(url).includes("/tasks")) {
      return Response.json({ data: [
        { id: "task-1", title: "Mission publique", description: "Mission", reward: 500, channel: "web", audience: "all", secret: "must-not-leak" }
      ] });
    }
    throw new Error("URL publique inattendue : " + url);
  };

  const courses = await call({
    jsonrpc: "2.0", id: 2, method: "tools/call",
    params: { name: "msdn_list_public_courses", arguments: { limit: 1, query: "publique" } }
  });
  const coursePayload = JSON.parse(courses.data.result.content[0].text);
  assert.equal(coursePayload.count, 1);
  assert.deepEqual(coursePayload.data[0], {
    id: "course-1", title: "Formation publique", description: "Description", category: "Formation"
  });
  assert.equal(publicCalls[0].init.headers.accept, "application/json");
  assert.equal(publicCalls[0].init.headers.Authorization, undefined);

  const tasks = await call({
    jsonrpc: "2.0", id: 3, method: "tools/call",
    params: { name: "msdn_list_public_tasks", arguments: { limit: 10 } }
  });
  const taskPayload = JSON.parse(tasks.data.result.content[0].text);
  assert.equal(taskPayload.data[0].reward, 500);
  assert.equal(taskPayload.data[0].secret, undefined);

  const invalidLimit = await call({
    jsonrpc: "2.0", id: 4, method: "tools/call",
    params: { name: "msdn_list_public_courses", arguments: { limit: 100 } }
  });
  assert.equal(invalidLimit.data.result.isError, true);
  assert.equal(invalidLimit.data.result._meta.httpStatus, 400);

  globalThis.fetch = async () => new Response("x".repeat(1024 * 1024 + 1), { status: 200 });
  const oversizedUpstream = await call({
    jsonrpc: "2.0", id: 40, method: "tools/call",
    params: { name: "msdn_list_public_courses", arguments: {} }
  });
  assert.equal(oversizedUpstream.data.result.isError, true);
  assert.equal(oversizedUpstream.data.result._meta.httpStatus, 502);

  const nonObjectArgs = await call({
    jsonrpc: "2.0", id: 41, method: "tools/call",
    params: { name: "msdn_list_public_courses", arguments: [] }
  });
  assert.equal(nonObjectArgs.data.error.code, -32602);

  const oversized = await worker.fetch(new Request("https://mcp.test/mcp", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "ping", padding: "x".repeat(66000) })
  }), env);
  assert.equal(oversized.status, 413);

  const invalidFounderArgs = await call({
    jsonrpc: "2.0", id: 98, method: "tools/call",
    params: { name: "msdn_founder_overview", arguments: { unexpected: true } }
  }, { authorization: "Bearer firebase-owner-token" });
  assert.equal(invalidFounderArgs.data.result.isError, true);
  assert.equal(invalidFounderArgs.data.result._meta.httpStatus, 400);

  let calledWithoutAuth = false;
  globalThis.fetch = async () => {
    calledWithoutAuth = true;
    throw new Error("L'appel Fondateur ne doit pas être tenté sans jeton.");
  };
  const noToken = await call({
    jsonrpc: "2.0", id: 5, method: "tools/call",
    params: { name: "msdn_founder_overview", arguments: {} }
  });
  assert.equal(noToken.data.result.isError, true);
  assert.equal(noToken.data.result._meta.httpStatus, 401);
  assert.equal(calledWithoutAuth, false);

  const founderCalls = [];
  globalThis.fetch = async (url, init = {}) => {
    founderCalls.push({ url: String(url), init });
    if (String(url).endsWith("/fn/mcp-auth")) return Response.json({ ok: true, role: "owner" });
    if (String(url).includes("/fn/msdn-operations?section=overview")) return Response.json({ ok: true, totals: { members: 10 } });
    throw new Error("URL Fondateur inattendue : " + url);
  };
  const owner = await call({
    jsonrpc: "2.0", id: 6, method: "tools/call",
    params: { name: "msdn_founder_overview", arguments: {} }
  }, { authorization: "Bearer firebase-owner-token" });
  assert.equal(owner.data.result.isError, false);
  assert.equal(founderCalls.length, 2);
  assert.ok(founderCalls.every(item => item.init.headers.Authorization === "Bearer firebase-owner-token"));

  globalThis.fetch = async () => Response.json({ ok: true, role: "member" });
  const nonOwner = await call({
    jsonrpc: "2.0", id: 7, method: "tools/call",
    params: { name: "msdn_founder_overview", arguments: {} }
  }, { authorization: "Bearer firebase-member-token" });
  assert.equal(nonOwner.data.result.isError, true);
  assert.equal(nonOwner.data.result._meta.httpStatus, 403);

  globalThis.fetch = async () => new Response("", { status: 302, headers: { location: "https://unexpected.example/" } });
  const authRedirect = await call({
    jsonrpc: "2.0", id: 70, method: "tools/call",
    params: { name: "msdn_founder_overview", arguments: {} }
  }, { authorization: "Bearer firebase-owner-token" });
  assert.equal(authRedirect.data.result.isError, true);
  assert.equal(authRedirect.data.result._meta.httpStatus, 502);
  assert.match(authRedirect.data.result.content[0].text, /Redirection inattendue/);

  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/fn/mcp-auth")) return Response.json({ ok: true, role: "owner" });
    return new Response("<html>not json</html>", { status: 200, headers: { "content-type": "text/html" } });
  };
  const malformedUpstream = await call({
    jsonrpc: "2.0", id: 71, method: "tools/call",
    params: { name: "msdn_founder_overview", arguments: {} }
  }, { authorization: "Bearer firebase-owner-token" });
  assert.equal(malformedUpstream.data.result.isError, true);
  assert.equal(malformedUpstream.data.result._meta.httpStatus, 502);
  assert.match(malformedUpstream.data.result.content[0].text, /JSON invalide/);
} finally {
  globalThis.fetch = originalFetch;
}

console.log("Founder MCP smoke tests passed: health, tools, public allowlist, validation, owner-only access.");
