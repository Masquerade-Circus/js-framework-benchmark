import { mount } from "../src/kumodom";
import type { View } from "../src/jsx-runtime";

type StatusRow = { id: number; label: string };
const statuses = [{ id: 1, label: "Ready" }, { id: 2, label: "Ready" }];
function StatusList() {
  return <section k-for={statuses}>{(row: StatusRow) => <article key={row.id}>{row.label}</article>}</section>;
}

const firstStatusHost = document.createElement("div");
const secondStatusHost = document.createElement("div");
const firstStatusView = mount(firstStatusHost, StatusList);
const secondStatusView = mount(secondStatusHost, StatusList);

export function statusViews() {
  return { firstStatusHost, secondStatusHost, firstStatusView, secondStatusView };
}

export function receiveStatuses() {
  statuses[1].label += "!";
  statuses[0].label += "?";
}

const readings: StatusRow[] = [{ id: 10, label: "North" }, { id: 20, label: "South" }, { id: 30, label: "West" }];
function ReadingList() {
  return <section k-for={readings}>{(row: StatusRow) => <article key={row.id}>{row.label}</article>}</section>;
}
const readingHost = document.createElement("div");
const readingView = mount(readingHost, ReadingList);

export function readingPanel() {
  return { readingHost, readingView };
}

export function appendReadings(positions: number[]) {
  for (const position of positions) readings[position - 1].label += "!";
}

export function renameReading(index: number) {
  readings[index++].label = "Revised";
  return index;
}

export function noteReading(index: number) {
  readings[index].label += "?";
}

const escapedRows = [{ id: 1, label: "Ready" }];
export function EscapingList() {
  return <section k-for={escapedRows}>{(row: StatusRow) => <article key={row.id}>{row.label}</article>}</section>;
}

export function recordEscapingWrite() {
  escapedRows[0].label = "Applied";
}

export function mountEscapingList() {
  return mount("#host", EscapingList);
}

type Panel = { id: number; label: string };

export function mountPanels({ target, size = 3 }: { target: string | HTMLElement; size?: number }) {
  const state = {
    panels: Array.from({ length: size }, (_, i): Panel => ({ id: i + 1, label: `Panel ${i + 1}` })),
    details: [{ id: 1, label: "Detail", article: false }],
    active: 1,
    notice: "Draft",
    total: 0,
    action: null as (() => void) | null,
  };
  state.action = () => {
    state.total += 1;
  };

  function App() {
    return (
      <main>
        <button type="button" id="action" onclick={state.action}>
          <span>Record</span>
        </button>
        <button
          type="button"
          id="other-action"
          onclick={() => {
            state.total += 100;
          }}
        >
          Record batch
        </button>
        <output id="total">{state.total}</output>
        <section id="panels" k-for={state.panels}>
          {(panel: Panel) => (
            <button
              key={panel.id}
              type="button"
              data-panel={panel.id}
              aria-pressed={panel.id === state.active ? "true" : "false"}
              onclick={() => {
                state.active = panel.id;
              }}
            >
              <span>{panel.label}</span>
            </button>
          )}
        </section>
        <section id="details" k-for={state.details}>
          {(detail: (typeof state.details)[number]) =>
            detail.article ? (
              <article key={detail.id}>{detail.label}: {state.notice}</article>
            ) : (
              <p key={detail.id}>{detail.label}: {state.notice}</p>
            )
          }
        </section>
        <section aria-label="Editor">
          <output id="local-notice">{state.notice}</output>
          <button
            type="button"
            id="publish"
            onclick={() => {
              state.notice = "Published";
            }}
          >
            Publish
          </button>
        </section>
        <aside aria-label="Summary">
          <output id="summary-notice">{state.notice}</output>
        </aside>
      </main>
    );
  }

  return { state, app: mount(target, App) };
}

export function mountFrozenPanels({ target, size }: { target: string | HTMLElement; size: number }) {
  const state = {
    panels: Object.freeze([
      ...Array.from({ length: size }, (_, i) => Object.freeze({ id: i + 1, label: `Panel ${i + 1}` })),
    ]),
    sections: Object.freeze([Object.freeze({ id: 2 }), Object.freeze({ id: size })]),
    active: 0,
    requested: 0,
  };

  function App() {
    return (
      <main>
        <button id="activate" onclick={() => { state.active = state.requested; }}>Activate panel</button>
        <section id="frozen-panels" k-for={state.panels}>
          {(panel: Readonly<Panel>) => (
            <article key={panel.id} data-panel={panel.id} aria-current={panel.id === state.active ? "true" : "false"}>
              {panel.label}
            </article>
          )}
        </section>
        <aside id="frozen-summary" k-for={state.sections}>
          {(panel: { readonly id: number }) => (
            <output key={panel.id} data-summary={panel.id} aria-current={panel.id === state.active ? "true" : "false"} />
          )}
        </aside>
      </main>
    );
  }

  return { state, app: mount(target, App) };
}

export function mountPanelsWithCompetingClasses(target: string) {
  const state = {
    panels: Object.freeze([Object.freeze({ id: 1, label: "compact" }), Object.freeze({ id: 2, label: "wide" })]),
    active: 1,
  };

  function App() {
    return (
      <main>
        <button id="switch-panel" onclick={() => { state.active = state.active === 1 ? 2 : 1; }}>Switch panel</button>
        <section id="aliases" k-for={state.panels}>
          {(panel: Readonly<Panel>) => (
            <article key={panel.id} class={panel.id === state.active ? "active" : ""} className={panel.label} />
          )}
        </section>
        <section id="case-variants" k-for={state.panels}>
          {(panel: Readonly<Panel>) => (
            <article key={panel.id} class={panel.id === state.active ? "active" : ""} CLASS={panel.label} />
          )}
        </section>
        <section id="static-class" k-for={state.panels}>
          {(panel: Readonly<Panel>) => (
            <article key={panel.id} className={panel.id === state.active ? "active" : ""} class="persistent" />
          )}
        </section>
      </main>
    );
  }

  return mount(target, App);
}

export function mountDelegatedSwitch(target: string) {
  let phase = "child";
  let bubbles = 0;
  const app = mount(target, () => (
    <section onclick={phase === "parent" ? () => { bubbles++; } : null}>
      <button id="delegate-switch" type="button" onclick={phase === "child" ? () => {
        phase = "none";
        app.update();
        phase = "parent";
        app.update();
      } : null}>Switch handler</button>
      <output id="delegate-bubbles">{bubbles}</output>
    </section>
  ));
  return app;
}

const sharedRows = {
  panels: [{ id: 1, label: "First" }, { id: 2, label: "Second" }],
  log: [] as string[],
  record(label: string) {
    this.log.push(`original:${label}`);
  },
  inspect(label: string) {
    this.log.push(`inspect:${label}`);
  },
};

function SharedRows() {
  return (
    <section id="shared-rows" k-for={sharedRows.panels}>
      {(panel: Panel) => (
        <article key={panel.id} onclick={() => sharedRows.inspect(panel.label)}>
          <button type="button" onclick={() => sharedRows.record(panel.label)}>{panel.label}</button>
        </article>
      )}
    </section>
  );
}

export function mountSharedRows(target: string) {
  return { app: mount(target, SharedRows), state: sharedRows };
}

export function mountRowsWithLocalReceiver(target: string) {
  const seen: string[] = [];
  let phase = 1;
  const rows = [{ id: 1, label: "Current" }];
  function App() {
    const version = phase;
    const sharedRows = { record: (label: string) => seen.push(`${version}:${label}`) };
    return (
      <section k-for={rows}>
        {(row: Panel) => <button key={row.id} onclick={() => sharedRows.record(row.label)}>{row.label}</button>}
      </section>
    );
  }
  const app = mount(target, App);
  return { seen, advance: () => { phase++; app.update(); } };
}

export function mountNestedPanels(target: string) {
  const panels = [{ id: 1, label: "First" }, { id: 2, label: "Second" }];
  const seen: number[] = [];
  const app = mount(target, () => (
    <section k-for={panels}>
      {(panel: Panel) => (
        <article key={panel.id}>
          <header><span>Panel</span></header>
          <div data-panel={panel.id}><span>{panel.label}</span> / <b>{panel.id}</b></div>
          <a data-open={panel.id} onclick={() => seen.push(panel.id)}>{panel.label}</a>
          <aside><span>Static note</span></aside>
          <footer><span>Label:</span><em>{panel.label}</em></footer>
        </article>
      )}
    </section>
  ));
  return { panels, seen, app };
}

export function mountPreparedRows(target: string) {
  const rows: { id: number; content: View; selected: boolean }[] = [
    { id: 1, content: undefined, selected: false },
    { id: 2, content: <b>Detalle</b>, selected: true },
    { id: 3, content: "Texto", selected: false },
  ];
  const app = mount(target, () => (
    <section k-for={rows}>
      {(row: (typeof rows)[number]) => <article class={row.selected ? "danger" : ""} key={row.id}>
        <span>{row.content}</span>
        <aside class={row.selected ? "danger" : undefined} />
      </article>}
    </section>
  ));
  return { rows, app };
}
