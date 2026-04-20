const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const path = require('path');
const { initDB, query, queryOne, run, runGetId } = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '..', 'public')));

const MemoryStore = require('memorystore')(session);
app.use(session({
  store: new MemoryStore({ checkPeriod: 86400000 }),
  secret: process.env.SESSION_SECRET || 'fkumt-elogbook-2024',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 8 * 60 * 60 * 1000 }
}));

const requireAuth = (roles = []) => (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: 'Unauthorized' });
  if (roles.length && !roles.includes(req.session.user.role)) return res.status(403).json({ error: 'Forbidden' });
  next();
};

// ── AUTH ──────────────────────────────────────────────────────────────────
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await queryOne('SELECT * FROM users WHERE username = $1', [username]);
    if (!user || !bcrypt.compareSync(password, user.password))
      return res.status(401).json({ error: 'Username atau password salah' });
    req.session.user = { id: user.id, username: user.username, full_name: user.full_name, role: user.role };
    res.json({ user: req.session.user });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/logout', (req, res) => { req.session.destroy(); res.json({ ok: true }); });

app.post('/api/change-password', requireAuth(), async (req, res) => {
  try {
    const { current_password, new_password } = req.body;
    if (!current_password || !new_password) return res.status(400).json({ error: 'Semua field wajib diisi' });
    if (new_password.length < 6) return res.status(400).json({ error: 'Password baru minimal 6 karakter' });
    const user = await queryOne('SELECT * FROM users WHERE id = $1', [req.session.user.id]);
    if (!bcrypt.compareSync(current_password, user.password))
      return res.status(401).json({ error: 'Password lama tidak sesuai' });
    const hash = bcrypt.hashSync(new_password, 10);
    await run('UPDATE users SET password = $1 WHERE id = $2', [hash, req.session.user.id]);
    res.json({ ok: true, message: 'Password berhasil diubah' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/me', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'Not logged in' });
  res.json({ user: req.session.user });
});

// ── STASE ─────────────────────────────────────────────────────────────────
app.get('/api/stase', requireAuth(), async (req, res) => {
  try { res.json(await query('SELECT * FROM stase ORDER BY id')); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// ── USERS ─────────────────────────────────────────────────────────────────
app.get('/api/users', requireAuth(['admin', 'komkordik']), async (req, res) => {
  try { res.json(await query('SELECT id, username, full_name, role, nim_nip, created_at FROM users ORDER BY role, full_name')); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/users', requireAuth(['admin', 'komkordik']), async (req, res) => {
  try {
    const { username, password, full_name, role, nim_nip } = req.body;
    if (!username || !password || !full_name || !role) return res.status(400).json({ error: 'Data tidak lengkap' });
    const existing = await queryOne('SELECT id FROM users WHERE username = $1', [username]);
    if (existing) return res.status(400).json({ error: 'Username sudah digunakan' });
    const hash = bcrypt.hashSync(password, 10);
    const id = await runGetId('INSERT INTO users (username, password, full_name, role, nim_nip) VALUES ($1, $2, $3, $4, $5)', [username, hash, full_name, role, nim_nip || null]);
    res.json({ id, message: 'User berhasil dibuat' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/users/:id', requireAuth(['admin']), async (req, res) => {
  try { await run('DELETE FROM users WHERE id = $1', [req.params.id]); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// ── ASSIGNMENTS ───────────────────────────────────────────────────────────
app.get('/api/assignments', requireAuth(), async (req, res) => {
  try {
    const user = req.session.user;
    let rows;
    if (user.role === 'mahasiswa') {
      rows = await query(`SELECT sa.*, s.name as stase_name, s.name_en, s.duration_weeks, u.full_name as supervisor_name
        FROM stase_assignments sa JOIN stase s ON sa.stase_id = s.id LEFT JOIN users u ON sa.supervisor_id = u.id
        WHERE sa.mahasiswa_id = $1 ORDER BY sa.created_at DESC`, [user.id]);
    } else if (user.role === 'supervisor') {
      rows = await query(`SELECT sa.*, s.name as stase_name, s.name_en, s.duration_weeks, u.full_name as mahasiswa_name, u.nim_nip
        FROM stase_assignments sa JOIN stase s ON sa.stase_id = s.id JOIN users u ON sa.mahasiswa_id = u.id
        WHERE sa.supervisor_id = $1 ORDER BY sa.created_at DESC`, [user.id]);
    } else {
      rows = await query(`SELECT sa.*, s.name as stase_name, s.name_en, s.duration_weeks,
        m.full_name as mahasiswa_name, m.nim_nip, sv.full_name as supervisor_name
        FROM stase_assignments sa JOIN stase s ON sa.stase_id = s.id
        JOIN users m ON sa.mahasiswa_id = m.id LEFT JOIN users sv ON sa.supervisor_id = sv.id
        ORDER BY sa.created_at DESC`);
    }
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/assignments', requireAuth(['admin', 'komkordik']), async (req, res) => {
  try {
    const { mahasiswa_id, stase_id, supervisor_id, start_date, end_date } = req.body;
    const id = await runGetId('INSERT INTO stase_assignments (mahasiswa_id, stase_id, supervisor_id, start_date, end_date) VALUES ($1, $2, $3, $4, $5)',
      [mahasiswa_id, stase_id, supervisor_id || null, start_date || null, end_date || null]);
    res.json({ id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── KASUS ─────────────────────────────────────────────────────────────────
app.get('/api/kasus', requireAuth(), async (req, res) => {
  try {
    const user = req.session.user;
    const { assignment_id } = req.query;
    let sql = `SELECT lk.*, u.full_name as verifier_name FROM log_kasus lk LEFT JOIN users u ON lk.verified_by = u.id`;
    const params = [];
    const conds = [];
    if (user.role === 'mahasiswa') { conds.push(`lk.mahasiswa_id = $${params.length+1}`); params.push(user.id); }
    if (assignment_id) { conds.push(`lk.assignment_id = $${params.length+1}`); params.push(assignment_id); }
    if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
    sql += ' ORDER BY lk.tanggal DESC';
    res.json(await query(sql, params));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/kasus', requireAuth(), async (req, res) => {
  try {
    const user = req.session.user;
    const { assignment_id, tanggal, diagnosis, cara_masuk, peran, catatan, mahasiswa_id } = req.body;
    const mid = user.role === 'mahasiswa' ? user.id : mahasiswa_id;
    const id = await runGetId('INSERT INTO log_kasus (assignment_id, mahasiswa_id, tanggal, diagnosis, cara_masuk, peran, catatan, input_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [assignment_id, mid, tanggal, diagnosis, cara_masuk, peran, catatan || null, user.role]);
    res.json({ id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.patch('/api/kasus/:id/verify', requireAuth(['supervisor', 'komkordik', 'admin']), async (req, res) => {
  try {
    const { status, catatan_supervisor } = req.body;
    await run('UPDATE log_kasus SET status_verifikasi = $1, verified_by = $2, verified_at = CURRENT_TIMESTAMP, catatan_supervisor = $3 WHERE id = $4',
      [status, req.session.user.id, catatan_supervisor || null, req.params.id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/kasus/:id', requireAuth(), async (req, res) => {
  try { await run('DELETE FROM log_kasus WHERE id = $1', [req.params.id]); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// ── TINDAKAN ──────────────────────────────────────────────────────────────
app.get('/api/tindakan', requireAuth(), async (req, res) => {
  try {
    const user = req.session.user;
    const { assignment_id } = req.query;
    let sql = `SELECT lt.*, u.full_name as verifier_name FROM log_tindakan lt LEFT JOIN users u ON lt.verified_by = u.id`;
    const params = [];
    const conds = [];
    if (user.role === 'mahasiswa') { conds.push(`lt.mahasiswa_id = $${params.length+1}`); params.push(user.id); }
    if (assignment_id) { conds.push(`lt.assignment_id = $${params.length+1}`); params.push(assignment_id); }
    if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
    sql += ' ORDER BY lt.tanggal DESC';
    res.json(await query(sql, params));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/tindakan', requireAuth(), async (req, res) => {
  try {
    const user = req.session.user;
    const { assignment_id, tanggal, nama_tindakan, peran, catatan, mahasiswa_id } = req.body;
    const mid = user.role === 'mahasiswa' ? user.id : mahasiswa_id;
    const id = await runGetId('INSERT INTO log_tindakan (assignment_id, mahasiswa_id, tanggal, nama_tindakan, peran, catatan, input_by) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [assignment_id, mid, tanggal, nama_tindakan, peran, catatan || null, user.role]);
    res.json({ id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.patch('/api/tindakan/:id/verify', requireAuth(['supervisor', 'komkordik', 'admin']), async (req, res) => {
  try {
    const { status, catatan_supervisor } = req.body;
    await run('UPDATE log_tindakan SET status_verifikasi = $1, verified_by = $2, verified_at = CURRENT_TIMESTAMP, catatan_supervisor = $3 WHERE id = $4',
      [status, req.session.user.id, catatan_supervisor || null, req.params.id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/tindakan/:id', requireAuth(), async (req, res) => {
  try { await run('DELETE FROM log_tindakan WHERE id = $1', [req.params.id]); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// ── KEHADIRAN ─────────────────────────────────────────────────────────────
app.get('/api/kehadiran', requireAuth(), async (req, res) => {
  try {
    const { assignment_id } = req.query;
    if (!assignment_id) return res.status(400).json({ error: 'assignment_id required' });
    res.json(await query('SELECT * FROM log_kehadiran WHERE assignment_id = $1 ORDER BY tanggal', [assignment_id]));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/kehadiran', requireAuth(), async (req, res) => {
  try {
    const user = req.session.user;
    const { assignment_id, tanggal, hadir, keterangan, mahasiswa_id } = req.body;
    const mid = user.role === 'mahasiswa' ? user.id : mahasiswa_id;
    const existing = await queryOne('SELECT id FROM log_kehadiran WHERE assignment_id = $1 AND tanggal = $2', [assignment_id, tanggal]);
    if (existing) {
      await run('UPDATE log_kehadiran SET hadir = $1, keterangan = $2 WHERE id = $3', [hadir ? 1 : 0, keterangan || null, existing.id]);
    } else {
      await runGetId('INSERT INTO log_kehadiran (assignment_id, mahasiswa_id, tanggal, hadir, keterangan) VALUES ($1,$2,$3,$4,$5)',
        [assignment_id, mid, tanggal, hadir ? 1 : 0, keterangan || null]);
    }
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── REFLEKSI ──────────────────────────────────────────────────────────────
app.get('/api/refleksi', requireAuth(), async (req, res) => {
  try {
    const { assignment_id } = req.query;
    if (!assignment_id) return res.status(400).json({ error: 'assignment_id required' });
    res.json(await query('SELECT * FROM log_refleksi WHERE assignment_id = $1 ORDER BY minggu_ke', [assignment_id]));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/refleksi', requireAuth(['mahasiswa']), async (req, res) => {
  try {
    const user = req.session.user;
    const { assignment_id, minggu_ke, perasaan, refleksi } = req.body;
    const existing = await queryOne('SELECT id FROM log_refleksi WHERE assignment_id = $1 AND minggu_ke = $2', [assignment_id, minggu_ke]);
    if (existing) {
      await run('UPDATE log_refleksi SET perasaan = $1, refleksi = $2 WHERE id = $3', [perasaan, refleksi, existing.id]);
    } else {
      await runGetId('INSERT INTO log_refleksi (assignment_id, mahasiswa_id, minggu_ke, perasaan, refleksi) VALUES ($1,$2,$3,$4,$5)',
        [assignment_id, user.id, minggu_ke, perasaan, refleksi]);
    }
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── PENILAIAN ─────────────────────────────────────────────────────────────
app.get('/api/penilaian', requireAuth(), async (req, res) => {
  try {
    const { assignment_id } = req.query;
    if (!assignment_id) return res.status(400).json({ error: 'assignment_id required' });
    res.json(await query('SELECT p.*, u.full_name as supervisor_name FROM penilaian p JOIN users u ON p.supervisor_id = u.id WHERE p.assignment_id = $1 ORDER BY p.created_at', [assignment_id]));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/penilaian', requireAuth(['supervisor', 'komkordik', 'admin']), async (req, res) => {
  try {
    const user = req.session.user;
    const { assignment_id, mahasiswa_id, jenis, nilai, catatan } = req.body;
    const id = await runGetId('INSERT INTO penilaian (assignment_id, mahasiswa_id, supervisor_id, jenis, nilai, catatan) VALUES ($1,$2,$3,$4,$5,$6)',
      [assignment_id, mahasiswa_id, user.id, jenis, nilai, catatan || null]);
    res.json({ id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── FEEDBACK ──────────────────────────────────────────────────────────────
app.get('/api/feedback', requireAuth(), async (req, res) => {
  try {
    const { assignment_id } = req.query;
    if (!assignment_id) return res.status(400).json({ error: 'assignment_id required' });
    res.json(await query('SELECT f.*, u.full_name as supervisor_name FROM feedback f JOIN users u ON f.supervisor_id = u.id WHERE f.assignment_id = $1 ORDER BY f.created_at DESC', [assignment_id]));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/feedback', requireAuth(['supervisor', 'komkordik', 'admin']), async (req, res) => {
  try {
    const user = req.session.user;
    const { assignment_id, mahasiswa_id, feedback } = req.body;
    await run('INSERT INTO feedback (assignment_id, mahasiswa_id, supervisor_id, feedback) VALUES ($1,$2,$3,$4)',
      [assignment_id, mahasiswa_id, user.id, feedback]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── PDF EXPORT ────────────────────────────────────────────────────────────
app.get('/api/export/pdf/:assignment_id', requireAuth(), async (req, res) => {
  try {
    const PDFDocument = require('pdfkit');
    const aid = req.params.assignment_id;

    const assignment = await queryOne(`SELECT sa.*, s.name as stase_name, s.duration_weeks,
      m.full_name as mahasiswa_name, m.nim_nip, sv.full_name as supervisor_name
      FROM stase_assignments sa JOIN stase s ON sa.stase_id = s.id
      JOIN users m ON sa.mahasiswa_id = m.id LEFT JOIN users sv ON sa.supervisor_id = sv.id
      WHERE sa.id = $1`, [aid]);
    if (!assignment) return res.status(404).json({ error: 'Not found' });

    const [kasus, tindakan, kehadiran, penilaian, feedbackList] = await Promise.all([
      query('SELECT * FROM log_kasus WHERE assignment_id = $1 ORDER BY tanggal', [aid]),
      query('SELECT * FROM log_tindakan WHERE assignment_id = $1 ORDER BY tanggal', [aid]),
      query('SELECT * FROM log_kehadiran WHERE assignment_id = $1 ORDER BY tanggal', [aid]),
      query('SELECT p.*, u.full_name as supervisor_name FROM penilaian p JOIN users u ON p.supervisor_id = u.id WHERE p.assignment_id = $1', [aid]),
      query('SELECT f.*, u.full_name as supervisor_name FROM feedback f JOIN users u ON f.supervisor_id = u.id WHERE f.assignment_id = $1', [aid]),
    ]);

    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="logbook-${assignment.mahasiswa_name}-${assignment.stase_name}.pdf"`);
    doc.pipe(res);

    doc.fontSize(16).font('Helvetica-Bold').text('REKAP E-LOGBOOK KEPANITERAAN KLINIK', { align: 'center' });
    doc.fontSize(12).font('Helvetica').text('Program Profesi Dokter — FK Universitas Murni Teguh', { align: 'center' });
    doc.moveDown();
    doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke();
    doc.moveDown(0.5);

    doc.fontSize(11).font('Helvetica-Bold').text('IDENTITAS MAHASISWA');
    doc.font('Helvetica').fontSize(10);
    doc.text(`Nama        : ${assignment.mahasiswa_name}`);
    doc.text(`NIM         : ${assignment.nim_nip || '-'}`);
    doc.text(`Stase       : ${assignment.stase_name}`);
    doc.text(`Supervisor  : ${assignment.supervisor_name || '-'}`);
    doc.text(`Periode     : ${assignment.start_date || '-'} s/d ${assignment.end_date || '-'}`);
    doc.moveDown();

    const hadirCount = kehadiran.filter(k => k.hadir).length;
    doc.font('Helvetica-Bold').fontSize(11).text('RINGKASAN');
    doc.font('Helvetica').fontSize(10);
    doc.text(`Kasus     : ${kasus.length} total (${kasus.filter(k => k.status_verifikasi === 'verified').length} terverifikasi)`);
    doc.text(`Tindakan  : ${tindakan.length} total (${tindakan.filter(t => t.status_verifikasi === 'verified').length} terverifikasi)`);
    doc.text(`Kehadiran : ${hadirCount} hari hadir dari ${kehadiran.length} hari tercatat`);
    doc.moveDown();

    if (kasus.length) {
      doc.font('Helvetica-Bold').fontSize(11).text('LOG KASUS');
      doc.font('Helvetica').fontSize(9);
      kasus.forEach((k, i) => {
        doc.text(`${i+1}. [${k.tanggal}] ${k.diagnosis} | ${k.cara_masuk||'-'} | Peran: ${k.peran||'-'} | ${k.status_verifikasi}`);
        if (k.catatan) doc.text(`   ${k.catatan}`, { indent: 10 });
      });
      doc.moveDown();
    }

    if (tindakan.length) {
      doc.font('Helvetica-Bold').fontSize(11).text('LOG TINDAKAN');
      doc.font('Helvetica').fontSize(9);
      tindakan.forEach((t, i) => {
        doc.text(`${i+1}. [${t.tanggal}] ${t.nama_tindakan} | Peran: ${t.peran||'-'} | ${t.status_verifikasi}`);
      });
      doc.moveDown();
    }

    if (penilaian.length) {
      doc.font('Helvetica-Bold').fontSize(11).text('PENILAIAN');
      doc.font('Helvetica').fontSize(9);
      penilaian.forEach(p => {
        doc.text(`${p.jenis}: ${p.nilai} — ${p.supervisor_name}`);
        if (p.catatan) doc.text(`   ${p.catatan}`, { indent: 10 });
      });
      doc.moveDown();
    }

    if (feedbackList.length) {
      doc.font('Helvetica-Bold').fontSize(11).text('FEEDBACK SUPERVISOR');
      doc.font('Helvetica').fontSize(9);
      feedbackList.forEach(f => {
        doc.text(`${f.supervisor_name}: ${f.feedback}`);
      });
    }

    doc.end();
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── HEALTH & FALLBACK ─────────────────────────────────────────────────────
app.get('/api/healthz', (req, res) => res.json({ status: 'ok' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

// ── START ─────────────────────────────────────────────────────────────────
initDB().then(() => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`E-Logbook FK UMT running on port ${PORT}`);
  });
}).catch(err => {
  console.error('DB init failed:', err);
  process.exit(1);
});
