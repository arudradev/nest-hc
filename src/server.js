const http = require('node:http');
const { PORT, HOST } = require('./config');
const { handleRequest } = require('./handler');

const server = http.createServer((req, res) =>
  handleRequest(req, res, { serveStatic: true })
);

server.listen(PORT, HOST, () => {
  console.log(`Hack Club Events Hub listening on http://${HOST}:${PORT}`);
});
