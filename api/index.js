const { handleRequest } = require('../src/handler');

module.exports = async function vercelHandler(req, res) {
  return handleRequest(req, res, { serveStatic: false });
};
