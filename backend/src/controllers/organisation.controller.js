const { organisationId, organisationUpdate, discoveryQuery } = require('../validators/organisation.validator');
const {
  registerOrganisation, getOwnedOrganisation, updateOwnedOrganisation,
  getPublicOrganisation, listPublicOrganisations,
} = require('../services/organisation.service');

async function register(req, res) {
  const result = await registerOrganisation(req.body);
  if (result.unavailable) {
    return res.status(503).json({ success: false, message: 'Organisation registration unavailable' });
  }
  if (result.conflict) {
    const message = result.conflict === 'slug' ? 'Organisation slug already taken' : 'Email already registered';
    return res.status(409).json({ success: false, message });
  }
  res.status(201).json({ success: true, message: 'Organisation registered', data: result });
}

function notFound(res) {
  return res.status(404).json({ success: false, message: 'Organisation not found' });
}

async function getMine(req, res) {
  const organisation = await getOwnedOrganisation(req.ownerFilter);
  if (!organisation) return notFound(res);
  res.json({ success: true, message: 'Organisation retrieved', data: { organisation } });
}

async function update(req, res) {
  const id = organisationId.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ success: false, message: 'Invalid organisation ID' });
  if (id.data !== String(req.ownerFilter._id)) return notFound(res);

  const input = organisationUpdate.safeParse(req.body);
  if (!input.success) {
    return res.status(400).json({ success: false, message: 'Invalid organisation changes' });
  }
  const organisation = await updateOwnedOrganisation(req.ownerFilter, input.data);
  if (!organisation) return notFound(res);
  if (organisation.conflict) {
    return res.status(409).json({ success: false, message: 'Organisation slug already taken' });
  }
  res.json({ success: true, message: 'Organisation updated', data: { organisation } });
}

async function getPublic(req, res) {
  const id = organisationId.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ success: false, message: 'Invalid organisation ID' });
  const organisation = await getPublicOrganisation(id.data);
  if (!organisation) return notFound(res);
  res.json({ success: true, message: 'Organisation retrieved', data: { organisation } });
}

async function listPublic(req, res) {
  const query = discoveryQuery.safeParse(req.query);
  if (!query.success) return res.status(400).json({ success: false, message: 'Invalid search parameters' });
  const data = await listPublicOrganisations(query.data);
  res.json({ success: true, message: 'Organisations retrieved', data });
}

module.exports = { register, getMine, update, getPublic, listPublic };
