import { jsx, type JSX, type Key, type Props } from "./jsx-runtime";

export { Fragment, type JSX } from "./jsx-runtime";

export const jsxDEV: (
  type: JSX.Element["type"],
  props: Props,
  key?: Key,
  isStaticChildren?: boolean,
  source?: { fileName?: string; lineNumber?: number; columnNumber?: number },
  self?: unknown,
) => JSX.Element = jsx;
