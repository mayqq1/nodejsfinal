require('dotenv').config();
const { createApp } = require('./app');

const app = createApp();
const port = Number(process.env.PORT || 3000);
app.locals.sequelize.authenticate()
  .then(() => app.locals.sequelize.sync())
  .then(() => app.listen(port, () => console.log(`Online Store API listening on ${port}`)))
  .catch(error => { console.error('Database connection failed:', error.message); process.exit(1); });
