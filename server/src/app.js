const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { createHandler } = require('graphql-http/lib/use/express');
const { depthLimit } = require('@graphile/depth-limit');
const { GraphQLError } = require('graphql');
const { schema, rootValue } = require('./graphql');
const db = require('./db');

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173', methods: ['GET', 'POST', 'OPTIONS'] }));
app.use(express.json({ limit: '32kb' }));
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

app.get('/api/health', async (_req, res) => {
  try {
    await db.query('SELECT id FROM releases LIMIT 1');
    res.json({ status: 'ok', database: 'postgresql' });
  } catch {
    res.status(503).json({ status: 'unavailable', message: 'Database is unavailable or migrations are pending.' });
  }
});

function operationSizeLimit(context) {
  let fields = 0;
  return { Field(node) { if (++fields === 201) context.reportError(new GraphQLError('Query exceeds the 200-field limit.', { nodes: node })); } };
}

app.all('/api/graphql', createHandler({ schema, rootValue,
  validationRules: [depthLimit({ maxDepth: 8, maxListDepth: 3 }), operationSizeLimit],
}));
app.use('/api', (_req, res) => res.status(404).json({ error: 'Unknown endpoint. Use /api/graphql.' }));
app.use((err, _req, res, _next) => {
  const status = err.type === 'entity.too.large' ? 413 : err instanceof SyntaxError ? 400 : 500;
  res.status(status).json({ error: status === 413 ? 'Request body is too large.' : status === 400 ? 'Invalid JSON body.' : 'Unexpected server error.' });
});

module.exports = app;
