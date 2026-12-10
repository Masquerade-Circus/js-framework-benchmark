# Pulses y cinco alternativas reactivas

Todos los ejemplos publican `loading: true`, obtienen una lista y esperan una validación asíncrona. Solo una validación exitosa publica los nuevos elementos en el estado base junto con `loading: false`. Si falla la carga o la validación, el consumidor muestra un `alert`. El estado base conserva los elementos previamente publicados y `loading` queda en `true` porque el manejador de errores solo muestra el mensaje. Como se explica abajo, el getter actual de Pulses puede mostrar candidatos antes de que se publiquen.

Cada ejemplo usa la API nativa del paquete y supone una sola carga activa. Los comentarios de **protección externa** marcan decisiones o mecanismos que aporta la aplicación. Los fragmentos son ilustrativos y no se ejecutaron como una suite comparativa.

Este documento describe el comportamiento de `valyrian.js/pulses` y posibles cambios. El nombre elegido para un paquete independiente es `pulsestore`. Pulses sigue fuera del [lote de extracción de Valyrian.js](MODULOS-VALYRIAN-NOMBRES.md#alcance-y-nombres-propuestos).

## Pulses actual

El método recibe el borrador, le asigna los candidatos y los valida allí mismo. El `catch` va fuera de `load()` para que el rechazo llegue al mecanismo de descarte del store. No hace falta un `$flush()` al fallar.

```ts
import { createEffect, createPulseStore } from "valyrian.js/pulses";

export async function example(
  fetchItems: () => Promise<string[]>,
  validateItems: (items: readonly string[]) => Promise<void>,
  render: (loading: boolean, items: readonly string[]) => void,
) {
  const store = createPulseStore(
    { loading: false, items: [] as string[] },
    {
      async load(state) {
        state.loading = true;
        this.$flush();

        state.items = await fetchItems();
        await validateItems(state.items);
        state.loading = false;
      },
    },
  );

  const dispose = createEffect(() => {
    render(store.state.loading, store.state.items);
  });

  try {
    await store.load();
  } catch (error) {
    alert(error instanceof Error ? error.message : String(error));
  }

  return { store, dispose };
}
```

Si falla `fetchItems()`, no se ejecuta la asignación. Si falla la validación en una ejecución aislada, Pulses descarta el trabajo pendiente. El getter actual puede exponer el borrador durante la espera, aunque los candidatos no se hayan copiado al estado base. Por ejemplo, el efecto programado por `$flush()` puede leer los candidatos si se ejecuta después de la asignación a `state.items` y antes de que termine la validación.

## Valtio

```ts
import { proxy, snapshot, subscribe } from "valtio/vanilla";

export async function example(
  fetchItems: () => Promise<string[]>,
  validateItems: (items: readonly string[]) => Promise<void>,
  render: (loading: boolean, items: readonly string[]) => void,
) {
  // Protección externa: el proxy mutable queda privado.
  const store = proxy({
    state: { loading: false, items: [] as string[] },
  });

  function draw() {
    const { loading, items } = snapshot(store).state;
    render(loading, items);
  }

  draw();
  const dispose = subscribe(store, draw);

  async function load() {
    store.state.loading = true;

    // Protección externa: validar candidatos fuera del proxy.
    const items = await fetchItems();
    await validateItems(items);

    // Protección externa: separar la referencia de la lista publicada.
    store.state = { loading: false, items: [...items] };
  }

  try {
    await load();
  } catch (error) {
    alert(error instanceof Error ? error.message : String(error));
  }

  return {
    get state() {
      return snapshot(store).state; // Protección externa: exponer solo el snapshot.
    },
    load,
    dispose,
  };
}
```

`snapshot()` proporciona una vista de lectura y `subscribe()` observa cambios. Las escrituras ya aplicadas al proxy sobreviven a un rechazo posterior.

## MobX

```ts
import { autorun, flow, observable } from "mobx";

export async function example(
  fetchItems: () => Promise<string[]>,
  validateItems: (items: readonly string[]) => Promise<void>,
  render: (loading: boolean, items: readonly string[]) => void,
) {
  // Protección externa: el observable mutable queda privado.
  const state = observable.object<{
    loading: boolean;
    items: readonly string[];
  }>(
    {
      loading: false,
      items: Object.freeze([] as string[]), // Protección externa: congelar la lista expuesta.
    },
    {},
    { deep: false },
  );

  const load = flow(function* (): Generator<
    Promise<string[]> | Promise<void>,
    void,
    string[]
  > {
    state.loading = true;

    // Protección externa: validar candidatos fuera del observable.
    const items = yield fetchItems();
    yield validateItems(items);

    state.items = Object.freeze([...items]); // Protección externa: congelar la lista publicada.
    state.loading = false;
  });

  const dispose = autorun(() => render(state.loading, state.items));

  try {
    await load();
  } catch (error) {
    alert(error instanceof Error ? error.message : String(error));
  }

  return {
    get loading() {
      return state.loading;
    },
    get items() {
      return state.items;
    },
    load,
    dispose,
  };
}
```

`flow()` ejecuta cada tramo entre `yield` como una acción. `autorun()` observa las lecturas. La acción agrupa escrituras pero no las revierte al lanzar.

## Solid 1

```tsx
import { createStore } from "solid-js/store";
import type { JSX } from "solid-js";

type State = {
  loading: boolean;
  items: readonly string[];
};

type Props = {
  fetchItems: () => Promise<string[]>;
  validateItems: (items: readonly string[]) => Promise<void>;
  render: (loading: boolean, items: readonly string[]) => JSX.Element;
};

export function Items(props: Props) {
  // Protección externa: el componente conserva el setter.
  const [state, setState] = createStore<State>({
    loading: false,
    items: [],
  });

  async function load() {
    setState("loading", true);

    // Protección externa: validar candidatos antes de escribir en el store.
    const items = await props.fetchItems();
    await props.validateItems(items);

    setState({
      loading: false,
      items: [...items], // Protección externa: separar la referencia de la lista publicada.
    });
  }

  async function onLoad() {
    try {
      await load();
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <>
      <button onClick={onLoad}>Cargar</button>
      {props.render(state.loading, state.items)}
    </>
  );
}
```

`createStore()` separa el proxy de lectura del setter, y JSX sigue las propiedades leídas. El ejemplo copia la lista para separar la referencia de los candidatos. Solid 1 copia internamente los arrays congelados que recibe, de modo que congelar la entrada no deja congelada la lista del store. El setter por ruta de este ejemplo corresponde a Solid 1. Solid 2 usa un setter con borrador.

## Preact Signals Core

```ts
import { batch, computed, effect, signal } from "@preact/signals-core";

export async function example(
  fetchItems: () => Promise<string[]>,
  validateItems: (items: readonly string[]) => Promise<void>,
  render: (loading: boolean, items: readonly string[]) => void,
) {
  // Protección externa: las señales que permiten escribir quedan privadas.
  const loading = signal(false);
  const items = signal<readonly string[]>(
    Object.freeze([] as string[]), // Protección externa: congelar la lista inicial.
  );

  async function load() {
    loading.value = true;

    // Protección externa: validar candidatos fuera de las señales.
    const candidates = await fetchItems();
    await validateItems(candidates);

    batch(() => {
      items.value = Object.freeze([...candidates]); // Protección externa: congelar la lista publicada.
      loading.value = false;
    });
  }

  const dispose = effect(() => render(loading.value, items.value));

  try {
    await load();
  } catch (error) {
    alert(error instanceof Error ? error.message : String(error));
  }

  return {
    loading: computed(() => loading.value),
    items: computed(() => items.value),
    load,
    dispose,
  };
}
```

`computed()` expone lectores y `effect()` sigue las dependencias. `batch()` agrupa las notificaciones finales de ambos campos.

## Immer

```ts
import { freeze, produce, type Draft } from "immer";

type State = Readonly<{
  loading: boolean;
  items: readonly string[];
}>;

export async function example(
  fetchItems: () => Promise<string[]>,
  validateItems: (items: readonly string[]) => Promise<void>,
  render: (loading: boolean, items: readonly string[]) => void,
) {
  // Protección externa: la referencia reemplazable al estado queda privada.
  let state: State = freeze({ loading: false, items: [] as string[] }, true);

  function publish(edit: (draft: Draft<State>) => void) {
    state = freeze(produce(state, edit), true);
    render(state.loading, state.items); // Integración externa: notificar a la vista.
  }

  async function load() {
    publish(draft => {
      draft.loading = true;
    });

    // Protección externa: guardar y validar candidatos fuera de la receta.
    const items = await fetchItems();
    await validateItems(items);

    publish(draft => {
      draft.items = [...items];
      draft.loading = false;
    });
  }

  render(state.loading, state.items);

  try {
    await load();
  } catch (error) {
    alert(error instanceof Error ? error.message : String(error));
  }

  return {
    get state() {
      return state;
    },
    load,
  };
}
```

`freeze()`, `produce()` y `Draft<T>` pertenecen a Immer. El borrador de `produce()` vive dentro de una receta síncrona. El código de aplicación conserva el estado y se ocupa de notificar a la vista.

## Qué cambiaría en Pulses

### 1. Separar publicar de terminar

Hoy `$flush()` llama a `setState(currentState, true)`, y `setState()` decrementa `pulseCallCount` incluso cuando el método sigue activo. La propuesta separa dos operaciones:

- **Publicar** copia los cambios visibles al estado base y programa la notificación. El método puede seguir usando su borrador.
- **Finalizar** cierra la ejecución una sola vez. Si hay éxito, publica lo pendiente. Si hay rechazo, descarta lo pendiente. Lo que ya se publicó permanece.

La publicación debe dejar estable el estado visible. Los cambios posteriores del método sobre su borrador no deberían alterar ese estado por una referencia compartida. `$flush()` puede seguir programando la notificación con el scheduler del store. El momento exacto del render lo decide la integración.

### 2. Separar `currentState` del estado público

El getter actual devuelve `currentState[prop]` cuando hay borrador. **`store.state` debería leer siempre el estado base publicado**. El método sigue recibiendo su borrador, por lo que `validateItems(state.items)` continúa funcionando como en el ejemplo.

Si se permiten ejecuciones asíncronas simultáneas, además hace falta **un borrador por ejecución** y una política explícita para escrituras simultáneas sobre el mismo campo. Cambiar solo el getter evita mostrar candidatos pendientes, pero no evita que el éxito de un método publique escrituras pendientes de otro cuando ambos comparten borrador. En tipos, el argumento del método debería seguir siendo mutable y `store.state` debería expresar una vista de solo lectura.

### 3. Publicar automáticamente el tramo inicial de un *thenable*

Pulses comprueba `instanceof Promise` tanto al finalizar el método como al decidir cuándo emitir el evento `pulse`. Puede reutilizar el criterio del núcleo de Valyrian.js: detectar un `then` invocable y normalizar con `Promise.resolve()`, preservando el retorno directo de los métodos síncronos.

Cuando el método devuelve un *thenable*, se publica lo escrito antes de que devolviera el control. El resultado final se publica al resolverse. Si rechaza, se descarta lo pendiente. Esto no promete un cuadro separado de `loading` cuando la notificación inicial y la final caen en el mismo lote. `$flush()` sigue disponible si el método quiere publicar deliberadamente entre esperas.

El ejemplo quedaría así, con el mismo `createEffect()`, la misma llamada a `store.load()` y el mismo `catch` del consumidor:

```ts
async load(state) {
  state.loading = true;

  state.items = await fetchItems();
  await validateItems(state.items);
  state.loading = false;
}
```

Para esta carga, quedan dos APIs de Pulses, `createPulseStore()` y `createEffect()`. El método conserva los candidatos en el borrador sin código de protección en la aplicación. Esa ventaja depende del aislamiento del borrador y de su ciclo de publicación, además de la detección de *thenables*.

## Fuentes

- Valyrian.js: [implementación de Pulses](https://raw.githubusercontent.com/Masquerade-Circus/valyrian.js/main/lib/pulses/index.ts) y [detección de *thenables* en el núcleo (`isThenable`)](https://raw.githubusercontent.com/Masquerade-Circus/valyrian.js/main/lib/index.ts).
- [Valtio: uso sin React](https://github.com/pmndrs/valtio).
- [MobX: acciones y `flow()`](https://mobx.js.org/actions.html).
- Solid: [implementación de `createStore()` en 1.9.9](https://raw.githubusercontent.com/solidjs/solid/v1.9.9/packages/solid/store/src/store.ts) y [documentación de stores en Solid 2](https://docs.solidjs.com/concepts/stores).
- [Preact Signals: API de Signals Core](https://github.com/preactjs/signals).
- [Immer: `produce()`](https://immerjs.github.io/immer/produce/).
