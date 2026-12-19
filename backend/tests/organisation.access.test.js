const { requireRole, ownerScope } = require('../src/middleware/role.middleware');

const admin = { id: 'owner', role: 'admin', organisation: 'clinic' };

test.each([
  [undefined, 401],
  [{ ...admin, role: 'customer' }, 403],
  [{ ...admin, role: 'staff' }, 403],
  [{ ...admin, organisation: null }, 403],
])('denies an unauthorised principal %#', (user, status) => {
  const req = { user };
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  requireRole('admin')(req, res, () => ownerScope(req, res, next));
  expect(res.status).toHaveBeenCalledWith(status);
  expect(next).not.toHaveBeenCalled();
  expect(req.ownerFilter).toBeUndefined();
});

test('the ownership filter uses only authenticated identity', () => {
  const req = { user: admin, params: { id: 'other' }, body: { owner: 'other' }, query: { organisation: 'other' } };
  const next = vi.fn();
  requireRole('admin')(req, {}, () => ownerScope(req, {}, next));
  expect(next).toHaveBeenCalledOnce();
  expect(req.ownerFilter).toEqual({ _id: 'clinic', owner: 'owner', isActive: true });
});
