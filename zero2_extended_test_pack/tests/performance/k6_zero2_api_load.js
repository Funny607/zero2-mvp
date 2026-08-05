import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

export const errorRate = new Rate('zero2_errors');

const BASE_URL = __ENV.ZERO2_BASE_URL || 'http://localhost:3000';
const EMAIL = __ENV.ZERO2_EMAIL || 'admin@zero2.local';
const PASSWORD = __ENV.ZERO2_PASSWORD || 'Password123!';
const RATE = Number(__ENV.ZERO2_RATE || 30);
const DURATION = __ENV.ZERO2_DURATION || '2m';

export const options = {
  scenarios: {
    zero2_api_load: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: Math.max(20, RATE),
      maxVUs: Math.max(100, RATE * 4),
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.02'],
    zero2_errors: ['rate<0.02'],
    http_req_duration: ['p(95)<2500', 'p(99)<6000'],
  },
};

export function setup() {
  const res = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ email: EMAIL, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } },
  );

  check(res, {
    'login status is 200 or 201': (r) => r.status === 200 || r.status === 201,
    'login has accessToken': (r) => !!r.json('accessToken'),
  });

  return { token: res.json('accessToken') };
}

export default function (data) {
  const headers = {
    Authorization: `Bearer ${data.token}`,
    'Content-Type': 'application/json',
  };

  const endpoints = [
    '/api/v1/auth/me',
    '/api/v1/dashboard/summary',
    '/api/v1/subjects?page=1&pageSize=10',
    '/api/v1/subjects?page=1&pageSize=25&search=Z08',
    '/api/v1/analytics/summary',
    '/api/v1/analytics/by-site',
    '/api/v1/analytics/by-status',
    '/api/v1/sync/clinical-one/status',
  ];

  const path = endpoints[Math.floor(Math.random() * endpoints.length)];
  const res = http.get(`${BASE_URL}${path}`, { headers });

  const passed = check(res, {
    'status is 200': (r) => r.status === 200,
    'body is not empty': (r) => r.body && r.body.length > 0,
  });

  errorRate.add(!passed);
  sleep(Math.random() * 0.2);
}
