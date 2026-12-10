# Nombres npm y alternativas para los módulos de Valyrian.js

Esta nota registra el alcance y los nombres propuestos para los paquetes sin scope de Valyrian.js. El [inventario de módulos independientes](CAPACIDADES.md#modulos-independientes-del-framework) describe el corte de cada pieza. Para extraer, probar y publicar un paquete, consulta el [procedimiento de publicación](CAPACIDADES.md#separacion-y-publicacion-de-modulos).

<a id="alcance-y-nombres-propuestos"></a>

## Alcance y nombres propuestos

La selección incluye **14 módulos y helpers**. Cuando la tabla muestra dos nombres, ambos siguen como candidatos.

| Módulo o helper | Nombre propuesto |
| --- | --- |
| `tasks` | `taskqueue` / `taskturn` |
| `request` | `waylane` |
| `context` | `scopebag` / `scopebinder` |
| `query` | `querypocket` / `queryonce` |
| `network` | `websignal` / `netsignal` |
| `offline` | `cryoqueue` / `riplay-queue` |
| `utils` | `valuebox` / `valueworks` |
| `router` | `routefold` / `routeweave` |
| `flux-store` | `fluxloom` |
| `translate` | `localefill` |
| `tree-adapter` | `treebridge` |
| `NodeRuntime` | `noderuntime` |
| `ServerStorage` | `serverstorage` |
| `native-store` | `tabstore` |

**Fuera del alcance:** `redux-devtools`, `pulses`, `inline`, `icons`, el generador de service worker de Node (`node/utils/sw`) y el módulo `sw` que administra el worker desde la página.

**Por definir:** todavía no se ha decidido si `forms` y `money` se incluyen.

**Validación de nombres:** esta selección no cuenta con una nueva revisión completa en npm y GitHub. En la revisión anterior aparecieron homónimos públicos de `tabstore` en GitHub, y npm ya tenía un paquete llamado `node-runtime`, parecido a `noderuntime`. Esos hallazgos sirven para revisar posibles confusiones antes de elegir el nombre definitivo.

## Comparativa anterior

Las tablas siguientes conservan la investigación anterior sobre nombres y bibliotecas alternativas. Esa comparación abarcó más piezas que el alcance vigente. El **9 de diciembre de 2026**, el registro público de npm respondió `404` para los candidatos exactos de esas tablas. El resultado no reserva un nombre, no garantiza que npm lo acepte y no se extiende a los candidatos nuevos de la selección actual.

## Módulos independientes

| Módulo | Nombres y criterio | Bibliotecas comparables y diferencias |
| --- | --- | --- |
| `tasks` | **`taskrail`** evoca reglas que guían la ejecución. `taskturn` destaca qué invocación toma el turno. `taskway` deja espacio para usos que van más allá de una cola. | `p-queue` gestiona una cola con prioridades, límites por intervalo y cancelación. `p-limit` limita la concurrencia. `tasks` representa una tarea con estado observable y políticas para invocaciones repetidas: `takeLatest`, `enqueue`, `drop` y `restartable`. |
| `request` | **`requestkit`** indica que es un cliente de solicitudes. `fetchdesk` hace visible que usa Fetch. `httpcraft` puede abarcar más herramientas HTTP. | `ky` también usa Fetch y documenta URL base, hooks, reintentos y tiempos de espera. `axios` ofrece su propia API para el navegador y Node. La comparación debe incluir los [clientes con URL base, verbos por instancia y contexto de Node](#clientes-http-por-ambito). |
| `context` | **`scoped-context`** explicita el alcance. `scopebag` evoca un contenedor de valores por ámbito. | `AsyncLocalStorage`, la alternativa nativa de Node, propaga estado en una cadena asíncrona. `context` ofrece ámbitos nombrados y tipados, con operaciones para guardar y recuperar valores. |
| `query` | **`queryjar`** sugiere guardar resultados sin reducir el módulo a una caché. `querysnap` evoca el estado de una consulta. | `@tanstack/query-core` también funciona sin un framework y tiene utilidades de persistencia en `@tanstack/query-persist-client-core`. El cliente de Valyrian.js reúne consultas, mutaciones y persistencia. Conviene comparar cómo se configura y restaura la caché. |
| `network` | **`netstate`** describe el estado de conexión. `connwatch` destaca la observación de cambios. | `online-status` monitorea conectividad. `network-information` se centra en las características de la conexión. `network` reúne eventos y datos como tipo efectivo, latencia estimada y velocidad cuando el entorno los ofrece. |
| `offline` | **`offline-replay`** expresa que el trabajo se vuelve a ejecutar tras una desconexión. `retrybox` es más corto, aunque no hace visible la persistencia. | `workbox-background-sync` reenvía solicitudes HTTP fallidas desde un service worker. `offline` persiste operaciones de aplicación y, al reintentarlas, las entrega a una función que define la aplicación. |
| `native-store` | **`tabstore`** destaca el uso entre pestañas. `store-sync` hace visible la sincronización, aunque puede sugerir que interviene un servidor. | `store2` amplía Web Storage. `localforage` ofrece almacenamiento asíncrono para uso sin conexión. `native-store` combina persistencia sobre `Storage` y sincronización entre pestañas. |
| `sw` | **`sw-lifecycle`** describe la gestión del ciclo de vida. `swdesk` abrevia el nombre a cambio de precisión. | `workbox-window` facilita la comunicación con el worker desde la página, incluidos los flujos de actualización. `sw` se concentra en registro, actualización y activación. Los dos comparten buena parte del alcance. |
| `redux-devtools` | **`devtools-link`** comunica que es un puente. `redux-devtools-link` identifica la extensión exacta, aunque podría confundirse con un paquete oficial. | `@redux-devtools/extension` ofrece wrappers para Redux. El módulo de Valyrian.js conecta esa extensión con FluxStore y Pulses. |
| `utils` | **`objectbits`** apunta al trabajo con objetos y valores estructurados. `valuekit` también comunica comparación y validación de valores. | `lodash` cubre más utilidades generales. `just-safe-get` coincide solo en el acceso seguro por ruta. `utils` agrupa acceso por ruta, copia, comparación, congelado y validación. |

## Partes extraíbles de módulos mixtos

| Módulo | Nombres y criterio | Bibliotecas comparables y diferencias |
| --- | --- | --- |
| `router` | **`routeflow`** sugiere que la coincidencia conduce a una cadena de middleware. `routegrid` destaca la tabla de rutas. | `regexparam` convierte patrones de ruta en expresiones regulares. `find-my-way` es un enrutador HTTP basado en un árbol radix. La extracción abarcaría coincidencia, parámetros y middleware. El montaje de vistas y la coordinación del SSR quedarían en Valyrian.js. |
| `flux-store` | **`fluxdeck`** conserva la referencia a Flux con un nombre propio. `flux-core` indica que el paquete contiene el núcleo del store. | `redux` organiza cambios mediante acciones y reducers. El store de Valyrian.js expone mutaciones, acciones, getters y submódulos. |
| `pulses` | **`signalset`** identifica la primitiva. `pulsecore` conserva el nombre conocido y lo distingue de la integración con vistas. | `@preact/signals-core` también funciona fuera de su renderizador. El contraste útil está en las primitivas y operaciones sobre estado que ofrece cada API. |
| `forms` | **`formdesk`** es corto y abarca valores, validación y envío. `form-state-kit` describe mejor la gestión del estado del formulario. | `final-form` organiza el estado mediante suscripciones. `@tanstack/form-core` ofrece un núcleo independiente con foco en tipos. La extracción reuniría validación, limpieza, formateo y envío. Las directivas y el enlace a controles permanecerían en el framework. |
| `money` | **`moneyops`** abarca cálculo, lectura y formato. `amountkit` pone el énfasis en los importes. | `currency.js` y `dinero.js` se superponen en aritmética monetaria. Un caso de uso que vale la pena mostrar es leer un importe escrito según la configuración regional y volver a formatearlo. Para comparar cálculo, conviene verificar redondeo, escalas y rangos. |
| `translate` | **`locale-dict`** describe los diccionarios por idioma. `lexikit` es más corto, aunque su función requiere una descripción. | `i18next` cubre pluralización, contexto y carga mediante plugins. `intl-messageformat` se centra en mensajes ICU. El módulo de Valyrian.js ofrece diccionarios, selección de idioma, búsqueda e interpolación. |

## Helpers de Node y compilación

| Helper | Nombres y criterio | Bibliotecas comparables y diferencias |
| --- | --- | --- |
| DOM ligero (`tree-adapter`) | **`domleaf`** evoca un árbol DOM pequeño. `docdom` destaca el documento manipulable. | `linkedom` y `jsdom` son implementaciones de DOM. `parse5` coincide en parseo y serialización. Para distinguir el helper, conviene enumerar las operaciones DOM que admite. |
| `NodeRuntime` | **`node-cradle`** evoca un entorno que aloja la ejecución. `nodecapsule` enfatiza el aislamiento del contexto. | `AsyncLocalStorage` cubre el contexto asíncrono. `jsdom` ofrece `window` y `document`. `NodeRuntime` combina el aislamiento por contexto con una modalidad que simula el navegador. |
| `ServerStorage` | **`scoped-storage`** hace visible el aislamiento por contexto. `server-storage` es más directo, aunque puede sugerir persistencia en disco. | `node-localstorage` implementa la API de almacenamiento web y serializa a disco. `ServerStorage` conserva valores en memoria asociados al contexto de Node. |
| Recursos y CSS (`inline`) | **`asset-inline`** describe la incorporación de recursos. `inlinekit` deja espacio para destacar también CSS y mapas de origen. | `juice` inserta estilos en HTML. `critters` trabaja con CSS crítico. La extracción abarcaría el procesamiento de recursos y CSS, sin el pase JSX. |
| Generación de íconos (`icons`) | **`icon-bundle`** dice que la salida es un conjunto de archivos. Es la única opción recomendada en esta revisión. `icon-gen` y `pwa-icons` ya existen en npm. | `favicons` también genera íconos, manifiestos y enlaces HTML. Hay solapamiento directo. Conviene comparar configuración y archivos generados antes de presentar el helper como alternativa. |
| Generación del service worker (`node/utils/sw`) | **`sw-template`** hace visible que parte de una plantilla. `sw-forge` enfatiza la generación del archivo. | `workbox-build` se integra al build y prepara el precaché. Este helper genera un worker desde una plantilla con caché y respaldo sin conexión. `sw-lifecycle` cumple otro papel: administra el worker desde la página. |

## Recomendación anterior para el piloto

**`taskrail`** es la primera opción. Un buscador que consulta con cada cambio de texto permite mostrar `takeLatest`: la aplicación puede publicar el resultado de la invocación más reciente aunque una anterior termine después. Si el caso solo exige limitar cuántas operaciones se ejecutan al mismo tiempo, `p-limit` es una referencia más útil. `tabstore` y `offline-replay` son dos candidatos para continuar porque sus nombres identifican casos de uso concretos.

## Posicionamiento y adopción

Usar el **nombre** para que sea fácil de recordar y escribir, la **descripción de npm** para que quien busca el problema reconozca el paquete y el **primer ejemplo** para demostrar el beneficio. Si dos candidatos quedan cerca, decir cada nombre una vez y pedir a otra persona que lo escriba y diga qué buscaría en npm. Si suele escribir otra variante, reconsiderar el nombre. Si usa otros términos de búsqueda, probar esos términos en la descripción y el README. Es una prueba propuesta, no un resultado de adopción o posicionamiento en búsquedas.

### Nombres orientados al caso de uso y contraste con alternativas

El contraste se refiere a lo que ofrecen las API comparadas de fábrica. Que otra biblioteca permita reproducir un comportamiento con configuración, un complemento o código propio no equivale a que lo ofrezca de la misma forma. Cuando no hay una diferencia demostrada, conviene decirlo.

| Pieza | Nombre fácil de recordar y alternativa descriptiva | Qué comparte y qué aporta frente a la alternativa |
| --- | --- | --- |
| `tasks` | **`taskrail`** evoca reglas de ejecución. `latest-task` comunica el caso de uso del buscador. | `p-queue` administra concurrencia, prioridades y cancelación. `tasks` añade estado observable por tarea y políticas ante invocaciones repetidas. La diferencia está en el modelo de tarea, no en la cancelación. |
| `request` | **`fetchport`** conserva la palabra `fetch` y es corto. `fetch-client-kit` explica la categoría con mayor claridad. | `ky` también usa Fetch, URL base y hooks. `request` reúne la lista de verbos por cliente, la posible delegación al cliente activo en Node y reglas explícitas para el destino en ese entorno. Véanse los [detalles de los ámbitos](#clientes-http-por-ambito). |
| `context` | **`scopebag`** evoca un contenedor de valores. `scoped-context` facilita reconocer la función. | `AsyncLocalStorage` propaga contexto en Node. `context` añade ámbitos nombrados y tipados y una API con respaldo en navegador. |
| `query` | **`queryjar`** sugiere resultados que se guardan. `persistent-query` destaca el motivo de adopción. | TanStack Query también ofrece caché, mutaciones y persistencia. `query` activa su persistencia desde el mismo cliente con `persist` y `persistId`, en lugar de configurar el paquete de persistencia de TanStack. |
| `network` | **`netstate`** describe el estado de red con pocas letras. `connection-watch` destaca los cambios de conexión. | `online-status` se concentra en conectividad y `network-information` en las características de la conexión. `network` reúne eventos y estimaciones disponibles en el mismo estado, sin prometer mediciones más precisas. |
| `offline` | **`offline-replay`** comunica cuándo y qué se reejecuta. `offline-actions` destaca las operaciones de aplicación. | `workbox-background-sync` reenvía solicitudes HTTP fallidas desde un worker. `offline` entrega una operación persistida, como `guardarBorrador`, a una función de la aplicación que decide cómo ejecutarla. |
| `native-store` | **`tabstore`** es corto y fácil de dictar. `cross-tab-store` hace explícita la sincronización entre pestañas. | `localforage` persiste datos de forma asíncrona en el navegador. `native-store` combina persistencia y sincronización del estado entre pestañas mediante eventos `storage` cuando usa `localStorage`. |
| `sw` | **`sw-refresh`** evoca la llegada de una versión nueva. `service-worker-control` abarca todo el ciclo. | `workbox-window` también administra la comunicación desde la página y los flujos de actualización. No se verificó una capacidad exclusiva. El alcance del módulo se limita a gestionar el ciclo desde la página. |
| `redux-devtools` | **`devtools-link`** se recuerda como un puente. `store-devtools` hace visible que depura un store. | `@redux-devtools/extension` integra Redux con la extensión. El módulo integra FluxStore y Pulses con esa misma extensión. Evitar `redux` en el nombre del paquete reduce el riesgo de parecer una publicación oficial. |
| `utils` | **`objectbits`** apunta a utilidades para trabajar con objetos. `object-kit` comunica directamente la categoría. | `lodash` cubre acceso por ruta, copia y comparación. El módulo agrupa esas operaciones con congelado y validación. No se verificó un motivo fuerte para reemplazar Lodash. |
| `router` | **`routeflow`** conecta ruta con ejecución. `route-pipeline` pone el énfasis en middleware. | `find-my-way` resuelve rutas HTTP y `regexparam` traduce patrones. La parte extraíble reúne coincidencia, parámetros y ejecución de middleware. Esa ejecución amplía lo que hace `regexparam`. |
| `flux-store` | **`fluxdeck`** conserva Flux en un nombre distintivo. `modular-flux` destaca la organización por módulos. | Redux básico administra estado y cambios mediante acciones y reducers. FluxStore reúne mutaciones, acciones, getters y registro y retiro de submódulos en la API del store. |
| `pulses` | **`signal-ops`** destaca las operaciones sobre estado. `pulsecore` identifica el núcleo que se extraería de Pulses. | `@preact/signals-core` también ofrece reactividad sin renderizador. `createPulseStore` combina un objeto con seguimiento por propiedad y operaciones nombradas. En la variante que restringe mutaciones, los cambios deben pasar por esas operaciones. |
| `forms` | **`form-pipeline`** comunica el recorrido de la entrada al envío. `formdesk` es más corto como marca. | `final-form` ofrece estado, validación y envío con suscripciones. La parte extraíble de Valyrian.js reúne limpieza y formato por campo con validación por JSON Schema. |
| `money` | **`locale-money`** destaca la configuración regional. `money-fields` apunta a campos de importe. | `dinero.js` y `currency.js` coinciden en aritmética monetaria. El caso de adopción que conviene demostrar es leer un importe escrito con separadores de una configuración regional y volver a formatearlo, sin afirmar mayor precisión. |
| `translate` | **`locale-dict`** explica la función. `localewords` se presta a una marca fácil de recordar. | `i18next` cubre traducción e interpolación, además de pluralización y plugins de carga. No se verificó una función exclusiva. El módulo se puede presentar como un diccionario con selección de idioma para proyectos que ya tienen sus mensajes. |
| DOM ligero | **`domleaf`** evoca un árbol DOM. `node-dom-kit` identifica entorno y categoría. | `parse5` cubre parseo y serialización. El helper también ofrece nodos manipulables, selectores y eventos. Frente a `linkedom` o `jsdom` no se verificó una ventaja de compatibilidad. |
| `NodeRuntime` | **`node-web-context`** describe el entorno. `nodecapsule` es más memorable, aunque requiere explicar qué aísla. | `jsdom` proporciona `window` y `document`. `AsyncLocalStorage` proporciona contexto asíncrono. El runtime reúne contexto de ejecución y simulación de navegador. El aislamiento de contexto no implica un sandbox. |
| `ServerStorage` | **`scoped-storage`** deja visible el ámbito. `context-local-storage` describe la combinación con la API de almacenamiento. | `node-localstorage` expone la API de `localStorage` y serializa a disco. `ServerStorage` tiene una API de almacenamiento con valores en memoria asociados al contexto del runtime. |
| Recursos y CSS | **`asset-inline`** describe la incorporación de recursos. `embed-assets` expresa el resultado como acción. | `juice` inserta estilos y `critters` se enfoca en CSS crítico. El helper abarca empaquetado de recursos, mapas de origen y procesamiento de CSS, dejando fuera el pase JSX. |
| Íconos | **`pwa-icon-pack`** identifica el tipo de salida. `iconcrate` es más corto como marca. | El helper usa `favicons` para generar íconos, manifiestos y etiquetas. Su parte extraíble escribe los archivos en el destino configurado. `favicons` ya devuelve los artefactos y documenta cómo escribirlos. El aporte es automatizar esa parte del build. |
| Generador de service worker | **`sw-template`** explica que parte de una plantilla. `sw-scaffold` destaca que da un punto de partida. | `workbox-build` genera o prepara workers con precaché. El helper entrega una plantilla concreta con URLs críticas y opcionales y una página de respaldo offline. El contraste está en la plantilla de partida. |

### Mensajes y demostraciones para el lanzamiento

| Candidato | Mensaje propuesto | Primera demostración |
| --- | --- | --- |
| `taskrail` | "Keep only the latest task result." | Una respuesta anterior termina tarde y no reemplaza el resultado actual de un buscador. |
| `offline-replay` | "Queue app actions offline. Replay them on reconnect." | Guardar una operación de borrador sin conexión y reintentarla al reconectar. |
| `tabstore` | "Keep local state in sync across tabs." | Cambiar una preferencia en una pestaña y ver el cambio en otra. |

<a id="clientes-http-por-ambito"></a>

### Clientes HTTP por ámbito

La revisión de [`request` en `4b104349`](https://raw.githubusercontent.com/Masquerade-Circus/valyrian.js/4b1043497c45b2c588a90ec975a5be773c1c53e4/lib/request/index.ts) distingue dos ámbitos:

- **Por instancia.** `request.new(baseUrl, options)` crea un cliente con su URL base. Parte de las opciones del padre y copia sus plugins. Los verbos auxiliares, como `.get()` y `.post()`, se crean según `allowedMethods` al construir la instancia. La llamada genérica también comprueba la lista efectiva cuando ejecuta una solicitud. Un caso de uso es cargar el catálogo con un cliente que solo expone `.get()` y usar otro cliente para enviar pedidos.
- **Por contexto de Node.** Cuando el contexto de servidor está activo y todavía no hay un cliente asociado, la llamada a `.new()` en el cliente raíz registra el cliente nuevo en ese contexto. A partir de ahí, las llamadas al cliente raíz delegan al cliente contextual. Si el contexto ya tiene uno, la llamada a `.new()` se delega a ese cliente. Esto es distinto de `urls.api` y `urls.node`, que afectan cómo se resuelve el destino en Node.

El argumento de adopción es **crear clientes por API con su base, sus verbos y sus plugins, y usar el cliente del contexto activo en Node**. `ky` ya ofrece URL base y hooks. La comparación debe mostrar esta combinación concreta, sin atribuir exclusividad a la URL base ni confundir el cliente contextual con el router.

### Comprobaciones pendientes antes de elegir el nombre

La consulta de nombres exactos en npm y las comprobaciones puntuales de variantes no constituyen una auditoría de confusión. Por ejemplo, se observó `fetch-kit` sin paquete visible, aunque `fetchkit` ya existe. Para los finalistas falta:

1. Repetir la consulta exacta de npm y revisar variantes con y sin guion, plurales, abreviaturas y grafías parecidas.
2. Comprobar el repositorio exacto bajo la cuenta u organización de GitHub elegida y buscar proyectos públicos homónimos o similares en otras cuentas. El nombre de un repositorio de GitHub depende de su propietario, mientras que el nombre npm sin scope es global en el registro.
3. Revisar qué resultados aparecen al buscar el nombre y la función juntos. Descartar candidatos que se confundan con una biblioteca cercana, aunque el nombre exacto esté libre.

## Fuentes

- [Inventario de módulos](CAPACIDADES.md#modulos-independientes-del-framework) y código de Valyrian.js en `4b104349`: [`tasks`](https://raw.githubusercontent.com/Masquerade-Circus/valyrian.js/4b1043497c45b2c588a90ec975a5be773c1c53e4/lib/tasks/index.ts), [`request`](https://raw.githubusercontent.com/Masquerade-Circus/valyrian.js/4b1043497c45b2c588a90ec975a5be773c1c53e4/lib/request/index.ts), [`offline`](https://raw.githubusercontent.com/Masquerade-Circus/valyrian.js/4b1043497c45b2c588a90ec975a5be773c1c53e4/lib/offline/index.ts) y [`NodeRuntime`](https://raw.githubusercontent.com/Masquerade-Circus/valyrian.js/4b1043497c45b2c588a90ec975a5be773c1c53e4/lib/node/runtime.ts).
- Registro público de npm, consultado por nombre exacto, por ejemplo, [`taskrail`](https://registry.npmjs.org/taskrail). Para la comparación se consultaron los metadatos y README publicados, entre ellos [`p-queue`](https://registry.npmjs.org/p-queue), [`ky`](https://registry.npmjs.org/ky), [`@tanstack/query-core`](https://registry.npmjs.org/@tanstack%2Fquery-core), [`workbox-background-sync`](https://registry.npmjs.org/workbox-background-sync), [`node-localstorage`](https://registry.npmjs.org/node-localstorage) y [`favicons`](https://registry.npmjs.org/favicons).
