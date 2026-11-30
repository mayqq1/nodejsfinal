const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { Op } = require('sequelize');
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');
const { createDatabase } = require('./config/database');
const { defineModels } = require('./models');
const { authRequired, allowRoles } = require('./middleware/auth');

const accessSecret = () => process.env.JWT_ACCESS_SECRET || 'development-access-secret';
const refreshSecret = () => process.env.JWT_REFRESH_SECRET || 'development-refresh-secret';
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');
const publicUser = user => ({ id: user.id, name: user.name, email: user.email, role: user.role });
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function createApp(options = {}) {
  const sequelize = createDatabase(options);
  const models = defineModels(sequelize);
  const { User, Category, Product, Order, OrderItem, RefreshToken } = models;
  const app = express();
  app.use(express.json());
  app.locals.sequelize = sequelize;
  app.locals.models = models;
  const auth = authRequired(User);
  const admin = [auth, allowRoles('admin')];
  const issueTokens = async user => {
    const accessToken = jwt.sign({ sub: user.id, role: user.role }, accessSecret(), { expiresIn: process.env.ACCESS_TOKEN_TTL || '15m' });
    const refreshToken = jwt.sign({ sub: user.id, type: 'refresh', jti: crypto.randomUUID() }, refreshSecret(), { expiresIn: process.env.REFRESH_TOKEN_TTL || '7d' });
    const payload = jwt.decode(refreshToken);
    await RefreshToken.create({ userId: user.id, tokenHash: hashToken(refreshToken), expiresAt: new Date(payload.exp * 1000) });
    return { accessToken, refreshToken, tokenType: 'Bearer', expiresIn: process.env.ACCESS_TOKEN_TTL || '15m' };
  };
  const pageParams = req => ({ limit: Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100), page: Math.max(parseInt(req.query.page, 10) || 1, 1) });
  const paginated = (rows, count, page, limit) => ({ data: rows, pagination: { page, limit, total: count, pages: Math.ceil(count / limit) } });
  const getOrderForUser = async (req, res) => {
    const order = await Order.findByPk(req.params.id, { include: [{ model: OrderItem, as: 'items', include: [{ model: Product, as: 'product' }] }] });
    if (!order) { res.status(404).json({ error: 'Заказ не найден' }); return null; }
    if (req.user.role !== 'admin' && order.userId !== req.user.id) { res.status(403).json({ error: 'Нет доступа к заказу' }); return null; }
    return order;
  };

  const ref = name => ({ $ref: `#/components/schemas/${name}` });
  const response = (schema, description = schema) => ({ description, content: { 'application/json': { schema: ref(schema) } } });
  const err = response('Error', 'Ошибка запроса');
  const secured = [{ bearerAuth: [] }];
  const paging = [
    { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } },
    { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } },
    { name: 'search', in: 'query', schema: { type: 'string' } },
  ];
  const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'integer' } };
  const requestBody = schema => ({ required: true, content: { 'application/json': { schema } } });
  const objectBody = (required, properties) => ({ type: 'object', required, properties });
  const productBody = objectBody(['name', 'price', 'categoryId'], { name: { type: 'string' }, description: { type: 'string' }, price: { type: 'number', minimum: 0 }, stock: { type: 'integer', minimum: 0 }, imageUrl: { type: 'string' }, categoryId: { type: 'integer' }, isActive: { type: 'boolean' } });
  const categoryBody = objectBody(['name', 'slug'], { name: { type: 'string' }, slug: { type: 'string' }, description: { type: 'string' } });
  const orderBody = objectBody(['shippingAddress', 'items'], { shippingAddress: { type: 'string' }, items: { type: 'array', minItems: 1, items: objectBody(['productId', 'quantity'], { productId: { type: 'integer' }, quantity: { type: 'integer', minimum: 1 } }) } });
  const paths = {
    '/api/auth/register': { post: { tags: ['Auth'], summary: 'Регистрация покупателя', requestBody: requestBody(objectBody(['name', 'email', 'password'], { name: { type: 'string' }, email: { type: 'string', format: 'email' }, password: { type: 'string', minLength: 8 } })), responses: { '201': response('AuthTokens'), '400': err, '409': err } } },
    '/api/auth/login': { post: { tags: ['Auth'], summary: 'Вход', requestBody: requestBody(objectBody(['email', 'password'], { email: { type: 'string' }, password: { type: 'string' } })), responses: { '200': response('AuthTokens'), '401': err } } },
    '/api/auth/refresh': { post: { tags: ['Auth'], summary: 'Обновление токенов', requestBody: requestBody(objectBody(['refreshToken'], { refreshToken: { type: 'string' } })), responses: { '200': response('AuthTokens'), '401': err } } },
    '/api/auth/logout': { post: { tags: ['Auth'], summary: 'Выход', requestBody: requestBody(objectBody(['refreshToken'], { refreshToken: { type: 'string' } })), responses: { '204': { description: 'Токен отозван' }, '400': err } } },
    '/api/categories': {
      get: { tags: ['Categories'], summary: 'Список категорий с пагинацией и поиском', parameters: paging, responses: { '200': response('PaginatedCategories') } },
      post: { tags: ['Categories'], summary: 'Создать категорию (admin)', security: secured, requestBody: requestBody(categoryBody), responses: { '201': response('Category'), '400': err, '401': err, '403': err } },
    },
    '/api/categories/{id}': {
      parameters: [idParam],
      get: { tags: ['Categories'], summary: 'Получить категорию', responses: { '200': response('Category'), '404': err } },
      patch: { tags: ['Categories'], summary: 'Изменить категорию (admin)', security: secured, requestBody: requestBody(categoryBody), responses: { '200': response('Category'), '401': err, '403': err, '404': err } },
      delete: { tags: ['Categories'], summary: 'Удалить пустую категорию (admin)', security: secured, responses: { '204': { description: 'Удалено' }, '401': err, '403': err, '404': err, '409': err } },
    },
    '/api/products': {
      get: { tags: ['Products'], summary: 'Каталог товаров с фильтрами и пагинацией', parameters: [...paging, { name: 'categoryId', in: 'query', schema: { type: 'integer' } }, { name: 'minPrice', in: 'query', schema: { type: 'number' } }, { name: 'maxPrice', in: 'query', schema: { type: 'number' } }, { name: 'inStock', in: 'query', schema: { type: 'boolean' } }], responses: { '200': response('PaginatedProducts') } },
      post: { tags: ['Products'], summary: 'Создать товар (admin)', security: secured, requestBody: requestBody(productBody), responses: { '201': response('Product'), '400': err, '401': err, '403': err } },
    },
    '/api/products/{id}': {
      parameters: [idParam],
      get: { tags: ['Products'], summary: 'Получить товар', responses: { '200': response('Product'), '404': err } },
      patch: { tags: ['Products'], summary: 'Изменить товар (admin)', security: secured, requestBody: requestBody(productBody), responses: { '200': response('Product'), '401': err, '403': err, '404': err } },
      delete: { tags: ['Products'], summary: 'Удалить товар (admin)', security: secured, responses: { '204': { description: 'Удалено' }, '401': err, '403': err, '404': err, '409': err } },
    },
    '/api/orders': {
      get: { tags: ['Orders'], summary: 'Мои заказы (admin видит все)', security: secured, parameters: [...paging, { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'paid', 'shipped', 'cancelled'] } }], responses: { '200': response('PaginatedOrders'), '401': err } },
      post: { tags: ['Orders'], summary: 'Оформить заказ', security: secured, requestBody: requestBody(orderBody), responses: { '201': response('Order'), '400': err, '401': err } },
    },
    '/api/orders/{id}': {
      parameters: [idParam],
      get: { tags: ['Orders'], summary: 'Получить заказ', security: secured, responses: { '200': response('Order'), '401': err, '403': err, '404': err } },
      patch: { tags: ['Orders'], summary: 'Изменить ожидающий заказ; admin также меняет его статус', security: secured, requestBody: requestBody(objectBody([], { shippingAddress: { type: 'string' }, items: orderBody.properties.items, status: { type: 'string', enum: ['paid', 'shipped', 'cancelled'] } })), responses: { '200': response('Order'), '400': err, '401': err, '403': err, '404': err, '409': err } },
      delete: { tags: ['Orders'], summary: 'Удалить заказ в статусе pending', security: secured, responses: { '204': { description: 'Удалено' }, '401': err, '403': err, '404': err, '409': err } },
    },
  };
  const schemas = {
    User: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, email: { type: 'string', format: 'email' }, role: { type: 'string', enum: ['user', 'admin'] } } },
    Category: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, slug: { type: 'string' }, description: { type: 'string', nullable: true } } },
    Product: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, description: { type: 'string', nullable: true }, price: { type: 'number', format: 'decimal' }, stock: { type: 'integer' }, imageUrl: { type: 'string', nullable: true }, isActive: { type: 'boolean' }, categoryId: { type: 'integer' } } },
    OrderItem: { type: 'object', properties: { id: { type: 'integer' }, productId: { type: 'integer' }, quantity: { type: 'integer' }, unitPrice: { type: 'number', format: 'decimal' }, product: ref('Product') } },
    Order: { type: 'object', properties: { id: { type: 'integer' }, userId: { type: 'integer' }, status: { type: 'string', enum: ['pending', 'paid', 'shipped', 'cancelled'] }, total: { type: 'number', format: 'decimal' }, shippingAddress: { type: 'string' }, items: { type: 'array', items: ref('OrderItem') } } },
    AuthTokens: { type: 'object', properties: { user: ref('User'), accessToken: { type: 'string' }, refreshToken: { type: 'string' }, tokenType: { type: 'string' }, expiresIn: { type: 'string' } } },
    Error: { type: 'object', properties: { error: { type: 'string' } } },
  };
  for (const [name, itemName] of [['Categories', 'Category'], ['Products', 'Product'], ['Orders', 'Order']]) schemas[`Paginated${name}`] = { type: 'object', properties: { data: { type: 'array', items: ref(itemName) }, pagination: { type: 'object', properties: { page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer' }, pages: { type: 'integer' } } } } };
  const spec = swaggerJsdoc({ definition: { openapi: '3.0.3', info: { title: 'Online Store API', version: '1.0.0', description: 'REST API интернет-магазина' }, servers: [{ url: '/' }], paths, components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } }, schemas } }, apis: [] });
  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  app.get('/api/docs/openapi.json', (req, res) => res.json(spec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec));

  app.post('/api/auth/register', asyncRoute(async (req, res) => {
    const { name, email, password } = req.body || {};
    if (!name || !email || !password || password.length < 8) return res.status(400).json({ error: 'Укажите имя, email и пароль не короче 8 символов' });
    const normalizedEmail = String(email).trim().toLowerCase();
    if (await User.findOne({ where: { email: normalizedEmail } })) return res.status(409).json({ error: 'Email уже зарегистрирован' });
    try {
      const user = await User.create({ name: String(name).trim(), email: normalizedEmail, passwordHash: await bcrypt.hash(password, 10) });
      return res.status(201).json({ user: publicUser(user), ...(await issueTokens(user)) });
    } catch (error) { if (error.name === 'SequelizeValidationError') return res.status(400).json({ error: 'Некорректные данные пользователя' }); throw error; }
  }));
  app.post('/api/auth/login', asyncRoute(async (req, res) => {
    const user = await User.findOne({ where: { email: String(req.body?.email || '').trim().toLowerCase() } });
    if (!user || !(await bcrypt.compare(req.body?.password || '', user.passwordHash))) return res.status(401).json({ error: 'Неверный email или пароль' });
    return res.json({ user: publicUser(user), ...(await issueTokens(user)) });
  }));
  app.post('/api/auth/refresh', asyncRoute(async (req, res) => {
    const token = req.body?.refreshToken;
    if (!token) return res.status(400).json({ error: 'Поле refreshToken обязательно' });
    let payload;
    try { payload = jwt.verify(token, refreshSecret()); } catch { return res.status(401).json({ error: 'Недействительный refresh-токен' }); }
    if (payload.type !== 'refresh') return res.status(401).json({ error: 'Недействительный refresh-токен' });
    const record = await RefreshToken.findOne({ where: { tokenHash: hashToken(token), userId: payload.sub } });
    if (!record) return res.status(401).json({ error: 'Refresh-токен отозван или уже использован' });
    await record.destroy();
    const user = await User.findByPk(payload.sub);
    if (!user) return res.status(401).json({ error: 'Пользователь не найден' });
    return res.json({ user: publicUser(user), ...(await issueTokens(user)) });
  }));
  app.post('/api/auth/logout', asyncRoute(async (req, res) => {
    const token = req.body?.refreshToken;
    if (!token) return res.status(400).json({ error: 'Поле refreshToken обязательно' });
    await RefreshToken.destroy({ where: { tokenHash: hashToken(token) } });
    return res.status(204).end();
  }));

  app.get('/api/categories', asyncRoute(async (req, res) => {
    const { page, limit } = pageParams(req);
    const where = req.query.search ? { name: { [Op.like]: `%${req.query.search}%` } } : {};
    const result = await Category.findAndCountAll({ where, order: [['name', 'ASC']], limit, offset: (page - 1) * limit });
    res.json(paginated(result.rows, result.count, page, limit));
  }));
  app.post('/api/categories', ...admin, asyncRoute(async (req, res) => {
    const { name, slug, description } = req.body || {};
    if (!name || !slug) return res.status(400).json({ error: 'Поля name и slug обязательны' });
    res.status(201).json(await Category.create({ name, slug, description }));
  }));
  app.get('/api/categories/:id', asyncRoute(async (req, res) => {
    const row = await Category.findByPk(req.params.id);
    if (!row) return res.status(404).json({ error: 'Категория не найдена' });
    res.json(row);
  }));
  app.patch('/api/categories/:id', ...admin, asyncRoute(async (req, res) => {
    const row = await Category.findByPk(req.params.id);
    if (!row) return res.status(404).json({ error: 'Категория не найдена' });
    const { name, slug, description } = req.body || {};
    await row.update({ ...(name !== undefined && { name }), ...(slug !== undefined && { slug }), ...(description !== undefined && { description }) });
    res.json(row);
  }));
  app.delete('/api/categories/:id', ...admin, asyncRoute(async (req, res) => {
    const row = await Category.findByPk(req.params.id);
    if (!row) return res.status(404).json({ error: 'Категория не найдена' });
    if (await Product.count({ where: { categoryId: row.id } })) return res.status(409).json({ error: 'Нельзя удалить категорию, в которой есть товары' });
    await row.destroy(); res.status(204).end();
  }));

  app.get('/api/products', asyncRoute(async (req, res) => {
    const { page, limit } = pageParams(req);
    const where = { isActive: true };
    if (req.query.categoryId) where.categoryId = req.query.categoryId;
    if (req.query.minPrice || req.query.maxPrice) where.price = { ...(req.query.minPrice && { [Op.gte]: Number(req.query.minPrice) }), ...(req.query.maxPrice && { [Op.lte]: Number(req.query.maxPrice) }) };
    if (req.query.inStock === 'true') where.stock = { [Op.gt]: 0 };
    if (req.query.search) where.name = { [Op.like]: `%${req.query.search}%` };
    const result = await Product.findAndCountAll({ where, include: [{ model: Category, as: 'category' }], order: [['createdAt', 'DESC']], limit, offset: (page - 1) * limit });
    res.json(paginated(result.rows, result.count, page, limit));
  }));
  app.post('/api/products', ...admin, asyncRoute(async (req, res) => {
    const { name, price, categoryId } = req.body || {};
    if (!name || price === undefined || !categoryId) return res.status(400).json({ error: 'Поля name, price и categoryId обязательны' });
    if (!(await Category.findByPk(categoryId))) return res.status(400).json({ error: 'Категория не найдена' });
    res.status(201).json(await Product.create(req.body));
  }));
  app.get('/api/products/:id', asyncRoute(async (req, res) => {
    const product = await Product.findOne({ where: { id: req.params.id, isActive: true }, include: [{ model: Category, as: 'category' }] });
    if (!product) return res.status(404).json({ error: 'Товар не найден' });
    res.json(product);
  }));
  app.patch('/api/products/:id', ...admin, asyncRoute(async (req, res) => {
    const product = await Product.findByPk(req.params.id);
    if (!product) return res.status(404).json({ error: 'Товар не найден' });
    if (req.body.categoryId && !(await Category.findByPk(req.body.categoryId))) return res.status(400).json({ error: 'Категория не найдена' });
    const allowed = ['name', 'description', 'price', 'stock', 'imageUrl', 'isActive', 'categoryId'];
    const updates = Object.fromEntries(Object.entries(req.body || {}).filter(([key]) => allowed.includes(key)));
    await product.update(updates); res.json(product);
  }));
  app.delete('/api/products/:id', ...admin, asyncRoute(async (req, res) => {
    const product = await Product.findByPk(req.params.id);
    if (!product) return res.status(404).json({ error: 'Товар не найден' });
    if (await OrderItem.count({ where: { productId: product.id } })) return res.status(409).json({ error: 'Товар есть в истории заказов; используйте isActive=false' });
    await product.destroy(); res.status(204).end();
  }));

  // Цена копируется в OrderItem, чтобы старые заказы не менялись вместе с каталогом.
  const prepareItems = async items => {
    if (!Array.isArray(items) || !items.length) throw Object.assign(new Error('Добавьте хотя бы один товар в заказ'), { status: 400 });
    const prepared = [];
    for (const item of items) {
      const quantity = Number(item.quantity);
      if (!Number.isInteger(quantity) || quantity < 1) throw Object.assign(new Error('Количество должно быть целым числом больше нуля'), { status: 400 });
      const product = await Product.findOne({ where: { id: item.productId, isActive: true } });
      if (!product) throw Object.assign(new Error(`Товар ${item.productId} не найден`), { status: 400 });
      prepared.push({ productId: product.id, quantity, unitPrice: Number(product.price) });
    }
    return prepared;
  };
  const orderWithItems = orderId => Order.findByPk(orderId, { include: [{ model: OrderItem, as: 'items', include: [{ model: Product, as: 'product' }] }] });
  app.get('/api/orders', auth, asyncRoute(async (req, res) => {
    const { page, limit } = pageParams(req);
    const where = req.user.role === 'admin' ? {} : { userId: req.user.id };
    if (req.query.status) where.status = req.query.status;
    const result = await Order.findAndCountAll({ where, include: [{ model: OrderItem, as: 'items', include: [{ model: Product, as: 'product' }] }], order: [['createdAt', 'DESC']], limit, offset: (page - 1) * limit, distinct: true });
    res.json(paginated(result.rows, result.count, page, limit));
  }));
  app.post('/api/orders', auth, asyncRoute(async (req, res) => {
    try {
      const { shippingAddress, items } = req.body || {};
      if (!shippingAddress) return res.status(400).json({ error: 'Укажите адрес доставки' });
      const prepared = await prepareItems(items);
      const order = await Order.create({ userId: req.user.id, shippingAddress, status: 'pending', total: prepared.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0).toFixed(2) });
      await OrderItem.bulkCreate(prepared.map(item => ({ ...item, orderId: order.id })));
      return res.status(201).json(await orderWithItems(order.id));
    } catch (error) { if (error.status) return res.status(error.status).json({ error: error.message }); throw error; }
  }));
  app.get('/api/orders/:id', auth, asyncRoute(async (req, res) => { const order = await getOrderForUser(req, res); if (order) res.json(order); }));
  app.patch('/api/orders/:id', auth, asyncRoute(async (req, res) => {
    const order = await getOrderForUser(req, res);
    if (!order) return;
    const { items, shippingAddress, status } = req.body || {};
    if (status !== undefined) {
      if (req.user.role !== 'admin') return res.status(403).json({ error: 'Статус заказа меняет администратор' });
      if (!['pending', 'paid', 'shipped', 'cancelled'].includes(status)) return res.status(400).json({ error: 'Недопустимый статус заказа' });
      await order.update({ status });
      return res.json(await orderWithItems(order.id));
    }
    if (order.status !== 'pending') return res.status(409).json({ error: 'Редактировать можно только ожидающий заказ' });
    if (shippingAddress !== undefined) order.shippingAddress = shippingAddress;
    if (items !== undefined) {
      try {
        const prepared = await prepareItems(items);
        await OrderItem.destroy({ where: { orderId: order.id } });
        await OrderItem.bulkCreate(prepared.map(item => ({ ...item, orderId: order.id })));
        order.total = prepared.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0).toFixed(2);
      } catch (error) { if (error.status) return res.status(error.status).json({ error: error.message }); throw error; }
    }
    await order.save();
    return res.json(await orderWithItems(order.id));
  }));
  app.delete('/api/orders/:id', auth, asyncRoute(async (req, res) => {
    const order = await getOrderForUser(req, res);
    if (!order) return;
    if (order.status !== 'pending') return res.status(409).json({ error: 'Удалить можно только заказ со статусом pending' });
    await order.destroy();
    res.status(204).end();
  }));
  app.use((req, res) => res.status(404).json({ error: 'Маршрут не найден' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.status) return res.status(error.status).json({ error: error.message });
    if (['SequelizeValidationError', 'SequelizeDatabaseError', 'SequelizeForeignKeyConstraintError', 'SequelizeUniqueConstraintError'].includes(error.name)) return res.status(400).json({ error: 'Некорректные данные запроса' });
    return res.status(500).json({ error: 'Внутренняя ошибка сервера' });
  });
  return app;
}

module.exports = { createApp };
