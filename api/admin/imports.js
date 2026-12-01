const response = require('../_lib/response');

const handlers = {
  csv: require('../_lib/handlers/imports/csv'),
  pdf: require('../_lib/handlers/imports/pdf'),
  xlsx: require('../_lib/handlers/imports/xlsx'),
  xml: require('../_lib/handlers/imports/xml'),
};

module.exports = async function handler(req, res) {
  const type = String(req.query?.type || '').toLowerCase();
  const selected = handlers[type];
  if (!selected) return response.notFound(res, 'نوع ملف غير مدعوم');
  return selected(req, res);
};
