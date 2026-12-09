import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";

const requireFromWebdriver = createRequire(new URL("../../../../webdriver-ts/package.json", import.meta.url));
const { chromium } = requireFromWebdriver("playwright");
const packageRoot = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const scratchRoot = fileURLToPath(new URL("../../../../tmp/", import.meta.url));
const fixture = fileURLToPath(new URL("./panels.tsx", import.meta.url));
const origin = "http://127.0.0.1";
const html = '<!doctype html><html lang="en"><title>Axiu panels</title><button type="button" id="outside">Outside</button><div id="host"></div></html>';

let browser;
let bundles;

before(async () => {
  await mkdir(scratchRoot, { recursive: true });
  const workdir = await mkdtemp(join(scratchRoot, "axiu-contract-"));
  try {
    // Run the normal production build with a consumer entry in a disposable copy.
    // The control is the identical TSX bundled by esbuild without the Axiu pass.
    const excluded = new Set([".git", "dist", "node_modules", "tests", "tmp"]);
    await cp(packageRoot, workdir, {
      recursive: true,
      filter: (source) => !excluded.has(relative(packageRoot, source).split(sep)[0]),
    });
    await symlink(join(packageRoot, "node_modules"), join(workdir, "node_modules"), "junction");
    await copyFile(fixture, join(workdir, "src/main.tsx"));

    const { outputFiles } = await build({
      absWorkingDir: workdir,
      entryPoints: ["src/main.tsx"],
      outfile: "dist/main.js",
      format: "esm",
      bundle: true,
      minify: true,
      write: false,
    });
    await promisify(execFile)("npm", ["run", "build-prod"], { cwd: workdir });
    bundles = [
      ["generic", outputFiles[0].text],
      ["production", await readFile(join(workdir, "dist/main.js"), "utf8")],
    ];
  } finally {
    await rm(workdir, { recursive: true, force: true });
  }

});

after(async () => {
  await browser?.close();
});

async function checkBoth({ scenario, expected, variants = bundles, chromiumArgs = [] }) {
  for (const [variant, bundle, markup = html] of variants) {
    if (process.env.CHROME_DUMP_BINARY) {
      assert.deepEqual(await dumpScenario({ scenario, bundle, markup, chromiumArgs }), expected, variant);
      continue;
    }
    const options = { executablePath: process.env.CHROME_BINARY, chromiumSandbox: true };
    const isolated = chromiumArgs.length ? await chromium.launch({ ...options, args: chromiumArgs }) : null;
    let context;
    try {
      const activeBrowser = isolated ?? (browser ??= await chromium.launch(options));
      context = await activeBrowser.newContext({ serviceWorkers: "block" });
      const moduleURL = `${origin}/${encodeURIComponent(variant)}.js`;
      await context.route("**/*", (route) => {
        switch (route.request().url()) {
          case `${origin}/`:
            return route.fulfill({ contentType: "text/html", body: markup });
          case moduleURL:
            return route.fulfill({ contentType: "text/javascript", body: bundle });
          default:
            return route.abort();
        }
      });

      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(origin);
      const actual = await page.evaluate(scenario, moduleURL);
      assert.deepEqual(errors, [], `${variant}: uncaught browser errors`);
      assert.deepEqual(actual, expected, variant);
    } finally {
      try {
        await context?.close();
      } finally {
        await isolated?.close();
      }
    }
  }
}

// One-shot Chrome exits on its own after taking the DOM snapshot. The scenario,
// bundles and assertions are shared with the Playwright route.
async function dumpScenario({ scenario, bundle, markup, chromiumArgs }) {
  const dir = await mkdtemp(join(scratchRoot, "axiu-chrome-"));
  try {
    const page = join(dir, "case.html");
    const moduleURL = `data:text/javascript;base64,${Buffer.from(bundle).toString("base64")}`;
    const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' data:">';
    await writeFile(page, markup.replace("<title>", `${csp}<title>`).replace("</html>", `<script>
      // Do not give a scenario that mounts on body any harness children to adopt.
      document.currentScript.remove();
      const errors = [];
      addEventListener("error", event => errors.push(event.message));
      (${scenario})(${JSON.stringify(moduleURL)}).then(actual => ({ actual }), error => ({ failure: String(error.stack) }))
        .then(result => {
          const report = document.createElement("pre");
          report.id = "result";
          report.textContent = encodeURIComponent(JSON.stringify({ ...result, errors }));
          document.body.append(report);
        });
    </script></html>`));
    const { stdout } = await promisify(execFile)(process.env.CHROME_DUMP_BINARY, [
      "--headless=new", "--disable-background-networking", "--disable-component-update", "--no-first-run",
      "--host-resolver-rules=MAP * ~NOTFOUND", `--user-data-dir=${join(dir, "profile")}`,
      ...chromiumArgs, "--virtual-time-budget=3000", "--dump-dom", pathToFileURL(page).href,
    ], { maxBuffer: 32 * 1024 * 1024 });
    const encoded = /<pre id="result">([^<]+)<\/pre>/.exec(stdout)?.[1];
    assert.ok(encoded, "Chrome did not capture a completed scenario");
    const { actual, failure, errors } = JSON.parse(decodeURIComponent(encoded));
    assert.equal(failure, undefined);
    assert.deepEqual(errors, []);
    return actual;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("Axiu active root: rejects a second mount without changing either destination", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { element, mount } } = await import(moduleURL);
      const host = document.querySelector("#host");
      const sibling = document.createElement("section");
      const existing = document.createElement("p");
      existing.textContent = "Existing";
      sibling.append(existing);
      host.after(sibling);

      let clicks = 0;
      mount("#host", () => element("button", { onclick: () => { clicks++; }, children: String(clicks) }));
      const button = host.querySelector("button");
      const observer = new MutationObserver(() => {});
      for (const target of [host, sibling]) {
        observer.observe(target, { subtree: true, childList: true, attributes: true, characterData: true });
      }
      let attemptedRenders = 0;
      const refused = [["same target", host], ["different target", sibling]].map(([label, target]) => {
        try {
          mount(target, () => {
            attemptedRenders++;
            return element("p", { children: "Replacement" });
          });
          return [label, false];
        } catch (error) {
          return [label, error instanceof Error];
        }
      });
      const mutations = observer.takeRecords().length;
      observer.disconnect();
      button.click();
      return { refused, attemptedRenders, mutations, firstStillActive: button === host.querySelector("button") && button.textContent === "1",
        siblingUntouched: sibling.firstElementChild === existing && existing.textContent === "Existing" };
    },
    expected: { refused: [["same target", true], ["different target", true]], attemptedRenders: 0, mutations: 0,
      firstStillActive: true, siblingUntouched: true },
  });
});

test("Axiu active root: rejects reentrant mount throughout initialization", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { element, mount, unmount, getAppState } } = await import(moduleURL);
      const sibling = document.createElement("section");
      const foreign = document.createElement("output");
      foreign.textContent = "Existing";
      sibling.append(foreign);
      document.body.append(sibling);
      let renders = 0;
      let boundary;
      const refused = [];
      const attempt = (source) => {
        if (boundary !== source) return;
        boundary = null;
        try {
          mount(sibling, () => { renders++; return element("output", { children: "Inner" }); });
          refused.push(false);
        } catch (error) {
          refused.push(error instanceof TypeError);
        }
      };
      customElements.define("ax-initializing-root", class extends HTMLElement {
        get firstChild() { attempt("firstChild"); return super.firstChild; }
        get childNodes() { attempt("childNodes"); return super.childNodes; }
      });
      const owned = [];
      for (const source of ["firstChild", "childNodes", "descriptor"]) {
        const host = document.createElement("ax-initializing-root");
        host.append(document.createElement("output"));
        document.body.append(host);
        const render = () => element("output", { children: "Outer" });
        boundary = source;
        let outerMounted = false;
        try {
          mount(host, { get type() { attempt("descriptor"); return render; }, props: {} });
          outerMounted = true;
        } catch (error) {
          if (!(error instanceof TypeError)) { throw error; }
        }
        const mounted = host.textContent;
        unmount();
        owned.push([outerMounted, mounted, host.textContent, getAppState() === null]);
      }
      return { refused, renders, owned, untouched: sibling.firstChild === foreign && foreign.textContent === "Existing" };
    },
    expected: { refused: [true, true, true], renders: 0,
      owned: Array.from({ length: 3 }, () => [true, "Outer", "", true]), untouched: true },
  });
});

test("Axiu active root: releases initialization after a throwing destination getter", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { element, mount, unmount, getAppState } } = await import(moduleURL);
      const failure = new Error("Initialization interrupted");
      let armed = true;
      customElements.define("ax-failing-root", class extends HTMLElement {
        get childNodes() { if (armed) throw failure; return super.childNodes; }
      });
      const host = document.createElement("ax-failing-root");
      const existing = document.createElement("output");
      existing.textContent = "Existing";
      host.append(existing);
      document.body.append(host);
      const entry = () => element("output", { children: "Recovered" });
      let propagated = false;
      try { mount(host, entry); } catch (error) { propagated = error === failure; }
      const released = getAppState() === null;
      const untouched = host.firstElementChild === existing && existing.textContent === "Existing";
      armed = false;
      mount(host, entry);
      const recovered = existing.parentNode === host && existing.textContent === "Recovered";
      unmount();
      return { propagated, released, untouched, recovered, removed: existing.parentNode === null };
    },
    expected: { propagated: true, released: true, untouched: true, recovered: true, removed: true },
  });
});

test("Axiu: publishes accumulated private writes in row order across updates and remount", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update, unmount }, receiveStatuses, statusView } = await import(moduleURL);
      const firstStatusHost = statusView();
      const first = [...firstStatusHost.querySelectorAll("article")];
      const observer = new MutationObserver(() => {});
      observer.observe(firstStatusHost, { subtree: true, characterData: true });
      receiveStatuses();
      await Promise.resolve();
      receiveStatuses();
      const beforeUpdate = first.map(row => row.textContent);
      update();
      const published = observer.takeRecords().map(record => first.indexOf(record.target.parentNode));
      receiveStatuses();
      update();
      observer.disconnect();
      const retained = first.every((node, i) => firstStatusHost.querySelectorAll("article")[i] === node);
      unmount();
      const secondStatusHost = statusView();
      const second = [...secondStatusHost.querySelectorAll("article")];
      return {
        beforeUpdate, published,
        first: first.map(row => row.textContent), second: second.map(row => row.textContent),
        retained,
      };
    },
    expected: { beforeUpdate: ["Ready", "Ready"], published: [0, 1],
      first: ["Ready???", "Ready!!!"], second: ["Ready???", "Ready!!!"], retained: true },
  });
});

test("Axiu: retains reconciliation when a consumer can read a collection through its view", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, EscapingList, mountEscapingList, recordEscapingWrite } = await import(moduleURL);
      mountEscapingList();
      const row = document.querySelector("#host article");
      recordEscapingWrite();
      update();
      const described = EscapingList();
      described.props["ax-for"][0].label = "Changed outside the mounted view";
      update();
      return { text: row.textContent, retained: row === document.querySelector("#host article") };
    },
    expected: { text: "Changed outside the mounted view", retained: true },
  });
});

test("Axiu: publishes in-place writes from an ancestor directive without replacing rows", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, directiveWriteList, recordExposedWrite } = await import(moduleURL);
      const { state, host } = directiveWriteList();
      const rows = () => [...host.querySelectorAll("article")];
      const initial = rows();
      const read = () => rows().map(row => row.textContent);
      recordExposedWrite();
      update();
      const moduleWrite = read();
      state.rename = true;
      update();
      return { moduleWrite, directiveWrite: read(), retained: rows().every((row, i) => row === initial[i]) };
    },
    expected: { moduleWrite: ["Renamed in the module", "Second"],
      directiveWrite: ["Renamed in the module", "Renamed through the directive"], retained: true },
  });
});

test("Axiu: publishes calculated-index writes once per affected row in list order", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, appendReadings, readingPanel, renameReading } = await import(moduleURL);
      const { readingHost } = readingPanel();
      const rows = [...readingHost.querySelectorAll("article")];
      const observer = new MutationObserver(() => {});
      observer.observe(readingHost, { subtree: true, characterData: true });
      appendReadings([3, 1, 3]);
      const nextIndex = renameReading(1);
      const before = rows.map(row => row.textContent);
      update();
      const order = observer.takeRecords().map(record => rows.indexOf(record.target.parentNode));
      update();
      const repeated = observer.takeRecords().length;
      observer.disconnect();
      return { nextIndex, before, order, repeated, after: rows.map(row => row.textContent),
        retained: rows.every((row, i) => row === readingHost.querySelectorAll("article")[i]) };
    },
    expected: { nextIndex: 2, before: ["North", "South", "West"], order: [0, 1, 2], repeated: 0,
      after: ["North!", "Revised", "West!!"], retained: true },
  });
});

test("Axiu: preserves calculated-index coercion and publishes writes made before an error", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, appendReadings, readingPanel, renameReading, noteReading } = await import(moduleURL);
      const { readingHost } = readingPanel();
      const rows = [...readingHost.querySelectorAll("article")];
      appendReadings([1]);
      let conversions = 0;
      let during;
      renameReading({ valueOf() {
        conversions++;
        update();
        during = rows.map(row => row.textContent);
        return 1;
      } });
      let error;
      try { appendReadings([3, 4]); } catch (failure) { error = failure.name; }
      update();
      const afterError = rows.map(row => row.textContent);
      let propertyConversions = 0;
      noteReading({ [Symbol.toPrimitive](hint) {
        propertyConversions++;
        if (hint !== "string") throw new Error("Expected a property key");
        return "0";
      } });
      update();
      return { conversions, propertyConversions, during, error, afterError, after: rows.map(row => row.textContent),
        retained: rows.every((row, i) => row === readingHost.querySelectorAll("article")[i]) };
    },
    expected: { conversions: 1, propertyConversions: 1, during: ["North!", "South", "West"], error: "TypeError",
      afterError: ["North!", "Revised", "West!"], after: ["North!?", "Revised", "West!"], retained: true },
  });
});

test("Axiu: reconciles unapplied in-place edits when a selection event follows", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountPanels } = await import(moduleURL);
      const { state } = mountPanels({ target: "#host" });
      const buttons = () => [...document.querySelectorAll("[data-panel]")];
      const [first, removed, third] = buttons();
      const [one, , three] = state.panels;

      // These edits are outside the compiled consumer. The event alone cannot describe them.
      state.panels.splice(0, state.panels.length, three, one);
      three.label = "Renamed";
      state.notice = "Revised";
      third.querySelector("span").click();

      const [newFirst, newSecond] = buttons();
      return {
        order: buttons().map((node) => node.dataset.panel),
        selection: buttons()
          .filter((node) => node.getAttribute("aria-pressed") === "true")
          .map((node) => node.dataset.panel),
        retained: newFirst === third && newSecond === first,
        detached: !removed.isConnected,
        removedLabel: removed.querySelector("span")?.textContent ?? null,
        label: newFirst.textContent,
        notices: [
          document.querySelector("#local-notice").textContent,
          document.querySelector("#summary-notice").textContent,
        ],
      };
    },
    expected: {
      order: ["3", "1"],
      selection: ["3"],
      retained: true,
      detached: true,
      removedLabel: "Panel 2",
      label: "Renamed",
      notices: ["Revised", "Revised"],
    },
  });
});

test("Axiu: keeps keyed identity within a sibling scope and remounts retired or changed types", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountPanels } = await import(moduleURL);
      const { state } = mountPanels({ target: document.querySelector("#host") });
      const panel = (id) => document.querySelector(`[data-panel="${id}"]`);
      const first = panel(1);
      const retired = panel(2);
      const third = panel(3);
      const detail = document.querySelector("#details p");
      const keysStayedPrivate = [first, retired, detail].every((node) => !node.hasAttribute("key"));
      const valid = state.panels;
      // One fewer entry does not prove that the new keys are a subsequence.
      state.panels = [{ id: 1, label: "Would change the DOM" }, { id: 1, label: "Duplicate" }];
      let rejectedDuplicate = false;
      try {
        update();
      } catch (error) {
        rejectedDuplicate = error instanceof TypeError;
      }
      const duplicateLeftRowsIntact = panel(1) === first && panel(2) === retired && panel(3) === third && first.textContent === "Panel 1";
      state.panels = valid;

      state.panels.splice(1, 1);
      state.panels[1].label = "Edited before removal";
      third.click();
      const removed = !retired.isConnected && panel(2) === null;
      const appliedSurvivor = panel(3) === third && third.textContent === "Edited before removal" && third.getAttribute("aria-pressed") === "true";

      state.panels.push({ id: 2, label: "New panel" });
      state.active = 2;
      state.details[0].article = true;
      update();
      const replacement = panel(2);
      const nextDetail = document.querySelector("#details article");
      const mountedSelected = replacement.getAttribute("aria-pressed");
      first.click();
      const deselected = replacement.getAttribute("aria-pressed") === "false";
      replacement.click();

      return {
        keysStayedPrivate,
        rejectedDuplicate,
        duplicateLeftRowsIntact,
        removed,
        appliedSurvivor,
        replacement: replacement !== retired && !retired.isConnected && replacement.isConnected,
        replacementLabel: replacement.textContent,
        mountedSelected,
        replacementSelects: deselected && replacement.getAttribute("aria-pressed") === "true",
        typeChanged: nextDetail !== null && !detail.isConnected,
        otherScopeRetained: panel(1) === first,
      };
    },
    expected: {
      keysStayedPrivate: true,
      rejectedDuplicate: true,
      duplicateLeftRowsIntact: true,
      removed: true,
      appliedSurvivor: true,
      replacement: true,
      replacementLabel: "New panel",
      mountedSelected: "true",
      replacementSelects: true,
      typeChanged: true,
      otherScopeRetained: true,
    },
  });
});

test("Axiu: delegates to the mount target and drops superseded event callbacks", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountPanels } = await import(moduleURL);
      const host = document.querySelector("#host");
      const outside = document.querySelector("#outside");
      const { state } = mountPanels({ target: host });
      const action = host.querySelector("#action");
      const total = () => Number(host.querySelector("#total").textContent);
      action.querySelector("span").click();
      const first = total();

      // Observe the native event during dispatch without prescribing capture or bubble at host.
      let nativeEvent;
      let delegatedToHost = false;
      document.addEventListener("click", (event) => (nativeEvent = event), { capture: true, once: true });
      state.action = () => {
        delegatedToHost = nativeEvent?.currentTarget === host;
        state.total += 10;
      };
      update();
      host.querySelector("#action span").click();
      const replaced = total();
      state.action = null;
      update();
      host.querySelector("#action span").click();
      const removed = total();
      host.querySelector("#other-action").click();
      const other = total();
      outside.click();

      return { delegatedToHost, first, replaced, removed, other, outsideUnchanged: total() === other && outside.isConnected };
    },
    expected: {
      delegatedToHost: true,
      first: 1,
      replaced: 11,
      removed: 11,
      other: 111,
      outsideUnchanged: true,
    },
  });
});

test("Axiu: clears a keyed list without reviving retired handlers or removing foreign children", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountPanels } = await import(moduleURL);
      const host = document.querySelector("#host");
      const { state } = mountPanels({ target: host });
      const list = host.querySelector("#panels");
      const secondary = host.querySelector("#secondary-panels button");
      const retired = list.children[1];
      state.panels = [];
      update();
      const cleared = !list.firstChild && !retired.isConnected && retired.textContent === "Panel 2";
      secondary.click();

      state.panels.push({ id: 2, label: "Replacement" }, { id: 3, label: "Other" });
      update();
      const [replacement, moved] = list.children;
      replacement.click();
      const newHandlerWorks = replacement !== retired && state.active === 2;

      // Equal direct-child count no longer proves ownership. The removed row can still bubble to host.
      const foreign = document.createElement("em");
      moved.replaceWith(foreign);
      host.append(moved, retired);
      state.panels = [];
      state.active = 0;
      update();
      moved.click();
      retired.click();
      secondary.click();
      state.secondaryPanels = [];
      update();
      host.append(secondary);
      secondary.click();
      host.querySelector("#other-action").click();
      return {
        cleared, newHandlerWorks,
        foreignSurvives: foreign.parentNode === list && list.childNodes.length === 1,
        callbacksRetired: state.active === 0,
        secondaryHandlerRetiredOnlyOnOwnClear: state.secondaryClicks === 2,
        otherHandlerWorks: state.total === 100,
      };
    },
    expected: { cleared: true, newHandlerWorks: true, foreignSurvives: true, callbacksRetired: true,
      secondaryHandlerRetiredOnlyOnOwnClear: true, otherHandlerWorks: true },
  });
});

test("Axiu unmount: keeps retired delegated callbacks inert after remount", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { unmount, update }, mountPanels } = await import(moduleURL);
      const host = document.querySelector("#host");
      const foreign = document.createElement("button");
      let foreignClicks = 0;
      host.addEventListener("click", (event) => {
        if (event.target === foreign) {
          foreignClicks++;
        }
      });
      const { state } = mountPanels({ target: host });
      // Children added after the initial reconciliation remain foreign to Axiu.
      host.prepend(foreign);
      const oldRoot = host.querySelector("main");
      const oldRow = oldRoot.querySelector('[data-panel="2"]');
      const tail = document.createTextNode("Foreign text");
      host.append(tail);

      oldRow.click();
      const oldHandlerWasActive = state.active === 2;
      unmount();
      const ownedNodesRemoved = !oldRoot.isConnected && !oldRow.isConnected;
      state.active = 0;
      state.notice = "Retired edit";
      unmount();
      update();
      const foreignNodesRetained = host.childNodes.length === 2 && host.firstChild === foreign && host.lastChild === tail;
      foreign.click();

      const fresh = mountPanels({ target: "#host" });
      const freshRoot = host.querySelector("main");
      const freshRow = freshRoot.querySelector('[data-panel="2"]');
      const remountReconciled = !foreign.isConnected && !tail.isConnected;

      // Bring the original row back into the native propagation path, without mounting it in Axiu.
      host.append(oldRow);
      oldRow.click();
      oldRow.remove();
      freshRow.click();
      return {
        oldHandlerWasActive, ownedNodesRemoved, foreignNodesRetained, foreignClicks, remountReconciled,
        oldHandlerRetired: state.active === 0,
        freshRootRetained: freshRoot !== oldRoot && freshRoot.parentNode === host && host.querySelectorAll("main").length === 1,
        freshRowWorks: freshRow !== oldRow && fresh.state.active === 2 && freshRow.getAttribute("aria-pressed") === "true",
      };
    },
    expected: {
      oldHandlerWasActive: true, ownedNodesRemoved: true, foreignNodesRetained: true, foreignClicks: 1, remountReconciled: true,
      oldHandlerRetired: true, freshRootRetained: true, freshRowWorks: true,
    },
  });
});

test("Axiu unmount: runs cleanup once without reviving the root from a cleanup callback", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { unmount, update }, mountUnmountResources } = await import(moduleURL);
      let cleanupAttempts = 0;
      const { ref, lifecycle, refEvents, observer, counts } = mountUnmountResources({
        target: "#host",
        onCleanup: () => {
          if (++cleanupAttempts === 1) {
            update();
            unmount();
          }
        },
      });
      const host = document.querySelector("#host");
      const root = host.querySelector("#unmount-resources");
      const sibling = host.querySelector("#unmount-resources-sibling");
      const foreign = document.createTextNode("Foreign text");
      sibling.before(foreign);
      root.setAttribute("data-probe", "before");
      const observerWasActive = observer.takeRecords().length > 0;
      const objectRefWasAttached = ref.current === root;
      const refBefore = refEvents.splice(0);
      const rendersBefore = counts().renders;

      unmount();
      const detachedOnReturn = !root.isConnected && !sibling.isConnected && host.querySelector("#unmount-resources") === null;
      const foreignRetained = host.childNodes.length === 1 && host.firstChild === foreign;
      const phasesOnReturn = lifecycle.splice(0);
      const refOnReturn = refEvents.splice(0).sort();
      const releasesOnReturn = counts().releases;
      const objectRefCleared = ref.current === null;
      root.setAttribute("data-probe", "after");
      const observerStopped = observer.takeRecords().length === 0;
      unmount();
      update();

      return {
        observerWasActive, observerStopped, objectRefWasAttached, objectRefCleared,
        refBefore, refOnReturn, phasesOnReturn, releasesOnReturn, detachedOnReturn, foreignRetained, cleanupAttempts,
        repeatedCallsWereInert: counts().renders === rendersBefore && counts().releases === releasesOnReturn &&
          lifecycle.length === 0 && refEvents.length === 0 && host.querySelector("#unmount-resources") === null,
      };
    },
    expected: {
      observerWasActive: true, observerStopped: true, objectRefWasAttached: true, objectRefCleared: true,
      refBefore: ["attach"], refOnReturn: ["detach", "release"], releasesOnReturn: 1, detachedOnReturn: true,
      phasesOnReturn: [["child cleanup", true], ["parent cleanup", true], ["child remove", false], ["parent remove", false]],
      foreignRetained: true, cleanupAttempts: 1, repeatedCallsWereInert: true,
    },
  });
});

for (const phase of ["patch", "commit", "event"]) {
  test(`Axiu unmount: completes a request from ${phase} in the same turn without restarting the update`, async () => {
    await checkBoth({
      scenario: async (moduleURL) => {
        const { capabilityRuntime: { unmount, update }, mountUnmountRequest } = await import(moduleURL);
        const host = document.querySelector("#host");
        const phase = host.dataset.phase;
        let requests = 0;
        const { state } = mountUnmountRequest({
          target: "#host",
          phase,
          request: () => {
            if (++requests === 1) {
              if (phase !== "event") {
                // Queue another pass while the current update is active.
                update();
              }
              unmount();
            }
          },
        });
        const root = host.querySelector("#unmount-request");
        const rendersBefore = state.renders;
        state.armed = true;
        if (phase === "event") {
          root.querySelector("button").click();
        } else {
          update();
        }
        return {
          requests, extraRenders: state.renders - rendersBefore, commitResourceOpen: state.commitResourceOpen,
          detachedOnReturn: !root.isConnected && !host.hasChildNodes(),
        };
      },
      variants: bundles.map(([variant, bundle]) => [variant, bundle, html.replace('id="host"', `id="host" data-phase="${phase}"`)]),
      expected: {
        requests: 1, extraRenders: phase === "event" ? 0 : 1, commitResourceOpen: false, detachedOnReturn: true,
      },
    });
  });
}

test("Axiu: propagates a delegated edit to both the field and its summary", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountPanels } = await import(moduleURL);
      mountPanels({ target: "#host" });
      const local = document.querySelector("#local-notice");
      const summary = document.querySelector("#summary-notice");
      const detail = document.querySelector("#details p");
      const snapshot = () => [local.textContent, summary.textContent, detail.textContent];
      const before = snapshot();
      document.querySelector("#publish").click();
      return { before, after: snapshot(), retained: local.isConnected && summary.isConnected && detail.isConnected };
    },
    expected: {
      before: ["Draft", "Draft", "Detail: Draft"],
      after: ["Published", "Published", "Detail: Published"],
      retained: true,
    },
  });
});

test("Axiu: delegates to the current ancestor handler after a synchronous update", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountDelegatedSwitch } = await import(moduleURL);
      mountDelegatedSwitch("#host");
      document.querySelector("#delegate-switch").click();
      return Number(document.querySelector("#delegate-bubbles").textContent);
    },
    expected: 1,
  });
});

test("Axiu: dispatches with the applied row and reads its properties and methods at click time", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { unmount, update }, mountRowsWithLocalReceiver, mountSharedRows } = await import(moduleURL);
      const host = document.querySelector("#host");
      const { state } = mountSharedRows("#host");
      const list = host.querySelector("#shared-rows");
      const [first, second] = list.children;
      const button = first.firstElementChild;
      const old = state.panels[0];
      state.panels[0] = { id: old.id, label: "Replacement" };
      button.click(); // No update yet: the old callback still owns the old row.
      const retained = list.firstElementChild === first && first.firstElementChild === button;
      const replacedText = button.textContent;
      state.panels[0].label = "Late edit";
      state.record = function (label) {
        this.log.push(`current:${label}`);
        state.panels[0] = { id: old.id, label: "Ancestor edit" };
        update();
      };
      button.click();
      const textAfterDispatch = button.textContent;

      state.panels.pop();
      update();
      host.append(second);
      second.firstElementChild.click();

      state.panels = [];
      update();
      const cleared = !list.firstChild;
      host.append(first);
      button.click();
      // A fixed row can also be a primitive with a member key. Zero signs remain observable.
      const record = state.record;
      const log = state.log.slice();
      let signedZero;
      Object.defineProperties(Number.prototype, {
        id: { configurable: true, value: 3 },
        label: { configurable: true, get() { return Object.is(this.valueOf(), -0) ? "negative" : "positive"; } },
      });
      try {
        state.record = function (label) { signedZero = label; };
        state.panels = [-0];
        update();
        const zero = list.firstElementChild;
        state.panels[0] = +0;
        update();
        zero.firstElementChild.click();
        signedZero = { retained: list.firstElementChild === zero, label: signedZero };
      } finally {
        delete Number.prototype.id;
        delete Number.prototype.label;
        state.record = record;
      }
      unmount();
      const other = document.createElement("div");
      host.after(other);
      const { seen, advance } = mountRowsWithLocalReceiver(other);
      const localButton = other.querySelector("button");
      localButton.click();
      advance();
      localButton.click();
      return { retained, replacedText, textAfterDispatch, cleared, log, seen, signedZero };
    },
    expected: {
      retained: true,
      replacedText: "Replacement",
      textAfterDispatch: "Ancestor edit",
      cleared: true,
      log: ["original:First", "inspect:First", "current:Late edit", "inspect:Ancestor edit"],
      seen: ["1:Current", "2:Current"],
      signedZero: { retained: true, label: "positive" },
    },
  });
});

test("Axiu: compiled list edits and moves preserve retained rows and reject a conflicting append", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountSharedRows } = await import(moduleURL);
      const { state } = mountSharedRows("#host");
      const list = document.querySelector("#shared-rows");
      const originals = Array.from(list.children);
      const labels = () => Array.from(list.children, (row) => row.textContent);
      state.panels[0].label = "Changed before append";
      state.panels.push({ id: 2, label: "Conflicting key" });
      let rejected = false;
      try { update(); } catch (error) { rejected = error instanceof TypeError; }
      const intact = list.children.length === 2 && list.firstElementChild === originals[0] && labels()[0] === "First";
      state.panels.pop();
      state.panels.push({ id: 8, label: "Third" }, { id: 4, label: "Fourth" }, { id: 9, label: "Fifth" });
      update();
      const appended = list.children[0] === originals[0] && list.children[1] === originals[1] && labels();
      const mounted = Array.from(list.children);
      [state.panels[0], state.panels[4]] = [state.panels[4], state.panels[0]];
      state.panels[2].label = "Edited during move";
      update();
      const moved = [4, 1, 2, 3, 0].every((prior, i) => list.children[i] === mounted[prior]) && labels();
      state.panels.reverse();
      update();
      const reversed = [0, 3, 2, 1, 4].every((prior, i) => list.children[i] === mounted[prior]) && labels();
      state.panels.splice(1, 1);
      update();
      [state.panels[0], state.panels[3]] = [state.panels[3], state.panels[0]];
      update();
      const movedAfterRemoval = [4, 2, 1, 0].every((prior, i) => list.children[i] === mounted[prior]) && labels();
      return { rejected, intact, appended, moved, reversed, movedAfterRemoval };
    },
    expected: {
      rejected: true,
      intact: true,
      appended: ["Changed before append", "Second", "Third", "Fourth", "Fifth"],
      moved: ["Fifth", "Second", "Edited during move", "Fourth", "Changed before append"],
      reversed: ["Changed before append", "Fourth", "Edited during move", "Second", "Fifth"],
      movedAfterRemoval: ["Fifth", "Edited during move", "Second", "Changed before append"],
    },
  });
});

test("Axiu: isolated selection leaves unrelated panel DOM untouched", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountPanels } = await import(moduleURL);
      const { state } = mountPanels({ target: "#host", size: 10_000 });
      const region = document.querySelector("#panels");
      const select = (id) => region.querySelector(`[data-panel="${id}"]`).click();
      const selected = () => [...region.querySelectorAll('[aria-pressed="true"]')].map((node) => node.dataset.panel);
      const initial = selected();
      state.active = 10_001;
      update();
      const absent = selected();

      // This bounds DOM effects, not how many entries JavaScript read.
      const observer = new MutationObserver(() => {});
      observer.observe(region, { attributes: true, characterData: true, childList: true, subtree: true });
      const touched = () => {
        const ids = observer.takeRecords().map(({ target }) => {
          const element = target instanceof Element ? target : target.parentElement;
          return element?.closest("[data-panel]")?.dataset.panel ?? "region";
        });
        return [...new Set(ids)].sort();
      };

      select(2);
      const fromAbsent = { selected: selected(), touched: touched() };
      select(9_999);
      const fromMounted = { selected: selected(), touched: touched() };
      select(9_999);
      const unchanged = { selected: selected(), touched: touched() };
      observer.disconnect();
      return { initial, absent, fromAbsent, fromMounted, unchanged };
    },
    expected: {
      initial: ["1"],
      absent: [],
      fromAbsent: { selected: ["2"], touched: ["2"] },
      fromMounted: { selected: ["9999"], touched: ["2", "9999"] },
      unchanged: { selected: ["9999"], touched: [] },
    },
  });
});

test("Axiu: updates selection across immutable regions when it comes from a value or getter", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountFrozenPanels } = await import(moduleURL);
      const { state } = mountFrozenPanels({ target: "#host", size: 10_000 });
      const chosen = (scope, attr) => document.querySelector(`${scope} [aria-current=true]`)?.getAttribute(attr) ?? null;
      const visible = () => [chosen("#frozen-panels", "data-panel"), chosen("#frozen-summary", "data-summary")];
      const initial = visible();
      const panel = document.querySelector("[data-panel='2']");
      const summary = document.querySelector("[data-summary='2']");
      const activate = document.querySelector("#activate");
      state.requested = 2;
      activate.click();
      const both = visible();
      state.requested = 9_999;
      activate.click();
      const panelOnly = visible();
      let reads = 0;
      Object.defineProperty(state, "active", { get: () => { reads++; return 2; } });
      update();
      return {
        initial, both, panelOnly, accessorSelection: visible(), reads,
        samePanel: document.querySelector("[data-panel='2']") === panel,
        sameSummary: document.querySelector("[data-summary='2']") === summary,
      };
    },
    expected: {
      initial: [null, null], both: ["2", "2"], panelOnly: ["9999", null], accessorSelection: ["2", "2"], reads: 10_002,
      samePanel: true, sameSummary: true,
    },
  });
});

test("Axiu: preserves the final class when JSX attributes share a DOM target", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountPanelsWithCompetingClasses } = await import(moduleURL);
      mountPanelsWithCompetingClasses("#host");
      const panels = () => [...document.querySelectorAll("#aliases article, #case-variants article, #static-class article")];
      const mounted = panels();
      const classes = () => panels().map((panel) => panel.className);
      const initial = classes();
      const switchPanel = document.querySelector("#switch-panel");
      switchPanel.click();
      const afterSelection = classes();
      switchPanel.click();
      return { initial, afterSelection, afterReturn: classes(), retained: panels().every((panel, i) => panel === mounted[i]) };
    },
    expected: {
      initial: ["compact", "wide", "compact", "wide", "persistent", "persistent"],
      afterSelection: ["compact", "wide", "compact", "wide", "persistent", "persistent"],
      afterReturn: ["compact", "wide", "compact", "wide", "persistent", "persistent"],
      retained: true,
    },
  });
});

test("Axiu: binds nested nodes across static gaps and text between siblings", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountNestedPanels } = await import(moduleURL);
      const { panels, seen } = mountNestedPanels("#host");
      const rows = () => [...document.querySelectorAll("#host article")];
      const [first, second] = rows();
      const label = second.querySelector("div span");
      const legacyText = () => rows().map(row => row.getAttribute("k-text"));
      const initialLegacyText = legacyText();

      panels[1].label = "Revised";
      panels.reverse();
      update();
      second.querySelector("a").click();

      return {
        initialLegacyText, updatedLegacyText: legacyText(),
        retained: rows()[0] === second && rows()[1] === first && second.querySelector("div span") === label,
        links: rows().map((row) => [row.querySelector("a").dataset.open, row.querySelector("a").textContent]),
        labels: rows().map((row) => [row.querySelector("div").textContent, row.querySelector("footer").textContent]),
        staticText: second.querySelector("aside").textContent,
        seen,
      };
    },
    expected: { initialLegacyText: ["First", "Second"], updatedLegacyText: ["Revised", "First"],
      retained: true, links: [["2", "Revised"], ["1", "First"]],
      labels: [["Revised / 2", "Label:Revised"], ["First / 1", "Label:First"]], staticText: "Static note", seen: [2] },
  });
});

test("Axiu: prepares clones without exposing placeholders or changing classes", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountPreparedRows } = await import(moduleURL);
      const { rows } = mountPreparedRows("#host");
      const articles = [...document.querySelectorAll("article")];
      const initial = [articles[0].firstChild.hasChildNodes(), articles[1].querySelector("b")?.textContent,
        articles[2].firstChild.textContent, ...articles.map(row => row.getAttribute("class")),
        articles[0].querySelector("aside").hasAttribute("class")];
      rows[0].content = "Aparece";
      rows[0].selected = true;
      rows[1].content = undefined;
      rows[1].selected = false;
      update();
      return { initial, retained: articles.every((row, i) => document.querySelectorAll("article")[i] === row),
        later: [articles[0].firstChild.textContent, articles[0].getAttribute("class"),
          articles[1].firstChild.hasChildNodes(), articles[1].getAttribute("class"),
          articles[1].querySelector("aside").hasAttribute("class")] };
    },
    expected: { initial: [false, "Detalle", "Texto", "", "danger", "", false], retained: true,
      later: ["Aparece", "danger", false, "", false] },
  });
});

test("Axiu: stops remaining props after a directive returns false without blocking children", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountDirectiveGate } = await import(moduleURL);
      const { state } = mountDirectiveGate("#host");
      const panel = document.querySelector("#directive-gate");
      const read = () => ({
        before: panel.getAttribute("data-before"),
        followed: panel.getAttribute("data-followed"),
        after: panel.getAttribute("data-after"),
        child: panel.querySelector("span").textContent,
      });
      const mounted = read();
      state.label = "Still blocked";
      update();
      const blocked = read();
      state.blocked = false;
      state.label = "Open";
      update();
      return { mounted, blocked, open: read() };
    },
    expected: {
      mounted: { before: "Initial", followed: null, after: null, child: "Initial" },
      blocked: { before: "Still blocked", followed: null, after: null, child: "Still blocked" },
      open: { before: "Open", followed: "Open", after: "Open", child: "Open" },
    },
  });
});

test("Axiu: skips a kept subtree and commits lifecycle effects when its token changes", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountLifecyclePanel } = await import(moduleURL);
      const { state, events } = mountLifecyclePanel("#host");
      const panel = document.querySelector("#lifecycle-panel");
      const mounted = events.splice(0);

      state.revision = "Skipped";
      state.expanded = true;
      update();
      const kept = {
        events: events.splice(0),
        revision: panel.getAttribute("data-revision"),
        children: panel.childElementCount,
        summary: document.querySelector("#lifecycle-summary").textContent,
      };

      state.keep++;
      state.revision = "Applied";
      update();
      const cleanupsBeforeUpdate = events.splice(0);
      const updateEffect = cleanupsBeforeUpdate.pop() ?? null;
      const retained = document.querySelector("#lifecycle-panel") === panel;

      state.visible = false;
      update();
      const cleanupsBeforeRemove = events.splice(0);
      const remove = cleanupsBeforeRemove.pop()?.slice(0, 2) ?? null;
      const detached = !panel.isConnected && document.querySelector("#lifecycle-panel") === null;
      update();

      return { mounted, kept, retained, cleanupsBeforeUpdate: cleanupsBeforeUpdate.sort(), update: updateEffect,
        cleanupsBeforeRemove: cleanupsBeforeRemove.sort(), remove, detached, repeatedRemoval: events };
    },
    expected: {
      mounted: [["create", true, "Draft", "", "Draft", null]],
      kept: { events: [], revision: "Draft", children: 0, summary: "Skipped" },
      retained: true,
      cleanupsBeforeUpdate: [
        ["cleanup", true, "Draft", "", null, null],
        ["release-create", true, "Draft", "", null, null],
      ],
      update: ["update", true, "Applied", "FirstSecond", "Applied", "Draft"],
      cleanupsBeforeRemove: [
        ["cleanup", true, "Applied", "FirstSecond", null, null],
        ["release-update", true, "Applied", "FirstSecond", null, null],
      ],
      remove: ["remove", false],
      detached: true,
      repeatedRemoval: [],
    },
  });
});

test("Axiu: reorders keyed nodes without remounting and retires subtrees in postorder", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountLifecycleRows } = await import(moduleURL);
      const { state, events } = mountLifecycleRows("#host");
      const list = document.querySelector("#lifecycle-rows");
      const [first, second] = list.children;
      const mounted = events.splice(0).sort(([a], [b]) => a - b);

      state.rows.reverse();
      update();
      const reordered = list.children[0] === second && list.children[1] === first;
      // A retained row may be patched. Reordering itself must not retire or create it.
      const remounts = events.splice(0).filter(([, phase]) => phase === "create" || phase.startsWith("remove-"));

      state.rows.pop();
      update();
      const retired = events.splice(0).filter(([id]) => id === 1);
      const survivor = list.children.length === 1 && list.firstElementChild === second;

      state.rows = [];
      update();
      return { mounted, reordered, remounts, retired, survivor, cleared: !list.firstElementChild, clearedEvents: events };
    },
    expected: {
      mounted: [[1, "create", true, true], [2, "create", true, true]],
      reordered: true,
      remounts: [],
      retired: [
        [1, "cleanup-child", true, true], [1, "cleanup-row", true, true],
        [1, "remove-child", false, false], [1, "remove-row", false, false],
      ],
      survivor: true,
      cleared: true,
      clearedEvents: [
        [2, "cleanup-child", true, true], [2, "cleanup-row", true, true],
        [2, "remove-child", false, false], [2, "remove-row", false, false],
      ],
    },
  });
});

test("Axiu: applies a registered ax- directive before child reconciliation on every patch", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountDirectiveFormatter } = await import(moduleURL);
      const { state, previous } = mountDirectiveFormatter("#host");
      const output = document.querySelector("#directive-format");
      const read = () => ({
        text: output.textContent,
        formatted: output.querySelector("strong") !== null,
        applied: output.getAttribute("data-format-applied"),
        attr: output.getAttribute("data-formatted"),
        legacy: output.getAttribute("k-contract-format"),
        leaked: output.hasAttribute("ax-contract-format"),
      });
      const mounted = read();
      state.label = "Skipped";
      update();
      const kept = read();
      state.keep++;
      state.label = "Ready";
      update();
      return { mounted, kept, updated: read(), previous, retained: document.querySelector("#directive-format") === output };
    },
    expected: {
      mounted: { text: "#Draft", formatted: true, applied: "#Draft", attr: "#Draft", legacy: "Draft", leaked: false },
      kept: { text: "#Draft", formatted: true, applied: "#Draft", attr: "#Draft", legacy: "Draft", leaked: false },
      updated: { text: "#Ready", formatted: true, applied: "#Ready", attr: "#Ready", legacy: "Ready", leaked: false },
      previous: [[true, null, null], [false, "Draft", "#Draft"]],
      retained: true,
    },
  });
});

test("Axiu: honors a directive that replaces the renderer of a compiled list", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountDirectiveRepeater } = await import(moduleURL);
      const { state } = mountDirectiveRepeater("#host");
      const rows = () => [...document.querySelectorAll("#directive-repeater li")];
      const initial = rows();
      const read = () => rows().map(row => row.textContent);
      const mounted = read();
      state.mode = "copy";
      update();
      const copied = read();
      state.mode = "edited";
      update();
      const edited = read();
      state.mode = "original";
      update();
      return { mounted, copied, edited, restored: read(), retained: rows().every((row, i) => row === initial[i]) };
    },
    expected: {
      mounted: ["First", "Second"], copied: ["copy: First", "copy: Second"],
      edited: ["edited: First", "edited: Second"], restored: ["First", "Second"], retained: true,
    },
  });
});

test("Axiu: reconciles the collection replaced by a directive and reports the last applied rows", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountDirectiveFilteredList } = await import(moduleURL);
      const { state, previous } = mountDirectiveFilteredList("#host");
      const rows = () => [...document.querySelectorAll("#directive-filter li")];
      const [first, second, third] = rows();
      const read = () => rows().map(row => row.textContent);
      state.exclude = 2;
      update();
      const filtered = read();
      const removed = !second.isConnected;
      const retained = rows()[0] === first && rows()[1] === third;
      state.exclude = 1;
      update();
      return { filtered, removed, retained, updated: read(), thirdRetained: rows()[1] === third, previous };
    },
    expected: { filtered: ["First", "Third"], removed: true, retained: true, updated: ["Second", "Third"],
      thirdRetained: true, previous: [[1, 2, 3], [1, 3]] },
  });
});

test("Axiu: removes attributes written before a late directive registration", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountLateDirective } = await import(moduleURL);
      const { state, register } = mountLateDirective("#host");
      const omitted = document.querySelector("#directive-omitted");
      const consumed = document.querySelector("#directive-consumed");
      const mounted = [omitted.getAttribute("ax-contract-late"), consumed.getAttribute("ax-contract-late-consumed")];
      register();
      state.omit = true;
      update();
      const afterRegistration = { omitted: omitted.hasAttribute("ax-contract-late"),
        consumed: consumed.hasAttribute("ax-contract-late-consumed"), effect: consumed.getAttribute("data-consumed"),
        retained: document.querySelector("#directive-omitted") === omitted && document.querySelector("#directive-consumed") === consumed };
      consumed.setAttribute("ax-contract-late-consumed", "Independent");
      state.omitConsumed = true;
      update();
      return { mounted, afterRegistration, independent: consumed.getAttribute("ax-contract-late-consumed") };
    },
    expected: { mounted: ["A", "B"], afterRegistration: { omitted: false, consumed: false, effect: "B", retained: true },
      independent: "Independent" },
  });
});

test("Axiu built-ins: ax-html strips event attributes while rendering allowed markup", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountHtmlPanel } = await import(moduleURL);
      const { state } = mountHtmlPanel("#host");
      const panel = document.querySelector("#html-panel");
      const read = () => ({
        eventAttribute: panel.querySelector("[onclick], [onmouseover]") !== null,
        text: panel.textContent,
        emphasis: panel.querySelector("em")?.textContent ?? null,
        nestedEmphasis: panel.querySelector("strong > em") !== null,
      });
      const mounted = read();
      state.markup = '<em onmouseover="">Second</em>';
      update();
      const updated = read();
      state.markup = "";
      update();
      return {
        mounted,
        updated,
        cleared: panel.textContent === "" && panel.childElementCount === 0,
        retained: document.querySelector("#html-panel") === panel,
      };
    },
    expected: {
      mounted: { eventAttribute: false, text: "First item", emphasis: "item", nestedEmphasis: true },
      updated: { eventAttribute: false, text: "Second", emphasis: "Second", nestedEmphasis: false },
      cleared: true,
      retained: true,
    },
  });
});

test("Axiu built-ins: ax-html stays empty without native sanitization", async () => {
  await checkBoth({
    chromiumArgs: ["--disable-blink-features=SanitizerAPI"],
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountHtmlPanel } = await import(moduleURL);
      const { state } = mountHtmlPanel("#host");
      const panel = document.querySelector("#html-panel");
      const mountedEmpty = !panel.hasChildNodes();
      state.markup = "<em>Updated text</em>";
      update();
      return { sanitizerUnavailable: typeof panel.setHTML !== "function", mountedEmpty, updatedEmpty: !panel.hasChildNodes() };
    },
    expected: { sanitizerUnavailable: true, mountedEmpty: true, updatedEmpty: true },
  });
});

test("Axiu built-ins: ax-if retires a keyed row without disturbing its neighbors", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountConditionalRows } = await import(moduleURL);
      const { state, events } = mountConditionalRows("#host");
      const rows = () => [...document.querySelectorAll("#host li")];
      const order = () => rows().map(row => row.dataset.row);
      const [first, third] = rows();
      const middle = state.rows[1];
      const mounted = order();

      state.rows.reverse();
      update();
      const reordered = order();
      const whileHidden = events.splice(0);

      middle.visible = true;
      update();
      const shown = order();
      const second = rows()[1];
      const created = events.splice(0);

      middle.visible = false;
      update();
      update();
      const hiddenAgain = order();
      const detached = !second.isConnected;
      const retired = events.splice(0);

      middle.visible = true;
      update();
      const [lastThird, newSecond, lastFirst] = rows();
      return {
        mounted, reordered, whileHidden, shown, created, hiddenAgain, detached, retired,
        finalOrder: order(),
        remounted: newSecond !== second,
        neighborsRetained: lastThird === third && lastFirst === first,
        recreated: events,
      };
    },
    expected: {
      mounted: ["1", "3"],
      reordered: ["3", "1"],
      whileHidden: [],
      shown: ["3", "2", "1"],
      created: [["create", true]],
      hiddenAgain: ["3", "1"],
      detached: true,
      retired: [["release", true], ["remove", false]],
      finalOrder: ["3", "2", "1"],
      remounted: true,
      neighborsRetained: true,
      recreated: [["create", true]],
    },
  });
});

test("Axiu built-ins: ax-if retained patch cleans the previous DOM before a custom directive", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountConditionalCleanup } = await import(moduleURL);
      const { state, events } = mountConditionalCleanup("#host");
      const node = document.querySelector("#conditional-cleanup");
      const child = node.firstElementChild;
      events.length = 0;
      state.label = "next";
      update();
      return { events, retained: node === document.querySelector("#conditional-cleanup") && node.firstElementChild === child };
    },
    expected: { events: ["parent-cleanup:previous:true", "directive:next", "after-condition"], retained: true },
  });
});

test("Axiu built-ins: ax-if cuts off later props and retires without repeating patch cleanup", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountConditionalCleanup } = await import(moduleURL);
      const { state, events } = mountConditionalCleanup("#host");
      const node = document.querySelector("#conditional-cleanup");
      events.length = 0;
      state.label = "retire";
      update();
      return {
        events,
        detached: !node.isConnected,
        skippedWrite: node.getAttribute("data-after") === "previous",
      };
    },
    expected: {
      events: ["parent-cleanup:previous:true", "directive:retire", "child-cleanup:true", "child-remove:false", "parent-remove:false"],
      detached: true,
      skippedWrite: true,
    },
  });
});

test("Axiu: form defaults do not overwrite live edits", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountFormDefaults } = await import(moduleURL);
      const { row } = mountFormDefaults("#host");
      const form = document.querySelector("form");
      const [text, checkbox] = form.querySelectorAll("input");
      const option = form.querySelector("option");
      const attributes = () => [text.getAttribute("value"), checkbox.hasAttribute("checked"), option.hasAttribute("selected")];
      const live = () => [text.value, checkbox.checked, option.selected];
      const initial = attributes();

      text.value = "Draft";
      checkbox.click();
      option.selected = false;
      update();
      const afterRefresh = live();

      Object.assign(row, { value: null, checked: false, selected: false });
      update();
      const removed = attributes();
      Object.assign(row, { value: "New default", checked: true, selected: true });
      update();
      const afterChange = live();
      form.reset();
      return { initial, afterRefresh, removed, afterChange, reset: live() };
    },
    expected: { initial: ["Initial", true, true], afterRefresh: ["Draft", false, false], removed: [null, false, false],
      afterChange: ["Draft", false, false], reset: ["New default", true, true] },
  });
});

test("Axiu built-ins: ax-show preserves the node and its input across visibility changes and ax-keep", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountShowPanel } = await import(moduleURL);
      const { state } = mountShowPanel("#host");
      const panel = document.querySelector("#show-panel");
      const input = panel.querySelector("input");
      const visible = () => panel.isConnected && getComputedStyle(panel).display !== "none";
      const initial = visible();
      state.visible = true;
      update();
      const kept = visible();
      state.keep++;
      update();
      const shown = visible();
      input.value = "Unsaved draft";
      state.keep++;
      state.visible = false;
      update();
      const hidden = !visible() && panel.isConnected && panel.contains(input);
      state.keep++;
      state.visible = true;
      update();
      return {
        initial, kept, shown, hidden,
        restored: visible() && document.querySelector("#show-panel input") === input,
        draft: input.value,
      };
    },
    expected: { initial: false, kept: false, shown: true, hidden: true, restored: true, draft: "Unsaved draft" },
  });
});

test("Axiu built-ins: ax-text retires JSX children and renders literal text including zero", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountLiteralText } = await import(moduleURL);
      const { state, retired } = mountLiteralText("#host");
      const panel = document.querySelector("#literal-text");
      const initialChild = panel.querySelector("em");
      const mounted = initialChild?.textContent ?? null;
      state.useText = true;
      update();
      const literal = panel.textContent;
      const childElements = panel.childElementCount;
      const removedChild = retired.splice(0);
      state.text = 0;
      update();
      const zero = panel.textContent;
      state.text = "";
      update();
      const empty = panel.textContent;
      state.useText = false;
      update();
      const restored = panel.querySelector("em");
      return { mounted, literal, childElements, removedChild, zero, empty, repeatedRemoval: retired,
        restored: restored?.textContent ?? null, newChild: restored !== initialChild,
        retained: document.querySelector("#literal-text") === panel };
    },
    expected: { mounted: "JSX child", literal: "<strong>Plain text</strong>", childElements: 0,
      removedChild: [true], zero: "0", empty: "", repeatedRemoval: [],
      restored: "JSX child", newChild: true, retained: true },
  });
});

test("Axiu built-ins: ax-text respects directive order and the false short circuit", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountOrderedText } = await import(moduleURL);
      const { state } = mountOrderedText("#host");
      const read = () => ["text-before-gate", "text-after-gate"].map(id => document.getElementById(id).textContent);
      const mounted = read();
      state.blocked = false;
      state.label = "Second";
      update();
      const allowed = read();
      state.blocked = true;
      state.label = "Third";
      update();
      return { mounted, allowed, blockedAgain: read() };
    },
    expected: { mounted: ["First", "Fallback"], allowed: ["Second", "Formatted: Second"],
      blockedAgain: ["Third", "Fallback"] },
  });
});

test("Axiu built-ins: ax-class replaces string and array classes and toggles mapped classes", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountClassPanel } = await import(moduleURL);
      const { state } = mountClassPanel("#host");
      const read = () => ["class-string", "class-array", "class-map"].map(id =>
        [...document.getElementById(id).classList].sort());
      const mounted = read();
      state.text = "omega";
      state.tokens = ["theta"];
      state.selected = false;
      state.pending = true;
      update();
      return { mounted, updated: read() };
    },
    expected: { mounted: [["alpha", "beta"], ["delta", "gamma"], ["base", "selected"]],
      updated: [["omega"], ["theta"], ["base", "pending"]] },
  });
});

test("Axiu built-ins: ax-ref clears an object ref when omitted or its node retires", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountObjectRef } = await import(moduleURL);
      const { state, ref } = mountObjectRef("#host");
      const getNode = () => document.querySelector("#object-ref");
      const node = getNode();
      const attached = node !== null && ref.current === node;
      state.assigned = false;
      update();
      const omitted = ref.current === null && getNode() === node;
      state.assigned = true;
      update();
      const restored = ref.current === node && getNode() === node;
      state.visible = false;
      update();
      const retired = ref.current === null && getNode() === null && !node.isConnected;
      state.visible = true;
      update();
      return { attached, omitted, restored, retired,
        newRef: getNode() !== null && getNode() !== node && ref.current === getNode() };
    },
    expected: { attached: true, omitted: true, restored: true, retired: true, newRef: true },
  });
});

test("Axiu built-ins: ax-ref releases a callback on replacement and removal", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountCallbackRef } = await import(moduleURL);
      const { state, events } = mountCallbackRef("#host");
      const node = document.querySelector("#callback-ref");
      const mounted = events.splice(0);
      state.label = "Updated";
      update();
      const patchedWithSameRef = node.textContent === state.label;
      const sameRef = events.splice(0);
      state.second = true;
      update();
      const replaced = events.splice(0).sort();
      const retained = document.querySelector("#callback-ref") === node;
      state.visible = false;
      update();
      const removed = events.splice(0).sort();
      update();
      return { mounted, patchedWithSameRef, sameRef, replaced, retained, removed, detached: !node.isConnected, repeated: events };
    },
    expected: { mounted: ["first:attach"], patchedWithSameRef: true, sameRef: [], replaced: ["first:null", "first:release", "second:attach"],
      retained: true, removed: ["second:null", "second:release"], detached: true, repeated: [] },
  });
});

test("Axiu ax-style: writes or removes the named declarations without restoring a base", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountStylePanel } = await import(moduleURL);
      const { state, styles } = mountStylePanel("#host");
      const output = document.querySelector("#host output");
      output.style.setProperty("color", "red", "important");
      output.style.setProperty("padding-left", "3px");
      const read = () => [output.style.color, output.style.getPropertyPriority("color"), output.style.zIndex,
        output.style.getPropertyValue("--accent").trim(), output.style.paddingLeft];
      state.enabled = true;
      update();
      const applied = read();

      styles.color = null;
      styles["--accent"] = undefined;
      delete styles["z-index"];
      update();
      const mutated = read();

      styles.color = "purple";
      update();
      state.enabled = false;
      update();
      return { applied, mutated, omitted: read(), retained: output === document.querySelector("#host output") };
    },
    expected: {
      applied: ["blue", "", "2", "sky", "3px"],
      mutated: ["", "", "2", "", "3px"],
      omitted: ["purple", "", "2", "", "3px"],
      retained: true,
    },
  });
});

test("Axiu SVG: updates attributes without changing SVG and HTML insertion namespaces", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { unmount, update }, mountSvgDiagram, mountSvgContents } = await import(moduleURL);
      const { state } = mountSvgDiagram("#host");
      const svg = document.querySelector("#svg-diagram");
      const group = svg.querySelector("#svg-points");
      const caption = svg.querySelector("#svg-caption");
      const icon = caption.querySelector("#svg-icon");
      const circle = group.firstElementChild;
      const initial = [svg.viewBox?.baseVal.width ?? null, circle.cx?.baseVal.value ?? null];
      const svgNS = "http://www.w3.org/2000/svg";
      const htmlNS = "http://www.w3.org/1999/xhtml";

      state.viewBox = "0 0 80 20";
      state.x = 9;
      update();
      const retained = group.firstElementChild === circle;
      const updated = [svg.viewBox?.baseVal.width ?? null, circle.cx?.baseVal.value ?? null];
      const correctNamespaces = [svg, group, circle, caption.parentElement, icon, icon.firstElementChild]
        .every((node) => node.namespaceURI === svgNS) && caption.namespaceURI === htmlNS && caption.parentElement.localName === "foreignObject";

      const svgTarget = document.createElementNS(svgNS, "svg");
      svg.after(svgTarget);
      unmount();
      mountSvgContents(svgTarget);
      const directGroup = svgTarget.firstElementChild;
      return { correctNamespaces, retained, initial, updated,
        directMount: directGroup.namespaceURI === svgNS && directGroup.firstElementChild.namespaceURI === svgNS };
    },
    expected: {
      correctNamespaces: true, retained: true, initial: [40, 4], updated: [80, 9], directMount: true,
    },
  });
});

test("Axiu update control: preventUpdate skips both automatic renders for only the active event", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { preventUpdate, update }, mountActionPanel } = await import(moduleURL);
      const host = document.querySelector("#host");
      const gate = Promise.withResolvers();
      const { state } = mountActionPanel({ target: host, action: async (state) => {
        preventUpdate();
        state.value = "Working";
        await gate.promise;
        state.value = "Done";
      } });
      const [run, next] = host.querySelectorAll("button");
      const output = host.querySelector("output");
      const originalRenders = state.renders;
      run.click();
      const afterClick = output.textContent;
      gate.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const suppressed = output.textContent === "Idle" && state.value === "Done" && state.renders === originalRenders;
      update();
      const manual = output.textContent;
      preventUpdate(); // Outside dispatch, this must not suppress the next click.
      next.click();
      return { afterClick, suppressed, manual, nextEvent: output.textContent };
    },
    expected: { afterClick: "Idle", suppressed: true, manual: "Done", nextEvent: "Next click" },
  });
});

test("Axiu update control: debouncedUpdate coalesces events on the active root", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { debouncedUpdate }, mountActionPanel, waitForOutput } = await import(moduleURL);
      const host = document.querySelector("#host");
      let edits = 0;
      const { state } = mountActionPanel({ target: host, action: (state) => {
        state.value = `Edit ${++edits}`;
        debouncedUpdate(0);
      } });
      const baseline = state.renders;
      const run = host.querySelector("button");
      const output = host.querySelector("output");
      run.click();
      run.click();
      const immediate = output.textContent;

      await waitForOutput(output, "Edit 2");
      await new Promise((resolve) => setTimeout(resolve, 0));
      const passes = state.renders - baseline;
      state.value = "Outside event";
      debouncedUpdate(0);
      await waitForOutput(output, "Outside event");
      return { immediate, passes, outsideEvent: output.textContent };
    },
    expected: { immediate: "Idle", passes: 1, outsideEvent: "Outside event" },
  });
});

test("Axiu async callbacks: ignore a retired root's promise settlement and timer after remount", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { debouncedUpdate, unmount }, mountActionPanel } = await import(moduleURL);
      const host = document.querySelector("#host");
      const gate = Promise.withResolvers();
      const retired = mountActionPanel({ target: host, action: async (state) => {
        state.value = "Working";
        state.value = await gate.promise;
      } });
      host.querySelector("button").click();
      const pending = host.querySelector("output").textContent;
      debouncedUpdate(0);
      unmount();
      const replacement = mountActionPanel({ target: host, action: () => {} });
      const before = [retired.state.renders, replacement.state.renders];
      gate.resolve("Late result");
      await new Promise((resolve) => setTimeout(resolve, 0));

      return { pending, callbackSettled: retired.state.value === "Late result", replacement: host.querySelector("output").textContent,
        noLateRender: retired.state.renders === before[0] && replacement.state.renders === before[1] };
    },
    expected: { pending: "Working", callbackSettled: true, replacement: "Idle", noLateRender: true },
  });
});

test("Axiu async callbacks: publish sync and settled changes from a delegated keyed handler", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountSharedRows, waitForOutput } = await import(moduleURL);
      const { state } = mountSharedRows("#host");
      const button = document.querySelector("#shared-rows button");
      const gate = Promise.withResolvers();
      state.record = function (label) {
        this.panels[0].label = "Working";
        return { then: (resolve, reject) => gate.promise.then(() => {
          this.panels[0].label = `${label} saved`;
        }).then(resolve, reject) };
      };
      button.click();
      const pending = button.textContent;
      gate.resolve();
      await waitForOutput(button, "First saved");
      return { pending, settled: button.textContent, retained: button === document.querySelector("#shared-rows button") };
    },
    expected: { pending: "Working", settled: "First saved", retained: true },
  });
});

test("Axiu async callbacks: publish the failure state when a delegated promise rejects", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountActionPanel, waitForOutput } = await import(moduleURL);
      const host = document.querySelector("#host");
      const gate = Promise.withResolvers();
      const failure = new Error("Fixture rejection");
      // This case covers rendering on rejection, without committing to an error reporter.
      addEventListener("unhandledrejection", (event) => {
        if (event.reason === failure) {
          event.preventDefault();
        }
      });
      mountActionPanel({ target: host, action: async (state) => {
        state.value = "Working";
        try {
          await gate.promise;
        } catch (error) {
          state.value = "Failed";
          throw error;
        }
      } });
      const output = host.querySelector("output");
      host.querySelector("button").click();
      const pending = output.textContent;
      gate.reject(failure);
      await waitForOutput(output, "Failed");
      return { pending, settled: output.textContent };
    },
    expected: { pending: "Working", settled: "Failed" },
  });
});

test("Axiu function hooks: reject registration outside a component render", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime } = await import(moduleURL);
      return ["onCreate", "onUpdate", "onCleanup", "onRemove"].map((name) => {
        const hook = capabilityRuntime[name];
        if (typeof hook !== "function") {
          throw new Error(`Missing ${name} in the consumer module`);
        }
        let ran = false;
        try {
          hook(() => { ran = true; });
        } catch {
          return !ran;
        }
        return false;
      });
    },
    expected: [true, true, true, true],
  });
});

test("Axiu function hooks: retain keyed lifetimes through a move and clean each retired instance", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime, mountHookedRows } = await import(moduleURL);
      const host = document.querySelector("#host");
      const { update } = capabilityRuntime;
      const { state, events } = mountHookedRows({ target: host, hooks: capabilityRuntime });
      const row = (id) => host.querySelector(`[data-hook-row="${id}"]`);
      const first = row(7);
      const second = row(11);
      const mounted = events.splice(0).sort(([a], [b]) => a - b);

      state.rows[0] = { id: 7, label: "Updated" };
      update();
      const updated = events.splice(0).filter(([id]) => id === 7);
      const updateEffect = updated.pop();

      state.rows.reverse();
      update();
      const moveKeptNodes = host.querySelector("output") === second && row(7) === first;
      const moveDidNotEndLifetime = events.splice(0).every(([, phase]) => phase !== "create" && phase !== "remove");

      state.rows.pop();
      update();
      const retired = events.splice(0).filter(([id]) => id === 7);
      const remove = retired.pop();
      const detached = !first.isConnected && row(11) === second;

      state.rows.push({ id: 7, label: "New" });
      update();
      const newLifetime = events.splice(0).filter(([id]) => id === 7);
      return { mounted, update: updateEffect, updateCleanup: updated.sort(), moveKeptNodes, moveDidNotEndLifetime,
        remove, retirementCleanup: retired.sort(), detached, newLifetime, newNode: row(7) !== first };
    },
    expected: {
      mounted: [[7, "create", "North"], [11, "create", "South"]],
      update: [7, "update", "Updated"], updateCleanup: [[7, "cleanup", "North"], [7, "release create", "North"]],
      moveKeptNodes: true, moveDidNotEndLifetime: true,
      remove: [7, "remove", null], retirementCleanup: [[7, "cleanup", "Updated"], [7, "release update", "Updated"]],
      detached: true, newLifetime: [[7, "create", "New"]], newNode: true,
    },
  });
});

test("Axiu function hooks: async onCreate publishes its result only to the current root", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime, mountAsyncCreate, mountActionPanel, waitForOutput } = await import(moduleURL);
      const { unmount } = capabilityRuntime;
      const host = document.querySelector("#host");
      const retiredHost = document.createElement("div");
      host.after(retiredHost);
      const activeGate = Promise.withResolvers();
      const retiredGate = Promise.withResolvers();
      let activeStarts = 0;
      let retiredStarts = 0;
      mountAsyncCreate({ target: host, hooks: capabilityRuntime, load: () => {
        activeStarts++;
        return activeGate.promise;
      } });
      const activeOutput = host.querySelector("output");
      const pending = activeOutput.textContent;
      activeGate.resolve("Ready");
      await waitForOutput(activeOutput, "Ready");
      unmount();
      mountAsyncCreate({ target: retiredHost, hooks: capabilityRuntime, load: () => {
        retiredStarts++;
        return retiredGate.promise;
      } });
      unmount();
      const replacement = mountActionPanel({ target: retiredHost, action: () => {} });
      const replacementRenders = replacement.state.renders;

      retiredGate.resolve("Late result");
      await new Promise((resolve) => setTimeout(resolve, 85));
      return { pending, activeStarts, retiredStarts,
        replacementUntouched: replacement.state.renders === replacementRenders && retiredHost.querySelector("output").textContent === "Idle" };
    },
    expected: { pending: "Loading", activeStarts: 1, retiredStarts: 1, replacementUntouched: true },
  });
});

test("Axiu function hooks: async onCreate publishes the failure state after rejection", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime, mountAsyncCreate, waitForOutput } = await import(moduleURL);
      const host = document.querySelector("#host");
      const gate = Promise.withResolvers();
      const failure = new Error("Fixture load rejection");
      addEventListener("unhandledrejection", (event) => {
        if (event.reason === failure) {
          event.preventDefault();
        }
      });
      mountAsyncCreate({ target: host, hooks: capabilityRuntime, load: () => gate.promise });
      const output = host.querySelector("output");
      const pending = output.textContent;
      gate.reject(failure);
      await waitForOutput(output, "Failed");
      return { pending, settled: output.textContent };
    },
    expected: { pending: "Loading", settled: "Failed" },
  });
});

test("Axiu mount input: rejects invalid views without taking over the target", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { element, mount } } = await import(moduleURL);
      const host = document.querySelector("#host");
      const original = document.createElement("p");
      original.textContent = "Existing";
      host.append(original);
      let invalidTargetRenders = 0;
      const unavailable = [["missing selector", "#missing"], ["text node", original.firstChild], ["plain object", { nodeType: 1 }]]
        .map(([label, target]) => {
          try {
            mount(target, () => { invalidTargetRenders++; return null; });
            return [label, false];
          } catch (error) {
            return [label, error instanceof TypeError];
          }
        });
      const invalid = [["DOM node", document.createElement("span")], ["plain object", { title: "Not a view" }]];
      const refused = invalid.map(([label, input]) => {
        let rejected = false;
        try {
          mount(host, input);
        } catch (error) {
          rejected = error instanceof TypeError;
        }
        return [label, rejected, host.firstElementChild === original && host.childElementCount === 1 && original.textContent === "Existing"];
      });
      mount(host, () => element("p", { children: "Valid" }));
      return { refused, unavailable, invalidTargetRenders, validMount: host.firstElementChild === original && original.textContent === "Valid" };
    },
    expected: { refused: [["DOM node", true, true], ["plain object", true, true]],
      unavailable: [["missing selector", true], ["text node", true], ["plain object", true]], invalidTargetRenders: 0, validMount: true },
  });
});

test("Axiu active root: mounts directly on body by selector or element", async () => {
  const markup = '<!doctype html><html lang="en"><title>Axiu body</title><body><output>Existing</output></body></html>';
  await checkBoth({
    variants: bundles.map(([variant, bundle]) => [variant, bundle, markup]),
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { element, mount, update, unmount } } = await import(moduleURL);
      const body = document.body;
      const first = body.querySelector("output");
      let value = "Mounted";
      const entry = () => element("output", { children: value });
      const fromSelector = mount("body", entry);
      const adopted = first.parentNode === body && first.textContent === "Mounted";
      value = "Updated";
      update();
      const updated = first.parentNode === body && first.textContent === "Updated";
      const foreign = document.createElement("aside");
      body.append(foreign);
      unmount();
      const released = !first.isConnected && foreign.parentNode === body && document.body === body;

      // Remount from the same DOM element, after the page has removed its own node.
      foreign.remove();
      value = "Remounted";
      const fromElement = mount(body, entry);
      const remounted = body.querySelector(":scope > output");
      return { adopted, updated, released, noHandle: fromSelector === void 0 && fromElement === void 0,
        newOutput: remounted !== first && remounted?.textContent === "Remounted" };
    },
    expected: { adopted: true, updated: true, released: true, noHandle: true, newOutput: true },
  });
});

test("Axiu mount input: renders direct views and retains a component descriptor's props on update", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { element, mount, unmount, update }, mountInputFragment } = await import(moduleURL);
      const host = document.querySelector("#host");
      const outputs = [];
      for (const view of [0, null, element("output", { children: "Native" }), mountInputFragment(), ["List ", 0]]) {
        mount("#host", view);
        outputs.push(host.textContent);
        unmount();
      }
      let value = "Draft";
      const Entry = ({ label }) => element("output", { children: `${label}: ${value}` });
      const descriptor = element(Entry, { label: "Note" }, "note");
      mount(host, descriptor);
      const output = host.querySelector("output");
      const initial = output?.textContent;
      value = "Published";
      update();
      return { outputs, initial, updated: output?.textContent, retained: output === host.querySelector("output") };
    },
    expected: { outputs: ["0", "", "Native", "Fragment 0", "List 0"], initial: "Note: Draft", updated: "Note: Published", retained: true },
  });
});

test("Axiu adoption: reconciles existing DOM by position with new lifecycle and client keys", async () => {
  const markup = html.replace('<div id="host"></div>',
    '<div id="host" data-owner="page"><section class="server" data-extra="retire"><button>Server</button><ul><li>Old north</li><li>Old south</li><li>Extra</li></ul><aside>Wrong tag</aside></section><footer>Extra root</footer></div>');
  await checkBoth({
    variants: bundles.map(([variant, bundle]) => [variant, bundle, markup]),
    scenario: async (moduleURL) => {
      const { capabilityRuntime, mountAdoptionPanel } = await import(moduleURL);
      const host = document.querySelector("#host");
      const outside = document.querySelector("#outside");
      const section = host.querySelector("section");
      const button = section.querySelector("button");
      const text = button.firstChild;
      const [north, south, extra] = section.querySelectorAll("li");
      const wrong = section.querySelector("aside");
      const footer = host.querySelector("footer");
      let nativeClicks = 0;
      button.addEventListener("click", () => { nativeClicks++; });
      const initialProps = [];
      const { update } = capabilityRuntime;
      const { state, ref, lifecycle } = mountAdoptionPanel({
        target: host, hooks: capabilityRuntime,
        inspect: (_vnode, oldProps) => initialProps.push(oldProps === void 0),
      });
      const initial = {
        boundary: document.querySelector("#host") === host && host.dataset.owner === "page" && document.querySelector("#outside") === outside,
        reused: host.querySelector("section") === section && section.querySelector("button") === button && button.firstChild === text,
        cleaned: !extra.isConnected && !wrong.isConnected && !footer.isConnected && !section.hasAttribute("data-extra"),
        class: section.className, button: button.textContent, output: section.querySelector("output")?.textContent,
        created: section.querySelector("small")?.textContent,
        rows: [north.textContent, south.textContent], ref: ref.current === section,
        lifecycle: lifecycle.splice(0).sort(), directiveWasFresh: initialProps[0] === true,
      };
      button.click();
      const click = [nativeClicks, state.clicks, section.querySelector("output")?.textContent];
      state.rows.reverse();
      update();
      const [first, second] = section.querySelectorAll("li");
      return { initial, click, moved: first === south && second === north, createdAgain: lifecycle.some(entry => entry.includes("create")) };
    },
    expected: {
      initial: { boundary: true, reused: true, cleaned: true, class: "client", button: "Client", output: "0", created: "Ready",
        rows: ["North", "South"], ref: true, lifecycle: ["component create:Client", "element create:Client"], directiveWasFresh: true },
      click: [1, 1, "1"], moved: true, createdAgain: false,
    },
  });
});

test("Axiu adoption: dispatches client row callbacks with the current declaration after a keyed move", async () => {
  const markup = html.replace('<div id="host"></div>',
    '<div id="host"><section><ul><li><button>Old one</button></li><li><button>Old two</button></li></ul><output></output></section></div>');
  await checkBoth({
    variants: bundles.map(([variant, bundle]) => [variant, bundle, markup]),
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { update }, mountAdoptRows } = await import(moduleURL);
      const host = document.querySelector("#host");
      const [one, two] = host.querySelectorAll("button");
      const text = one.firstChild;
      const { state } = mountAdoptRows(host);
      one.click();
      const first = host.querySelector("output")?.textContent;
      state.rows = [state.rows[1], { id: 1, label: "Replaced" }];
      update();
      one.click();
      const [left, right] = host.querySelectorAll("button");
      return { first, final: host.querySelector("output")?.textContent, moved: left === two && right === one, text: one.firstChild === text && text.nodeValue === "Replaced" };
    },
    expected: { first: "One", final: "Replaced", moved: true, text: true },
  });
});

test("Axiu jsxDEV: renders the same fragment and retains keyed children in development and production JSX", async () => {
  const variants = [];
  const source = join(packageRoot, "tests", "jsx-dev-consumer.tsx");
  for (const [label, jsxDev] of [["jsx", false], ["jsxDEV", true]]) {
    const { outputFiles } = await build({
      absWorkingDir: packageRoot, bundle: true, write: false, format: "esm", jsxDev,
      minify: true, tsconfig: join(packageRoot, "tsconfig.json"),
      entryPoints: [source],
    });
    if (!jsxDev) {
      assert.doesNotMatch(outputFiles[0].text, /jsx-dev-consumer\.tsx/, "production must not embed the JSX source filename");
    }
    variants.push([label, outputFiles[0].text]);
  }
  await checkBoth({
    variants,
    scenario: async (moduleURL) => {
      const { update, mountList } = await import(moduleURL);
      const host = document.querySelector("#host");
      const { labels } = mountList(host);
      const [one, two] = host.querySelectorAll("p");
      labels.reverse();
      update();
      const [first, second] = host.querySelectorAll("p");
      return { content: host.textContent, retained: first === two && second === one, keyHidden: !first.hasAttribute("key") };
    },
    expected: { content: "0TwoOne", retained: true, keyHidden: true },
  });
});

test("Axiu engine state: reports lifecycle phases without a mount handle", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { directive, element, getAppState, mount, onCreate, onRemove, unmount } } = await import(moduleURL);
      const host = document.querySelector("#host");
      const beforeMount = getAppState() === null;
      const phases = [];
      const observe = () => {
        const state = getAppState();
        phases.push([state?.phase, state?.event === null]);
      };
      directive("contract-state", observe);
      let eventView;
      let afterAwait;
      const isIdle = () => {
        const state = getAppState();
        return state?.phase === "idle" && state.event === null;
      };
      mount(host, () => {
        observe();
        onCreate(observe);
        onRemove(observe);
        return element("button", { "ax-contract-state": true, children: "Inspect state", onclick: async () => {
          eventView = getAppState();
          await Promise.resolve();
          afterAwait = isIdle();
        } });
      });
      const initial = phases.splice(0);
      const idle = isIdle();
      const idleView = getAppState();
      const readOnly = idleView !== null && !Reflect.set(idleView, "phase", "patch") && isIdle();
      const event = new MouseEvent("click", { bubbles: true });
      host.querySelector("button").dispatchEvent(event);
      const afterDispatch = isIdle();
      await Promise.resolve();
      phases.length = 0;
      unmount();
      return { beforeMount, initial, idle, readOnly, afterDispatch, afterAwait,
        eventSnapshot: eventView?.phase === "event" && eventView.event === event,
        removing: phases, afterUnmount: getAppState() === null };
    },
    expected: { beforeMount: true, initial: [["render", true], ["patch", true], ["commit", true]],
      idle: true, readOnly: true, afterDispatch: true, afterAwait: true, eventSnapshot: true,
      removing: [["unmount", true]], afterUnmount: true },
  });
});

test("Axiu registries: protect built-ins and route custom registration through directive", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { directive, directives, reservedProps, element, mount } } = await import(moduleURL);
      const noMutators = [
        [directives, ["set", "delete", "clear"]], [reservedProps, ["add", "delete", "clear"]],
      ].map(([registry, methods]) => methods.every(name => typeof registry[name] !== "function"));
      let replaced = 0;
      let protectedName = false;
      try {
        directive("text", () => { replaced++; });
      } catch (error) {
        protectedName = error instanceof TypeError;
      }
      const applyHint = (value, { dom }) => { dom.dataset.hint = value; };
      directive("contract-registry", applyHint);
      const queried = directives.get("ax-contract-registry") === applyHint &&
        directives.has("ax-contract-registry") && !directives.has("ax-contract-missing") &&
        reservedProps.has("ax-text") && reservedProps.has("key") && !reservedProps.has("title");
      const changedView = Reflect.set(directives, "get", () => null) || Reflect.set(reservedProps, "has", () => false);
      const host = document.querySelector("#host");
      mount(host, () => element("output", { "ax-text": 0, "ax-contract-registry": "Registered" }));
      const output = host.querySelector("output");
      return { noMutators, protectedName, replaced, queried, changedView, text: output.textContent,
        registeredEffect: output.dataset.hint, consumed: !output.hasAttribute("ax-contract-registry") };
    },
    expected: { noMutators: [true, true], protectedName: true, replaced: 0, queried: true, changedView: false, text: "0", registeredEffect: "Registered", consumed: true },
  });
});

test("Axiu reserved props: suppresses ordinary titles at creation and update in specialized rows", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountReservedTitles, capabilityRuntime: { setPropNameReserved, mount, element, unmount, update } } = await import(moduleURL);
      setPropNameReserved("title");
      setPropNameReserved("ax-contract-reserved");
      const host = document.querySelector("#host");
      const sibling = document.createElement("div");
      host.after(sibling);
      mount(sibling, () => element("output", { "ax-contract-reserved": "Reserved", "ax-contract-ordinary": "Ordinary" }));
      const output = sibling.querySelector("output");
      const reservedMarker = output.hasAttribute("ax-contract-reserved");
      const ordinaryMarker = output.getAttribute("ax-contract-ordinary");
      unmount();
      const { state } = mountReservedTitles(host);
      const row = host.querySelector('[data-row="2"]');
      const label = row.querySelector("span");
      const titles = () => [row.getAttribute("title"), label.getAttribute("title")];
      const initial = titles();
      label.title = "Native title";
      state.rows[0].title = "Edited";
      state.rows.reverse();
      state.hint = "Updated hint";
      update();
      return { initial, after: titles(), retained: host.querySelector("li:last-child") === row && row.querySelector("span") === label,
        label: label.textContent, hint: label.dataset.hint,
        reservedMarker, ordinaryMarker };
    },
    expected: { initial: [null, null], after: [null, "Native title"], retained: true,
      label: "Edited", hint: "Updated hint", reservedMarker: false, ordinaryMarker: "Ordinary" },
  });
});

test("Axiu setAttribute: blocks reserved names and non-function event values from a directive", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { directive, setPropNameReserved, setAttribute, element, mount } } = await import(moduleURL);
      setPropNameReserved("title");
      setPropNameReserved("ax-contract-locked");
      directive("contract-attribute-gate", (_value, vnode) => {
        vnode.dom.setAttribute("title", "Native title");
        for (const [name, value] of [["title", "Forbidden"], ["ax-contract-locked", "Forbidden"],
          ["ax-text", "Forbidden"], ["key", "Forbidden"], ["KEY", "Forbidden"], ["onclick", ""], ["innerHTML", "<b>Literal</b>"]]) {
          try {
            setAttribute(name, value, vnode);
          } catch {
            // The contract requires blocking the write, without specifying a rejection channel.
          }
        }
        setAttribute("aria-label", "Allowed", vnode);
      });
      const host = document.querySelector("#host");
      mount(host, () => element("button", { "ax-contract-attribute-gate": true, children: "Action" }));
      const button = host.querySelector("button");
      return { title: button.title, blocked: ["ax-contract-locked", "ax-text", "key", "onclick"].every(name => !button.hasAttribute(name)),
        label: button.getAttribute("aria-label"), text: button.textContent, renderedMarkup: button.querySelector("b") !== null };
    },
    expected: { title: "Native title", blocked: true, label: "Allowed", text: "Action", renderedMarkup: false },
  });
});

test("Axiu setAttribute: reconciles imperative attributes and handlers with subsequent declarative values", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { directive, setAttribute, element, mount, preventUpdate, unmount, update } } = await import(moduleURL);
      let first = true;
      let current;
      let delegated = 0;
      directive("contract-write-attribute", (_value, vnode) => { current = vnode; });
      const host = document.querySelector("#host");
      mount(host, () => element("button", first ? {
        "aria-label": "Declared", "ax-contract-write-attribute": true,
      } : { "ax-contract-write-attribute": true }));
      const button = host.querySelector("button");
      setAttribute("aria-label", "Imperative", current);
      setAttribute("disabled", true, current);
      const disabled = button.disabled;
      setAttribute("disabled", false, current);
      setAttribute("onclick", () => { delegated++; }, current);
      const written = [button.getAttribute("aria-label"), disabled, button.disabled, button.hasAttribute("onclick")];
      button.click();
      const restored = button.getAttribute("aria-label");
      first = false;
      update();
      button.click();
      const acrossPatches = { written, restored, delegated, removed: !button.hasAttribute("aria-label"), retained: host.querySelector("button") === button };
      unmount();

      const calls = [];
      const declared = () => { preventUpdate(); calls.push("declared"); };
      const imperative = () => { preventUpdate(); calls.push("imperative"); };
      let patch = false;
      directive("contract-write-handler", (handler, vnode) => {
        if (patch) {
          setAttribute("onclick", handler, vnode);
        }
      });
      directive("contract-restore-handler", (handler, vnode) => {
        if (patch) {
          vnode.props.onclick = handler;
        }
      });
      mount(host, () => [[imperative, declared], [imperative, null], [null, declared]].map(
        ([write, restore], index) => element("button", {
          "ax-contract-write-handler": write, "ax-contract-restore-handler": restore, onclick: restore, children: index,
        }),
      ));
      const buttons = [...host.querySelectorAll("button")];
      const clickEach = () => buttons.map(button => {
        button.click();
        return calls.splice(0);
      });
      const before = clickEach();
      patch = true;
      update();
      return { ...acrossPatches, samePatch: { before, after: clickEach() } };
    },
    expected: { written: ["Imperative", true, false, false], restored: "Declared", delegated: 1, removed: true, retained: true,
      samePatch: { before: [["declared"], [], ["declared"]], after: [["declared"], [], ["declared"]] } },
  });
});

test("Axiu setAttribute: installs a handler before a directive stops declarative processing", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { directive, setAttribute, element, mount } } = await import(moduleURL);
      let calls = 0;
      const handler = () => { calls++; };
      directive("contract-imperative-only", (_value, vnode) => {
        setAttribute("onclick", handler, vnode);
        return false;
      });
      const host = document.querySelector("#host");
      mount(host, () => element("button", { "ax-contract-imperative-only": true, onclick: handler }));
      const button = host.querySelector("button");
      button.click();
      return { calls, inline: button.hasAttribute("onclick") };
    },
    expected: { calls: 1, inline: false },
  });
});

test("Axiu setAttribute: rejects non-owned and retired VNodes after remount", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { directive, setAttribute, element, mount, unmount } } = await import(moduleURL);
      const host = document.querySelector("#host");
      let current;
      directive("contract-owned", (_value, vnode) => { current = vnode; });
      const View = () => element("section", { "ax-contract-owned": true });
      mount(host, View);
      const retired = current;
      const old = retired.dom;
      setAttribute("data-label", "Before retire", retired);
      const wasWritable = old.getAttribute("data-label") === "Before retire";
      unmount();
      mount(host, View);
      const live = current.dom;
      for (const vnode of [{ ...current }, retired]) {
        try {
          setAttribute("data-label", "Forbidden", vnode);
        } catch {
          // Either rejection channel leaves the DOM untouched.
        }
      }
      return { wasWritable, old: old.getAttribute("data-label"), live: live.getAttribute("data-label"),
        retained: host.querySelector("section") === live };
    },
    expected: { wasWritable: true, old: "Before retire", live: null, retained: true },
  });
});

test("Axiu setAttribute: rejects a superseded VNode even when its element survives", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { directive, setAttribute, element, mount, update } } = await import(moduleURL);
      let exposed = true;
      let stale;
      directive("contract-superseded", (_value, vnode) => { stale = vnode; });
      const host = document.querySelector("#host");
      mount(host, () => element("section", exposed ? { "ax-contract-superseded": true } : {}));
      const before = stale.dom;
      exposed = false;
      update();
      let rejected = false;
      try {
        setAttribute("data-lifetime", "Obsolete", stale);
      } catch {
        rejected = true;
      }
      return { rejected, retained: host.querySelector("section") === before, label: before.getAttribute("data-lifetime") };
    },
    expected: { rejected: true, retained: true, label: null },
  });
});

test("Axiu updateVnode: rejects non-owned and retired VNodes after remount", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { directive, updateVnode, element, mount, unmount, update } } = await import(moduleURL);
      const host = document.querySelector("#host");
      let current;
      let label = "Initial";
      let childRenders = 0;
      const Child = () => { childRenders++; return element("output", { children: label }); };
      directive("contract-local-owned", (_value, vnode) => { current = vnode; });
      const View = () => element("section", { "ax-contract-local-owned": true, children: element(Child, {}) }, "target");
      mount(host, View);
      const retired = current;
      const old = retired.dom;
      unmount();
      const retiredText = old.textContent;
      mount(host, View);
      const live = current.dom;
      const superseded = current;
      update();
      label = "New value";
      const before = childRenders;
      for (const vnode of [{ ...current }, retired, superseded]) {
        try {
          updateVnode(vnode);
        } catch {
          // The local patch must not reach either child.
        }
      }
      const untouched = childRenders === before && live.textContent === "Initial" && old.textContent === retiredText;
      updateVnode(current);
      return { untouched, updated: live.textContent, retained: host.querySelector("section") === live };
    },
    expected: { untouched: true, updated: "New value", retained: true },
  });
});

test("Axiu updateVnode: does not reenter an active patch requested from a directive", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { directive, updateVnode, element, mount, update } } = await import(moduleURL);
      const host = document.querySelector("#host");
      let current;
      let label = "Initial";
      let armed = false;
      let stale = false;
      let renders = 0;
      let childRenders = 0;
      const visibleInsideDirective = [];
      directive("contract-local-target", (_value, vnode) => { current = vnode; });
      directive("contract-local-request", () => {
        if (armed) {
          armed = false;
          visibleInsideDirective.push(current.dom.textContent);
          label = "Local";
          updateVnode(current);
          visibleInsideDirective.push(current.dom.textContent);
        } else if (stale) {
          updateVnode(current);
        }
      });
      const Child = () => { childRenders++; return element("output", { children: label }); };
      mount(host, () => {
        renders++;
        const target = element("section", { "ax-contract-local-target": true, children: element(Child, {}) }, "target");
        const request = element("aside", { "ax-contract-local-request": true }, "request");
        return stale ? [request, target] : [target, request];
      });
      const target = host.querySelector("section");
      label = "Outer";
      armed = true;
      update();
      const result = { visibleInsideDirective, renders, retained: host.querySelector("section") === target, text: target.textContent };
      stale = true;
      const before = childRenders;
      update();
      return { ...result, staleIgnored: childRenders - before === 1 };
    },
    expected: { visibleInsideDirective: ["Outer", "Outer"], renders: 2, retained: true, text: "Local", staleIgnored: true },
  });
});

test("Axiu updateVnode: applies a fresh deferred request after an explicit root pass", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { directive, updateVnode, element, mount, update } } = await import(moduleURL);
      let target;
      let requested;
      let label = "Initial";
      let renders = 0;
      directive("contract-local-turn-target", (_value, vnode) => { target = vnode; });
      directive("contract-local-turn-request", () => {
        if (renders === 2) {
          label = "After root";
          requested = target;
          updateVnode(requested);
        }
      });
      const Child = () => element("output", {
        children: label,
        "ax-update": () => {
          if (label === "First local") {
            label = "During root";
            update();
          }
        },
      });
      mount("#host", () => {
        renders++;
        return [element("section", { "ax-contract-local-turn-target": true, children: element(Child, {}) }),
          element("aside", { "ax-contract-local-turn-request": true })];
      });
      const firstLocal = target;
      const output = target.dom.querySelector("output");
      label = "First local";
      updateVnode(firstLocal);
      return { renders, refreshedRequest: requested !== firstLocal, retained: target.dom.querySelector("output") === output,
        text: output.textContent };
    },
    expected: { renders: 2, refreshedRequest: true, retained: true, text: "After root" },
  });
});

test("Axiu updateVnode: patches only declared children and drains a request made during their commit", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { capabilityRuntime: { directive, updateVnode, element, mount } } = await import(moduleURL);
      let label = "Before";
      let target;
      let renders = 0;
      let siblingRenders = 0;
      const lifecycle = [];
      const visibleDuringCommit = [];
      directive("contract-local-child", (_value, vnode) => { target = vnode; });
      const Child = () => element("output", {
        children: label,
        "ax-cleanup": ({ dom }) => { lifecycle.push(`cleanup:${dom.textContent}`); },
        "ax-update": ({ dom }) => {
          lifecycle.push(`commit:${dom.textContent}`);
          if (label === "After") {
            label = "From commit";
            visibleDuringCommit.push(dom.textContent);
            updateVnode(target);
            updateVnode(target);
            visibleDuringCommit.push(dom.textContent);
          }
        },
      });
      const Sibling = () => { siblingRenders++; return element("aside", { children: label }); };
      const host = document.querySelector("#host");
      mount(host, () => {
        renders++;
        return [element("section", { "ax-contract-local-child": true,
          children: [element("p", { title: label, children: label }), element(Child, {})] }, "target"),
        element(Sibling, {}, "neighbor")];
      });
      const section = host.querySelector("section");
      const output = section.querySelector("output");
      label = "After";
      updateVnode(target);
      return { renders, siblingRenders, retained: host.querySelector("section") === section && section.querySelector("output") === output,
        text: output.textContent, declared: [section.querySelector("p").textContent, section.querySelector("p").title],
        neighbor: host.querySelector("aside").textContent, lifecycle, visibleDuringCommit };
    },
    expected: { renders: 1, siblingRenders: 1, retained: true, text: "From commit", declared: ["Before", "Before"],
      neighbor: "Before", lifecycle: ["cleanup:Before", "commit:After", "cleanup:After", "commit:From commit"],
      visibleDuringCommit: ["After", "After"] },
  });
});

test("Axiu updateVnode: reconciles local ax-for rows without rendering the root", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountLocalRepeat, capabilityRuntime: { updateVnode } } = await import(moduleURL);
      const { rows, list, rootRenders } = mountLocalRepeat("#host");
      const [first, second] = list.dom.children;
      rows[1].label = "Revised";
      rows.reverse();
      updateVnode(list);
      return { rootRenders: rootRenders(), retained: list.dom.children[0] === second && list.dom.children[1] === first,
        labels: Array.from(list.dom.children, row => row.textContent) };
    },
    expected: { rootRenders: 1, retained: true, labels: ["Revised", "First"] },
  });
});

test("Axiu: matches VanillaJS selection after removing a row", async () => {
  const reference = new URL("../../vanillajs/", import.meta.url);
  const markup = (await readFile(new URL("index.html", reference), "utf8"))
    .replace(/<script\b[^>]*><\/script>/gi, "")
    .replace(/<link\b[^>]*>/gi, "");
  await checkBoth({
    variants: [
      ["VanillaJS reference", await readFile(new URL("src/Main.js", reference), "utf8"), markup],
      ["Axiu production", await readFile(join(packageRoot, "dist/main.js"), "utf8")],
    ],
    scenario: async (moduleURL) => {
      await import(moduleURL);
      const click = (id) => document.getElementById(id).click();
      const { rows } = document.getElementById("tbody");
      const select = (row) => row.cells[1].querySelector("a").click();
      const remove = (row) => row.cells[2].querySelector("span").click();
      const active = () => [...rows].filter((row) => row.classList.contains("danger"));
      const selectedOnly = (row) => active().length === 1 && active()[0] === row;

      const results = {};
      for (const action of ["update", "add"]) {
        click("run");
        const selected = rows[1];
        const other = rows[0];
        select(selected);
        click(action);
        const beforeRemoval = selectedOnly(selected);
        click("swaprows");
        const afterSwap = rows[998] === selected && selectedOnly(selected);
        remove(other);
        results[action] = { beforeRemoval, afterSwap, cleared: active().length === 0, retained: selected.isConnected && !other.isConnected };
      }

      click("run");
      const current = rows[1];
      select(current);
      remove(rows[0]);
      results.directRemoval = selectedOnly(current);
      click("update");
      select(current);
      remove(rows[1]);
      results.reselection = selectedOnly(current);
      remove(current);
      results.removalOfSelected = !current.isConnected && active().length === 0;
      return results;
    },
    expected: {
      update: { beforeRemoval: true, afterSwap: true, cleared: true, retained: true },
      add: { beforeRemoval: true, afterSwap: true, cleared: true, retained: true },
      directRemoval: true,
      reselection: true,
      removalOfSelected: true,
    },
  });
});

test("Axiu: benchmark view executes all actions without replacing retained rows", async () => {
  await checkBoth({
    variants: [["benchmark build", await readFile(join(packageRoot, "dist/main.js"), "utf8")]],
    scenario: async (moduleURL) => {
      await import(moduleURL);
      const click = (id) => document.getElementById(id).click();
      const tbody = document.getElementById("tbody");
      const count = () => tbody.rows.length;
      click("run");
      const initial = count();
      const first = tbody.rows[0];
      const second = tbody.rows[1];
      const far = tbody.rows[998];
      const label = first.cells[1].textContent;
      const removal = first.cells[2].querySelector("a > span");
      first.cells[1].querySelector("a").click();
      click("update");
      const updatePreservesSelection = first.cells[1].textContent === `${label} !!!` && first.classList.contains("danger");
      click("swaprows");
      const moved = tbody.rows[1] === far && tbody.rows[998] === second;
      click("add");
      const appended = count();
      const firstRetained = tbody.rows[0] === first && first.classList.contains("danger");
      const accessibleIcon = removal.getAttribute("aria-hidden") === "true" &&
        document.querySelector("#main .preloadicon").getAttribute("aria-hidden") === "true";
      removal.click();
      const removed = count() === 1999 && !first.isConnected;
      click("runlots");
      const lots = count();
      const replaced = !second.isConnected && !far.isConnected;
      click("clear");
      return { initial, updatePreservesSelection, moved, appended, firstRetained, accessibleIcon, removed, lots, replaced, empty: count() === 0 };
    },
    expected: {
      initial: 1000, updatePreservesSelection: true, moved: true, appended: 2000, firstRetained: true,
      accessibleIcon: true, removed: true, lots: 10_000, replaced: true, empty: true,
    },
  });
});
