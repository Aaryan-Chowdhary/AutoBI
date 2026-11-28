import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { query } from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { checkDatasetLimit, getUserEntitlements } from '../middleware/planLimits.js';
import { getUserUploadDir } from './datasets.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

// Multer config scoped to user's isolated directory
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, getUserUploadDir(req.user.id));
  },
  filename: function (req, file, cb) {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}_${safeName}`);
  },
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB max file size
});

router.post('/', authenticateToken, checkDatasetLimit, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, message: 'No file uploaded' });
  }

  try {
    const ent = req.entitlements || (await getUserEntitlements(req.user.id));
    const currentStorage = Number(ent?.user?.storage_used_bytes || 0);
    const maxStorage = ent?.limits?.maxStorageBytes ?? 50 * 1024 * 1024;

    if (currentStorage + req.file.size > maxStorage) {
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      return res.status(403).json({
        success: false,
        message: 'Storage limit exceeded for your plan. Upgrade to Pro or delete existing datasets.',
      });
    }

    const inputFilePath = req.file.path;
    const pythonScriptPath = path.join(__dirname, '../scripts/cleaner.py');

    const pythonProcess = spawn('python', [pythonScriptPath, inputFilePath, req.file.originalname]);

    let dataString = '';
    let errorString = '';

    pythonProcess.stdout.on('data', (data) => {
      dataString += data.toString();
    });

    pythonProcess.stderr.on('data', (data) => {
      errorString += data.toString();
    });

    pythonProcess.on('close', async (code) => {
      try {
        if (code !== 0 || !dataString.trim()) {
          console.error('Python Error:', errorString);
          if (fs.existsSync(inputFilePath)) fs.unlinkSync(inputFilePath);
          return res.status(500).json({ success: false, message: 'Data cleaning failed', error: errorString });
        }

        const result = JSON.parse(dataString);

        if (!result.success) {
          if (fs.existsSync(inputFilePath)) fs.unlinkSync(inputFilePath);
          return res.status(500).json({ success: false, message: result.error });
        }

        const userDir = getUserUploadDir(req.user.id);
        const rawCleanedPath = path.join(userDir, result.output_file);
        const uniqueCleanedFilename = `${Date.now()}_${result.output_file}`;
        const finalCleanedPath = path.join(userDir, uniqueCleanedFilename);

        if (fs.existsSync(rawCleanedPath)) {
          fs.renameSync(rawCleanedPath, finalCleanedPath);
        }

        if (fs.existsSync(inputFilePath)) {
          fs.unlinkSync(inputFilePath);
        }

        const cleanedSize = fs.existsSync(finalCleanedPath)
          ? fs.statSync(finalCleanedPath).size
          : req.file.size;

        const insertRes = await query(
          `INSERT INTO datasets (owner_id, name, original_filename, stored_filename, file_size_bytes, row_count, status)
           VALUES ($1, $2, $3, $4, $5, $6, 'cleaned')
           RETURNING id`,
          [
            req.user.id,
            result.output_file,
            req.file.originalname,
            uniqueCleanedFilename,
            cleanedSize,
            result.final_rows || result.original_rows || null,
          ]
        );

        const datasetId = insertRes.rows[0].id;

        await query(
          'UPDATE users SET storage_used_bytes = COALESCE(storage_used_bytes, 0) + $1 WHERE id = $2',
          [cleanedSize, req.user.id]
        );

        res.status(200).json({
          success: true,
          datasetId,
          datasetName: result.output_file,
          message: result.message,
          rows: result.original_rows,
          stats: result.stats,
          downloadUrl: `/api/datasets/${datasetId}/download`,
        });
      } catch (err) {
        console.error('Parse/DB Error:', err);
        res.status(500).json({ success: false, message: 'Process output parsing failed' });
      }
    });
  } catch (err) {
    console.error('Upload route error:', err);
    if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ success: false, message: 'Upload failed' });
  }
});

export default router;
