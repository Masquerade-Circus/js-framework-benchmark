# KumoDOM: estado y rendimiento

**Versión declarada: `0.0.1`.** El [respaldo de referencia](../../../backups/kumodom-0.0.1.md) conserva el bundle anterior a esta ronda. En las campañas históricas, el runner identificó ese bundle como `kumodom-v1.1.1-keyed`.

**Corte: 1 de diciembre de 2026.** El bundle activo reserva por bloque el espacio exacto para los valores aplicados. Reduce el heap JavaScript retenido al montar 10,000 filas en el diagnóstico sin layout. La última campaña completa corresponde al bundle previo y dejó a KumoDOM **0.30 % por delante de Inferno**. Otra campaña con ese mismo bundle lo dejó **0.13 % por detrás**. La meta de superar a Inferno de forma reproducible sigue abierta.

## Qué está implementado

- KumoDOM monta vistas JSX/TSX con `mount(destino, App)`, delega eventos al destino y actualiza al terminar el despacho síncrono. Para cambios externos, la aplicación llama a `app.update()`. El Store sigue siendo un objeto ordinario y mutable.
- `k-for` conserva identidad por clave, tipo y ámbito mientras el nodo siga montado. El motor mantiene un índice keyed, registros estables y un búfer plano de enlaces. En reordenamientos generales usa una subsecuencia creciente de longitud máxima (LIS) para minimizar movimientos de nodos retenidos. El vaciado colectivo y la omisión de una fila tienen rutas propias con guardas.
- El [compilador](build.mts) emite escritores y localizadores de bloques fijos. Usa `nextElementSibling` entre referencias consecutivas y omite ramas estáticas innecesarias. En plantillas clonables prepara los textos dinámicos y puede preparar una clase inicial cuando conserva el orden de los atributos. Conserva el respaldo JSX y los callbacks delegados.
- El bundle anterior `19565008222b3dd1139b2593db5960f8a5322e967e9d6e53741782b295759e4f` pasó el build, `tsc --noEmit`, la comprobación de sintaxis, [14 pruebas de contrato en Chrome](../../../tmp/kumodom-trabajo/contrato-integrado.log), [`isKeyed` y CSP](../../../tmp/kumodom-trabajo/runner-contrato.log). Falta completar `npm run rebuild-ci keyed/kumodom`. El [intento histórico](../../../tmp/kumodom-verificacion-03-zhCO0c/ci-final.log#L733) falló al arrancar Chrome en `40_sizes` por el sandbox SUID. El [intento individual de `07`](../../../tmp/kumodom-trabajo/07-integrado.log) agotó el cgroup de 500 MB sin swap y no dejó resultado oficial.

### Escrituras certificadas

El compilador normal habilita [la optimización](COMPILACION-Y-VISTA.md#escrituras-certificadas-sobre-una-colección-privada) sin flag para colecciones privadas elegibles. Pasaron el build, el chequeo de tipos y sintaxis y cuatro casos de contrato en Chrome: escrituras acumuladas con dos montajes, respaldo ante escape del descriptor, ediciones pendientes y las acciones de la tabla. El bundle de inventario contiene las marcas generadas. El de la tabla no contiene marcas y `store.data` conserva su reconciliación, aunque el bundle cambia al incorporar soporte en el runtime.

En el [diagnóstico síncrono integrado](../../../tmp/kumodom-integrated-inventory-pairs/RESULTADOS.md), la secuencia de inventario bajó **63.3 %** y el WGM de sus cuatro acciones de publicación fue **0.2538×**. El arranque quedó en **1.0580×** y requiere seguimiento si ese costo importa. La tabla quedó en **0.9985×**, con señales opuestas según el orden. Estas pruebas terminan al retornar cada acción, sin esperar al cuadro. El WGM oficial y la comparación con Inferno siguen abiertos.

### Reserva exacta de valores aplicados

El motor reserva un arreglo de tamaño `shape.writers.length` por bloque compilado. El número de enlaces ya se conoce al montar. Se conservan sus posiciones, su orden de aplicación y el contexto de los callbacks. En `07`, la [medición pareada](../../../tmp/kumodom-trabajo/mem-valores-ab.json) del heap JS retenido tras GC bajó de 5,134,852 a 4,653,776 bytes: **481,076 bytes menos (9.37 %)**. Bajó en los 16 pares, en ambos órdenes. El [control base contra base](../../../tmp/kumodom-trabajo/mem-aa-ab.json) tuvo delta mediano de 0 bytes. La tabla estuvo oculta para aislar el costo de montaje. La reducción del heap no demuestra una mejora de CPU total ni un WGM nuevo.

Se descartaron el [atajo de prefijo al anexar](../../../tmp/kumodom-trabajo/prefijo-ab.json), que no aceleró `08` y penalizó el control `03`, y la [escritura abreviada para texto de clones nuevos](../../../tmp/kumodom-trabajo/texto-ab.json), que no aceleró `07` de forma consistente.

## Última campaña completa con renderizado

Medianas de duración total en milisegundos, incluido el renderizado. Menos es mejor.

| Operación | VanillaJS | Inferno 8.2.2 | KumoDOM |
|---|---:|---:|---:|
| `01` Crear 1,000 filas | 75.1 | 83.4 | 81.8 |
| `02` Reemplazar 1,000 filas | 84.8 | 91.6 | 91.9 |
| `03` Actualizar cada décima fila | 69.7 | 78.1 | 80.2 |
| `04` Seleccionar una fila | 15.8 | 17.3 | 19.3 |
| `05` Intercambiar dos filas | 82.3 | 88.8 | 86.7 |
| `06` Eliminar una fila | 60.4 | 66.5 | 63.4 |
| `07` Crear 10,000 filas | 784.1 | 860.2 | 840.8 |
| `08` Agregar 1,000 filas a otras 1,000 | 92.8 | 98.0 | 98.2 |
| `09` Vaciar 1,000 filas | 41.3 | 42.4 | 42.6 |
| **WGM de CPU** | **1.0000×** | **1.0869×** | **1.0836×** |

La [última campaña completa](../../../tmp/kumodom-tres-2gb-yIkhBZ/summary.json) reunió 27 casos y 435 muestras con orden rotado. Midió el bundle anterior a la reserva exacta, SHA-256 `995f0b09b1850078ae9baf9af659c09d54836de0a4d8002483c33cbff27e7a38`. Usó el runner Playwright oficial intacto, Chrome `157.0.8103.50`, Node `24.18.0`, 2 GB decimales por caso y cero swap. El pico fue de 774,971,392 bytes. VanillaJS logró la mejor mediana en cada operación. `ResultTableData` calculó los WGM. Son resultados locales y no hay un WGM nuevo para el bundle activo.

### Comparaciones anteriores

| Campaña local | VanillaJS | Inferno | KumoDOM antes del cambio | KumoDOM con recorrido por hermanos |
|---|---:|---:|---:|---:|
| [Bundle anterior, nueve cargas en una campaña](../../../tmp/kumodom-official-cpu-2gb-7K3SpX/summary.json) | 1.0000× | 1.0834× | 1.1520× | — |
| [Prototipo, nueve cargas en dos tramos](../../../tmp/kumodom-full-wgm-tseagC/summary.json) | 1.0000× | 1.1132× | 1.1646× | 1.1056× |
| [Bundle del compilador, nueve cargas en una campaña](../../../tmp/kumodom-compiler-wgm-KDw3Ew/summary.json) | 1.0000× | 1.1120× | — | 1.1302× |

En la comparación en dos tramos, el prototipo redujo el WGM de KumoDOM **5.1 %** y quedó **0.68 %** por delante de Inferno. En el [tramo de montaje](../../../tmp/kumodom-mount-three-Vntwoe/), `07` bajó de **889.3 a 862.6 ms** en total y de **105.7 a 83.0 ms** en JavaScript frente al bundle anterior. La ventaja sobre Inferno cambió de signo con el mismo bundle de KumoDOM en la campaña siguiente. La evidencia muestra una mejora frente al bundle anterior en aquella comparación, pero la ventaja frente a Inferno no se reprodujo. No combinar resultados de campañas distintas para calcular el próximo WGM.

## Diagnóstico iniciado: intercambio y montaje

Se analizaron **180 trazas** de `05` y `07` de ambas campañas. El [resumen compacto](../../../tmp/kumodom-swap-mount-traces.json) conserva los tiempos separados. El [contador del DOM](../../../tmp/kumodom-count-dom.mjs) usó clics reales con la tabla oculta: corroboró que `05` ya hace dos movimientos sin escrituras de contenido y que `07` clona 10,000 filas, crea y anexa 20,000 nodos de texto e inserta un solo fragmento en el `tbody`. Los modelos de [intercambio](../../../tmp/x-robot/kumodom-diagnostico-05.html) y [montaje](../../../tmp/x-robot/kumodom-diagnostico-07.html) distinguen el trabajo actual del mínimo funcional.

| Carga | Métrica, mediana en ms | VanillaJS | Inferno | KumoDOM |
|---|---|---:|---:|---:|
| `05` | JavaScript | 1.1 | 3.6 | 5.3 |
| `05` | Renderizado según el runner | 74.3 | 74.4 | 80.4 |
| `07` | JavaScript | 42.6 | 86.0 | 89.9 |
| `07` | Renderizado según el runner | 745.5 | 773.8 | 801.3 |

Las medianas de cada componente se calculan por separado y no deben sumarse para reconstruir la mediana total. En `07`, KumoDOM quedó **3.9 ms** por detrás de Inferno en JavaScript y **34.2 ms** en duración total. Frente a VanillaJS, el diferencial de JavaScript fue **47.3 ms**. La traza orienta dónde buscar, pero por sí sola no atribuye el diferencial a una función concreta.

## Experimentos que vale la pena probar

El [modelo de las siete referencias keyed](../../../tmp/x-robot/kumodom-referencias-keyed.html) explica de dónde salen las ideas. La tabla conserva las hipótesis que motivaron la ronda de pruebas.

| Nombre | Qué hace | Qué se espera obtener |
|---|---|---|
| **Textos preparados en la plantilla** (Thyn y Roqa) | Clona el bloque con los nodos de texto ya presentes y escribe los valores escalares por referencia con `nodeValue`. Conserva la ruta general si el enlace produce otro tipo de contenido. | Sustituir, en la tabla de `07`, 20,000 llamadas explícitas a crear texto y 20,000 a anexarlo por escrituras sobre los textos clonados. Se siguen creando 20,000 nodos como parte de los clones. La hipótesis es bajar el tiempo de montaje sin cambiar el contenido ni la identidad. |
| **Clase inicial preparada en la plantilla** | Prepara un valor de clase común cuando el compilador puede reproducir exactamente la salida. Escribe solo si el valor de la fila difiere. Conserva la diferencia entre `class=""` y un atributo ausente. | Evitar hasta 10,000 escrituras iniciales de clase en `07` si todas las filas coinciden con el valor preparado. Medir aparte si el ahorro compensa el costo de comparar valores. |
| **Clonado de filas por lotes** (Thane) | Clona un fragmento que ya contiene varias filas de la misma plantilla, enlaza los valores de cada fila y conserva la publicación final en un solo fragmento. | Reducir las llamadas explícitas a `cloneNode` y el tiempo de preparación del lote. El número de filas y la inserción conectada no cambian. El beneficio debe compensar la preparación de la plantilla agrupada, también en montajes pequeños. |
| **Registros de fila y eventos más compactos** | Si un perfil atribuye un costo material a esos registros, probar si pueden compartir almacenamiento sin cambiar el contexto del callback ni su limpieza al retirar la fila. | Reducir asignaciones, memoria pico o tiempo de recolección en `07`. Si el perfil no muestra un costo material, dejar los registros como están. |

### Resultados de los cuatro experimentos

Cada variante tuvo 12 pares en Chrome `157.0.8103.50`, con páginas nuevas, orden alternado, cero layout en la ventana y tope de 500 MB sin swap. El [arnés](../../../tmp/kumodom-montaje-metrica.mjs) mide el clic síncrono más el trabajo de JavaScript y DOM, sin renderizado de la tabla. El delta de la tabla es la **mediana de las diferencias pareadas** de `07`. Un delta negativo favorece la variante.

| Experimento | X-Robot: actual y mínimo | Delta en `07` | Resultado |
|---|---|---:|---|
| Textos preparados | [HTML](../../../tmp/x-robot/kumodom-montaje-textos.html) · [SVG](../../../tmp/x-robot/kumodom-montaje-textos.svg) · [Mermaid](../../../tmp/x-robot/kumodom-montaje-textos.mmd) · [PlantUML](../../../tmp/x-robot/kumodom-montaje-textos.puml) · [JSON](../../../tmp/x-robot/kumodom-montaje-textos.json) | [−3.02 ms](../../../tmp/kumodom-montaje/textos.json) | Integrado. Ganó 10 de 12 pares y favoreció a la variante en ambos órdenes. |
| Clase preparada | [HTML](../../../tmp/x-robot/kumodom-montaje-clase.html) · [SVG](../../../tmp/x-robot/kumodom-montaje-clase.svg) · [Mermaid](../../../tmp/x-robot/kumodom-montaje-clase.mmd) · [PlantUML](../../../tmp/x-robot/kumodom-montaje-clase.puml) · [JSON](../../../tmp/x-robot/kumodom-montaje-clase.json) | [−1.96 ms](../../../tmp/kumodom-montaje/clase.json) | Integrado. Ganó 11 de 12 pares. `01` y `08` también mejoraron en la comparación aislada. |
| Clonado por lotes | [HTML](../../../tmp/x-robot/kumodom-montaje-lotes.html) · [SVG](../../../tmp/x-robot/kumodom-montaje-lotes.svg) · [Mermaid](../../../tmp/x-robot/kumodom-montaje-lotes.mmd) · [PlantUML](../../../tmp/x-robot/kumodom-montaje-lotes.puml) · [JSON](../../../tmp/x-robot/kumodom-montaje-lotes.json) | [+3.55 ms](../../../tmp/kumodom-montaje/lotes.json) | Fuera del bundle. Clonar grupos de 16 y separar luego las filas solo ganó 1 de 12 pares. |
| Registro de bloque en la instancia | [HTML](../../../tmp/x-robot/kumodom-montaje-registros.html) · [SVG](../../../tmp/x-robot/kumodom-montaje-registros.svg) · [Mermaid](../../../tmp/x-robot/kumodom-montaje-registros.mmd) · [PlantUML](../../../tmp/x-robot/kumodom-montaje-registros.puml) · [JSON](../../../tmp/x-robot/kumodom-montaje-registros.json) | [+0.23 ms](../../../tmp/kumodom-montaje/registros.json) | Fuera del bundle. El perfil inicial señaló asignaciones en el montaje de bloques. La variante ahorró unos 106 KiB de heap JS retenido, pero no aceleró `07` y `01` perdió 0.54 ms. Dejó intactos los mapas de eventos. |

El [bundle combinado](../../../tmp/kumodom-montaje/combinado.json) pasó de **82.70 a 80.01 ms** en la mediana de `07` sin layout. Ganó 10 de 12 pares y los deltas por orden fueron −1.89 y −4.12 ms. El efecto no se obtiene sumando las pruebas aisladas. En los controles, los deltas fueron −0.38 ms en `01` y −0.47 ms en `08`, aunque `01` perdió 0.26 ms en uno de los dos órdenes. El combinado [también ganó frente a la clase preparada sola](../../../tmp/kumodom-montaje/combinado-contra-clase.json). Con un clic real, el contador del bundle activo observó dos creaciones y dos anexiones de texto para preparar la plantilla, 20,000 escrituras `nodeValue`, una escritura de clase de fila en la plantilla y una sola inserción conectada del fragmento. Confirmó 10,000 filas y los dos callbacks.

El [intento oficial de `07`](../../../tmp/kumodom-montaje/oficial-07-integrado.log) con el bundle activo y la tabla visible agotó el cgroup: `oom-kill`, pico de 499,998,720 bytes y cero swap. No produjo resultados de CPU. La mejora demostrada corresponde al montaje sin layout. El rendimiento total y el WGM actual siguen abiertos.

**En reserva: transposición validada (`05`, también presente en Thane).** La variante temporal conservó el índice y omitió el cálculo de la subsecuencia creciente sin saltarse la revisión de enlaces mutables. En los [dos órdenes medidos](../../../tmp/kumodom-05-comparacion-0RwBOG/) ahorró entre 1.7 y 1.8 ms de JavaScript, pero el total mejoró en un orden y empeoró en el otro. `03` también registró un total mayor con la variante en ambos pares. Retomarla solo si una comparación nueva reproduce la mejora total en `05` y despeja la diferencia en `03`.

**Cómo decidir.** Probar una variante por vez fuera de producción y comparar con `0.0.1`, con bundles fijos, orden alternado y un caso a la vez. Separar los conteos y el tiempo de JavaScript de la duración total con renderizado. Para `07`, usar `01` y `08` como controles de montaje pequeño y anexado. Conservar el Store mutable, el DOM, la identidad por clave, tipo y ámbito, y el despacho delegado en el mismo turno. Menos llamadas por sí solas no justifican integrar una variante. Usar resúmenes compactos y aplicar el [límite local vigente de 1 GB decimal por caso, sin swap](README.md#rendimiento-y-límite-de-memoria). El cgroup incluye Chrome y sus procesos hijos. Si una corrida agota el cupo, registrar el bloqueo sin aumentar el límite.

La conformidad sigue por separado: `npm run rebuild-ci keyed/kumodom` queda pendiente en un entorno donde Chrome pueda arrancar con su sandbox. Para cerrar la meta de rendimiento, repetir las nueve cargas con KumoDOM, VanillaJS e Inferno en una sola campaña comparable.

El [plan de montaje](../../../.tmp/plans/09-kumodom-cuatro-experimentos.md) registra las decisiones de esta ronda. El [plan anterior](../../../.tmp/plans/07-kumodom-implementacion-completa.md) conserva el diagnóstico y el prototipo de intercambio.
