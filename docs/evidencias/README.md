# Evidencias de ejecución

## GitHub Actions

La [ejecución 46218484459](https://github.com/javierjimenezdp/actividad-3-cicd/actions/runs/46218484459) se inició automáticamente por un `push` a `main`. GitHub registró el resultado **success** para el commit `1bf6ffe39ca69989028f37f31e2fd5dffa208a77`.

El [pull request de verificación](https://github.com/javierjimenezdp/actividad-3-cicd/pull/1) activó la [ejecución 46218742168](https://github.com/javierjimenezdp/actividad-3-cicd/actions/runs/46218742168) por el evento `pull_request`. GitHub registró **success** y el PR se integró en `main`.

En el push pasaron un archivo de pruebas unitarias, dos de integración y uno de arquitectura. ESLint y la compilación de Vite también pasaron. La primera ejecución del historial corresponde al commit de inicialización que contenía únicamente el workflow. El push con el código completo completó todas las etapas.

![Captura de la salida de GitHub CLI para la ejecución exitosa de main](github-actions-push.png)

## Verificación local de CI

Con Node.js 24.18.0 se repitieron la instalación, el análisis estático, las suites y el build. Pasaron **26 pruebas** (14 unitarias, 10 de integración y 2 de arquitectura).

## Jenkins

El build **#1** del job `actividad-3-cd` terminó con **SUCCESS** en Jenkins 2.580.3. La instancia local clonó una copia Git de `main` y construyó las dos imágenes con el SHA `09d5db07e5b4b010d3baa9900158a12035880306` como etiqueta.

| Imagen local | ID de imagen Docker |
| --- | --- |
| `notifyqa-web` | `sha256:a1b14da5f3a528a29fb02a5b6392f3753abaf6c68aebd7c0961f89154db946cc` |
| `notifyqa-services` | `sha256:46666c867a8cc91efde1ca7b5a8fb865ae758c332110369d2adc532b92b45c0a` |

Durante esta prueba, `PUBLICAR=false` dejó desactivada la etapa **Publicar imágenes en Docker Hub**. La [documentación técnica](../documentacion-tecnica.md#configurar-el-job) detalla los parámetros y la credencial para habilitarla.

![Jenkins durante la construcción Docker](jenkins-en-ejecucion.png)

![Resultado del job de Jenkins con la publicación desactivada](jenkins-resultado.png)
