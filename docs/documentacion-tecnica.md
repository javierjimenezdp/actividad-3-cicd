# Documentación técnica · Actividad 3

**Javier David Jiménez Plata** · Universidad de La Sabana

## Alcance

La primera fase del proyecto deja configurados dos pipelines para NotifyQA Lab. GitHub Actions valida cambios de código. Jenkins construye y prepara para publicación dos imágenes, una para el frontend y otra compartida por la API y el simulador. El despliegue en Kubernetes, los conectores de seguridad y el monitoreo se abordarán en las siguientes fases.

```mermaid
flowchart LR
    A[Push o pull request] --> B[GitHub Actions]
    B --> C[Instalación, análisis, pruebas y build]
    C --> D[Operador comprueba CI del commit de main]
    D --> E[Jenkins clona y construye]
    E --> F[Docker Hub si se habilita la publicación]
```

## Integración continua con GitHub Actions

| Etapa | Herramienta y resultado |
| --- | --- |
| Obtener código | Checkout de la revisión del evento. En un PR se comprueba el resultado de la integración con la rama destino. |
| Configurar entorno | Runner Ubuntu 24.04 y Node.js 24.18.0. La caché de npm se basa en el archivo de bloqueo. |
| Instalar dependencias | `npm ci --no-audit` instala las versiones bloqueadas en `package-lock.json`. |
| Analizar el código | ESLint detecta problemas de calidad y errores de uso sin ejecutar la aplicación. |
| Ejecutar pruebas | Vitest verifica reglas de notificación, persistencia SQLite, contratos HTTP y dependencias entre capas. |
| Comprobar tipos y compilar | TypeScript verifica tipos y Vite genera el frontend. |

El workflow [ci.yml](../.github/workflows/ci.yml) escucha `push` y `pull_request` sin filtros de ramas o rutas. Las etapas se ejecutan en orden. Si un comando falla, el job queda en rojo y las etapas siguientes se omiten. El token del workflow tiene permiso de lectura del código y el checkout deshabilita la persistencia de credenciales Git.

## Entrega continua con Jenkins

| Stage | Entrada | Resultado |
| --- | --- | --- |
| Clonar repositorio | Configuración SCM del job | Directorio de trabajo y SHA del commit |
| Construir imágenes Docker | Código y Dockerfiles | `notifyqa-web:<sha>` y `notifyqa-services:<sha>` en el agente |
| Publicar imágenes en Docker Hub | Imágenes, namespace y credencial | Dos etiquetas del mismo SHA en el registro |

El [Jenkinsfile](../Jenkinsfile) usa Pipeline declarativo para versionar las etapas junto al código. Docker construye artefactos portables y Docker Hub permite distribuirlos a los nodos de Kubernetes en una fase posterior. Las dos imágenes reutilizan los Dockerfiles de la aplicación. La API y el simulador comparten la imagen de servicios y seleccionan su comando por separado. Nginx sirve el frontend y reenvía rutas de la API al servicio `api`.

### Configurar el job

1. Configure un agente Linux con la etiqueta `docker-linux`, Git, Docker CLI y acceso funcional a un motor Docker. Instale los plugins Pipeline, Git, Credentials Binding y Timestamper.
2. Cree un job de tipo **Pipeline**, seleccione **Pipeline script from SCM** y configure Git con el URL del repositorio, la rama `*/main` y la ruta `Jenkinsfile`. Para un repositorio privado, configure una credencial de lectura de GitHub en el job.
3. Ejecute una primera compilación con **PUBLICAR** desactivado para comprobar el clonado y la construcción.
4. Para publicar, cree `notifyqa-web` y `notifyqa-services` en Docker Hub y registre una credencial **Username with password** con ID `dockerhub-credentials`. Use un token de Docker Hub con acceso de escritura a ambos repositorios como contraseña.
5. Verifique el CI del commit de `main` que Jenkins va a construir, active **PUBLICAR** e indique **DOCKERHUB_NAMESPACE**. Confirme que ambas etiquetas iguales al SHA aparezcan en Docker Hub.

El operador coordina CI y CD manualmente. El Jenkinsfile usa un directorio temporal para la configuración de Docker durante la publicación y lee el token desde el entorno por entrada estándar. Si falla el segundo push, la primera imagen podría quedar publicada. Reejecute el mismo commit y compruebe las dos etiquetas antes de consumirlas juntas.

## Verificación y entrega

Desde la raíz del repositorio, se pueden repetir las comprobaciones de CI con Node.js 24.18.0.

```sh
npm ci --no-audit
npm run lint
npm run test:unit
npm run test:integration
npm run test:architecture
npm run build
```

Las comprobaciones locales, los enlaces de ejecución y las capturas se registran en el [índice de evidencias](evidencias/README.md).

## Referencias

- [GitHub Docs · Compilar y probar Node.js](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs)
- [Jenkins · Sintaxis de Pipeline](https://www.jenkins.io/doc/book/pipeline/syntax/)
- [Jenkins · Manejo de credenciales en un Jenkinsfile](https://www.jenkins.io/doc/book/pipeline/jenkinsfile/#handling-credentials)
- [Jenkins · Docker con Pipeline](https://www.jenkins.io/doc/book/pipeline/docker/)
