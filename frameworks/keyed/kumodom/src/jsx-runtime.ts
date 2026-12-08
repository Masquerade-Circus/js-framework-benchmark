export const Fragment = Symbol("KumoDOM.Fragment");

export type Key = string | number | symbol;
export type View = JSX.Element | string | number | bigint | boolean | null | undefined | readonly View[];
export type Props = Record<string, unknown>;
export type Component = (props: any) => View;
export type RepeatChild = (row: unknown, index: number) => View;
export type VNode = { type: string; key?: Key; dom: Element; props: Props; children: (View | RepeatChild)[] };
export type Cleanup = () => void;
export type ClassBinding = string | readonly string[] | Readonly<Record<string, unknown>>;
export type StyleBinding = Readonly<Record<string, string | number | null | undefined>>;
export type Ref = { current: Element | null } | ((dom: Element | null, vnode: VNode) => void | Cleanup);

export function jsx(type: JSX.Element["type"], props: Props, key?: Key): JSX.Element {
  return { type, props, key };
}

export const jsxs = jsx;

export namespace JSX {
  export interface Element {
    type: string | Component | typeof Fragment;
    props: Props;
    key?: Key;
  }

  export type ElementType = Element["type"];
  export interface ElementChildrenAttribute {
    children: unknown;
  }
  export interface IntrinsicAttributes {
    key?: Key;
  }
  export interface IntrinsicElements {
    [tag: string]: Props & {
      "k-if"?: unknown;
      "k-show"?: unknown;
      "k-text"?: string | number | bigint | boolean | null;
      "k-class"?: ClassBinding | null;
      "k-style"?: StyleBinding | null;
      "k-html"?: string | null;
      "k-ref"?: Ref | null;
      "k-create"?: (vnode: VNode) => void | Cleanup;
      "k-update"?: (vnode: VNode, oldProps: Props) => void | Cleanup;
      "k-cleanup"?: (vnode: VNode) => void;
      "k-remove"?: (vnode: VNode) => void;
    };
  }
}
