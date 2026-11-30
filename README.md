# Online Store API

REST API интернет-магазина: каталог товаров по категориям, оформление заказов и управление ассортиментом. Покупатели просматривают каталог и управляют только собственными заказами; администратор управляет товарами и категориями и может видеть все заказы.

## Технологии и модель данных

- Node.js, Express, Sequelize.
- SQLite-файл для простого локального запуска; PostgreSQL в Docker Compose; SQLite in-memory для Jest-тестов.
- JWT access-токен (15 минут по умолчанию) и ротируемый refresh-токен (7 дней). В базе хранится SHA-256-хеш refresh-токена.
- Связи: `Category 1:N Product`, `User 1:N Order`, `Order 1:N OrderItem`, `Product 1:N OrderItem`, `User 1:N RefreshToken`. Цена товара копируется в позицию заказа при оформлении. Поле `stock` хранит число товара на складе и используется в фильтре каталога.
- Роли: `user` и `admin`. Обычная регистрация создаёт покупателя; администратора назначает владелец базы данных.

## Запуск локально

Для локального запуска нужны Node.js 20+; проект использует файл SQLite `online_store.sqlite`. Запустите:

```sh
npm install
npm run db:sync
npm start
```

Для PostgreSQL задайте `DATABASE_URL` в `.env`. Docker Compose автоматически запускает PostgreSQL и использует его.

Локальный адрес API задаётся в `.env` (в подготовленной конфигурации порт `3100`): `/health` — проверка состояния, `/api/docs` — Swagger UI, `/api/docs/openapi.json` — OpenAPI JSON.

Для разработки используйте `npm run dev`.

## Docker Compose

```sh
docker compose up --build
```

Compose запускает PostgreSQL и API, API синхронизирует схему при старте. На компьютере API доступно на порту `3100`, Swagger — `http://localhost:3100/api/docs`. Для публичного запуска задайте собственные `JWT_ACCESS_SECRET` и `JWT_REFRESH_SECRET` через окружение.

## Тесты

```sh
npm test
```

Jest и Supertest покрывают регистрацию, вход и обновление токенов, роли, CRUD категорий/товаров/заказов, фильтрацию и пагинацию, проверку владельца заказа и подсчёт стоимости.

## Эндпоинты

Все тела запросов и ответы используют JSON, кроме ответов `204` без тела. За исключением регистрации, входа, обновления/отзыва refresh-токена и `/health`, API требует заголовок `Authorization: Bearer <accessToken>`.

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/health` | Проверка доступности процесса |
| POST | `/api/auth/register` | Регистрация (`name`, `email`, `password`; пароль от 8 символов) |
| POST | `/api/auth/login` | Вход (`email`, `password`) |
| POST | `/api/auth/refresh` | Ротация пары токенов (`refreshToken`) |
| POST | `/api/auth/logout` | Отзыв refresh-токена (`refreshToken`) |
| GET | `/api/categories` | Категории; фильтр `search`, пагинация `page`, `limit` |
| POST | `/api/categories` | Создать категорию (admin) |
| GET | `/api/categories/:id` | Получить категорию |
| PATCH | `/api/categories/:id` | Изменить категорию (admin) |
| DELETE | `/api/categories/:id` | Удалить пустую категорию (admin) |
| GET | `/api/products` | Каталог; фильтры `categoryId`, `minPrice`, `maxPrice`, `inStock`, `search`; пагинация |
| POST | `/api/products` | Создать товар (admin) |
| GET | `/api/products/:id` | Получить товар |
| PATCH | `/api/products/:id` | Изменить товар (admin) |
| DELETE | `/api/products/:id` | Удалить товар (admin; если его нет в заказах) |
| GET | `/api/orders` | Заказы покупателя; admin видит все; фильтр `status`, пагинация |
| POST | `/api/orders` | Оформить заказ (`shippingAddress`, `items: [{ productId, quantity }]`) |
| GET | `/api/orders/:id` | Получить свой заказ (admin видит любой) |
| PATCH | `/api/orders/:id` | Изменить адрес или состав ожидающего заказа |
| DELETE | `/api/orders/:id` | Удалить ожидающий заказ |
| GET | `/api/docs` | Swagger UI |
| GET | `/api/docs/openapi.json` | OpenAPI спецификация |

Списки возвращают `{ "data": [], "pagination": { "page", "limit", "total", "pages" } }`. Максимальный `limit` — 100. Заказ создаётся со статусом `pending`; покупатель может менять адрес и состав либо удалить его, пока он ожидает. Администратор может изменить статус заказа.

## Деплой

Приложение готово для запуска в Docker Compose и на Render/Railway как Node-сервис с PostgreSQL. Настройте переменные `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `PORT`. В репозитории не может быть создан публичный экземпляр без доступа к аккаунту и базе данных хостинга; после публикации добавьте URL сервиса в этот раздел.
