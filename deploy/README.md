# Развёртывание PDFUtil

Контейнеры работают в `/root/pdfutil` в сети `common-network`. Nginx Proxy Manager
публикует приложение по адресу `https://pdfutil.example/` с сертификатом Let’s Encrypt.

Образы **не собираются на сервере**: они собираются
локально и уезжают в **реестр пакетов Forgejo** (own-git), сервер только делает
`docker compose pull`. Тег образов — `git describe --tags --always --dirty` репозитория
плюс хеш незакоммиченных правок для изменённого дерева. Чистый релиз получает
тег Git, например `v1.0.0`. В интерфейсе он показывается как `1.0.0`. Версия передаётся в сборку как
`PDFUTIL_VERSION` и отображается внизу страницы. Для ручной сборки укажи
`docker build --build-arg PDFUTIL_VERSION=<тег> -f deploy/web.Dockerfile ...`;
для локального запуска без переопределения используется версия из `apps/web/package.json`.

| Контейнер | Образ | Что делает |
|---|---|---|
| `pdfutil-web` | `registry.example/rodkot/pdfutil-web` | nginx: статика SPA + прокси `/api` → api; его видит NPM |
| `pdfutil-api` | `registry.example/rodkot/pdfutil-api` | FastAPI без состояния: OCR, конвертация, сжатие… |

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

Выполните команды в Bash из корня проекта. При вводе адреса символы не отображаются.

```bash
cd deploy
read -r -s -p 'IPv4 сервера: ' PDFUTIL_HOST
echo
export PDFUTIL_HOST
ansible-galaxy collection install -r requirements.yml
ansible-playbook pdfutil.yml
```

Без публикации (например, пока нет DNS): `ansible-playbook pdfutil.yml -e pdfutil_npm_enabled=false`.

После успешной выкатки плейбук удаляет из реестра Forgejo старые версии образов,
оставляя последние `pdfutil_keep_versions` (по умолчанию 2 — текущая и предыдущая для
отката), и сразу запускает cron `cleanup_packages`, чтобы освободить место на диске сервера.

## Что нужно сделать руками

- **DNS**: A-запись `pdfutil.example` должна указывать на адрес из `PDFUTIL_HOST`. Плейбук проверяет её до обращения к Let's Encrypt и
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
