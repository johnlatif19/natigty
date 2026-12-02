const response = require('../_lib/response');

const handlers = {
  index: require('../_lib/handlers/students/index'),
  create: require('../_lib/handlers/students/create'),
  update: require('../_lib/handlers/students/update'),
  delete: require('../_lib/handlers/students/delete'),
  publish: require('../_lib/handlers/students/publish'),
};

module.exports = async function handler(req, res) {
  const action = String(req.query?.action || 'index').toLowerCase();
  const selected = handlers[action];
  if (!selected) return response.notFound(res, 'مسار غير موجود');
  return selected(req, res);
};
