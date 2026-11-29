const summary = 'id name releaseDate status';
const detail = `${summary} additionalInfo steps { key label completed }`;

export async function graphqlRequest(query, variables = {}) {
  let res;
  try {
    res = await fetch('/api/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/graphql-response+json, application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    throw new Error(error.name === 'TimeoutError' ? 'The request timed out. Please try again.' : 'Cannot reach the server. Check your connection and try again.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.errors?.length || !body?.data) {
    throw new Error(body?.errors?.[0]?.message || 'Unable to complete the request. Please try again.');
  }
  return body.data;
}

export async function fetchReleases(offset = 0, sort = 'STATUS', statuses = null) {
  const data = await graphqlRequest(`query Releases($offset: Int!, $sort: ReleaseSort!, $statuses: [ReleaseStatus!]) { releases(limit: 20, offset: $offset, sort: $sort, statuses: $statuses) { nodes { ${summary} } pageInfo { hasNextPage nextOffset } } }`, { offset, sort, statuses });
  return data.releases;
}
export async function fetchRelease(id) {
  return (await graphqlRequest(`query Release($id: ID!) { release(id: $id) { ${detail} } }`, { id })).release;
}
export async function createRelease(input) {
  return (await graphqlRequest(`mutation Create($input: CreateReleaseInput!) { createRelease(input: $input) { ${summary} } }`, { input })).createRelease;
}
export async function setReleaseStep(id, key, completed) {
  return (await graphqlRequest(`mutation Step($id: ID!, $key: String!, $completed: Boolean!) { setReleaseStep(id: $id, key: $key, completed: $completed) { ${detail} } }`, { id, key, completed })).setReleaseStep;
}
export async function updateReleaseInfo(id, additionalInfo) {
  return (await graphqlRequest(`mutation Notes($id: ID!, $additionalInfo: String) { updateReleaseInfo(id: $id, additionalInfo: $additionalInfo) { ${detail} } }`, { id, additionalInfo })).updateReleaseInfo;
}
export async function deleteRelease(id) {
  return (await graphqlRequest('mutation Delete($id: ID!) { deleteRelease(id: $id) }', { id })).deleteRelease;
}
