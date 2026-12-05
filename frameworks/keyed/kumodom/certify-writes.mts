type Ast = { type: string; start: number; end: number; [field: string]: any };
type Edit = { start: number; end: number; code: string };
type Reference = { node: Ast; parents: Ast[] };
type Certificate = (key: string, fields: string[]) => { journal: string; edits: Edit[] } | null;

// Keep the rewrite local to the assignment. Calls and nested statements use the general path.
function calculatedIndex(node: Ast): boolean {
  switch (node.type) {
    case "Identifier": return true;
    case "Literal": return typeof node.value === "number";
    case "ParenthesizedExpression": return calculatedIndex(node.expression);
    case "UnaryExpression": return ["+", "-", "~"].includes(node.operator) && calculatedIndex(node.argument);
    case "BinaryExpression": return ["+", "-", "*", "/", "%", "**", "&", "|", "^", "<<", ">>", ">>>"].includes(node.operator) &&
      calculatedIndex(node.left) && calculatedIndex(node.right);
    case "UpdateExpression": return node.argument.type === "Identifier";
    default: return false;
  }
}

export function certifyWrites({ tree, source, runtime, prefix, mounts }: {
  tree: Ast; source: string; runtime: string; prefix: string; mounts: ReadonlySet<string>;
}) {
  const certificates = new Map<Ast, Certificate>();
  if (!mounts.size) return certificates;
  const references = new Map<string, Reference[]>();
  function visit(node: Ast, parents: Ast[]) {
    if (node.type === "Identifier" || node.type === "JSXIdentifier") {
      let entries = references.get(node.name);
      if (!entries) references.set(node.name, entries = []);
      entries.push({ node, parents: parents.slice() });
    }
    parents.push(node);
    for (const value of Object.values(node)) {
      for (const child of Array.isArray(value) ? value : [value]) {
        if (child && typeof child.type === "string") visit(child, parents);
      }
    }
    parents.pop();
  }
  visit(tree, []);
  if (references.has("eval")) return certificates;

  function viewStaysInMount({ parents }: Reference) {
    const [program, app, body, result] = parents;
    if (program !== tree || app?.type !== "FunctionDeclaration" || !app.id || app.async || app.generator || app.params.length ||
        body !== app.body || body.body.length !== 1 || result?.type !== "ReturnStatement") return false;
    let child = result.argument;
    // The descriptor is only returned through native JSX children, never sent through a component or an expression.
    for (let i = 4; i < parents.length - 3; i++) {
      const parent = parents[i];
      if (parent !== child) return false;
      const next = parents[i + 1];
      if (parent.type === "ParenthesizedExpression") child = parent.expression;
      else if (parent.type === "JSXElement" && parent.openingElement.name.type === "JSXIdentifier" &&
          /^[a-z][a-z0-9]*$/.test(parent.openingElement.name.name)) {
        if (next === parent.openingElement) continue;
        if (parent.openingElement.attributes.some((attr: Ast) => attr.type !== "JSXAttribute" || attr.name.name === "k-for") ||
            !parent.children.includes(next)) return false;
        child = next;
      } else return false;
    }
    const uses = references.get(app.id.name) ?? [];
    return uses.length > 1 && uses.every(({ node, parents }) => {
      if (node === app.id) return true;
      const [call, container, declaration] = parents.slice(1).reverse();
      return call?.type === "CallExpression" && !call.optional && call.callee.type === "Identifier" && mounts.has(call.callee.name) &&
        call.arguments.length === 2 && call.arguments[0].type !== "SpreadElement" && call.arguments[1] === node &&
        ((parents.length === 3 && container.type === "ExpressionStatement" && container.expression === call) ||
         (parents.length === 4 && container.type === "VariableDeclarator" && container.init === call && declaration.type === "VariableDeclaration"));
    });
  }

  let serial = 0;
  function fresh(role: string) {
    let name: string;
    do name = `${prefix}${role}${serial++}`; while (references.has(name));
    return name;
  }
  for (const declaration of tree.body as Ast[]) {
    if (declaration.type !== "VariableDeclaration" || declaration.kind !== "const" || declaration.declarations.length !== 1) continue;
    const [binding] = declaration.declarations as Ast[];
    if (binding.id.type !== "Identifier" || binding.init?.type !== "ArrayExpression" || !binding.init.elements.length) continue;
    const rows: Ast[] = binding.init.elements;
    if (!rows.every(row => row?.type === "ObjectExpression" && row.properties.every((p: Ast) =>
      p.type === "Property" && p.kind === "init" && !p.computed && !p.method && !p.shorthand &&
      p.key.type === "Identifier" && p.key.name !== "__proto__" && p.value.type === "Literal" &&
      (typeof p.value.value === "string" || Number.isSafeInteger(p.value.value))))) continue;
    const records = rows.map(row => new Map<string, string | number>(row.properties.map((p: Ast) => [p.key.name, p.value.value])));
    if (records.some((record, i) => record.size !== rows[i].properties.length)) continue;

    let input: Reference | undefined;
    let valid = true;
    const writes: { statement: Ast; field: string; index: number | Ast; collection: Ast }[] = [];
    for (const ref of references.get(binding.id.name) ?? []) {
      const { node, parents } = ref;
      if (node === binding.id) continue;
      const [statement, assignment, field, item] = parents.slice(-4);
      if (!input && item?.type === "JSXExpressionContainer" && item.expression === node && field?.type === "JSXAttribute" &&
          field.name?.name === "k-for") {
        input = ref;
        continue;
      }
      // A later JSX rewrite may copy source rather than visit nested statements. Only instrument writes outside JSX.
      if (item?.type === "MemberExpression" && item.object === node && item.computed && !item.optional &&
          field?.type === "MemberExpression" && field.object === item && !field.computed && !field.optional && field.property.type === "Identifier" &&
          assignment?.type === "AssignmentExpression" && assignment.left === field &&
          (assignment.operator === "=" || assignment.operator === "+=") && assignment.right.type === "Literal" &&
          typeof assignment.right.value === "string" && statement?.type === "ExpressionStatement" && statement.expression === assignment &&
          !parents.some(p => /^JSX/.test(p.type))) {
        const property = item.property as Ast;
        const name = field.property.name;
        if (property.type === "Literal") {
          const index = property.value;
          if (Number.isSafeInteger(index) && index >= 0 && index < rows.length && typeof records[index].get(name) === "string") {
            writes.push({ statement, field: name, index, collection: node });
            continue;
          }
        } else if (calculatedIndex(property) && records.every(record => typeof record.get(name) === "string")) {
          writes.push({ statement, field: name, index: property, collection: node });
          continue;
        }
      }
      valid = false;
      break;
    }
    if (!valid || !input || !writes.length || !viewStaysInMount(input)) continue;
    const journal = fresh("Journal");
    certificates.set(input.node, (key, fields) => {
      const keys = new Set(records.map(record => record.get(key)));
      if (keys.has(undefined) || keys.size !== rows.length || writes.some(write => write.field === key) ||
          !records.every(record => fields.every(field => field === key || typeof record.get(field) === "string"))) return null;
      return {
        journal,
        edits: [
          { start: declaration.end, end: declaration.end, code: `;const ${journal}=${runtime}.certifiedWrites();` },
          ...writes.map(({ statement, index, collection }) => {
            const { start, end } = statement;
            if (typeof index === "number") return { start, end, code: `{${source.slice(start, end)};${journal}.mark(${index});}` };
            const temp = fresh("Index");
            const expression = source.slice(index.start, index.end);
            const write = source.slice(start, index.start) + temp + source.slice(index.end, end);
            // Read the collection first, preserving its TDZ even if the index expression has effects.
            return { start, end, code: `{const ${temp}=(${source.slice(collection.start, collection.end)},(${expression}));` +
              `${journal}.checkIndex(${temp},${rows.length});${write};${journal}.mark(${temp});}` };
          }),
        ],
      };
    });
  }
  return certificates;
}
