require('dotenv').config();
const { createApp } = require('../app');
const app = createApp();
app.locals.sequelize.sync({ alter: true })
  .then(() => { console.log('Database schema is up to date'); return app.locals.sequelize.close(); })
  .catch(error => { console.error(error); process.exitCode = 1; });
