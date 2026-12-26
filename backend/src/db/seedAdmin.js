import bcrypt from 'bcryptjs';
import { pool } from '../config/db.js';
import '../config/env.js';

async function seedAdmin() {
  const name = process.env.ADMIN_NAME || 'Krikbuzz Admin';
  const email = (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!password || password.length < 8) {
    console.error('ADMIN_PASSWORD env var must be set (min 8 chars) to seed admin.');
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 10);

  await pool.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (email)
     DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash, role = 'admin'`,
    [name, email, passwordHash]
  );

  console.log(`Admin account seeded for ${email}`);
  await pool.end();
}

seedAdmin().catch((err) => {
  console.error('Failed to seed admin:', err.message);
  process.exit(1);
});
