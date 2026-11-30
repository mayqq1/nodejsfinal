const { DataTypes } = require('sequelize');

function defineModels(sequelize) {
  const User = sequelize.define('User', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(100), allowNull: false },
    email: { type: DataTypes.STRING(255), allowNull: false, unique: true, validate: { isEmail: true } },
    passwordHash: { type: DataTypes.STRING, allowNull: false, field: 'password_hash' },
    role: { type: DataTypes.ENUM('user', 'admin'), allowNull: false, defaultValue: 'user' },
  }, { tableName: 'users', underscored: true });

  const Category = sequelize.define('Category', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(100), allowNull: false, unique: true },
    slug: { type: DataTypes.STRING(120), allowNull: false, unique: true },
    description: { type: DataTypes.TEXT, allowNull: true },
  }, { tableName: 'categories', underscored: true });

  const Product = sequelize.define('Product', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(160), allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: true },
    price: { type: DataTypes.DECIMAL(10, 2), allowNull: false, validate: { min: 0 } },
    stock: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, validate: { min: 0 } },
    imageUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'image_url' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  }, { tableName: 'products', underscored: true });

  const Order = sequelize.define('Order', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    status: { type: DataTypes.ENUM('pending', 'paid', 'shipped', 'cancelled'), allowNull: false, defaultValue: 'pending' },
    total: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    shippingAddress: { type: DataTypes.STRING(300), allowNull: false, field: 'shipping_address' },
  }, { tableName: 'orders', underscored: true });

  const OrderItem = sequelize.define('OrderItem', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    quantity: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
    unitPrice: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'unit_price' },
  }, { tableName: 'order_items', underscored: true });

  const RefreshToken = sequelize.define('RefreshToken', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true, field: 'token_hash' },
    expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' },
  }, { tableName: 'refresh_tokens', underscored: true });

  Category.hasMany(Product, { foreignKey: { name: 'categoryId', field: 'category_id' }, as: 'products', onDelete: 'RESTRICT' });
  Product.belongsTo(Category, { foreignKey: { name: 'categoryId', field: 'category_id' }, as: 'category' });
  User.hasMany(Order, { foreignKey: { name: 'userId', field: 'user_id' }, as: 'orders', onDelete: 'CASCADE' });
  Order.belongsTo(User, { foreignKey: { name: 'userId', field: 'user_id' }, as: 'customer' });
  Order.hasMany(OrderItem, { foreignKey: { name: 'orderId', field: 'order_id' }, as: 'items', onDelete: 'CASCADE' });
  OrderItem.belongsTo(Order, { foreignKey: { name: 'orderId', field: 'order_id' }, as: 'order' });
  Product.hasMany(OrderItem, { foreignKey: { name: 'productId', field: 'product_id' }, as: 'orderItems', onDelete: 'RESTRICT' });
  OrderItem.belongsTo(Product, { foreignKey: { name: 'productId', field: 'product_id' }, as: 'product' });
  User.hasMany(RefreshToken, { foreignKey: { name: 'userId', field: 'user_id' }, as: 'refreshTokens', onDelete: 'CASCADE' });
  RefreshToken.belongsTo(User, { foreignKey: { name: 'userId', field: 'user_id' }, as: 'user' });
  return { User, Category, Product, Order, OrderItem, RefreshToken };
}

module.exports = { defineModels };
