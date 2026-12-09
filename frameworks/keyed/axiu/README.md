# Axiu

Axiu es un framework JSX/TSX **keyed** de uso general. Su núcleo actual se ejecuta en el DOM. SSR e hidratación forman parte de la [siguiente etapa](CAPACIDADES.md#siguiente-etapa-del-nucleo) hacia un framework isomórfico. En [js-framework-benchmark](../../../README.md), Axiu busca reducir el trabajo de renderizado sin cambiar el DOM, la identidad de los nodos ni el comportamiento exigido por la prueba.

**Estado actual:** el runtime monta vistas TSX, reconcilia por clave y delega los eventos al destino de `mount`. El build genera `dist/main.js`. Las comprobaciones de identidad y CSP que se citan abajo corresponden a un build anterior. El [estado y rendimiento](ESTADO-Y-RENDIMIENTO.md) reúne las mediciones frente a VanillaJS e Inferno, el diagnóstico y los pasos siguientes. La ejecución completa de `rebuild-ci` y la meta de superar a Inferno siguen abiertas.

La [vista acordada para el benchmark](COMPILACION-Y-VISTA.md#vista-del-benchmark) lee el Store directamente. Axiu mantiene una sola raíz activa. `mount("body", App)` y `mount(document.body, App)` montan sobre el mismo destino y devuelven `void`. Axiu actualiza la vista al terminar el despacho síncrono de un evento delegado. Para cambios externos, la aplicación importa `update` y llama `update()`. Para cambiar de raíz, llama primero `unmount()`.

El [build de producción](COMPILACION-Y-VISTA.md#herramientas-de-compilacion) usa esbuild con `oxc-parser` para analizar el TSX antes de transpilarlo. `Bun.build` y `Bun.Transpiler` son opciones si más adelante se necesita otro entorno de build. El flujo vigente usa npm y no requiere Bun.

El [inventario de alcance y API](CAPACIDADES.md#alcance-y-api) reúne las funciones de montaje y actualización, las herramientas de JSX y las capacidades previstas del motor.

## Objetivo y criterio de entrega

El alcance actual incluye el motor keyed, las actualizaciones tras eventos delegados, el pase TSX con esbuild y `oxc-parser`, y la vista completa del benchmark. Primero se comprueba que la ruta compilada y la genérica conserven comportamiento, DOM e identidad. Después se comprueba la conformidad keyed y se compara la media geométrica ponderada de CPU con `keyed/vanillajs` e `keyed/inferno`. La meta es superar a Inferno bajo las mismas condiciones de medición.

**Detenerse antes de completar y verificar ese objetivo equivale a no cumplirlo.** El primer montaje funcional es un hito, no la entrega. Si queda un bloqueo real o la medición no cumple la meta, el objetivo sigue abierto. El [AGENTS.md de la raíz](../../../AGENTS.md) reúne las decisiones vigentes, los límites y las comprobaciones de cierre.

## Qué debe conservar el framework

- Cada fila usa su identificador como clave, nunca su posición. Los identificadores comienzan en `1` al cargar la página y siguen aumentando. Al reordenar se mueven los mismos `<tr>`. Al eliminar se retira el nodo correspondiente. Al reemplazar las filas por claves nuevas se crean nodos nuevos.
- La aplicación conserva la estructura, los IDs, las clases y los atributos `aria-hidden` de la referencia. Usa `/css/currentStyle.css` y conserva la precarga del icono de eliminación indicada en las [reglas de contribución](../../../README.md#44-submitting-your-implementation).
- La aplicación declara la vista y cambia el estado. Las mutaciones del DOM ocurren en el motor mediante mecanismos reutilizables, sin rutas que detecten el runner o dependan de los tamaños de la prueba. La selección se guarda como un solo ID para toda la tabla.
- La aplicación evita la manipulación manual del DOM, la delegación explícita de eventos y `requestAnimationFrame` para acciones concretas. Axiu [delega los eventos al destino del montaje](CAPACIDADES.md#eventos-delegados) como parte de su funcionamiento normal.

## Motor y límites de la especialización

El pase de Axiu genera código de montaje y escritores para bloques nativos de forma fija dentro de `ax-for`. El compilador toma la clave y los enlaces de las expresiones del JSX, sin exigir campos concretos ni claves consecutivas. Las formas abiertas usan el runtime JSX genérico. El motor reconcilia por clave y valor, incluso si la aplicación modifica los datos en sitio. La selección certificada y el registro de escrituras certificadas se retiraron. El [documento del motor](VIABILIDAD-DEL-MOTOR.md#implementacion-actual) distingue las rutas vigentes de sus antecedentes.

Para las listas mutables de forma fija, el compilador recoge las claves y los enlaces en un búfer plano que reutiliza la región. Si las claves y la forma coinciden por posición, cada fila usa su registro montado sin reconstruir el índice. Si cambia la estructura, el reconciliador consume el mismo búfer y valida las claves antes de tocar las filas. Los escritores comparan los escalares con lo aplicado. Los enlaces mutables se siguen revisando, aunque los [callbacks con capturas conservables](#callbacks-delegados-compartidos) ya no se recrean por fila.

Un bloque compilado admite hijos dinámicos que producen texto o JSX. Si una directiva sustituye el renderizador de `ax-for` y la lista pasa al runtime genérico, Axiu conserva el nodo de cada fila que mantiene su clave, tipo y ámbito de hermanos.

### Identidad y movimiento

`key` es metadato del JSX. La misma clave y el mismo tipo dentro del mismo ámbito de hermanos conservan la instancia mientras siga declarada. Cambiar la clave o el tipo remonta la instancia. Quitarla de la vista la desmonta. La clave es local al ámbito y no se escribe como atributo en el DOM.

Ejemplo de identidad. `store.rows()` es ilustrativo, no un método del Store del benchmark.

```tsx
<Editor key={document.id} document={document} />

<tbody id="tbody">
  {store.rows().map(row => <Row key={row.id} row={row} />)}
</tbody>
```

Al montar el padre que recibe los movimientos, el motor elegiría el método una sola vez. Para reordenar las filas, ese padre es el `<tbody>`, aunque la raíz de la aplicación sea otro elemento.

```js
const moveCommand = typeof parent.moveBefore === "function"
  ? "moveBefore"
  : "insertBefore"

// Solo para recolocar un hijo existente de parent.
// anchor es otro hijo del mismo padre o null.
if (node.nextSibling !== anchor) {
  parent[moveCommand](node, anchor)
}
```

Los nodos nuevos se insertan por separado. [`moveBefore()`](https://developer.mozilla.org/en-US/docs/Web/API/Element/moveBefore) permite reordenar hijos conectados sin pasar por una desconexión y conserva el foco. `insertBefore()` sigue reutilizando el mismo nodo, aunque no ofrece la misma garantía de foco al moverlo. En View Transitions, [`view-transition-name`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/view-transition-name) identifica las capturas para el navegador. Se declara aparte de `key`.

### Actualizaciones

**Conservar el cambio cuando ya se conoce.** `key` indica qué instancia conservar. Con un array completo sin detalles del cambio, el motor reconcilia por clave. Comparar dos listas planas de `n` filas sin información adicional cuesta al menos `Ω(n)` en el peor caso, incluso si solo cambió una etiqueta. La tabla siguiente expresa cotas de diseño para cambios conocidos, no resultados ni promesas para los cambios opacos del Store del benchmark.

| Operación | Trabajo objetivo del motor |
| --- | --- |
| Crear o anexar `k` filas | Materializar `Θ(k)` nodos con una plantilla de tamaño fijo. Al anexar, conservar las filas existentes sin volver a renderizarlas. |
| Actualizar `k` etiquetas conocidas | Aplicar `Θ(k)` escrituras de texto con referencias directas, contando cada escritura como una operación. |
| Cambiar solo la selección | Actualizar como máximo dos filas: la anterior y la nueva. |
| Intercambiar o eliminar filas conocidas | Efectuar un número constante de mutaciones del DOM, sin recrear filas retenidas. Mantener el orden en el estado tiene su propio costo: `splice` puede desplazar hasta `O(n)` entradas en un array. |

En un reordenamiento arbitrario de las mismas `n` claves, si cada movimiento recoloca un solo nodo, el mínimo de movimientos es `n - L`. `L` es la longitud de la subsecuencia creciente más larga de las posiciones antiguas, leídas en el nuevo orden. Las filas que se quedan deben conservar su orden relativo, y podemos mover las demás alrededor de esa subsecuencia. Calcularla cuesta `O(n log n)` con el algoritmo habitual. La usaríamos solo si reducir movimientos compensa ese costo. Un intercambio conocido puede tomar la ruta directa.

## Construcción y verificación

Con Node.js 22.18 o posterior, desde la raíz del repositorio:

```sh
npm --prefix frameworks/keyed/axiu ci
npm --prefix frameworks/keyed/axiu run typecheck
npm --prefix frameworks/keyed/axiu run build-prod
systemd-run --user --wait --pipe --same-dir \
  -p MemoryMax=1000000000 -p MemorySwapMax=0 -p OOMPolicy=kill -- \
  /usr/bin/env PATH="$PATH" TMPDIR="$PWD/tmp" CHROME_DUMP_BINARY=/usr/bin/google-chrome \
  node --test frameworks/keyed/axiu/tests/browser-contract.test.mjs
```

El modo `CHROME_DUMP_BINARY` ejecuta Chrome headless con un perfil temporal y deja que termine tras capturar el DOM. Los casos de paneles comparan el mismo TSX con y sin el pase de Axiu. El caso del benchmark carga el bundle de producción y comprueba sus acciones, la identidad de las filas retenidas, la selección y los `aria-hidden` requeridos. La prueba con `MutationObserver` verifica escrituras del DOM.

Si dos propiedades JSX de un mismo elemento escriben el mismo atributo HTML, el compilador deja el bloque en la ruta genérica para conservar el orden de escritura. La regresión cubre `class` y `className`, variantes de mayúsculas y la combinación de una clase dinámica con otra estática.

La [prueba diferencial](tests/browser-contract.test.mjs) ejecuta los mismos clics en VanillaJS y en el bundle de Axiu. Actualizar etiquetas o anexar conserva el resaltado visible, incluso tras intercambiar filas. Al eliminar otra fila, se quita ese resaltado, a menos que se haya seleccionado una fila de nuevo después de la actualización o del anexo. Eliminar la fila seleccionada siempre quita el resaltado.

En una corrida histórica de KumoDOM en Linux, con Node.js `24.18.0` y Chrome `157.0.8103.50`, el build, el typecheck y `node --check dist/main.js` terminaron con código `0`. Pasaron **12 de 12** casos de navegador. La [unidad que ejecutó build, tipos y pruebas](../../../tmp/kumodom-shared-handlers-pkMfSB/browser-contract.log) registró un pico de 396.2 MiB sin swap. El SHA-256 de `dist/main.js` verificado es `125d0515fb0b1e45b1d70a1d2c14275a654f38b2498a0c97ac32b8d7c731facc`.

### Perfil histórico de la selección certificada

La selección certificada y su perfil CDP se retiraron. Estos conteos corresponden al build anterior del fixture, no al runtime vigente:

| Operación | Visitas a filas | Claves consultadas en la región de 10,000 paneles | Claves consultadas en la región resumen |
| --- | ---: | --- | --- |
| Montaje | 10,002 | Ninguna | Ninguna |
| Selección ausente a `2` | 0 | `0`, `2` | `0`, `2` |
| Selección de `2` a `9999` | 0 | `2`, `9999` | `2`, `9999` |
| Repetición de `9999` | 0 | Ninguna | Ninguna |
| Respaldo tras instalar un getter | 10,002 | Ninguna | Ninguna |

En ese build, el límite se aplicaba por región. Los dos ámbitos compartían la fuente y la propiedad de selección, y cada ámbito consultaba su propio índice. El perfil contó operaciones y no midió rendimiento comparativo de CPU.

Primero se comprueba el comportamiento y la identidad de los nodos. Cuando la implementación esté completa, desde la raíz del repositorio:

```sh
npm run rebuild-ci keyed/axiu
```

La comprobación `keyed`, CSP y la medición se ejecutan por separado. Para cada caso, inicia el servidor en loopback dentro del mismo cgroup que el comando correspondiente y conserva el sandbox. El ejemplo de medición selecciona un solo framework y una sola operación:

```sh
npm --prefix webdriver-ts run isKeyed -- --headless true \
  --chromeBinary /usr/bin/google-chrome keyed/axiu
npm --prefix webdriver-ts run checkCSP -- --headless true \
  --chromeBinary /usr/bin/google-chrome keyed/axiu
HOST=127.0.0.1 npm run bench -- --runner puppeteer --headless true \
  --chromeBinary /usr/bin/google-chrome --framework keyed/axiu --benchmark 01_
```

Con el servidor real del benchmark en loopback y Chrome `157.0.8103.50`, [`isKeyed`](../../../tmp/kumodom-shared-handlers-pkMfSB/isKeyed.log) clasificó a KumoDOM como keyed en reemplazo, eliminación e intercambio. [`checkCSP`](../../../tmp/kumodom-shared-handlers-pkMfSB/checkCSP.log) terminó con código `0` y registró `[]` violaciones. El wrapper `rebuild-ci` sigue pendiente. La ejecución anterior llegó a `40_sizes`, donde Chrome rechazó la configuración del sandbox SUID.

### Rendimiento y límite de memoria

El [límite local vigente](../../../AGENTS.md#verificación-para-cerrar) es **1 GB decimal por caso, sin swap**. Ejecuta un caso a la vez en un cgroup de systemd con `MemoryMax=1000000000` y `MemorySwapMax=0`. El cgroup debe contener el servidor, el runner y Chrome con sus hijos. Mantén el servidor en loopback y Chrome con sandbox. Comprueba `memory.max`, `memory.swap.max`, `memory.peak`, `memory.swap.peak` y `memory.events`. Si el caso agota el cupo, registra el fallo sin relanzarlo por encima del límite.

La [última campaña completa](ESTADO-Y-RENDIMIENTO.md#última-campaña-completa-con-renderizado) cubre las nueve cargas con renderizado y corresponde al bundle previo. Esta sección conserva las líneas base y los diagnósticos históricos.

La [primera línea base local](../../../tmp/kumodom-verificacion-03-zhCO0c/summary.json) del runner oficial dio una media geométrica ponderada de CPU de **1.2962× para KumoDOM**, **1.0807× para Inferno 8.2.2** y **1.0000× para VanillaJS**. Corresponde al bundle anterior.

La medición parcial previa al vaciado colectivo usó el runner Playwright intacto, Chrome headless `157.0.8103.50`, Node.js `24.18.0` y un caso por unidad. El límite se aplicó al cgroup del servidor, el runner, Chrome y sus descendientes con `MemoryMax=500000000` y `MemorySwapMax=0`. En `04_select1k`, cada framework aportó 25 muestras. Las medianas de duración total, incluido el renderizado, fueron **20.8 ms** para [KumoDOM](../../../tmp/kumodom-final-BdFe6s/benchmarkRunner.log), **15.6 ms** para [Inferno](../../../tmp/kumodom-limit-twCTfN/04-inferno.log) y **15.2 ms** para [VanillaJS](../../../tmp/kumodom-limit-twCTfN/04-vanillajs.log). La línea base anterior de KumoDOM fue 43.9 ms en este caso.

En [`07_create10k`](../../../tmp/kumodom-final-BdFe6s/07-kumodom.log), el cgroup agotó el límite antes de producir la primera muestra. El runner terminó con `oom-kill` y sin swap. Esa operación quedó sin resultado y la comparación parcial no permite recalcular la media ponderada ni cerrar la meta.

#### Diagnóstico de la creación de 10,000 filas

En el mismo entorno y con el límite histórico de 500 MB, el runner intacto agotó la memoria antes de la primera muestra tanto con [VanillaJS](../../../tmp/kumodom-memory-BeZaIR/official-vanillajs.log) como con [KumoDOM](../../../tmp/kumodom-memory-BeZaIR/official-kumodom.log). El [diagnóstico separado](../../../tmp/kumodom-creation-diagnostic.mjs) también reprodujo el fallo con la tabla visible [sin grabar una traza en VanillaJS](../../../tmp/kumodom-memory-BeZaIR/plain-vanillajs.log) ni [en KumoDOM](../../../tmp/kumodom-memory-BeZaIR/plain-kumodom.log).

Para separar la creación de los nodos del layout, el diagnóstico ocultó la tabla, ejecutó el mismo botón y verificó las 10,000 filas. Después mostró esa misma tabla y forzó un cálculo de layout. Es una intervención diagnóstica, no una variante del benchmark. La tabla muestra lecturas de `memory.current` de todo el cgroup, en MB decimales, en los puntos indicados:

| Framework | DOM creado, tabla oculta | Después de mostrar y calcular layout | Diferencia observada |
| --- | ---: | ---: | ---: |
| [VanillaJS](../../../tmp/kumodom-memory-BeZaIR/hidden-vanillajs.log) | 336.2 MB | 498.9 MB | +162.7 MB |
| [KumoDOM](../../../tmp/kumodom-memory-BeZaIR/hidden-kumodom.log) | 350.7 MB | 499.0 MB | +148.3 MB |

Con la tabla aún oculta, CDP informó 3.36 MB de heap JS usado en VanillaJS y 7.29 MB en KumoDOM. La diferencia es medible, pero el salto dominante en esta prueba ocurrió al mostrar la tabla y se concentró en los procesos de renderizado de Chrome. El diagnóstico no separa el costo de cada subsistema de Blink ni mide cuánto habría crecido la memoria sin el límite. Como la referencia también agotó el cupo, no se cambió el motor ni la tabla para conseguir que el runner pasara. Una campaña posterior completó las nueve cargas con el límite autorizado de 2 GB.

#### Línea base rápida sin layout

Para evaluar cambios nuevos, usa el [diagnóstico reutilizable de ejecución síncrona](bench-sync/README.md). Acepta dos builds y documenta tanto las seis acciones de inventario como las nueve operaciones de CPU de la tabla. Conserva sus resultados separados del runner oficial.

El [script de diagnóstico](../../../tmp/kumodom-no-layout.mjs) carga los bundles existentes y oculta la tabla solo en el navegador de medición. Cronometra los clics programáticos desde el inicio del despacho hasta que regresa, con JavaScript y mutaciones síncronas del DOM incluidos. Cada muestra comprueba el efecto en el DOM y un delta de cero en `LayoutCount` de CDP. Mide tiempo transcurrido, no CPU oficial ni tiempo hasta pintar.

| Operación | VanillaJS | Inferno 8.2.2 | KumoDOM |
| --- | ---: | ---: | ---: |
| Crear 10,000 filas desde vacío | 48.22 | 81.42 | 99.19 |
| Actualizar cada décima de 1,000 filas | 0.050 | 0.227 | 0.363 |
| Cambiar la selección entre dos filas de 1,000 | 0.024 | 0.085 | 0.227 |
| Intercambiar dos filas de 1,000 | 0.009 | 0.229 | 0.587 |
| Vaciar 1,000 filas | 0.425 | 0.585 | 1.310 |

Medianas en ms por acción, con 3 iteraciones de calentamiento y 11 muestras por caso. Cada muestra de actualización, selección e intercambio agrupa 16, 64 y 15 acciones, respectivamente. Se prepara la lista y se fuerza GC antes de la muestra, fuera del intervalo cronometrado. Los 15 casos terminaron secuencialmente con el límite conjunto de 500 MB. El pico máximo informado por el cgroup fue 317.6 MB. Entorno: Node.js `24.18.0`, Chrome headless `157.0.8103.50`. [Muestras crudas](../../../tmp/kumodom-no-layout-KL7bKo/).

Comando histórico para reproducir ese caso con los mismos 500 MB, desde `server/` con las dependencias instaladas:

```sh
chrome_tmp=$(mktemp -d /tmp/opencode/kd-XXXXXX)
systemd-run --user --wait --pipe --same-dir \
  -p MemoryMax=500000000 -p MemorySwapMax=0 -p OOMPolicy=kill -p RuntimeMaxSec=30 -- \
  /usr/bin/env PATH="$PATH" LANG=en_US.UTF-8 TMPDIR="$chrome_tmp" \
  node --import ./node_modules/tsx/dist/loader.mjs ../tmp/kumodom-no-layout.mjs kumodom create
```

#### Vaciado colectivo

En una lista compilada con control exclusivo del contenedor y sin subárboles que desmontar, el motor da de baja los callbacks por tipo de evento, descarta el índice keyed y escribe `parent.textContent = ""`. Así evita revisar y desregistrar fila por fila en JavaScript. El navegador sigue retirando los nodos. La ruta general conserva hijos ajenos y desmonta los subárboles que necesitan limpieza.

Con el mismo diagnóstico sin layout y 11 muestras por caso, la mediana de [vaciar 1,000 filas](../../../tmp/kumodom-bulk-clear-qVAlqp/clear-kumodom.log) bajó de **1.310 a 0.765 ms** (42 %). Como control del costo en otras rutas, [crear 10,000 filas](../../../tmp/kumodom-bulk-clear-qVAlqp/create-kumodom.log) pasó de 99.19 a 99.84 ms y [seleccionar](../../../tmp/kumodom-bulk-clear-qVAlqp/select-kumodom.log) de 0.227 a 0.261 ms. Estas cifras preliminares no sustituyen la medición oficial ni atribuyen cada diferencia a una sola función.

#### Callbacks delegados compartidos

En un bloque de forma fija, el compilador puede compartir un callback como `() => store.select(row.id)` cuando demuestra que puede mover la función al ámbito de módulo sin cambiar sus capturas. Registra la función al montar cada enlace y usa la referencia de fila aplicada en el registro keyed. Sustituir el objeto con la misma clave conserva el nodo y actualiza el contexto. `store.select` y `row.id` se leen al despachar. Los cierres con capturas locales o expresiones que podrían reasignar el parámetro conservan el camino ordinario.

El [conteo del bundle de producción](../../../tmp/kumodom-shared-handlers-pkMfSB/handler-count.log) observó dos funciones compartidas para los 2,000 enlaces de 1,000 filas y **cero escrituras al registro delegado de las celdas al seleccionar**. La prueba diferencial cubre sustitución con la misma clave, lecturas tardías, una actualización antes del despacho al ancestro y el retiro individual y colectivo de callbacks.

Con el mismo diagnóstico sin layout, tres calentamientos y 11 muestras por caso, se obtuvieron estas medianas en ms por acción:

| Operación | Antes de compartir | Después |
| --- | ---: | ---: |
| [Cambiar la selección entre dos filas de 1,000](../../../tmp/kumodom-shared-handlers-pkMfSB/select-kumodom.log) | 0.261 | **0.092** |
| [Crear 10,000 filas](../../../tmp/kumodom-shared-handlers-pkMfSB/create-kumodom.log) | 99.84 | 99.80 |
| [Vaciar 1,000 filas](../../../tmp/kumodom-shared-handlers-pkMfSB/clear-kumodom.log) | 0.765 | 0.830 |

La mediana de selección bajó un 65 %. El diagnóstico verificó un delta de cero en `LayoutCount` y un pico conjunto de 313.5 MB sin swap. La selección todavía revisa las claves y los enlaces de la lista mutable. La cifra mide clic, JavaScript y DOM síncrono. La media oficial sigue pendiente por el límite de memoria en `07_create10k`.

#### Retirar una fila sin reconstruir el índice

Mientras recoge las claves y los enlaces de un bloque de forma fija, el motor comprueba si el nuevo orden coincide exactamente con el anterior salvo por una fila. Cuando se cumple esa condición en una lista de la que el motor tiene control exclusivo y que no requiere desmontar subárboles, aplica los enlaces de las supervivientes, retira la instancia y sus callbacks, borra una sola clave del `Map` vigente y actualiza las posiciones desplazadas. Los cambios adicionales de estructura conservan la reconciliación general. La inspección sigue siendo lineal y conserva las ediciones pendientes en sitio.

En el [diagnóstico de eliminación](../../../tmp/kumodom-single-remove-i2wgjZ/remove-kumodom.log), la mediana sin layout bajó de **0.725 a 0.575 ms por acción** (21 %), con 11 muestras por caso. Los controles de [selección](../../../tmp/kumodom-single-remove-i2wgjZ/select-kumodom.log) e [intercambio](../../../tmp/kumodom-single-remove-i2wgjZ/swap-kumodom.log) dieron 0.088 y 0.396 ms. La [matriz anterior](../../../tmp/kumodom-no-layout-matrix-4qJtnf/) conserva las referencias y las muestras de partida. Este diagnóstico no sustituye el benchmark oficial.

En ese bundle de KumoDOM pasaron [build, tipos, sintaxis y los ocho casos de navegador afectados](../../../tmp/kumodom-single-remove-i2wgjZ/contract-after.log), además de [`isKeyed`](../../../tmp/kumodom-single-remove-i2wgjZ/isKeyed.log) y [`checkCSP`](../../../tmp/kumodom-single-remove-i2wgjZ/checkCSP.log), bajo el límite de 500 MB sin swap.
