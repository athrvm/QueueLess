import React from 'react';
import { createRoot } from 'react-dom/client';
import { useState, useEffect } from 'react';
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  NavLink,
  Navigate,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { LogOut, ArrowRight, Building2, KeyRound } from 'lucide-react';
import { api, useData } from './api';
import { Action, Brand, Form, Load } from './ui';
import { Customer, Display } from './Customer';
import { Admin, Staff } from './Work';
import '@fontsource-variable/dm-sans';
import './style.css';
import park from './park.svg';

const titles = {
  login: 'Welcome back',
  register: 'Create an account',
  organisation: 'Register your organisation',
  accept: 'Join your team',
};
function Access({ setUser, expired }) {
  const navigate = useNavigate();
  const { pathname, state } = useLocation();
  const type = pathname.slice(1) || 'login';
  if (!Object.hasOwn(titles, type)) return <Navigate to="/" replace />;
  const login = type === 'login';
  async function submit(values) {
    if (login) {
      const { user } = await api('/auth/login', 'post', values);
      navigate('/', { replace: true });
      setUser(user);
      return;
    }
    if (type === 'organisation') {
      const { orgName, slug, ...admin } = values;
      await api('/organisations', 'post', {
        admin,
        organisation: { name: orgName, slug },
      });
    } else
      await api(
        type === 'accept' ? '/invitations/accept' : '/auth/register',
        'post',
        values,
      );
    navigate('/', { state: { created: true }, replace: true });
  }
  return (
    <main className="access">
      <aside>
        <Brand />
        <h2>
          Your turn,
          <br />
          <span className="tagline">on your terms.</span>
        </h2>
        <p>
          Join a queue, follow your place live and
          <br className="hidden lg:block" /> come back when it’s your turn.
        </p>
        <img src={park} alt="" />
      </aside>
      <section className="gate">
        <div className="mobile">
          <Brand />
        </div>
        <div className="panel">
          <h1>{titles[type]}</h1>
          <p>
            {login
              ? 'Sign in to your QueueLess account.'
              : type === 'accept'
                ? 'Use the code shared by your organisation.'
                : type === 'organisation'
                  ? 'You’ll manage queues and invite staff as the admin.'
                  : 'Find a queue and track your ticket.'}
          </p>
          {login && state?.created ? (
            <p role="status">Account created. Sign in to continue.</p>
          ) : (
            login &&
            expired && (
              <p role="alert">Your session ended. Please sign in again.</p>
            )
          )}
          <Form
            key={type}
            type={type}
            submit={submit}
            button={
              <>
                {login
                  ? 'Sign in'
                  : type === 'accept'
                    ? 'Accept invitation'
                    : 'Create account'}{' '}
                <ArrowRight />
              </>
            }
          />
          <div className="centre">
            {login ? (
              <>
                New to QueueLess? <Link to="/register">Create an account</Link>
              </>
            ) : (
              <>
                Already registered? <Link to="/">Sign in</Link>
              </>
            )}
          </div>
          {login && (
            <div className="secondary">
              <Link to="/organisation">
                <Building2 />
                Register an organisation
              </Link>
              <Link to="/accept">
                <KeyRound />
                Use a staff invitation
              </Link>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
const tabs = {
  customer: [
    ['', 'My tickets'],
    ['find', 'Find a queue'],
  ],
  staff: [['', 'Assigned queues']],
  admin: [
    ['', 'Queues'],
    ['team', 'Staff'],
    ['settings', 'Organisation'],
  ],
};
function Session() {
  const session = useData('/auth/me');
  const [user, set] = useState(),
    [expired, expire] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    function end() {
      set(null);
      expire(true);
      navigate('/', { replace: true });
    }
    window.addEventListener('expired', end);
    return () => window.removeEventListener('expired', end);
  }, [navigate]);
  const current = user === undefined ? session.data?.user : user;
  if (user === undefined && !session.data && session.error?.status !== 401)
    return (
      <main className="wrap">
        <Load source={session}>{() => null}</Load>
      </main>
    );
  if (!current)
    return (
      <Access
        expired={expired}
        setUser={(u) => {
          expire(false);
          set(u);
        }}
      />
    );
  const View = { customer: Customer, admin: Admin, staff: Staff }[current.role];
  return (
    <>
      <header>
        <div className="bar">
          <Brand />
          <nav>
            {tabs[current.role].map(([path, text]) => (
              <NavLink key={path} end to={'/' + path}>
                {text}
              </NavLink>
            ))}
          </nav>
          <div className="identity">
            <strong>{current.name}</strong>
            <small>{current.role}</small>
          </div>
          <Action
            run={async () => {
              await api('/auth/logout', 'post', {});
              set(null);
              navigate('/', { replace: true });
            }}
          >
            <LogOut />
            Sign out
          </Action>
        </div>
      </header>
      <main className="wrap">
        <View user={current} />
      </main>
    </>
  );
}
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Routes>
      <Route path="/display/:id" element={<Display />} />
      <Route path="*" element={<Session />} />
    </Routes>
  </BrowserRouter>,
);
