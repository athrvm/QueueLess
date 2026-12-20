import React from 'react';
import { useState, useEffect } from 'react';
import {
  Routes,
  Route,
  Link,
  Navigate,
  useParams,
  useNavigate,
} from 'react-router-dom';
import { ArrowRight, Plus, Monitor } from 'lucide-react';
import { api, useData, useLive } from './api';
import { Action, List, Live, Load, Form } from './ui';
export function Admin() {
  return (
    <Routes>
      <Route index element={<Queues admin />} />
      <Route path="new" element={<NewQueue />} />
      <Route path="queue/:id" element={<Manage />} />
      <Route path="settings" element={<Settings />} />
      <Route path="team" element={<Team />} />
      <Route path="*" element={<Navigate replace to="/" />} />
    </Routes>
  );
}
export function Staff() {
  return (
    <Routes>
      <Route index element={<Queues />} />
      <Route path="queue/:id" element={<Counter />} />
      <Route path="*" element={<Navigate replace to="/" />} />
    </Routes>
  );
}
function Queues({ admin }) {
  return (
    <>
      <div className="heading">
        <h1>{admin ? 'Queues' : 'Assigned queues'}</h1>
        {admin && (
          <Link to="/new" className="primary">
            <Plus />
            New queue
          </Link>
        )}
      </div>
      <List
        path={admin ? '/queues' : '/queues/assigned'}
        interval={10000}
        field="queues"
        empty={
          admin
            ? 'Create a queue to start issuing tickets.'
            : 'No queues assigned. Ask your admin to add you to one.'
        }
        render={(q) => (
          <>
            <div>
              <strong>{q.name}</strong>
              <small>
                {q.prefix} · {q.description || 'Ticket prefix'}
              </small>
            </div>
            <span className="status">{q.status}</span>
            <Link to={'/queue/' + q.id}>
              {admin ? 'Manage' : 'Open queue'} <ArrowRight />
            </Link>
          </>
        )}
      />
    </>
  );
}
function NewQueue() {
  const go = useNavigate();
  return (
    <section className="edit">
      <Link to="/">← Queues</Link>
      <h1>New queue</h1>
      <Form
        type="queue"
        submit={async (values) => {
          const { queue } = await api('/queues', 'post', values);
          go('/queue/' + queue.id, { replace: true });
        }}
        button="Create queue"
      />
    </section>
  );
}
function Settings() {
  const org = useData('/organisations/me');
  const [saved, set] = useState(false);
  return (
    <section className="edit">
      <h1>Organisation</h1>
      <Load source={org}>
        {({ organisation: o }) => (
          <div onInput={() => set(false)}>
            <Form
              type="profile"
              initial={o}
              submit={async (values) => {
                await api('/organisations/' + o.id, 'patch', values);
                set(true);
                org.refresh();
              }}
              button="Save organisation"
            />
            {saved && <p role="status">Organisation saved.</p>}
          </div>
        )}
      </Load>
    </section>
  );
}
function Team() {
  const [token, set] = useState('');
  return (
    <>
      <h1>Staff</h1>
      <section className="edit">
        <h2>Invite a staff member</h2>
        <Form
          type="invite"
          button="Create invitation"
          submit={async (values) =>
            set((await api('/invitations', 'post', values)).token)
          }
        />
        {token && (
          <div role="status">
            Share this code privately with the invitee. It is shown only once.
            <code className="block my-3">{token}</code>
            <button onClick={() => set('')}>Hide code</button>
          </div>
        )}
      </section>
      <h2>Staff directory</h2>
      <List
        field="staff"
        interval={10000}
        path="/staff"
        empty="No staff have joined yet."
        render={(s) => (
          <>
            <strong>{s.name}</strong>
            <span>{s.email}</span>
            <span>{s.isActive ? 'Active' : 'Inactive'}</span>
          </>
        )}
      />
      <h2>Invitations</h2>
      <List
        key={token}
        interval={10000}
        path="/invitations"
        field="invitations"
        empty="No invitations yet."
        render={(i, refresh) => (
          <>
            <strong>{i.email}</strong>
            <span className="status">{i.status}</span>
            {i.status === 'pending' && (
              <Action
                confirm="Revoke this invitation?"
                run={async () => {
                  await api('/invitations/' + i.id + '/revoke', 'patch', {});
                  set('');
                  refresh();
                }}
              >
                Revoke
              </Action>
            )}
          </>
        )}
      />
    </>
  );
}
function QueueTitle({ id, name, live }) {
  return (
    <>
      <Link to="/">← Queues</Link>
      <div className="heading">
        <h1>{name}</h1>
        <Live live={live} />
        <Link to={'/display/' + id} target="_blank">
          <Monitor />
          Live board
        </Link>
      </div>
    </>
  );
}
function Manage() {
  const { id } = useParams(),
    path = '/queues/' + id;
  const queue = useData(path),
    stats = useData(path + '/statistics', 12000);
  const live = useLive(id, stats.refresh);
  const [notice, set] = useState('');
  return (
    <Load source={queue}>
      {({ queue: q }) => (
        <>
          <QueueTitle id={id} name={q.name} live={live} />
          <Load source={stats}>
            {(s) => (
              <>
                <div className="metrics">
                  {Object.entries(s.counts).map(([key, n]) => (
                    <div key={key}>
                      <strong>{n}</strong>
                      {key}
                    </div>
                  ))}
                </div>
                <div className="actions">
                  <b className="capitalize">{s.status}</b>
                  <Action
                    run={async () => {
                      await api(path + '/status', 'patch', {
                        status: s.status === 'active' ? 'paused' : 'active',
                      });
                      stats.refresh();
                    }}
                  >
                    {s.status === 'active' ? 'Pause queue' : 'Resume queue'}
                  </Action>
                </div>
              </>
            )}
          </Load>
          <div className="columns">
            <section>
              <h2>Queue details</h2>
              <div onInput={() => set('')}>
                <Form
                  type="queue"
                  initial={q}
                  button="Save queue"
                  submit={async (v) => {
                    await api(path, 'patch', v);
                    queue.refresh();
                    set('Queue saved.');
                  }}
                />
                {notice && <p role="status">{notice}</p>}
              </div>
            </section>
            <Assignments queue={q} key={q.id} />
          </div>
        </>
      )}
    </Load>
  );
}
function Assignments({ queue }) {
  const [ids, set] = useState(queue.staffIds),
    [saved, mark] = useState(false);
  return (
    <section>
      <h2>Assigned staff</h2>
      <List
        field="staff"
        path="/staff"
        empty="Invite staff from the Staff tab first."
        render={(s) => (
          <label className="staff-option">
            <input
              type="checkbox"
              checked={ids.includes(s.id)}
              disabled={!s.isActive && !ids.includes(s.id)}
              onChange={(e) => {
                mark(false);
                set(
                  e.target.checked
                    ? [...ids, s.id]
                    : ids.filter((i) => i !== s.id),
                );
              }}
            />
            <span>
              {s.name} ({s.email})
            </span>
          </label>
        )}
      />
      {ids.length > 100 && <p role="alert">Select up to 100 people.</p>}
      <Action
        disabled={ids.length > 100}
        run={async () => {
          await api('/queues/' + queue.id + '/staff', 'patch', {
            staffIds: ids,
          });
          mark(true);
        }}
      >
        Save assignments
      </Action>
      {saved && <p role="status">Assignments saved.</p>}
    </section>
  );
}
function Counter() {
  const { id } = useParams(),
    path = '/queues/' + id;
  const stats = useData(path + '/statistics', 10000);
  const live = useLive(id, stats.refresh);
  const called = useData(path + '/entries?status=called', 8000);
  const display = useData(path + '/display', 15000);
  const [version, bump] = useState(0);
  const refreshCalled = called.refresh;
  useEffect(() => {
    if (stats.data?.currentlyServing) refreshCalled();
  }, [stats.data?.currentlyServing, refreshCalled]);
  async function act(url, method) {
    try {
      await api(url, method, {});
    } finally {
      stats.refresh();
      called.refresh();
      bump((n) => n + 1);
    }
  }
  return (
    <>
      <QueueTitle
        id={id}
        name={display.data?.name || 'Service counter'}
        live={live}
      />
      <Load source={stats}>
        {(s) => (
          <>
            <section className="service">
              <p className="capitalize">
                {s.status} · {s.counts.waiting} waiting
              </p>
              <h2>Now serving</h2>
              <div className="number">{s.currentlyServing || '—'}</div>
              {!s.currentlyServing ? (
                <Action
                  className="primary"
                  disabled={!s.counts.waiting || s.status !== 'active'}
                  run={() => act(path + '/call-next', 'post')}
                >
                  Call next
                </Action>
              ) : (
                <Load source={called}>
                  {({ entries: [e] }) =>
                    e && e.token === s.currentlyServing ? (
                      <>
                        <p>{e.customer?.name}</p>
                        <div className="actions">
                          <Action
                            className="primary"
                            run={() =>
                              act('/entries/' + e.id + '/complete', 'patch')
                            }
                          >
                            Complete
                          </Action>
                          <Action
                            confirm={'Skip ' + e.token + '?'}
                            run={() =>
                              act('/entries/' + e.id + '/skip', 'patch')
                            }
                          >
                            Skip
                          </Action>
                        </div>
                      </>
                    ) : (
                      <p>Refreshing ticket…</p>
                    )
                  }
                </Load>
              )}
            </section>
            <h2>Waiting customers</h2>
            <List
              key={version + '-' + s.total + '-' + s.counts.waiting}
              interval={10000}
              path={path + '/entries'}
              field="entries"
              empty="No customers waiting."
              render={(e) => (
                <>
                  <strong>{e.token}</strong>
                  <span>{e.customer?.name}</span>
                  <small>
                    {new Date(e.joinedAt).toLocaleTimeString('en-GB')}
                  </small>
                </>
              )}
            />
          </>
        )}
      </Load>
    </>
  );
}
