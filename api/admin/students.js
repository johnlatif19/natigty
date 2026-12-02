const response = require('../_lib/response');

const handlers = {
  index: require('../_lib/handlers/students/index'),
  create: require('../_lib/handlers/students/create'),
  update: require('../_lib/handlers/students/update'),
  delete: require('../_lib/handlers/students/delete'),
  publish: require('../_lib/handlers/students/publish'),
};

function resolveAction(req) {
  const queryAction = Array.isArray(req.query?.action)
    ? req.query.action[0]
    : req.query?.action;
  if (queryAction) return String(queryAction).toLowerCase();

  // Support both direct path requests and Vercel-rewritten requests.
  const requestUrl = new URL(req.url || '/', 'http://localhost');
  const urlAction = requestUrl.searchParams.get('action');
  if (urlAction) return urlAction.toLowerCase();

  const match = requestUrl.pathname.match(/\\/api\\/admin\\/students\\/(index|create|update|delete|publish)\\/?$/i);
  if (match) return match[1].toLowerCase();

  return req.method === 'GET' ? 'index' : '';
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
