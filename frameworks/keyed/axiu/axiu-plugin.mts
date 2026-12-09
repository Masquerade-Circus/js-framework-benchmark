import { readFile } from "node:fs/promises";
import type { Plugin } from "esbuild";
import { parseSync } from "oxc-parser";

type Ast = { type: string; start: number; end: number; [field: string]: any };

function member(node: Ast | null) {
  return node?.type === "MemberExpression" && !node.computed && !node.optional && node.object.type === "Identifier"
    ? { object: node.object.name as string }
    : null;
}

function children(node: Ast): Ast[] {
  return node.children.filter((child: Ast) => {
    if (child.type === "JSXText") {
      return !!child.value.trim() || !/[\r\n]/.test(child.value);
    }
    return child.expression?.type !== "JSXEmptyExpression";
  });
}

function compile(source: string, tree: Ast): string {
  const edits: { start: number; end: number; code: string }[] = [];
  const definitions: string[] = [];
  let prefix = "$axiu";
  while (source.includes(prefix)) {
    prefix += "$";
  }
  const k = `${prefix}Runtime`;
  const q = JSON.stringify;
  const read = (node: Ast) => source.slice(node.start, node.end);
  const replace = (node: Ast, code: string) => edits.push({ start: node.start, end: node.end, code });
  const expr = (node: Ast) => node.value?.type === "JSXExpressionContainer" ? node.value.expression as Ast : null;
  const unwrap = (node: Ast): Ast => node.type === "ParenthesizedExpression" ? unwrap(node.expression) : node;
  const moduleReturns = new Set<Ast>();
  for (const statement of tree.body as Ast[]) {
    const fn = /^Export/.test(statement.type) ? statement.declaration : statement;
    if (fn?.type === "FunctionDeclaration" && fn.params.length === 0 &&
        fn.body?.body.length === 1 && fn.body.body[0].type === "ReturnStatement" && fn.body.body[0].argument) {
      moduleReturns.add(unwrap(fn.body.body[0].argument));
    }
  }

  function repeat(node: Ast, jsxChild: boolean, canHoist: boolean) {
    const { name, attributes } = node.openingElement;
    const loop = attributes.find((attr: Ast) => attr.name?.name === "ax-for");
    const inputs = children(node);
    const render = inputs[0]?.expression;
    if (!loop || name.type !== "JSXIdentifier" || !/^[a-z][a-z0-9]*$/.test(name.name) ||
        inputs.length !== 1 || render?.type !== "ArrowFunctionExpression" || render.async) {
      return false;
    }
    // A directive on the container may replace the repeater before row reconciliation.
    if (attributes.some((attr: Ast) => attr.type !== "JSXAttribute" || attr.name.type !== "JSXIdentifier" ||
        (attr.name.name.startsWith("ax-") && attr !== loop && attr.name.name !== "ax-keep"))) {
      return false;
    }
    const body = unwrap(render.body);
    let local: Ast | undefined;
    if (body.type === "BlockStatement") {
      const [declaration, result] = body.body as Ast[];
      if (body.body.length !== 2 || declaration?.type !== "VariableDeclaration" || declaration.kind !== "const" ||
          declaration.declarations.length !== 1 || declaration.declarations[0].id.type !== "Identifier" ||
          result?.type !== "ReturnStatement" || !result.argument) return false;
      local = declaration;
    }
    const row = unwrap(local ? body.body[1].argument : body);
    if (row.type !== "JSXElement") {
      return false;
    }
    const keyAttr = row.openingElement.attributes.find((attr: Ast) => attr.name?.name === "key");
    const key = keyAttr && expr(keyAttr);
    if (!key) {
      return false;
    }
    const parameter = render.params.length === 1 && render.params[0].type === "Identifier" ? render.params[0].name : null;
    const keyPart = member(key);

    const make: string[] = [];
    const textSeeds: string[] = [];
    const classSeeds: string[] = [];
    const slots: (string | null)[] = [];
    const values: string[] = [];
    const expressions: Ast[] = [];
    const refs: string[] = [];
    const refSlots: number[] = [];
    const clonePaths: { owner: string; parent: string; previous: string | null; index: number }[] = [];
    const attributeNames = new Set<string>();
    const keeps: { slot: number; start: number; end: number }[] = [];
    const classDefaults = new Map<number, string>();
    let canClone = true;
    let count = 0;

    function binding(owner: string, name: string | null, value: Ast) {
      let ref = -1;
      if (name !== "ax-keep") {
        ref = refs.indexOf(owner);
        if (ref < 0) ref = refs.push(owner) - 1;
      }
      refSlots.push(ref);
      slots.push(name);
      values.push(`(${read(value)})`);
      expressions.push(value);
      return `v[${slots.length - 1}]`;
    }

    function native({ current, parent, previous = null, index = 0 }: {
      current: Ast; parent: string | null; previous?: string | null; index?: number;
    }): string | null {
      const tag = current.openingElement.name;
      if (tag.type !== "JSXIdentifier" || !/^[a-z][a-z0-9]*$/.test(tag.name) || /^(svg|math|script|template)$/.test(tag.name)) {
        return null;
      }
      const owner = `e${count++}`;
      // Clone only ordinary inert HTML structure. Other tags keep native construction.
      canClone &&= /^(a|article|aside|b|div|em|footer|header|i|li|main|nav|ol|p|section|small|span|strong|table|tbody|td|th|thead|tr|ul)$/.test(tag.name);
      if (parent) {
        clonePaths.push({ owner, parent, previous, index });
      }
      make.push(`const ${owner}=d.createElement(${q(tag.name)});`);
      const attrs: string[] = [];
      const targets = new Set<string>();
      const start = slots.length;
      let keep: { slot: number; start: number; end: number } | undefined;
      let staticKeep = false;
      let dynamicAttrs = 0;
      let initialClass: { slot: number; value: string } | undefined;
      for (const attr of current.openingElement.attributes as Ast[]) {
        const name = attr.name?.name;
        if (name === "ax-keep" && attr.type === "JSXAttribute") {
          if (keep || staticKeep) return null;
          const value = expr(attr);
          if (!value && attr.value) return null;
          if (value) {
            keep = {slot: slots.length, start, end: -1};
            keeps.push(keep);
            attrs.push(`"ax-keep":${binding(owner, name, value)}`);
          } else {
            staticKeep = true;
            attrs.push('"ax-keep":true');
          }
          continue;
        }
        if (attr.type !== "JSXAttribute" || typeof name !== "string" || /^(is|children|ax-)/.test(name)) {
          return null;
        }
        if (/^on/i.test(name) && name !== name.toLowerCase()) {
          // Preserve JSX expression evaluation without emitting an event writer for this name.
          return null;
        }
        const target = (name === "className" ? "class" : name).toLowerCase();
        if (targets.has(target)) {
          // The generic path preserves write order even when aliases share an HTML attribute.
          return null;
        }
        targets.add(target);
        if (name === "key") {
          if (parent) {
            return null;
          }
          continue;
        }
        attributeNames.add(target);
        const value = expr(attr);
        if (value) {
          if (!/^on/i.test(name)) dynamicAttrs++;
          const declaration = local?.declarations[0];
          const candidate = value.type === "Identifier" && declaration?.id.name === value.name ? declaration.init : value;
          if (target === "class" && candidate?.type === "ConditionalExpression" &&
              candidate.consequent.type === "Literal" && typeof candidate.consequent.value === "string" &&
              candidate.alternate.type === "Literal" && typeof candidate.alternate.value === "string") {
            initialClass = { slot: slots.length, value: candidate.alternate.value };
          }
          attrs.push(`${q(name)}:${binding(owner, name, value)}`);
        } else if (attr.value?.type === "Literal" && !read(attr.value).includes("&") && /^(class|id|type|title|role|aria-[\w-]+|data-[\w-]+)$/.test(name)) {
          make.push(`if(!r?.has(${q(target)})){${owner}.setAttribute(${q(name)},${q(attr.value.value)});}`);
          attrs.push(`${q(name)}:${q(attr.value.value)}`);
        } else {
          return null;
        }
      }
      // With no other dynamic attribute the clone keeps the same attribute order.
      if (dynamicAttrs === 1 && initialClass) {
        classSeeds.push(`if(!r?.has("class")){${owner}.setAttribute("class",${q(initialClass.value)});}`);
        classDefaults.set(initialClass.slot, initialClass.value);
      }
      const content = children(current);
      const emitted: string[] = [];
      let elementIndex = 0;
      let previousElement: string | null = null;
      for (const child of content) {
        if (child.type === "JSXElement") {
          const childOwner = `e${count}`;
          const nested = native({ current: child, parent: owner, previous: previousElement, index: elementIndex++ });
          if (!nested) {
            return null;
          }
          previousElement = childOwner;
          emitted.push(nested);
        } else if (child.type === "JSXExpressionContainer" && content.length === 1) {
          textSeeds.push(`${owner}.appendChild(d.createTextNode(""));`);
          emitted.push(binding(owner, null, child.expression));
        } else if (child.type === "JSXText" && !/[&\r\n\t]/.test(child.value)) {
          make.push(`${owner}.appendChild(d.createTextNode(${q(child.value)}));`);
          emitted.push(q(child.value));
        } else {
          return null;
        }
      }
      if (parent) {
        make.push(`${parent}.appendChild(${owner});`);
      }
      if (emitted.length === 1) {
        attrs.push(`children:${emitted[0]}`);
      } else if (emitted.length > 1) {
        attrs.push(`children:[${emitted.join(",")}]`);
      }
      if (keep) keep.end = slots.length;
      // For the spike a bare directive only lowers when the subtree is fully static.
      if (staticKeep && slots.length !== start) return null;
      return `${k}.element(${q(tag.name)},{${attrs.join(",")}})`;
    }

    const describe = native({ current: row, parent: null });
    if (!describe) {
      return false;
    }
    if (canClone) make.push(...textSeeds, ...classSeeds);
    const shape = `${prefix}Block${definitions.length}`;
    const tag = row.openingElement.name.name;
    // Only static container attributes participate in the fixed-row lowering.
    const attrs = (attributes as Ast[]).filter((attr) => attr !== loop);
    const input = expr(loop);
    const fixed = parameter && input && attrs.every((attr) => attr.type === "JSXAttribute" &&
      /^(id|class|role|data-[\w-]+|aria-[\w-]+)$/.test(attr.name.name) && attr.value?.type === "Literal" && !read(attr.value).includes("&"));

    if ((local && !fixed) || (keeps.length > 0 && !canClone)) return false;

    // Only lift out of a proven module-scope return. Reject the whole lift if any
    // expression could reassign the row parameter or let that binding escape.
    const shared = new Map<number, string>();
    function safe(value: Ast): boolean {
      value = unwrap(value);
      return !!member(value) || value.type === "Identifier" || value.type === "Literal" ||
        (value.type === "TemplateLiteral" && value.expressions.every(safe)) ||
        (value.type === "ConditionalExpression" && safe(value.test) && safe(value.consequent) && safe(value.alternate)) ||
        (value.type === "BinaryExpression" && value.operator === "===" && safe(value.left) && safe(value.right));
    }
    if (fixed && canHoist && keyPart?.object === parameter) {
      for (const [i, expression] of expressions.entries()) {
        const value = unwrap(expression);
        const body = value.type === "ArrowFunctionExpression" && !value.async && value.params.length === 0 ? unwrap(value.body) : null;
        if (/^on/i.test(slots[i] ?? "") && body?.type === "CallExpression" && !body.optional && body.arguments.length === 1) {
          const callee = member(body.callee);
          const argument = member(body.arguments[0]);
          if (callee && callee.object !== parameter && callee.object !== "arguments" && argument?.object === parameter) {
            shared.set(i, `${read(body.arguments[0].object)}=>${read(body)}`);
            continue;
          }
        }
        if (!safe(value)) {
          shared.clear();
          break;
        }
      }
    }
    const sharedCode = shared.size ? `,{${[...shared].map(([i, fn]) => `${i}:${fn}`).join(",")}}` : "";
    for (const i of shared.keys()) values[i] = parameter!;
    const locate = (() => {
      const live = new Set(refs);
      // The paths are in preorder, so all required descendants mark their ancestors first.
      for (let i = clonePaths.length - 1; i >= 0; i--) {
        const { owner, parent } = clonePaths[i];
        if (live.has(owner)) live.add(parent);
      }
      const cloneRefs = [];
      for (const { owner, parent, previous, index } of clonePaths) {
        if (!live.has(owner)) continue;
        // Skip static gaps without walking their sibling chain.
        const path = previous && live.has(previous) ? `${previous}.nextElementSibling`
          : index === 0 ? `${parent}.firstElementChild` : `${parent}.children[${index}]`;
        cloneRefs.push(`const ${owner}=${path};`);
      }
      return `e0=>{${cloneRefs.join("")}return [${refs.join(",")}];}`;
    })();
    const bindWriters = slots.map((name, i) => name === "ax-keep" ? "" : `const w${i}=w[${i}];`).join("");
    const writeSlot = (name: string | null, i: number, fresh = false) => {
      const value = `v${i}`;
      const prior = `p[${i}]`;
      const group = name === null ? `,b,p${fresh ? ",true" : ""}` : /^on/i.test(name) ? ",b" : "";
      const seeded = fresh ? classDefaults.get(i) : undefined;
      const literal = `const ${value}=v[o+${i}];`;
      if (fresh) {
        const write = `w${i}(n[${refSlots[i]}],${value},void 0,e${shared.has(i) ? ",b,p" : group});`;
        const seedCheck = seeded === undefined ? write : `if(${value}!==${q(seeded)})${write}`;
        return name === null ? `${literal}${write}${prior}=${value};`
          : `${literal}if(${value}!==void 0){${seedCheck}${prior}=${value};}`;
      }
      if (shared.has(i)) {
        // Undefined cannot supply a member key. Keep the sign of primitive zero in the applied context.
        return `${literal}if(${prior}!==${value}||(${value}===0&&1/${prior}!==1/${value})){if(${prior}===void 0)w${i}(n[${refSlots[i]}],${value},void 0,e,b,p);${prior}=${value};}`;
      }
      const write = `w${i}(n[${refSlots[i]}],${value},${prior},e${group});${prior}=${value};`;
      const test = /^on/i.test(name ?? "")
        ? `${prior}!==${value}`
        : `${prior}!==${value}||(${value}!==null&&(typeof ${value}==="object"||typeof ${value}==="function"))`;
      return `${literal}if(${test}){${write}}`;
    };
    const guard = keeps.map(({slot, start, end}, index) => {
      const parent = keeps.slice(0, index).findLast(outer => outer.start <= start && outer.end >= end);
      return `const k${slot}=${parent ? `k${parent.slot}&&` : ""}!Object.is(p[${slot}],v[o+${slot}]);`;
    }).join("");
    const writes = guard + slots.map((name, i) => {
      if (name === "ax-keep") return "";
      const write = writeSlot(name, i);
      // Context of shared delegated callbacks is refreshed even when visual bindings are skipped.
      if (/^on/i.test(name ?? "")) return write;
      const parent = keeps.findLast(({start, end}) => i >= start && i < end);
      return parent ? `if(k${parent.slot}){${write}}` : write;
    }).join("") + keeps.map(({slot}) => `if(k${slot})p[${slot}]=v[o+${slot}];`).join("");
    // Only clonable shapes receive the fresh flag. They have no previous DOM bindings.
    const initialize = canClone && slots.length ? `if(f){${slots.map((name, i) => name === "ax-keep" ? "" : writeSlot(name, i, true)).join("")}${
      keeps.map(({slot}) => `p[${slot}]=v[o+${slot}];`).join("")}return;}` : "";
    const apply = `w=>{${bindWriters}return ({nodes:n,values:p,bulk:b},v,o,e,f)=>{${initialize}${writes}};}`;
    const locator = canClone ? locate : "undefined";
    const adoption = `${sharedCode || ",undefined"},${canClone ? "undefined" : locate}`;
    definitions.push(`const ${shape}=${k}.defineBlock((d,r)=>{${make.join("")}return {root:e0,nodes:[${refs.join(",")}]};},${q(slots)},${q(refSlots)},v=>${describe},${locator},${apply}${adoption},${q([...attributeNames])});`);

    if (!fixed) {
      replace(row, `${k}.block(${q(tag)},${shape},[${values.join(",")}],(${read(key)}))`);
      return true;
    }

    const props = attrs.map((attr) => `${q(attr.name.name)}:${q(attr.value.value)}`);
    const b = `${prefix}Values`;
    const offset = `${prefix}Offset`;
    // Read expressions once, in the same order as the block descriptor, before committing any rows.
    const collect = `(${read(render.params[0])},${b},${offset})=>{${local ? read(local) : ""}${values.map((value, i) => `${b}[${offset}+${i}]=${value};`).join("")}return (${read(key)});}`;
    const region = `${k}.repeated(${q(name.name)},{${[...props, `${q("ax-for")}:(${read(input)})`, `children:(${read(render)})`].join(",")}},` +
      `{type:${q(tag)},shape:${shape},collect:${collect}})`;
    replace(node, jsxChild ? `{${region}}` : region);
    return true;
  }

  function visit(node: Ast, jsxChild: boolean, canHoist = false) {
    canHoist ||= moduleReturns.has(node);
    if (node.type === "JSXElement" && repeat(node, jsxChild, canHoist)) {
      return;
    }
    for (const [name, value] of Object.entries(node)) {
      for (const child of Array.isArray(value) ? value : [value]) {
        if (child && typeof child === "object" && typeof child.type === "string") {
          const jsxChild = name === "children" && (node.type === "JSXElement" || node.type === "JSXFragment");
          visit(child, jsxChild, canHoist && jsxChild);
        }
      }
    }
  }

  visit(tree, false);
  if (!definitions.length) {
    return source;
  }
  for (const edit of edits.sort((a, b) => b.start - a.start || b.end - a.end)) {
    source = source.slice(0, edit.start) + edit.code + source.slice(edit.end);
  }
  return `import * as ${k} from "axiu/compiler-runtime";\n${definitions.join("\n")}\n${source}`;
}

export const axiuPlugin: Plugin = {
  name: "axiu",
  setup(builder) {
    builder.onLoad({ filter: /\.tsx$/ }, async ({ path }) => {
      if (path.split(/[\\/]/).includes("node_modules")) {
        return;
      }
      const source = await readFile(path, "utf8");
      const { program, errors } = parseSync(path, source);
      if (errors.length) {
        return { errors: errors.map(({ message }) => ({ text: `${path}: ${message}` })) };
      }
        return { contents: compile(source, program), loader: "tsx" };
    });
  },
};
