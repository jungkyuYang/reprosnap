import test from "node:test";
import assert from "node:assert/strict";

test("popup offers the next action for empty, recorded, restricted and failed captures", async (t) => {
  const scenarios = [
    [{ok:true, recordingAvailable:true, snapshot:{}}, "Return to page"],
    [{ok:true, recordingAvailable:true, snapshot:{clickTrail:[{action:"click"}]}}, "Copy bug report"],
    [{ok:true, recordingAvailable:false, snapshot:{}}, "Copy page details"],
    [{ok:false}, "Try again"]
  ];
  for (const [response,label] of scenarios) await t.test(label, async () => {
    const nodes = new Map();
    function getElementById(id) {
      if (!nodes.has(id)) nodes.set(id,{addEventListener(event,listener){this[event]=listener;},before(){}});
      return nodes.get(id);
    }
    globalThis.document = {getElementById};
    globalThis.chrome = {storage:{local:{get:async()=>({})}},runtime:{sendMessage:(_,reply)=>reply(response)}};
    try {
      await import("../src/popup/popup.js?case="+encodeURIComponent(label));
      assert.equal(getElementById("primaryBtn").textContent,label);
      assert.equal(getElementById("primaryBtn").disabled,false);
      if (label==="Copy bug report") assert.match(getElementById("counts").textContent,/1 step/);
      if (label==="Return to page") assert.equal(getElementById("copyAgentBtn").hidden,false);
    } finally {
      delete globalThis.document;
      delete globalThis.chrome;
    }
  });
});
