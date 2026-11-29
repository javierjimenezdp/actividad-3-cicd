# Guía de ejecución · Actividad 3

**Javier David Jiménez Plata** · Universidad de La Sabana

NotifyQA Lab se desarrolló en la asignatura anterior como práctica de automatización QA. En esta actividad se reutiliza como aplicación web de ejemplo para demostrar integración continua con GitHub Actions y entrega continua con Jenkins. El dashboard envía notificaciones de prueba a un proveedor simulado. El alcance de esta actividad llega hasta la configuración de la publicación de imágenes. El despliegue en Kubernetes corresponde a una fase posterior.

Sigue la guía desde Windows y VS Code. En paralelo, abre [Evidences](Evidences/README.md) para comparar tu pantalla con las capturas de cada criterio y del recorrido E2E.

## 1. Instalar las herramientas y abrir el proyecto

1. Instala [Git para Windows](https://git-scm.com/install/windows) y [Node.js](https://nodejs.org/en/download). Usa Node.js **24.18.0** con npm **11.16.0**, las versiones del laboratorio. En una terminal de PowerShell, ejecuta `git --version`, `node --version` y `npm.cmd --version` para verificar la instalación.
2. Si ya tienes la carpeta **Actividad 3 CI-CD**, ábrela en **VS Code → Archivo → Abrir carpeta**. Para clonar el repositorio público de la entrega, ejecuta lo siguiente desde la carpeta donde quieras guardar el proyecto.

   ```powershell
   git clone https://github.com/javierjimenezdp/actividad-3-cicd.git
   cd actividad-3-cicd
   code .
   ```

   Si el comando `code` no está disponible, abre la carpeta desde el menú de VS Code.

3. Ve a **Terminal → Nueva terminal**. Comprueba que el explorador muestre `package.json`, `README.md` y `Jenkinsfile`. Ejecuta `npm.cmd ci --no-audit`. El comando debe terminar correctamente y crear `node_modules/` a partir del archivo de bloqueo.

## 2. Arrancar el dashboard y probar el recorrido manual

1. Ejecuta `npm.cmd run dev` en la terminal del proyecto.
2. En otra terminal de VS Code ejecuta `npm.cmd run ready`. La interfaz usa el puerto 4310, la API el 4300 y el simulador el 4301.
3. Abre `http://127.0.0.1:4310` en tu navegador **después de arrancar los servicios**. Debe aparecer **Centro de notificaciones**. Si obtienes `ERR_CONNECTION_REFUSED`, revisa la salida del arranque y repite `npm.cmd run ready`.
4. Completa el formulario con un correo de prueba como `qa@example.test`, un asunto como **Prueba Actividad 3** y un mensaje como **Verificación del laboratorio**. Haz clic en **Nueva clave** para usar una clave de idempotencia nueva y luego en **Enviar notificación**.
5. Comprueba el mensaje **Notificación registrada.** y la fila con estado **Aceptada**. Haz clic en el asunto y verifica que **Detalle e historial** muestra el mensaje y el evento **Envío 1**. El estado refleja la aceptación por el simulador.
6. Cuando termines, ejecuta `npm.cmd run stop`.

## 3. Repetir las pruebas desde VS Code

Ejecuta los comandos desde la raíz, uno por uno.

| Comando en PowerShell | Resultado esperado |
| --- | --- |
| `npm.cmd run lint` | ESLint termina correctamente. |
| `npm.cmd run test:unit` | 14 pruebas unitarias aprobadas. |
| `npm.cmd run test:integration` | 10 pruebas de integración aprobadas. |
| `npm.cmd run test:architecture` | 2 pruebas de arquitectura aprobadas. |
| `npm.cmd run build` | TypeScript comprueba los tipos y Vite genera `apps/web/dist/`. |

Para repetir la prueba E2E, instala Chromium y ejecuta la suite de navegador. El comando prepara sus servicios y sus datos de prueba.

```powershell
node node_modules/@playwright/test/cli.js install chromium
npm.cmd run test:e2e
npm.cmd run reports:open
```

La suite debe mostrar **4 pruebas aprobadas**. En el índice, abre **Playwright Chromium** y selecciona **registra una notificación desde el formulario y consulta el historial**. Sus cuatro adjuntos deben mostrar el dashboard, el formulario diligenciado, la confirmación con estado **Aceptada** y el detalle con **Envío 1**. [Capturas del E2E](Evidences/README.md#recorrido-e2e-del-dashboard)

## 4. Verificar el CI automático en GitHub

1. En VS Code usa **Ctrl + P** y abre `.github/workflows/ci.yml`. Busca `push` y `pull_request` bajo `on`.
2. En GitHub abre la pestaña **Actions**, selecciona **Integración continua** y revisa una ejecución con **Success** iniciada por un **push**. En el job **Verificar NotifyQA Lab** deben pasar la obtención de código, la instalación, ESLint, las tres suites y la compilación. [Ejecución por push](https://github.com/javierjimenezdp/actividad-3-cicd/actions/runs/46220091662)
3. Abre la ejecución iniciada por el PR de verificación. En **Summary** busca **Triggered via pull request** y **Success**. [Ejecución por pull request](https://github.com/javierjimenezdp/actividad-3-cicd/actions/runs/46218742168)

Si tienes permiso de escritura y quieres generar ambas ejecuciones tú mismo, crea una rama de verificación en VS Code, haz un pequeño cambio de documentación, confirma el cambio con Git y sube la rama. Espera la ejecución de `push`. Luego abre un pull request hacia `main` y espera la segunda ejecución. En **Actions**, ambas deben terminar en **Success**.

## 5. Verificar y reproducir el CD en Jenkins

1. Abre el [Jenkinsfile](Jenkinsfile) y localiza `checkout scm`, los dos `docker build` y los dos `docker push`. El SHA que obtiene Jenkins con `git rev-parse HEAD` identifica ambas imágenes.
2. Para repetir la ejecución, instala Docker y Jenkins en un entorno Linux con acceso a Docker. Desde Windows puedes usar Docker Desktop con contenedores Linux y seguir la instalación de Jenkins en Docker. Si publicaste Jenkins en el puerto 8080, abre `http://127.0.0.1:8080`. Completa el asistente inicial e instala **Pipeline**, **Git**, **Credentials Binding** y **Timestamper**. [Docker Desktop para Windows](https://docs.docker.com/desktop/setup/install/windows-install/) · [Instalación de Jenkins en Docker](https://www.jenkins.io/doc/book/installing/docker/)
3. En Jenkins, asigna **`docker-linux`** al agente Linux con Git, Docker CLI y acceso al motor Docker. En ese agente, comprueba que `git --version` y `docker version` devuelvan sus versiones y que el segundo comando muestre la sección del servidor.
4. Crea un job desde **New Item → Pipeline**. En **Pipeline**, elige **Pipeline script from SCM** y selecciona **Git**. Introduce la URL del repositorio, la rama `*/main` y la ruta `Jenkinsfile`. Si usas una copia privada, selecciona también una credencial de lectura de GitHub. Guarda la configuración.
5. Inicia un build con **PUBLICAR** desactivado. Si en el primer intento solo aparece **Build Now**, úsalo para arrancar con los valores predeterminados. En **Console Output** debes ver el checkout del commit, dos comandos `docker build`, la publicación omitida y `Finished: SUCCESS`. En **Stage View**, si está instalado el plugin **Pipeline Stage View**, deben verse en verde el clonado y la construcción. [Capturas de Jenkins](Evidences/README.md#02-etapas-del-pipeline-jenkins)
6. Si quieres comprobar el envío al registro, crea los repositorios `notifyqa-web` y `notifyqa-services` en Docker Hub. En Jenkins registra la credencial **Username with password** con ID `dockerhub-credentials` y un token con escritura como contraseña. Comprueba el CI del commit, activa **PUBLICAR**, introduce **DOCKERHUB_NAMESPACE** y ejecuta el job. El resultado esperado son dos etiquetas del mismo SHA en Docker Hub. La evidencia de esta entrega corresponde al build con **PUBLICAR** desactivado.

## 6. Revisar lo que se entrega

| Inciso | Dónde verificarlo |
| --- | --- |
| A y a. Repositorio GitHub con código y README | [Repositorio de la Actividad 3](https://github.com/javierjimenezdp/actividad-3-cicd) · [README principal](README.md) |
| B y b. CI automático y capturas de ambos pipelines | [Workflow CI](.github/workflows/ci.yml) · [Carpeta Evidences](Evidences/README.md) |
| C y c. Jenkins y archivos de configuración | [Jenkinsfile](Jenkinsfile) · [Dockerfile web](Dockerfile.web) · [Dockerfile de servicios](Dockerfile.services) |
| d. Documento técnico en Markdown | [Documentación técnica](docs/documentacion-tecnica.md) |

Abre el repositorio en la rama `main` y comprueba que los enlaces del README funcionen. El repositorio de entrega figura como público en GitHub.
