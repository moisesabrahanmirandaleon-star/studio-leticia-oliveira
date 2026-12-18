const PRIMARY_API_BASE = (import.meta.env.VITE_API_BASE || 'http://localhost:5000/api').replace(/\/+$/, '');
const FALLBACK_API_BASE = (import.meta.env.VITE_API_FALLBACK || '').trim().replace(/\/+$/, '');

let activeApiBase = PRIMARY_API_BASE;
let wakeUpPromise = null;

const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);
const RETRY_DELAYS_MS = [1500, 3000, 5000];

export class ApiError extends Error {
  constructor(message, { status = 0, data = null, isNetworkError = false, isTimeout = false, isUnavailable = false, isAuthError = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.isNetworkError = isNetworkError;
    this.isTimeout = isTimeout;
    this.isUnavailable = isUnavailable;
    this.isAuthError = isAuthError;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getFriendlyNetworkMessage() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Sem conexão com a internet. Verifique seu Wi-Fi ou 4G e tente novamente.';
  }
  return 'Não foi possível conectar ao servidor no momento. Ele pode estar iniciando ou passando por uma instabilidade temporária. Tente novamente em instantes.';
}

function getFriendlyStatusMessage(status, serverMessage) {
  if (serverMessage) return serverMessage;
  if (status === 502 || status === 503 || status === 504) {
    return 'O servidor está temporariamente indisponível ou iniciando. Aguarde alguns instantes e tente novamente.';
  }
  if (status === 429) {
    return 'Muitas tentativas em seguida. Aguarde alguns segundos e tente novamente.';
  }
  return 'Erro na requisição com o servidor.';
}

async function fetchWithTimeout(url, fetchOptions, timeoutMs) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...fetchOptions,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

async function executeAgainstBase(baseUrl, endpoint, fetchOptions, timeoutMs) {
  let response;
  try {
    response = await fetchWithTimeout(`${baseUrl}${endpoint}`, fetchOptions, timeoutMs);
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new ApiError(
        'O servidor demorou muito para responder. Ele pode estar acordando — tente novamente em alguns segundos.',
        { status: 0, isTimeout: true, isUnavailable: true }
      );
    }

    throw new ApiError(getFriendlyNetworkMessage(), {
      status: 0,
      isNetworkError: true,
      isUnavailable: true
    });
  }

  const contentType = response.headers.get('content-type') || '';

  // Se uma rota /api cair no fallback SPA (HTML) ou página de erro HTML de proxy, trata como API indisponível
  if (contentType.includes('text/html')) {
    throw new ApiError(
      'O servidor está temporariamente indisponível ou atualizando. Aguarde alguns instantes e tente novamente.',
      {
        status: response.ok ? 503 : response.status,
        isUnavailable: true
      }
    );
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const status = response.status;
    const isUnavailable = RETRYABLE_STATUSES.has(status);
    const isAuthError = status === 401 || status === 403;
    const message = getFriendlyStatusMessage(status, data?.error);

    throw new ApiError(message, {
      status,
      data,
      isUnavailable,
      isAuthError
    });
  }

  return data;
}

async function request(endpoint, options = {}) {
  const {
    retries,
    timeoutMs = 18000,
    retryOnTimeout,
    onRetry,
    headers: customHeaders,
    ...fetchRest
  } = options;

  const method = (fetchRest.method || 'GET').toUpperCase();
  const isIdempotent = method === 'GET' || method === 'HEAD' || endpoint === '/auth/login';
  const maxRetries = typeof retries === 'number' ? retries : isIdempotent ? 2 : 1;
  const allowTimeoutRetry = typeof retryOnTimeout === 'boolean' ? retryOnTimeout : isIdempotent;

  const headers = {
    'Content-Type': 'application/json',
    ...(customHeaders || {})
  };

  const fetchOptions = {
    ...fetchRest,
    method,
    headers
  };

  const basesToTry = FALLBACK_API_BASE && FALLBACK_API_BASE !== activeApiBase
    ? [activeApiBase, FALLBACK_API_BASE]
    : [activeApiBase];

  let lastError = null;
  const totalAttempts = maxRetries + 1;

  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    for (const baseUrl of basesToTry) {
      try {
        const result = await executeAgainstBase(baseUrl, endpoint, fetchOptions, timeoutMs);
        activeApiBase = baseUrl;
        return result;
      } catch (err) {
        lastError = err;
        // Só tenta o fallback se o erro for indisponibilidade/rede/timeout
        if (!err.isUnavailable && !err.isNetworkError && !err.isTimeout) {
          throw err;
        }
      }
    }

    const canRetry =
      attempt < totalAttempts &&
      lastError &&
      (lastError.isNetworkError ||
        RETRYABLE_STATUSES.has(lastError.status) ||
        (allowTimeoutRetry && lastError.isTimeout)) &&
      (typeof navigator === 'undefined' || navigator.onLine !== false);

    if (!canRetry) {
      throw lastError;
    }

    const delayMs = RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)];
    if (typeof onRetry === 'function') {
      try {
        onRetry({
          attempt: attempt + 1,
          maxAttempts: totalAttempts,
          delayMs,
          error: lastError
        });
      } catch {}
    }
    await sleep(delayMs);
  }

  throw lastError || new ApiError(getFriendlyNetworkMessage(), { isNetworkError: true, isUnavailable: true });
}

export const api = {
  getBaseUrl: () => activeApiBase,

  // Saúde e Wake-up do servidor
  checkHealth: ({ checkDb = false, timeoutMs = 10000, retries = 0 } = {}) =>
    request(`/health${checkDb ? '?db=true' : ''}`, { timeoutMs, retries }),

  wakeUp: () => {
    if (!wakeUpPromise) {
      wakeUpPromise = request('/health?db=true', { timeoutMs: 12000, retries: 1 })
        .then((res) => ({ ok: true, data: res }))
        .catch((err) => ({ ok: false, error: err }))
        .finally(() => {
          setTimeout(() => {
            wakeUpPromise = null;
          }, 15000);
        });
    }
    return wakeUpPromise;
  },

  // Serviços
  getServices: (includeInactive = false, opts = {}) =>
    request(`/services${includeInactive ? '?includeInactive=true' : ''}`, opts),
  createService: (data, token) =>
    request('/services', {
      method: 'POST',
      body: JSON.stringify(data),
      headers: { Authorization: `Bearer ${token}` }
    }),
  updateService: (id, data, token) =>
    request(`/services/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
      headers: { Authorization: `Bearer ${token}` }
    }),
  deleteService: (id, token) =>
    request(`/services/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    }),

  // Estilistas e Configurações do Studio
  getStylists: (opts = {}) => request('/stylists', opts),
  getStylistById: (id) => request(`/stylists/${id}`),
  updateStylistProfile: (id, data, token) =>
    request(`/stylists/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
      headers: { Authorization: `Bearer ${token}` }
    }),

  // Portfólio / Galeria
  getPortfolio: (category, opts = {}) =>
    request(`/stylists/portfolio${category ? `?category=${encodeURIComponent(category)}` : ''}`, opts),
  createPortfolioItem: (data, token) =>
    request('/stylists/portfolio', {
      method: 'POST',
      body: JSON.stringify(data),
      headers: { Authorization: `Bearer ${token}` }
    }),
  updatePortfolioItem: (id, data, token) =>
    request(`/stylists/portfolio/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
      headers: { Authorization: `Bearer ${token}` }
    }),
  deletePortfolioItem: (id, token) =>
    request(`/stylists/portfolio/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    }),

  // Upload de Fotos (Celular, Google Fotos, Arquivos)
  uploadImage: (image, filename, token) =>
    request('/upload', {
      method: 'POST',
      body: JSON.stringify({ image, filename }),
      headers: { Authorization: `Bearer ${token}` },
      timeoutMs: 30000
    }),

  // Disponibilidade e Escala Mensal
  checkAvailability: (stylistId, serviceId, date) =>
    request(`/schedules/availability?stylistId=${stylistId}&serviceId=${serviceId}&date=${date}`),
  getMonthSchedule: (stylistId, year, month) =>
    request(`/schedules/month?stylistId=${stylistId}&year=${year}&month=${month}`),
  updateDateSchedule: (data, token) =>
    request('/schedules/date', {
      method: 'PUT',
      body: JSON.stringify(data),
      headers: { Authorization: `Bearer ${token}` }
    }),
  batchUpdateSchedule: (data, token) =>
    request('/schedules/batch', {
      method: 'POST',
      body: JSON.stringify(data),
      headers: { Authorization: `Bearer ${token}` }
    }),
  blockSchedulePeriod: (data, token) =>
    request('/schedules/block', {
      method: 'POST',
      body: JSON.stringify(data),
      headers: { Authorization: `Bearer ${token}` }
    }),
  resetMonthSchedule: (stylistId, year, month, token) =>
    request(`/schedules/month?stylistId=${stylistId}&year=${year}&month=${month}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    }),

  // Campanhas de Bônus e Benefícios (15 dias de regra por cliente)
  getActiveBonusCampaigns: () => request('/bonus'),
  applyForBonus: (data) =>
    request('/bonus/apply', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  checkBonusStatus: (phone) =>
    request(`/bonus/status?phone=${encodeURIComponent(phone)}`),
  getAdminBonusCampaigns: (token, opts = {}) =>
    request('/bonus/admin/campaigns', {
      headers: { Authorization: `Bearer ${token}` },
      ...opts
    }),
  createBonusCampaign: (data, token) =>
    request('/bonus/campaign', {
      method: 'POST',
      body: JSON.stringify(data),
      headers: { Authorization: `Bearer ${token}` }
    }),
  updateBonusCampaign: (id, data, token) =>
    request(`/bonus/campaign/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
      headers: { Authorization: `Bearer ${token}` }
    }),
  deleteBonusCampaign: (id, token) =>
    request(`/bonus/campaign/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    }),
  getBonusApplications: (filters = {}, token, opts = {}) => {
    const params = new URLSearchParams(filters).toString();
    return request(`/bonus/admin/applications${params ? `?${params}` : ''}`, {
      headers: { Authorization: `Bearer ${token}` },
      ...opts
    });
  },
  updateBonusApplicationStatus: (id, data, token) =>
    request(`/bonus/admin/applications/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
      headers: { Authorization: `Bearer ${token}` }
    }),

  // Horários Padrão Semanais
  getStylistSchedule: (stylistId) =>
    request(`/schedules/stylist/${stylistId}`),
  updateStylistSchedule: (stylistId, schedules, token, extra = {}) =>
    request(`/schedules/stylist/${stylistId}`, {
      method: 'PUT',
      body: JSON.stringify({ schedules, ...extra }),
      headers: { Authorization: `Bearer ${token}` }
    }),

  // Agendamentos
  createAppointment: (data) =>
    request('/appointments', {
      method: 'POST',
      body: JSON.stringify(data),
      timeoutMs: 25000
    }),
  getAppointments: (filters = {}, token, opts = {}) => {
    const params = new URLSearchParams(filters).toString();
    return request(`/appointments${params ? `?${params}` : ''}`, {
      headers: { Authorization: `Bearer ${token}` },
      ...opts
    });
  },
  updateAppointmentStatus: (id, status, token) =>
    request(`/appointments/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
      headers: { Authorization: `Bearer ${token}` }
    }),
  rescheduleAppointment: (id, date, startTime, token) =>
    request(`/appointments/${id}/reschedule`, {
      method: 'PATCH',
      body: JSON.stringify({ date, startTime }),
      headers: { Authorization: `Bearer ${token}` }
    }),
  deleteAppointment: (id, token) =>
    request(`/appointments/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    }),

  // Autenticação
  login: (email, password, opts = {}) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: String(email || '').trim().toLowerCase(),
        password
      }),
      retries: 3,
      timeoutMs: 20000,
      retryOnTimeout: true,
      ...opts
    }),
  getMe: (token, opts = {}) =>
    request('/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
      retries: 2,
      timeoutMs: 15000,
      ...opts
    }),

  // Notificações Push & Tempo Real
  getVapidPublicKey: () =>
    request('/notifications/vapid-public-key', { retries: 1 }),
  subscribeToPush: (subscription) =>
    request('/notifications/subscribe', {
      method: 'POST',
      body: JSON.stringify({ subscription }),
      retries: 1
    }),
  testPushNotification: () =>
    request('/notifications/test', {
      method: 'POST',
      retries: 0
    }),
  getAppointmentStreamUrl: (token) =>
    `${activeApiBase}/appointments/stream?token=${encodeURIComponent(token || '')}`
};
