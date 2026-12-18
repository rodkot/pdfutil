# deployment Specification

## Purpose

Serve the browser application and its stateless API together and verify a versioned release before cleaning up old images.

## Requirements

### Requirement: Web and API isolation

The deployed web service SHALL serve static assets and forward /api/ to the API with request buffering disabled. The API container SHALL have a read-only root filesystem, temporary writable scratch space and dropped Linux capabilities.

#### Scenario: Process an upload in Compose

- **WHEN** the stack handles a request through the web endpoint
- **THEN** nginx streams it to the API, whose request directory resides in tmpfs.

#### Scenario: Serve a document response

- **WHEN** the web endpoint serves an API result
- **THEN** the response carries no-store and the configured security headers.

### Requirement: Release deployment and health checks

The deployment SHALL build version-tagged web and API images locally, pull them on the target, check the web root and API health, and exercise PDF-to-text conversion before pruning earlier releases.

#### Scenario: Publish a clean release

- **WHEN** the playbook deploys a tagged revision
- **THEN** the target pulls that version of both images and the web application displays its release version.

#### Scenario: Verify service readiness

- **WHEN** the services start after an update
- **THEN** the playbook checks both HTTP endpoints and expects the sample text from an actual tool call before cleanup.

### Requirement: Локальные адреса сервисов

Публикация должна получать адреса реестра и сайта из локальных настроек и проверять их до обращения за токенами (SHALL).

#### Scenario: Отсутствует обязательный адрес

- **WHEN** оператор не задал реестр или включил публикацию без домена сайта
- **THEN** плейбук останавливается до изменения токенов и сборки образов.

#### Scenario: Передача настроек в сборку

- **WHEN** оператор задал адреса реестра, сайта и Fontutil
- **THEN** сборка и загрузка используют один реестр, прокси публикует заданный сайт, а веб-приложение получает адрес Fontutil.
