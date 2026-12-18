# Развёртывание PDFUtil

Контейнеры работают в `/root/pdfutil` в сети `common-network`. Nginx Proxy Manager
публикует приложение по адресу `https://${PDFUTIL_DOMAIN}/` с сертификатом Let’s Encrypt.

Плейбук собирает образы локально и отправляет их в реестр пакетов Forgejo.
Сервер загружает готовые образы командой `docker compose pull`. Тег образов — `git describe --tags --always --dirty` репозитория
плюс хеш незакоммиченных правок для изменённого дерева. Чистый релиз получает
тег Git, например `v1.0.0`. В интерфейсе он показывается как `1.0.0`. Версия передаётся в сборку как
`PDFUTIL_VERSION` и отображается внизу страницы. Для ручной сборки укажи
`docker build --build-arg PDFUTIL_VERSION=<тег> -f deploy/web.Dockerfile ...`;
для локального запуска без переопределения используется версия из `apps/web/package.json`.

| Контейнер | Образ | Что делает |
|---|---|---|
| `pdfutil-web` | `${PDFUTIL_REGISTRY}/rodkot/pdfutil-web` | nginx: статика SPA + прокси `/api` → api; его видит NPM |
| `pdfutil-api` | `${PDFUTIL_REGISTRY}/rodkot/pdfutil-api` | FastAPI без состояния: OCR, конвертация, сжатие… |

Сервер **не хранит документы**: файл приходит в запросе и обрабатывается в
tmpfs, результат уходит в ответе. Файловая система api — только чтение; NPM
и nginx не буферизуют загрузки на диск.

## Запуск

В инвентаре сервер обозначен псевдонимом `pdfutil_target`. Для SSH и проверки DNS Ansible берёт IPv4-адрес из переменной окружения `PDFUTIL_HOST`.

Для учётных данных создайте локальный файл `deploy/host_vars/pdfutil_target.yml` с правами `600` или переименуйте в него файл прежнего хоста. Git и Docker игнорируют каталог `host_vars/`.

| Сервис | Переменные в файле |
|---|---|
| SSH | `ansible_password` |
| Forgejo | `forgejo_admin_user`, `forgejo_admin_password` |
| Nginx Proxy Manager | `npm_admin_email`, `npm_admin_password` |

### Локальные адреса

В уже настроенной копии проекта выполните из корня в Bash

```bash
source "$(git rev-parse --git-path pdfutil-local/domains.env)"
```

Файл лежит в отдельном локальном репозитории без удалённых ссылок. В него входят только адреса. Изменения сохраняйте командой `git -C "$(git rev-parse --git-path pdfutil-local)" commit -m "Обновить адреса сервисов" -- domains.env`. При клонировании проекта локальные настройки не переносятся.

В новой копии вместо загрузки файла задайте значения в текущем терминале. Замените имена из примера на свои.

```bash
export PDFUTIL_DOMAIN=pdfutil.example
export PDFUTIL_REGISTRY=registry.example
export VITE_FONTUTIL_URL=https://fontutil.example
```

Для домена сайта и реестра укажите имя без схемы. Для Fontutil нужен полный адрес HTTPS без пути. Переменная `VITE_FONTUTIL_URL` необязательна. Её значение увидят пользователи браузера. Без него доступно скачивание шрифта, а передача в другой сервис скрыта.

### Проверка и публикация

Выполните из корня в том же терминале. Адрес SSH при вводе скрыт. Команда с тегом `preflight` проверит локальные настройки до изменения токенов.

```bash
cd deploy
read -r -s -p 'IPv4 сервера: ' PDFUTIL_HOST
echo
export PDFUTIL_HOST
ansible-galaxy collection install -r requirements.yml
ansible-playbook pdfutil.yml --tags preflight -i inventory.ini -i localhost, --limit localhost
ansible-playbook pdfutil.yml
```

Без публикации (например, пока нет DNS): `ansible-playbook pdfutil.yml -e pdfutil_npm_enabled=false`.

После успешной выкатки плейбук удаляет из реестра Forgejo старые версии образов,
оставляя последние `pdfutil_keep_versions` (по умолчанию 2 — текущая и предыдущая для
отката), и сразу запускает cron `cleanup_packages`, чтобы освободить место на диске сервера.

## Что нужно сделать руками

- **DNS**: A-запись домена из `PDFUTIL_DOMAIN` должна указывать на адрес из `PDFUTIL_HOST`. Плейбук проверяет её до обращения к Let's Encrypt и
  останавливается, если записи нет.

## Ресурсы

`roles/pdfutil/defaults/main.yml`: api 1200m (LibreOffice/Tesseract), web 64m,
одна серверная задача одновременно (остальные ждут до 5 минут, затем 503),
загрузка до 100 МБ, tmpfs для временных файлов 400m.

## Диагностика на сервере

```bash
cd /root/pdfutil && docker compose ps && docker compose logs --tail=100 api
curl -s http://localhost:8791/api/health
```
