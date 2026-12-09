import { Fragment, jsx, type JSX, type Component, type Key, type Props, type View, type VNode, type Cleanup, type RepeatChild, type Ref } from "./jsx-runtime";
export { jsx as element, type VNode, type Ref, type ClassBinding, type StyleBinding } from "./jsx-runtime";

export type Directive = (value: unknown, vnode: VNode, oldProps?: Props) => false | void;
type Lifecycle = { vnode: VNode; cleanup?: (vnode: VNode) => void; remove?: (vnode: VNode) => void; dispose?: Cleanup };

type Parent = Element | DocumentFragment;
const svgNS = "http://www.w3.org/2000/svg";
const svgFragments = new WeakSet<DocumentFragment>();

function inheritsSvg(parent: Parent): boolean {
  return "namespaceURI" in parent
    ? parent.namespaceURI === svgNS && parent.localName !== "foreignObject"
    : svgFragments.has(parent);
}
type DomCursor = { nodes: ChildNode[]; index: number };
type Scope = { order: Instance[]; keys: Map<Key, Instance>; positionsDirty?: true; hydration?: DomCursor };
type Callback = (this: Element, event: Event) => unknown;
type SharedCallback = (row: unknown) => unknown;
type BoundHandler = { invoke: SharedCallback; values: unknown[]; index: number };
type Handler = Callback | BoundHandler;
type ScopedHandlers = { callbacks: WeakMap<Element, Handler> | null; count: number };
type BulkRows = { type: string; shape: Shape; observer: MutationObserver; owned: boolean; flat: boolean; handlers: Map<string, ScopedHandlers> };
type CreateHook = () => void | Cleanup | PromiseLike<void>;
type UpdateHook = () => void | Cleanup;
type ComponentHooks = {
  active: boolean;
  commit?: CreateHook[];
  cleanup?: Cleanup[];
  remove?: Cleanup[];
  disposers?: Cleanup[];
};
type HookOwner = { componentHooks?: ComponentHooks };
type Writer = (node: Element, value: unknown, previous: unknown, events: Events, bulk?: BulkRows, applied?: unknown[], fresh?: boolean) => void;
type BlockRecord = { shape: Shape; nodes: Element[]; values: unknown[]; bulk?: BulkRows };
type Shape = {
  create: (doc: Document) => { root: Element; nodes: Element[] };
  width: number;
  apply: (record: BlockRecord, values: unknown[], offset: number, events: Events, fresh?: boolean) => void;
  inert: boolean;
  eventSlots: { index: number; type: string }[];
  childSlots: number[];
  describe: (values: unknown[]) => JSX.Element;
  bindAdopted?: (record: BlockRecord, events: Events) => void;
  locateAdopted?: (root: Element) => Element[];
  specialize?: (reserved: ReadonlySet<string>) => Shape;
};
type Region = {
  scope: Scope;
  snapshot?: unknown[];
  bulk?: BulkRows;
};
type FixedRows = { type: string; shape: Shape; collect: (row: unknown, values: unknown[], offset: number) => Key };
type FixedEntries = { type: string; shape: Shape; values: unknown[]; count: number; width: number; bulk?: BulkRows };
type CompiledRepeat = { fixed: FixedRows; collection: unknown; render: unknown };
type BlockView = JSX.Element & { shape: Shape; values: unknown[] };
type Instance = HookOwner & {
  type: JSX.Element["type"] | null;
  position?: number;
  key?: Key;
  first: ChildNode;
  last: ChildNode;
  children?: Scope;
  props?: Props;
  capturedAttrs?: Record<string, string>;
  directiveAttrs?: Set<string>;
  lifecycle?: Lifecycle;
  omitted?: true;
  showReset?: Cleanup;
  classReset?: Cleanup;
  ref?: { value: Ref; release: Cleanup };
  block?: BlockRecord;
  region?: Region;
};

const mounted = new WeakSet<Element>();
const newScope = (): Scope => ({ order: [], keys: new Map() });
const internalProps = new Set(["children", "key", "ax-for", "ax-keep"]);
const lifecycleProps = new Set(["ax-create", "ax-update", "ax-cleanup", "ax-remove"]);
const builtInProps = new Set(["ax-if", "ax-show", "ax-text", "ax-class", "ax-style", "ax-html", "ax-ref"]);
const registeredDirectives = new Map<string, Directive>();
let extraReserved: Set<string> | null = null;
const reservedShapes = new WeakMap<Shape, { size: number; shape: Shape }>();

function attributeName(name: string): string {
  const normalized = name.toLowerCase();
  return normalized === "classname" ? "class" : normalized;
}

export function setPropNameReserved(name: string): void {
  if (typeof name !== "string" || !name || /[\s\0"'<>/=]/u.test(name)) {
    throw new TypeError("Axiu needs an attribute name to reserve");
  }
  (extraReserved ??= new Set()).add(attributeName(name));
}

function specializedShape(shape: Shape, names: Set<string>): Shape {
  const cached = reservedShapes.get(shape);
  if (cached?.size === names.size) {
    return cached.shape;
  }
  const specialized = shape.specialize?.(names) ?? shape;
  reservedShapes.set(shape, { size: names.size, shape: specialized });
  return specialized;
}

function isReservedProp(name: string): boolean {
  return internalProps.has(name) || lifecycleProps.has(name) || builtInProps.has(name);
}

export const directives = /* @__PURE__ */ Object.freeze({
  has: (name: string): boolean => registeredDirectives.has(name),
  get: (name: string): Directive | null => registeredDirectives.get(name) ?? null,
});

export const reservedProps = /* @__PURE__ */ Object.freeze({
  has: (name: string): boolean => isReservedProp(name) || (extraReserved?.has(attributeName(name)) ?? false),
});

let renderingComponent: HookOwner | null = null;
let creatingComponent = false;

function registerHook({ slot, callback, fresh }: {
  slot: "commit" | "cleanup" | "remove"; callback: CreateHook; fresh?: boolean;
}) {
  const owner = renderingComponent;
  if (!owner || typeof callback !== "function") {
    throw new TypeError("Axiu hooks need a callback registered during component render");
  }
  if (fresh !== void 0 && fresh !== creatingComponent) {
    return;
  }
  const hooks = (owner.componentHooks ??= { active: true });
  (hooks[slot] ??= []).push(callback);
}

export function onCreate(callback: CreateHook): void {
  registerHook({ slot: "commit", callback, fresh: true });
}

export function onUpdate(callback: UpdateHook): void {
  registerHook({ slot: "commit", callback, fresh: false });
}

export function onCleanup(callback: Cleanup): void {
  registerHook({ slot: "cleanup", callback });
}

export function onRemove(callback: Cleanup): void {
  registerHook({ slot: "remove", callback });
}

export function directive(name: string, callback: Directive): void {
  if (typeof name !== "string" || name.length === 0 || typeof callback !== "function") {
    throw new TypeError("Axiu needs a directive name and callback");
  }
  const prop = `ax-${name}`;
  if (isReservedProp(prop)) {
    throw new TypeError(`Axiu reserves ${prop}`);
  }
  registeredDirectives.set(prop, callback);
}

const childSlots = new WeakMap<Element, Scope>();

export function defineBlock(
  create: (doc: Document, reserved?: ReadonlySet<string>) => ReturnType<Shape["create"]>,
  names: (string | null)[], nodeIndices: number[], describe: Shape["describe"], locate: ((root: Element) => Element[]) | undefined,
  bind: (writers: (Writer | null)[]) => Shape["apply"],
  shared: Record<number, SharedCallback> = {},
  locateAdopted = locate,
  attributeNames?: readonly string[],
): Shape {
  const eventSlots: Shape["eventSlots"] = [];
  const sharedSlots = new Map(Object.entries(shared).map(([i, invoke]) => [Number(i), invoke]));
  const dynamicChildren: number[] = [];
  const writers = names.map((name, index): Writer | null => {
      if (name === "ax-keep") {
        // The generated guard still uses this value slot, but never calls a writer for it.
        return null;
      }
      if (name !== null) {
        if (name.startsWith("on")) {
          const type = name.slice(2);
          eventSlots.push({ index: nodeIndices[index], type });
          const invoke = sharedSlots.get(index);
          if (invoke) {
            // The generated writer calls this once per mounted slot. Dispatch reads the applied value.
            return (node, _, __, events, bulk, applied) => events.addShared(node, type, { invoke, values: applied!, index }, bulk);
          }
          // The generated patch calls ordinary event writers only when the binding changes.
          return (node, value, _previous, events, bulk) => events.set(node, type, typeof value === "function" ? (value as Callback) : null, bulk);
        }
        const attr = name === "className" ? "class" : name;
        const isBoolean = booleanAttrs.has(attr.toLowerCase());
        return (node, value) => writeAttribute(node, attr, isBoolean, value);
      }
      dynamicChildren.push(nodeIndices[index]);
      // A dynamic child can still be an arbitrary View. The static DOM around it is shared.
      return (node, value, previous, events, bulk, _applied, fresh) => {
        const scalar = typeof value === "string" || typeof value === "number" || typeof value === "bigint";
        const first = node.firstChild as ChildNode | null;
        if (fresh && scalar && first?.nodeType === 3) {
          if (value !== "") first.nodeValue = String(value);
        } else if (scalar && first?.nodeType === 3 && !childSlots.has(node)) {
          const text = String(value);
          if (first.nodeValue !== text) {
            first.nodeValue = text;
          }
        } else if (scalar && !first) {
          node.append(node.ownerDocument.createTextNode(String(value)));
        } else {
          if (fresh) {
            first?.remove();
            if (value === undefined) return;
          }
          if (bulk) bulk.flat = false;
          let scope = childSlots.get(node);
          if (!scope) {
            scope = newScope();
            if (node.firstChild) {
              const text = node.firstChild as ChildNode;
              scope.order.push({ type: null, first: text, last: text, position: 0 });
            }
            childSlots.set(node, scope);
          }
          reconcile(node, null, scope, value as View, events);
        }
      };
  });
  function materialize(reserved?: ReadonlySet<string>): Shape["create"] {
    if (!locate) {
      return reserved ? (doc) => create(doc, reserved) : create;
    }
    const templates = new WeakMap<Document, Element>();
    return (doc) => {
      let template = templates.get(doc);
      if (!template) {
        template = create(doc, reserved).root;
        templates.set(doc, template);
      }
      const root = template.cloneNode(true) as Element;
      return { root, nodes: locate(root) };
    };
  }
  const shape: Shape = {
    create: materialize(),
    describe: sharedSlots.size ? (values) => {
      // Shape changes can adopt a block as JSX. Materialize regular callbacks only on this path.
      const generic = values.slice();
      for (const [index, invoke] of sharedSlots) {
        const row = values[index];
        generic[index] = () => invoke(row);
      }
      return describe(generic);
    } : describe,
    locateAdopted,
    bindAdopted: sharedSlots.size ? (record, events) => {
      for (const [index, invoke] of sharedSlots) {
        const node = record.nodes[nodeIndices[index]];
        events.set(node, names[index]!.slice(2), null);
        events.addShared(node, names[index]!.slice(2), { invoke, values: record.values, index });
      }
    } : void 0,
    inert: !!locate,
    eventSlots,
    childSlots: dynamicChildren,
    width: names.length,
    apply: bind(writers),
  };
  if (attributeNames?.length) {
    let policyKey = "";
    let policyShape = shape;
    shape.specialize = (reserved) => {
      const excluded = attributeNames.filter(name => reserved.has(name));
      const key = excluded.join("\0");
      if (key === policyKey) {
        return policyShape;
      }
      const blocked = new Set(excluded);
      const noop = () => {};
      const scoped = {
        ...shape,
        specialize: void 0,
        create: materialize(blocked),
        apply: bind(writers.map((writer, index) => {
          const name = names[index];
          return name !== null && blocked.has(attributeName(name)) ? noop : writer;
        })),
        eventSlots: eventSlots.filter(slot => !blocked.has(`on${slot.type}`)),
        bindAdopted: sharedSlots.size ? (record: BlockRecord, events: Events) => {
          for (const [index, invoke] of sharedSlots) {
            const name = names[index]!;
            if (!blocked.has(name)) {
              const node = record.nodes[nodeIndices[index]];
              const type = name.slice(2);
              events.set(node, type, null);
              events.addShared(node, type, { invoke, values: record.values, index });
            }
          }
        } : void 0,
      };
      policyKey = key;
      policyShape = scoped;
      return scoped;
    };
  }
  return shape;
}

export function block(type: string, shape: Shape, values: unknown[], key: Key): BlockView {
  if (extraReserved && shape.specialize) {
    shape = specializedShape(shape, extraReserved);
  }
  return { type, key, shape, values, props: {} };
}

const compiledRepeats = new WeakMap<JSX.Element, CompiledRepeat>();

export function repeated(type: string, props: Props, fixed: FixedRows): JSX.Element {
  const view = jsx(type, props);
  compiledRepeats.set(view, { fixed, collection: props["ax-for"], render: props.children });
  return view;
}

function compiledRepeat({ view, collection, render }: { view: JSX.Element; collection: unknown; render: unknown }) {
  const compiled = compiledRepeats.get(view);
  if (!compiled || compiled.collection !== collection || compiled.render !== render) {
    return null;
  }
  const { fixed } = compiled;
  if (extraReserved && fixed.shape.specialize) {
    const shape = specializedShape(fixed.shape, extraReserved);
    if (shape !== fixed.shape) {
      return { ...compiled, fixed: { ...fixed, shape } };
    }
  }
  return compiled;
}

let activeDispatch: Events | null = null;
let skipAutomaticUpdate = false;
type AppPhase = "idle" | "render" | "patch" | "commit" | "event" | "unmount";
type EngineState = { app: Mount; phase: AppPhase; event: Event | null };
export type AppState = Readonly<EngineState>;
const engineStates = new WeakMap<Mount, EngineState>();
let activeEngine: EngineState | null = null;
type VNodeOwner = Lifecycle & { instance: Instance; events: Events; applied: Props; writes?: Set<string> };
const vnodeOwners = new WeakMap<VNode, VNodeOwner>();
const localRepeats = new WeakMap<VNode, JSX.Element>();

export function getAppState(app?: Mount): AppState | null {
  const state = app === void 0 ? activeEngine : engineStates.get(app);
  return state ? Object.freeze({ app: state.app, phase: state.phase, event: state.event }) : null;
}

function callbackPromise(value: object): Promise<unknown> | null {
  try {
    const then = (value as PromiseLike<unknown>).then;
    // Read the then method once and let the platform handle settlement and assimilation.
    return typeof then === "function" ? Promise.resolve({ then: then.bind(value) }) : null;
  } catch (error) {
    return Promise.reject(error);
  }
}

class Events {
  private listeners = new Map<string, {
    handlers: WeakMap<Element, Handler | ScopedHandlers>;
    primary: ScopedHandlers | null;
    count: number;
    dispatch: EventListener;
  }>();
  afterPatch?: (() => void)[];
  declare localUpdates?: Set<VNode>;
  private target: Element;
  private update: () => void;
  readonly scheduleUpdate: (timeout?: number) => void;
  readonly requestLocal: (vnode: VNode) => void;

  constructor({ target, update, scheduleUpdate, state, requestLocal }: {
    target: Element; update: () => void; scheduleUpdate: Events["scheduleUpdate"]; state: EngineState;
    requestLocal: Events["requestLocal"];
  }) {
    this.target = target;
    this.update = update;
    this.scheduleUpdate = scheduleUpdate;
    this.state = state;
    this.requestLocal = requestLocal;
  }

  readonly state: EngineState;

  // Compiled shared slots register only on their own newly created node.
  addShared(node: Element, type: string, callback: BoundHandler, bulk?: BulkRows) {
    const entry = this.listeners.get(type) ?? this.listen(type);
    entry.count++;
    if (!bulk) {
      entry.handlers.set(node, callback);
      return;
    }
    let group = bulk.handlers.get(type);
    if (!group) bulk.handlers.set(type, group = { callbacks: new WeakMap(), count: 0 });
    // One group can use its own index directly. Additional groups share the node directory.
    if (!entry.primary && !group.count) entry.primary = group;
    group.count++;
    group.callbacks!.set(node, callback);
    if (entry.primary !== group) entry.handlers.set(node, group);
  }

  set(node: Element, type: string, callback: Handler | null, bulk?: BulkRows) {
    let existing = this.listeners.get(type);
    const primary = existing?.primary;
    const prior = existing?.handlers.get(node) ?? (primary?.callbacks?.has(node) ? primary : undefined);
    const scoped = typeof prior === "object" && "callbacks" in prior ? prior : undefined;
    if (!callback) {
      if (existing && prior) {
        if (prior !== primary) existing.handlers.delete(node);
        if (scoped) {
          if (!scoped.callbacks?.delete(node)) return;
          scoped.count--;
          if (!scoped.count && scoped === primary) existing.primary = null;
        }
        this.release(type, 1);
      }
      return;
    }
    if (scoped?.callbacks) {
      scoped.callbacks.set(node, callback);
      return;
    }
    if (!existing) existing = this.listen(type);
    if (!prior || scoped) existing.count++;
    if (!bulk || (prior && !scoped)) {
      existing.handlers.set(node, callback);
      return;
    }
    let group = bulk.handlers.get(type);
    if (!group) bulk.handlers.set(type, group = { callbacks: new WeakMap(), count: 0 });
    if (!existing.primary && !group.count) existing.primary = group;
    group.count++;
    group.callbacks!.set(node, callback);
    if (existing.primary !== group) existing.handlers.set(node, group);
  }

  private listen(type: string) {
    const dispatch = (event: Event) => {
      let handled = false;
      let settlements: Promise<unknown>[] | null = null;
      const parent = activeDispatch;
      const parentSkipped = skipAutomaticUpdate;
      const outerEngine = activeEngine;
      const { phase, event: outerEvent } = this.state;
      activeDispatch = this;
      skipAutomaticUpdate = false;
      activeEngine = this.state;
      this.state.phase = "event";
      this.state.event = event;
      try {
        for (const item of event.composedPath()) {
          if (item === this.target) {
            break;
          }
          // app.update() inside a callback can replace the entire listener bucket.
          const bucket = this.listeners.get(type);
          const node = item as Element;
          const entry = bucket?.handlers.get(node);
          const handler = typeof entry === "object" && "callbacks" in entry ? entry.callbacks?.get(node)
            : entry ?? bucket?.primary?.callbacks?.get(node);
          if (handler) {
            handled = true;
            const result = typeof handler === "function" ? handler.call(node, event) : handler.invoke(handler.values[handler.index]);
            if (result && (typeof result === "object" || typeof result === "function")) {
              const promise = callbackPromise(result);
              if (promise) {
                (settlements ??= []).push(promise);
              }
            }
            if (event.cancelBubble) {
              break;
            }
          }
        }
      } finally {
        const skipped = skipAutomaticUpdate;
        activeDispatch = parent;
        skipAutomaticUpdate = parentSkipped;
        this.state.phase = phase;
        this.state.event = outerEvent;
        activeEngine = outerEngine;
        if (settlements) {
          for (const promise of settlements) {
            void promise.then(
              () => { if (!skipped) { this.update(); } },
              (error) => {
                console.error("Axiu delegated callback rejected:", error);
                if (!skipped) {
                  this.update();
                }
              },
            );
          }
        }
        if (handled && !skipped) {
          this.update();
        }
      }
    };
    const entry = { handlers: new WeakMap<Element, Handler | ScopedHandlers>(), primary: null, count: 0, dispatch };
    this.listeners.set(type, entry);
    this.target.addEventListener(type, dispatch);
    return entry;
  }

  private release(type: string, count: number) {
    const entry = this.listeners.get(type)!;
    if ((entry.count -= count) === 0) {
      this.target.removeEventListener(type, entry.dispatch);
      this.listeners.delete(type);
    }
  }

  retire(bulk: BulkRows) {
    for (const [type, group] of bulk.handlers) {
      group.callbacks = null;
      if (group.count) {
        const entry = this.listeners.get(type)!;
        if (entry.primary === group) entry.primary = null;
        this.release(type, group.count);
      }
    }
    bulk.handlers.clear();
  }

  clear(node: Element) {
    for (const type of this.listeners.keys()) {
      this.set(node, type, null);
    }
  }

  dispose() {
    for (const [type, entry] of this.listeners) {
      this.target.removeEventListener(type, entry.dispatch);
    }
    this.listeners.clear();
  }
}

const booleanAttrs = new Set([
  "allowfullscreen", "autofocus", "autoplay", "checked", "controls", "default", "disabled", "formnovalidate",
  "hidden", "inert", "loop", "multiple", "muted", "nomodule", "novalidate", "open", "playsinline", "readonly", "required", "reversed", "selected",
]);

function writeProp(node: Element, name: string, value: unknown, previous: unknown, events: Events) {
  if (extraReserved?.has(attributeName(name))) {
    return;
  }
  if (/^on/i.test(name)) {
    // Keep event-like names out of HTML's case-insensitive attribute writer.
    if (previous !== value && name === name.toLowerCase()) {
      events.set(node, name.slice(2), typeof value === "function" ? (value as Callback) : null);
    }
  } else {
    const attr = name === "className" ? "class" : name;
    writeAttribute(node, attr, booleanAttrs.has(attr.toLowerCase()), value);
  }
}

function writeAttribute(node: Element, attr: string, isBoolean: boolean, value: unknown) {
  const normalized = isBoolean ? (value ? "" : null) : value == null ? null : String(value);
  if (normalized === null) {
    node.removeAttribute(attr);
  } else if (node.getAttribute(attr) !== normalized) {
    node.setAttribute(attr, normalized);
  }
}

export function setAttribute(name: string, value: unknown, vnode: VNode): void {
  const owner = vnodeOwners.get(vnode);
  const state = owner?.events.state;
  if (!owner || owner.instance.first !== vnode.dom ||
      !state || engineStates.get(state.app) !== state || state.phase === "unmount" ||
      (activeEngine && activeEngine !== state)) {
    throw new TypeError("Axiu needs a live VNode from the current mount");
  }
  if (typeof name !== "string" || !name || /[\s\0"'<>/=]/u.test(name)) {
    throw new TypeError("Axiu cannot write this attribute name");
  }
  const attr = attributeName(name);
  if (reservedProps.has(attr) || /^(?:srcdoc|innerhtml|outerhtml|__proto__)$/u.test(attr) || registeredDirectives.has(attr)) {
    throw new TypeError("Axiu cannot write this attribute name");
  }
  const { instance, events, applied } = owner;
  if (attr.startsWith("on")) {
    if (name !== attr || attr.length === 2 || (value != null && typeof value !== "function")) {
      throw new TypeError("Axiu needs a delegated handler or null");
    }
    events.set(vnode.dom, name.slice(2), typeof value === "function" ? value as Callback : null);
  } else {
    writeProp(vnode.dom, name, value, applied[name], events);
  }
  vnode.props[name] = applied[name] = value;
  if (instance.props !== applied) {
    (owner.writes ??= new Set()).add(name);
  }
  if (name.startsWith("ax-")) {
    if (value == null) {
      instance.directiveAttrs?.delete(name);
    } else {
      (instance.directiveAttrs ??= new Set()).add(name);
    }
  }
}

export function updateVnode(vnode: VNode): void {
  const owner = vnodeOwners.get(vnode);
  const state = owner?.events.state;
  if (!owner || owner.instance.first !== vnode.dom || !state || engineStates.get(state.app) !== state ||
      state.phase === "unmount" || (activeEngine && activeEngine !== state)) {
    throw new TypeError("Axiu needs a live VNode from the current mount");
  }
  owner.events.requestLocal(vnode);
}

function applyClassBinding({ node, value }: { node: Element; value: unknown }): Cleanup | void {
  if (typeof value === "string" || Array.isArray(value)) {
    const before = node.getAttribute("class");
    const after = typeof value === "string" ? value : value.join(" ");
    writeAttribute(node, "class", false, after);
    return () => {
      if (node.getAttribute("class") === after) {
        writeAttribute(node, "class", false, before);
      }
    };
  }
  if (value === null || typeof value !== "object") {
    return;
  }
  const changed = new Map<string, boolean>();
  for (const [names, condition] of Object.entries(value)) {
    const enabled = Boolean(typeof condition === "function" ? condition() : condition);
    for (const name of names.split(/[\t\n\f\r ]+/)) {
      if (name && node.classList.contains(name) !== enabled) {
        if (!changed.has(name)) {
          changed.set(name, !enabled);
        }
        node.classList.toggle(name, enabled);
      }
    }
  }
  return () => {
    for (const [name, before] of changed) {
      node.classList.toggle(name, before);
    }
  };
}

const htmlSanitizer = {
  elements: ["b", "blockquote", "br", "cite", "code", "dd", "div", "dl", "dt", "em", "h1", "h2", "h3", "h4",
    "h5", "h6", "hr", "i", "kbd", "li", "mark", "ol", "p", "pre", "s", "samp", "small", "span", "strong", "sub", "sup", "u", "ul"],
  attributes: ["dir", "lang", "title"],
};

function sanitizedChildren({ node, value }: { node: Element; value: unknown }): View[] {
  if (typeof value !== "string" || !value || /^(script|style)$/.test(node.localName)) {
    return [];
  }
  // Parse outside the live document and render only the sanitized HTML vocabulary as children.
  const container = node.ownerDocument.implementation.createHTMLDocument("").createElement("div") as HTMLDivElement & {
    setHTML?: (input: string, options: { sanitizer: typeof htmlSanitizer }) => void;
  };
  if (typeof container.setHTML !== "function") {
    return [];
  }
  container.setHTML(value, { sanitizer: htmlSanitizer });
  const toView = (child: ChildNode): View => {
    if (child.nodeType === 3) {
      return child.nodeValue;
    }
    if (child.nodeType !== 1) {
      return null;
    }
    const element = child as Element;
    const props: Props = { children: Array.from(element.childNodes, toView) };
    for (const attr of element.attributes) {
      props[attr.name] = attr.value;
    }
    return jsx(element.localName, props);
  };
  return Array.from(container.childNodes, toView);
}

function viewEntries(value: View, result: (JSX.Element | string)[]) {
  if (value == null || typeof value === "boolean") {
    return;
  }
  if (Array.isArray(value)) {
    for (const child of value) {
      viewEntries(child, result);
    }
  } else if (typeof value === "object" && "type" in value && "props" in value) {
    result.push(value);
  } else if (typeof value === "string" || typeof value === "number" || typeof value === "bigint") {
    result.push(String(value));
  } else {
    throw new TypeError("Unsupported JSX child");
  }
}

function cleanupLifecycle(lifecycle: Lifecycle) {
  const { cleanup, dispose, vnode } = lifecycle;
  delete lifecycle.cleanup;
  delete lifecycle.dispose;
  cleanup?.(vnode);
  dispose?.();
}

function cleanupComponent(hooks: ComponentHooks) {
  const { cleanup, disposers } = hooks;
  delete hooks.cleanup;
  delete hooks.disposers;
  if (cleanup) {
    for (const callback of cleanup) {
      callback();
    }
  }
  if (disposers) {
    for (const dispose of disposers) {
      dispose();
    }
  }
}

function renderComponent({ owner, component, props, fresh }: {
  owner: HookOwner; component: Component; props: Props; fresh: boolean;
}): View {
  const hooks = owner.componentHooks;
  if (hooks) {
    cleanupComponent(hooks);
    delete hooks.remove;
  }
  const outer = renderingComponent;
  const outerFresh = creatingComponent;
  const engine = activeEngine;
  const outerPhase = engine?.phase;
  renderingComponent = owner;
  creatingComponent = fresh;
  if (engine) {
    engine.phase = "render";
  }
  try {
    return component(props);
  } finally {
    renderingComponent = outer;
    creatingComponent = outerFresh;
    if (engine) {
      engine.phase = outerPhase!;
    }
  }
}

function commitComponent({ hooks, events, fresh }: { hooks: ComponentHooks; events: Events; fresh: boolean }) {
  const callbacks = hooks.commit;
  delete hooks.commit;
  if (callbacks) {
    const queue = (events.afterPatch ??= []);
    for (const callback of callbacks) {
      queue.push(() => {
        const result = callback();
        if (typeof result === "function") {
          (hooks.disposers ??= []).push(result);
        } else if (result && typeof result === "object") {
          void callbackPromise(result)?.then(
            () => { if (fresh && hooks.active) { events.scheduleUpdate(); } },
            (error) => {
              console.error(`Axiu ${fresh ? "onCreate" : "onUpdate"} rejected:`, error);
              if (fresh && hooks.active) {
                events.scheduleUpdate();
              }
            },
          );
        }
      });
    }
  }
}

function releaseComponent({ hooks, removals }: { hooks: ComponentHooks; removals: Cleanup[] | null }): Cleanup[] | null {
  hooks.active = false;
  cleanupComponent(hooks);
  if (hooks.remove) {
    for (const remove of hooks.remove) {
      (removals ??= []).push(remove);
    }
    delete hooks.remove;
  }
  return removals;
}

function bindRef({ instance, value, vnode }: { instance: Instance; value: Ref; vnode: VNode }) {
  const { dom } = vnode;
  if (typeof value === "function") {
    const dispose = value(dom, vnode);
    instance.ref = { value, release: () => {
      try {
        value(null, vnode);
      } finally {
        if (typeof dispose === "function") {
          dispose();
        }
      }
    } };
  } else {
    value.current = dom;
    instance.ref = { value, release: () => {
      if (value.current === dom) {
        value.current = null;
      }
    } };
  }
}

function releaseInstance(instance: Instance, events: Events, removals: (() => void)[] | null = null) {
  if (instance.lifecycle) {
    vnodeOwners.delete(instance.lifecycle.vnode);
  }
  instance.region?.bulk?.observer.disconnect();
  if (instance.children) {
    for (const child of instance.children.order) {
      removals = releaseInstance(child, events, removals);
    }
  }
  if (instance.block) {
    const { shape, nodes } = instance.block;
    for (const { index, type } of shape.eventSlots) {
      events.set(nodes[index], type, null);
    }
    for (const index of shape.childSlots) {
      const node = nodes[index];
      const scope = childSlots.get(node);
      if (scope) {
        for (const child of scope.order) {
          removals = releaseInstance(child, events, removals);
        }
        childSlots.delete(node);
      }
    }
  } else if (typeof instance.type === "string" && !instance.omitted) {
    events.clear(instance.first as Element);
  }
  if (instance.ref) {
    const { release } = instance.ref;
    delete instance.ref;
    release();
  }
  const lifecycle = instance.lifecycle;
  if (lifecycle) {
    delete instance.lifecycle;
    cleanupLifecycle(lifecycle);
    const { remove, vnode } = lifecycle;
    if (remove) {
      (removals ??= []).push(() => remove(vnode));
    }
  }
  if (instance.componentHooks) {
    removals = releaseComponent({ hooks: instance.componentHooks, removals });
  }
  return removals;
}

function removeInstance(instance: Instance, events: Events) {
  const removals = releaseInstance(instance, events);
  // Retire the owned range without emptying the DOM of detached elements held by consumers.
  for (let node: ChildNode | null = instance.first; node; ) {
    const next: ChildNode | null = node === instance.last ? null : node.nextSibling;
    node.remove();
    node = next;
  }
  if (removals) {
    for (const remove of removals) {
      remove();
    }
  }
}

function isInertBlock(instance: Instance): boolean {
  const record = instance.block;
  if (!record?.shape.inert) {
    return false;
  }
  for (const slot of record.shape.childSlots) {
    if (childSlots.has(record.nodes[slot])) {
      return false;
    }
  }
  return true;
}

function retainedSubsequence(positions: number[]): Set<number> {
  const tails: number[] = [];
  const previous: number[] = [];
  for (let i = 0; i < positions.length; i++) {
    if (positions[i] < 0) {
      continue;
    }
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (positions[tails[mid]] < positions[i]) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    previous[i] = tails[low - 1] ?? -1;
    tails[low] = i;
  }
  const keep = new Set<number>();
  for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]) {
    keep.add(i);
  }
  return keep;
}

function reconcile(parent: Parent, end: ChildNode | null, scope: Scope, value: View, events: Events, keyed = false) {
  const entries: (JSX.Element | string)[] = [];
  viewEntries(value, entries);
  reconcileEntries(parent, end, scope, entries, events, keyed);
}

function hydrateDomToVnode(parent: Parent): DomCursor {
  // Capture one level at a time. An incompatible subtree is retired without traversing it.
  return { nodes: Array.from(parent.childNodes), index: 0 };
}

function hydrateEntry({ parent, end, cursor, view, events }: {
  parent: Parent; end: ChildNode | null; cursor: DomCursor; view: JSX.Element | string; events: Events;
}): Instance {
  if (typeof view !== "string" && (view.type === Fragment || typeof view.type === "function")) {
    const doc = parent.ownerDocument;
    const first = doc.createComment("");
    const last = doc.createComment("");
    const children = newScope();
    const instance: Instance = { type: view.type, key: view.key, first, last, children };
    const value = typeof view.type === "function"
      ? renderComponent({ owner: instance, component: view.type, props: view.props, fresh: true })
      : view.props.children as View;
    const anchor = cursor.nodes[cursor.index] ?? end;
    parent.insertBefore(first, anchor);
    reconcileHydratedRange({ parent, end, scope: children, cursor, value, events });
    parent.insertBefore(last, cursor.nodes[cursor.index] ?? end);
    if (instance.componentHooks) {
      commitComponent({ hooks: instance.componentHooks, events, fresh: true });
    }
    return instance;
  }

  const old = cursor.nodes[cursor.index];
  let instance: Instance | null = null;
  if (old) {
    cursor.index++;
    if (typeof view === "string") {
      if (old.nodeType === 3) {
        instance = { type: null, first: old, last: old };
      }
    } else if (typeof view.type === "string" && old.nodeType === 1) {
      const node = old as Element;
      const svg = view.type === "svg" || inheritsSvg(parent);
      if (node.localName === (svg ? view.type : view.type.toLowerCase()) &&
          node.namespaceURI === (svg ? svgNS : "http://www.w3.org/1999/xhtml")) {
        const children = newScope();
        if (node.firstChild) {
          children.hydration = hydrateDomToVnode(node);
        }
        const capturedAttrs: Record<string, string> = Object.create(null);
        for (const attr of node.attributes) {
          capturedAttrs[attr.name] = attr.value;
        }
        instance = { type: view.type, key: view.key, first: node, last: node, children, capturedAttrs };
      }
    }
  }
  let patched: Instance;
  if (instance?.capturedAttrs && typeof view !== "string" && "shape" in view) {
    const { shape, values } = view as BlockView;
    const generic = shape.describe(values);
    generic.key = view.key;
    const adopted = patch(parent, end, instance, generic, events);
    const root = adopted.first as Element;
    if (shape.locateAdopted) {
      const nodes = shape.locateAdopted(root);
      if (shape.childSlots.length) {
        transferAdoptedChildren({ instance: adopted, slots: new Set(shape.childSlots.map(index => nodes[index])) });
      }
      const block = { shape, nodes, values };
      shape.bindAdopted?.(block, events);
      patched = { type: view.type, key: view.key, first: root, last: root, block };
    } else {
      patched = adopted;
    }
  } else {
    patched = patch(parent, end, instance, view, events);
  }
  if (patched.first.parentNode !== parent) {
    parent.insertBefore(patched.first, old?.parentNode === parent ? old : cursor.nodes[cursor.index] ?? end);
  }
  if (!instance) {
    old?.remove();
  }
  return patched;
}

function reconcileHydratedRange({ parent, end, scope, cursor, value, events }: {
  parent: Parent; end: ChildNode | null; scope: Scope; cursor: DomCursor; value: View; events: Events;
}) {
  const entries: (JSX.Element | string)[] = [];
  viewEntries(value, entries);
  reconcileEntries(parent, end, scope, entries, events, false, cursor);
}

function reconcileEntries(parent: Parent, end: ChildNode | null, scope: Scope, input: (JSX.Element | string)[] | FixedEntries, events: Events, keyed: boolean, sharedCursor?: DomCursor) {
  const old = scope.order;
  const entries = Array.isArray(input) ? input : null;
  const fixed = entries ? null : input as FixedEntries;
  const count = fixed ? fixed.count : entries!.length;
  const width = fixed ? fixed.width : 0;
  const stride = width + 1;
  // Equal keys in equal positions already have a validated index. Still apply every binding.
  if (keyed && entries && count !== 0 && count === old.length && entries.every((entry, i) =>
    typeof entry !== "string" && "shape" in entry && entry.key != null && entry.key === old[i].key &&
      (entry as BlockView).shape === old[i].block?.shape && entry.type === old[i].type)) {
    for (let i = 0; i < entries.length; i++) {
      const record = old[i].block!;
      record.shape.apply(record, (entries[i] as BlockView).values, 0, events);
    }
    return;
  }
  const keys = new Map<Key, Instance | null>();
  for (let i = 0, start = 0; i < count; i++, start += stride) {
    const entry = entries?.[i];
    const key = fixed ? (fixed.values[start + width] as Key | null | undefined) ?? null
      : typeof entry === "string" ? null : entry!.key ?? null;
    if (key === null) {
      if (keyed) {
        throw new TypeError("Every ax-for entry must declare a key");
      }
      continue;
    }
    if ((typeof key !== "string" && typeof key !== "symbol" && !Number.isFinite(key)) || keys.has(key)) {
      throw new TypeError("Invalid or duplicate JSX key in the same scope");
    }
    keys.set(key, null);
  }
  const cursor = sharedCursor ?? scope.hydration;
  if (cursor) {
    for (let i = 0, offset = 0; i < count; i++, offset += stride) {
      let entry: JSX.Element | string;
      if (fixed) {
        const key = fixed.values[offset + width] as Key;
        entry = { type: fixed.type, props: {}, key, shape: fixed.shape, values: fixed.values.slice(offset, offset + width) } as BlockView;
      } else {
        entry = entries![i];
      }
      const instance = hydrateEntry({ parent, end, cursor, view: entry, events });
      instance.position = i;
      scope.order.push(instance);
      if (instance.key != null) {
        keys.set(instance.key, instance);
      }
    }
    scope.keys = keys as Map<Key, Instance>;
    if (!sharedCursor) {
      for (let i = cursor.index; i < cursor.nodes.length; i++) {
        cursor.nodes[i].remove();
      }
      delete scope.hydration;
    }
    return;
  }
  const next: Instance[] = [];
  const positions: number[] = [];
  if (scope.positionsDirty) {
    // Single removal updates the authoritative order. Refresh cached positions only for structural planning.
    for (let i = 0; i < old.length; i++) old[i].position = i;
    delete scope.positionsDirty;
  }
  // The index and the previous order survive independently. Track retention by position.
  const retained = new Uint8Array(old.length);
  let retainedCount = 0;
  let disorder = false;
  let furthest = -1;
  let unkeyed = 0;
  for (let i = 0, start = 0; i < count; i++, start += stride) {
    const entry = entries?.[i];
    const key = fixed ? fixed.values[start + width] as Key : typeof entry === "string" ? null : entry!.key ?? null;
    const type = fixed ? fixed.type : typeof entry === "string" ? null : entry!.type;
    let candidate: Instance | undefined;
    if (key === null) {
      while (old[unkeyed]?.key != null) {
        unkeyed++;
      }
      candidate = old[unkeyed++];
    } else {
      candidate = scope.keys.get(key);
    }
    const instance = candidate && candidate.type === type ? candidate : null;
    const position = instance ? instance.position! : -1;
    if (instance) {
      retained[position] = 1;
      retainedCount++;
      disorder ||= position < furthest;
      furthest = position;
    }
    let patched: Instance;
    if (fixed) {
      patched = patchBlock(parent, end, instance, fixed.type, key!, fixed.shape, fixed.values, start, events, fixed.bulk);
    } else {
      patched = patch(parent, end, instance, entry!, events);
    }
    next.push(patched);
    positions.push(position);
    if (key !== null) {
      keys.set(key, patched);
    }
  }

  const bulk = fixed?.bulk;
  if (bulk?.observer.takeRecords().length) bulk.owned = false;
  if (keyed && end === null && retainedCount === 0 && old.length > 0 && parent.childNodes.length === old.length &&
      old.every((entry) => entry.first.parentNode === parent && isInertBlock(entry))) {
    // A full clear owns every child. Leave the contents of detached rows intact.
    for (const entry of old) {
      releaseInstance(entry, events);
    }
    parent.textContent = "";
  } else if (retainedCount !== old.length) {
    for (let i = 0; i < old.length; i++) {
      if (!retained[i]) {
        removeInstance(old[i], events);
      }
    }
  }
  const keep = disorder ? retainedSubsequence(positions) : null;
  let anchor = end;
  let i = next.length - 1;
  if (keyed && i > 0 && positions[i] < 0 && positions[i - 1] < 0) {
    let start = i;
    while (start >= 0 && positions[start] < 0 && isInertBlock(next[start])) {
      start--;
    }
    if (i - start > 1) {
      let appended = false;
      // Native append stages its arguments in one fragment. Leave long or anchored runs iterative.
      if (end === null && i - start <= 16384) {
        const nodes = [];
        for (let j = start + 1; j <= i; j++) {
          const row = next[j];
          row.position = j;
          nodes.push(row.first);
        }
        try {
          parent.append(...nodes);
          appended = true;
        } catch (error) {
          // A mount deep in the JS stack can have less room for argument expansion.
          if (!(error instanceof RangeError) || nodes.some((node) => node.parentNode)) throw error;
        }
      }
      if (!appended) {
        const fragment = parent.ownerDocument.createDocumentFragment();
        for (let j = start + 1; j <= i; j++) {
          next[j].position = j;
          fragment.appendChild(next[j].first);
        }
        parent.insertBefore(fragment, end);
      }
      anchor = next[start + 1].first;
      i = start;
    }
  }
  for (; i >= 0; i--) {
    const entry = next[i];
    entry.position = i;
    const { first, last } = entry;
    if ((positions[i] < 0 || (keep && !keep.has(i))) && (last.parentNode !== parent || last.nextSibling !== anchor)) {
      const moveBefore = (parent as Element & { moveBefore?: (node: Node, anchor: Node | null) => void }).moveBefore;
      for (let node: ChildNode | null = first; node; ) {
        const sibling: ChildNode | null = node === last ? null : node.nextSibling;
        if (node.parentNode === parent && moveBefore && parent.isConnected) {
          moveBefore.call(parent, node, anchor);
        } else {
          parent.insertBefore(node, anchor);
        }
        node = sibling;
      }
    }
    anchor = first;
  }
  scope.order = next;
  scope.keys = keys as Map<Key, Instance>;
  bulk?.observer.takeRecords();
}

function transposeFixed(parent: Element, scope: Scope, bulk: BulkRows, fixed: FixedRows,
  values: unknown[], stride: number, first: number, events: Events): boolean {
  const { order, keys } = scope;
  const { shape, type } = fixed;
  const right = keys.get(values[first * stride + shape.width] as Key);
  const last = right && (scope.positionsDirty ? order.indexOf(right) : right.position);
  // With at least two intervening rows, the LIS retains the entire middle segment.
  // Leave short, ambiguous reorderings to the normal placement algorithm.
  if (last === undefined || last - first < 3 || values[last * stride + shape.width] !== order[first].key) return false;
  const left = order[first];
  for (let i = first, offset = first * stride; i < order.length; i++, offset += stride) {
    const row = order[i === first ? last : i === last ? first : i];
    if (row.key !== values[offset + shape.width] || row.type !== type || row.block?.shape !== shape) return false;
  }
  for (let i = 0, offset = 0; i < order.length; i++, offset += stride) {
    shape.apply(order[i === first ? last : i === last ? first : i].block!, values, offset, events);
  }
  if (bulk.observer.takeRecords().length) bulk.owned = false;
  const moveBefore = (parent as Element & { moveBefore?: (node: Node, anchor: Node | null) => void }).moveBefore;
  const place = (row: Instance, position: number) => {
    const node = row.first;
    const anchor = order[position + 1]?.first ?? null;
    row.position = position;
    if (node.parentNode === parent) {
      if (node.nextSibling === anchor) return;
      if (moveBefore && parent.isConnected) {
        moveBefore.call(parent, node, anchor);
        return;
      }
    }
    parent.insertBefore(node, anchor);
  };
  // Same placement order as reconciliation: from the trailing anchor to the front.
  place(left, last);
  place(right!, first);
  order[first] = right!;
  order[last] = left;
  bulk.observer.takeRecords();
  return true;
}

function reconcileFixed({ parent, region, collection, fixed, events }: {
  parent: Element; region: Region; collection: unknown[]; fixed: FixedRows; events: Events;
}) {
  const { type, shape, collect } = fixed;
  const snapshot = (region.snapshot ??= []);
  const { scope } = region;
  const { order } = scope;
  let bulk = region.bulk;
  if (bulk && (bulk.shape !== shape || bulk.type !== type)) {
    bulk.observer.disconnect();
    region.bulk = bulk = undefined;
  }
  if (!bulk && shape.inert && order.length === 0 && parent.firstChild === null) {
    const group: BulkRows = { type, shape, owned: true, flat: true, handlers: new Map(),
      observer: new MutationObserver(() => { group.owned = false; }) };
    group.observer.observe(parent, { childList: true });
    region.bulk = bulk = group;
  }
  const { width } = shape;
  const stride = width + 1;
  // A bulk group begins empty and stops being used before either its type or shape changes.
  const uniform = bulk !== undefined;
  const canOmit = bulk?.owned && bulk.flat;
  let aligned = true;
  let firstMismatch = -1;
  let skipped = -1;
  let shift = 0;
  let count = 0;
  let offset = 0;
  try {
    for (; count < collection.length; count++, offset += stride) {
      const key = collect(collection[count], snapshot, offset);
      snapshot[offset + width] = key;
      if (aligned) {
        const entry = order[count + shift];
        if (!entry || entry.key !== key || (!uniform && (entry.block?.shape !== shape || entry.type !== type))) {
          if (firstMismatch < 0) firstMismatch = count;
          // A single gap is proven only if the rest still matches and the final count is exact.
          const after = canOmit && !shift ? order[count + 1] : undefined;
          aligned = after !== undefined && after.key === key;
          if (aligned) {
            skipped = count;
            shift = 1;
          }
        }
      }
    }
  } catch (error) {
    snapshot.length = 0;
    throw error;
  }
  snapshot.length = offset;

  if (count === 0 && order.length && bulk?.owned && bulk.flat && !bulk.observer.takeRecords().length) {
    // The observer covers the parent's direct children. All row callbacks belong to this group.
    bulk.observer.disconnect();
    region.bulk = undefined;
    events.retire(bulk);
    scope.order = [];
    scope.keys = new Map();
    delete scope.positionsDirty;
    parent.textContent = "";
    return;
  }

  if (aligned && !shift && count === order.length && (count !== 0 || !scope.hydration)) {
    const apply = shape.apply;
    for (let i = 0, start = 0; i < count; i++, start += stride) {
      apply(order[i].block!, snapshot, start, events);
    }
    return;
  }

  if (aligned && count > 0 && count === order.length - 1 && canOmit && bulk?.owned) {
    if (!bulk.observer.takeRecords().length) {
      const omitted = skipped < 0 ? count : skipped;
      const removed = order[omitted];
      // The retained keys are an exact subsequence of the validated index. Apply every binding.
      for (let i = 0, start = 0; i < count; i++, start += stride) {
        shape.apply(order[i < omitted ? i : i + 1].block!, snapshot, start, events);
      }
      if (bulk.observer.takeRecords().length) bulk.owned = false;
      removeInstance(removed, events);
      order.splice(omitted, 1);
      if (omitted !== count) scope.positionsDirty = true;
      scope.keys.delete(removed.key!);
      bulk.observer.takeRecords();
      return;
    }
    bulk.owned = false;
  }

  if (!aligned && !shift && count === order.length && canOmit && bulk &&
      transposeFixed(parent, scope, bulk, fixed, snapshot, stride, firstMismatch, events)) return;

  // Structural reconciliation reads the same buffer. Only mounted records own per-row values.
  reconcileEntries(parent, null, scope, { type, shape, values: snapshot, count, width, bulk }, events, true);
}

function adopt(node: ChildNode, view: JSX.Element | string): Instance {
  if (typeof view === "string") {
    return { type: null, first: node, last: node };
  }
  const element = node as Element;
  let children = childSlots.get(element);
  if (children) {
    childSlots.delete(element);
  } else {
    children = newScope();
    const entries: (JSX.Element | string)[] = [];
    viewEntries(view.props.children as View, entries);
    let child = element.firstChild;
    for (const entry of entries) {
      const adopted = adopt(child!, entry);
      adopted.position = children.order.length;
      children.order.push(adopted);
      child = child!.nextSibling;
    }
  }
  return { type: view.type, key: view.key, first: node, last: node, children, props: view.props };
}

function transferAdoptedChildren({ instance, slots }: { instance: Instance; slots: Set<Element> }) {
  const node = instance.first as Element;
  const scope = instance.children!;
  if (slots.has(node)) {
    if (scope.order.length > 1 || (scope.order.length === 1 && scope.order[0].type !== null)) {
      childSlots.set(node, scope);
    }
    return;
  }
  for (const child of scope.order) {
    if (child.children) {
      transferAdoptedChildren({ instance: child, slots });
    }
  }
}

function patchBlock(parent: Parent, end: ChildNode | null, instance: Instance | null, type: string, key: Key, shape: Shape,
  values: unknown[], offset: number, events: Events, bulk?: BulkRows): Instance {
  const placeholder = instance?.omitted ? instance.first : null;
  if (placeholder) {
    instance = null;
  }
  const fresh = instance === null;
  if (!instance?.block || instance.block.shape !== shape) {
    if (instance) {
      const generic = shape.describe(values.slice(offset, offset + shape.width));
      generic.key = key;
      return patch(parent, end, instance, generic, events);
    }
    const { root, nodes } = shape.create(parent.ownerDocument);
    instance = { type, key, first: root, last: root, block: { shape, nodes, values: new Array(shape.width), bulk } };
  }
  shape.apply(instance.block!, values, offset, events, fresh && shape.inert);
  placeholder?.replaceWith(instance.first);
  return instance;
}

function patch(parent: Parent, end: ChildNode | null, instance: Instance | null, view: JSX.Element | string, events: Events): Instance {
  const doc = parent.ownerDocument;
  if (typeof view === "string") {
    if (!instance) {
      const text = doc.createTextNode(view);
      return { type: null, first: text, last: text };
    }
    if (instance.first.nodeValue !== view) {
      instance.first.nodeValue = view;
    }
    return instance;
  }

  const { type, key, props } = view;
  if (typeof type === "function" || type === Fragment) {
    const fresh = instance === null;
    const host = instance ? parent : doc.createDocumentFragment();
    if (!instance) {
      if (inheritsSvg(parent)) {
        svgFragments.add(host as DocumentFragment);
      }
      const first = doc.createComment("");
      const last = doc.createComment("");
      host.append(first, last);
      instance = { type, key, first, last, children: newScope() };
    }
    const child = typeof type === "function" ? renderComponent({ owner: instance, component: type, props, fresh }) : (props.children as View);
    reconcile(host, instance.last, instance.children!, child, events);
    if (instance.componentHooks) {
      commitComponent({ hooks: instance.componentHooks, events, fresh });
    }
    return instance;
  }
  if (typeof type !== "string") {
    throw new TypeError("Unsupported JSX type");
  }

  if ("shape" in view) {
    const { shape, values } = view as BlockView;
    return patchBlock(parent, end, instance, type, key!, shape, values, 0, events);
  }

  const omitted = instance?.omitted ? instance : null;
  const mountedInstance = instance && !omitted;
  if (!instance || omitted) {
    const node = type === "svg" || inheritsSvg(parent) ? doc.createElementNS(svgNS, type) : doc.createElement(type);
    instance = { type, key, first: node, last: node, children: newScope() };
  }
  if (instance.block) {
    // A directive may replace the ax-for renderer. Keep the existing DOM when the row's key and type still match so focus and local DOM state survive.
    const generic = instance.block.shape.describe(instance.block.values);
    generic.key = instance.key;
    instance = adopt(instance.first, generic);
  }
  const node = instance.first as Element;
  const previous = instance.props;
  const captured = instance.capturedAttrs;
  if (captured) {
    delete instance.capturedAttrs;
    for (const name in captured) {
      if (extraReserved?.has(attributeName(name))) {
        continue;
      }
      if (internalProps.has(name) || name.startsWith("on") || !Object.hasOwn(props, name)) {
        node.removeAttribute(name);
        delete captured[name];
      }
    }
  }
  if (previous && Object.hasOwn(previous, "ax-keep") && Object.hasOwn(props, "ax-keep") &&
      Object.is(previous["ax-keep"], props["ax-keep"])) {
    return instance;
  }
  const previousLifecycle = instance.lifecycle;
  if (previousLifecycle) {
    // Consume cleanup now, but keep the applied remove hook in case ax-if retires this node.
    cleanupLifecycle(previousLifecycle);
    vnodeOwners.delete(previousLifecycle.vnode);
  }
  if (instance.showReset && !Object.hasOwn(props, "ax-show")) {
    instance.showReset();
    delete instance.showReset;
  }
  if (instance.classReset && !Object.hasOwn(props, "ax-class")) {
    instance.classReset();
    delete instance.classReset;
  }
  if (previous) {
    for (const name of Object.keys(previous)) {
      if (!Object.hasOwn(props, name) && !internalProps.has(name) && !name.startsWith("ax-")) {
        writeProp(node, name, null, previous[name], events);
        if (instance.showReset && name.toLowerCase() === "style") {
          delete instance.showReset;
        }
        if (instance.classReset && (name === "className" || name.toLowerCase() === "class")) {
          delete instance.classReset;
        }
      }
    }
  }
  let directiveAttrs = instance.directiveAttrs;
  if (directiveAttrs) {
    for (const name of directiveAttrs) {
      if (!Object.hasOwn(props, name)) {
        node.removeAttribute(name);
        directiveAttrs.delete(name);
      }
    }
  }

  let applied = props;
  let vnode: VNode | null = null;
  let commit: (() => void | Cleanup) | null = null;
  let lifecycle: VNodeOwner | null = null;
  let ref = Object.hasOwn(props, "ax-ref") ? instance.ref?.value : void 0;
  let ownChildren = false;
  const names = Object.keys(props);
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (internalProps.has(name)) {
      continue;
    }
    const prefixed = name.startsWith("ax-");
    const custom = prefixed ? registeredDirectives.get(name) : null;
    const hook = lifecycleProps.has(name);
    const builtIn = prefixed && builtInProps.has(name);
    const value = (vnode?.props ?? props)[name];
    if (!custom && !hook && !builtIn) {
      let prior = (previous ?? captured)?.[name];
      if (vnode) {
        // A setter call earlier in this patch may have replaced the delegated handler.
        if (lifecycle?.writes?.has(name)) {
          prior = applied[name];
        }
        applied[name] = value;
      }
      writeProp(node, name, value, prior, events);
      if (instance.showReset && name.toLowerCase() === "style") {
        delete instance.showReset;
      } else if (instance.classReset && (name === "className" || name.toLowerCase() === "class")) {
        delete instance.classReset;
      }
      if (prefixed) {
        if (value == null) {
          directiveAttrs?.delete(name);
        } else {
          (directiveAttrs ??= instance.directiveAttrs = new Set()).add(name);
        }
      }
      continue;
    }
    if (vnode) {
      applied[name] = value;
    }
    if (hook && typeof value !== "function") {
      continue;
    }
    if (!vnode) {
      const children = props.children as View | RepeatChild;
      vnode = { type, key, dom: node, props: { ...props }, children: Array.isArray(children) ? [...children] : children == null ? [] : [children] };
      applied = { ...props };
      // Reuse the lifecycle record so an ordinary patch needs no separate revocation check.
      const owner = { vnode, instance, events, applied };
      lifecycle = instance.lifecycle = owner;
      vnodeOwners.set(vnode, owner);
    }
    if (builtIn) {
      switch (name) {
        case "ax-if": {
          if (!value) {
            vnodeOwners.delete(vnode);
            // Keep the keyed or positional slot, never the old element or its resources.
            const marker = omitted?.first ?? doc.createComment("");
            if (mountedInstance) {
              instance.lifecycle = previousLifecycle;
              node.before(marker);
              removeInstance(instance, events);
            } else {
              events.clear(node);
            }
            return omitted ?? { type, key, first: marker, last: marker, omitted: true };
          }
          break;
        }
        case "ax-show": {
          const { style } = node as HTMLElement;
          if (value) {
            instance.showReset?.();
            delete instance.showReset;
          } else if (!instance.showReset || style.getPropertyValue("display") !== "none" || style.getPropertyPriority("display") !== "important") {
            const display = style.getPropertyValue("display");
            const priority = style.getPropertyPriority("display");
            style.setProperty("display", "none", "important");
            instance.showReset = () => {
              if (style.getPropertyValue("display") === "none" && style.getPropertyPriority("display") === "important") {
                style.setProperty("display", display, priority);
              }
            };
          }
          break;
        }
        case "ax-style": {
          const { style } = node as HTMLElement | SVGElement;
          if (style && value && typeof value === "object" && !Array.isArray(value)) {
            for (const property of Object.keys(value)) {
              const declaration = (value as Record<string, unknown>)[property];
              if (declaration == null) {
                style.removeProperty(property);
              } else if (typeof declaration === "string" || typeof declaration === "number") {
                style.setProperty(property, String(declaration));
              }
            }
          }
          break;
        }
        case "ax-text":
          ownChildren = true;
          vnode.children = value == null || value === "" || /^(script|style)$/.test(node.localName) ? [] : [String(value)];
          break;
        case "ax-class": {
          instance.classReset?.();
          const reset = applyClassBinding({ node, value });
          if (reset) {
            instance.classReset = reset;
          } else {
            delete instance.classReset;
          }
          break;
        }
        case "ax-html":
          ownChildren = true;
          vnode.children = sanitizedChildren({ node, value });
          break;
        case "ax-ref":
          ref = typeof value === "function" || (typeof value === "object" && value !== null && "current" in value)
            ? value as Ref : void 0;
          break;
      }
    } else if (custom) {
      // A registration can begin consuming a prop that used to be an ordinary attribute.
      if (directiveAttrs?.delete(name)) {
        node.removeAttribute(name);
      }
      if (custom(value, vnode, previous) === false) {
        const writes = lifecycle?.writes;
        // Future updates must compare against effects that actually reached the DOM.
        for (let j = i + 1; j < names.length; j++) {
          const skipped = names[j];
          if (internalProps.has(skipped) || writes?.has(skipped)) {
            continue;
          }
          if (!lifecycleProps.has(skipped) && previous && Object.hasOwn(previous, skipped)) {
            applied[skipped] = previous[skipped];
          } else {
            delete applied[skipped];
          }
        }
        break;
      }
    } else if (name === "ax-cleanup" || name === "ax-remove") {
      lifecycle![name === "ax-cleanup" ? "cleanup" : "remove"] = value as (vnode: VNode) => void;
    } else if (name === (previous ? "ax-update" : "ax-create")) {
      const callback = value as (vnode: VNode, oldProps?: Props) => void | Cleanup;
      const current = vnode;
      commit = previous ? () => callback(current, previous) : () => callback(current);
    }
  }
  if (lifecycle) {
    instance.lifecycle = lifecycle;
  } else if (instance.lifecycle) {
    delete instance.lifecycle;
  }
  if (instance.ref && ref !== instance.ref.value) {
    const { release } = instance.ref;
    delete instance.ref;
    release();
  }
  if (!ownChildren && Object.hasOwn(props, "ax-for")) {
    const collection = (vnode?.props ?? props)["ax-for"];
    const render = vnode ? vnode.children[0] : props.children;
    const fixed = compiledRepeat({ view, collection, render })?.fixed;
    if (!Array.isArray(collection) || (!fixed && typeof render !== "function")) {
      throw new TypeError("ax-for needs an array and a function child");
    }
    if (vnode) {
      applied["ax-for"] = collection;
      if (compiledRepeats.has(view)) {
        localRepeats.set(vnode, view);
      }
    }
    const region = (instance.region ??= { scope: instance.children! });
    if (fixed) {
      reconcileFixed({ parent: node, region, collection, fixed, events });
    } else {
      reconcileRenderedRows(node, region, collection, render as RepeatChild, events);
    }
  } else {
    if (instance.region) {
      instance.region.bulk?.observer.disconnect();
      delete instance.region;
    }
    reconcile(node, null, instance.children!, (vnode ? vnode.children : props.children) as View, events);
  }
  instance.props = applied;
  omitted?.first.replaceWith(node);
  if (ref && !instance.ref && vnode) {
    const binding = { instance, value: ref, vnode };
    (events.afterPatch ??= []).push(() => bindRef(binding));
  }
  if (commit && vnode) {
    const callback = commit;
    const current = vnode;
    const owner = instance;
    (events.afterPatch ??= []).push(() => {
      const dispose = callback();
      if (typeof dispose === "function") {
        (owner.lifecycle ??= { vnode: current }).dispose = dispose;
      }
    });
  }
  return instance;
}

function reconcileRenderedRows(node: Element, region: Region, collection: unknown[], render: RepeatChild, events: Events) {
  region.bulk?.observer.disconnect();
  region.bulk = void 0;
  region.snapshot = void 0;
  const rows: View[] = [];
  for (let index = 0; index < collection.length; index++) {
    rows.push(render(collection[index], index));
  }
  reconcile(node, null, region.scope, rows, events, true);
}

function reconcileLocal(vnode: VNode, owner: VNodeOwner) {
  const { instance, events } = owner;
  const { region } = instance;
  if (!region) {
    reconcile(vnode.dom, null, instance.children!, vnode.children as View, events);
    return;
  }
  const collection = vnode.props["ax-for"];
  const render = vnode.children[0];
  const view = localRepeats.get(vnode);
  const fixed = view && compiledRepeat({ view, collection, render })?.fixed;
  if (!Array.isArray(collection) || (!fixed && typeof render !== "function")) {
    throw new TypeError("ax-for needs an array and a function child");
  }
  owner.applied["ax-for"] = collection;
  if (fixed) {
    reconcileFixed({ parent: vnode.dom, region, collection, fixed, events });
  } else {
    reconcileRenderedRows(vnode.dom, region, collection, render as RepeatChild, events);
  }
}

function detachRootNodes(instance: Instance) {
  if (instance.first !== instance.last) {
    // A component or fragment range may also contain foreign children of the mount target.
    for (const child of instance.children!.order) {
      detachRootNodes(child);
    }
    instance.last.remove();
  }
  instance.first.remove();
}

export type Mount = {
  update(): void;
  unmount(): void;
  preventUpdate(): void;
  debouncedUpdate(timeout?: number): void;
};

export function mount(destination: Element | string, entry: Component | View): Mount {
  const target = typeof destination === "string" ? document.querySelector(destination) : destination;
  // The native getter recognizes Elements from other documents without trusting a nodeType property.
  if (target == null || (typeof destination !== "string" &&
    Object.getOwnPropertyDescriptor(Node.prototype, "nodeType")!.get!.call(target) !== 1) || mounted.has(target)) {
    throw new TypeError("Axiu needs an unused element as mount target");
  }
  let root: { type: Component; props: Props | null; key?: Key };
  if (typeof entry === "function") {
    root = { type: entry, props: null };
  } else if (entry !== null && typeof entry === "object" && "type" in entry && typeof entry.type === "function") {
    if (!("props" in entry) || entry.props === null || typeof entry.props !== "object" || Array.isArray(entry.props)) {
      throw new TypeError("Axiu needs valid component props");
    }
    root = entry as JSX.Element & { type: Component };
  } else {
    root = { type: () => entry, props: null };
  }
  const render = root.type;
  const component = root.props === null ? render : () => render(root.props!);
  return mountComponent({ target, component });
}

function mountComponent({ target, component }: { target: Element; component: Component }): Mount {
  const scope: Scope & HookOwner = newScope();
  if (target.firstChild) {
    scope.hydration = hydrateDomToVnode(target);
  }
  let active = true;
  let fresh = true;
  let rendering = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const finishUnmount = () => {
    const outerEngine = activeEngine;
    const outerPhase = state.phase;
    activeEngine = state;
    state.phase = "unmount";
    let removals: (() => void)[] | null = null;
    try {
      events.dispose();
      try {
        for (const instance of scope.order) {
          removals = releaseInstance(instance, events, removals);
        }
        if (scope.componentHooks) {
          removals = releaseComponent({ hooks: scope.componentHooks, removals });
        }
      } finally {
        for (const instance of scope.order) {
          detachRootNodes(instance);
        }
        scope.order.length = 0;
        scope.keys.clear();
        delete scope.componentHooks;
      }
      if (removals) {
        for (const remove of removals) {
          remove();
        }
      }
    } finally {
      mounted.delete(target);
      engineStates.delete(app);
      state.phase = outerPhase;
      activeEngine = outerEngine;
    }
  };
  const unmount = () => {
    if (!active) {
      return;
    }
    active = false;
    pending = false;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (!rendering) {
      finishUnmount();
    }
  };
  const drainLocal = (queue: Set<VNode>) => {
    for (const vnode of queue) {
      // Coalesce pending requests only. A callback can enqueue a new pass after this one starts.
      queue.delete(vnode);
      const owner = vnodeOwners.get(vnode);
      if (!owner || owner.events !== events || owner.instance.first !== vnode.dom) {
        continue;
      }
      state.phase = "patch";
      reconcileLocal(vnode, owner);
      const callbacks = events.afterPatch;
      if (active && callbacks) {
        state.phase = "commit";
        delete events.afterPatch;
        for (const callback of callbacks) {
          callback();
          if (!active) {
            break;
          }
        }
      }
      if (pending || !active) {
        break;
      }
    }
  };
  const update = () => {
    if (!active) {
      return;
    }
    if (rendering) {
      pending = true;
      return;
    }
    rendering = true;
    const outerEngine = activeEngine;
    const outerPhase = state.phase;
    activeEngine = state;
    try {
      do {
        pending = false;
        state.phase = "patch";
        const view = renderComponent({ owner: scope, component, props: {}, fresh });
        reconcile(target, null, scope, view, events);
        if (scope.componentHooks) {
          commitComponent({ hooks: scope.componentHooks, events, fresh });
        }
        fresh = false;
        const callbacks = events.afterPatch;
        if (active && callbacks) {
          state.phase = "commit";
          delete events.afterPatch;
          for (const callback of callbacks) {
            callback();
            if (!active) {
              break;
            }
          }
        }
        if (events.localUpdates && active && !pending) {
          drainLocal(events.localUpdates);
        }
      } while (pending);
    } finally {
      delete events.afterPatch;
      if (events.localUpdates) {
        delete events.localUpdates;
      }
      rendering = false;
      state.phase = outerPhase;
      activeEngine = outerEngine;
      // Finish after reconciliation publishes the scope and the active commit stores its disposer.
      if (!active) {
        finishUnmount();
      }
    }
  };
  const requestLocal = (vnode: VNode) => {
    if (!active) {
      return;
    }
    (events.localUpdates ??= new Set()).add(vnode);
    if (rendering) {
      return;
    }
    const outerEngine = activeEngine;
    const outerPhase = state.phase;
    activeEngine = state;
    rendering = true;
    let completed = false;
    try {
      drainLocal(events.localUpdates);
      completed = true;
    } finally {
      delete events.afterPatch;
      if (!completed || !pending) {
        delete events.localUpdates;
        pending = false;
      }
      rendering = false;
      state.phase = outerPhase;
      activeEngine = outerEngine;
      if (!active) {
        finishUnmount();
      }
    }
    if (pending) {
      update();
    }
  };
  const scheduleUpdate = (timeout = 42) => {
    if (!active) {
      return;
    }
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      update();
    }, timeout);
  };
  const app: Mount = {
    update,
    unmount,
    preventUpdate() {
      if (activeDispatch === events) {
        skipAutomaticUpdate = true;
      }
    },
    debouncedUpdate(timeout = 42) {
      if (!active) {
        return;
      }
      if (!Number.isFinite(timeout) || timeout < 0 || timeout > 2_147_483_647) {
        throw new RangeError("Axiu needs a valid debounce timeout in milliseconds");
      }
      if (activeDispatch === events) {
        skipAutomaticUpdate = true;
      }
      scheduleUpdate(timeout);
    },
  };
  const state: EngineState = { app, phase: "idle", event: null };
  const events = new Events({ target, update, scheduleUpdate, state, requestLocal });
  mounted.add(target);
  engineStates.set(app, state);
  try {
    update();
  } catch (error) {
    active = false;
    events.dispose();
    mounted.delete(target);
    engineStates.delete(app);
    throw error;
  }
  return app;
}
