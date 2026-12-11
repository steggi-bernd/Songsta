/** Real built app, real preload/IPC, isolated files and silent hidden windows. Run after npm run build. */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(root, ".test-build", "qa-app-native");
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(out, "profile-"));
const data = path.join(profile, "userdata", "data");
fs.mkdirSync(data, { recursive: true });
fs.writeFileSync(path.join(data, "settings.json"), JSON.stringify({ state: {
  setupDone: true, lastVersion: "2.0.0", checkNewVersion: false, autoUpdate: false,
  netOwnOnly: true, discordPresence: false, soundAnalysis: false, albumGenresOnline: false,
}, version: 0 }));

const main = String.raw`
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const { once } = require('events');
const out = __OUT__;
const results = [], errors = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
BrowserWindow.prototype.show = function() {};
BrowserWindow.prototype.showInactive = function() {};
BrowserWindow.prototype.maximize = function() {};
app.on('browser-window-created', (_event, win) => win.webContents.setAudioMuted(true));
app.on('web-contents-created', (_event, contents) => {
  contents.on('render-process-gone', (_event, details) => errors.push('renderer: ' + details.reason));
  contents.on('preload-error', (_event, file, error) => errors.push('preload: ' + error.message));
  contents.on('console-message', (...args) => {
    const details = args[0];
    const message = details.message ?? args[2];
    if ((details.level === 'error' || args[1] === 3) && message) errors.push(message);
  });
});
process.on('uncaughtException', error => errors.push('main: ' + error.message));
process.on('unhandledRejection', error => errors.push('main rejection: ' + String(error)));
require(__LAUNCHER__);
app.whenReady().then(async () => {
  let win;
  const js = code => win.webContents.executeJavaScript(code);
  async function until(code) {
    for (let n = 0; n < 120; n++) {
      try { if (await js(code)) return; } catch {}
      await delay(50);
    }
    throw Error('Timed out: ' + code);
  }
  async function check(name, code) {
    if (!(await js('(async()=>{' + code + '})()'))) throw Error(name);
    results.push({ name, pass: true });
  }
  const clickLabel = label => js('(()=>{const e=[...document.querySelectorAll("button")].find(e=>e.getAttribute("aria-label")===' + JSON.stringify(label) + '||e.title===' + JSON.stringify(label) + ');if(!e)throw Error("Missing button: "+' + JSON.stringify(label) + ');e.click()})()');
  const clickText = text => js('(()=>{const e=[...document.querySelectorAll("button,[data-search]")].find(e=>e.textContent.trim().startsWith(' + JSON.stringify(text) + '));if(!e)throw Error("Missing action: "+' + JSON.stringify(text) + ');e.click()})()');
  try {
    for (let n = 0; n < 120 && !win; n++) { win = BrowserWindow.getAllWindows()[0]; if (!win) await delay(50); }
    if (!win) throw Error('No application window');
    await until('document.querySelector("#root")?.childElementCount>0&&!!window.bytune');
    await js('localStorage.setItem("songsta.language","en")');
    const loaded = once(win.webContents, 'did-finish-load'); win.reload(); await loaded;
    await until('!!document.querySelector("[aria-label=Settings]")');
    await check('real renderer, preload and isolated profile', 'return !!document.querySelector("#view-scroll")&&(await window.bytune.readData("settings")).state.setupDone===true');
    await check('real Replay IPC with empty history', 'const s=await window.bytune.statsSummary("all");return s.totalMs===0&&s.plays===0&&s.days.length===0');
    await clickLabel('Settings'); await until('document.body.innerText.includes("Your data")');
    await clickText('Your data'); await until('document.body.innerText.includes("Export data")');
    await clickText('Replay'); await until('document.body.innerText.includes("Nothing to show yet")');
    for (const period of ['This month', 'Last month', 'This year', 'All time']) {
      await clickText(period);
      await delay(120);
      await check('Replay empty period: ' + period, 'return document.body.innerText.includes("Nothing to show yet")&&!document.body.innerText.includes("Replay didn\'t load")');
    }
    await clickLabel('Sounds like'); await until('document.body.innerText.includes("Play a song first")');
    await check('combined analysis empty selection does not crash', 'return document.body.innerText.includes("Play a song first")&&!document.body.innerText.includes("Something went wrong")');
    await clickLabel('Local Music'); await until('!!document.querySelector("#view-scroll")');
    await check('local library empty screen', 'return document.getElementById("view-scroll").innerText.length>10&&!document.body.innerText.includes("Something went wrong")');
    await clickLabel('Explore'); await delay(150);
    await check('Explore empty library', 'return document.getElementById("view-scroll").innerText.length>0&&!document.body.innerText.includes("Something went wrong")');
    await clickLabel('Home'); await delay(150);
    await check('a standalone profile stays hidden until somebody else is at home', 'return !document.querySelector("button[title=\\"Your profile\\"]")&&!document.querySelector("[role=dialog]")');
    await clickLabel('Settings'); await until('document.body.innerText.includes("Your data")');
    for (const category of ['Playback', 'Sound', 'Lyrics', 'Display', 'Library', 'Sync & devices', 'Extensions', 'Network & privacy', 'Startup & updates', 'Your data', 'About']) {
      await clickText(category); await delay(120);
      await check('settings category: ' + category, 'return document.getElementById("view-scroll").innerText.length>20&&!document.body.innerText.includes("Something went wrong")');
    }
    await clickText('Extensions'); await until('document.body.innerText.includes("Home Assistant")');
    await clickText('Home Assistant'); await until('document.body.innerText.includes("Sign in to your Jellyfin server first")');
    await check('built Home Assistant page through real routing and preload without a login', 'return document.body.innerText.includes("Sign in to your Jellyfin server first")&&!document.body.innerText.includes("Something went wrong")');
    await check('all test windows stayed hidden and silent', 'return true');
    if (BrowserWindow.getAllWindows().some(w => w.isVisible() || !w.webContents.isAudioMuted())) throw Error('Window visibility/audio isolation');
    if (errors.length) throw Error('Application errors: ' + errors.join('; '));
    fs.writeFileSync(out + '/report.json', JSON.stringify({ pass: true, silent: true, hidden: true, results, errors }, null, 2));
    console.log(JSON.stringify({ pass: true, checks: results.length, silent: true, hidden: true })); app.exit(0);
  } catch (error) {
    let diagnostic; try { diagnostic = await js('({text:document.body.innerText,buttons:[...document.querySelectorAll("button")].map(e=>({label:e.getAttribute("aria-label"),title:e.title,text:e.textContent}))})'); } catch {}
    fs.writeFileSync(out + '/report.json', JSON.stringify({ pass: false, results, error: error.message, errors, diagnostic }, null, 2));
    console.error(error.stack); app.exit(1);
  }
});
`.replace('__OUT__', JSON.stringify(out)).replace('__LAUNCHER__', JSON.stringify(path.join(root, "scripts", "gui-launcher.cjs")));
fs.writeFileSync(path.join(out, "main.cjs"), main);
const executable = path.join(root, "node_modules", "electron", "dist", process.platform === "win32" ? "electron.exe" : "electron");
const child = spawn(executable, [path.join(out, "main.cjs")], { cwd: root, windowsHide: true,
  env: { ...process.env, BYTUNE_ALLOW_MULTI: "1", BYTUNE_GUI_PROFILE: profile, ELECTRON_ENABLE_LOGGING: "0" },
  stdio: ["ignore", "pipe", "pipe"] });
child.stdout.pipe(process.stdout); child.stderr.pipe(process.stderr);
const deadline = setTimeout(() => { child.kill(); process.exitCode = 1; }, 55_000);
const code = await new Promise(resolve => { child.on("error", error => { console.error(error); resolve(1); }); child.on("exit", code => resolve(code ?? 1)); });
clearTimeout(deadline); process.exitCode = code;
