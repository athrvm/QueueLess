import { test, expect } from '@playwright/test';
test.skip(!process.env.QL_TEST_URL, 'Use a disposable installation');
test('owner invites staff, two customers join and staff serve tickets', async ({
  browser,
}) => {
  const tag = 'river-' + Date.now();
  const password = 'QueueLess Tests 234';
  async function open(width) {
    const p = await browser.newPage({ viewport: { width, height: 850 } });
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => console.error(e.message));
    p.on('dialog', (d) => d.accept());
    await p.goto('/', { timeout: 45000 });
    await expect(p.getByText('Welcome back')).toBeVisible();
    await p.evaluate(() => document.fonts.ready);
    await fits(p);
    return p;
  }
  async function fits(p) {
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  const click = (p, text) =>
    p
      .locator('a, button')
      .and(p.getByText(text, { exact: true }))
      .first()
      .click();
  async function fill(p, values) {
    for (const [name, value] of Object.entries(values))
      await p.locator('[name="' + name + '"]').fill(value);
  }
  const email = (name) => name + tag + '@example.org';
  async function login(p, name) {
    await expect(p.getByText('Account created.', { exact: false })).toBeVisible(
      { timeout: 15000 },
    );
    await fill(p, { email: email(name), password });
    await click(p, 'Sign in');
    await expect(p.getByText('Sign out')).toBeVisible();
    await fits(p);
  }
  const owner = await open(1366);
  if (process.env.QL_SHOTS)
    await owner.screenshot({ path: '/tmp/ql9/login.png' });
  await click(owner, 'Sign in');
  await expect(owner.getByRole('alert')).toHaveCount(2);
  await click(owner, 'Register an organisation');
  await fill(owner, {
    name: 'Mira',
    orgName: 'River Clinic',
    slug: tag,
    email: email('admin'),
    password,
  });
  await click(owner, 'Create account');
  await login(owner, 'admin');
  await click(owner, 'Organisation');
  await fill(owner, { address: 'Lake Road' });
  await click(owner, 'Save organisation');
  await expect(owner.getByText('Organisation saved.')).toBeVisible();
  await click(owner, 'Staff');
  await fill(owner, { email: email('staff') });
  await click(owner, 'Create invitation');
  const token = await owner.locator('code').innerText();
  const staff = await open(768);
  await click(staff, 'Use a staff invitation');
  await fill(staff, { name: 'Sam', password, token });
  await click(staff, 'Accept invitation');
  await login(staff, 'staff');
  await click(owner, 'Queues');
  await click(owner, 'New queue');
  await fill(owner, { name: 'Consultation', prefix: 'GP' });
  await click(owner, 'Create queue');
  await owner.getByRole('checkbox').check();
  await click(owner, 'Save assignments');
  await expect(owner.getByText('Assignments saved.')).toBeVisible();
  await click(owner, 'Pause queue');
  await click(owner, 'Resume queue');
  await expect(owner.getByText('Pause queue')).toBeVisible();
  await staff.reload();
  await click(staff, 'Open queue');
  await expect(staff.getByText('Live', { exact: true })).toBeVisible();
  const board = await browser.newPage();
  await board.goto(await owner.getByText('Live board').evaluate((a) => a.href));
  await expect(board.getByText('Now serving')).toBeVisible();
  async function join(name, width) {
    const p = await open(width);
    await click(p, 'Create an account');
    await fill(p, { name, email: email(name), password });
    await click(p, 'Create account');
    await login(p, name);
    await click(p, 'Find a queue');
    await fill(p, { query: tag });
    await click(p, 'Search');
    await expect(p.getByText('View queues')).toHaveCount(1);
    await click(p, 'View queues');
    await click(p, 'Join queue');
    await expect(p.getByText('Live', { exact: true })).toBeVisible();
    await fits(p);
    return p;
  }
  const a = await join('Jo', 375),
    b = await join('Alex', 320);
  await expect(b.getByText('Position 2')).toBeVisible();
  await click(staff, 'Call next');
  await expect(a.getByText('It’s your turn')).toBeVisible({ timeout: 4500 });
  await expect(b.getByText('Position 1')).toBeVisible({ timeout: 4500 });
  await expect(board.getByText('GP001')).toBeVisible();
  if (process.env.QL_SHOTS) {
    await b.screenshot({ path: '/tmp/ql9/ticket.png' });
    await staff.screenshot({ path: '/tmp/ql9/staff.png' });
  }
  await click(staff, 'Complete');
  await expect(a.getByText('Ticket completed')).toBeVisible();
  await click(staff, 'Call next');
  await click(staff, 'Skip');
  await expect(b.getByText('Ticket skipped')).toBeVisible();
  await a.locator('nav a').first().click();
  await click(a, 'View ticket');
  await expect(a.getByText('Ticket completed')).toBeVisible();
  await click(b, 'Find a queue');
  await fill(b, { query: tag });
  await click(b, 'Search');
  await expect(b.getByText('View queues')).toHaveCount(1);
  await click(b, 'View queues');
  await click(b, 'Join queue');
  await click(b, 'Leave queue');
  await expect(b.getByText('Ticket cancelled')).toBeVisible();
  await click(staff, 'Sign out');
  await expect(staff.getByText('Welcome back')).toBeVisible();
  for (const p of [a, b, staff, owner, board]) await p.close();
});
