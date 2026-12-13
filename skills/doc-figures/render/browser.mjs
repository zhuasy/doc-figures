import {spawn} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";


const sleep = ms => new Promise(resolve => setTimeout(resolve, ms).unref());
/** Playwright's chrome-headless-shell starts in about 60 ms, against about 300 ms for full Chrome, with the same pixels. */
function findHeadlessShell() {
  for (const pw of ["Library/Caches/ms-playwright", ".cache/ms-playwright"].map((p) => path.join(os.homedir(), p))) {
    if (!fs.existsSync(pw)) continue;
    for (const d of fs.readdirSync(pw).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse())
      for (const sub of fs.readdirSync(path.join(pw, d)))
        for (const exe of ["chrome-headless-shell", "headless_shell"]) {
          const p = path.join(pw, d, sub, exe);
          if (fs.existsSync(p)) return p;
        }
  }
  return null;
}

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;

  const candidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ];
  const mac = "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
  for (const pw of ["Library/Caches/ms-playwright", ".cache/ms-playwright"].map((p) => path.join(os.homedir(), p)))
    if (fs.existsSync(pw))
      for (const d of fs.readdirSync(pw).filter((d) => d.startsWith("chromium-")).sort().reverse())
        for (const exe of [`chrome-mac-arm64/${mac}`, `chrome-mac/${mac}`, "chrome-linux64/chrome", "chrome-linux/chrome"])
          candidates.push(path.join(pw, d, exe));
  const found = candidates.find((c) => fs.existsSync(c));
  if (!found && findHeadlessShell()) return findHeadlessShell();
  if (!found) throw new Error("No Chrome found. Install Google Chrome or set CHROME_PATH.");
  return found;
}

function launch() {
  const exe = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "docfigs-chrome-"));
  const shell = /headless.shell/.test(path.basename(exe));
  const proc = spawn(exe, [
    ...(shell ? [] : ["--headless=new"]), "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--hide-scrollbars",
    "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
    // Puppeteer's startup set: skip Keychain, sync, component updates and other background services.
    "--disable-background-networking", "--disable-component-update", "--disable-default-apps", "--disable-sync",
    "--metrics-recording-only", "--no-service-autorun", "--password-store=basic", "--use-mock-keychain",
    "--disable-field-trial-config", "--disable-client-side-phishing-detection", "--disable-domain-reliability",
    "--disable-hang-monitor", "--disable-ipc-flooding-protection",
    "--disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,CertificateTransparencyComponentUpdater,AutofillServerCommunication",
    "--disable-backgrounding-occluded-windows", "about:blank",
  ], {stdio: ["ignore", "ignore", "pipe"]});
  const exited = new Promise((r) => proc.once("exit", r));
  const done = async () => {
    // SIGKILL: the profile is thrown away, so a graceful shutdown only adds time.
    if (proc.pid && proc.kill("SIGKILL")) await Promise.race([exited, sleep(3000)]);
    fs.rmSync(profile, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
  };
  return new Promise((resolve, reject) => {
    let buf = "";
    const fail = async (e) => { clearTimeout(timer); await done(); reject(e); };
    const timer = setTimeout(() => fail(new Error("Chrome did not start within 15s")), 15000);
    proc.once("error", fail);
    proc.stderr.on("data", (d) => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(timer); resolve({url: m[1], done}); }
    });
    proc.once("exit", (code) => { if (!buf.includes("DevTools listening")) fail(new Error(`Chrome exited (${code}): ${buf.slice(-500)}`)); });
  });
}

class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map();  }
  open() {
    this.ws = new WebSocket(this.url);
    this.ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.method) return;
      const p = d.id && this.pending.get(d.id);
      if (!p) return;
      this.pending.delete(d.id);
      d.error ? p.reject(new Error(`${p.method}: ${d.error.message}`)) : p.resolve(d.result);
    };
    return new Promise((ok, fail) => { this.ws.onopen = ok; this.ws.onerror = () => fail(new Error("CDP connect failed")); });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({id, method, params, sessionId}));
    return new Promise((resolve, reject) => this.pending.set(id, {resolve, reject, method}));
  }
}

export async function withBrowser(draw) {
  const chrome = await launch();
  const cdp = new CDP(chrome.url);
  try {
    await cdp.open();
    const {targetId} = await cdp.send('Target.createTarget', {url:'about:blank'});
    const {sessionId} = await cdp.send('Target.attachToTarget', {targetId, flatten:true});
    const send = (method, params) => cdp.send(method, params, sessionId);
    await send('Network.enable');
    await send('Network.setBlockedURLs', {urls:['*']});
    await draw(send);
  } finally {
    cdp.ws?.close();
    await chrome.done();
  }
}
