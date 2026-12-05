export const Fragment = Symbol("KumoDOM.Fragment");

export type Key = string | number | symbol;
export type View = JSX.Element | string | number | bigint | boolean | null | undefined | readonly View[];
export type Props = Record<string, unknown>;
export type Component = (props: any) => View;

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
    [tag: string]: Props;
  }
}
