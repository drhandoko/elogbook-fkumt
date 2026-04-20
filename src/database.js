const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function query(sql, params = []) {
  const client = await pool.connect();
  try {
    const result = await client.query(sql, params);
    return result.rows;
  } finally {
    client.release();
  }
}

async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

async function run(sql, params = []) {
  await query(sql, params);
}

async function runGetId(sql, params = []) {
  // Append RETURNING id to INSERT statements
  const returning = sql.trim().toUpperCase().startsWith('INSERT') ? sql + ' RETURNING id' : sql;
  const rows = await query(returning, params);
  return rows[0] ? rows[0].id : null;
}

async function initDB() {
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL,
      nim_nip TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS stase (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      name_en TEXT NOT NULL,
      duration_weeks INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stase_assignments (
      id SERIAL PRIMARY KEY,
      mahasiswa_id INTEGER NOT NULL,
      stase_id INTEGER NOT NULL,
      supervisor_id INTEGER,
      start_date DATE,
      end_date DATE,
      status TEXT DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS log_kasus (
      id SERIAL PRIMARY KEY,
      assignment_id INTEGER NOT NULL,
      mahasiswa_id INTEGER NOT NULL,
      tanggal DATE NOT NULL,
      diagnosis TEXT NOT NULL,
      cara_masuk TEXT,
      peran TEXT,
      catatan TEXT,
      status_verifikasi TEXT DEFAULT 'pending',
      verified_by INTEGER,
      verified_at TIMESTAMP,
      catatan_supervisor TEXT,
      input_by TEXT DEFAULT 'mahasiswa',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS log_tindakan (
      id SERIAL PRIMARY KEY,
      assignment_id INTEGER NOT NULL,
      mahasiswa_id INTEGER NOT NULL,
      tanggal DATE NOT NULL,
      nama_tindakan TEXT NOT NULL,
      peran TEXT,
      catatan TEXT,
      status_verifikasi TEXT DEFAULT 'pending',
      verified_by INTEGER,
      verified_at TIMESTAMP,
      catatan_supervisor TEXT,
      input_by TEXT DEFAULT 'mahasiswa',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS log_kehadiran (
      id SERIAL PRIMARY KEY,
      assignment_id INTEGER NOT NULL,
      mahasiswa_id INTEGER NOT NULL,
      tanggal DATE NOT NULL,
      hadir INTEGER DEFAULT 1,
      keterangan TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS log_refleksi (
      id SERIAL PRIMARY KEY,
      assignment_id INTEGER NOT NULL,
      mahasiswa_id INTEGER NOT NULL,
      minggu_ke INTEGER NOT NULL,
      perasaan TEXT,
      refleksi TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS penilaian (
      id SERIAL PRIMARY KEY,
      assignment_id INTEGER NOT NULL,
      mahasiswa_id INTEGER NOT NULL,
      supervisor_id INTEGER NOT NULL,
      jenis TEXT,
      nilai REAL,
      catatan TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS feedback (
      id SERIAL PRIMARY KEY,
      assignment_id INTEGER NOT NULL,
      mahasiswa_id INTEGER NOT NULL,
      supervisor_id INTEGER NOT NULL,
      feedback TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Seed stase
  const staseCount = await queryOne('SELECT COUNT(*) as c FROM stase');
  if (parseInt(staseCount.c) === 0) {
    const staseData = [
      ['Ilmu Penyakit Dalam', 'Internal Medicine', 12],
      ['Radiologi', 'Radiology', 4],
      ['Ilmu Penyakit Saraf', 'Neurology', 4],
      ['Ilmu Kesehatan Jiwa', 'Psychiatry', 4],
      ['Ilmu Kesehatan Anak', 'Pediatrics', 12],
      ['Ilmu Kesehatan Telinga, Hidung, Tenggorok - Kepala Leher (THT-KL)', 'ENT - Head & Neck', 4],
      ['Ilmu Penyakit Mata', 'Ophthalmology', 4],
      ['Ilmu Penyakit Kulit dan Kelamin', 'Dermatology & Venereology', 4],
      ['Ilmu Obstetri dan Ginekologi', 'Obstetrics & Gynecology', 12],
      ['Anestesiologi & Terapi Intensif', 'Anesthesiology & Intensive Care', 4],
      ['Ilmu Kedokteran Emergensi', 'Emergency Medicine', 4],
      ['Ilmu Kedokteran Forensik dan Medikolegal', 'Forensic Medicine & Medicolegal', 4],
      ['Ilmu Bedah Umum', 'General Surgery', 12],
      ['Ilmu Kesehatan Masyarakat', 'Public Health', 12],
    ];
    for (const s of staseData) {
      await query('INSERT INTO stase (name, name_en, duration_weeks) VALUES ($1, $2, $3)', s);
    }
  }

  // Seed admin
  const adminExists = await queryOne("SELECT id FROM users WHERE username = 'admin'");
  if (!adminExists) {
    const hash = bcrypt.hashSync('admin123', 10);
    await query(
      "INSERT INTO users (username, password, full_name, role) VALUES ('admin', $1, 'Administrator FK UMT', 'admin')",
      [hash]
    );
  }

  console.log('Database initialized');
}

module.exports = { initDB, query, queryOne, run, runGetId };
