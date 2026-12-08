import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {installMainWorldHook} from "../src/injected/main-world-hook.js";

test("a reset is accepted only from the popup for the captured tab and document", async () => {
  const popup="chrome-extension://fixture/src/popup/popup.html";
  const calls=[];
  let listener;
  globalThis.chrome={
    runtime:{getURL:()=>popup,onMessage:{addListener(fn){listener=fn;}}},
    tabs:{query:async()=>[{id:7}]},
    scripting:{async executeScript(request){
      calls.push(request.target);
      if (request.target.documentIds[0]!=="active") throw Error("document has changed");
      return [{result:true}];
    }}
  };
  try {
    await import("../src/background/service-worker.js");
    const reset=(url, tabId, documentId)=>new Promise(resolve=>{
      listener({type:"REPROSNAP_NEW_REPORT",tabId,documentId},{url},resolve);
    });
    assert.equal((await reset(popup,8,"active")).ok,false);
    assert.equal((await reset("https://example.test/",7,"active")).ok,false);
    assert.equal((await reset(popup,7,undefined)).ok,false);
    assert.equal(calls.length,0);
    assert.equal((await reset(popup,7,"old")).ok,false);
    assert.equal((await reset(popup,7,"active")).ok,true);
    assert.deepEqual(calls,[{tabId:7,documentIds:["old"]},{tabId:7,documentIds:["active"]}]);
  } finally { delete globalThis.chrome; }
});

test("starting a report isolates the page's events, including requests already in flight", async () => {
  let finishFetch;
  class Xhr extends EventTarget {
    open() {}
    send() {}
  }
  const page = new EventTarget();
  page.fetch = () => new Promise(resolve => { finishFetch = resolve; });
  const context = vm.createContext({
    window:page, document:new EventTarget(), XMLHttpRequest:Xhr, performance, URL,
    console:{error(){}}, navigator:{userAgent:"test"}, location:{href:"https://example.test"}
  });
  vm.runInContext("("+installMainWorldHook.toString()+")()",context);
  const pending = page.fetch("/before");
  const xhr = new Xhr();
  xhr.open("GET","/before"); xhr.send();
  context.console.error("first report");
  assert.equal(page.__REPROSNAP_COLLECT__().consoleErrors.length,1);
  assert.equal(page.__REPROSNAP_NEW_REPORT__(),true);
  finishFetch({status:404,clone:()=>({text:async()=>"before"})});
  await pending;
  xhr.status=404;
  xhr.dispatchEvent(new Event("loadend"));
  assert.equal(page.__REPROSNAP_COLLECT__().failedRequests.length,0);
  assert.equal(page.__REPROSNAP_COLLECT__().consoleErrors.length,0);
  context.console.error("second report");
  xhr.open("GET","/after"); xhr.send(); xhr.dispatchEvent(new Event("loadend"));
  const second=page.__REPROSNAP_COLLECT__();
  assert.equal(second.consoleErrors[0].message,"second report");
  assert.equal(second.failedRequests.length,1);
  assert.equal(second.failedRequests[0].url,"/after");
});
