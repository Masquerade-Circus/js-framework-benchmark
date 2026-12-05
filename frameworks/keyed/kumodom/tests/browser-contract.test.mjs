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
const html = '<!doctype html><html lang="en"><title>KumoDOM panels</title><button type="button" id="outside">Outside</button><div id="host"></div></html>';

let browser;
let bundles;

before(async () => {
  await mkdir(scratchRoot, { recursive: true });
  const workdir = await mkdtemp(join(scratchRoot, "kumodom-contract-"));
  try {
    // Run the normal production build with a consumer entry in a disposable copy.
    // The control is the identical TSX bundled by esbuild without the KumoDOM pass.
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

  if (!process.env.CHROME_DUMP_BINARY) {
    const executablePath = process.env.CHROME_BINARY;
    browser = await chromium.launch(executablePath ? { executablePath } : {});
  }
});

after(async () => {
  await browser?.close();
});

async function checkBoth({ scenario, expected, variants = bundles }) {
  for (const [variant, bundle, markup = html] of variants) {
    if (process.env.CHROME_DUMP_BINARY) {
      assert.deepEqual(await dumpScenario({ scenario, bundle, markup }), expected, variant);
      continue;
    }
    const context = await browser.newContext({ serviceWorkers: "block" });
    try {
      const moduleURL = `${origin}/${variant}.js`;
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
      await context.close();
    }
  }
}

// One-shot Chrome exits on its own after taking the DOM snapshot. The scenario,
// bundles and assertions are shared with the Playwright route.
async function dumpScenario({ scenario, bundle, markup }) {
  const dir = await mkdtemp(join(scratchRoot, "kumodom-chrome-"));
  try {
    const page = join(dir, "case.html");
    const moduleURL = `data:text/javascript;base64,${Buffer.from(bundle).toString("base64")}`;
    const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' data:">';
    await writeFile(page, markup.replace("<title>", `${csp}<title>`).replace("</html>", `<pre id="result"></pre><script>
      const errors = [];
      addEventListener("error", event => errors.push(event.message));
      (${scenario})(${JSON.stringify(moduleURL)}).then(actual => ({ actual }), error => ({ failure: String(error.stack) }))
        .then(result => document.querySelector("#result").textContent = encodeURIComponent(JSON.stringify({ ...result, errors })));
    </script></html>`));
    const { stdout } = await promisify(execFile)(process.env.CHROME_DUMP_BINARY, [
      "--headless=new", "--disable-background-networking", "--disable-component-update", "--no-first-run",
      "--host-resolver-rules=MAP * ~NOTFOUND", `--user-data-dir=${join(dir, "profile")}`,
      "--virtual-time-budget=3000", "--dump-dom", pathToFileURL(page).href,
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

test("KumoDOM: publishes accumulated private writes in row order for each mounted consumer", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { receiveStatuses, statusViews } = await import(moduleURL);
      const { firstStatusHost, secondStatusHost, firstStatusView, secondStatusView } = statusViews();
      const first = [...firstStatusHost.querySelectorAll("article")];
      const second = [...secondStatusHost.querySelectorAll("article")];
      const observer = new MutationObserver(() => {});
      observer.observe(firstStatusHost, { subtree: true, characterData: true });
      receiveStatuses();
      await Promise.resolve();
      receiveStatuses();
      const beforeUpdate = first.map(row => row.textContent);
      firstStatusView.update();
      const published = observer.takeRecords().map(record => first.indexOf(record.target.parentNode));
      secondStatusView.update();
      receiveStatuses();
      secondStatusView.update();
      firstStatusView.update();
      observer.disconnect();
      return {
        beforeUpdate, published,
        first: first.map(row => row.textContent), second: second.map(row => row.textContent),
        retained: first.every((node, i) => firstStatusHost.querySelectorAll("article")[i] === node) &&
          second.every((node, i) => secondStatusHost.querySelectorAll("article")[i] === node),
      };
    },
    expected: { beforeUpdate: ["Ready", "Ready"], published: [0, 1],
      first: ["Ready???", "Ready!!!"], second: ["Ready???", "Ready!!!"], retained: true },
  });
});

test("KumoDOM: retains reconciliation when a consumer can read a collection through its view", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { EscapingList, mountEscapingList, recordEscapingWrite } = await import(moduleURL);
      const app = mountEscapingList();
      const row = document.querySelector("#host article");
      recordEscapingWrite();
      app.update();
      const described = EscapingList();
      described.props["k-for"][0].label = "Changed outside the mounted view";
      app.update();
      return { text: row.textContent, retained: row === document.querySelector("#host article") };
    },
    expected: { text: "Changed outside the mounted view", retained: true },
  });
});

test("KumoDOM: publishes calculated-index writes once per affected row in list order", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { appendReadings, readingPanel, renameReading } = await import(moduleURL);
      const { readingHost, readingView } = readingPanel();
      const rows = [...readingHost.querySelectorAll("article")];
      const observer = new MutationObserver(() => {});
      observer.observe(readingHost, { subtree: true, characterData: true });
      appendReadings([3, 1, 3]);
      const nextIndex = renameReading(1);
      const before = rows.map(row => row.textContent);
      readingView.update();
      const order = observer.takeRecords().map(record => rows.indexOf(record.target.parentNode));
      readingView.update();
      const repeated = observer.takeRecords().length;
      observer.disconnect();
      return { nextIndex, before, order, repeated, after: rows.map(row => row.textContent),
        retained: rows.every((row, i) => row === readingHost.querySelectorAll("article")[i]) };
    },
    expected: { nextIndex: 2, before: ["North", "South", "West"], order: [0, 1, 2], repeated: 0,
      after: ["North!", "Revised", "West!!"], retained: true },
  });
});

test("KumoDOM: preserves calculated-index coercion and failed writes on fallback", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { appendReadings, readingPanel, renameReading, noteReading } = await import(moduleURL);
      const { readingHost, readingView } = readingPanel();
      const rows = [...readingHost.querySelectorAll("article")];
      appendReadings([1]);
      let conversions = 0;
      let during;
      renameReading({ valueOf() {
        conversions++;
        readingView.update();
        during = rows.map(row => row.textContent);
        return 1;
      } });
      let error;
      try { appendReadings([3, 4]); } catch (failure) { error = failure.name; }
      readingView.update();
      const afterError = rows.map(row => row.textContent);
      let propertyConversions = 0;
      noteReading({ [Symbol.toPrimitive](hint) {
        propertyConversions++;
        if (hint !== "string") throw new Error("Expected a property key");
        return "0";
      } });
      readingView.update();
      return { conversions, propertyConversions, during, error, afterError, after: rows.map(row => row.textContent),
        retained: rows.every((row, i) => row === readingHost.querySelectorAll("article")[i]) };
    },
    expected: { conversions: 1, propertyConversions: 1, during: ["North!", "South", "West"], error: "TypeError",
      afterError: ["North!", "Revised", "West!"], after: ["North!?", "Revised", "West!"], retained: true },
  });
});

test("KumoDOM: reconciles unapplied in-place edits when a selection event follows", async () => {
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

test("KumoDOM: keeps keyed identity within a sibling scope and remounts retired or changed types", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountPanels } = await import(moduleURL);
      const { app, state } = mountPanels({ target: document.querySelector("#host") });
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
        app.update();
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
      app.update();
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

test("KumoDOM: delegates to the mount target and drops superseded event callbacks", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountPanels } = await import(moduleURL);
      const host = document.querySelector("#host");
      const outside = document.querySelector("#outside");
      const { app, state } = mountPanels({ target: host });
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
      app.update();
      host.querySelector("#action span").click();
      const replaced = total();
      state.action = null;
      app.update();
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

test("KumoDOM: clears a keyed list without reviving retired handlers or removing foreign children", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountPanels } = await import(moduleURL);
      const host = document.querySelector("#host");
      const { app, state } = mountPanels({ target: host });
      const list = host.querySelector("#panels");
      const retired = list.children[1];
      state.panels = [];
      app.update();
      const cleared = !list.firstChild && !retired.isConnected && retired.textContent === "Panel 2";

      state.panels.push({ id: 2, label: "Replacement" }, { id: 3, label: "Other" });
      app.update();
      const [replacement, moved] = list.children;
      replacement.click();
      const newHandlerWorks = replacement !== retired && state.active === 2;

      // Equal direct-child count no longer proves ownership. The removed row can still bubble to host.
      const foreign = document.createElement("em");
      moved.replaceWith(foreign);
      host.append(moved, retired);
      state.panels = [];
      state.active = 0;
      app.update();
      moved.click();
      retired.click();
      host.querySelector("#other-action").click();
      return {
        cleared, newHandlerWorks,
        foreignSurvives: foreign.parentNode === list && list.childNodes.length === 1,
        callbacksRetired: state.active === 0,
        otherHandlerWorks: state.total === 100,
      };
    },
    expected: { cleared: true, newHandlerWorks: true, foreignSurvives: true, callbacksRetired: true, otherHandlerWorks: true },
  });
});

test("KumoDOM: propagates a delegated edit to both the field and its summary", async () => {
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

test("KumoDOM: delegates to the current ancestor handler after a synchronous update", async () => {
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

test("KumoDOM: dispatches with the applied row and reads its properties and methods at click time", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountRowsWithLocalReceiver, mountSharedRows } = await import(moduleURL);
      const host = document.querySelector("#host");
      const { app, state } = mountSharedRows("#host");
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
        app.update();
      };
      button.click();
      const textAfterDispatch = button.textContent;

      state.panels.pop();
      app.update();
      host.append(second);
      second.firstElementChild.click();

      state.panels = [];
      app.update();
      const cleared = !list.firstChild;
      host.append(first);
      button.click();
      const other = document.createElement("div");
      host.after(other);
      const { seen, advance } = mountRowsWithLocalReceiver(other);
      const localButton = other.querySelector("button");
      localButton.click();
      advance();
      localButton.click();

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
        app.update();
        const zero = list.firstElementChild;
        state.panels[0] = +0;
        app.update();
        zero.firstElementChild.click();
        signedZero = { retained: list.firstElementChild === zero, label: signedZero };
      } finally {
        delete Number.prototype.id;
        delete Number.prototype.label;
        state.record = record;
      }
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

test("KumoDOM: isolated selection leaves unrelated panel DOM untouched", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountPanels } = await import(moduleURL);
      const { app, state } = mountPanels({ target: "#host", size: 10_000 });
      const region = document.querySelector("#panels");
      const select = (id) => region.querySelector(`[data-panel="${id}"]`).click();
      const selected = () => [...region.querySelectorAll('[aria-pressed="true"]')].map((node) => node.dataset.panel);
      const initial = selected();
      state.active = 10_001;
      app.update();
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

test("KumoDOM: shares selection across immutable regions and falls back for an accessor", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountFrozenPanels } = await import(moduleURL);
      const { app, state } = mountFrozenPanels({ target: "#host", size: 10_000 });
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
      app.update();
      return {
        initial, both, panelOnly, accessorFallback: visible(), reads,
        samePanel: document.querySelector("[data-panel='2']") === panel,
        sameSummary: document.querySelector("[data-summary='2']") === summary,
      };
    },
    expected: {
      initial: [null, null], both: ["2", "2"], panelOnly: ["9999", null], accessorFallback: ["2", "2"], reads: 10_002,
      samePanel: true, sameSummary: true,
    },
  });
});

test("KumoDOM: preserves the final class when JSX attributes share a DOM target", async () => {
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

test("KumoDOM: binds nested nodes across static gaps and text between siblings", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountNestedPanels } = await import(moduleURL);
      const { panels, seen, app } = mountNestedPanels("#host");
      const rows = () => [...document.querySelectorAll("#host article")];
      const [first, second] = rows();
      const label = second.querySelector("div span");

      panels[1].label = "Revised";
      panels.reverse();
      app.update();
      second.querySelector("a").click();

      return {
        retained: rows()[0] === second && rows()[1] === first && second.querySelector("div span") === label,
        links: rows().map((row) => [row.querySelector("a").dataset.open, row.querySelector("a").textContent]),
        labels: rows().map((row) => [row.querySelector("div").textContent, row.querySelector("footer").textContent]),
        staticText: second.querySelector("aside").textContent,
        seen,
      };
    },
    expected: { retained: true, links: [["2", "Revised"], ["1", "First"]],
      labels: [["Revised / 2", "Label:Revised"], ["First / 1", "Label:First"]], staticText: "Static note", seen: [2] },
  });
});

test("KumoDOM: prepares clones without exposing placeholders or changing classes", async () => {
  await checkBoth({
    scenario: async (moduleURL) => {
      const { mountPreparedRows } = await import(moduleURL);
      const { rows, app } = mountPreparedRows("#host");
      const articles = [...document.querySelectorAll("article")];
      const initial = [articles[0].firstChild.hasChildNodes(), articles[1].querySelector("b")?.textContent,
        articles[2].firstChild.textContent, ...articles.map(row => row.getAttribute("class")),
        articles[0].querySelector("aside").hasAttribute("class")];
      rows[0].content = "Aparece";
      rows[0].selected = true;
      rows[1].content = undefined;
      rows[1].selected = false;
      app.update();
      return { initial, retained: articles.every((row, i) => document.querySelectorAll("article")[i] === row),
        later: [articles[0].firstChild.textContent, articles[0].getAttribute("class"),
          articles[1].firstChild.hasChildNodes(), articles[1].getAttribute("class"),
          articles[1].querySelector("aside").hasAttribute("class")] };
    },
    expected: { initial: [false, "Detalle", "Texto", "", "danger", "", false], retained: true,
      later: ["Aparece", "danger", false, "", false] },
  });
});

test("KumoDOM: matches VanillaJS selection after removing a row", async () => {
  const reference = new URL("../../vanillajs/", import.meta.url);
  const markup = (await readFile(new URL("index.html", reference), "utf8"))
    .replace(/<script\b[^>]*><\/script>/gi, "")
    .replace(/<link\b[^>]*>/gi, "");
  await checkBoth({
    variants: [
      ["VanillaJS reference", await readFile(new URL("src/Main.js", reference), "utf8"), markup],
      ["KumoDOM production", await readFile(join(packageRoot, "dist/main.js"), "utf8")],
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

test("KumoDOM: benchmark view executes all actions without replacing retained rows", async () => {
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
