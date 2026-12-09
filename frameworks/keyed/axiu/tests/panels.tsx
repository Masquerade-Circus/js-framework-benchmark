import { directive, mount, type VNode } from "../src/axiu";
import type { Props, View } from "../src/jsx-runtime";

type StatusRow = { id: number; label: string };
const statuses = [{ id: 1, label: "Ready" }, { id: 2, label: "Ready" }];
function StatusList() {
  return <section ax-for={statuses}>{(row: StatusRow) => <article key={row.id}>{row.label}</article>}</section>;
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
  return <section ax-for={readings}>{(row: StatusRow) => <article key={row.id}>{row.label}</article>}</section>;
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
  return <section ax-for={escapedRows}>{(row: StatusRow) => <article key={row.id}>{row.label}</article>}</section>;
}

export function recordEscapingWrite() {
  escapedRows[0].label = "Applied";
}

export function mountEscapingList() {
  return mount("#host", EscapingList);
}

const exposedRows = [{ id: 1, label: "First" }, { id: 2, label: "Second" }];
const exposedState = { rename: false };
directive("contract-expose-rows", (rename, { children }) => {
  if (rename === true) {
    const list = children[0];
    if (typeof list !== "object" || list === null || !("props" in list)) {
      throw new TypeError("Expected the repeated child");
    }
    (list.props["ax-for"] as StatusRow[])[1].label = "Renamed through the directive";
  }
});
function DirectiveWriteList() {
  return (
    <main ax-contract-expose-rows={exposedState.rename}>
      <section ax-for={exposedRows}>{(row: StatusRow) => <article key={row.id}>{row.label}</article>}</section>
    </main>
  );
}
const exposedHost = document.createElement("div");
const exposedView = mount(exposedHost, DirectiveWriteList);

export function directiveWriteList() {
  return { state: exposedState, host: exposedHost, app: exposedView };
}

export function recordExposedWrite() {
  exposedRows[0].label = "Renamed in the module";
}

type Panel = { id: number; label: string };

export function mountPanels({ target, size = 3 }: { target: string | HTMLElement; size?: number }) {
  const state = {
    panels: Array.from({ length: size }, (_, i): Panel => ({ id: i + 1, label: `Panel ${i + 1}` })),
    details: [{ id: 1, label: "Detail", article: false }],
    secondaryPanels: [{ id: 1, label: "Secondary" }],
    secondaryClicks: 0,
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
        <section id="panels" ax-for={state.panels}>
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
        <section id="secondary-panels" ax-for={state.secondaryPanels}>
          {(panel: Panel) => (
            <button key={panel.id} type="button" onclick={() => { state.secondaryClicks++; }}>
              {panel.label}
            </button>
          )}
        </section>
        <section id="details" ax-for={state.details}>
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
        <section id="frozen-panels" ax-for={state.panels}>
          {(panel: Readonly<Panel>) => (
            <article key={panel.id} data-panel={panel.id} aria-current={panel.id === state.active ? "true" : "false"}>
              {panel.label}
            </article>
          )}
        </section>
        <aside id="frozen-summary" ax-for={state.sections}>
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
        <section id="aliases" ax-for={state.panels}>
          {(panel: Readonly<Panel>) => (
            <article key={panel.id} class={panel.id === state.active ? "active" : ""} className={panel.label} />
          )}
        </section>
        <section id="case-variants" ax-for={state.panels}>
          {(panel: Readonly<Panel>) => (
            <article key={panel.id} class={panel.id === state.active ? "active" : ""} CLASS={panel.label} />
          )}
        </section>
        <section id="static-class" ax-for={state.panels}>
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
    <section id="shared-rows" ax-for={sharedRows.panels}>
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
      <section ax-for={rows}>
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
    <section ax-for={panels}>
      {(panel: Panel) => (
        <article key={panel.id} k-text={panel.label}>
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
    <section ax-for={rows}>
      {(row: (typeof rows)[number]) => <article class={row.selected ? "danger" : ""} key={row.id}>
        <span>{row.content}</span>
        <aside class={row.selected ? "danger" : undefined} />
      </article>}
    </section>
  ));
  return { rows, app };
}

type MountedVNode = { dom: Element };

export function mountDirectiveGate(target: string) {
  const state = { blocked: true, label: "Initial" };
  directive("contract-gate", (value) => {
    if (value === true) {
      return false;
    }
  });
  directive("contract-follow", (value, { dom }) => {
    dom.setAttribute("data-followed", String(value));
  });
  const app = mount(target, () => (
    <section id="directive-gate" data-before={state.label} ax-contract-gate={state.blocked}
      ax-contract-follow={state.label} data-after={state.label}>
      <span>{state.label}</span>
    </section>
  ));
  return { state, app };
}

export function mountDirectiveFormatter(target: string) {
  const state = { label: "Draft", keep: 1 };
  const previous: [boolean, unknown, unknown][] = [];
  directive("contract-format", (value, vnode, oldProps) => {
    previous.push([oldProps == null, oldProps?.["data-label"] ?? null, oldProps?.["data-formatted"] ?? null]);
    const formatted = `${value}${vnode.props["data-label"]}`;
    vnode.props["ax-contract-format-output"] = formatted;
    vnode.props["data-formatted"] = formatted;
    vnode.children = [<strong>{formatted}</strong>];
  });
  directive("contract-format-output", (value, { dom }) => {
    dom.setAttribute("data-format-applied", String(value));
  });
  const app = mount(target, () => (
    <output id="directive-format" ax-keep={state.keep} data-label={state.label} k-contract-format={state.label}
      ax-contract-format="#" ax-contract-format-output="Unformatted" data-formatted="Unformatted">Unformatted</output>
  ));
  return { state, app, previous };
}

export function mountDirectiveRepeater(target: string) {
  const rows = [{ id: 1, label: "First" }, { id: 2, label: "Second" }];
  const state = { mode: "original" };
  directive("contract-repeater", (mode, vnode) => {
    const child = vnode.children[0];
    if (typeof child !== "object" || child === null || !("props" in child)) {
      throw new TypeError("Expected the list descriptor");
    }
    const render = (row: Panel) => <li key={row.id}>{`${mode}: ${row.label}`}</li>;
    if (mode === "copy") {
      vnode.children[0] = { ...child, props: { ...child.props, children: render } };
    } else if (mode === "edited") {
      child.props.children = render;
    }
  });
  const app = mount(target, () => (
    <section ax-contract-repeater={state.mode}>
      <ul id="directive-repeater" ax-for={rows}>{(row: Panel) => <li key={row.id}>{row.label}</li>}</ul>
    </section>
  ));
  return { state, app };
}

export function mountDirectiveFilteredList(target: string) {
  const rows = [{ id: 1, label: "First" }, { id: 2, label: "Second" }, { id: 3, label: "Third" }];
  const state = { exclude: 0 };
  const previous: number[][] = [];
  directive("contract-filter", (excluded, { props }, oldProps) => {
    if (oldProps) {
      previous.push((oldProps["ax-for"] as Panel[]).map(row => row.id));
    }
    props["ax-for"] = (props["ax-for"] as Panel[]).filter(row => row.id !== excluded);
  });
  const app = mount(target, () => (
    <ul id="directive-filter" ax-contract-filter={state.exclude} ax-for={rows}>
      {(row: Panel) => <li key={row.id}>{row.label}</li>}
    </ul>
  ));
  return { state, app, previous };
}

export function mountLocalRepeat(target: string) {
  const rows = [{ id: 1, label: "First" }, { id: 2, label: "Second" }];
  let list!: VNode;
  let rootRenders = 0;
  directive("contract-local-list", (_value, vnode) => { list = vnode; });
  mount(target, () => {
    rootRenders++;
    return (
      <ul ax-contract-local-list ax-for={rows}>
        {(row: Panel) => <li key={row.id}>{row.label}</li>}
      </ul>
    );
  });
  return { rows, list, rootRenders: () => rootRenders };
}

export function mountLateDirective(target: string) {
  const state = { omit: false, omitConsumed: false };
  const app = mount(target, () => (
    <section>
      <output id="directive-omitted" {...(state.omit ? {} : { "ax-contract-late": "A" })} />
      <output id="directive-consumed" {...(state.omitConsumed ? {} : { "ax-contract-late-consumed": "B" })} />
    </section>
  ));
  function register() {
    directive("contract-late", () => {});
    directive("contract-late-consumed", (value, { dom }) => {
      dom.setAttribute("data-consumed", String(value));
    });
  }
  return { state, app, register };
}

export function mountLifecyclePanel(target: string) {
  const state = { visible: true, expanded: false, keep: 1, revision: "Draft" };
  const events: unknown[][] = [];
  function record({ phase, dom, previous }: { phase: string; dom: Element; previous?: unknown }) {
    const summary = phase === "create" || phase === "update" ? dom.ownerDocument.getElementById("lifecycle-summary") : null;
    events.push([phase, dom.isConnected, dom.getAttribute("data-revision"), dom.textContent,
      summary?.textContent ?? null, previous ?? null]);
  }

  const app = mount(target, () => (
    <main>
      {state.visible ? (
        <section id="lifecycle-panel" ax-keep={state.keep} data-revision={state.revision}
          ax-create={({ dom }: MountedVNode) => {
            record({ phase: "create", dom });
            return () => record({ phase: "release-create", dom });
          }}
          ax-update={({ dom }: MountedVNode, oldProps: Props) => {
            record({ phase: "update", dom, previous: oldProps["data-revision"] });
            return () => record({ phase: "release-update", dom });
          }}
          ax-cleanup={({ dom }: MountedVNode) => record({ phase: "cleanup", dom })}
          ax-remove={({ dom }: MountedVNode) => record({ phase: "remove", dom })}>
          {state.expanded ? [<span key="first">First</span>, <span key="second">Second</span>] : null}
        </section>
      ) : null}
      <output id="lifecycle-summary">{state.revision}</output>
    </main>
  ));
  return { state, app, events };
}

export function mountLifecycleRows(target: string) {
  const state = { rows: [{ id: 1, label: "First" }, { id: 2, label: "Second" }] };
  const events: [number, string, boolean, boolean][] = [];
  const app = mount(target, () => (
    <section id="lifecycle-rows" ax-for={state.rows}>
      {(row: Panel) => {
        function record({ phase, dom }: { phase: string; dom: Element }) {
          const rowMounted = dom.ownerDocument.querySelector(`[data-lifecycle-row="${row.id}"]`) !== null;
          events.push([row.id, phase, dom.isConnected, rowMounted]);
        }
        return (
          <article key={row.id} data-lifecycle-row={row.id}
            ax-create={({ dom }: MountedVNode) => record({ phase: "create", dom })}
            ax-cleanup={({ dom }: MountedVNode) => record({ phase: "cleanup-row", dom })}
            ax-remove={({ dom }: MountedVNode) => record({ phase: "remove-row", dom })}>
            <span ax-cleanup={({ dom }: MountedVNode) => record({ phase: "cleanup-child", dom })}
              ax-remove={({ dom }: MountedVNode) => record({ phase: "remove-child", dom })}>{row.label}</span>
          </article>
        );
      }}
    </section>
  ));
  return { state, app, events };
}

export function mountConditionalRows(target: string) {
  const state = {
    rows: [{ id: 1, visible: true }, { id: 2, visible: false }, { id: 3, visible: true }],
  };
  const events: [string, boolean][] = [];
  const app = mount(target, () => (
    <ul ax-for={state.rows}>
      {(row: (typeof state.rows)[number]) => (
        <li key={row.id} data-row={row.id} ax-if={row.visible}>
          <span
            ax-create={({ dom }: MountedVNode) => {
              if (row.id === 2) {
                events.push(["create", dom.isConnected]);
                return () => events.push(["release", dom.isConnected]);
              }
            }}
            ax-remove={({ dom }: MountedVNode) => {
              if (row.id === 2) {
                events.push(["remove", dom.isConnected]);
              }
            }}
          >{row.id}</span>
        </li>
      )}
    </ul>
  ));
  return { state, app, events };
}

export function mountConditionalCleanup(target: string) {
  const state = { label: "previous" };
  const events: string[] = [];
  directive("contract-conditional-cleanup", (_, { dom, props }) => {
    const label = dom.getAttribute("data-state");
    events.push(`directive:${label}`);
    props["ax-if"] = label !== "retire";
  });
  directive("contract-after-condition", () => { events.push("after-condition"); });
  const app = mount(target, () => (
    <section id="conditional-cleanup" data-state={state.label} ax-contract-conditional-cleanup ax-if={true}
      ax-contract-after-condition data-after={state.label}
      ax-cleanup={({ dom }) => { events.push(`parent-cleanup:${dom.getAttribute("data-state")}:${dom.isConnected}`); }}
      ax-remove={({ dom }) => { events.push(`parent-remove:${dom.isConnected}`); }}>
      <span ax-keep ax-cleanup={({ dom }) => { events.push(`child-cleanup:${dom.isConnected}`); }}
        ax-remove={({ dom }) => { events.push(`child-remove:${dom.isConnected}`); }}>Child</span>
    </section>
  ));
  return { state, app, events };
}

export function mountShowPanel(target: string) {
  const state = { keep: 0, visible: false };
  const app = mount(target, () => (
    <section id="show-panel" ax-keep={state.keep} ax-show={state.visible}>
      <label>Draft <input type="text" /></label>
    </section>
  ));
  return { state, app };
}

export function mountFormDefaults(target: string) {
  const row = { id: 1, value: "Initial" as string | null, checked: true, selected: true };
  const rows = [row];
  const app = mount(target, () => (
    <div ax-for={rows}>{(item: typeof row) => (
      <form key={item.id}>
        <input type="text" value={item.value} />
        <input type="checkbox" checked={item.checked} />
        <select multiple={true}><option selected={item.selected}>First</option></select>
      </form>
    )}</div>
  ));
  return { row, app };
}

export function mountLiteralText(target: string) {
  const state = { useText: false, text: "<strong>Plain text</strong>" as string | number };
  const retired: boolean[] = [];
  const app = mount(target, () => (
    <div id="literal-text" {...(state.useText ? { "ax-text": state.text } : {})}>
      <em ax-remove={({ dom }: MountedVNode) => { retired.push(!dom.isConnected); }}>JSX child</em>
    </div>
  ));
  return { state, app, retired };
}

export function mountOrderedText(target: string) {
  const state = { blocked: true, label: "First" };
  directive("contract-order-text", (blocked, { props }) => {
    if (blocked === true) {
      return false;
    }
    props["ax-text"] = `Formatted: ${props["ax-text"]}`;
  });
  const app = mount(target, () => (
    <section>
      <output id="text-before-gate" ax-text={state.label} ax-contract-order-text={state.blocked}>Fallback</output>
      <output id="text-after-gate" ax-contract-order-text={state.blocked} ax-text={state.label}>Fallback</output>
    </section>
  ));
  return { state, app };
}

export function mountClassPanel(target: string) {
  const state = { text: "alpha beta", tokens: ["gamma", "delta"], selected: true, pending: false };
  const app = mount(target, () => (
    <section>
      <output id="class-string" ax-class={state.text}>String</output>
      <output id="class-array" ax-class={state.tokens}>Array</output>
      <output id="class-map" class="base" ax-class={{ selected: state.selected, pending: () => state.pending }}>Map</output>
    </section>
  ));
  return { state, app };
}

export function mountHtmlPanel(target: string) {
  // Empty event attributes carry no code, even if the sanitizer leaves them in place.
  const state = { markup: '<strong onclick="">First <em>item</em></strong>' };
  const app = mount(target, () => (
    <div id="html-panel" ax-html={state.markup}><span>JSX fallback</span></div>
  ));
  return { state, app };
}

export function mountObjectRef(target: string) {
  const ref = { current: null as Element | null };
  const state = { assigned: true, visible: true };
  const app = mount(target, () => (
    <output id="object-ref" ax-if={state.visible} {...(state.assigned ? { "ax-ref": ref } : {})}>Value</output>
  ));
  return { state, app, ref };
}

export function mountCallbackRef(target: string) {
  const state = { second: false, visible: true, label: "Value" };
  const events: string[] = [];
  function record({ label, dom, vnode }: { label: string; dom: Element | null; vnode: MountedVNode }) {
    if (dom === null) {
      events.push(`${label}:null`);
      return;
    }
    events.push(`${label}:${dom.id === "callback-ref" && vnode.dom === dom ? "attach" : "wrong target"}`);
    return () => { events.push(`${label}:release`); };
  }
  const first = (dom: Element | null, vnode: MountedVNode) => record({ label: "first", dom, vnode });
  const second = (dom: Element | null, vnode: MountedVNode) => record({ label: "second", dom, vnode });
  const app = mount(target, () => state.visible ? (
    <output id="callback-ref" ax-ref={state.second ? second : first}>{state.label}</output>
  ) : null);
  return { state, app, events };
}

export function mountUnmountResources({ target, onCleanup }: { target: string; onCleanup: () => void }) {
  const ref = { current: null as Element | null };
  const observer = new MutationObserver(() => {});
  const lifecycle: [string, boolean][] = [];
  const refEvents: string[] = [];
  let renders = 0;
  let releases = 0;
  let attachedVNode: MountedVNode | null = null;

  function childRef(dom: Element | null, vnode: MountedVNode) {
    if (dom === null) {
      refEvents.push(vnode === attachedVNode ? "detach" : "wrong association");
      attachedVNode = null;
      return;
    }
    attachedVNode = vnode;
    refEvents.push("attach");
    return () => { refEvents.push("release"); };
  }

  const app = mount(target, () => {
    renders++;
    return (
      <>
        <section id="unmount-resources" ax-ref={ref}
          ax-create={({ dom }) => {
            observer.observe(dom, { attributes: true, attributeFilter: ["data-probe"] });
            return () => { releases++; observer.disconnect(); };
          }}
          ax-cleanup={({ dom }) => { lifecycle.push(["parent cleanup", dom.isConnected]); }}
          ax-remove={({ dom }) => { lifecycle.push(["parent remove", dom.isConnected]); }}>
          <span ax-keep ax-ref={childRef}
            ax-cleanup={({ dom }) => { lifecycle.push(["child cleanup", dom.isConnected]); onCleanup(); }}
            ax-remove={({ dom }) => { lifecycle.push(["child remove", dom.isConnected]); }} />
        </section>
        <aside id="unmount-resources-sibling" />
      </>
    );
  });
  return { app, ref, lifecycle, refEvents, observer, counts: () => ({ renders, releases }) };
}

export function mountUnmountRequest({ target, phase, request }: {
  target: string;
  phase: "patch" | "commit" | "event";
  request: () => void;
}) {
  const state = { armed: false, renders: 0, commitResourceOpen: false };
  directive("contract-unmount-request", (armed) => {
    if (phase === "patch" && armed === true) {
      request();
    }
  });
  const app = mount(target, () => {
    state.renders++;
    return (
      <section id="unmount-request" ax-contract-unmount-request={state.armed}
        ax-update={() => {
          if (phase === "commit" && state.armed) {
            state.commitResourceOpen = true;
            request();
            return () => { state.commitResourceOpen = false; };
          }
        }}>
        <button type="button" onclick={() => {
          if (phase === "event") {
            request();
          }
        }}>Close</button>
        {state.armed ? <output>Closing</output> : null}
      </section>
    );
  });
  return { app, state };
}

// Namespace import in the browser scenarios keeps missing APIs from breaking unrelated cases at bundle time.
export * as capabilityRuntime from "../src/axiu";

export function mountStylePanel(target: string) {
  const styles: Record<string, string | number | null | undefined> = { color: "blue", "z-index": 2, "--accent": "sky" };
  const state = { enabled: false };
  const app = mount(target, () => (
    <output {...(state.enabled ? { "ax-style": styles } : {})} />
  ));
  return { app, state, styles };
}

export function mountSvgDiagram(target: string) {
  const state = { viewBox: "0 0 40 20", x: 4 };
  const app = mount(target, () => (
    <svg id="svg-diagram" viewBox={state.viewBox}>
      <g id="svg-points">
        <circle cx={state.x} cy={5} r={2} />
      </g>
      <foreignObject x="0" y="0" width="20" height="10">
        <div id="svg-caption">Caption<svg id="svg-icon"><path d="M0 0 L4 4" /></svg></div>
      </foreignObject>
    </svg>
  ));
  return { app, state };
}

export function mountSvgContents(target: Element) {
  function Contents() {
    return <><g><circle cx="6" cy="5" r="2" /></g></>;
  }
  return mount(target, () => <Contents />);
}

export function mountActionPanel({ target, action }: { target: Element; action: (state: { value: string }) => unknown }) {
  const state = { value: "Idle", renders: 0 };
  const app = mount(target, () => {
    state.renders++;
    return (
      <section>
        <button type="button" onclick={() => action(state)}>Run</button>
        <button type="button" onclick={() => { state.value = "Next click"; }}>Next</button>
        <output>{state.value}</output>
      </section>
    );
  });
  return { app, state };
}

type ComponentHooks = {
  onCreate(callback: () => void | (() => void) | Promise<void>): void;
  onUpdate(callback: () => void | (() => void)): void;
  onCleanup(callback: () => void): void;
  onRemove(callback: () => void): void;
};

export function mountHookedRows({ target, hooks }: { target: Element; hooks: ComponentHooks }) {
  const state = { rows: [{ id: 7, label: "North" }, { id: 11, label: "South" }] };
  const events: [number, string, string | null][] = [];
  function Row({ row }: { row: StatusRow }) {
    const record = (phase: string) => {
      const node = target.querySelector(`[data-hook-row="${row.id}"]`);
      events.push([row.id, phase, node?.textContent ?? null]);
    };
    hooks.onCreate(() => {
      record("create");
      return () => { record("release create"); };
    });
    hooks.onUpdate(() => {
      record("update");
      return () => { record("release update"); };
    });
    hooks.onCleanup(() => { record("cleanup"); });
    hooks.onRemove(() => { record("remove"); });
    return <output data-hook-row={row.id}>{row.label}</output>;
  }
  const app = mount(target, () => (
    <section ax-for={state.rows}>{(row: StatusRow) => <Row key={row.id} row={row} />}</section>
  ));
  return { app, state, events };
}

export function mountAsyncCreate({ target, hooks, load }: {
  target: Element;
  hooks: Pick<ComponentHooks, "onCreate">;
  load: () => Promise<string>;
}) {
  const state = { value: "Loading" };
  return mount(target, () => {
    hooks.onCreate(async () => {
      try {
        state.value = await load();
      } catch (error) {
        state.value = "Failed";
        throw error;
      }
    });
    return <output>{state.value}</output>;
  });
}

export function mountAdoptionPanel({ target, hooks, inspect }: {
  target: Element;
  hooks: Pick<ComponentHooks, "onCreate" | "onUpdate">;
  inspect: (vnode: MountedVNode, oldProps: Props | undefined) => void;
}) {
  const state = { rows: [{ id: 3, label: "North" }, { id: 8, label: "South" }], clicks: 0 };
  const ref = { current: null as Element | null };
  const lifecycle: string[] = [];
  directive("contract-adopt", (_value, vnode, oldProps) => inspect(vnode, oldProps));
  const app = mount(target, () => {
    hooks.onCreate(() => { lifecycle.push(`component create:${target.querySelector("button")?.textContent}`); });
    hooks.onUpdate(() => { lifecycle.push("component update"); });
    return (
      <section class="client" ax-contract-adopt ax-ref={ref}
        ax-create={({ dom }) => { lifecycle.push(`element create:${dom.querySelector("button")?.textContent}`); }}
        ax-update={() => { lifecycle.push("element update"); }}>
        <button type="button" onclick={() => { state.clicks++; }}>Client</button>
        <ul ax-for={state.rows}>{(row: StatusRow) => <li key={row.id}>{row.label}</li>}</ul>
        <output>{state.clicks}</output>
        <small>Ready</small>
      </section>
    );
  });
  return { app, state, ref, lifecycle };
}

const adoptionItems = {
  rows: [{ id: 1, label: "One" }, { id: 2, label: "Two" }],
  selected: "",
  select(label: string) { this.selected = label; },
};

function AdoptRows() {
  return <section><ul ax-for={adoptionItems.rows}>{(row: { id: number; label: string }) =>
    <li key={row.id}><button onclick={() => adoptionItems.select(row.label)}>{row.label}</button></li>
  }</ul><output>{adoptionItems.selected}</output></section>;
}

export function mountAdoptRows(target: Element) {
  return { app: mount(target, AdoptRows), state: adoptionItems };
}

export function mountInputFragment() {
  return <>Fragment {0}</>;
}

export function mountReservedTitles(target: Element) {
  const state = { rows: [{ id: 2, title: "First" }, { id: 5, title: "Second" }], hint: "First hint" };
  const app = mount(target, () => (
    <ul ax-for={state.rows}>{(row: { id: number; title: string }) => (
      <li key={row.id} title="Static title" data-row={row.id}>
        <span title={row.title} data-hint={state.hint}>{row.title}</span>
      </li>
    )}</ul>
  ));
  return { app, state };
}

export async function waitForOutput(output: Element, value: string) {
  if (output.textContent === value) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const observer = new MutationObserver(() => {
      if (output.textContent === value) {
        clearTimeout(deadline);
        observer.disconnect();
        resolve();
      }
    });
    const deadline = setTimeout(() => {
      observer.disconnect();
      reject(new Error(`Expected output ${value}, found ${output.textContent}`));
    }, 1500);
    observer.observe(output, { characterData: true, childList: true, subtree: true });
  });
}
