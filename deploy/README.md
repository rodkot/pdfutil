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

В инвентаре у сервера есть только псевдоним `pdfutil_target`. Укажите IPv4 сервера в переменной окружения `PDFUTIL_HOST` в терминале, из которого запускаете Ansible. Адрес используется для SSH и проверки DNS.

Учётные данные храните в локальном файле `deploy/host_vars/pdfutil_target.yml` с правами `600`. При переходе со старой конфигурации переименуйте файл прежнего хоста в `pdfutil_target.yml`. Каталог `host_vars/` исключён из Git. Для SSH используйте `ansible_password`, для Forgejo нужны `forgejo_admin_user` и `forgejo_admin_password`, для Nginx Proxy Manager нужны `npm_admin_email` и `npm_admin_password`.

Команды для Bash из корня проекта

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
