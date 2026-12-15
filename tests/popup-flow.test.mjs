import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {generateAgentMarkdown} from "../src/core/bundle-generator.js";

const rootDir = path.resolve(import.meta.dirname, "..");
const popupHtml = fs.readFileSync(path.join(rootDir, "src/popup/popup.html"), "utf8");
const realPopupIds = new Set([...popupHtml.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]));

test("popup offers the next action for empty, recorded, restricted and failed captures", async (t) => {
  const scenarios = [
    [{ok:true, recordingAvailable:true, snapshot:{}}, "Return to page"],
    [{ok:true, recordingAvailable:true, tabId:4,documentId:"current",snapshot:{capturedAt:"2026-12-08T00:00:00Z",clickTrail:[{action:"click"}]}}, "Copy bug report"],
    [{ok:true, recordingAvailable:false, snapshot:{}}, "Copy page details"],
    [{ok:false}, "Try again"]
  ];
  for (const [response,label] of scenarios) await t.test(label, async () => {
    const nodes = new Map();
    function getElementById(id) {
      assert.ok(realPopupIds.has(id), `popup.js queried #${id} which does not exist in src/popup/popup.html`);
      if (!nodes.has(id)) nodes.set(id,{
        value:"",hidden:true,dataset:{},addEventListener(event,listener){this[event]=listener;},
        before(){},after(){},focus(){},select(){this.selected=true;}
      });
      return nodes.get(id);
    }
    globalThis.document = {getElementById};
    getElementById("feedbackLink").href="https://github.com/jungkyuYang/reprosnap/issues/new";
    globalThis.chrome = {storage:{local:{get:async()=>({})}},runtime:{getManifest:()=>({version:"0.0.1"}),sendMessage:(_,reply)=>reply(response)}};
    try {
      await import("../src/popup/popup.js?case="+encodeURIComponent(label));
      const feedback=new URL(getElementById("feedbackLink").href);
      assert.equal(feedback.origin+feedback.pathname,"https://github.com/jungkyuYang/reprosnap/issues/new");
      assert.equal(feedback.searchParams.get("title"),"[Product feedback] ");
      assert.equal(feedback.searchParams.get("body"),"What were you trying to do with ReproSnap?\n\nWhat worked well or got in the way?\n\nReproSnap 0.0.1");
      assert.equal(getElementById("primaryBtn").textContent,label);
      assert.equal(getElementById("primaryBtn").disabled,false);
      if (label==="Copy bug report") {
        assert.equal(getElementById("counts").textContent,"1 step");
        assert.equal(getElementById("copyPwBtn").hidden,false);
        getElementById("note").value="Contact dev@example.com";
        await getElementById("primaryBtn").click();
        assert.equal(getElementById("manualCopy").hidden,false);
        assert.equal(getElementById("reportText").selected,true);
        assert.equal(getElementById("reportText").value,generateAgentMarkdown(response.snapshot,getElementById("note").value));
        getElementById("note").value="Updated note";
        getElementById("note").input();
        assert.match(getElementById("reportText").value,/Updated note/);
        let request;
        chrome.runtime.sendMessage=async msg=>{request=msg;return {ok:false};};
        await getElementById("newReportBtn").click();
        assert.deepEqual(request,{type:"REPROSNAP_NEW_REPORT",tabId:4,documentId:"current"});
        assert.equal(getElementById("newReportBtn").disabled,false);
        assert.match(getElementById("status").textContent,/current report is still here/);
      }
      if (label==="Return to page") assert.equal(getElementById("copyAgentBtn").hidden,false);
    } finally {
      delete globalThis.document;
      delete globalThis.chrome;
    }
  });
});

test("landing/ and docs/ published pages stay byte-for-byte synchronized without drift", () => {
  for (const name of ["index.html", "privacy.html"]) {
    const landing = fs.readFileSync(path.join(rootDir, "landing", name), "utf8").replace(/\r\n/g, "\n");
    const docs = fs.readFileSync(path.join(rootDir, "docs", name), "utf8").replace(/\r\n/g, "\n");
    assert.equal(landing, docs, `landing/${name} and docs/${name} have drifted`);
  }
});
