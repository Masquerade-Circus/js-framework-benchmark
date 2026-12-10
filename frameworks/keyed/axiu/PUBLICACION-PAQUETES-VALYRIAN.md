# Publicación de los paquetes independientes de Valyrian.js

Preparar los **13 paquetes nuevos** a partir de una plantilla. Cada paquete tendrá un repositorio público propio en GitHub para issues y PR, y una publicación propia en npm con versión inicial `1.0.0`. Los repositorios individuales serán la fuente del código. Un workspace temporal permite probarlos juntos aunque algunas dependencias todavía no existan en npm.

El [inventario de nombres](MODULOS-VALYRIAN-NOMBRES.md#alcance-y-nombres-propuestos) define qué se extrae. `dragonbinder` conserva su paquete público y recibirá mejoras basadas en `flux-store`. `pulsestore` sigue fuera del lote. El mantenedor publica cada paquete manualmente y siempre directo a `latest`, cuando el paquete y sus dependencias estén listos.

## 1. Preparar cada repositorio

Usar un inventario con el nombre npm, la ruta de origen, el repositorio de GitHub, las dependencias y el nombre global UMD de cada paquete. La plantilla genera los archivos comunes. Antes de publicar, verificar el nombre exacto en npm, el destino en GitHub y los permisos. Una consulta sin coincidencias no reserva el nombre.

| Pieza | Qué debe incluir |
| --- | --- |
| `package.json` | `name`, `version: "1.0.0"`, `repository`, `bugs`, `license`, `exports`, tipos, dependencias de ejecución y `files` para incluir `src/` y `dist/`. |
| Palabras clave y autoría | En `package.json`, incluir `keywords` con términos específicos de la función del paquete y `author` con el nombre de la persona o del equipo que lo desarrolló. Agregar un enlace público o correo de contacto solo si se autorizó su publicación. Usar `contributors` para acreditar a otras personas cuando corresponda. |
| Código y pruebas | Implementación en `src/**/*.ts` y pruebas en `tests/**/*.test.ts` con `bun:test`. Trasladar las pruebas existentes que cubran la lógica extraída. |
| Scripts | `test` ejecuta `bun test`, `build` ejecuta `bun run scripts/build.ts` y `release` ejecuta `release-it`. |
| Herramientas | TypeScript, esbuild, Rollup y `release-it`, con versiones fijadas en el lockfile. Fijar también las versiones de Node y Bun que se usen para preparar el lote. |
| `README.md` y licencia | Instalación, un ejemplo funcional, API, entornos compatibles, uso del UMD y del código TypeScript, y los comandos de build y pruebas para contribuir. Conservar los avisos de licencia del código trasladado. |

Extraer la lógica sin dependencias del núcleo de Valyrian.js. Mantener los adaptadores de renderizado y directivas en el framework. Declarar las dependencias reales en cada manifiesto. Los enlaces del workspace son solo para desarrollo y no deben llegar al tarball.

## 2. Compilar y declarar las entradas públicas

| Entrada | Formato y destino |
| --- | --- |
| `dist/index.js` | CommonJS, para `require("paquete")`. Si el manifiesto raíz usa `type: "module"`, declarar `type: "commonjs"` en `dist/package.json`. |
| `dist/index.mjs` | ESM, para `import` desde `"paquete"`. |
| `dist/index.min.js` | **UMD minificado**, con ramas para CommonJS, AMD y un global para `<script>` clásico cuando el paquete admita el navegador. |
| `src/index.ts` | Fuente TypeScript, expuesta como `paquete/source` para Bun y herramientas compatibles. El import habitual de Node usa el JavaScript compilado. |
| Declaraciones | Generar con `tsc --emitDeclarationOnly` y asociar a cada rama de `exports` declaraciones que coincidan con su formato. Comprobar la resolución con un consumidor TypeScript en ESM y otro en CommonJS. |

Usar esbuild para CommonJS y ESM. Generar el UMD con Rollup (`format: "umd"`) y minificar el resultado con esbuild. Definir el `name` global en Rollup. Si el UMD para navegador usa dependencias externas, definir su correspondencia en `output.globals` y documentar su orden de carga. `noderuntime` también genera su UMD, pero requiere Node por APIs como `AsyncLocalStorage`.

## 3. Configurar `release-it`

Usar esta base en `.release-it.json` de cada repositorio:

```json
{
  "hooks": {
    "before:bump": ["bun run build", "bun run test"]
  },
  "git": {
    "requireCleanWorkingDir": false,
    "tagName": "v${version}"
  },
  "npm": {
    "publish": true,
    "tag": "latest"
  }
}
```

El hook ejecuta el build y las pruebas antes del bump. Si falla un comando, detener la publicación. `requireCleanWorkingDir: false` permite los cambios del build. Empezar desde un checkout limpio e ignorar `dist/` y los `.tgz` en Git. Incluir `dist/` expresamente en `files` para que npm sí lo empaquete.

En el primer lanzamiento, usar `--no-increment` para conservar el `1.0.0` que ya figura en el manifiesto. `--no-git.commit` omite el commit de versión. `release-it` aún puede crear y subir la etiqueta Git según su configuración, por lo que el repositorio debe tener un remoto y una rama de seguimiento.

## 4. Verificar cada paquete antes de publicarlo

1. **Compilar y probar.** Preparar primero las dependencias. Ejecutar `bun run build` y `bun run test` en el repositorio del paquete.
2. **Empaquetar el candidato.** Revisar el contenido con `npm pack --dry-run` y generar el `.tgz` con `npm pack --json`. Registrar el commit de origen, la versión, el archivo y su integridad. Si cambia el contenido del candidato, volver a empaquetarlo y probarlo.
3. **Instalar el `.tgz` con sus dependencias en un proyecto limpio fuera del workspace.** Probar una operación real desde `import`, `require` y la entrada TypeScript. Comprobar los tipos. Verificar la API del UMD en CommonJS y AMD donde el entorno lo permita. Para los paquetes de navegador, comprobar el global desde un `<script>` clásico con sus dependencias cargadas. Probar `noderuntime` en Node. Cuando distintos consumidores deban compartir estado, verificar que no usen copias aisladas del mismo módulo.

Cuando el paquete pase esas comprobaciones y sus dependencias requeridas estén disponibles en npm, el mantenedor puede publicarlo en `latest` sin esperar a los paquetes que aún se estén preparando.

## 5. Publicar manualmente un paquete

Ejecutar `release-it` en una terminal interactiva, desde el repositorio del paquete elegido y sin `--ci`. El mantenedor confirma la publicación de ese paquete. Los scripts pueden preparar el build y ejecutar las pruebas, pero ni un script general, ni CI, ni un push o tag deben iniciar publicaciones automáticamente.

Usar el orden que determinen los manifiestos finales. Con las dependencias propuestas, el orden inicial es:

| Orden | Paquetes |
| --- | --- |
| 1 | `cued`, `entrusted`, `kitbag`, `numeraire` |
| 2 | `netsignal`, `staytuned`, `noderuntime`, `ferre`, `elvenpath`, `glossarium`, `unfilled` |
| 3 | `reclaimer`, `doover` |
| Al final | La versión de `valyrian.js` que integra el lote |

Pasar a `release-it` el `.tgz` que ya se probó. El hook vuelve a ejecutar build y pruebas, pero la publicación usa ese archivo en lugar de volver a empaquetar el directorio. Por ejemplo, desde el repositorio de `cued`, con el tarball verificado en `artifacts/`:

```sh
npm run release -- --no-increment --no-git.commit --npm.publishPath=./artifacts/cued-1.0.0.tgz
npm view cued@1.0.0 version dist.integrity
npm view cued dist-tags.latest
```

Después de confirmar la publicación, comprobar que el registro devuelve `1.0.0`, que la integridad coincide con la anotada al empaquetar y que `latest` apunta a esa versión. Instalar la versión exacta desde npm y comprobar que funciona con sus dependencias.

## 6. Verificar la integración y publicar Valyrian.js

Una vez publicados los paquetes, instalar juntos los `1.0.0` exactos desde npm en un proyecto limpio. Probar la integración con Valyrian.js, incluidas las rutas vigentes como `valyrian.js/tasks` y sus adaptadores, sin duplicar la implementación. Cuando pasen las comprobaciones, publicar `valyrian.js` manualmente al final, también directo a `latest`, y verificar sus reexportaciones desde npm.

Cada paquete queda disponible como instalación predeterminada desde su publicación. Si falla un paso, detener el avance, comprobar qué versiones llegaron al registro y reanudar solo las operaciones que falten. npm no permite publicar de nuevo la misma combinación de nombre y versión.

## Fuentes

- [Build de Valyrian.js](https://raw.githubusercontent.com/Masquerade-Circus/valyrian.js/4b1043497c45b2c588a90ec975a5be773c1c53e4/source.js), [generador UMD de Rollup](https://raw.githubusercontent.com/rollup/rollup/master/src/finalisers/umd.ts) y [formatos de esbuild](https://esbuild.github.io/api/#format).
- [Bun test](https://bun.sh/docs/test), [resolución de módulos en Bun](https://raw.githubusercontent.com/oven-sh/bun/main/docs/runtime/module-resolution.mdx) y [límite de TypeScript en dependencias de Node](https://nodejs.org/api/typescript.html#type-stripping-in-dependencies).
- [`release-it`: hooks y `--no-increment`](https://raw.githubusercontent.com/release-it/release-it/main/README.md), [opciones de Git](https://raw.githubusercontent.com/release-it/release-it/main/docs/git.md) y [paso de publicación que usa `npm.publishPath`](https://raw.githubusercontent.com/release-it/release-it/main/lib/plugin/npm/npm.js).
- [Publicación de tarballs y archivos incluidos en npm](https://raw.githubusercontent.com/npm/cli/latest/docs/lib/content/commands/npm-publish.md) y [etiquetas de distribución de npm](https://docs.npmjs.com/cli/v11/commands/npm-dist-tag/).
