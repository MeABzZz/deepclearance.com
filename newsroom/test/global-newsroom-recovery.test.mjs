import test from "node:test";
import assert from "node:assert/strict";
import { fillerReason } from "../pipeline/quality.mjs";
import { scoreStakes } from "../pipeline/editorial.mjs";
import { rankLeads } from "../pipeline/priority.mjs";
import { repairDraftFromEvidence, repairableDraftReasons, SYSTEM_PROMPT } from "../pipeline/draft.mjs";

test("seasonal fisheries closure is rejected before spending a drafting slot", () => {
  assert.match(fillerReason({ title: "Agency Closes Pacific Cod Fishing to Prevent Overfishing",
    summary: "Directed fishing for Pacific cod is prohibited", url: "https://example.com/fishing" }), /routine seasonal fisheries/);
});

test("a major geopolitical event without a number passes when a named institutional actor and action are present", () => {
  const e = scoreStakes({ title: "European Commission announces ceasefire agreement", summary: "The agreement was announced." });
  assert.equal(e.pass, true);
  assert.ok(e.signals.includes("major_event(+3)"));
});

test("global major event gets priority over routine numeric item", () => {
  const a = { id: 1, title: "Bank reports $5 million profit", source_id: "a", kind: "feed" };
  const b = { id: 2, title: "State of emergency declared", source_id: "b", kind: "feed" };
  assert.deepEqual(rankLeads([a,b]).map(x => x.id), [2,1]);
});

test("repair is limited to mechanical problems, never a substantive source gate", () => {
  assert.equal(repairableDraftReasons(["X copy is over 280 weighted characters with the link."]), true);
  assert.equal(repairableDraftReasons(["Missing summary.", "Missing article text."]), true);
  assert.equal(repairableDraftReasons(["Missing title.", "Low substance: no concrete finding."]), true);
  assert.equal(repairableDraftReasons(["Claim 1 has no fetched primary source."]), false);
  assert.equal(repairableDraftReasons(["Editorial gate: off_beat_low_value.", "Missing summary."]), false);
  assert.equal(repairableDraftReasons(["Low substance: no concrete finding."]), false);
});

test("repair uses same source, asks for full JSON, and preserves original report attribution", async () => {
  let calls = 0;
  const env = { LLM_PROVIDER: "workers-ai", LLM_MODEL: "mock", AI: { async run(model, body) {
    calls++;
    assert.equal(body.messages[0].content, SYSTEM_PROMPT);
    const prompt = body.messages[1].content;
    assert.match(prompt, /SOURCE URL: https:\/\/example.com\/report/);
    assert.match(prompt, /Original report: name the cited outlet/);
    assert.match(prompt, /verbatim quotes/);
    assert.match(prompt, /Missing summary/);
    return { response: { skip: true, skipReason: "test" } };
  } } };
  const repaired = await repairDraftFromEvidence(env, { title: "A result", kind: "x", summary: "[original_report:Example]" },
    [{ finalUrl: "https://example.com/report", text: "The source evidence only." }], {}, ["Missing summary."]);
  assert.equal(calls, 1);
  assert.equal(repaired.skip, true);
});
