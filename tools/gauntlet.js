#!/usr/bin/env node
/* ============================================================
   THE GAUNTLET: plays the whole site in a real browser and says
   what broke. Run it after any change, with the preview server up:

       python3 dev-server.py          (in one terminal)
       node tools/gauntlet.js         everything
       node tools/gauntlet.js runner  only the checks whose name matches
       node tools/gauntlet.js --shots also saves pictures

   Drives headless Chrome over its debugging port with a throwaway
   profile: no installs, and nothing to do with your own Chrome.
   ============================================================ */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path");

const BASE = process.env.BASE || "http://localhost:8123";
const CHROME = process.env.CHROME || [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
].find((p) => fs.existsSync(p));
const args = process.argv.slice(2);
const SHOTS = args.includes("--shots");
const OUT = process.env.OUT || path.join(os.tmpdir(), "gauntlet-shots");
const only = args.filter((a) => !a.startsWith("--"));
const { AsyncLocalStorage } = require("async_hooks");
const ctx = new AsyncLocalStorage();      // each check runs in its own browser, several at once
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- a very small debugging-protocol client ---------- */
// whatever happens to this script, its browsers go with it
const alive = new Set();
process.on("exit", () => alive.forEach((c) => c.kill("SIGKILL")));
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => process.exit(130));

async function launch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gauntlet-"));
  const ch = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`,
    "--no-first-run", "--no-default-browser-check", "--mute-audio", "--hide-scrollbars", "about:blank"],
    { stdio: "ignore" });
  alive.add(ch); ch.once("exit", () => alive.delete(ch));
  const f = path.join(dir, "DevToolsActivePort");
  for (let i = 0; i < 100 && !fs.existsSync(f); i++) await wait(100);
  let port = 0;
  for (let i = 0; i < 80; i++) {         // the file can exist before it's written, and before anyone's listening
    try { port = fs.readFileSync(f, "utf8").split("\n")[0]; if (port && (await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break; } catch (_) {}
    await wait(100);
  }
  ctx.getStore().port = port;
  const gone = new Promise((r) => ch.once("exit", r));
  return async () => { ch.kill(); await Promise.race([gone, wait(2000)]); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (_) {} };
}

async function page({ w = 1280, h = 800, phone = false, reduced = false, cpu = 1, net = null, init = "" } = {}) {
  const { port } = ctx.getStore();
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map(), errors = [], reqs = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p[1](new Error(d.error.message)) : p[0](d.result); return; }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push(d.params.args.map((a) => a.value || a.description).join(" "));
    if (d.method === "Network.requestWillBeSent") reqs.set(d.params.requestId, { url: d.params.request.url, at: d.params.timestamp, bytes: 0 });
    if (d.method === "Network.responseReceived" && d.params.response.status >= 400) errors.push(d.params.response.status + " " + d.params.response.url);
    if (d.method === "Network.loadingFinished") { const r = reqs.get(d.params.requestId); if (r) { r.bytes = d.params.encodedDataLength; r.done = d.params.timestamp; } }
  };
  const send = (method, params = {}) => new Promise((a, b) => { pend.set(++id, [a, b]); ws.send(JSON.stringify({ id, method, params })); });
  for (const d of ["Page", "Runtime", "Network", "Performance"]) await send(d + ".enable");
  await send("Network.setBlockedURLs", { urls: ["*gc.zgo.at*", "*goatcounter.com*"] });   // pointed at the live site, this isn't a visitor
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: phone ? 3 : 1, mobile: phone });
  if (phone) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" }] });
  if (cpu > 1) await send("Emulation.setCPUThrottlingRate", { rate: cpu });
  if (net) await send("Network.emulateNetworkConditions", { offline: false, latency: net.rtt, downloadThroughput: net.kbps * 128, uploadThroughput: net.kbps * 64 });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: PRELUDE + init });
  const p = {
    errors, reqs, send, w, h,
    async goto(u = "/", settle = 900) { reqs.clear(); await send("Page.navigate", { url: BASE + u }); await p.until("document.readyState==='complete'"); await wait(settle); },
    async ev(js) {
      const r = await send("Runtime.evaluate", { ...(/\breturn /.test(js) ? { expression: `(async()=>{${js}})()` } : { expression: js, replMode: true }), awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    async until(js, ms = 8000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await p.ev(js).catch(() => 0)) return true; await wait(50); } return false; },
    async key(k, hold = 40) {
      const code = { " ": 32, Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[k] || k.toUpperCase().charCodeAt(0);
      const o = { key: k, code: k === " " ? "Space" : k.length === 1 ? "Key" + k.toUpperCase() : k, windowsVirtualKeyCode: code };
      if (k.length === 1) o.text = k; if (k === "Enter") o.text = "\r";
      await send("Input.dispatchKeyEvent", { type: "keyDown", ...o }); await wait(hold); await send("Input.dispatchKeyEvent", { type: "keyUp", ...o });
    },
    async click(x, y, n = 1) {
      for (let i = 1; i <= n; i++) for (const type of ["mousePressed", "mouseReleased"])
        await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: i });
    },
    async tap(x, y) { await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await wait(30); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); },
    async swipe(x, y, dx, dy) {
      await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let i = 1; i <= 4; i++) { await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx * i / 4, y: y + dy * i / 4 }] }); await wait(12); }
      await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    },
    async at(sel) { return p.ev(`const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]`); },
    async shot(name) { if (!SHOTS) return; fs.mkdirSync(OUT, { recursive: true }); const r = await send("Page.captureScreenshot", { format: "jpeg", quality: 80 }); fs.writeFileSync(path.join(OUT, name + ".jpg"), Buffer.from(r.data, "base64")); },
    async cost(ms) {      // what a second of the page costs the main thread, and how even the frames are
      const g = async () => Object.fromEntries((await send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
      const a = await g(); await p.ev("window.__f=[];1"); await wait(ms); const f = (await p.ev("window.__f")).sort((x, y) => x - y), b = await g();
      const n = f.length || 1;
      return { fps: Math.round(n / ms * 1000), p95: +(f[Math.floor(n * 0.95)] || 0).toFixed(1), worst: +(f[n - 1] || 0).toFixed(1),
        msPerFrame: +((b.TaskDuration - a.TaskDuration) * 1000 / n).toFixed(2), script: +((b.ScriptDuration - a.ScriptDuration) * 1000 / n).toFixed(2),
        style: +((b.RecalcStyleDuration - a.RecalcStyleDuration) * 1000 / n).toFixed(2), nodes: b.Nodes, listeners: b.JSEventListeners, heapMB: +(b.JSHeapUsedSize / 1e6).toFixed(1) };
    },
    close: async () => { try { await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`); } catch (_) {} ws.close(); },
  };
  return p;
}

/* in every page before its own scripts: frame times, layout shift, buzzes */
const PRELUDE = `
  window.__f=[]; { let l=0; const t=(n)=>{ if(l) window.__f.push(n-l); l=n; requestAnimationFrame(t); }; requestAnimationFrame(t); }
  window.__cls=0; new PerformanceObserver(l=>l.getEntries().forEach(e=>{ if(!e.hadRecentInput) window.__cls+=e.value; })).observe({type:"layout-shift",buffered:true});
  window.__fcp=0; new PerformanceObserver(l=>l.getEntries().forEach(e=>{ if(e.name==="first-contentful-paint") window.__fcp=e.startTime; })).observe({type:"paint",buffered:true});
  window.__long=[]; new PerformanceObserver(l=>l.getEntries().forEach(e=>window.__long.push(Math.round(e.duration)))).observe({type:"longtask",buffered:true});
  window.__buzz=[]; navigator.vibrate=(p)=>{ window.__buzz.push(p); return true; };
  window.sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
  window.press=(k,o={})=>dispatchEvent(new KeyboardEvent("keydown",{key:k,bubbles:true,cancelable:true,...o}));
  window.lift=(k)=>dispatchEvent(new KeyboardEvent("keyup",{key:k,bubbles:true,cancelable:true}));
`;

/* players good enough to see most of each game, through the same keys a visitor uses */
const PLAY_RUNNER = `
  window.__bot=setInterval(()=>Runner._botKey(),8);`;
const PLAY_SKI = `
  window.__bot=setInterval(()=>Ski._bot(0.012),12);`;

const T = [];
const test = (name, fn) => T.push([name, fn, false]);
const timed = (name, fn) => T.push([name, fn, true]);      // measures speed: run with little else going on
const ok = (c, label, extra) => ctx.getStore().results.push({ ok: !!c, label, extra });
const note = (label, extra) => ctx.getStore().results.push({ ok: null, label, extra });

/* ---------- loading ---------- */
timed("load: first visit, phone on 4G", async () => {
  const p = await page({ w: 390, h: 844, phone: true, cpu: 4, net: { rtt: 150, kbps: 1600 } });
  await p.goto("/", 2500);
  const m = await p.ev(`return {fcp:Math.round(__fcp),cls:+__cls.toFixed(3),long:__long}`);
  const kb = Math.round([...p.reqs.values()].reduce((a, r) => a + r.bytes, 0) / 1024);
  note("first paint / shift / long tasks / requests", { ...m, kb, n: p.reqs.size });
  ok(m.cls < 0.05, "nothing jumps while loading", m.cls);
  ok(![...p.reqs.values()].some((r) => !r.url.startsWith(BASE) && !r.url.startsWith("data:") && !/gc\.zgo\.at/.test(r.url)), "no outside servers (but the visitor counter)");
  ok(!p.errors.length, "no errors", p.errors); await p.close();
});
test("gallery: opening on 4G", async () => {
  const p = await page({ w: 390, h: 844, phone: true, cpu: 4, net: { rtt: 150, kbps: 4000 } });
  await p.goto("/"); p.reqs.clear();
  await p.ev(`openSection("journeys")`); await wait(6000);
  const im = [...p.reqs.values()].filter((r) => /photos\//.test(r.url));
  const s = await p.ev(`const d=document.querySelector("#dlg-journeys");const v=[...d.querySelectorAll(".ph")].filter(t=>{const r=t.getBoundingClientRect();return r.top<innerHeight&&r.bottom>0});return {onScreen:v.length,blank:v.filter(t=>!t.querySelector("img").naturalWidth).length,cls:+__cls.toFixed(3),over:d.scrollWidth-d.clientWidth}`);
  ok(new Set(im.map((r) => r.url.split("/").pop().split(".")[0])).size === im.length, "no photo is downloaded twice", im.map((r) => r.url.split("/photos/")[1]));
  note("photos fetched on opening", { n: im.length, kb: Math.round(im.reduce((a, r) => a + r.bytes, 0) / 1024) });
  ok(s.blank === 0, "no blank photos on screen after 6s", s); ok(s.over <= 0, "no sideways overflow", s.over); ok(!p.errors.length, "no errors", p.errors);
  await p.shot("gallery-phone"); await p.close();
});
timed("gallery: scrolling fast", async () => {
  const p = await page({ w: 1440, h: 900, cpu: 4 });
  await p.goto("/"); await p.ev(`openSection("everything")`); await wait(4500);
  await p.ev(`const d=document.querySelector("#dlg-everything");let y=0;window.__sc=setInterval(()=>{d.scrollTop=y+=60},16);1`);
  const c = await p.cost(3000); note("scroll cost (4x slowed)", c); ok(c.fps >= 40, "stays smooth", c.fps);
  ok(!p.errors.length, "no errors", p.errors); await p.close();
});

/* ---------- pages ---------- */
for (const [label, o] of [["desktop", { w: 1280, h: 800 }], ["phone", { w: 375, h: 667, phone: true }], ["small phone", { w: 320, h: 568, phone: true }], ["phone on its side", { w: 844, h: 390, phone: true }], ["reduced motion", { w: 1280, h: 800, reduced: true }]])
  test(`pages: ${label}`, async () => {
    const p = await page(o); await p.goto("/"); await p.shot("map-" + label.replace(/ /g, "-"));
    const len0 = await p.ev("history.length");
    for (const s of ["peaks", "journeys", "portraits", "everything", "about", "contact"]) {
      await p.ev(`openSection("${s}");1`); await wait(300);
      await p.until(`!document.querySelector("#dlg-${s}").matches(".arriving")&&!document.querySelector("#dlg-${s} .scene")`, 5000); await wait(250);
      const r = await p.ev(`const d=document.querySelector("#dlg-${s}");return {open:d.open,over:d.scrollWidth-d.clientWidth,fx:d.classList.contains("arriving"),scene:!!d.querySelector(".scene")}`);
      ok(r.open && r.over <= 0 && !r.fx, `${s} opens, settles, fits`, r); await p.shot(`${s}-${label.replace(/ /g, "-")}`);
      await p.key("Escape"); await wait(150); await p.until(`!document.querySelector("dialog[open],.scene,.gal-return")&&!location.hash`, 4000);
      const c = await p.ev(`return {open:!!document.querySelector("dialog[open]"),hash:location.hash,left:document.querySelectorAll(".scene,.gal-return").length}`);
      ok(!c.open && !c.hash && !c.left, `${s} closes clean`, c);
    }
    ok((await p.ev("history.length")) - len0 <= 1, "Back button isn't filled with dead entries");
    ok(!p.errors.length, "no errors", p.errors); await p.close();
  });
test("photo viewer", async () => {
  const p = await page({ w: 390, h: 844, phone: true, net: { rtt: 100, kbps: 6000 } });
  await p.goto("/#/peaks", 1800); await p.ev(`document.querySelector("#dlg-peaks .ph").click()`); await wait(900);
  const n = () => p.ev(`document.querySelector("#lbCount").textContent`);
  ok((await n()).startsWith("1 "), "opens the one you tapped", await n());
  await p.swipe(300, 420, -160, 0); await wait(700); ok((await n()).startsWith("2 "), "swipe left is next", await n());
  await p.swipe(90, 420, 160, 0); await wait(700); ok((await n()).startsWith("1 "), "swipe right is back", await n());
  await wait(1200); ok(await p.ev(`const i=document.querySelector("#lbImg");return i.complete&&/full/.test(i.currentSrc)`), "full-size photo arrives");
  await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 420 }] });
  for (let i = 1; i <= 6; i++) { await p.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200 - i * 14, y: 420 }] }); await wait(16); }
  ok(/-\d/.test(await p.ev(`document.querySelector("#lbImg").style.translate`)), "the photo follows your finger"); await p.shot("viewer-drag");
  await wait(150); await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await wait(500);
  await p.swipe(200, 300, 0, 320); await wait(500); ok(!(await p.ev(`document.querySelector("#dlg-lightbox").open`)) && await p.ev(`document.querySelector("#dlg-peaks").open`), "pull down puts it back on the page");
  ok(!p.errors.length, "no errors", p.errors); await p.close();
});
test("contact form", async () => {
  const p = await page({}); await p.goto("/"); await p.ev(`openSection("contact")`); await wait(2600);
  await p.ev(`window.__posts=0;const f=fetch;window.fetch=(u,o)=>{if(o&&o.method==="POST"){__posts++;return Promise.resolve(new Response("",{status:200}))}return f(u,o)};1`);
  const sub = `contactForm.requestSubmit();`; const st = `document.querySelector("#cfStatus").textContent`;
  await p.ev(sub + "1"); ok(/fill in/.test(await p.ev(st)), "empty form is refused");
  await p.ev(`contactForm.elements.name.value="A";contactForm.elements.email.value="nope";contactForm.elements.message.value="hi";${sub}1`); ok(/email/.test(await p.ev(st)) && !(await p.ev("__posts")), "bad address is refused");
  await p.ev(`contactForm.elements.email.value="a@b.co";${sub}1`); await wait(200); ok(/sent/i.test(await p.ev(st)) && (await p.ev("__posts")) === 1, "a good one is sent once (stubbed)");
  ok(!p.errors.length, "no errors", p.errors); await p.close();
});

test("closing is clean on a slow machine", async () => {
  const p = await page({ cpu: 8 }); await p.goto("/", 1500);
  for (const s of ["about", "contact", "peaks"]) {
    await p.ev(`openSection("${s}");1`); await wait(1200); await p.key("Escape");
    ok(await p.until(`!document.querySelector("dialog[open]")&&!location.hash`, 9000), `${s} closes and clears its address`, await p.ev(`location.hash`));
  }
  ok(!p.errors.length, "no errors", p.errors); await p.close();
});

/* ---------- the map and its secrets ---------- */
timed("map: cost of standing still, walking", async () => {
  const p = await page({ cpu: 4 }); await p.goto("/", 1500);
  note("standing (4x slowed)", await p.cost(2000));
  await p.ev(`press("ArrowRight");1`); const c = await p.cost(1500); await p.ev(`lift("ArrowRight");1`); note("walking (4x slowed)", c); ok(c.fps >= 45, "walking is smooth", c.fps); await p.close();
});
test("easter eggs", async () => {
  const p = await page({}); await p.goto("/", 1500);
  await p.ev(`petDog()`); await wait(200); ok(await p.ev(`!!document.querySelector("#dog").getAnimations({subtree:true}).length`), "petting Felix does something");
  for (const k of "woof") await p.key(k, 15); await wait(200); await p.shot("egg-woof");
  await p.key("t"); await wait(400); ok(await p.ev(`!!stick`), "T throws a stick"); ok(await p.until(`!stick`, 12000), "and Felix brings it back");
  await p.ev(`document.querySelector("#decorSun").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))`); await wait(700); ok(await p.ev(`document.body.classList.contains("night")`), "sun turns to night"); await p.shot("egg-night");
  await p.ev(`document.querySelector("#decorSun").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))`); await wait(300);
  await p.ev(`for(const t of ["pointerdown","click"])document.querySelector("#decorCompass").dispatchEvent(new PointerEvent(t,{bubbles:true}))`); note("compass spin cost", await p.cost(1500));
  await p.ev(`document.querySelector("#brandBtn").click()`); await wait(400); ok((await p.ev(`document.querySelector("#brandBtn span").textContent`)) !== "people, places & projects", "tagline changes");
  ok(await p.until(`document.body.classList.contains("camping")`, 22000), "left alone, they make camp"); await p.shot("egg-camp");
  await p.ev(`stirCamp();1`); await p.ev(`for(const s of SECTIONS)markVisited(s);checkComplete();1`); await wait(500); ok(await p.ev(`document.querySelector("#doneStamp").classList.contains("thump")`), "field trip stamp"); await p.shot("egg-stamp");
  ok(!p.errors.length, "no errors", p.errors); await p.close();
});
timed("edges: off the left and right", async () => {
  for (const [name, key, id] of [["runner", "ArrowLeft", "#runner"], ["ski", "ArrowRight", "#skirun"]]) {
    const p = await page({ cpu: 2 }); await p.goto("/", 1200); await p.ev(`press("${key}");1`);
    ok(await p.until(`!!document.querySelector(".trail-prompt:not([hidden])")||!!chase||!!boarding`, 12000), `${name}: the edge offers a way out`);
    await p.ev(`lift("${key}");1`); await wait(400); await p.shot("edge-" + name);
    await p.ev(`(document.querySelector(".trail-prompt button")||document.querySelector(".trail-prompt"))?.click();1`); await wait(300);
    if (!(await p.ev("!!chase||!!boarding"))) await p.key("Enter");
    const c = await p.cost(3000); note(`${name}: way in (2x slowed)`, c);
    ok(await p.until(`!!document.querySelector("${id}:not([hidden])")`, 15000), `${name}: arrives in the game`); ok(!p.errors.length, "no errors", p.errors); await p.close();
  }
});

/* a player who never misses, four minutes at a time, no pictures: if they ever
   die, a stretch of trail was laid that can't be got through */
for (let k = 0; k < 4; k++)
  test(`runner: always a way through (${k + 1}/4)`, async () => {
    const p = await page({}); await p.goto("/"); await p.ev(`startGame("runner");1`); await p.until(`window.Runner&&Runner._dbg().mode==="run"`, 9000);
    const dead = [], early = [], late = []; let rows = 0;
    for (let i = 0; i < 6; i++) {
      const r = await p.ev(`Runner._sim(${i % 2 ? 180 : 240},${i % 2 ? 60 : 0})`); rows += Object.values(r.seen).reduce((a, b) => a + b, 0);
      if (!r.ok) dead.push([r.why, r.t, r.last]);
    }
    for (const [a, out] of [[20, early], [150, late]]) for (let i = 0; i < 3; i++) out.push((await p.ev(`Runner._sim(40,${a})`)).perMin);
    const avg = (a) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
    ok(!dead.length, "it can always be done", dead); note("hazards met / a minute early / late", [rows, avg(early), avg(late)]);
    ok(avg(late) > avg(early), "it keeps getting busier"); ok(!p.errors.length, "no errors", p.errors); await p.close();
  });
// (each in its own browser: a tab that isn't in front has its animation paused)
const running = async (o = {}) => { const p = await page(o); await p.goto("/"); await p.ev(`startGame("runner");1`); await p.until(`window.Runner&&Runner._dbg().mode==="run"`, 9000); return p; };
test("runner: any arrow is safe during the zoomies", async () => {
  const p = await running(); await p.ev(`Runner._zoom();1`); ok(await p.until("Runner._dbg().zoomT>0", 2000), "zoomies started");
  await p.ev(`window.__w=setInterval(()=>press(Math.random()<.5?"ArrowLeft":"ArrowRight"),70);await sleep(3600);clearInterval(__w);return 1`);
  const d = await p.ev(`return {mode:Runner._dbg().mode,why:document.querySelector("#rkWhy").textContent,pS:Runner._dbg().pS|0}`); ok(d.mode === "run", "still running", d); ok(!p.errors.length, "no errors", p.errors); await p.close();
});
test("runner: leaving keeps a new best", async () => {
  const p = await running({ init: `localStorage.setItem("fieldnotes-run-best","30");` }); await p.until("Runner._dbg().pS>200"); await p.key("Escape");
  ok(await p.ev(`+localStorage.getItem("fieldnotes-run-best")>=50`), "Esc after passing it saves it"); await p.close();
});
test("runner: calling him back tidies up", async () => {
  const p = await running(); await p.ev(`Runner._zoom();await sleep(900);return 1`); await p.key("Escape"); await wait(300);
  ok(await p.ev(`+getComputedStyle(document.querySelector("#rkRush")).opacity<0.05&&document.querySelector("#rkTip").hidden`), "streaks and tips are gone"); await p.close();
});
for (const o of [{ w: 320, h: 568, phone: true }, { w: 390, h: 844, phone: true }, { w: 667, h: 375, phone: true }, { w: 1280, h: 800 }])
  test(`runner: tips clear the corners at ${o.w}x${o.h}`, async () => {
    const p = await running({ ...o, init: `localStorage.setItem("fieldnotes-run-best","272");` });
    const hit = await p.ev(`const t=document.querySelector("#rkTip");t.hidden=false;t.style.animation="none";t.textContent="fill the bone meter and he gets the zoomies";const a=t.getBoundingClientRect();return [".rk-dist",".rk-pb",".rk-bones",".rk-quit"].filter(s=>{const b=document.querySelector(s).getBoundingClientRect();return a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom})`);
    ok(!hit.length, "nothing covered", hit); await p.shot("runner-hud-" + o.w); await p.close();
  });
test("Enter opens where you're stood, not the last button", async () => {
  const p = await page({}); await p.goto("/", 1200); const b = await p.at("#compassBtn"); await p.click(...b); await p.until("contentsDlg.open", 2000); await p.key("Escape"); await wait(500);
  await p.ev(`const l=layout.landmarks.peaks;pos.x=l.x+60*layout.art;pos.y=l.y+40*layout.art;renderHiker();return 1`); await p.key("ArrowLeft", 60); await p.until("inRange==='peaks'", 2000); await wait(200);
  await p.key("Enter"); await wait(500); ok(await p.ev(`document.querySelector("#dlg-peaks").open&&!contentsDlg.open`), "Peaks opens"); ok(!p.errors.length, "no errors", p.errors); await p.close();
});
test("viewer: rough handling", async () => {
  const p = await page({ w: 1280, h: 800 }); await p.goto("/#/peaks", 1500); await p.ev(`document.querySelector("#dlg-peaks .ph").click()`); await wait(900);
  ok(await p.ev(`Math.abs(+getComputedStyle(document.querySelector("#lbNext")).opacity-0.6)<0.05`), "side arrows sit back until wanted");
  const m = (type, x, y, buttons) => p.send("Input.dispatchMouseEvent", { type, x, y, button: buttons || type === "mouseReleased" ? "left" : "none", buttons, clickCount: 1 });
  await m("mousePressed", 640, 400, 1); for (let i = 1; i < 6; i++) await m("mouseMoved", 640 - i * 12, 400, 1); await m("mouseMoved", 500, 400, 0); await wait(400); await m("mouseMoved", 300, 400, 0); await wait(60);
  ok(!(await p.ev(`document.querySelector("#lbImg").style.translate`)), "a drag let go off-screen doesn't stick to the mouse"); await m("mouseReleased", 300, 400, 0); await p.close();
  const q = await page({ w: 390, h: 844, phone: true }); await q.goto("/#/peaks", 1500); await q.ev(`document.querySelectorAll("#dlg-peaks .ph")[32].click()`); await wait(900);
  const shown = `document.querySelector("#lbImg").src.split("/").pop().split(".")[0]`, slot = `lbPhotos()[lbIdx].src.split("/").pop().split(".")[0]`;
  await q.send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 3, mobile: true }); await wait(900);
  ok((await q.ev(shown)) === (await q.ev(slot)), "turning the phone keeps the same photo", [await q.ev(shown), await q.ev(slot)]);
  for (let i = 0; i < 5; i++) { await q.swipe(600, 200, -200, 0); await wait(60); } await wait(900); ok((await q.ev(shown)) === (await q.ev(slot)) && !(await q.ev(`document.querySelector("#lbImg").style.translate`)), "five quick swipes land on a settled photo");
  ok(!p.errors.concat(q.errors).length, "no errors", p.errors.concat(q.errors)); await q.close();
});
test("a skipped scene doesn't eat the next tap", async () => {
  const p = await page({ w: 390, h: 844, phone: true }); await p.goto("/", 1200); await p.ev(`openSection("peaks");1`); await wait(350); await p.swipe(200, 700, 0, -260); await wait(700);
  await p.ev(`document.querySelector("#dlg-peaks").scrollTop=0;1`); await wait(200); const b = await p.at("#dlg-peaks .ph"); await p.tap(b[0], Math.min(b[1], 700)); await wait(500);
  ok(await p.ev(`document.querySelector("#dlg-lightbox").open`), "the photo you tap opens"); await p.close();
});
test("Felix never stands inside you", async () => {
  const p = await page({}); await p.goto("/", 1200);
  const gap = `Math.hypot(dogPos.x-pos.x,dogPos.y-pos.y)/layout.leash`;
  await p.key("ArrowUp", 60); await wait(1300); let g = await p.ev(gap); ok(g > 0.6, "after a single step", +g.toFixed(2));
  await p.key("t"); await p.until("!!stick", 1500); await p.until("!stick", 12000); await wait(1200); g = await p.ev(gap); ok(g > 0.6, "after bringing the stick back", +g.toFixed(2));
  await p.key("ArrowRight", 500); await p.key("ArrowLeft", 500); await wait(1500); g = await p.ev(gap); ok(g > 0.6, "after doubling back", +g.toFixed(2)); await p.shot("felix-beside");
  ok(!p.errors.length, "no errors", p.errors); await p.close();
});

/* ---------- the games ---------- */
test("runner: the controls forgive you", async () => {
  const p = await page({}); await p.goto("/"); await p.ev(`startGame("runner");1`); await p.until(`window.Runner&&Runner._dbg().mode==="run"`, 9000);
  await p.ev(`Runner._dbg().bones.length=0;1`);
  let d = await p.ev(`press("ArrowUp");await sleep(480);press("ArrowUp");await sleep(260);return Runner._dbg()`); ok(d.jumpT >= 0, "a jump pressed just before landing still happens", d.jumpT);
  await p.until("Runner._dbg().jumpT<0"); d = await p.ev(`press("ArrowUp");await sleep(200);press("ArrowDown");await sleep(150);return Runner._dbg()`); ok(d.duckT >= 0 && d.jumpT < 0, "down in mid-air drops into a sploot", [d.duckT, d.jumpT]);
  d = await p.ev(`press("ArrowUp");await sleep(40);return Runner._dbg()`); ok(d.jumpT >= 0 && d.duckT < 0, "up during a sploot jumps");
  await p.ev(PLAY_RUNNER + "1"); await p.ev(`Runner._zoom();1`); ok(await p.until(`Runner._dbg().zoomT>0`, 2500), "a full meter is the zoomies"); await wait(900); await p.shot("runner-zoomies");
  ok(!p.errors.length, "no errors", p.errors); await p.close();
});
for (const o of [{ cpu: 4 }, { w: 390, h: 844, phone: true, cpu: 4 }])
  timed(`runner: played on a slowed ${o.phone ? "phone" : "laptop"}`, async () => {
    const p = await page(o); await p.goto("/"); await p.ev(`startGame("runner");1`); await p.until(`window.Runner&&Runner._dbg().mode==="run"`, 9000); await p.ev(PLAY_RUNNER + "1");
    const a = await p.cost(5000); await p.shot("runner-early" + (o.phone ? "-phone" : "")); await wait(6000); const b = await p.cost(5000); await p.shot("runner-late" + (o.phone ? "-phone" : ""));
    note((o.phone ? "phone" : "desktop") + " early", a); note("  after 11s", b); const d = await p.ev(`const d=Runner._dbg();return {mode:d.mode,m:Math.floor(d.pS/4),bones:d.boneN,why:document.querySelector("#rkWhy").textContent}`); note("got to", d);
    ok(b.fps >= 50, "holds its frame rate", b.fps); ok(d.m > 250, "a careful player gets somewhere", d); ok(!p.errors.length, "no errors", p.errors); await p.close();
  });
for (const o of [{ cpu: 4 }, { w: 390, h: 844, phone: true, cpu: 4 }])
  timed(`ski: played on a slowed ${o.phone ? "phone" : "laptop"}`, async () => {
    const p = await page(o); await p.goto("/"); await p.ev(`startGame("ski");1`); await p.until(`window.Ski&&Ski._dbg().mode==="lift"`, 9000); note("lift", await p.cost(1500)); await p.shot("ski-lift" + (o.phone ? "-phone" : ""));
    await p.until(`Ski._dbg().mode==="ride"`, 9000); await p.ev(PLAY_SKI + "1"); const a = await p.cost(5000); await p.shot("ski-ride" + (o.phone ? "-phone" : "")); await wait(4000); const b = await p.cost(4000);
    note((o.phone ? "phone" : "desktop") + " early", a); note("  after 9s", b); const d = await p.ev(`const d=Ski._dbg();return {mode:d.mode,m:Math.floor(d.x/20)}`); note("got to", d);
    ok(a.fps >= 50, "holds its frame rate", a.fps); ok(!p.errors.length, "no errors", p.errors); await p.close();
  });
/* two steady bots: one never flips, so nothing it does should ever count as
   a bad landing; the other goes for tricks, and should get further for it */
test("ski: nothing left talking after the run", async () => {
  const p = await page({}); await p.goto("/"); await p.ev(`startGame("ski");1`); await p.until(`window.Ski&&Ski._dbg().mode==="lift"`, 9000);
  for (const what of ["snowball", "race"]) {
    await p.until(`["lift","dropin","ride"].includes(Ski._dbg().mode)`, 9000); await p.ev(`Ski._press();Ski._release();1`); await p.until(`Ski._dbg().mode==="ride"`, 5000);
    await p.ev(`document.querySelector("#skPlace").hidden=false;Ski._next("${what}");1`); await p.until(`!!Ski._enc().enc`, 9000); await wait(300);
    await p.key("Escape"); await p.until(`Ski._dbg().mode==="recall"`, 5000); await wait(1500);
    const left = await p.ev(`[".sk-place",".sk-alert",".sk-av-edge",".sk-goal-toast"].filter(s=>document.querySelector(s+":not([hidden])"))`); ok(!left.length, `${what}: no messages left up`, left);
    ok(await p.until(`!Ski._enc().enc&&document.querySelector("#skRival").style.display==="none"&&[...document.querySelectorAll(".sk-ball")].every(b=>b.style.display==="none")`, 3500), `${what}: it carried on down the hill`);
    for (let k = 0; k < 10 && !(await p.ev(`Ski._dbg().mode==="idle"`)); k++) { await p.key("Escape"); await wait(400); }
    await p.until("!arriving&&!busy()", 9000); if (what === "snowball") await p.ev(`startGame("ski");1`);
  }
  ok(!p.errors.length, "no errors", p.errors); await p.close();
});
test("ski: fair to a steady player", async () => {
  const p = await page({}); await p.goto("/"); await p.ev(`startGame("ski");1`); await p.until(`window.Ski&&Ski._dbg().mode==="lift"`, 9000);
  const runs = async (calm, n) => { const out = []; for (let i = 0; i < n; i++) out.push(await p.ev(`Ski._calm=${calm};Ski._sim(400)`)); return out; };
  const calm = await runs(true, 40), bold = await runs(false, 60), why = (a) => a.reduce((o, r) => { const k = r.why.split(":")[1] || "still going"; o[k] = (o[k] || 0) + 1; return o; }, {});
  const w = why(calm); ok(!w["caught an edge"] && !w["landed it wrong"], "a plain hop never counts as a bad landing", w); ok((w["through the ice"] || 0) < 2, "thin ice can be hopped");
  const sum = (a, f) => a.reduce((x, r) => x + f(r), 0), avg = (a) => Math.round(sum(a, (r) => r.metres) / a.length);
  note("endings, with tricks", why(bold)); note("average metres, plain / tricks", [avg(calm), avg(bold)]);
  note("met", { snowballs: sum(bold, (r) => r.met.snowball), races: sum(bold, (r) => r.met.race), won: sum(bold, (r) => r.stats.races), lakes: sum(bold, (r) => r.stats.lakes) });
  ok(avg(bold) > avg(calm), "tricks pay"); ok(!p.errors.length, "no errors", p.errors); await p.close();
});
for (const [name, G] of [["runner", "Runner"], ["ski", "Ski"]])
  test(`${name}: in and out five times`, async () => {
    const p = await page({}); await p.goto("/"); const seen = [];
    for (let i = 0; i < 5; i++) {
      await p.ev(`startGame("${name}");1`); await p.until(`window.${G}&&!["idle"].includes(${G}._dbg().mode)`, 9000); await wait(1500 + i * 300);
      for (let k = 0; k < 14 && !(await p.ev(`${G}._dbg().mode==="idle"`)); k++) { await p.key("Escape"); await wait(500); }
      ok(await p.ev(`${G}._dbg().mode==="idle"&&!document.querySelector("dialog[open]")`), `exit ${i + 1} lands on the map`); await p.until("!arriving&&!busy()", 9000); await wait(300);
      await p.send("HeapProfiler.collectGarbage"); const c = await p.cost(300); seen.push([c.nodes, c.listeners]);
    }
    ok(seen[4][1] - seen[1][1] < 12, "no listeners left behind", seen); ok(seen[4][0] - seen[1][0] < 600, "no elements left behind"); ok(!p.errors.length, "no errors", p.errors); await p.close();
  });

async function runOne([name, fn]) {
  const store = { results: [], port: 0 }; const t0 = Date.now(); let stop = () => {};
  await ctx.run(store, async () => {
    try { stop = await launch(); await fn(); } catch (e) { store.results.push({ ok: false, label: "crashed: " + e.message.split("\n").slice(0, 2).join(" ") }); }
    await stop();
  });
  const R = store.results, fails = R.filter((r) => r.ok === false);
  console.log(`${fails.length ? "✗" : "✓"} ${name}  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  for (const r of R) if (r.ok !== true) console.log(`   ${r.ok === null ? "·" : "✗"} ${r.label}${r.extra === undefined ? "" : "  " + JSON.stringify(r.extra).slice(0, 420)}`);
  return [fails.length, R.filter((r) => r.ok !== null).length];
}
async function pool(list, k) {
  const out = []; const q = list.slice();
  await Promise.all(Array.from({ length: k }, async () => { while (q.length) out.push(await runOne(q.shift())); }));
  return out;
}
(async () => {
  try { await fetch(BASE); } catch (_) { console.error(`Nothing is running at ${BASE}. Start it: python3 dev-server.py`); process.exit(2); }
  const want = T.filter(([n]) => !only.length || only.some((o) => n.includes(o)));
  const cores = os.cpus().length;
  const r = [...await pool(want.filter((t) => !t[2]), Math.max(2, Math.floor(cores / 3))), ...await pool(want.filter((t) => t[2]), Math.max(1, Math.floor(cores / 4)))];
  const bad = r.reduce((a, x) => a + x[0], 0), n = r.reduce((a, x) => a + x[1], 0);
  console.log(bad ? `\n${bad} of ${n} checks failed` : `\nall ${n} checks passed`);
  setTimeout(() => process.exit(bad ? 1 : 0), 500);
})();
