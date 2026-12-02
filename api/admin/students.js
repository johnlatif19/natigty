const response = require('../_lib/response');

const handlers = {
  index: require('../_lib/handlers/students/index'),
  create: require('../_lib/handlers/students/create'),
  update: require('../_lib/handlers/students/update'),
  delete: require('../_lib/handlers/students/delete'),
  publish: require('../_lib/handlers/students/publish'),
};

function resolveAction(req) {
  const queryAction = Array.isArray(req.query?.action) ? req.query.action[0] : req.query?.action;
  if (queryAction) return String(queryAction).toLowerCase();

  const requestUrl = new URL(req.url || '/', 'http://localhost');
  const urlAction = requestUrl.searchParams.get('action');
  if (urlAction) return urlAction.toLowerCase();

  const parts = requestUrl.pathname.split('/').filter(Boolean);
  if (parts[0] === 'api' && parts[1] === 'admin' && parts[2] === 'students' && handlers[parts[3]]) {
    return parts[3].toLowerCase();
  }
  if (req.method === 'GET') return 'index';
  // POST to the collection endpoint is the legacy create operation.
  if (req.method === 'POST') return 'create';
  return '';
}

module.exports = async function handler(req, res) {
  const action = resolveAction(req);
  const selected = handlers[action];
  if (!selected) {
    if (!action) return response.badRequest(res, 'عملية الطلاب غير محددة');
    return response.notFound(res, 'مسار غير موجود');
  }
  return selected(req, res);
};