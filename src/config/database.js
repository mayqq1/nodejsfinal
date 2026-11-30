const { Sequelize } = require('sequelize');

function createDatabase(options = {}) {
  if (options.sequelize) return options.sequelize;
  if (process.env.NODE_ENV === 'test') {
    return new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false });
  }
  const databaseUrl = process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/online_store';
  if (databaseUrl.startsWith('sqlite:')) {
    return new Sequelize({ dialect: 'sqlite', storage: databaseUrl.slice('sqlite:'.length), logging: false });
  }
  return new Sequelize(databaseUrl, {
    dialect: 'postgres', logging: false,
    pool: { max: 10, min: 0, acquire: 30000, idle: 10000 },
  });
}

module.exports = { createDatabase };
