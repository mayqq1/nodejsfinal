process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createApp } = require('../src/app');

describe('Online Store API', () => {
  let app, sequelize, models, token, refreshToken, adminToken, categoryId, productId;
  const buyer = { name: 'Alice', email: 'alice@example.com', password: 'password123' };
  const register = async data => request(app).post('/api/auth/register').send(data || buyer);
  const userAuth = () => ({ Authorization: `Bearer ${token}` });
  const adminAuth = () => ({ Authorization: `Bearer ${adminToken}` });

  beforeEach(async () => {
    app = createApp(); sequelize = app.locals.sequelize; models = app.locals.models;
    await sequelize.sync({ force: true });
    const result = await register(); token = result.body.accessToken; refreshToken = result.body.refreshToken;
    const admin = await models.User.create({ name: 'Shop Admin', email: 'admin@example.com', passwordHash: 'unused', role: 'admin' });
    adminToken = jwt.sign({ sub: admin.id }, process.env.JWT_ACCESS_SECRET, { expiresIn: '5m' });
    const category = await request(app).post('/api/categories').set(adminAuth()).send({ name: 'Books', slug: 'books', description: 'Books and guides' });
    categoryId = category.body.id;
    const product = await request(app).post('/api/products').set(adminAuth()).send({ name: 'Node.js Guide', price: 25.5, stock: 10, categoryId });
    productId = product.body.id;
  });
  afterEach(async () => { await sequelize.close(); });

  test('registers buyers and returns access and refresh tokens', async () => {
    const res = await register({ name: 'Bob', email: 'bob@example.com', password: 'password123' });
    expect(res.status).toBe(201); expect(res.body.accessToken).toBeTruthy(); expect(res.body.refreshToken).toBeTruthy();
    expect(res.body.user.role).toBe('user'); expect(res.body.user).not.toHaveProperty('passwordHash');
  });
  test('rejects duplicate email and weak password', async () => {
    expect((await register()).status).toBe(409);
    expect((await register({ ...buyer, email: 'weak@example.com', password: 'short' })).status).toBe(400);
  });
  test('logs in and rejects invalid credentials', async () => {
    expect((await request(app).post('/api/auth/login').send({ email: buyer.email, password: buyer.password })).status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: buyer.email, password: 'wrong' })).status).toBe(401);
  });
  test('rotates refresh tokens and rejects reuse', async () => {
    const res = await request(app).post('/api/auth/refresh').send({ refreshToken });
    expect(res.status).toBe(200); expect(res.body.refreshToken).not.toBe(refreshToken);
    expect((await request(app).post('/api/auth/refresh').send({ refreshToken })).status).toBe(401);
  });
  test('requires authentication for orders and restricts management to admins', async () => {
    expect((await request(app).get('/api/orders')).status).toBe(401);
    expect((await request(app).post('/api/products').set(userAuth()).send({ name: 'Unauthorized' })).status).toBe(403);
    expect((await request(app).post('/api/categories').set(userAuth()).send({ name: 'Nope', slug: 'nope' })).status).toBe(403);
  });
  test('performs category CRUD for an admin and prevents deleting a non-empty category', async () => {
    expect((await request(app).get(`/api/categories/${categoryId}`)).status).toBe(200);
    expect((await request(app).patch(`/api/categories/${categoryId}`).set(adminAuth()).send({ description: 'Updated' })).body.description).toBe('Updated');
    expect((await request(app).delete(`/api/categories/${categoryId}`).set(adminAuth())).status).toBe(409);
    const empty = await request(app).post('/api/categories').set(adminAuth()).send({ name: 'Stationery', slug: 'stationery' });
    expect((await request(app).delete(`/api/categories/${empty.body.id}`).set(adminAuth())).status).toBe(204);
  });
  test('performs product CRUD, search, category filtering and pagination', async () => {
    let res = await request(app).get('/api/products?search=Node&categoryId=' + categoryId + '&page=1&limit=1');
    expect(res.body.data).toHaveLength(1); expect(res.body.pagination.total).toBe(1);
    expect((await request(app).get(`/api/products/${productId}`)).status).toBe(200);
    expect(Number((await request(app).patch(`/api/products/${productId}`).set(adminAuth()).send({ price: 30 })).body.price)).toBe(30);
    res = await request(app).delete(`/api/products/${productId}`).set(adminAuth());
    expect(res.status).toBe(204);
  });
  test('creates, reads, updates and deletes an owned order', async () => {
    const created = await request(app).post('/api/orders').set(userAuth()).send({ shippingAddress: 'Main street 1', items: [{ productId, quantity: 2 }] });
    expect(created.status).toBe(201); expect(Number(created.body.total)).toBe(51); expect(created.body.items).toHaveLength(1);
    const orderId = created.body.id;
    expect((await request(app).get(`/api/orders/${orderId}`).set(userAuth())).status).toBe(200);
    const updated = await request(app).patch(`/api/orders/${orderId}`).set(userAuth()).send({ shippingAddress: 'Main street 2', items: [{ productId, quantity: 3 }] });
    expect(updated.status).toBe(200); expect(Number(updated.body.total)).toBe(76.5);
    expect((await request(app).delete(`/api/orders/${orderId}`).set(userAuth())).status).toBe(204);
  });
  test('blocks a buyer from reading, editing or deleting another buyer’s order', async () => {
    const order = await request(app).post('/api/orders').set(userAuth()).send({ shippingAddress: 'Main street', items: [{ productId, quantity: 1 }] });
    const other = await register({ name: 'Mallory', email: 'mallory@example.com', password: 'password123' });
    const otherAuth = { Authorization: `Bearer ${other.body.accessToken}` };
    expect((await request(app).get(`/api/orders/${order.body.id}`).set(otherAuth)).status).toBe(403);
    expect((await request(app).patch(`/api/orders/${order.body.id}`).set(otherAuth).send({ shippingAddress: 'Hijack' })).status).toBe(403);
    expect((await request(app).delete(`/api/orders/${order.body.id}`).set(otherAuth)).status).toBe(403);
  });
  test('only admins can change order status', async () => {
    const order = await request(app).post('/api/orders').set(userAuth()).send({ shippingAddress: 'Home', items: [{ productId, quantity: 2 }] });
    expect((await request(app).patch(`/api/orders/${order.body.id}`).set(userAuth()).send({ status: 'paid' })).status).toBe(403);
    expect((await request(app).patch(`/api/orders/${order.body.id}`).set(adminAuth()).send({ status: 'paid' })).body.status).toBe('paid');
  });
  test('filters and paginates buyer orders and documents all resources', async () => {
    await request(app).post('/api/orders').set(userAuth()).send({ shippingAddress: 'Home', items: [{ productId, quantity: 1 }] });
    const res = await request(app).get('/api/orders?status=pending&page=1&limit=1').set(userAuth());
    expect(res.body.data).toHaveLength(1); expect(res.body.pagination.total).toBe(1);
    const docs = await request(app).get('/api/docs/openapi.json');
    expect(docs.status).toBe(200); expect(docs.body.components.schemas.Order).toBeDefined();
    expect(docs.body.paths['/api/products/{id}'].patch).toBeDefined(); expect(docs.body.paths['/api/orders/{id}'].delete).toBeDefined();
  });
});
