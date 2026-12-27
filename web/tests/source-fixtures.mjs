import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

// Cache source and generated code only. Each invocation gets its own mocks and state.
const modules = new Map();
const sources = new Map();
const handlers = new Map();
const expressions = new Map();
const require = createRequire(import.meta.url);

export function compileModule(path, extra = "") {
  const key = path + "\0" + extra;
  if (!modules.has(key)) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8") + extra;
    const { outputText } = ts.transpileModule(source, {
      fileName: path,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    modules.set(key, outputText);
  }
  return modules.get(key);
}

export function loadSource(path, dependencies = {}, globals = {}) {
  const exports = {};
  vm.runInNewContext(compileModule(path), {
    exports,
    require: (name) => Object.hasOwn(dependencies, name) ? dependencies[name] : require(name),
    ...globals,
  }, { filename: path });
  return exports;
}

export function sourceFile(path) {
  const url = new URL(path, import.meta.url);
  if (!sources.has(url.href)) {
    sources.set(url.href, ts.createSourceFile(url.pathname, readFileSync(url, "utf8"), ts.ScriptTarget.Latest, true));
  }
  return sources.get(url.href);
}

export function evaluateExpression(expression, context) {
  if (!expressions.has(expression)) {
    expressions.set(expression, ts.transpile(`const handler = ${expression};`, { target: ts.ScriptTarget.ES2022 }));
  }
  return new Function(...Object.keys(context), `${expressions.get(expression)}\nreturn handler;`)(...Object.values(context));
}

function indexHandlers(source) {
  const declarations = new Map();
  function visit(node) {
    if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) && node.name) {
      declarations.set(node.name.text, node);
    }
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name)) {
      const value = node.initializer;
      if (ts.isCallExpression(value) && ["useCallback", "useMemo"].includes(value.expression.getText(source))) {
        declarations.set(node.name.text, value.arguments[0]);
      } else {
        declarations.set(node.name.text, value);
      }
    }
    if (ts.isJsxAttribute(node) && node.initializer && ts.isJsxExpression(node.initializer)) {
      declarations.set(node.name.text, node.initializer.expression);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return declarations;
}

export function sourceHandler(path, name, context = {}) {
  const source = sourceFile(path);
  if (!handlers.has(source)) handlers.set(source, indexHandlers(source));
  const declaration = handlers.get(source).get(name);
  assert.ok(declaration, `Missing handler ${name} in ${path}`);
  const text = declaration.getText(source).replace(/^export\s+/, "").replaceAll("import.meta.url", JSON.stringify(new URL(path, import.meta.url).href));
  return evaluateExpression(text, context);
}
