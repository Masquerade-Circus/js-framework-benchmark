# Geometría del cambio: seis ideas para KumoDOM

**Estado: ideación.** Estas ideas exploran cómo un framework declarativo con clave puede descubrir qué partes de la vista cambian, recolocar el DOM y organizar sus registros. Amplían la [propuesta de vista y compilación](COMPILACION-Y-VISTA.md) sin adoptar una arquitectura, una API o un modelo de estado nuevo. Los ejemplos cuentan operaciones o ilustran propiedades matemáticas. No son mediciones de rendimiento.

## Puntuación de alcance e impacto global

La nota combina dos preguntas: **¿en cuántas familias de aplicaciones se repite el problema?** y **¿cuánto trabajo podría omitir la idea, contando también lo que cuesta descubrir el cambio o mantener un índice?** Es una valoración cualitativa del potencial para un framework de uso general. No pondera las operaciones de js-framework-benchmark ni significa que una idea de `4/5` gane a otra de `3/5` en todas las cargas.

| Nota | Lectura |
| --- | --- |
| 5 | Alcance transversal y potencial para cambiar cuánto trabajo crece con el tamaño de la vista. |
| 4 | Aplicación amplia, con un beneficio importante bajo patrones de carga identificables. |
| 3 | Beneficio potencial alto en una familia de problemas concreta. |
| 2 | Uso exploratorio o especializado. La aportación directa al motor aún no está clara. |
| 1 | Escasa aplicación directa como mecanismo de un framework general. |

| Idea | Nota | Alcance e impacto fuera del benchmark |
| --- | ---: | --- |
| [1. Compilar la diferencia de la vista](#diferencia) | **5/5** | Sirve para selección, filtros, valores derivados y condiciones en tablas, formularios y paneles. Puede sustituir un recorrido por trabajo proporcional a los enlaces afectados. Su alcance depende de qué expresiones y cambios pueda conocer el motor. |
| [2. Actualizar la frontera de una región](#frontera) | **3/5** | Puede ahorrar mucho en editores, mapas, cuadrículas y filtros por rangos. Requiere una región con estructura conocida y un acceso a sus miembros que no obligue a recorrer el universo. |
| [3. Agrupar dependencias con una ultramétrica](#ultrametrica) | **4/5** | Permite descartar ramas en formularios, editores y vistas compuestas. Ayuda cuando los cambios suelen concentrarse en pocos ámbitos y la jerarquía sigue esa localidad. |
| [4. Descubrir grupos con geometría hiperbólica](#hiperbolica) | **2/5** | Tiene un uso claro como hipótesis de visualización y agrupación. La calidad del mapa y su utilidad frente a agrupar por dueño o por cambios compartidos aún son desconocidas para KumoDOM. |
| [5. Medir el costo de reordenar el DOM](#reordenamiento) | **3/5** | Encaja en editores, tableros y listas reordenables. El modelo ponderado aporta más donde se mezclan raíces con costos muy distintos. Para movimientos conocidos y homogéneos suele bastar una ruta más simple. |
| [6. Separar identidad, orden y almacenamiento](#arquetipos) | **4/5** | Es un principio reutilizable para listas, árboles y componentes repetidos. El almacenamiento por columnas es una opción adicional para cargas que procesan pocos campos por lote. |

**Prioridad conceptual:** la idea **1** tiene el mayor alcance y potencial. Cambia la pregunta de «¿cómo evalúo cada enlace?» a «¿qué enlaces pueden cambiar?». Las ideas **3** y **6** son las más genéricas después de ella. La **3** organiza cómo localizar trabajo y la **6** evita que un cambio de orden obligue a mudar registros internos. La **2** puede igualar el impacto de la primera en interfaces espaciales, aunque aplica a menos casos.

La [evaluación de viabilidad en KumoDOM](VIABILIDAD-DEL-MOTOR.md) desarrolla las tres primeras del ranking: **1, 3 y 6**.

<a id="diferencia"></a>

## 1. Compilar la diferencia de la vista

La transformación de JSX podría deducir los destinos que cambian a partir de ciertas expresiones, en vez de emitir únicamente el escritor que aplica su resultado. Con claves únicas y una colección sin otros cambios, pasar `row.id === selectedId` de `7` a `42` deja como máximo dos destinos montados: el de la clave anterior y el de la nueva. La aplicación conserva un solo ID de selección. La expresión de vista contiene la relación que permite omitir el resto.

Si `row.score >= threshold` pasa de un umbral de `100` a `103` y los puntajes permanecen iguales, solo las filas con puntuación en `[100, 103)` cambian de resultado. Con un índice ordenado adecuado, consultar el intervalo cuesta `O(log n + k)`, donde `k` es el número de candidatos. Esa cota cubre encontrarlos. El mantenimiento del índice, la resolución de los destinos y las mutaciones del DOM tienen costos propios.

Si también cambian puntajes, el motor necesita considerar ambos cambios respecto de la misma vista aplicada. Las expresiones opacas o con dependencias no rastreadas quedan fuera de la especialización: conocer un candidato no equivale a demostrar un cambio efectivo. [DBSP](https://doi.org/10.1007/s00778-025-00922-y) y [Enzyme](https://doi.org/10.1145/3788853.3803098) inspiran la idea desde el mantenimiento incremental de vistas de datos. No establecen que trasladar sus algoritmos al DOM produzca una mejora.

<a id="frontera"></a>

## 2. Actualizar la frontera de una región

En una cuadrícula de **100 × 100** celdas, un pincel de **40 × 20** desplazado una celda a la derecha deja 20 celdas fuera e incluye otras 20. Si ambas posiciones caben en la cuadrícula, sus regiones anterior y nueva comparten `39 × 20 = 780` celdas. La diferencia simétrica contiene:

$$
|A \triangle B| = 800 + 800 - 2(780) = 40.
$$

Si la vista solo indica pertenencia al pincel y se puede acceder directamente a cada celda por coordenada, basta actualizar esas **40 celdas**. La misma propiedad sirve para rangos de fechas y filtros de dos dimensiones. En lugar de comparar toda la región, el motor puede enumerar qué entró y qué salió.

La variante inspirada en el [descarte de videojuegos](https://docs.godotengine.org/en/stable/tutorials/performance/optimizing_3d_performance.html) agrupa elementos en cajas envolventes. Si la caja de un grupo no intersecta ninguna región afectada, el grupo puede descartarse para esa consulta. Las cajas pueden definirse en coordenadas del estado, como precio y fecha, sin leer layout. Si las cajas se solapan mucho, devuelven demasiados candidatos. Estar fuera de pantalla, por sí solo, no permite omitir una actualización requerida por el contrato de la vista.

<a id="ultrametrica"></a>

## 3. Agrupar dependencias con una ultramétrica

Dos enlaces pueden estar lejos en el DOM y compartir un dueño lógico. El resumen de errores de un formulario y sus campos son un ejemplo. Agrupar por regiones de dependencia permite navegar por los ámbitos que pueden cambiar, con independencia de dónde se monten sus nodos.

Para dos hojas distintas con direcciones jerárquicas, sea $p(x,y)$ la longitud de su prefijo común. La distancia $d(x,y)=2^{-p(x,y)}$, con $d(x,x)=0$, es una ultramétrica. Cumple $d(x,z)\leq\max(d(x,y),d(y,z))$ porque el prefijo que comparten los dos primeros pares se conserva al comparar sus extremos. Se pueden usar los prefijos como direcciones sin calcular distancias en el runtime.

En un árbol con cuatro ramas por nivel y siete niveles de aristas hay $4^7=16\,384$ hojas. Si ya se conocen ocho hojas afectadas, sus rutas juntas abarcan a lo sumo $1+4+6\times8=53$ nodos, incluidas las hojas y la raíz. La cifra cuenta la unión de las rutas, no el costo de descubrir las hojas afectadas ni de mantener el árbol.

La jerarquía ayuda si las dependencias respetan los ámbitos o si el motor puede representar las dependencias cruzadas. Un cambio global de idioma que llega a todas las ramas no se vuelve pequeño por pasar por un árbol. Para un destino exacto en una lista plana, una búsqueda por clave es una referencia más simple.

<a id="hiperbolica"></a>

## 4. Descubrir grupos con geometría hiperbólica

En el disco de Poincaré de curvatura $-1$, para dos puntos sobre el mismo radio con coordenadas euclidianas $r_1,r_2\in[0,1)$, la distancia es:

$$
d(r_1,r_2)=2\left|\operatorname{atanh}(r_2)-\operatorname{atanh}(r_1)\right|.
$$

De `0` a `0.1` la distancia hiperbólica es aproximadamente **0.201**. De `0.8` a `0.9` es **0.747**, unas **3.72 veces** mayor pese a medir lo mismo en la coordenada euclidiana. Esto ilustra cómo el disco permite separar ramas que parecen amontonadas cerca del borde del dibujo.

Una representación como la de [Nickel y Kiela](https://arxiv.org/abs/1705.08039) inspira un mapa del grafo de dependencias de la vista. El mapa podría mostrar que un cambio aparentemente local llega a ramas distantes o sugerir que el motor guarde juntos enlaces que suelen invalidarse en el mismo cambio. La cercanía serviría para sugerir agrupaciones o para inspección visual. La omisión de trabajo seguiría exigiendo dependencias verificables. Si agrupar por dueño o por frecuencia de cambios compartidos da el mismo resultado con menor costo, el mapa se queda como herramienta de visualización.

<a id="reordenamiento"></a>

## 5. Medir el costo de reordenar el DOM

Intercambiar las posiciones `1` y `998` invierte $2(998-1)-1=1\,993$ pares. Ese conteo mide los intercambios adyacentes necesarios. En un tramo de hermanos de una raíz por entrada, la misma permutación admite dos recolocaciones de nodo. La métrica útil depende de qué operación permite el motor.

Para pasar de `[A, B, C, D]` a `[B, C, D, A]` basta mover `A`. Si mover `A` cuesta `10` unidades y mover cualquiera de las otras raíces cuesta `1`, cuesta menos dejar `A` quieta y mover las otras tres. Para un reordenamiento puro del mismo conjunto de raíces, con costos fijos, aditivos y no negativos por raíz y una operación que recoloca una sola raíz, el objetivo es dejar quieta una **subsecuencia creciente de peso máximo**. Se ahorra el peso de las raíces retenidas en orden, no necesariamente el mayor número de movimientos.

Los pesos del ejemplo son hipotéticos. En un navegador, el costo de un movimiento puede depender de la secuencia y del layout. Las restricciones observables, como conservar foco cuando el contrato lo requiera, delimitan los planes válidos antes de comparar costos. El ejemplo ponderado amplía el espacio de ideas y no cambia la [preferencia inicial por movimientos directos y un respaldo sencillo](CAPACIDADES.md#optimizacion-interna-del-motor). Los trabajos de 2025 sobre [edición ponderada de árboles](https://doi.org/10.1145/3717823.3718116) y [edición dinámica de árboles](https://doi.org/10.1109/focs63196.2025.00041) aportan otros modelos de edición. El DOM con clave ya conoce algunas correspondencias que esos problemas generales deben descubrir.

<a id="arquetipos"></a>

## 6. Separar identidad, orden y almacenamiento

Los arquetipos de [Unity Entities](https://docs.unity3d.com/Packages/com.unity.entities@1.0/manual/concepts-archetypes.html) agrupan instancias de la misma forma y organizan sus componentes por columnas. En KumoDOM, una familia de bloques compilados podría compartir el código y agrupar referencias por clase de enlace. Un lote que solo actualiza texto podría recorrer referencias a `Text` sin recorrer también el estado de eventos y de selección.

La parte general de la idea es separar qué instancia representa una clave en su ámbito, dónde aparece en el orden de hermanos y en qué posición se guarda su registro. Recolocar una instancia en el DOM no obliga a mover su registro. Compactar el almacenamiento tampoco obliga a tocar el DOM. Las columnas son una forma de aprovechar esa separación, no un requisito. Si la carga suele tocar una instancia a la vez y usar todos sus campos, un registro pequeño por instancia evita la indirección de varias columnas. Los ahorros de memoria, asignaciones o localidad en JavaScript quedan como hipótesis.

## Qué cambiaría la valoración

La compilación de diferencias perdería prioridad si las vistas representativas dependieran principalmente de expresiones opacas, cambios globales o candidatos dispersos cuya localización cuesta tanto como un recorrido. La agrupación jerárquica pierde valor si los cambios cruzan casi todos los ámbitos. El almacenamiento especializado pierde valor si la separación introduce más indirecciones de las que ahorra. En cambio, si la carga principal es un editor espacial o un tablero de grandes rangos, la diferencia de regiones gana peso. Esa distinción mantiene separada la utilidad global de la utilidad en un dominio específico.

## Fuentes

- Mantenimiento incremental: [DBSP, *The VLDB Journal*, 2025](https://doi.org/10.1007/s00778-025-00922-y) y [Enzyme, SIGMOD Companion, 2026](https://doi.org/10.1145/3788853.3803098).
- Geometría y videojuegos: [*Poincaré Embeddings for Learning Hierarchical Representations*, 2017](https://arxiv.org/abs/1705.08039) y [Godot, optimización 3D](https://docs.godotengine.org/en/stable/tutorials/performance/optimizing_3d_performance.html).
- Edición de árboles: [Nogler et al., STOC 2025](https://doi.org/10.1145/3717823.3718116) y [Das et al., FOCS 2025](https://doi.org/10.1109/focs63196.2025.00041).
- Almacenamiento por arquetipos: [Unity Entities, *Archetypes concepts*](https://docs.unity3d.com/Packages/com.unity.entities@1.0/manual/concepts-archetypes.html).
