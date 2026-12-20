import React from 'react';
import { useState } from 'react';
import {
  Routes,
  Route,
  Link,
  Navigate,
  useParams,
  useNavigate,
} from 'react-router-dom';
import { ArrowRight, Search, Ticket } from 'lucide-react';
import { api, useData, useLive } from './api';
import { Action, Brand, List, Live, Load } from './ui';
export function Customer() {
  return (
    <Routes>
      <Route index element={<History />} />
      <Route path="find" element={<Discover />} />
      <Route path="organisation/:id" element={<Organisation />} />
      <Route path="ticket/:id" element={<Tracking />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
function History() {
  return (
    <>
      <div className="heading">
        <h1>My tickets</h1>
        <Link className="primary" to="/find">
          Find a queue <ArrowRight />
        </Link>
      </div>
      <List
        path="/entries/my"
        interval={12000}
        field="entries"
        empty="No tickets yet. Find an organisation to join your first queue."
        render={(e) => (
          <>
            <div>
              <strong>{e.token}</strong>
              <small>{new Date(e.joinedAt).toLocaleString('en-GB')}</small>
            </div>
            <span className="status">{e.status}</span>
            <Link to={'/ticket/' + e.id}>
              View ticket <ArrowRight />
            </Link>
          </>
        )}
      />
    </>
  );
}
function Discover() {
  const [query, set] = useState('');
  return (
    <>
      <h1>Find a queue</h1>
      <search>
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            set(e.target.elements.query.value.trim());
          }}
        >
          <input
            name="query"
            type="search"
            aria-label="Organisation name"
            placeholder="Search by organisation name"
            maxLength={100}
          />
          <button className="primary">
            <Search />
            Search
          </button>
        </form>
      </search>
      <List
        key={query}
        path={'/organisations?q=' + encodeURIComponent(query)}
        field="organisations"
        empty="No organisations found. Try another name."
        render={(o) => (
          <>
            <div>
              <strong>{o.name}</strong>
              <small>{o.address || o.slug}</small>
            </div>
            <Link to={'/organisation/' + o.id}>
              View queues <ArrowRight />
            </Link>
          </>
        )}
      />
    </>
  );
}
function Organisation() {
  const { id } = useParams(),
    navigate = useNavigate();
  const org = useData('/organisations/' + id);
  return (
    <>
      <Link to="/find">← Find a queue</Link>
      <Load source={org}>
        {({ organisation: o }) => (
          <>
            <h1>{o.name}</h1>
            <p>{o.address}</p>
            <p>{o.description}</p>
            <h2>Open queues</h2>
            <List
              path={'/queues/public?organisation=' + id}
              interval={15000}
              field="queues"
              empty="No queues are open here at the moment."
              render={(q) => (
                <>
                  <div>
                    <strong>{q.name}</strong>
                    <small>{q.description}</small>
                  </div>
                  <Link to={'/display/' + q.id} target="_blank">
                    Live board
                  </Link>
                  <Action
                    className="primary"
                    run={async () => {
                      const { entry } = await api(
                        '/queues/' + q.id + '/join',
                        'post',
                        {},
                      );
                      navigate('/ticket/' + entry.id);
                    }}
                  >
                    Join queue
                  </Action>
                </>
              )}
            />
          </>
        )}
      </Load>
    </>
  );
}
function Tracking() {
  const { id } = useParams();
  const ticket = useData('/entries/' + id, 12000);
  const e = ticket.data?.entry;
  const active = ['called', 'waiting'].includes(e?.status);
  const live = useLive(active && e.queue, ticket.refresh);
  const board = useData(
    e && '/queues/' + e.queue + '/display',
    active ? 15000 : 0,
  );
  return (
    <>
      <Link to="/">← My tickets</Link>
      <Load source={ticket}>
        {({ entry }) => (
          <section className="paper">
            <Ticket />
            <h1>{board.data?.name || 'Your ticket'}</h1>
            <p>{board.data?.organisation}</p>
            <div aria-live="polite">
              <div className="number">{entry.token}</div>
              <h2>
                {entry.status === 'called'
                  ? 'It’s your turn'
                  : entry.position
                    ? 'Position ' + entry.position
                    : 'Ticket ' + entry.status}
              </h2>
              {active && (
                <p>
                  Now serving <b>{entry.currentlyServing || '—'}</b> ·{' '}
                  {entry.status !== 'called' && board.data?.status === 'paused'
                    ? 'Queue paused'
                    : entry.status === 'called'
                      ? 'Please go to the counter'
                      : entry.position === 1
                        ? 'You’re next'
                        : entry.position
                          ? entry.position - 1 + ' ahead'
                          : 'Please go to the counter'}
                </p>
              )}
            </div>
            <div className="actions">
              {active && <Live live={live} />}
              {entry.status === 'waiting' && (
                <Action
                  confirm="Leave this queue and lose your place?"
                  run={async () => {
                    await api('/entries/' + id + '/cancel', 'patch', {});
                    ticket.refresh();
                  }}
                >
                  Leave queue
                </Action>
              )}
            </div>
          </section>
        )}
      </Load>
    </>
  );
}
export function Display() {
  const { id } = useParams();
  const source = useData('/queues/' + id + '/display', 5000);
  return (
    <main className="board">
      <Brand />
      <Load source={source}>
        {(q) => (
          <>
            <h1>
              {q.organisation} · {q.name}
            </h1>
            <p className="capitalize">
              {q.status} · {q.waiting} waiting
            </p>
            <section aria-live="polite">
              <h2>Now serving</h2>
              <div className="number">{q.currentlyServing || '—'}</div>
              <p>Recently called</p>
              <strong>{q.recent.join('  ·  ') || '—'}</strong>
            </section>
          </>
        )}
      </Load>
    </main>
  );
}
