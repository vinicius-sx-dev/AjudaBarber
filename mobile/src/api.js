import { createContext, useContext, useEffect, useRef, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';

const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '');
const context = createContext(null);

async function request(path, options = {}) {
  if (!base || !/^https?:\/\//.test(base)) throw new Error('Configure o endereço HTTP(S) da API no .env.');
  let res;
  try {
    res = await fetch(base + path, {
      method: options.method || 'GET',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.token ? { Authorization: 'Bearer ' + options.token } : {}),
        ...(options.key ? { 'Idempotency-Key': options.key } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error('Falha de conexão com a API. Confira a rede e tente novamente.');
  }
  const result = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(result.error?.message || 'A API retornou um erro.'), {
    status: res.status, code: result.error?.code,
  });
  return result.data;
}

export function SessionProvider({ children }) {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  const [installationId, setInstallationId] = useState(null);
  const current = useRef(null);
  const rotation = useRef(null);

  async function store(next) {
    if (next) await SecureStore.setItemAsync('barber.refresh', next.refreshToken);
    else await SecureStore.deleteItemAsync('barber.refresh');
    current.current = next;
    setSession(next);
    return next;
  }

  async function rotate(token) {
    if (!rotation.current) {
      rotation.current = request('/auth/refresh', { method: 'POST', body: { refreshToken: token } })
        .then(store).catch(async error => {
          if (error.status === 401) await store(null);
          throw error;
        }).finally(() => { rotation.current = null; });
    }
    return rotation.current;
  }

  useEffect(() => {
    (async () => {
      try {
        let installation = await SecureStore.getItemAsync('barber.installation');
        if (!installation) {
          installation = randomUUID();
          await SecureStore.setItemAsync('barber.installation', installation);
        }
        setInstallationId(installation);
        const saved = await SecureStore.getItemAsync('barber.refresh');
        if (saved) await rotate(saved);
      } catch {
        // Profiles remain inaccessible until authentication succeeds.
      } finally {
        setReady(true);
      }
    })();
  }, []);

  async function api(path, options = {}) {
    const previous = current.current;
    if (!previous) throw new Error('Entre na sua conta.');
    try {
      return await request(path, { ...options, token: previous.accessToken });
    } catch (error) {
      if (error.status !== 401) throw error;
      if (!current.current || current.current.user.id !== previous.user.id) throw error;
      const next = current.current.accessToken === previous.accessToken
        ? await rotate(previous.refreshToken) : current.current;
      return request(path, { ...options, token: next.accessToken });
    }
  }

  async function authenticate(mode, body) {
    const result = await request('/auth/' + mode, { method: 'POST', body: { ...body, installationId } });
    await store(result);
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    await store(null);
  }

  return <context.Provider value={{ ready, session, installationId, api, authenticate, logout,
    clearSession: () => store(null), publicRequest: request }}>{children}</context.Provider>;
}

export const useSession = () => useContext(context);
