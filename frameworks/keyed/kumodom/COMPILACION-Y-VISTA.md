# KumoDOM: declaración de vista, compilación y comprobaciones de tipo

**Estado:** la [vista del benchmark](src/main.tsx), [`mount`](src/kumodom.ts) y el [pase de compilación](build.mts) están implementados. Las cifras históricas de este documento corresponden a bucles de JavaScript en Chrome. El [README](README.md#construcción-y-verificación) registra el alcance de las pruebas actuales. Las cifras históricas no miden el rendimiento de KumoDOM en js-framework-benchmark.

## Cómo se declara la vista

<a id="vista-del-benchmark"></a>

### Vista del benchmark con actualización automática

Este ejemplo completo de `src/main.tsx` registra la forma de uso acordada. La vista lee el Store directamente y cada callback se limita a ejecutar una acción del Store. El Store no importa KumoDOM. Como en VanillaJS, anexar filas o actualizar etiquetas conserva el resaltado visible, pero impide restaurarlo en la siguiente eliminación. El intercambio de filas conserva el resaltado y una nueva selección vuelve a habilitar su restauración. Eliminar la propia fila seleccionada quita el resaltado.

```tsx
import { mount } from "./kumodom"
import { store } from "./store"

type Row = Readonly<(typeof store.data)[number]>

function Button({ id, text, onclick }: {
  id: string
  text: string
  onclick: () => void
}) {
  return (
    <div class="col-sm-6 smallpad">
      <button type="button" class="btn btn-primary btn-block" id={id} onclick={onclick}>
        {text}
      </button>
    </div>
  )
}

function App() {
  return (
    <div id="main">
      <div class="container">
        <div class="jumbotron">
          <div class="row">
            <div class="col-md-6">
              <h1>KumoDOM-"keyed"</h1>
            </div>

            <div class="col-md-6">
              <div class="row">
                <Button id="run" text="Create 1,000 rows" onclick={() => store.run()} />
                <Button id="runlots" text="Create 10,000 rows" onclick={() => store.runLots()} />
                <Button id="add" text="Append 1,000 rows" onclick={() => store.add()} />
                <Button id="update" text="Update every 10th row" onclick={() => store.update()} />
                <Button id="clear" text="Clear" onclick={() => store.clear()} />
                <Button id="swaprows" text="Swap Rows" onclick={() => store.swapRows()} />
              </div>
            </div>
          </div>
        </div>

        <table class="table table-hover table-striped test-data">
          <tbody id="tbody" k-for={store.data}>
            {(row: Row) => (
              <tr key={row.id} class={row.id === store.selected ? "danger" : ''}>
                <td class="col-md-1">{row.id}</td>
                <td class="col-md-4" onclick={() => store.select(row.id)}>
                  <a>{row.label}</a>
                </td>
                <td class="col-md-1" onclick={() => store.delete(row.id)}>
                  <a>
                    <span class="glyphicon glyphicon-remove" aria-hidden="true"></span>
                  </a>
                </td>
                <td class="col-md-6"></td>
              </tr>
            )}
          </tbody>
        </table>

        <span class="preloadicon glyphicon glyphicon-remove" aria-hidden="true"></span>
      </div>
    </div>
  )
}

const app = mount("body", App)
```

La declaración conserva los IDs de los seis botones, las cuatro celdas de la fila, las clases y los iconos de la [referencia VanillaJS](../vanillajs/src/Main.js#L7-L9). El JSX genera `#main`. El [HTML de entrada](index.html) carga `/css/currentStyle.css` y `./dist/main.js`, sin duplicar los controles o la tabla.

KumoDOM [delega los eventos al destino del montaje](CAPACIDADES.md#eventos-delegados), que aquí es `body`. La vista declara los callbacks en JSX. Al terminar el despacho síncrono, el motor actualiza el montaje en el mismo turno. `mount("body", App)` devuelve ese montaje, y `app.update()` revisa los cambios externos sin argumentos. La vista no entrega avisos de cambios ni se suscribe a cada fila.

El evento indica **cuándo revisar**, pero no identifica qué cambió. Con información fiable, el motor puede [localizar los consumidores por región](VIABILIDAD-DEL-MOTOR.md#dependencias-por-regiones). Sin ella, debe reconciliar por clave y comparar contra los últimos valores aplicados en el menor ámbito cuya cobertura pueda garantizar. Una escritura en `row.label` o un intercambio dentro del array puede dejar `store.data` con la misma referencia. Que el motor tenga que recorrer una región no obliga a reescribir las filas cuyo resultado permanece igual.

### Ejemplos de identidad y compilación

La declaración ilustrativa del [README](README.md#identidad-y-movimiento) muestra `key` tanto en un componente individual como en el punto donde se construyen los hermanos de una lista. `store.rows()` ilustra una lectura de colección y no es un método del Store del benchmark:

```tsx
<Editor key={document.id} document={document} />

<tbody id="tbody">
  {store.rows().map(row => <Row key={row.id} row={row} />)}
</tbody>
```

El tipo, la clave y el ámbito de hermanos identifican la instancia mientras siga montada. Mover una fila conserva su nodo. Cambiar su tipo o su clave requiere remontarla. Si se retira una instancia, repetir su clave después no la recupera. `key` es metadato del motor y no llega al DOM. Para conservar el editor mientras cambia la vista vecina, el editor debe permanecer declarado en el mismo ámbito. Si su posición sigue siendo válida, el motor tampoco necesita moverlo.

La variante siguiente separa las dos entradas dinámicas de una fila de ejemplo: el texto y la clase de selección. Usa `<li>` para ilustrar la compilación, no para sustituir el `<tr>` del benchmark.

```tsx
function Row({ label, selected }: { label: string; selected: boolean }) {
  return <li class={selected ? "selected" : undefined}><span>{label}</span></li>
}

rows.map(row => <Row key={row.id} label={row.label} selected={row.id === selectedId} />)
```

La selección sigue siendo un solo `selectedId` para toda la colección. `selected` es una entrada derivada de la vista, no estado por fila. `key` explica qué instancia se conserva. Por sí solo, el `map` no identifica qué cambió: si vuelve a ejecutarse, recorre todas las filas. Para evitar ese recorrido, la región necesita un aviso suficiente o una invalidación que el compilador pueda asociar a enlaces concretos.

En el [inventario de capacidades](CAPACIDADES.md), `k-for` nombra la región repetida que conserva el orden y la identidad por clave. `k-link` nombra el enlace que dirige un valor al texto, atributo o propiedad de una instancia vigente. La vista del benchmark usa `k-for` y expresa los valores dinámicos en JSX normal, sin declarar `k-link`. La sintaxis general de las directivas y la transformación del ejemplo con `map` siguen abiertas.

La [integración v3](../../../tmp/x-robot/kumodom-v3-indice.md) es un antecedente de rutas internas. Proponía que un adaptador llamara a `commitView({ data, selectedId, change })`, con avisos como `updateRange`. Esos avisos y sus rangos no forman parte de la vista ni de la API pública acordadas. Se conserva el principio de usar la ruta dirigida si el motor conoce el cambio completo y reconciliar si solo conoce el estado final.

## Qué se parece a Solid y Svelte

KumoDOM se parece a **Solid** en el uso de JSX y la intención de actualizar puntos concretos de la vista. Solid usa señales y seguimiento de dependencias para volver a ejecutar expresiones reactivas. KumoDOM no ha adoptado ese contrato de reactividad. En el enfoque propuesto, el motor intentaría obtener la información de lecturas y escrituras que pueda demostrar al compilar y revisaría la vista al terminar el callback.

Se parece a **Svelte** en que el compilador aprovecha la estructura declarada para emitir JavaScript especializado. Svelte compila sus propios componentes. KumoDOM conservaría TSX y mantendría un respaldo para las partes cuya forma no pueda demostrar. La analogía describe cómo se especializa la vista y cómo se dirige la escritura al DOM, sin adoptar la sintaxis ni el modelo de reactividad de ninguno de los dos.

<a id="herramientas-de-compilacion"></a>

## Herramientas de compilación

### Ruta elegida: esbuild con `oxc-parser`

[`build.mts`](build.mts) configura esbuild y registra el [plugin de KumoDOM](kumodom-plugin.mts). El plugin intercepta los archivos TSX del proyecto mediante `onLoad`, antes de que esbuild convierta JSX en llamadas a `jsx` y `jsxs`. `oxc-parser` entrega el AST. El pase TypeScript reconoce `k-for`, `key` y los enlaces dinámicos en bloques nativos de forma fija. Emite la creación y los escritores para esos bloques y deja los demás al runtime genérico.

esbuild transpila el TSX restante, resuelve los imports y escribe el bundle minificado en `dist/main.js`. `npm run typecheck` ejecuta por separado `tsc --noEmit`. El plugin no requiere Babel ni Bun.

### Optimizaciones de uso general

**El benchmark sirve para medir el compilador, no para decidir qué código optimiza.** El compilador elige una ruta especializada solo a partir de propiedades demostrables del código y del estado. La elegibilidad no depende de nombres propios de la aplicación, del tamaño concreto de una carga del benchmark ni de detectar el runner. Si la equivalencia con la ruta general no se puede demostrar, conserva esa ruta aunque la aplicación del benchmark no aproveche la especialización.

La verificación compara una vista ajena al benchmark con y sin la especialización. Ambas rutas deben conservar el DOM, el orden, la identidad por clave y los efectos observables. El benchmark mide el rendimiento por separado, sin modificar la vista ni el Store para activar el atajo.

#### Escrituras certificadas sobre una colección privada

El build normal de KumoDOM puede omitir el recorrido de un `k-for` cuando el compilador demuestra que la lista nace de un `const` literal privado del módulo, tiene claves únicas y un orden fijo, y sus filas solo leen campos primitivos propios. La regla cubre asignaciones de cadenas y concatenaciones con cadenas literales en índices literales válidos o índices calculados a partir de identificadores y operaciones admitidas. Para un índice calculado, el campo escrito debe ser una propiedad propia de tipo cadena en todas las filas. La regla descarta llamadas dentro del índice, referencias opacas y escrituras dentro del JSX. También exige que el descriptor viaje al `mount` del runtime por JSX nativo, sin que se exporte el componente ni se entregue la vista a otro componente o consumidor.

El código generado registra cada índice después de escribirlo. El runtime acumula esas marcas hasta aplicar la vista, las deduplica y recorre los índices en orden de fila. Si ninguno cambió, omite el recorrido. Al montar, cambiar de consumidor o perder la correspondencia entre las filas y sus bloques, reconcilia antes de volver a confiar en las marcas. `app.update()` y los callbacks conservan el mismo contrato síncrono y no reciben avisos nuevos.

El compilador evalúa el índice calculado una sola vez. Si el resultado no es un entero numérico dentro del rango, el runtime desactiva el registro de esa colección antes de resolver la propiedad. JavaScript conserva el acceso original, incluidas sus conversiones o excepciones. Desde ese momento, la colección vuelve a la reconciliación general.

La expresión `store.data` de la tabla sigue por la ruta general: la regla no certifica propiedades de objetos importados ni infiere escrituras entre módulos.

### Alternativa si se necesita Bun

`Bun.build` puede alojar el mismo pase mediante `onLoad` y empaquetar el resultado. Si se necesita transpilar un archivo por separado, `Bun.Transpiler` puede convertir a JavaScript el código que devuelve el pase. En un build normal, `Bun.build` ya transpila los módulos y no hace falta llamar a `Bun.Transpiler` por cada archivo. El pase sigue ejecutándose antes de la transpilación: `Bun.Transpiler` devuelve código, no un AST editable, así que esta alternativa reutilizaría `oxc-parser` para analizar el TSX. Bun queda como opción futura y no como requisito del proyecto.

## Qué emitiría el compilador

La transformación de KumoDOM leería TSX **antes** del descenso ordinario a `jsx` y `jsxs`. La [configuración actual](tsconfig.json) apunta esas llamadas al runtime propio. esbuild puede seguir empaquetando el resultado, pero la configuración actual no separa por sí sola la estructura fija de los enlaces dinámicos. El [flujo de compilación existente](tmp/x-robot/kd-compilar.html) distingue dos rutas:

- **Forma conocida:** emitir código de montaje y escritores compartidos por bloque. Guardar por instancia solo la raíz, los puntos dinámicos, los límites o recursos que se vuelvan a usar y los últimos valores aplicados cuando alguna ruta necesite compararlos. El motor no crea un descriptor ni ejecuta `typeof`, `instanceof` o una comparación de `kind` por cada nodo interno de forma conocida.
- **Forma abierta:** conservar `jsx` y `jsxs` como respaldo para regiones o componentes opacos. Cuando llegan valores nuevos o reevaluados, la frontera valida, normaliza y clasifica las entradas en una pasada. Si un bloque compilado cruza esa frontera, puede representarse con un descriptor compacto de bloque, clave y entradas, sin describir uno por uno sus nodos internos.

La preferencia inicial es emitir código directo. Un intérprete compacto reduciría el tamaño de la salida a cambio de despachar instrucciones durante la ejecución. Solo valdría la pena reconsiderarlo si el tamaño del JavaScript generado domina un costo que se pueda medir, como la descarga o el arranque.

### Ejemplo de montaje: `Row`

Esta emisión ilustrativa muestra la opción de creación nativa. No forma parte del runtime. El registro conserva el `<li>` para moverlo, retirarlo o escribir su clase, y el `Text` para cambiar la etiqueta. El `<span>` se usa al montar y no se conserva como referencia en el registro.

```js
function mountRow(parent, anchor, label, selected) {
  const root = document.createElement("li")
  const span = document.createElement("span")
  const text = document.createTextNode(label)
  span.appendChild(text)
  root.appendChild(span)
  if (selected) root.setAttribute("class", "selected")
  parent.insertBefore(root, anchor)
  return { root, text, label, selected }
}
```

El escritor de la etiqueta modifica `text.data`. El de selección aplica o retira el atributo `class` que controla el bloque. `label` y `selected` representan los valores aplicados para la ruta que compara candidatos. Si existe esa ruta, el escritor directo también mantiene el registro al aplicar un cambio.

| Operación | Trabajo del bloque ilustrado |
| --- | --- |
| Montar | 3 creaciones, 2 inserciones internas, 1 inserción al padre y 0 o 1 escritura de clase. La creación del `Text` ya recibe el valor inicial. |
| Actualizar la etiqueta o la selección | Por enlace, 1 comparación si el aviso solo lo identifica como candidato y 0 si ya demuestra el cambio efectivo. En total, 0 o 1 mutación por enlace. |
| Mover | 0 o 1 movimiento por raíz. Si el nodo ya está en su posición, se omite. |
| Retirar | 1 retiro y liberación del registro. El bloque no tiene recursos individuales que limpiar. |

Estos conteos se deducen del ejemplo y no predicen su tiempo. En particular, no resuelven si conviene clonar una plantilla en lugar de crear nodos, ni si conviene insertar nodos nuevos directamente o agruparlos en un `DocumentFragment`.

### Qué permite omitir cada ruta de actualización

1. **Destino vigente y cambio efectivo demostrado.** Usar el escritor directo. Una referencia al enlace evita buscar por clave. El motor puede omitir la comparación si consta que el valor efectivo difiere del aplicado.
2. **Conjunto completo de candidatos.** Evaluar, normalizar y comparar solo esos enlaces. Una invalidación puede producir el mismo valor efectivo. Si el control depende del estado vivo del navegador, comprobar ese estado cuando su contrato lo requiera.
3. **Solo estado final.** Reconciliar el ámbito mínimo. En una región de `n` entradas, el motor puede necesitar leer las `n` en el peor caso. Una referencia al mismo objeto mutable no prueba que sus valores sigan iguales.

Un aviso debe ser completo respecto de la última vista aplicada. Si perdió vigencia como descripción del cambio, el motor vuelve al estado final estable. Si apunta a un montaje retirado, lo descarta antes de evaluar expresiones, incluso si otra instancia ya reutilizó la clave. Véase [optimización interna del motor](CAPACIDADES.md#optimizacion-interna-del-motor) para los casos de orden, movimiento y limpieza.

## Mediciones de comprobaciones en Chrome

Se ejecutaron dos microbenchmarks con Playwright en Linux x86_64, Chrome **157.0.8103.50** y V8 **15.7.112.23**, identificado por CDP. `Text`, `Element` y `Descriptor` en las tablas son clases JavaScript de la prueba, no las clases del DOM. Las constantes son `TEXT = 1`, `ELEMENT = 2` y `BOTH = 3`.

Las cifras son **medianas de nanosegundos por iteración del bucle**. Incluyen la lectura del array y la acumulación del conteo. Los objetos estaban precargados, se calentaron los bucles, se aleatorizó el orden de los lotes y se verificaron los aciertos. No se midieron la creación de objetos, el DOM, el layout ni la pintura. Se transcriben las tablas publicadas en la conversación. No se conserva aquí un script de reproducción ni una salida cruda íntegra.

### Sin guardias

Cada conjunto contenía 2,048 objetos. Se midieron 3 pasadas de 21 lotes por celda, 63 en total, con 1,048,576 evaluaciones por lote. La corrida sumó 2,520 lotes. Se excluyó una exploración que recreaba constructores entre pasadas y mostró tiempos más variables para `instanceof`. No se estableció la causa de esa variación.

| Predicado | Coincide | No coincide | Mezcla 50/50 |
| --- | ---: | ---: | ---: |
| `o.kind === TEXT` | 0.86 | 0.76 | 0.86 |
| `o.kind === ELEMENT` | 0.86 | 0.86 | 0.86 |
| `o.tag === "text"` | 1.05 | 1.05 | 1.05 |
| `o.tag === "element"` | 1.14 | 1.05 | 1.05 |
| `o instanceof Text` | 2.00 | 3.62 | 2.86 |
| `o instanceof Element` | 2.19 | 3.62 | 2.86 |
| `(o.kind & TEXT) !== 0` | 0.86 | 0.86 | 0.86 |
| `(o.kind & ELEMENT) !== 0` | 0.86 | 0.76 | 0.86 |

| Predicado | Ambos | Falta Text | Falta Element | Mezcla 50/50 |
| --- | ---: | ---: | ---: | ---: |
| `o.kind === BOTH` | 0.86 | 0.86 | 0.86 | 0.86 |
| `(o.kind & BOTH) === BOTH` | 0.95 | 0.95 | 0.95 | 0.95 |
| `o.tag === "text" && o.isElement === true` | 1.24 | 0.95 | 1.14 | 1.14 |
| `o instanceof Text && o.isElement === true` | 2.57 | 3.72 | 2.57 | 2.86 |

### Con guardias

Se midieron 3 pasadas de 13 lotes por celda, 39 en total. La corrida tuvo 177 celdas y 6,903 lotes del mismo tamaño. En esta corrida, `Text` y `Element` heredan de `Descriptor`, a diferencia de las clases simples de la corrida anterior. El control directo `kind === TEXT` con una instancia de `Descriptor` dio **0.86 ns** en mezcla, lo mismo que con un objeto literal.

La guardia `typeof` de las tablas es `x !== null && typeof x === "object"`. Sin excluir `null`, la evaluación de `.kind` lanzó `TypeError`. Cada celda contiene **coincide / no coincide / mezcla 50/50 de objetos**. Para pruebas dobles, el orden es **coincide / falta Text / falta Element / mezcla 50/50**.

| Predicado después de la guardia | `typeof` y exclusión de `null` | `instanceof Descriptor` |
| --- | ---: | ---: |
| `kind === TEXT` | 2.00 / 2.00 / 2.00 | 2.19 / 2.19 / 2.19 |
| `kind === ELEMENT` | 2.00 / 2.00 / 2.00 | 2.19 / 2.19 / 2.19 |
| `tag === "text"` | 2.29 / 2.29 / 2.29 | 2.48 / 2.48 / 2.48 |
| `tag === "element"` | 2.29 / 2.19 / 2.29 | 2.38 / 2.38 / 2.38 |
| `(kind & TEXT) !== 0` | 2.00 / 2.00 / 2.00 | 2.19 / 2.19 / 2.19 |
| `(kind & ELEMENT) !== 0` | 2.10 / 2.00 / 2.10 | 2.19 / 2.19 / 2.19 |
| `kind === BOTH` | 2.00 / 2.00 / 2.00 / 2.00 | 2.19 / 2.19 / 2.19 / 2.19 |
| `(kind & BOTH) === BOTH` | 2.10 / 2.10 / 2.00 / 2.00 | 2.29 / 2.19 / 2.19 / 2.19 |
| `tag === "text" && isElement === true` | 2.38 / 2.10 / 2.29 / 2.29 | 2.67 / 2.29 / 2.67 / 2.67 |

| Predicado | Sin comprobación extra | Con `typeof` y exclusión de `null` | Con `instanceof Descriptor` |
| --- | ---: | ---: | ---: |
| `x instanceof Text` | 1.72 / 4.39 / 3.15 | 2.67 / 5.34 / 4.01 | 3.34 / 6.10 / 4.67 |
| `x instanceof Element` | 1.72 / 4.48 / 3.24 | 2.77 / 5.34 / 4.01 | 3.34 / 6.10 / 4.67 |
| `x instanceof Text && x.isElement === true` | 2.19 / 4.67 / 2.29 / 2.86 | 3.53 / 5.44 / 3.53 / 3.91 | 3.72 / 5.72 / 3.72 / 4.29 |

En otra mezcla de la corrida con guardias, el 50 % de las entradas coincidía, el 25 % eran objetos no coincidentes y el 25 % eran valores no objeto (`null`, `undefined`, texto, número y booleano).

| Predicado | Mediana (ns por iteración) |
| --- | ---: |
| `x !== null && typeof x === "object" && x.kind === TEXT` | 1.81 |
| `x instanceof Descriptor && x.kind === TEXT` | 2.10 |
| `x instanceof Text` | 2.29 |

### Qué decisión respaldan las mediciones

- En la mezcla simple sin guardias, `kind === TEXT` y `(kind & TEXT) !== 0` empataron en **0.86 ns**. `tag === "text"` dio **1.05 ns**, una diferencia de **0.19 ns por iteración**. Esa diferencia no establece una ventaja de render ni se puede extrapolar a otros motores.
- Las guardias tienen contratos distintos. Un literal `{ kind: TEXT }` pasó la comprobación estructural y falló la nominal. En la jerarquía probada, comprobar la clase base antes de `instanceof Text` es redundante. Conviene validar en la frontera según el contrato que corresponda, antes de que el respaldo interno despache por tipo.
- Para tipos mutuamente excluyentes, la propuesta usa `kind === constante` por su semántica. Para propiedades combinables, `&` permite comprobar pertenencia. `kind === BOTH` exige exactamente esos bits y `(kind & BOTH) === BOTH` admite otros bits. Ningún resultado justifica sustituir una semántica por la otra.
- Una máscara de invalidaciones puede valer la pena si agrupar y luego consumir los cambios ahorra trabajo neto. Cada bit indica un candidato, no un cambio efectivo. Las capacidades conocidas al compilar pueden eliminarse del despacho en vez de convertirse en flags. Un bitset temporal tiene sentido si ya hay índices densos: 10,000 marcas requieren **1,252 bytes de datos** en un `Uint32Array` empaquetado frente a **10,000** en un `Uint8Array`. El cálculo no incluye el costo del objeto ni afirma una mejora de velocidad. Los operadores bitwise sobre `Number` usan 32 bits: `1 << 32` repite el bit 0 y el bit 31 puede dar un valor negativo, por lo que la prueba de pertenencia es `!== 0`. No se truncan las claves de la vista para obtener esos índices.

La primera apuesta del motor es **evitar la comprobación cuando la forma ya se conoce**. Cuando exista una implementación, conviene validar primero el mismo DOM, la misma identidad y los mismos efectos en la ruta compilada y en la genérica. Después se podrán comparar las alternativas de montaje y medir arranque, JavaScript, asignaciones, memoria pico y tiempo hasta pintura con una carga representativa. Una reducción del conteo de operaciones que no mejora el rendimiento de la vista de forma reproducible no justifica añadir complejidad.

## Fuentes

- Locales: [diseño inicial de KumoDOM](README.md), [inventario de capacidades](CAPACIDADES.md) y [contrato síncrono v3](../../../tmp/x-robot/kumodom-v3-indice.md). Las cifras provienen de los dos microbenchmarks reportados en la conversación de diseño.
- Oficiales: [Solid, Overview](https://docs.solidjs.com/) y [Svelte, Overview](https://svelte.dev/docs/svelte/overview).
- Herramientas: [esbuild, `onLoad`](https://esbuild.github.io/plugins/#on-load) y [límites de la API](https://esbuild.github.io/plugins/#plugin-api-limitations), [Oxc Parser](https://raw.githubusercontent.com/oxc-project/oxc/main/napi/parser/README.md), [Bun, plugins de compilación](https://bun.com/docs/bundler/plugins) y [`Bun.Transpiler`](https://bun.com/docs/runtime/transpiler).
