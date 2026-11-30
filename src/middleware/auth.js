const jwt = require('jsonwebtoken');

function authRequired(User) {
  return async (req, res, next) => {
    try {
      const header = req.headers.authorization || '';
      const [scheme, token] = header.split(' ');
      if (scheme !== 'Bearer' || !token) return res.status(401).json({ error: 'Требуется access-токен' });
      const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET || 'development-access-secret');
      const user = await User.findByPk(payload.sub);
      if (!user) return res.status(401).json({ error: 'Пользователь не найден' });
      req.user = user;
      next();
    } catch (error) {
      return res.status(401).json({ error: 'Недействительный или истёкший access-токен' });
    }
  };
}

function allowRoles(...roles) {
  return (req, res, next) => roles.includes(req.user.role)
    ? next() : res.status(403).json({ error: 'Недостаточно прав' });
}

module.exports = { authRequired, allowRoles };
