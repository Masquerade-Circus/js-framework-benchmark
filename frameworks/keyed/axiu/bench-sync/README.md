# Diagnóstico de ejecución síncrona de Axiu

Compara el trabajo que Axiu ejecuta hasta que termina cada acción, incluidas las mutaciones síncronas del DOM. El script despacha clics programáticos sin esperar `requestAnimationFrame`, layout, `Paint` ni `Commit` entre acciones. Los resultados son tiempos transcurridos en el navegador local. El runner y el WGM oficial de CPU se mantienen separados.

## Ejecutar una comparación

Desde la raíz del repositorio, usa Python 3.10 o posterior, el Node del proyecto, `webdriver-ts` compilado con sus dependencias, Chrome en `/usr/bin/google-chrome` y una sesión Linux con `systemd --user` y cgroup v2. Pasa dos bundles ESM autocontenidos de confianza y una ruta de salida nueva cuyo directorio padre ya exista. El runner copia los bundles y registra sus SHA-256.

```sh
bench=frameworks/keyed/axiu/bench-sync
python3 "$bench/run.py" inventory tmp/inventario-mi-cambio CONTROL_INVENTARIO.js VARIANTE_INVENTARIO.js
python3 "$bench/run.py" table tmp/tabla-mi-cambio CONTROL_TABLA.js VARIANTE_TABLA.js
```

Para preparar los bundles de inventario, compila la misma vista con cada copia del framework, incluidas las dependencias de su compilador. El script usa `ax-for` y el compilador de Axiu en las copias actuales, o `k-for` y el compilador original en una copia histórica de KumoDOM. Cada ruta de salida debe ser nueva. Si el cambio usa un flag, conserva la misma fuente y compila con el flag apagado y encendido.

```sh
node "$bench/build-inventory.mjs" RUTA_FRAMEWORK_CONTROL tmp/build-inventario-control
node "$bench/build-inventory.mjs" RUTA_FRAMEWORK_VARIANTE tmp/build-inventario-variante
```

Usa el `inventory.js` de cada salida en la primera comparación. Para la tabla, ejecuta `npm run build-prod` en cada copia del framework y pasa sus respectivos `dist/main.js` a la segunda. El diagnóstico de tabla usa el HTML y CSS del checkout donde se ejecuta el runner.

Agrega `--smoke` para validar las dos entradas, las operaciones y el reporte con dos pares por contraste. Ese modo no permite sacar conclusiones de rendimiento. La campaña normal reúne 20 pares A/B y 20 A/A, con ambos órdenes balanceados y Chrome nuevo por corrida. El script ejecuta los casos en serie, verifica el sandbox y aplica 1 GB decimal por caso sin swap. Ante una falla, consulta el log que indica el script y usa una ruta nueva para reintentar.

Para contrastar con las referencias, conserva el HTML real de cada implementación y declara cuál corresponde a cada archivo. Por ejemplo, desde la raíz:

```sh
python3 "$bench/run.py" table tmp/tabla-vanilla \
  frameworks/keyed/vanillajs/src/Main.js frameworks/keyed/axiu/dist/main.js \
  --control-page vanillajs
```

Usa `--control-page inferno` con el bundle de Inferno. `--candidate-page` admite las mismas referencias del otro lado. En contrastes posteriores del mismo diagnóstico y entorno, `--ab-only` conserva los 20 pares A/B y omite el control de ruido A/A.

## Operaciones de inventario

La vista monta 1,800 equipos. Cada ciclo mantiene este orden y comprueba en paridad que las mutaciones esperadas ya ocurrieron al volver de cada acción.

| Operación | Qué hace | Peso en el WGM |
| --- | --- | ---: |
| `refresh` | Clic que recibe y aplica cambios en 11 filas | 1 |
| `select` | Cambia de vista sin escrituras pendientes | 1 |
| `private-feed` | Recibe cambios de 2 filas privadas, sin publicarlos todavía | Fuera del WGM |
| `apply-private` | Publica los cambios privados por `app.update()` | 1 |
| `opaque-feed` | Recibe cambios del proveedor externo, sin publicar en el DOM | Fuera del WGM |
| `apply-opaque` | Cambia de vista y aplica los cambios externos | 1 |

La campaña normal usa 12 ciclos de calentamiento y 36 medidos por corrida. `sequence` mide el tiempo de las seis acciones juntas e incluye el costo de instrumentarlas. Se reporta aparte del WGM y no resulta de sumar medianas.

## Operaciones de la tabla

Las cargas siguen los tamaños del [runner Puppeteer de este checkout](../../../../webdriver-ts/src/benchmarksPuppeteer.ts#L39-L296). Se mide un clic por operación y ciclo. La preparación, como establecer una selección previa, permanece fuera de los intervalos. Los sufijos de los IDs oficiales identifican los casos, pero no imponen sus repeticiones ni su preparación al diagnóstico.

La comprobación de paridad conserva la tabla visible. Solo la medición la oculta mediante CSS externo al bundle. Las marcas rodean el clic y cualquier evento de layout, actualización de estilos o pintura que coincida en ese hilo invalida la corrida. Esto excluye la presentación del cuadro. El diagnóstico sigue contando las llamadas síncronas del framework a las API del DOM.

| Caso | Operación cronometrada |
| --- | --- |
| `01_run1k` | Crear 1,000 filas desde vacío |
| `02_replace1k` | Reemplazar las 1,000 filas por otras 1,000 |
| `03_update10th1k_x16` | Actualizar cada décima fila de 1,000 |
| `04_select1k` | Cambiar la selección de la quinta a la segunda fila de 1,000 |
| `05_swap1k` | Intercambiar las filas en las posiciones 2 y 999 de 1,000 |
| `06_remove-one-1k` | Retirar la cuarta fila de una tabla de 1,000 |
| `07_create10k` | Crear 10,000 filas desde vacío |
| `08_create1k-after1k_x2` | Anexar 1,000 filas a una tabla de 1,000 |
| `09_clear1k_x8` | Vaciar una tabla de 1,000 |

La campaña normal usa 2 ciclos de calentamiento y 8 medidos por corrida. El diagnóstico da peso `1` a cada operación. Esta matriz no incluye las suites oficiales de memoria o arranque.

## Leer la salida

`inputs.json` guarda el orden previsto, los pesos y las huellas de entrada. `summary.json` contiene las medianas por corrida en microsegundos, la razón variante/control por par, el WGM, el intervalo intercuartílico y el WGM por orden. Un factor menor que `1×` significa menor tiempo. A/A usa el control en ambos lados y estima la variación del entorno. Los ciclos de una corrida estiman su mediana. La muestra independiente es el par.

`boot` se reporta solo: cubre desde el inicio de la evaluación del módulo hasta que termina el montaje síncrono, sin descarga ni espera al cuadro. Si una mediana es cero a la resolución de la traza, se conserva la observación y se omite el factor agregado incompleto, sin sustituir ese cero por un valor artificial. Los logs también registran los controles de cgroup de cada caso.
