# Actividad 3 · Laboratorio CI/CD con NotifyQA Lab

**Javier David Jiménez Plata** · Maestría en Ingeniería de Software · Universidad de La Sabana

NotifyQA Lab es una aplicación web para registrar notificaciones de prueba y consultar su estado contra un proveedor simulado. El repositorio contiene la interfaz React, la API y el simulador en TypeScript, las pruebas y los archivos de los dos pipelines.

## Flujo CI/CD

1. **GitHub Actions** ejecuta la integración continua con cada `push` o `pull_request`. Instala dependencias con `npm ci`, ejecuta ESLint, prueba la lógica, los contratos de integración y las dependencias entre capas, y compila la interfaz.
2. **Jenkins** toma una revisión de Git, construye las imágenes de la interfaz y los servicios, y puede publicarlas en Docker Hub. El operador verifica que el commit de `main` tenga CI verde antes de habilitar la publicación.
3. Ambos artefactos reciben el SHA completo del commit como etiqueta. Esta fase termina en el registro de imágenes. Kubernetes, controles adicionales de seguridad y monitoreo corresponden a las fases siguientes.

| Recurso | Contenido |
| --- | --- |
| [Workflow de CI](.github/workflows/ci.yml) | Eventos, instalación, pruebas y compilación |
| [Jenkinsfile](Jenkinsfile) | Clonado, construcción y publicación |
| [Guía de ejecución](GUIA-DE-EJECUCION.md) | Instalación, pasos en VS Code y resultados esperados |
| [Evidencias paso a paso](Evidences/README.md) | Capturas por criterio de la rúbrica y recorrido E2E |
| [Documentación técnica](docs/documentacion-tecnica.md) | Decisiones, configuración, validaciones y evidencias |
| [Evidencias](docs/evidencias/README.md) | Capturas y resultados registrados |

## Ejecutar la aplicación localmente

Use Node.js **24.18.0** y npm **11.16.0** desde la raíz del repositorio.

```sh
npm ci --no-audit
npm run dev
```

Abra el [dashboard local](http://127.0.0.1:4310). La API usa el puerto 4300 y el simulador el 4301. En otra terminal, `npm run ready` verifica los servicios y `npm run stop` detiene la demo.
