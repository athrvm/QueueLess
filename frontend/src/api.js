import axios from 'axios';
import { useEffect, useState, useReducer } from 'react';
import { io } from 'socket.io-client';
const origin = import.meta.env.VITE_API_ORIGIN || 'http://localhost:5000';
const http = axios.create({
  baseURL: origin + '/api/v1',
  withCredentials: true,
  timeout: 12000,
});
export async function api(url, method = 'get', data) {
  try {
    return (await http({ url, method, data })).data.data;
  } catch (e) {
    const status = e.response?.status;
    if (status === 401 && !['/auth/login', '/auth/me'].includes(url))
      window.dispatchEvent(new Event('expired'));
    throw Object.assign(
      new Error(
        status === 429
          ? 'Too many attempts. Please wait and try again.'
          : e.response?.data?.message ||
              'Cannot reach QueueLess. Check your connection and try again.',
      ),
      { status },
    );
  }
}
export function useData(path, interval = 0) {
  const [state, set] = useState({});
  const [revision, refresh] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (!path) return;
    let active = true,
      timer;
    async function load() {
      try {
        const data = await api(path);
        if (active) set({ path, data });
      } catch (error) {
        if (active) set({ path, error });
      }
      if (active && interval) timer = setTimeout(load, interval);
    }
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [path, revision, interval]);
  return { ...(state.path === path ? state : {}), refresh };
}
// Always re-read the authorised REST snapshot after joining a room, including reconnects.
export function useLive(id, refresh, kind = 'queue') {
  const [live, set] = useState(false);
  useEffect(() => {
    set(false);
    if (!id) return;
    const socket = io(origin, {
      path: '/api/v1/socket.io',
      withCredentials: true,
    });
    socket.on('connect', async () => {
      try {
        const ack = await socket
          .timeout(5000)
          .emitWithAck(kind + ':subscribe', { [kind + 'Id']: id });
        if (socket.connected) {
          set(!!ack.ok);
          refresh();
        }
      } catch {
        set(false);
      }
    });
    socket.on('disconnect', () => set(false));
    socket.on('queue:updated', refresh);
    socket.on('customer:position', refresh);
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [id, kind, refresh]);
  return live;
}
