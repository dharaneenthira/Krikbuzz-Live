import { jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const users = [];
let nextId = 1;

jest.unstable_mockModule('../src/config/db.js', () => ({
  query: jest.fn(async (sql, params = []) => {
    if (sql.includes('SELECT id FROM users WHERE email = $1')) {
      const found = users.filter((u) => u.email === params[0]);
      return { rows: found.map((u) => ({ id: u.id })) };
    }
    if (sql.includes('INSERT INTO users')) {
      const [name, email, password_hash] = params;
      if (users.some((u) => u.email === email)) {
        const err = new Error('duplicate key');
        err.code = '23505';
        throw err;
      }
      const user = { id: nextId++, name, email, password_hash, role: 'fan' };
      users.push(user);
      return { rows: [{ id: user.id, name: user.name, email: user.email, role: user.role }] };
    }
    if (sql.includes('SELECT id, name, email, password_hash, role FROM users WHERE email = $1')) {
      const found = users.filter((u) => u.email === params[0]);
      return { rows: found };
    }
    return { rows: [] };
  }),
  pool: { connect: jest.fn(), query: jest.fn(), end: jest.fn() },
  testConnection: jest.fn(async () => true),
}));

const { default: request } = await import('supertest');
const { default: app } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');

describe('Authentication API', () => {
  beforeEach(() => {
    users.length = 0;
    nextId = 1;
  });

  it('should sign up a new fan user and never expose password_hash', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      name: 'Test User',
      email: 'test@example.com',
      password: 'Test@12345',
      role: 'admin', // Should be ignored
    });

    expect(res.statusCode).toBe(201);
    expect(res.body.token).toBeDefined();
    expect(res.body.user).toEqual({
      id: 1,
      name: 'Test User',
      email: 'test@example.com',
      role: 'fan',
    });
    expect(res.body.user.password_hash).toBeUndefined();
  });

  it('should reject duplicate email signup with 409', async () => {
    await request(app).post('/api/auth/signup').send({
      name: 'Test User',
      email: 'test@example.com',
      password: 'Test@12345',
    });

    const res = await request(app).post('/api/auth/signup').send({
      name: 'Another User',
      email: 'test@example.com',
      password: 'Test@12345',
    });

    expect(res.statusCode).toBe(409);
  });

  it('should reject invalid email and missing fields with 400', async () => {
    const invalidEmail = await request(app).post('/api/auth/signup').send({
      name: 'Test User',
      email: 'not-an-email',
      password: 'Test@12345',
    });
    expect(invalidEmail.statusCode).toBe(400);

    const missingFields = await request(app).post('/api/auth/login').send({
      email: 'test@example.com',
    });
    expect(missingFields.statusCode).toBe(400);
  });

  it('should login successfully with correct credentials', async () => {
    await request(app).post('/api/auth/signup').send({
      name: 'Test User',
      email: 'test@example.com',
      password: 'Test@12345',
    });

    const res = await request(app).post('/api/auth/login').send({
      email: 'test@example.com',
      password: 'Test@12345',
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.token).toBeDefined();
    expect(res.body.user.email).toBe('test@example.com');
    expect(res.body.user.password_hash).toBeUndefined();
  });

  it('should reject incorrect password with 401', async () => {
    await request(app).post('/api/auth/signup').send({
      name: 'Test User',
      email: 'test@example.com',
      password: 'Test@12345',
    });

    const res = await request(app).post('/api/auth/login').send({
      email: 'test@example.com',
      password: 'WrongPassword',
    });

    expect(res.statusCode).toBe(401);
  });

  it('should validate JWT and reject unauthorized requests', async () => {
    const noToken = await request(app).get('/api/auth/me');
    expect(noToken.statusCode).toBe(401);

    const badToken = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(badToken.statusCode).toBe(401);

    const signup = await request(app).post('/api/auth/signup').send({
      name: 'Test User',
      email: 'test@example.com',
      password: 'Test@12345',
    });

    const valid = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signup.body.token}`);
    expect(valid.statusCode).toBe(200);
    expect(valid.body.user.email).toBe('test@example.com');
  });

  it('should block fan from admin route (403) and allow admin token (200)', async () => {
    const signup = await request(app).post('/api/auth/signup').send({
      name: 'Fan User',
      email: 'fan@example.com',
      password: 'Test@12345',
    });

    const fanAttempt = await request(app)
      .get('/api/auth/admin-check')
      .set('Authorization', `Bearer ${signup.body.token}`);
    expect(fanAttempt.statusCode).toBe(403);

    const adminToken = jwt.sign(
      { id: 99, name: 'Admin', email: 'admin@krikbuzz.live', role: 'admin' },
      env.jwtSecret,
      { expiresIn: '1h' }
    );

    const adminAttempt = await request(app)
      .get('/api/auth/admin-check')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminAttempt.statusCode).toBe(200);
    expect(adminAttempt.body.ok).toBe(true);
  });
});
