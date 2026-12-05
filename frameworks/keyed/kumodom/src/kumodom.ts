import { Fragment, jsx, type JSX, type Component, type Key, type Props, type View } from "./jsx-runtime";
export { jsx as element } from "./jsx-runtime";

type Parent = Element | DocumentFragment;
type Scope = { order: Instance[]; keys: Map<Key, Instance> };
type Callback = (this: Element, event: Event) => void;
type SharedCallback = (row: unknown) => void;
type BoundHandler = { invoke: SharedCallback; values: unknown[]; index: number };
type Handler = Callback | BoundHandler;
type ScopedHandlers = { callbacks: WeakMap<Element, Handler> | null; count: number };
type BulkRows = { shape: Shape; observer: MutationObserver; owned: boolean; flat: boolean; handlers: Map<string, ScopedHandlers> };
type Writer = (node: Element, value: unknown, previous: unknown, events: Events, bulk?: BulkRows, applied?: unknown[], fresh?: boolean) => void;
type BlockRecord = { shape: Shape; nodes: Element[]; values: unknown[]; bulk?: BulkRows };
type Shape = {
  create: (doc: Document) => { root: Element; nodes: Element[] };
  writers: Writer[];
  apply: (record: BlockRecord, values: unknown[], offset: number, events: Events, fresh?: boolean) => void;
  inert: boolean;
  eventSlots: { index: number; type: string }[];
  childSlots: number[];
  describe: (values: unknown[]) => JSX.Element;
};
type Selection = {
  source: object;
  property: string;
  collection: unknown;
  selected?: unknown;
  fields: string[];
  shape: Shape;
  slot: number;
  yes: unknown;
  no: unknown;
};
type Region = {
  scope: Scope;
  selection: Selection | null;
  snapshot?: unknown[];
  bulk?: BulkRows;
  certified?: { journal: ReturnType<typeof certifiedWrites>; owner: symbol; shape: Shape; collection: unknown[] };
};
type FixedRows = { type: string; shape: Shape; collect: (row: unknown, values: unknown[], offset: number) => Key;
  journal?: ReturnType<typeof certifiedWrites> };
type FixedEntries = { type: string; shape: Shape; values: unknown[]; count: number; width: number; bulk?: BulkRows };
type RegionView = JSX.Element & { selection?: Selection; fixed?: FixedRows };
type Consumers = { regions: Set<Region>; samples: Map<Region, unknown> };
type BlockView = JSX.Element & { shape: Shape; values: unknown[] };
type Instance = {
  type: JSX.Element["type"] | null;
  position?: number;
  key?: Key;
  first: ChildNode;
  last: ChildNode;
  children?: Scope;
  props?: Props;
  block?: BlockRecord;
  region?: Region;
  selection?: Selection;
};

const mounted = new WeakSet<Element>();
const frozenLiterals = new WeakSet<object>();
const freeze = Object.freeze;
const newScope = (): Scope => ({ order: [], keys: new Map() });

// Compiler-only: the argument is a fresh array/object literal, never an alias or proxy.
export function freezeLiteral(fn: typeof freeze, receiver: unknown, literal: object) {
  const result = Reflect.apply(fn, receiver, [literal]);
  if (fn === freeze && result === literal && Object.isFrozen(literal)) {
    frozenLiterals.add(literal);
  }
  return result;
}

const childSlots = new WeakMap<Element, Scope>();

export function defineBlock(
  create: Shape["create"], names: (string | null)[], describe: Shape["describe"], locate: ((root: Element) => Element[]) | undefined,
  bind: (writers: Writer[]) => Shape["apply"],
  shared: Record<number, SharedCallback> = {},
): Shape {
  const eventSlots: Shape["eventSlots"] = [];
  const sharedSlots = new Map(Object.entries(shared).map(([i, invoke]) => [Number(i), invoke]));
  const dynamicChildren: number[] = [];
  const templates = new WeakMap<Document, Element>();
  const writers = names.map((name, index): Writer => {
      if (name === "k-keep") return () => {};
      if (name !== null) {
        if (/^on/i.test(name)) {
          if (name !== name.toLowerCase()) {
            return () => {};
          }
          const type = name.slice(2);
          eventSlots.push({ index, type });
          const invoke = sharedSlots.get(index);
          if (invoke) {
            // The generated writer calls this once per mounted slot. Dispatch reads the applied value.
            return (node, _, __, events, bulk, applied) => events.set(node, type, { invoke, values: applied!, index }, bulk);
          }
          return (node, value, previous, events, bulk) => {
            if (value !== previous) {
              events.set(node, type, typeof value === "function" ? (value as Callback) : null, bulk);
            }
          };
        }
        if (name !== "value" && name !== "checked" && name !== "selected") {
          const attr = name === "className" ? "class" : name;
          const isBoolean = booleanAttrs.has(attr.toLowerCase());
          return (node, value) => writeAttribute(node, attr, isBoolean, value);
        }
        return (node, value, previous, events) => writeProp(node, name, value, previous, events);
      }
      dynamicChildren.push(index);
      // A dynamic child can still be an arbitrary View. The static DOM around it is shared.
      return (node, value, previous, events, bulk, _applied, fresh) => {
        const scalar = typeof value === "string" || typeof value === "number" || typeof value === "bigint";
        const first = node.firstChild as ChildNode | null;
        if (scalar && first?.nodeType === 3 && !childSlots.has(node)) {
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
  return {
    create: locate ? (doc) => {
      let template = templates.get(doc);
      if (!template) {
        template = create(doc).root;
        templates.set(doc, template);
      }
      const root = template.cloneNode(true) as Element;
      return { root, nodes: locate(root) };
    } : create,
    describe: sharedSlots.size ? (values) => {
      // Shape changes can adopt a block as JSX. Materialize regular callbacks only on this path.
      const generic = values.slice();
      for (const [index, invoke] of sharedSlots) {
        const row = values[index];
        generic[index] = () => invoke(row);
      }
      return describe(generic);
    } : describe,
    inert: !!locate,
    eventSlots,
    childSlots: dynamicChildren,
    writers,
    apply: bind(writers),
  };
}

export function block(type: string, shape: Shape, values: unknown[], key: Key): BlockView {
  return { type, key, shape, values, props: {} };
}

export function repeated(type: string, props: Props, fixed: FixedRows, selection?: Omit<Selection, "collection">): RegionView {
  return { ...jsx(type, props), fixed, selection: selection && { ...selection, collection: props["k-for"] } };
}

// Compiler-only: every candidate is an index in a private, fixed-order literal.
export function certifiedWrites() {
  let owner: symbol | undefined;
  let dirty: Set<number> | null = new Set();
  return {
    get enabled() { return dirty !== null; },
    checkIndex(index: unknown, length: number) {
      // Unsupported property access can coerce a key or expose the array via a prototype getter.
      // Disable before JS performs that access, and never trust the journal again for this array.
      if (!(typeof index === "number" && index >= 0 && index < length && index % 1 === 0)) {
        dirty = null;
        owner = undefined;
      }
    },
    mark(index: number) { dirty?.add(index); },
    pending(ticket: symbol) { return owner === ticket ? dirty : null; },
    applied(ticket: symbol) { if (dirty) { owner = ticket; dirty.clear(); } },
  };
}

// Index of logical consumers. Each region owns an independent index of mounted keys.
class Dependencies {
  private sources = new WeakMap<object, Map<string, Consumers>>();
  private dirty = new Set<Consumers>();

  add(region: Region, info: Selection) {
    let properties = this.sources.get(info.source);
    if (!properties) {
      this.sources.set(info.source, (properties = new Map()));
    }
    let group = properties.get(info.property);
    if (!group) {
      properties.set(info.property, (group = { regions: new Set(), samples: new Map() }));
    }
    group.regions.add(region);
  }

  remove(region: Region) {
    const info = region.selection;
    if (info) {
      const properties = this.sources.get(info.source);
      const group = properties?.get(info.property);
      group?.samples.delete(region);
      group?.regions.delete(region);
      if (group?.regions.size === 0) {
        properties?.delete(info.property);
      }
      region.selection = null;
    }
  }

  invalidate(region: Region, selected: unknown, events: Events) {
    const info = region.selection!;
    const group = this.sources.get(info.source)?.get(info.property);
    if (!group?.regions.has(region) || Object.is(info.selected, selected)) {
      return;
    }
    if (this.dirty.size && !this.dirty.has(group)) {
      this.flush(events);
    }
    group.samples.set(region, selected);
    this.dirty.add(group);
  }

  flush(events: Events) {
    if (this.dirty.size === 0) {
      return;
    }
    for (const group of this.dirty) {
      for (const [region, selected] of group.samples) {
        const info = region.selection!;
        if (info.selected !== selected) {
          for (const [key, value] of [[info.selected, info.no], [selected, info.yes]]) {
            const entry = region.scope.keys.get(key as Key)?.block;
            if (entry) {
              entry.shape.writers[info.slot](entry.nodes[info.slot], value, entry.values[info.slot], events);
              entry.values[info.slot] = value;
            }
          }
        }
        info.selected = selected;
      }
      group.samples.clear();
    }
    this.dirty.clear();
  }
}

class Events {
  private listeners = new Map<string, { handlers: WeakMap<Element, Handler | ScopedHandlers>; count: number; dispatch: EventListener }>();
  readonly dependencies = new Dependencies();
  private target: Element;
  private update: () => void;

  constructor({ target, update }: { target: Element; update: () => void }) {
    this.target = target;
    this.update = update;
  }

  set(node: Element, type: string, callback: Handler | null, bulk?: BulkRows) {
    let existing = this.listeners.get(type);
    const prior = existing?.handlers.get(node);
    const scoped = typeof prior === "object" && "callbacks" in prior ? prior : undefined;
    if (!callback) {
      if (existing && prior) {
        existing.handlers.delete(node);
        if (scoped) {
          if (!scoped.callbacks?.delete(node)) return;
          scoped.count--;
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
    group.count++;
    group.callbacks!.set(node, callback);
    existing.handlers.set(node, group);
  }

  private listen(type: string) {
    const dispatch = (event: Event) => {
      let handled = false;
      try {
        for (const item of event.composedPath()) {
          if (item === this.target) {
            break;
          }
          // app.update() inside a callback can replace the entire listener bucket.
          const entry = this.listeners.get(type)?.handlers.get(item as Element);
          const handler = typeof entry === "object" && "callbacks" in entry ? entry.callbacks?.get(item as Element) : entry;
          if (handler) {
            handled = true;
            if (typeof handler === "function") {
              handler.call(item as Element, event);
            } else {
              handler.invoke(handler.values[handler.index]);
            }
            if (event.cancelBubble) {
              break;
            }
          }
        }
      } finally {
        if (handled) {
          this.update();
        }
      }
    };
    const entry = { handlers: new WeakMap<Element, Handler | ScopedHandlers>(), count: 0, dispatch };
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
      if (group.count) this.release(type, group.count);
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
  "allowfullscreen", "autofocus", "autoplay", "controls", "default", "disabled", "formnovalidate",
  "hidden", "inert", "loop", "multiple", "muted", "nomodule", "novalidate", "open", "playsinline", "readonly", "required", "reversed",
]);

function writeProp(node: Element, name: string, value: unknown, previous: unknown, events: Events) {
  if (/^on/i.test(name)) {
    // Keep event-like names out of HTML's case-insensitive attribute writer.
    if (previous !== value && name === name.toLowerCase()) {
      events.set(node, name.slice(2), typeof value === "function" ? (value as Callback) : null);
    }
  } else if (name === "value" && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement)) {
    const next = value == null ? "" : String(value);
    if (node.value !== next) {
      node.value = next;
    }
  } else if (name === "checked" && node instanceof HTMLInputElement) {
    node.checked = Boolean(value);
  } else if (name === "selected" && node instanceof HTMLOptionElement) {
    node.selected = Boolean(value);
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

function releaseInstance(instance: Instance, events: Events) {
  if (instance.region) {
    events.dependencies.remove(instance.region);
    instance.region.bulk?.observer.disconnect();
  }
  if (instance.children) {
    for (const child of instance.children.order) {
      releaseInstance(child, events);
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
          releaseInstance(child, events);
        }
        childSlots.delete(node);
      }
    }
  } else if (typeof instance.type === "string") {
    events.clear(instance.first as Element);
  }
}

function removeInstance(instance: Instance, events: Events) {
  releaseInstance(instance, events);
  // Retire the owned range without emptying the DOM of detached elements held by consumers.
  for (let node: ChildNode | null = instance.first; node; ) {
    const next: ChildNode | null = node === instance.last ? null : node.nextSibling;
    node.remove();
    node = next;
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

function reconcileEntries(parent: Parent, end: ChildNode | null, scope: Scope, input: (JSX.Element | string)[] | FixedEntries, events: Events, keyed: boolean) {
  const old = scope.order;
  const entries = Array.isArray(input) ? input : null;
  const fixed = entries ? null : input as FixedEntries;
  const count = fixed ? fixed.count : entries!.length;
  const width = fixed ? fixed.width : 0;
  const stride = width + 1;
  // Equal keys in equal positions already have a validated index. Still apply every binding.
  if (keyed && entries && count === old.length && entries.every((entry, i) =>
    typeof entry !== "string" && "shape" in entry && entry.key != null && entry.key === old[i].key &&
      (entry as BlockView).shape === old[i].block?.shape && entry.type === old[i].type)) {
    events.dependencies.flush(events);
    for (let i = 0; i < entries.length; i++) {
      const record = old[i].block!;
      record.shape.apply(record, (entries[i] as BlockView).values, 0, events);
    }
    events.dependencies.flush(events);
    return;
  }
  const keys = new Map<Key, Instance | null>();
  for (let i = 0, start = 0; i < count; i++, start += stride) {
    const entry = entries?.[i];
    const key = fixed ? (fixed.values[start + width] as Key | null | undefined) ?? null
      : typeof entry === "string" ? null : entry!.key ?? null;
    if (key === null) {
      if (keyed) {
        throw new TypeError("Every k-for entry must declare a key");
      }
      continue;
    }
    if ((typeof key !== "string" && typeof key !== "symbol" && !Number.isFinite(key)) || keys.has(key)) {
      throw new TypeError("Invalid or duplicate JSX key in the same scope");
    }
    keys.set(key, null);
  }
  const next: Instance[] = [];
  const positions: number[] = [];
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
      events.dependencies.flush(events);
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

  events.dependencies.flush(events);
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
      const fragment = parent.ownerDocument.createDocumentFragment();
      for (let j = start + 1; j <= i; j++) {
        next[j].position = j;
        fragment.appendChild(next[j].first);
      }
      parent.insertBefore(fragment, end);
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

function reconcileFixed({ parent, region, collection, fixed, events }: {
  parent: Element; region: Region; collection: unknown[]; fixed: FixedRows; events: Events;
}) {
  const { type, shape, collect } = fixed;
  const snapshot = (region.snapshot ??= []);
  const { scope } = region;
  const { order } = scope;
  let bulk = region.bulk;
  if (bulk && bulk.shape !== shape) {
    bulk.observer.disconnect();
    region.bulk = bulk = undefined;
  }
  if (!bulk && shape.inert && order.length === 0 && parent.firstChild === null) {
    const group: BulkRows = { shape, owned: true, flat: true, handlers: new Map(),
      observer: new MutationObserver(() => { group.owned = false; }) };
    group.observer.observe(parent, { childList: true });
    region.bulk = bulk = group;
  }
  const width = shape.writers.length;
  const stride = width + 1;
  const canOmit = bulk?.owned && bulk.flat;
  let aligned = true;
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
        if (entry?.block?.shape !== shape || entry.key !== key || entry.type !== type) {
          // A single gap is proven only if the rest still matches and the final count is exact.
          const after = canOmit && !shift ? order[count + 1] : undefined;
          aligned = after?.block?.shape === shape && after.key === key && after.type === type;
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
    parent.textContent = "";
    return;
  }

  if (aligned && !shift && count === order.length) {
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
        events.dependencies.flush(events);
        shape.apply(order[i < omitted ? i : i + 1].block!, snapshot, start, events);
      }
      events.dependencies.flush(events);
      if (bulk.observer.takeRecords().length) bulk.owned = false;
      removeInstance(removed, events);
      for (let i = omitted; i < count; i++) {
        const retained = order[i + 1];
        retained.position = i;
        order[i] = retained;
      }
      order.length = count;
      scope.keys.delete(removed.key!);
      bulk.observer.takeRecords();
      return;
    }
    bulk.owned = false;
  }

  // Structural reconciliation reads the same buffer. Only mounted records own per-row values.
  reconcileEntries(parent, null, scope, { type, shape, values: snapshot, count, width, bulk }, events, true);
}

function reconcileCertified({ parent, region, collection, fixed, journal, events }: {
  parent: Element; region: Region; collection: unknown[]; fixed: FixedRows; journal: ReturnType<typeof certifiedWrites>; events: Events;
}) {
  const { shape, collect } = fixed;
  const prior = region.certified;
  const owner = prior?.journal === journal && prior.shape === shape && prior.collection === collection ? prior.owner : Symbol();
  const pending = journal.pending(owner);
  const { order } = region.scope;
  const { snapshot } = region;
  if (pending && snapshot && order.length === collection.length) {
    if (!pending.size) return;
    const width = shape.writers.length;
    const stride = width + 1;
    // Keep the DOM mutation order of the full pass, even when deliveries arrive out of order.
    for (const index of [...pending].sort((a, b) => a - b)) {
      const start = index * stride;
      snapshot[start + width] = collect(collection[index], snapshot, start);
      shape.apply(order[index].block!, snapshot, start, events);
    }
    journal.applied(owner);
    return;
  }
  region.certified = undefined;
  reconcileFixed({ parent, region, collection, fixed, events });
  // The general path can adopt a keyed node with a different representation.
  const mounted = region.scope.order;
  if (mounted.length === collection.length && mounted.every(row => row.block?.shape === shape)) {
    region.certified = { journal, owner, shape, collection };
    journal.applied(owner);
  }
}

function certify(info: Selection): boolean {
  const collection = info.collection;
  if (!Array.isArray(collection) || !frozenLiterals.has(collection)) {
    return false;
  }
  for (let i = 0; i < collection.length; i++) {
    const row = Object.getOwnPropertyDescriptor(collection, i)?.value;
    if (typeof row !== "object" || row === null || !frozenLiterals.has(row)) {
      return false;
    }
    for (const field of info.fields) {
      const prop = Object.getOwnPropertyDescriptor(row, field);
      if (!prop || !("value" in prop) || (prop.value != null && (typeof prop.value === "object" || typeof prop.value === "function"))) {
        return false;
      }
    }
  }
  return true;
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

function patchBlock(parent: Parent, end: ChildNode | null, instance: Instance | null, type: string, key: Key, shape: Shape,
  values: unknown[], offset: number, events: Events, bulk?: BulkRows): Instance {
  const fresh = instance === null;
  if (!instance?.block || instance.block.shape !== shape) {
    if (instance) {
      const generic = shape.describe(values.slice(offset, offset + shape.writers.length));
      generic.key = key;
      return patch(parent, end, instance, generic, events);
    }
    const { root, nodes } = shape.create(parent.ownerDocument);
    instance = { type, key, first: root, last: root, block: { shape, nodes, values: new Array(shape.writers.length), bulk } };
  }
  shape.apply(instance.block!, values, offset, events, fresh && shape.inert);
  return instance;
}

function patch(parent: Parent, end: ChildNode | null, instance: Instance | null, view: JSX.Element | string, events: Events): Instance {
  if (typeof view !== "string" && instance?.region?.selection) {
    const prior = instance.region.selection;
    const info = (view as RegionView).selection;
    // The region kept the same compiled shape and certified snapshot. Never probe a proxy,
    // call an accessor early, or skip an opaque repeater, even on a delegated event.
    if (info && prior.collection === info.collection && prior.source === info.source && prior.shape === info.shape) {
      const property = Object.getOwnPropertyDescriptor(info.source, info.property);
      if (property && "value" in property) {
        events.dependencies.invalidate(instance.region, property.value, events);
        return instance;
      }
    }
  }
  // Preserve writes before evaluating an opaque child/component or applying ordinary DOM props.
  events.dependencies.flush(events);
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
    const child = typeof type === "function" ? type(props) : (props.children as View);
    const host = instance ? parent : doc.createDocumentFragment();
    if (!instance) {
      const first = doc.createComment("");
      const last = doc.createComment("");
      host.append(first, last);
      instance = { type, key, first, last, children: newScope() };
    }
    reconcile(host, instance.last, instance.children!, child, events);
    return instance;
  }
  if (typeof type !== "string") {
    throw new TypeError("Unsupported JSX type");
  }

  if ("shape" in view) {
    const { shape, values } = view as BlockView;
    return patchBlock(parent, end, instance, type, key!, shape, values, 0, events);
  }

  if (!instance) {
    const node = doc.createElement(type);
    instance = { type, key, first: node, last: node, children: newScope() };
  }
  if (instance.block) {
    const generic = instance.block.shape.describe(instance.block.values);
    generic.key = instance.key;
    instance = adopt(instance.first, generic);
  }
  const node = instance.first as Element;
  const previous = instance.props ?? {};
  if (Object.hasOwn(previous, "k-keep") && Object.hasOwn(props, "k-keep") &&
      Object.is(previous["k-keep"], props["k-keep"])) return instance;
  for (const name of Object.keys(previous)) {
    if (!Object.hasOwn(props, name) && !internalProps.has(name)) {
      writeProp(node, name, null, previous[name], events);
    }
  }
  for (const name of Object.keys(props)) {
    if (!internalProps.has(name)) {
      writeProp(node, name, props[name], previous[name], events);
    }
  }
  if (Object.hasOwn(props, "k-for")) {
    const collection = props["k-for"];
    const render = props.children;
    const { fixed, selection: info } = view as RegionView;
    if (!Array.isArray(collection) || (!fixed && typeof render !== "function")) {
      throw new TypeError("k-for needs an array and a function child");
    }
    const region = (instance.region ??= { scope: instance.children!, selection: null });
    // The compiler only supplies a lexical const initialized with a fresh object literal.
    const property = info && Object.getOwnPropertyDescriptor(info.source, info.property);
    events.dependencies.remove(region);
    if (fixed?.journal?.enabled) {
      reconcileCertified({ parent: node, region, collection, fixed, journal: fixed.journal, events });
    } else if (fixed) {
      if (region.certified) region.certified = undefined;
      reconcileFixed({ parent: node, region, collection, fixed, events });
    } else {
      region.bulk?.observer.disconnect();
      region.bulk = undefined;
      region.snapshot = undefined;
      region.certified = undefined;
      const rows: View[] = [];
      for (let index = 0; index < collection.length; index++) {
        rows.push((render as (row: unknown, index: number) => View)(collection[index], index));
      }
      reconcile(node, null, region.scope, rows, events, true);
    }
    if (info && property && "value" in property && certify(info) && region.scope.order.every((row) => row.block?.shape === info.shape)) {
      info.selected = property.value;
      region.selection = info;
      events.dependencies.add(region, info);
    }
  } else {
    if (instance.region) {
      events.dependencies.remove(instance.region);
      instance.region.bulk?.observer.disconnect();
      delete instance.region;
    }
    reconcile(node, null, instance.children!, props.children as View, events);
  }
  instance.props = props;
  return instance;
}

const internalProps = new Set(["children", "key", "k-for", "k-keep"]);

export function mount(destination: Element | string, App: Component): { update(): void } {
  const target = typeof destination === "string" ? document.querySelector(destination) : destination;
  if (!target || target.nodeType !== 1 || mounted.has(target)) {
    throw new TypeError("KumoDOM needs an unused element as mount target");
  }
  const scope = newScope();
  let rendering = false;
  let pending = false;
  const update = () => {
    if (rendering) {
      pending = true;
      return;
    }
    rendering = true;
    try {
      do {
        pending = false;
        reconcile(target, null, scope, App({}), events);
      } while (pending);
    } finally {
      rendering = false;
    }
  };
  const events = new Events({ target, update });
  mounted.add(target);
  try {
    update();
  } catch (error) {
    events.dispose();
    mounted.delete(target);
    throw error;
  }
  return { update };
}
