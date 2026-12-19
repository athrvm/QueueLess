const service = require('../services/invitation.service');
const { invitationId, pagination } = require('../validators/invitation.validator');

async function create(req, res) {
  const result = await service.createInvitation(req.user, req.body.email);
  if (!result) return res.status(409).json({ success: false, message: 'Email unavailable for invitation' });
  res.status(201).json({ success: true, message: 'Staff invitation created', data: result });
}

function unavailable(res) {
  return res.status(410).json({ success: false, message: 'Invitation invalid or no longer available' });
}

async function validate(req, res) {
  const data = await service.validateInvitation(req.body.token);
  if (!data) return unavailable(res);
  res.json({ success: true, message: 'Invitation valid', data });
}

async function accept(req, res) {
  const user = await service.acceptInvitation(req.body);
  if (!user) return unavailable(res);
  if (user.unavailable) return res.status(503).json({ success: false, message: 'Staff registration unavailable' });
  if (user.conflict) return res.status(409).json({ success: false, message: 'Email already registered' });
  res.status(201).json({ success: true, message: 'Staff account created', data: { user } });
}

async function revoke(req, res) {
  const id = invitationId.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ success: false, message: 'Invalid invitation ID' });
  const invitation = await service.revokeInvitation(req.user.organisation, id.data);
  if (!invitation) return res.status(404).json({ success: false, message: 'Invitation not found' });
  if (invitation.conflict) {
    return res.status(409).json({ success: false, message: 'Only pending invitations can be revoked' });
  }
  res.json({ success: true, message: 'Invitation revoked', data: { invitation } });
}

function list(fetchRecords, message) {
  return async (req, res) => {
    const query = pagination.safeParse(req.query);
    if (!query.success) return res.status(400).json({ success: false, message: 'Invalid pagination' });
    const data = await fetchRecords(req.user.organisation, query.data);
    res.json({ success: true, message, data });
  };
}

module.exports = {
  create, validate, accept, revoke,
  invitations: list(service.listInvitations, 'Invitations retrieved'),
  staff: list(service.listStaff, 'Staff retrieved'),
};
