import express from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { query } from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { checkDatasetLimit, getUserEntitlements } from '../middleware/planLimits.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

// Base per-user uploads directory
export function getUserUploadDir(userId) {
  const dir = path.join(__dirname, '../uploads/users', String(userId));
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

// Track live cleaning job status in memory: Map<datasetId, { status, current_step, steps, cleaning_log }>
const cleaningJobs = new Map();

// Multer storage scoped to uploads/users/<userId>/
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const userDir = getUserUploadDir(req.user.id);
    cb(null, userDir);
  },
  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}_${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB per-file max
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.csv', '.xlsx', '.xls'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only CSV and Excel (.xlsx, .xls) files are supported.'));
    }
  },
});

// Helper: count rows in a CSV quickly
function countCsvRows(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const count = content.split('\n').filter((line) => line.trim()).length - 1;
    return count > 0 ? count : 0;
  } catch {
    return null;
  }
}

// ─── GET /api/datasets — List only the authenticated user's datasets ──
router.get('/', authenticateToken, async (req, res) => {
  try {
    const result = await query(
      `SELECT id, name, original_filename, stored_filename, file_size_bytes, row_count, status, schema_json, created_at
       FROM datasets
       WHERE owner_id = $1
       ORDER BY created_at DESC`,
      [req.user.id]
    );

    const formatted = result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      original_filename: row.original_filename,
      status: row.status,
      file_size_bytes: Number(row.file_size_bytes || 0),
      row_count: row.row_count,
      created_at: row.created_at,
      schema: row.schema_json ? JSON.stringify(row.schema_json) : null,
    }));

    res.status(200).json(formatted);
  } catch (err) {
    console.error('Dataset GET Error:', err);
    res.status(500).json({ error: 'Failed to retrieve datasets' });
  }
});

// ─── POST /api/datasets/upload — Upload & clean file into user's isolated folder ──
router.post('/upload', authenticateToken, checkDatasetLimit, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  try {
    const ent = req.entitlements || (await getUserEntitlements(req.user.id));
    const currentStorage = Number(ent?.user?.storage_used_bytes || 0);
    const maxStorage = ent?.limits?.maxStorageBytes ?? 50 * 1024 * 1024;

    if (currentStorage + req.file.size > maxStorage) {
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      return res.status(403).json({
        error: 'Storage limit exceeded for your plan. Upgrade to Pro or delete existing datasets.',
        code: 'PLAN_LIMIT_STORAGE',
      });
    }

    const isAlreadyCleaned = req.file.originalname.toLowerCase().startsWith('cleaned_');
    const initialRowCount =
      path.extname(req.file.originalname).toLowerCase() === '.csv'
        ? countCsvRows(req.file.path)
        : null;

    const insertRes = await query(
      `INSERT INTO datasets (owner_id, name, original_filename, stored_filename, file_size_bytes, row_count, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        req.user.id,
        req.file.originalname,
        req.file.originalname,
        req.file.filename,
        req.file.size,
        initialRowCount,
        isAlreadyCleaned ? 'cleaned' : 'processing',
      ]
    );

    const datasetId = insertRes.rows[0].id;

    // Update user's storage usage
    await query(
      'UPDATE users SET storage_used_bytes = COALESCE(storage_used_bytes, 0) + $1 WHERE id = $2',
      [req.file.size, req.user.id]
    );

    if (isAlreadyCleaned) {
      cleaningJobs.set(datasetId, {
        status: 'cleaned',
        current_step: 7,
        steps: [],
        cleaning_log: [],
      });
      return res.status(201).json({ success: true, datasetId });
    }

    cleaningJobs.set(datasetId, {
      status: 'processing',
      current_step: 1,
      steps: [],
      cleaning_log: [],
    });

    const pythonScriptPath = path.join(__dirname, '../scripts/cleaner.py');
    const pythonProcess = spawn('python', [pythonScriptPath, req.file.path, req.file.originalname]);

    let dataString = '';
    let errorString = '';

    const stepTimer = setInterval(() => {
      const job = cleaningJobs.get(datasetId);
      if (job && job.status === 'processing' && job.current_step < 5) {
        job.current_step += 1;
      }
    }, 900);

    pythonProcess.stdout.on('data', (data) => {
      dataString += data.toString();
    });

    pythonProcess.stderr.on('data', (data) => {
      errorString += data.toString();
    });

    pythonProcess.on('close', async (code) => {
      clearInterval(stepTimer);
      try {
        if (code !== 0 || !dataString.trim()) {
          console.error('Python Cleaner Error:', errorString);
          cleaningJobs.set(datasetId, { status: 'failed', current_step: 0, steps: [], cleaning_log: [] });
          await query('UPDATE datasets SET status = $1 WHERE id = $2', ['failed', datasetId]);
          return;
        }

        const result = JSON.parse(dataString);
        if (!result.success) {
          cleaningJobs.set(datasetId, { status: 'failed', current_step: 0, steps: [], cleaning_log: [] });
          await query('UPDATE datasets SET status = $1 WHERE id = $2', ['failed', datasetId]);
          return;
        }

        const userDir = getUserUploadDir(req.user.id);
        const rawCleanedPath = path.join(userDir, result.output_file);
        const uniqueCleanedFilename = `${Date.now()}_${result.output_file}`;
        const finalCleanedPath = path.join(userDir, uniqueCleanedFilename);
        if (fs.existsSync(rawCleanedPath)) {
          fs.renameSync(rawCleanedPath, finalCleanedPath);
        }

        if (fs.existsSync(req.file.path)) {
          fs.unlinkSync(req.file.path);
        }

        const cleanedSize = fs.existsSync(finalCleanedPath)
          ? fs.statSync(finalCleanedPath).size
          : req.file.size;

        const sizeDiff = cleanedSize - req.file.size;
        await query(
          'UPDATE users SET storage_used_bytes = GREATEST(0, COALESCE(storage_used_bytes, 0) + $1) WHERE id = $2',
          [sizeDiff, req.user.id]
        );

        await query(
          `UPDATE datasets
           SET name = $1, stored_filename = $2, file_size_bytes = $3, row_count = $4, status = 'cleaned'
           WHERE id = $5`,
          [result.output_file, uniqueCleanedFilename, cleanedSize, result.final_rows || initialRowCount, datasetId]
        );

        const stats = result.stats || {};
        const nullsBefore = stats.nulls_before
          ? Object.values(stats.nulls_before).reduce((a, b) => a + Number(b || 0), 0)
          : 0;

        const cleaningLog = [
          {
            name: 'Schema Analysis',
            details: { rows: stats.original_rows || initialRowCount, columns: Object.keys(stats.nulls_before || {}).length, total_null_values: nullsBefore },
          },
          {
            name: 'Duplicate Removal',
            details: { duplicates_removed: stats.duplicates_removed || 0 },
          },
          {
            name: 'Missing Value Imputation',
            details: { total_values_imputed: nullsBefore, columns_imputed: Object.keys(stats.nulls_before || {}).length },
          },
          { name: 'Date Normalization', details: { date_columns_found: 0 } },
          { name: 'Category Standardization', details: { total_categories_merged: 0 } },
          { name: 'Outlier Capping', details: { total_outliers_capped: 0, columns_with_outliers: 0 } },
        ];

        cleaningJobs.set(datasetId, {
          status: 'cleaned',
          current_step: 7,
          steps: cleaningLog,
          cleaning_log: cleaningLog,
        });
      } catch (err) {
        console.error('Cleaning post-process error:', err);
        cleaningJobs.set(datasetId, { status: 'failed', current_step: 0, steps: [], cleaning_log: [] });
        await query('UPDATE datasets SET status = $1 WHERE id = $2', ['failed', datasetId]).catch(() => {});
      }
    });

    res.status(201).json({ success: true, datasetId });
  } catch (err) {
    console.error('Upload Error:', err);
    if (req.file?.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    res.status(500).json({ error: 'Upload failed' });
  }
});

// ─── GET /api/datasets/:id/status — Poll cleaning status (owner only) ──
router.get('/:id/status', authenticateToken, async (req, res) => {
  try {
    const result = await query(
      'SELECT id, status FROM datasets WHERE id = $1 AND owner_id = $2',
      [req.params.id, req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Dataset not found' });
    }

    const job = cleaningJobs.get(Number(req.params.id));
    if (job) {
      return res.json(job);
    }

    return res.json({
      status: result.rows[0].status,
      current_step: result.rows[0].status === 'cleaned' ? 7 : 0,
      steps: [],
      cleaning_log: [],
    });
  } catch (err) {
    console.error('Status check error:', err);
    res.status(500).json({ error: 'Failed to check dataset status' });
  }
});

// ─── GET /api/datasets/:id/download — Download file (owner only) ─────
router.get('/:id/download', authenticateToken, async (req, res) => {
  try {
    const result = await query(
      'SELECT name, stored_filename FROM datasets WHERE id = $1 AND owner_id = $2',
      [req.params.id, req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Dataset not found' });
    }

    const { name, stored_filename } = result.rows[0];
    const filePath = path.join(getUserUploadDir(req.user.id), stored_filename);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Dataset file not found on server' });
    }

    res.download(filePath, name);
  } catch (err) {
    console.error('Download error:', err);
    res.status(500).json({ error: 'Failed to download dataset' });
  }
});

// ─── DELETE /api/datasets/:id — Delete dataset (owner only) ──────────
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const result = await query(
      'DELETE FROM datasets WHERE id = $1 AND owner_id = $2 RETURNING stored_filename, file_size_bytes',
      [req.params.id, req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Dataset not found' });
    }

    const { stored_filename, file_size_bytes } = result.rows[0];
    const filePath = path.join(getUserUploadDir(req.user.id), stored_filename);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    await query(
      'UPDATE users SET storage_used_bytes = GREATEST(0, COALESCE(storage_used_bytes, 0) - $1) WHERE id = $2',
      [Number(file_size_bytes || 0), req.user.id]
    );

    res.json({ success: true, message: 'Dataset deleted' });
  } catch (err) {
    console.error('Delete dataset error:', err);
    res.status(500).json({ error: 'Failed to delete dataset' });
  }
});

export default router;
