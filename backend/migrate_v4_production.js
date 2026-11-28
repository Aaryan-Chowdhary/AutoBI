import pkg from 'pg';
const { Pool } = pkg;
import dotenv from 'dotenv';
dotenv.config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

async function migrate() {
  try {
    console.log('Running Migration V4 — Production Readiness...');

    // 1. Create datasets table (per-user cloud storage)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS datasets (
        id SERIAL PRIMARY KEY,
        owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE NOT NULL,
        name VARCHAR(255) NOT NULL,
        original_filename VARCHAR(255) NOT NULL,
        stored_filename VARCHAR(255) NOT NULL,
        file_size_bytes BIGINT DEFAULT 0,
        row_count INTEGER,
        status VARCHAR(50) DEFAULT 'needs_cleaning',
        schema_json JSONB,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✅ datasets table created/verified.');

    // 2. Add role and storage tracking to users table
    await pool.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'user',
        ADD COLUMN IF NOT EXISTS storage_used_bytes BIGINT DEFAULT 0;
    `);
    console.log('✅ Added role and storage_used_bytes columns to users.');

    // 3. Set master account — full access regardless of plan
    const masterResult = await pool.query(
      `UPDATE users SET role = 'master', plan = 'pro' WHERE email ILIKE 'swapnaaaryanchowdhary%' RETURNING id, email, role, plan`
    );
    if (masterResult.rows.length > 0) {
      console.log(`✅ Master account set: ${masterResult.rows[0].email} (id: ${masterResult.rows[0].id})`);
    } else {
      console.log('⚠️  Master email not found in users table yet. It will be auto-promoted on first login.');
    }

    // 4. Create index for fast per-user queries
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_datasets_owner_id ON datasets(owner_id);
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_dashboards_owner_id ON dashboards(owner_id);
    `);
    console.log('✅ Indexes created.');

    console.log('--- Migration V4 completed successfully ---');
  } catch (err) {
    console.error('❌ Migration V4 failed:', err);
  } finally {
    await pool.end();
  }
}

migrate();
