# Evidencias de ejecución

## GitHub Actions

La [ejecución 46218484459](https://github.com/javierjimenezdp/actividad-3-cicd/actions/runs/46218484459) se inició automáticamente por un `push` a `main`. GitHub registró el resultado **success** para el commit `1bf6ffe39ca69989028f37f31e2fd5dffa208a77`.

El [pull request de verificación](https://github.com/javierjimenezdp/actividad-3-cicd/pull/1) activó la [ejecución 46218742168](https://github.com/javierjimenezdp/actividad-3-cicd/actions/runs/46218742168) por el evento `pull_request`. GitHub registró **success** y el PR se integró en `main`.

En el push pasaron un archivo de pruebas unitarias, dos de integración y uno de arquitectura. ESLint y la compilación de Vite también pasaron. La primera ejecución del historial corresponde al commit de inicialización que contenía únicamente el workflow. El push con el código completo completó todas las etapas.

![Captura de la salida de GitHub CLI para la ejecución exitosa de main](github-actions-push.png)
