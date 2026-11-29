# Evidencias de la Actividad 3

Usa este índice junto con la [guía de ejecución](../GUIA-DE-EJECUCION.md). Cada criterio de la rúbrica tiene su captura y una indicación de qué verificar. El [recorrido E2E](#recorrido-e2e-del-dashboard) muestra qué esperar al usar la aplicación de ejemplo.

## 01. Integración continua automática

Comprueba **Triggered via push** y **Success** en el resumen de la ejecución de `main`. El resumen muestra 14 pruebas unitarias, 10 de integración y 2 de arquitectura. [Ejecución en GitHub](https://github.com/javierjimenezdp/actividad-3-cicd/actions/runs/46220091662)

![Resumen del push exitoso en GitHub Actions](01-ci-push.png)

Abre el job **Verificar NotifyQA Lab**. Comprueba **Obtener código**, **Instalar dependencias**, las tres suites y la compilación. También se ejecutó ESLint.

![Pasos exitosos del job en GitHub Actions](01-ci-etapas.png)

En la segunda ejecución, verifica **Triggered via pull request** y **Success**. Los dos disparadores están en el [workflow CI](../.github/workflows/ci.yml). [Ejecución por pull request](https://github.com/javierjimenezdp/actividad-3-cicd/actions/runs/46218742168)

![GitHub Actions activado por el pull request 1](01-ci-pull-request.png)

## 02. Etapas del pipeline Jenkins

El build **#1** muestra en verde **Clonar repositorio** y **Construir imágenes Docker**. La publicación figura con **0 ms** porque se ejecutó con `PUBLICAR=false`. Las tres etapas están definidas en el [Jenkinsfile](../Jenkinsfile).

![Resultado de las etapas en Jenkins](02-jenkins-resultado.png)

La captura durante la ejecución muestra el clonado completado y la construcción en curso.

![Jenkins construyendo las imágenes](02-jenkins-en-ejecucion.png)

En el código, `docker login` usa una credencial de Jenkins y los dos comandos `docker push` envían las imágenes web y de servicios cuando se habilita la publicación.

![Código de la etapa de publicación en el Jenkinsfile](02-jenkins-publicacion.png)

## 03. Herramientas seleccionadas y justificadas

GitHub Actions ejecuta la CI junto al repositorio y responde a sus eventos. Jenkins versiona las etapas en el `Jenkinsfile`. Docker empaqueta la aplicación y Docker Hub ofrece el registro para distribuir las imágenes. La captura muestra la explicación y las entradas y salidas de cada etapa. [Documentación técnica](../docs/documentacion-tecnica.md)

![Justificación y configuración de Jenkins, Docker y Docker Hub](03-herramientas.png)

## 04. Documentación técnica

El documento en Markdown establece el alcance, describe el flujo CI/CD, vincula el código de configuración y explica cómo repetir las verificaciones. La captura corresponde a una vista renderizada del documento. [Documento técnico completo](../docs/documentacion-tecnica.md)

![Vista del documento técnico de la Actividad 3](04-documentacion-tecnica.png)

## 05. Repositorio organizado y accesible

La captura muestra la rama predeterminada y el listado de archivos de `main` consultado con GitHub CLI. Comprueba el código en `apps/` y `packages/`, las pruebas en `tests/`, los archivos de los pipelines y la documentación. El estado `PUBLIC` confirma que el repositorio de entrega se puede abrir sin invitación. [Repositorio de la Actividad 3](https://github.com/javierjimenezdp/actividad-3-cicd)

![Rama y archivos publicados en el repositorio de GitHub](05-repositorio-github.png)

## Archivos de configuración

En la captura, ubica los disparadores y pasos de CI a la izquierda, y las tres etapas y comandos de CD a la derecha. [Workflow completo](../.github/workflows/ci.yml) · [Jenkinsfile completo](../Jenkinsfile)

![Contenido del workflow CI y extracto de las etapas de Jenkins](06-archivos-configuracion.png)

## Recorrido E2E del dashboard

Las cuatro capturas fueron generadas por la prueba E2E de Chromium que registra una notificación y consulta su historial. La prueba usa datos sintéticos e identifica la notificación con un asunto generado para esa ejecución. Busca el mismo asunto del formulario en la tabla y en el detalle. Las demás filas pueden venir de pruebas ejecutadas en paralelo.

La suite pasó **4 de 4 pruebas**. Además de la aceptación y el historial, verificó los datos inválidos, la recuperación tras un fallo del proveedor y el filtro de notificaciones rechazadas.

1. **Abrir el dashboard.** El encabezado esperado es **Centro de notificaciones**.

   ![Dashboard al inicio de la prueba](e2e/01-dashboard.png)

2. **Completar el formulario.** Comprueba el destinatario de prueba, el asunto y el mensaje.

   ![Formulario con datos de prueba](e2e/02-formulario-completo.png)

3. **Enviar la notificación.** Aparecen **Notificación registrada.** y el estado **Aceptada** en la tabla.

   ![Notificación registrada y aceptada](e2e/03-notificacion-aceptada.png)

4. **Abrir el asunto.** El panel **Detalle e historial** muestra el contenido y **Envío 1**. La prueba también verificó una solicitud y una aceptación en el simulador.

   ![Detalle e historial del primer envío](e2e/04-detalle-e-historial.png)

## Correspondencia con los incisos de entrega

| Inciso | Capturas y archivos |
| --- | --- |
| a. Enlace al repositorio | [Repositorio y rama main](#05-repositorio-organizado-y-accesible) |
| b. Capturas de ambos pipelines | [GitHub Actions](#01-integración-continua-automática) · [Jenkins](#02-etapas-del-pipeline-jenkins) |
| c. Archivos de configuración | [Captura de ambos archivos](#archivos-de-configuración) · [CI](../.github/workflows/ci.yml) · [Jenkinsfile](../Jenkinsfile) |
| d. Documento PDF o Markdown | [Captura de documentación](#04-documentación-técnica) · [Markdown técnico](../docs/documentacion-tecnica.md) |
