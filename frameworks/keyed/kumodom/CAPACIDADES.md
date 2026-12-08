# Capacidades y operaciones de KumoDOM

Este documento distingue la API del núcleo y las propuestas de diseño. KumoDOM transforma JSX en DOM, conserva las instancias que siguen declaradas y aplica los cambios que conoce. La aplicación decide qué datos cambian. El motor decide cómo reflejarlos. El estado no necesita conocer KumoDOM.

[`mount`](src/kumodom.ts) y el [runtime JSX](src/jsx-runtime.ts) implementan el núcleo autorizado. Los diagramas conservan el diseño, incluidas operaciones que todavía carecen de API aprobada. No representan resultados de rendimiento.

[Panorama del ciclo de una instancia](tmp/x-robot/kd-panorama.html) · [SVG](tmp/x-robot/kd-panorama.svg) · [Mermaid](tmp/x-robot/kd-panorama.mmd) · [PlantUML](tmp/x-robot/kd-panorama.puml) · [JSON](tmp/x-robot/kd-panorama.json)

Los diagramas muestran los flujos generales de diseño. Las referencias al ciclo de vida de `ref` en esos diagramas son antecedentes. La decisión vigente sobre referencias al DOM está en [directivas personalizadas](#objetivo-directivas-personalizadas). La sección de [optimización interna](#optimizacion-interna-del-motor) precisa cuándo una ruta especializada puede omitir pasos de esos flujos.

<a id="alcance-y-api"></a>

## Alcance y API

KumoDOM es un framework declarativo de JSX/TSX para el DOM. La aplicación declara la vista y modifica sus datos. El motor monta la vista, conserva la identidad por clave y dirige las actualizaciones. La tabla describe el núcleo implementado.

| API o herramienta | Comportamiento |
| --- | --- |
| `mount(destino, App)` | Montar el componente raíz en un selector CSS o un elemento del DOM. Devuelve el objeto que representa ese montaje. |
| `app.update()` | Revisar el montaje sin argumentos cuando la aplicación cambia datos fuera de un callback JSX, por ejemplo, al recibir una respuesta de red. |
| `app.unmount()` | Retirar el DOM y los recursos del montaje, conservar los hijos ajenos del destino y permitir otro montaje en ese elemento. El objeto anterior queda inerte. |
| `app.preventUpdate()` | Omitir las actualizaciones automáticas del evento delegado activo en ese montaje. |
| `app.debouncedUpdate(timeout?)` | Agrupar actualizaciones del mismo montaje en un temporizador. El valor por defecto es 42 ms. |
| Eventos JSX, como `onclick` | [Delegar el manejo al destino de `mount`](#eventos-delegados). KumoDOM actualiza el montaje en el mismo turno y vuelve a actualizarlo cuando se resuelve o rechaza un `thenable` devuelto por un callback. |
| `key` | Identificar una instancia por clave, tipo y ámbito de hermanos. Al reordenar, se mueven los mismos nodos. La clave no se escribe en el DOM. |
| `k-for={colección}` | Declarar una región repetida. La función hija produce la vista con clave de cada entrada. |
| `k-if={condición}` | Omitir el elemento cuando la condición es falsa. Si estaba montado, retira y limpia su subárbol. Volver a mostrarlo monta un nodo nuevo. |
| `k-show={condición}` | Ocultar con `display: none` sin desmontar. Al mostrar, restaura el `display` anterior. |
| `k-text={valor}` | Sustituir los hijos por texto literal, incluido `0`. `null`, `undefined` y `""` dejan el contenido vacío. |
| `k-class={clases}` | Reemplazar la clase con una cadena o un array de cadenas, o alternar los tokens de un mapa condicional sobre la clase base. Cada condición puede ser una función sin argumentos. |
| `k-style={estilos}` | Escribir solo las propiedades indicadas. Una entrada con `null` o `undefined` retira la propiedad. |
| `k-html={marcado}` | Sustituir los hijos por [marcado HTML saneado](#directivas-incorporadas). |
| `k-ref={referencia}` | Asignar `.current` o llamar al callback `(dom, vnode)` con el DOM del elemento montado. |
| `directive(name, callback)` | Registrar una [directiva personalizada](#objetivo-directivas-personalizadas) para elementos JSX. El nombre `format` corresponde a la prop `k-format`. |
| `k-keep={token}` | Omitir el parche del elemento y su subárbol mientras el token conserve el mismo valor. |
| `k-create`, `k-update`, `k-cleanup`, `k-remove` | Ejecutar los [callbacks del ciclo de vida](#ciclo-de-vida-de-vnodes) de un elemento. |
| `onCreate`, `onUpdate`, `onCleanup`, `onRemove` | Registrar [efectos del ciclo de vida](#hooks-de-componentes-funcion) en el render de un componente función. |
| SVG | Crear elementos en el namespace de SVG, incluso al montar en un destino SVG. Usar HTML para los hijos de `foreignObject` y SVG de nuevo al entrar en un `<svg>` anidado. |
| Expresiones JSX | Enlazar datos con texto, atributos, clases y propiedades. Por ejemplo, `{row.label}` no requiere declarar `k-link`. |

`app.unmount()` puede llamarse más de una vez. Si se solicita durante un parche o commit, el montaje se retira en un punto seguro del mismo turno y descarta los pases pendientes. El desmontaje sigue el [orden de limpieza del ciclo de vida](#ciclo-de-vida-de-vnodes).

El motor separa identidad, orden y almacenamiento por ámbito y el compilador emite bloques y escritores para vistas compatibles. La selección por diferencia certificada y el registro de escrituras certificadas se retiraron. Las listas conservan la reconciliación por clave y valor. `jsx` y `jsxs` son entradas del runtime genérico. La aplicación no tiene que llamarlas. Véase el [estado de la implementación](VIABILIDAD-DEL-MOTOR.md#implementacion-actual).

La [ruta de compilación elegida](COMPILACION-Y-VISTA.md#herramientas-de-compilacion) usa un plugin de esbuild con `oxc-parser` para transformar el TSX antes de transpilarlo. esbuild empaqueta y minifica. `tsc --noEmit` comprueba tipos por separado. `Bun.build` y `Bun.Transpiler` quedan como alternativa futura.

La aplicación puede usar su propio estado sin `linkState()`. Los métodos del Store del benchmark pertenecen a esa aplicación. Los avisos y rangos de v3, como `updateRange`, son antecedentes de rutas internas, no métodos públicos de KumoDOM.

<a id="eventos-delegados"></a>

### Eventos delegados al destino del montaje

KumoDOM registra los listeners delegados en el elemento que recibe el montaje. Si la aplicación llama a `mount("body", App)`, el destino de la delegación es `body`. Cuando un evento declarado en JSX llega a ese destino por propagación, el motor despacha los callbacks registrados en su recorrido. El tratamiento de los eventos que no llegan al destino queda por definir.

En los elementos DOM, declara los callbacks con el prefijo `on` y el nombre nativo del evento en minúsculas, por ejemplo, `onclick={guardar}` u `oninput={editar}`. Los nombres como `onClick` y `onInput` son antipatrones en KumoDOM. El framework no los traduce a eventos ni los escribe como código inline. Esta regla aplica tanto al JSX compilado como al genérico.

El registro de un callback en un nodo y el listener nativo en el destino tienen ciclos de vida distintos. Cambiar o quitar un callback ajusta su registro, retirar el último callback de un tipo elimina su listener y `app.unmount()` elimina los listeners restantes de ese montaje.

KumoDOM conserva el recorrido delegado existente. Si un callback devuelve una promesa o un `thenable`, actualiza la raíz al final del despacho síncrono y al asentarse ese resultado, incluso si se rechaza. Los rechazos se informan mediante `console.error`. Si se retiró la raíz, el resultado tardío carece de efecto en el DOM de esa raíz o en su reemplazo. El motor no cancela el trabajo asíncrono de la aplicación.

Llama `app.preventUpdate()` dentro de la fase síncrona de un callback delegado de ese montaje para omitir tanto la actualización inmediata como las de asentamiento. Fuera de ese despacho queda inerte. `app.update()` sigue disponible para solicitar un pase explícito. `app.debouncedUpdate(timeout?)` reinicia el temporizador de ese montaje, suprime las actualizaciones automáticas si se llama desde su evento activo y puede llamarse desde fuera de un evento. El desmontaje cancela el temporizador.

## Núcleo

### 1. JSX, creación y montaje

Crear e insertar son operaciones distintas. El descriptor JSX todavía no posee DOM. La instancia montada posee un nodo o rango y registra sus enlaces. El padre y el ancla delimitan dónde puede escribir el motor.

| Operación | Ruta propuesta | Diagramas |
| --- | --- | --- |
| Interpretar JSX | Distinguir elementos nativos, componentes y fragmentos admitidos. Separar `key` de las props que llegan al DOM. | [HTML](tmp/x-robot/kd-jsx.html) · [SVG](tmp/x-robot/kd-jsx.svg) · [Mermaid](tmp/x-robot/kd-jsx.mmd) · [PlantUML](tmp/x-robot/kd-jsx.puml) · [JSON](tmp/x-robot/kd-jsx.json) |
| Normalizar hijos | Conservar texto y números, incluido `0`. Omitir `null`, `undefined` y booleanos según la política propuesta. Recorrer colecciones en orden sin perder sus ámbitos. Diagnosticar tipos no admitidos. | [HTML](tmp/x-robot/kd-normalizar-hijos.html) · [SVG](tmp/x-robot/kd-normalizar-hijos.svg) · [Mermaid](tmp/x-robot/kd-normalizar-hijos.mmd) · [PlantUML](tmp/x-robot/kd-normalizar-hijos.puml) · [JSON](tmp/x-robot/kd-normalizar-hijos.json) |
| Crear un nodo | Usar el constructor nativo o una plantilla compilada compatible. Cada instancia requiere sus propios nodos. La elección entre código de creación y clonación se mide con la misma vista. | [HTML](tmp/x-robot/kd-crear-nodo.html) · [SVG](tmp/x-robot/kd-crear-nodo.svg) · [Mermaid](tmp/x-robot/kd-crear-nodo.mmd) · [PlantUML](tmp/x-robot/kd-crear-nodo.puml) · [JSON](tmp/x-robot/kd-crear-nodo.json) |
| Montar una raíz | Resolver el destino una vez, definir el rango propio y conservar el DOM ajeno. Como política inicial, rechazar un destino ausente o un montaje repetido sobre el mismo ámbito. | [HTML](tmp/x-robot/kd-montar-raiz.html) · [SVG](tmp/x-robot/kd-montar-raiz.svg) · [Mermaid](tmp/x-robot/kd-montar-raiz.mmd) · [PlantUML](tmp/x-robot/kd-montar-raiz.puml) · [JSON](tmp/x-robot/kd-montar-raiz.json) |
| Montar un subárbol | Preparar props y enlaces con el estado final e insertar en su ubicación. Una fila nueva inicializa su clase de selección al montarse. | [HTML](tmp/x-robot/kd-montar-subarbol.html) · [SVG](tmp/x-robot/kd-montar-subarbol.svg) · [Mermaid](tmp/x-robot/kd-montar-subarbol.mmd) · [PlantUML](tmp/x-robot/kd-montar-subarbol.puml) · [JSON](tmp/x-robot/kd-montar-subarbol.json) |
| Compilar bloques JSX | Emitir escritores para puntos dinámicos conocidos. Usar el runtime genérico cuando la forma no sea demostrable. JSX, TypeScript y el build deben conservar el mismo contrato en ambas rutas. | [HTML](tmp/x-robot/kd-compilar.html) · [SVG](tmp/x-robot/kd-compilar.svg) · [Mermaid](tmp/x-robot/kd-compilar.mmd) · [PlantUML](tmp/x-robot/kd-compilar.puml) · [JSON](tmp/x-robot/kd-compilar.json) |

### 2. Propiedades y enlaces

Cada enlace usa el escritor adecuado. Si la ruta necesita deduplicar escrituras, el enlace conserva el último valor efectivo aplicado o lo obtiene de una fuente equivalente. KumoDOM aplica `value` como atributo ordinario y `checked` y `selected` como atributos booleanos por presencia. El navegador gestiona el estado vivo de los controles. La identidad de un objeto mutable de props no prueba que sus valores sigan iguales.

| Operación | Ruta propuesta | Diagramas |
| --- | --- | --- |
| Agregar una propiedad | Instalar solo el efecto nuevo. Un valor ausente no crea un atributo ni un listener. | [HTML](tmp/x-robot/kd-agregar-propiedad.html) · [SVG](tmp/x-robot/kd-agregar-propiedad.svg) · [Mermaid](tmp/x-robot/kd-agregar-propiedad.mmd) · [PlantUML](tmp/x-robot/kd-agregar-propiedad.puml) · [JSON](tmp/x-robot/kd-agregar-propiedad.json) |
| Actualizar una propiedad | Escribir directamente si ya consta el cambio efectivo. En otro caso, comparar primero. Conservar el nodo y sus propiedades ajenas al cambio. | [HTML](tmp/x-robot/kd-actualizar-propiedad.html) · [SVG](tmp/x-robot/kd-actualizar-propiedad.svg) · [Mermaid](tmp/x-robot/kd-actualizar-propiedad.mmd) · [PlantUML](tmp/x-robot/kd-actualizar-propiedad.puml) · [JSON](tmp/x-robot/kd-actualizar-propiedad.json) |
| Quitar una propiedad | Deshacer el efecto anterior según su tipo. Una prop omitida también puede requerir limpieza. Un efecto que el motor no puso queda intacto. | [HTML](tmp/x-robot/kd-quitar-propiedad.html) · [SVG](tmp/x-robot/kd-quitar-propiedad.svg) · [Mermaid](tmp/x-robot/kd-quitar-propiedad.mmd) · [PlantUML](tmp/x-robot/kd-quitar-propiedad.puml) · [JSON](tmp/x-robot/kd-quitar-propiedad.json) |
| Aplicar atributos | Manejar atributos ordinarios, booleanos por presencia, `aria-*` y `data-*`. `disabled={false}` retira `disabled`. `aria-hidden={false}` expresa el texto `"false"`. | [HTML](tmp/x-robot/kd-atributos.html) · [SVG](tmp/x-robot/kd-atributos.svg) · [Mermaid](tmp/x-robot/kd-atributos.mmd) · [PlantUML](tmp/x-robot/kd-atributos.puml) · [JSON](tmp/x-robot/kd-atributos.json) |
| Cambiar clases | Aplicar un token conocido, como `danger`, sin tocar los demás. Si la vista controla toda la cadena, comparar y aplicar el valor completo. | [HTML](tmp/x-robot/kd-clases.html) · [SVG](tmp/x-robot/kd-clases.svg) · [Mermaid](tmp/x-robot/kd-clases.mmd) · [PlantUML](tmp/x-robot/kd-clases.puml) · [JSON](tmp/x-robot/kd-clases.json) |
| Cambiar estilos | Escribir solo la declaración conocida y retirar las que desaparezcan. Si se admite un objeto, definir unidades y propiedades personalizadas. Comparar valores, no la identidad de un objeto mutable. | [HTML](tmp/x-robot/kd-estilos.html) · [SVG](tmp/x-robot/kd-estilos.svg) · [Mermaid](tmp/x-robot/kd-estilos.mmd) · [PlantUML](tmp/x-robot/kd-estilos.puml) · [JSON](tmp/x-robot/kd-estilos.json) |
| Registrar, actualizar o quitar eventos | Asociar el callback al nodo y reutilizar el listener [delegado en el destino](#eventos-delegados) mientras sea compatible. | Esquema previo de registro: [HTML](tmp/x-robot/kd-eventos.html) · [SVG](tmp/x-robot/kd-eventos.svg) · [Mermaid](tmp/x-robot/kd-eventos.mmd) · [PlantUML](tmp/x-robot/kd-eventos.puml) · [JSON](tmp/x-robot/kd-eventos.json) |
| Actualizar un nodo específico | `k-link` apunta al nodo y a su escritor. Cambiar solo ese texto, atributo o propiedad si la instancia sigue vigente y el valor efectivo difiere. | [HTML](tmp/x-robot/kd-actualizar-enlace.html) · [SVG](tmp/x-robot/kd-actualizar-enlace.svg) · [Mermaid](tmp/x-robot/kd-actualizar-enlace.mmd) · [PlantUML](tmp/x-robot/kd-actualizar-enlace.puml) · [JSON](tmp/x-robot/kd-actualizar-enlace.json) |
| Renderizar texto | Crear un `Text` o actualizar su valor. Conservar el nodo ante texto equivalente. Los valores dinámicos de texto nunca se interpretan como HTML. | [HTML](tmp/x-robot/kd-texto.html) · [SVG](tmp/x-robot/kd-texto.svg) · [Mermaid](tmp/x-robot/kd-texto.mmd) · [PlantUML](tmp/x-robot/kd-texto.puml) · [JSON](tmp/x-robot/kd-texto.json) |

### 3. Estructura, claves y listas

La identidad de una instancia con clave depende de **clave, tipo y ámbito de hermanos**. `key` también sirve fuera de una lista. Una instancia desmontada no se recupera por repetir su clave. Las listas sin claves pueden usar posición. La mezcla de hijos con y sin clave requiere un contrato explícito antes de admitirse.

| Operación | Ruta propuesta | Diagramas |
| --- | --- | --- |
| Insertar hijos | Preparar solo las instancias nuevas e insertarlas al principio, entre hermanos o al final con un ancla válida. | [HTML](tmp/x-robot/kd-insertar-hijos.html) · [SVG](tmp/x-robot/kd-insertar-hijos.svg) · [Mermaid](tmp/x-robot/kd-insertar-hijos.mmd) · [PlantUML](tmp/x-robot/kd-insertar-hijos.puml) · [JSON](tmp/x-robot/kd-insertar-hijos.json) |
| Retirar hijos | Desmontar únicamente el rango objetivo. Vaciar el padre en bloque solo si la operación retira todos sus hijos y el motor los controla. | [HTML](tmp/x-robot/kd-retirar-hijos.html) · [SVG](tmp/x-robot/kd-retirar-hijos.svg) · [Mermaid](tmp/x-robot/kd-retirar-hijos.mmd) · [PlantUML](tmp/x-robot/kd-retirar-hijos.puml) · [JSON](tmp/x-robot/kd-retirar-hijos.json) |
| Reemplazar un subárbol | Guardar un ancla estable. Desmontar y remontar cuando cambia la identidad. Si sigue siendo compatible, actualizar en sitio. | [HTML](tmp/x-robot/kd-reemplazar-subarbol.html) · [SVG](tmp/x-robot/kd-reemplazar-subarbol.svg) · [Mermaid](tmp/x-robot/kd-reemplazar-subarbol.mmd) · [PlantUML](tmp/x-robot/kd-reemplazar-subarbol.puml) · [JSON](tmp/x-robot/kd-reemplazar-subarbol.json) |
| Actualizar una condición | Conservar las ramas compatibles. Montar al pasar de vacío a vista, desmontar en sentido inverso y reemplazar ramas incompatibles. | [HTML](tmp/x-robot/kd-actualizar-condicion.html) · [SVG](tmp/x-robot/kd-actualizar-condicion.svg) · [Mermaid](tmp/x-robot/kd-actualizar-condicion.mmd) · [PlantUML](tmp/x-robot/kd-actualizar-condicion.puml) · [JSON](tmp/x-robot/kd-actualizar-condicion.json) |
| Resolver `key` | Buscar dentro del ámbito de hermanos, diagnosticar duplicados y retener instancias compatibles. El metadato `key` nunca se escribe como atributo. | [HTML](tmp/x-robot/kd-resolver-key.html) · [SVG](tmp/x-robot/kd-resolver-key.svg) · [Mermaid](tmp/x-robot/kd-resolver-key.mmd) · [PlantUML](tmp/x-robot/kd-resolver-key.puml) · [JSON](tmp/x-robot/kd-resolver-key.json) |
| Mover hijos | Omitir posiciones ya correctas. Para hijos existentes del mismo padre, preferir `moveBefore()`. `insertBefore()` conserva la identidad del nodo sin la misma garantía de foco. | [HTML](tmp/x-robot/kd-mover-hijos.html) · [SVG](tmp/x-robot/kd-mover-hijos.svg) · [Mermaid](tmp/x-robot/kd-mover-hijos.mmd) · [PlantUML](tmp/x-robot/kd-mover-hijos.puml) · [JSON](tmp/x-robot/kd-mover-hijos.json) |
| Aplicar un cambio conocido | `k-for` usa `insert`, `remove`, `swap`, `updateRange` o `reset` si el aviso describe el cambio completo y vigente. `reset` se reserva para vacío o reemplazo sin claves compartidas. | [HTML](tmp/x-robot/kd-cambio-lista.html) · [SVG](tmp/x-robot/kd-cambio-lista.svg) · [Mermaid](tmp/x-robot/kd-cambio-lista.mmd) · [PlantUML](tmp/x-robot/kd-cambio-lista.puml) · [JSON](tmp/x-robot/kd-cambio-lista.json) |
| Reconciliar una lista | Si solo llega el estado final, determinar orden, altas, bajas y valores efectivos. Leer el valor actual aunque se reutilicen el array y el objeto de fila. | [HTML](tmp/x-robot/kd-reconciliar-lista.html) · [SVG](tmp/x-robot/kd-reconciliar-lista.svg) · [Mermaid](tmp/x-robot/kd-reconciliar-lista.mmd) · [PlantUML](tmp/x-robot/kd-reconciliar-lista.puml) · [JSON](tmp/x-robot/kd-reconciliar-lista.json) |
| Actualizar enlaces posicionales | Reevaluar los enlaces afectados que leen posición o longitud. Si una fila no lee su posición, moverla no requiere reevaluar esos enlaces. | [HTML](tmp/x-robot/kd-enlaces-posicionales.html) · [SVG](tmp/x-robot/kd-enlaces-posicionales.svg) · [Mermaid](tmp/x-robot/kd-enlaces-posicionales.mmd) · [PlantUML](tmp/x-robot/kd-enlaces-posicionales.puml) · [JSON](tmp/x-robot/kd-enlaces-posicionales.json) |

### 4. Sincronización y desmontaje

La [vista acordada](COMPILACION-Y-VISTA.md#vista-del-benchmark) deja la actualización al motor tras el callback síncrono. Los avisos y rangos de los diagramas v3 ilustran información interna para elegir una ruta, no argumentos que deba declarar la aplicación.

| Operación | Ruta propuesta | Diagramas |
| --- | --- | --- |
| Sincronizar una acción | Consumir `data`, selección final y aviso en la misma llamada. Usar `data[i].id` para resolver un rango en el orden vigente. Si no se garantiza esa vigencia, reconciliar el último estado estable. | [HTML](tmp/x-robot/kd-sincronizar.html) · [SVG](tmp/x-robot/kd-sincronizar.svg) · [Mermaid](tmp/x-robot/kd-sincronizar.mmd) · [PlantUML](tmp/x-robot/kd-sincronizar.puml) · [JSON](tmp/x-robot/kd-sincronizar.json) |
| Propagar selección | Inicializar instancias nuevas con el ID final. Entre las retenidas, cambiar como máximo la anterior y la nueva. Si el ID no cambia, no escribir clases. | [HTML](tmp/x-robot/kd-seleccion.html) · [SVG](tmp/x-robot/kd-seleccion.svg) · [Mermaid](tmp/x-robot/kd-seleccion.mmd) · [PlantUML](tmp/x-robot/kd-seleccion.puml) · [JSON](tmp/x-robot/kd-seleccion.json) |
| Desmontar una instancia o raíz | Invalidar actualizaciones, liberar listeners y suscripciones, limpiar el índice y retirar el DOM propio. Repetir el desmontaje no repite la limpieza. | [HTML](tmp/x-robot/kd-desmontar.html) · [SVG](tmp/x-robot/kd-desmontar.svg) · [Mermaid](tmp/x-robot/kd-desmontar.mmd) · [PlantUML](tmp/x-robot/kd-desmontar.puml) · [JSON](tmp/x-robot/kd-desmontar.json) |
| Descartar avisos tardíos | Verificar la instancia de montaje antes de escribir. La misma clave puede haber sido usada por otra instancia que no debe recibir el aviso anterior. | [HTML](tmp/x-robot/kd-aviso-tardio.html) · [SVG](tmp/x-robot/kd-aviso-tardio.svg) · [Mermaid](tmp/x-robot/kd-aviso-tardio.mmd) · [PlantUML](tmp/x-robot/kd-aviso-tardio.puml) · [JSON](tmp/x-robot/kd-aviso-tardio.json) |

<a id="v1-de-uso-general"></a>

## Extensiones para una v1 de uso general

Estas operaciones completan el contrato de un motor de interfaz general. El benchmark no exige toda esta superficie para ejecutar sus ocho acciones.

| Operación | Ruta propuesta | Diagramas |
| --- | --- | --- |
| Actualizar un componente | Admitir componentes anidados, props e hijos, incluidas entradas retiradas. Conservar la instancia compatible. Una salida vacía también puede tener identidad. | [HTML](tmp/x-robot/kd-componentes.html) · [SVG](tmp/x-robot/kd-componentes.svg) · [Mermaid](tmp/x-robot/kd-componentes.mmd) · [PlantUML](tmp/x-robot/kd-componentes.puml) · [JSON](tmp/x-robot/kd-componentes.json) |
| Insertar o mover un fragmento | Representar varios hijos como un rango sin un elemento envolvente. Insertar, mover y retirar el rango respetando el orden y la identidad de cada nodo. | [HTML](tmp/x-robot/kd-fragmentos.html) · [SVG](tmp/x-robot/kd-fragmentos.svg) · [Mermaid](tmp/x-robot/kd-fragmentos.mmd) · [PlantUML](tmp/x-robot/kd-fragmentos.puml) · [JSON](tmp/x-robot/kd-fragmentos.json) |
| Actualizar formularios | Separar valor inicial, edición del navegador y valor controlado. Respetar `input`, `change`, selección de texto y composición de teclado según el contrato del control. | [HTML](tmp/x-robot/kd-formularios.html) · [SVG](tmp/x-robot/kd-formularios.svg) · [Mermaid](tmp/x-robot/kd-formularios.mmd) · [PlantUML](tmp/x-robot/kd-formularios.puml) · [JSON](tmp/x-robot/kd-formularios.json) |
| Crear y actualizar SVG | Implementado en el runtime genérico. KumoDOM conserva los nombres de atributos como `viewBox` y no resuelve prefijos de atributos como `xlink:`. `k-for` dentro de SVG queda fuera del contrato. | [HTML](tmp/x-robot/kd-svg.html) · [SVG](tmp/x-robot/kd-svg.svg) · [Mermaid](tmp/x-robot/kd-svg.mmd) · [PlantUML](tmp/x-robot/kd-svg.puml) · [JSON](tmp/x-robot/kd-svg.json) |
| Validar y diagnosticar | Identificar destinos inválidos, tipos no admitidos y claves duplicadas en su ámbito. Evitar diagnósticos costosos dentro del tramo de escritura cuando sea posible. Documentar límites del respaldo de cada API. | [HTML](tmp/x-robot/kd-diagnosticos.html) · [SVG](tmp/x-robot/kd-diagnosticos.svg) · [Mermaid](tmp/x-robot/kd-diagnosticos.mmd) · [PlantUML](tmp/x-robot/kd-diagnosticos.puml) · [JSON](tmp/x-robot/kd-diagnosticos.json) |

Quedan fuera por ahora SSR e hidratación, portales, router, store propio, contexto global, concurrencia, virtualización, transiciones y herramientas avanzadas de desarrollo.

<a id="directivas-incorporadas"></a>

### Directivas incorporadas

Las directivas se aplican en orden de props. Si una directiva personalizada devuelve `false` antes de `k-if`, `k-text` o `k-html`, esa directiva incorporada se omite para ese parche. Si se alcanza un `k-if` falso, el motor omite las props restantes y retira el elemento con su subárbol. `k-keep` con token igual omite todo el parche, incluidas las directivas incorporadas. `k-text` y `k-html` sustituyen los hijos declarados, incluso la función hija de `k-for`. Si ambas se alcanzan en el mismo parche, la última define el contenido. Para que `k-show` controle un elemento con `style` propio, declara `style` antes de `k-show`.

`k-html` usa el método seguro `Element.setHTML()` en un documento separado. Admite un subconjunto de HTML de texto, encabezados y listas, con los atributos `dir`, `lang` y `title`. Quedan fuera el marcado activo, los enlaces, los recursos externos y los atributos de evento. Si el navegador no ofrece este método, `k-html` deja el contenido vacío, sin respaldo basado en HTML crudo. `k-text` y `k-html` tampoco escriben contenido en `script` ni en `style`.

`k-ref` se asocia tras aplicar el DOM del parche. La asociación se conserva mientras se mantengan el nodo y la referencia. Al retirar, cambiar u omitir una referencia, el motor pone `.current` en `null` si aún apunta a ese nodo. Para un callback, llama a `(null, vnode)` con el VNode de la asociación y ejecuta la limpieza que el callback devolvió. `ref` sin prefijo sigue sin ser una API del motor.

`k-style` acepta nombres CSS como `margin-left` y propiedades personalizadas como `--accent`. Escribe cadenas y números sin unidades implícitas ni soporte especial para `!important`. Para retirar una declaración, incluye su nombre con `null` o `undefined`. Omitir una clave o retirar la directiva no modifica las declaraciones que ya se escribieron. La directiva no guarda ni restaura valores previos. Si la aplicación mezcla `style` con `k-style`, debe coordinar ambas escrituras. El atributo `style` conserva su contrato ordinario.

Los componentes POJO, `k-model` y los alias `v-*` quedan fuera. El [fixture de navegador](tests/panels.tsx) prueba las directivas con y sin el pase de compilación. Usa los casos `KumoDOM built-ins:` y `KumoDOM k-style:` de [`browser-contract.test.mjs`](tests/browser-contract.test.mjs) con un filtro por nombre y el [límite de memoria local](README.md#rendimiento-y-límite-de-memoria).

### Objetivo: directivas personalizadas

KumoDOM toma como referencia el contrato público de Valyrian.js 9.3.3. Las directivas conservan el prefijo `k-` y cada montaje mantiene su propio ciclo de vida.

**Registro y ejecución.** Importa `directive` del mismo módulo que `mount` y registra el nombre sin prefijo, por ejemplo, `directive("format", callback)` para usar `k-format={formato}` en JSX. El motor consume esa prop y no la escribe como atributo del DOM. Cada directiva tiene un único callback `(value, vnode, oldProps)`. `value` es el valor declarado, `vnode` es el VNode actual con acceso a su propio `dom` y `oldProps` contiene las últimas props aplicadas. Al crear, `oldProps` es `undefined`, que representa la misma ausencia que `null`.

El callback puede modificar `vnode.children` antes de que el motor reconcilie los hijos. También puede cambiar el valor de una prop del mismo VNode antes de que el motor la recorra, incluso si esa prop corresponde a otra directiva. La directiva se ejecuta al crear y en cada parche efectivo, aunque su valor no cambie. Si devuelve `false`, KumoDOM conserva el efecto de las props y directivas que ya recorrió, omite las que siguen y reconcilia los hijos. `k-focus` y `k-format-date` son ejemplos de directivas que la aplicación puede definir. Los nombres de las directivas incorporadas están reservados.

**Límite de compatibilidad.** Navegar desde `vnode.dom` mediante `previousElementSibling` para leer el `.vnode` del hermano es un antipatrón y queda fuera del contrato. Depende de un detalle interno que Valyrian.js no documenta como comportamiento público. La exclusión se refiere al acceso al VNode ajeno, no a la navegación nativa del DOM. KumoDOM no necesita materializar VNodes de hermanos ni cambiar su ruta compilada para sostener ese acceso.

#### Ciclo de vida de VNodes

| Callback | Cuándo se ejecuta |
| --- | --- |
| `k-create(vnode)` | Tras el primer montaje, con el DOM final del parche síncrono. Puede devolver una función de limpieza. |
| `k-update(vnode, oldProps)` | Tras cada actualización efectiva, con el DOM final del parche síncrono. También se ejecuta si el elemento pasa de no tener hijos a tenerlos. Puede devolver una función de limpieza. |
| `k-cleanup(vnode)` | Antes de aplicar un parche efectivo al VNode anterior o antes de retirar su DOM. En esa misma fase se ejecuta la función de limpieza que devolvió `k-create` o `k-update`, sin un orden relativo garantizado entre ambas limpiezas. |
| `k-remove(vnode)` | Después de separar del DOM el subárbol retirado. |

Al retirar un subárbol, KumoDOM ejecuta las limpiezas pendientes de descendientes a ancestro con el subárbol todavía montado. Si `k-if` retira un elemento durante su parche, la limpieza previa del elemento ya se ejecutó y el motor no la repite. Después de separar el subárbol, `k-remove` se ejecuta de descendientes a ancestro también en ese caso. Reordenar una instancia que conserva su clave, tipo y ámbito no la retira ni la vuelve a crear. Si `Object.is` compara como iguales dos tokens declarados en `k-keep`, el motor conserva el último parche aplicado y omite el ciclo de vida y las directivas de ese subárbol hasta que cambie el token o se retire el subárbol. Los enlaces de eventos delegados de un bloque compilado pueden actualizar su registro o su contexto sin volver a aplicar el DOM del bloque.

**Rendimiento.** El plugin conserva la ruta compilada para los bloques que puede especializar sin materializar VNodes ni guardar props previas por fila. Los elementos que usan directivas personalizadas, callbacks de ciclo de vida o directivas que el pase no especializa se resuelven en el runtime genérico. La meta del proyecto sigue siendo superar a `keyed/inferno` en la media geométrica ponderada de CPU del benchmark oficial.

<a id="hooks-de-componentes-funcion"></a>

#### Ciclo de vida de componentes función

Importa `onCreate`, `onUpdate`, `onCleanup` y `onRemove` del módulo de `mount`. Registra los callbacks en el render síncrono de un componente función, incluido el componente raíz. Registrar un hook fuera del render lanza `TypeError`.

`onCreate` y `onUpdate` se ejecutan tras aplicar el DOM del montaje inicial y de los parches posteriores, respectivamente. Ambos pueden devolver una función de limpieza síncrona. Esa función y `onCleanup` se ejecutan antes del siguiente parche o retiro. `onRemove` se ejecuta después del retiro. Mover un componente con la misma clave y tipo conserva su ciclo de vida.

`onCreate` también acepta `PromiseLike<void>`. Al resolverse o rechazarse, solicita un pase diferido en el mismo montaje si el componente sigue vigente. Un valor de limpieza devuelto de forma asíncrona se ignora. `onUpdate`, `onCleanup` y `onRemove` tienen contrato síncrono.

#### Evaluación de APIs de extensión de Valyrian.js

| Extensión de referencia | Decisión en KumoDOM |
| --- | --- |
| `current` | Mantener privado el contexto de render y despacho. Los hooks, el objeto `app` y los argumentos de directivas cubren los usos implementados sin exponer estado mutable global. |
| `directives` | Mantener el registro privado. `directive(name, callback)` ya ofrece la operación de extensión y protege los nombres de las directivas incorporadas. |
| `reservedProps`, `setPropNameReserved` | Mantener la política de props en el runtime. Cambiarla externamente exigiría un contrato común con el compilador y podría romper la equivalencia entre rutas. |
| `Vnode`, `v`, `fragment`, `isVnode`, `isComponent`, `isVnodeComponent`, `isPOJOComponent` | Conservar el descriptor, el fragmento JSX y las entradas existentes de KumoDOM. Se difieren los predicados nuevos hasta contar con un consumidor y un contrato propio. Los componentes POJO están excluidos. |
| `createElement` | Usar las operaciones nativas del DOM para creación externa. KumoDOM selecciona el namespace para sus propios nodos. |
| `setAttribute`, `updateAttributes` | Mantener los escritores internos. La modificación externa viaja por JSX, directivas o por escritura nativa del DOM sobre recursos que controla la aplicación. |
| `updateVnode` | Mantener la reconciliación interna por raíz. `app.update()` conserva las garantías de identidad, commit y limpieza de cada montaje. |
| `hydrateDomToVnode`, `isNodeJs` | Quedan fuera de la superficie DOM aprobada. KumoDOM no agrega hidratación ni runtime de servidor. |
| `trust` | Conservar `k-html` saneado. El escape de HTML crudo eliminaría esa garantía y no forma parte de la API aprobada. |

<a id="optimizacion-interna-del-motor"></a>

## Optimización interna del motor

La propuesta es compilar bloques con referencias directas y guardar por instancia solo lo que el motor volverá a usar. El runtime genérico cubre las formas que el compilador no puede resolver. Ambas rutas conservan la misma identidad y los mismos efectos observables.

[Declaración de la vista, propuesta de compilación y mediciones de comprobaciones en Chrome](COMPILACION-Y-VISTA.md).

[Geometría del cambio: seis ideas y su potencial fuera del benchmark](GEOMETRIA-DEL-CAMBIO.md).

### Elegir la ruta según la información disponible

| Qué sabe el motor | Trabajo necesario |
| --- | --- |
| Conoce el destino montado y el cambio efectivo. | Escribe directamente si el motor controla el valor y consta que difiere de lo aplicado. Una referencia vigente evita la búsqueda por clave. Si la entrada solo trae la clave, la resuelve en su ámbito. Si una ruta posterior necesita el último valor aplicado para comparar, actualiza también ese registro. |
| Conoce todos los enlaces que podrían cambiar. | Evalúa solo esos enlaces, normaliza una vez y escribe los valores efectivos que difieren. Por ejemplo, `1` y `"1"` producen el mismo texto. |
| Solo conoce el resultado final. | Reconcilia el menor ámbito afectado. Conserva las instancias compatibles y compara valores aunque la colección o sus objetos mantengan su referencia. Sin información adicional, en el peor caso debe inspeccionar toda la colección de ese ámbito. |

Un aviso de cambio debe corresponder a la última vista aplicada, además de identificar un montaje vigente. Si se perdió una actualización, un aviso posterior puede ser válido para su propio cambio y dejar el resto desactualizado. En ese caso el motor vuelve a reconciliar el estado final estable. Un aviso dirigido a un montaje retirado se descarta antes de evaluar expresiones, aunque se haya reutilizado su clave. En una operación interna que no puede perder su destino durante la aplicación, basta con comprobar la vigencia una vez.

### Qué trabajo puede omitir cada bloque

| Área | Optimización propuesta |
| --- | --- |
| JSX, creación y montaje | Compartir estructura y código de montaje. Para la forma conocida, omitir el descriptor JSX y el registro de instancia por cada nodo estático. Guardar las referencias dinámicas, los límites y los recursos que el bloque necesite. En la ruta genérica, tratar los hijos simples sin envolverlos en arrays y recorrer colecciones sin aplanarlas cuando se pueda preservar su ámbito. |
| Props, texto, atributos, clases, estilos y SVG | Elegir el escritor al compilar o montar. Actualizar el `Text` existente y resolver una vez el namespace y el nombre de un atributo conocido. Cambiar tokens de clase o declaraciones de estilo aisladas cuando su semántica lo permita. Si una abreviatura CSS afecta otras declaraciones, resolverlas en conjunto. Retirar solo el efecto que el motor controlaba. |
| Formularios y eventos | Comparar con el estado vivo del control cuando su contrato lo requiera. Actualizar el callback sin reinstalar un listener que siga activo y sea compatible. Un `once` consumido o un registro abortado ya no son reutilizables. |
| Estructura, selección y dependencias posicionales | Resolver el ancla una vez al insertar un tramo. Anexar `k` entradas exige montar las `k` nuevas, sin volver a evaluar las retenidas. Si cambia la selección, visitar solo las instancias retenidas anterior y nueva. Omitir toda la fase posicional si nadie lee índice o longitud. Si solo se usa longitud, resolver el valor en el ámbito de la lista y avisar a sus consumidores. |
| Condiciones y componentes | Conservar ramas e instancias compatibles. Omitir la evaluación de un componente solo si el motor demuestra que sus entradas relevantes, incluidos hijos y props retiradas, se mantienen. |
| Desmontaje y diagnósticos | Si el motor posee todos los hijos y no registró recursos individuales, invalidar el ámbito, soltar sus referencias e índice y vaciar el padre sin recorrer las instancias desde JavaScript. Si hay limpiezas individuales, ejecutar las registradas. Una mutación del padre no implica tiempo constante del navegador ni del recolector. Validar claves al leerlas y preparar el diagnóstico detallado solo cuando falle la validación. |

### Prioridad para listas con clave

La ruta que conviene especializar es la lista con una forma repetida y un nodo raíz por entrada. La unidad de movimiento es el nodo raíz, aunque su contenido varíe. Para un cambio estructural conocido, aplicar la operación directa. Si el orden relativo de los nodos retenidos no cambió, omitir el plan de movimientos. Para un reordenamiento general de `n` nodos retenidos, conservar una subsecuencia creciente de longitud máxima `L` permite mover solo `n − L` nodos. El cálculo vale la pena solo cuando el ahorro de movimientos compensa su costo.

Para uno o pocos elementos con clave, como un editor que debe conservarse mientras cambia la vista vecina, priorizar su identidad y mantenerlos montados en el mismo ámbito de hermanos. En ese ejemplo, conservar `key` no exige mover el editor si su posición sigue siendo válida. Repetir una clave después de desmontar o en otro ámbito no recupera la instancia anterior. Esto describe identidad, sin agregar una API de transiciones.

El respaldo general conserva y recoloca los rangos con clave cuando haga falta. La propuesta inicial deja fuera la ponderación por costo de movimiento: se reconsideraría si una carga representativa reordena con frecuencia rangos grandes de tamaños distintos y el perfil muestra que esas mutaciones dominan. La diferencia de tipo o contenido entre hermanos no justifica por sí misma ponderar movimientos.

### Qué decisiones requieren medición

Comparar clonación de plantilla frente a creación nativa generada y, por separado, inserción directa frente a `DocumentFragment` para nodos nuevos. Para reordenamientos generales, comparar el costo de planear movimientos con el de ejecutarlos. Usar el mismo DOM, identidad y efectos observables en cada variante. Distinguir arranque, tiempo de JavaScript, asignaciones, memoria pico y tiempo hasta pintura antes de elegir la variante.

## Aplicación al benchmark y validación

Los [diagramas v3 del benchmark](../../../tmp/x-robot/kumodom-v3-indice.md) conservan el antecedente con adaptador para crear o reemplazar 1,000 y 10,000 filas, anexar, actualizar, seleccionar, eliminar, intercambiar y vaciar. La vista acordada lee el Store directamente. El motor no necesita conocer esos tamaños ni acciones de negocio.

Al implementar, comprobar por separado el resultado visible, la identidad de los nodos retenidos y la liberación de recursos. Una secuencia útil es seleccionar, eliminar antes de un múltiplo de diez, actualizar y anexar. Comparar la ruta directa contra una reconciliación de referencia. Incluir también un cambio de tipo con la misma clave, un aviso tardío tras desmontar y un reemplazo de listener. Las propuestas de rendimiento se comparan después de comprobar que ambas rutas cumplen el mismo contrato.

Fuente de los [modelos documentales de X-Robot](../../../tmp/kumodom-capacidades.mjs).
