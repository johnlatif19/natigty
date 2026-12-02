const response = require('../_lib/response');

const handlers = {
  csv: require('../_lib/handlers/imports/csv'),
  pdf: require('../_lib/handlers/imports/pdf'),
  xlsx: require('../_lib/handlers/imports/xlsx'),
  xml: require('../_lib/handlers/imports/xml'),
};

function resolveType(req) {
  const queryType = Array.isArray(req.query?.type)
    ? req.query.type[0]
    : req.query?.type;
  if (queryType) return String(queryType).toLowerCase();

  const requestUrl = new URL(req.url || '/', 'http://localhost');
  const urlType = requestUrl.searchParams.get('type');
  if (urlType) return urlType.toLowerCase();

  const match = requestUrl.pathname.match(/\\/api\\/admin\\/imports\\/(csv|pdf|xlsx|xml)\\/?$/i);
  return match ? match[1].toLowerCase() : '';
}

module.exports = async function handler(req, res) {
  const type = resolveType(req);
  const selected = handlers[type];
  if (!selected) return response.notFound(res, 'نوع ملف غير مدعوم');
  return selected(req, res);
};
