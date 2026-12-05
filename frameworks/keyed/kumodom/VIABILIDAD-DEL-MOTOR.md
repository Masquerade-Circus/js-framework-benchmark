# KumoDOM: viabilidad de las tres ideas prioritarias

**Estado:** el núcleo integra [#1, compilar la diferencia](GEOMETRIA-DEL-CAMBIO.md#diferencia), [#3, agrupar dependencias por regiones](#dependencias-por-regiones) y [#6, separar identidad, orden y almacenamiento](GEOMETRIA-DEL-CAMBIO.md#arquetipos). Las mediciones comparables de rendimiento siguen pendientes. La primera idea determina **qué puede cambiar**, la segunda **cómo localizar grupos de candidatos** y la tercera **cómo encontrar una instancia sin depender de su posición**.

La ruta más corta es montar y reconciliar una vista con clave usando registros por instancia. Sobre esa base se puede evaluar un caso de diferencia compilada sin cargarlo con una jerarquía obligatoria. La jerarquía se justifica aparte, en una vista compuesta que tenga ramas que omitir.

## Punto de partida previo al cambio

- [`mount`](src/kumodom.ts) resuelve el contenedor, pero todavía no monta la vista. [`jsx` y `jsxs`](src/jsx-runtime.ts) son esqueletos. El [`build-prod`](package.json) empaqueta TSX con esbuild y la [configuración](tsconfig.json) dirige el descenso ordinario al runtime propio. No hay una fase que analice dependencias o emita diferencias.
- La [app actual](src/main.tsx) declara los botones, los conecta al Store y deja el `<tbody>` vacío. El [Store](src/store.ts) muta etiquetas en sitio en `update()` y permuta entradas del mismo array en `swapRows()`. La igualdad por referencia de un array o de una fila no certifica que la vista siga vigente.
- La [vista acordada del benchmark](COMPILACION-Y-VISTA.md#vista-del-benchmark) exige leer el Store directamente. El [contrato síncrono v3](../../../tmp/x-robot/kumodom-v3-indice.md) queda como antecedente de rutas internas, fuera de la API pública.

<a id="implementacion-actual"></a>

## Implementación actual

- **#6.** El runtime conserva un orden y un `Map` por ámbito. Compara el tipo antes de retener una instancia. Para un reordenamiento real calcula una subsecuencia creciente de posiciones retenidas, con lo que evita mover los nodos de esa subsecuencia. Elimina los registros de evento de los nodos retirados.
- **#1.** El compilador emite el montaje y los escritores de bloques nativos compatibles dentro de `k-for`. Para saltar el recorrido, exige que la fuente sea un `const` léxico inicializado con un objeto literal y que el bloque lea de forma directa la clave, campos primitivos de la entrada y una igualdad estricta por clave. El compilador conserva la procedencia de `Object.freeze` sobre literales frescos. En la primera aplicación, el runtime verifica el array y los campos propios de las entradas. En actualizaciones posteriores, una forma idéntica y el mismo snapshot ya certificado permiten usar la diferencia. Una fuente que expone la selección mediante un getter, callbacks por entrada en el bloque u otras lecturas opacas impiden la poda. El runtime vuelve al respaldo sin omitir esas lecturas.
- **#3.** El índice inverso agrupa ámbitos certificados por identidad de la fuente y la propiedad de selección. Cada ámbito aporta su valor observado. El motor aplica las escrituras agrupadas antes de cruzar a trabajo opaco y consulta por clave las instancias anterior y nueva. Las otras regiones reconcilian contra el estado final. El Store del benchmark sigue por esa ruta para su colección mutable y aprovecha el montaje y los escritores compilados.

Los tests de Chrome comparan ambos bundles, incluida una vista con dos regiones que comparten la selección. El [perfil CDP](tests/profile-selection.mjs) mide por separado las visitas del bucle de respaldo y las consultas al índice de cada región. En el bundle de producción observó cero visitas y dos consultas por región al cambiar de clave, y cero visitas y consultas al repetirla. El montaje inicial y el reemplazo de la propiedad por un getter recorrieron 10,002 filas en cada caso. La prueba con `MutationObserver` comprueba aparte los efectos en el DOM. Este perfil no mide CPU del benchmark oficial.

## Qué comparten las tres ideas

| Información disponible | Ruta propuesta |
| --- | --- |
| El cambio ya identifica todos los destinos o candidatos y corresponde a la última vista aplicada. | Resolverlos directamente. Un enlace vigente evita buscar por clave y evita pasar por un árbol de regiones. |
| El cambio solo identifica grupos que cubren todos los candidatos. | Abrir esos grupos, incluir dependencias cruzadas y deduplicar destinos. Evaluar y comparar los valores efectivos antes de escribir. |
| Solo hay estado final o no se puede garantizar que el aviso cubra el cambio. | Reconciliar por clave y valor en el menor ámbito que se sepa completo. Si no se conoce ese límite, ampliar el ámbito hasta uno cuya cobertura sí se pueda garantizar. |

La prueba común es que el resultado sea indistinguible de reconciliar el estado final desde la vista anterior, incluida **la identidad de los nodos retenidos**, el orden y los efectos que la vista promete. Si el aviso pertenece a un montaje retirado, se descarta aunque otra instancia use la misma clave. Si el montaje sigue vigente pero el aviso tiene una base incompleta, el motor todavía debe llevar la vista al último estado estable. Son fallos distintos.

## 1. Compilar la diferencia de la vista

**Viable para un subconjunto pequeño y verificable.** El primer candidato es la igualdad estricta entre la clave de una instancia repetida y un valor compartido por esa región. La transformación necesitaría ver el TSX antes de que la expresión se reduzca a un booleano. Un `jsx` que solo recibe `selected: false` no puede recuperar de dónde vino ese valor ni inferir su alcance.

Por ejemplo, para un grupo con claves únicas y estable durante el cambio, si `row.id === selectedId` se usa para un enlace por fila, cambiar `selectedId` de `7` a `42` produce **como máximo dos instancias candidatas**. Si ambos IDs son iguales, o alguno no tiene instancia montada, se reduce el conjunto. El código emitido resolvería esos destinos mediante el índice de la región. No ejecutaría otra vez el `map` para averiguar qué filas se afectaron. La misma regla sirve para un elemento activo en una lista, un panel expandido por ID o la herramienta activa de un editor.

**Límite de la primera versión:** la fase de análisis tendría que demostrar que el valor por fila es la clave estable de la región, que la fuente compartida entrega los valores anterior y final sobre una base vigente, y que las lecturas son seguras de omitir. El patrón textual, una anotación TypeScript o el hecho de recibir el mismo objeto no bastan: podría haber getters, proxies, llamadas con efectos o dependencias fuera del estado observado. La igualdad del índice debe coincidir con la del predicado en el dominio admitido. Por ejemplo, usar claves numéricas finitas admitidas por el motor evita la discrepancia entre `Map` y `===` para `NaN`. Si no se puede garantizar la semántica, conservar la ruta normal.

Si el estado cambia estructura y selección a la vez, un delta de selección aislado no cubre toda la operación. El motor puede aplicar el cambio estructural completo, montar las instancias nuevas con la selección final y resolver la selección solo entre las retenidas. Si falta evidencia para componer ambos cambios, debe reconciliar el ámbito. Un enlace de texto escrito por la ruta directa debe actualizar también el valor aplicado que el respaldo necesite para comparar.

**Qué aporta sobre lo ya propuesto:** el aviso conoce la entrada que cambió y su vigencia. El compilador derivaría las instancias candidatas a partir de la relación declarada en la vista. No se requiere inferir mutaciones arbitrarias de JavaScript ni que la aplicación indique dónde escribir la clase. Los umbrales e índices ordenados quedan como una ampliación de esta idea, no como condición para la primera regla.

<a id="dependencias-por-regiones"></a>

## 3. Agrupar dependencias por regiones

La agrupación por regiones forma parte del alcance aprobado. **El punto de partida es un índice inverso plano**, por identidad de la fuente y propiedad observada, que apunta a regiones lógicas o grupos de enlaces en montajes vigentes. Una región agrupa trabajo por las entradas que consume, con independencia de dónde estén sus nodos en el DOM. La jerarquía por prefijos de la [idea original](GEOMETRIA-DEL-CAMBIO.md#ultrametrica) sigue como alternativa, condicionada a que el ahorro frente al índice plano compense su costo.

### Qué lee la vista y qué escribe una acción

El compilador podría registrar lecturas demostrables del TSX. En la vista del benchmark, `store.data` se vincula a la estructura y al contenido de `k-for`. `store.selected` se vincula al cálculo de la clase de selección dentro de esa región. El índice de dependencias localiza la región o el grupo de enlaces. El índice keyed de la región tiene otra responsabilidad: resolver una clave a su instancia montada. No se necesita una suscripción del Store por cada fila.

Por separado, el compilador podría resumir las escrituras de métodos que logre analizar junto con sus llamadas. Para esta vista, `select(id)` afecta `selected`, `update()` cambia etiquetas en `data` a través de `updateData()` y `swapRows()` cambia el orden en `data`. Si el resumen solo indica que cambió `data`, localiza la región, pero no demuestra cuáles filas o enlaces cambiaron. Un resumen que permite descartar trabajo debe cubrir todas las mutaciones relevantes desde la última vista aplicada, incluidas las que pasen por alias o llamadas indirectas. Ante lecturas opacas, llamadas no resueltas o cobertura incompleta, el motor vuelve a reconciliar por clave y valor en el ámbito que pueda cubrir.

`linkState(store)` queda como opción por evaluar, no como requisito de la vista. Registrar solo propiedades de primer nivel y sus regiones consume espacio según el número de propiedades y relaciones registradas, aparte de los registros de montaje que ya necesita `k-for`. Un `Proxy` superficial puede detectar asignaciones a `store.data` hechas a través de él, pero no una escritura en `data[i].label`, ni un intercambio en el mismo array, ni una escritura que use una referencia al objeto original. Para esas vías hace falta instrumentación, un aviso fiable o reconciliación. No se presupone un proxy profundo ni se afirma un ahorro medido.

### Cuándo conviene una jerarquía

Un árbol disperso por prefijos puede descartar ramas enteras cuando los cambios suelen concentrarse en pocos ámbitos. No requiere un árbol equilibrado ni calcular distancias de punto flotante. Para una tabla plana donde ya se conocen las claves afectadas, la búsqueda directa por clave sigue siendo la referencia más simple.

Por ejemplo, un formulario puede tener secciones independientes y un resumen que aparece en otra rama del DOM. Al cambiar un campo, el motor debe llegar tanto al enlace local como al resumen que consume sus errores. Un índice inverso de fuente a consumidores, o a grupos conservadores de consumidores, representa esa dependencia cruzada. Un grupo marcado puede abrirse para inspeccionar solo sus enlaces candidatos. Si una fuente invalida todo el formulario, no sirve marcar una sola hoja y esperar que la jerarquía descubra todo lo demás.

Si ya se conocen `k` rutas y la profundidad máxima es `h`, insertar o marcar sus prefijos supone hasta `O(kh)` pasos con búsqueda esperada constante por hijo. Los prefijos compartidos pueden evitar repetir parte del recorrido. A esa cuenta hay que añadir descubrir las rutas, seguir dependencias cruzadas y visitar los candidatos dentro de cada grupo. **La ventaja no está en partir cualquier lista en un árbol**, sino en descartar ramas con una garantía de cobertura y sin pagar el costo en cada escritura directa.

La referencia para decidir si conservar la jerarquía sería un índice inverso plano. Si el índice plano ya enumera los destinos exactos y resulta más barato, el recorrido jerárquico sobra en esa carga. En la tabla actual del benchmark, una selección por clave ya tiene destinos directos. Un formulario con secciones, resumen y cambios dispersos o globales permite juzgar mejor esta parte de la propuesta.

## 6. Separar identidad, orden y almacenamiento

**Viable desde la primera versión, sin un ECS ni almacenamiento por columnas.** Dentro de cada ámbito de hermanos, un `Map` por clave puede apuntar a un registro pequeño con la forma o tipo, la identidad del montaje, la raíz o rango y los enlaces que la instancia necesita. La compatibilidad se resuelve por **tipo, clave y ámbito**, aunque el índice se consulte por clave. El orden de hermanos pertenece a la región y al DOM. Una posición del array de entrada puede servir para localizar una clave en un cambio estructural, pero no identifica al registro.

Reordenar las claves conserva los registros de las instancias retenidas. Retirar una instancia libera sus referencias y recursos y la saca del índice. Si aparece después la misma clave, el registro nuevo tiene otra identidad de montaje. Una referencia al registro o un identificador de montaje permite rechazar trabajo atrasado. Si más adelante se reciclan posiciones físicas en una estructura densa, una posición por sí sola no daría esa garantía.

La [integración v3](../../../tmp/x-robot/kumodom-v3-indice.md) ya propone un índice por clave y no necesita un segundo índice por posición para su lista. El costo nuevo de la separación mínima es guardar el índice y usar una indirección cuando solo llega la clave. Las columnas, índices densos y compactación se valorarían aparte si un lote de una misma forma recorre pocos campos y domina el perfil. Las referencias DOM seguirían siendo referencias de JavaScript. La separación conceptual no garantiza contigüidad física ni una ganancia de caché.

## Orden recomendado y comprobaciones futuras

1. **Base de comparación y separación mínima (#6).** Para una región y un bloque representativos, montar, actualizar, remover y reordenar por clave, con reconciliación sencilla por estado final. Confirmar que un cambio de etiqueta o de orden conserva los nodos retenidos, y que el cambio de tipo y el retiro seguido de reutilización de clave no los revive. Esta base hace posible juzgar las otras variantes sin duplicar el montaje ni los escritores.
2. **Una diferencia compilada (#1).** Comprobar una igualdad por clave desde el TSX hasta el DOM. Comparar contra la misma vista por reconciliación con selección ausente, sin cambio, con cambio estructural simultáneo y con aviso incompleto. Incluir al menos un consumidor fuera del benchmark, por ejemplo un panel activo por ID. Para comprobar el ahorro, contar por separado evaluaciones de enlaces y mutaciones al variar el tamaño de la lista. La predicción es que con una sola igualdad por fila y un cambio aislado haya como máximo dos instancias candidatas, sin recorrido de las demás.
3. **Regiones con un índice inverso plano (#3).** Usarlo como referencia para localizar consumidores. Comprobar que una selección aislada entre 10,000 filas no recorra la lista cuando se pueda demostrar la optimización, y que una mutación en sitio cuya ruta sea opaca llegue a la vista por reconciliación. Comparar después con el árbol disperso en un formulario con dependencias entre secciones. Verificar que el resumen se actualice junto con el campo y que un cambio global llegue a todos sus consumidores. Contar regiones y enlaces inspeccionados, y medir aparte el costo de registro y la memoria retenida. El árbol solo se justifica si el ahorro sobre cargas representativas compensa esos costos.

Las comprobaciones anteriores serían futuras. Primero se debe comparar DOM, identidad, orden y efectos por una ruta real. Luego, en el mismo entorno, separar arranque, actualización, memoria y tiempo hasta pintura. La recomendación cambiaría si la igualdad por clave solo se detecta con anotaciones que hacen la vista menos natural, si la jerarquía aporta más mantenimiento que descartes o si un nuevo almacenamiento exige mover metadatos sin reducir el trabajo. No se necesita ejecutar el benchmark oficial para saber si la base es correcta. Sí haría falta medir antes de atribuirle mejoras de rendimiento.
