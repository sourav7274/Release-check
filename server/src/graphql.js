const { buildSchema, GraphQLError } = require('graphql');
const { z } = require('zod');
const db = require('./db');
const STEPS = require('./constants/steps');
const { getDefaultStepState } = require('./utils/computeStatus');

const schema = buildSchema(`
  enum ReleaseStatus { planned ongoing done }
  enum ReleaseSort { STATUS DATE_ASC DATE_DESC }
  type StepDefinition { key: String!, label: String! }
  type ReleaseStep { key: String!, label: String!, completed: Boolean! }
  type Release {
    id: ID!
    name: String!
    releaseDate: String!
    status: ReleaseStatus!
    additionalInfo: String
    steps: [ReleaseStep!]!
    createdAt: String!
    updatedAt: String!
  }
  type PageInfo { hasNextPage: Boolean!, nextOffset: Int }
  type ReleasePage { nodes: [Release!]!, pageInfo: PageInfo! }
  input CreateReleaseInput { name: String!, releaseDate: String!, additionalInfo: String }
  type Query {
    releases(limit: Int = 20, offset: Int = 0, sort: ReleaseSort = STATUS, statuses: [ReleaseStatus!]): ReleasePage!
    release(id: ID!): Release!
    steps: [StepDefinition!]!
  }
  type Mutation {
    createRelease(input: CreateReleaseInput!): Release!
    setReleaseStep(id: ID!, key: String!, completed: Boolean!): Release!
    updateReleaseInfo(id: ID!, additionalInfo: String): Release!
    deleteRelease(id: ID!): Boolean!
  }
`);

const idSchema = z.string().uuid();
const notesSchema = z.string().trim().max(10000).nullable().optional();
const createSchema = z.object({
  name: z.string().trim().min(1, 'Release name is required.').max(120),
  releaseDate: z.string().datetime({ offset: true }),
  additionalInfo: notesSchema,
}).strict();
const stepSchema = z.object({ id: idSchema, key: z.enum(STEPS.map(s => s.key)), completed: z.boolean() }).strict();
// SQL ordering is selected only from these fixed strings, never client-supplied SQL.
const releaseOrders = {
  STATUS: "CASE status WHEN 'ongoing' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END, release_date, id",
  DATE_ASC: 'release_date ASC, id ASC',
  DATE_DESC: 'release_date DESC, id ASC',
};

function validate(validator, input) {
  const parsed = validator.safeParse(input);
  if (!parsed.success) throw new GraphQLError(parsed.error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '), { extensions: { code: 'BAD_USER_INPUT' } });
  return parsed.data;
}

function toRelease(row) {
  if (!row) throw new GraphQLError('Release not found.', { extensions: { code: 'NOT_FOUND' } });
  return { id: row.id, name: row.name, releaseDate: row.release_date.toISOString(), status: row.status,
    additionalInfo: row.additional_info, steps: STEPS.map(s => ({ ...s, completed: row.step_state[s.key] === true })),
    createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString() };
}

function safeResolver(fn) {
  return async (...args) => {
    try { return await fn(...args); } catch (error) {
      if (error instanceof GraphQLError) throw error;
      if (error.code === '23505') throw new GraphQLError('An active release with this name already exists.', { extensions: { code: 'CONFLICT' } });
      console.error('Database operation failed:', error.code || error.name);
      throw new GraphQLError('Unable to complete the request. Please try again.', { extensions: { code: 'SERVICE_UNAVAILABLE' } });
    }
  };
}

const rootValue = {
  steps: () => STEPS,
  releases: safeResolver(async ({ limit, offset, sort, statuses }) => {
    validate(z.object({ limit: z.number().int().min(1).max(100), offset: z.number().int().min(0).max(100000), sort: z.enum(['STATUS', 'DATE_ASC', 'DATE_DESC']),
      statuses: z.array(z.enum(['planned', 'ongoing', 'done'])).max(3).nullable().optional() }), { limit, offset, sort, statuses });
    // statuses omitted/null = every status; an empty list matches nothing.
    const result = await db.query(`SELECT * FROM releases WHERE deleted_at IS NULL AND ($3::text[] IS NULL OR status = ANY($3::text[]))
      ORDER BY ${releaseOrders[sort]}
      LIMIT $1 OFFSET $2`, [limit + 1, offset, statuses ?? null]);
    const hasNextPage = result.rows.length > limit;
    return { nodes: result.rows.slice(0, limit).map(toRelease), pageInfo: { hasNextPage, nextOffset: hasNextPage ? offset + limit : null } };
  }),
  release: safeResolver(async ({ id }) => {
    validate(idSchema, id);
    const result = await db.query('SELECT * FROM releases WHERE id = $1 AND deleted_at IS NULL', [id]);
    return toRelease(result.rows[0]);
  }),
  createRelease: safeResolver(async ({ input }) => {
    const data = validate(createSchema, input);
    const result = await db.query(`INSERT INTO releases (name, release_date, additional_info, step_state)
      VALUES ($1, $2, $3, $4::jsonb) RETURNING *`, [data.name, data.releaseDate, data.additionalInfo || null, JSON.stringify(getDefaultStepState())]);
    return toRelease(result.rows[0]);
  }),
  setReleaseStep: safeResolver(async (input) => {
    const { id, key, completed } = validate(stepSchema, input);
    // Update one property atomically so changes to other steps survive concurrent writes.
    const result = await db.query(`UPDATE releases SET step_state = jsonb_set(step_state, ARRAY[$2]::text[], to_jsonb($3::boolean), false),
      updated_at = clock_timestamp() WHERE id = $1 AND deleted_at IS NULL RETURNING *`, [id, key, completed]);
    return toRelease(result.rows[0]);
  }),
  updateReleaseInfo: safeResolver(async (input) => {
    const { id, additionalInfo } = validate(z.object({ id: idSchema, additionalInfo: notesSchema }).strict(), input);
    const result = await db.query(`UPDATE releases SET additional_info = $2, updated_at = clock_timestamp()
      WHERE id = $1 AND deleted_at IS NULL RETURNING *`, [id, additionalInfo || null]);
    return toRelease(result.rows[0]);
  }),
  deleteRelease: safeResolver(async ({ id }) => {
    validate(idSchema, id);
    const result = await db.query(`UPDATE releases SET deleted_at = clock_timestamp(), updated_at = clock_timestamp()
      WHERE id = $1 AND deleted_at IS NULL RETURNING id`, [id]);
    if (!result.rowCount) toRelease(null);
    return true;
  }),
};

module.exports = { schema, rootValue };
