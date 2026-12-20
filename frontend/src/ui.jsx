import { useData } from './api';
import React from 'react';
import { useState } from 'react';
import { Eye, EyeOff, Ticket, Radio } from 'lucide-react';
import { schemas, validate } from './validation';
export function Brand() {
  return (
    <div className="brand">
      <span>
        <Ticket size={26} strokeWidth={2.4} />
      </span>
      QueueLess
    </div>
  );
}
export function Live({ live }) {
  return (
    <small className="flex items-center gap-2">
      <Radio size={17} />
      {live ? 'Live' : 'Refreshing periodically'}
    </small>
  );
}
export function Load({ source, children }) {
  if (source.error)
    return (
      <div role="alert">
        {source.error.message} <button onClick={source.refresh}>Retry</button>
      </div>
    );
  return source.data ? children(source.data) : <p role="status">Loading…</p>;
}
export function Action({ children, run, className = '', disabled, confirm }) {
  const [busy, set] = useState(false),
    [error, fail] = useState('');
  return (
    <div>
      <button
        className={className}
        disabled={disabled || busy}
        onClick={async () => {
          if (confirm && !window.confirm(confirm)) return;
          set(true);
          fail('');
          try {
            await run();
          } catch (e) {
            fail(e.message);
          } finally {
            set(false);
          }
        }}
      >
        {busy ? 'Please wait…' : children}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
const labels = {
  email: 'Email address',
  password: 'Password',
  orgName: 'Organisation name',
  slug: 'Organisation slug',
  name: 'Full name',
  address: 'Address',
  prefix: 'Ticket prefix',
  description: 'Description',
  token: 'Invitation code',
};
export function Form({ type, initial = {}, submit, button }) {
  const [busy, set] = useState(false),
    [errors, fail] = useState({}),
    [show, toggle] = useState(false);
  const login = type === 'login';
  async function save(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const { data, errors } = validate(
      type,
      Object.fromEntries(new FormData(form)),
    );
    if (errors) {
      fail(errors);
      form.elements.namedItem(Object.keys(errors)[0])?.focus();
      return;
    }
    fail({});
    set(true);
    try {
      await submit(data);
    } catch (err) {
      fail({ form: err.message });
    } finally {
      set(false);
    }
  }
  return (
    <form onSubmit={save} noValidate className="fields">
      {Object.keys(schemas[type]).map((key) => {
        const secret = key === 'password';
        const label =
          key === 'name' && type === 'queue'
            ? 'Queue name'
            : key === 'name' && type === 'profile'
              ? 'Organisation name'
              : labels[key];
        const Input = key === 'description' ? 'textarea' : 'input';
        const hint =
          secret && !login
            ? 'At least 12 characters, up to 72 UTF-8 bytes.'
            : key === 'slug'
              ? 'For example, river-clinic'
              : key === 'prefix'
                ? '1–5 letters, for example GP.'
                : '';
        return (
          <div key={key}>
            <label htmlFor={type + key}>{label}</label>
            <div className="relative">
              <Input
                id={type + key}
                name={key}
                defaultValue={initial[key] || ''}
                required={!['address', 'description'].includes(key)}
                type={
                  secret && !show
                    ? 'password'
                    : key === 'email'
                      ? 'email'
                      : 'text'
                }
                autoComplete={
                  secret
                    ? login
                      ? 'current-password'
                      : 'new-password'
                    : key === 'email'
                      ? 'username'
                      : key === 'name' && !['queue', 'profile'].includes(type)
                        ? 'name'
                        : 'off'
                }
                placeholder={
                  key === 'email'
                    ? 'you@example.com'
                    : secret
                      ? 'Enter your password'
                      : ''
                }
                aria-invalid={!!errors[key]}
                aria-describedby={type + key + 'help'}
                onInput={() => errors[key] && fail({ ...errors, [key]: null })}
              />
              {secret && (
                <button
                  type="button"
                  className="eye"
                  aria-label={show ? 'Hide password' : 'Show password'}
                  onClick={() => toggle(!show)}
                >
                  {show ? <EyeOff /> : <Eye />}
                </button>
              )}
            </div>
            <div id={type + key + 'help'}>
              {errors[key] ? (
                <p role="alert">{errors[key][0]}</p>
              ) : (
                hint && <small>{hint}</small>
              )}
            </div>
          </div>
        );
      })}
      {errors.form && <p role="alert">{errors.form}</p>}
      <button disabled={busy} className="primary">
        {busy ? 'Please wait…' : button}
      </button>
    </form>
  );
}
export function List({ path, field, empty, render, interval = 0 }) {
  const [page, go] = useState(1);
  const source = useData(
    path + (path.includes('?') ? '&' : '?') + 'page=' + page,
    interval,
  );
  return (
    <Load source={source}>
      {(data) => (
        <>
          <div className="list">
            {data[field].length ? (
              data[field].map((item) => (
                <div className="row" key={item.id}>
                  {render(item, source.refresh)}
                </div>
              ))
            ) : (
              <p>{empty}</p>
            )}
          </div>
          {(page > 1 ||
            data.pagination.total > page * data.pagination.limit) && (
            <div className="actions">
              <button disabled={page === 1} onClick={() => go(page - 1)}>
                Previous
              </button>
              Page {page}
              <button
                disabled={data.pagination.total <= page * data.pagination.limit}
                onClick={() => go(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </Load>
  );
}
