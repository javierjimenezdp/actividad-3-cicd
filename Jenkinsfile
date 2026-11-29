pipeline {
    agent { label 'docker-linux' }

    options {
        skipDefaultCheckout()
        disableConcurrentBuilds()
        timestamps()
        timeout(time: 25, unit: 'MINUTES')
    }

    parameters {
        booleanParam(name: 'PUBLICAR', defaultValue: false,
            description: 'Publicar las dos imágenes en Docker Hub después de validar el commit en CI.')
        string(name: 'DOCKERHUB_NAMESPACE', defaultValue: '', trim: true,
            description: 'Usuario u organización con repositorios notifyqa-web y notifyqa-services.')
    }

    stages {
        stage('Clonar repositorio') {
            steps {
                checkout scm
                script {
                    env.IMAGE_TAG = sh(script: 'git rev-parse HEAD', returnStdout: true).trim()
                    if (params.PUBLICAR && !(params.DOCKERHUB_NAMESPACE ==~ /[a-z0-9][a-z0-9_-]*/)) {
                        error('Indica un namespace válido de Docker Hub para publicar.')
                    }
                    def namespace = params.PUBLICAR ? "docker.io/${params.DOCKERHUB_NAMESPACE}/" : ''
                    env.WEB_IMAGE = "${namespace}notifyqa-web:${env.IMAGE_TAG}"
                    env.SERVICES_IMAGE = "${namespace}notifyqa-services:${env.IMAGE_TAG}"
                }
            }
        }

        stage('Construir imágenes Docker') {
            steps {
                sh '''
                    set -eu
                    docker build --file Dockerfile.web --tag "$WEB_IMAGE" .
                    docker build --file Dockerfile.services --tag "$SERVICES_IMAGE" .
                '''
            }
        }

        stage('Publicar imágenes en Docker Hub') {
            when {
                expression { params.PUBLICAR }
            }
            steps {
                withCredentials([usernamePassword(credentialsId: 'dockerhub-credentials',
                    usernameVariable: 'DOCKERHUB_USER', passwordVariable: 'DOCKERHUB_TOKEN')]) {
                    sh '''
                        set +x
                        set -eu
                        DOCKER_CONFIG="$(mktemp -d)"
                        export DOCKER_CONFIG
                        trap 'rm -rf -- "$DOCKER_CONFIG"' EXIT
                        printf '%s' "$DOCKERHUB_TOKEN" | docker login --username "$DOCKERHUB_USER" --password-stdin
                        docker push "$WEB_IMAGE"
                        docker push "$SERVICES_IMAGE"
                    '''
                }
            }
        }
    }
}
