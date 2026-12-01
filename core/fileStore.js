/**
 * Unlimited Chunked Resumable File Store
 * - Streams arbitrarily large files (tens/hundreds of GB) directly to disk at exact offsets
 * - Persists upload session state so interrupted uploads resume seamlessly
 * - Serves files with full HTTP Range (206 Partial Content) support for video seeking & resumable download
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

class FileStore {
  constructor(storageDir) {
    this.storageDir = path.resolve(storageDir);
    this.uploadsDir = path.join(this.storageDir, 'uploads');
    this.filesDir = path.join(this.storageDir, 'files');
    this.indexPath = path.join(this.storageDir, 'files-index.json');
    this.filesIndex = {};
    this._ensureDirs();
  }

  _ensureDirs() {
    fs.mkdirSync(this.uploadsDir, { recursive: true });
    fs.mkdirSync(this.filesDir, { recursive: true });
    if (fs.existsSync(this.indexPath)) {
      try {
        this.filesIndex = JSON.parse(fs.readFileSync(this.indexPath, 'utf8'));
      } catch (_) {
        this.filesIndex = {};
      }
    }
  }

  async _saveIndex() {
    const tmp = this.indexPath + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(this.filesIndex, null, 2), 'utf8');
    await fsp.rename(tmp, this.indexPath);
  }

  _sessionDir(uploadId) {
    const safe = uploadId.replace(/[^a-zA-Z0-9_-]/g, '');
    return path.join(this.uploadsDir, safe);
  }

  async _readMeta(uploadId) {
    const metaPath = path.join(this._sessionDir(uploadId), 'meta.json');
    const raw = await fsp.readFile(metaPath, 'utf8');
    return JSON.parse(raw);
  }

  async _writeMeta(uploadId, meta) {
    const metaPath = path.join(this._sessionDir(uploadId), 'meta.json');
    const tmp = metaPath + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(meta, null, 2), 'utf8');
    await fsp.rename(tmp, metaPath);
  }

  async initUpload({ fileName, fileSize, mimeType, chunkSize, fingerprint, senderId, roomId, encrypted, e2eeMeta }) {
    if (!fileName || typeof fileSize !== 'number' || fileSize < 0) {
      throw new Error('Invalid fileName or fileSize');
    }
    const effectiveChunkSize = chunkSize || 4 * 1024 * 1024;
    const totalChunks = Math.max(1, Math.ceil(fileSize / effectiveChunkSize));

    // Check if a resumable session already exists for this fingerprint + senderId + roomId
    if (fingerprint) {
      const entries = await fsp.readdir(this.uploadsDir).catch(() => []);
      for (const dirName of entries) {
        try {
          const meta = await this._readMeta(dirName);
          if (
            !meta.completed &&
            meta.fingerprint === fingerprint &&
            meta.senderId === senderId &&
            meta.roomId === roomId &&
            meta.fileSize === fileSize
          ) {
            return {
              resumed: true,
              uploadId: meta.uploadId,
              chunkSize: meta.chunkSize,
              totalChunks: meta.totalChunks,
              uploadedChunks: meta.uploadedChunks,
            };
          }
        } catch (_) {}
      }
    }

    const uploadId = 'up_' + crypto.randomBytes(12).toString('hex');
    const sessionDir = this._sessionDir(uploadId);
    await fsp.mkdir(sessionDir, { recursive: true });

    const dataPath = path.join(sessionDir, 'payload.part');
    // Touch empty file
    const fh = await fsp.open(dataPath, 'w');
    await fh.close();

    const meta = {
      uploadId,
      fileName: path.basename(fileName),
      fileSize,
      mimeType: mimeType || 'application/octet-stream',
      chunkSize: effectiveChunkSize,
      totalChunks,
      fingerprint: fingerprint || null,
      senderId: senderId || 'anonymous',
      roomId: roomId || 'general',
      encrypted: !!encrypted,
      e2eeMeta: e2eeMeta || null,
      uploadedChunks: [],
      completed: false,
      createdAt: Date.now(),
    };

    await this._writeMeta(uploadId, meta);
    return {
      resumed: false,
      uploadId,
      chunkSize: effectiveChunkSize,
      totalChunks,
      uploadedChunks: [],
    };
  }

  async getStatus(uploadId) {
    const meta = await this._readMeta(uploadId);
    return {
      uploadId: meta.uploadId,
      fileName: meta.fileName,
      fileSize: meta.fileSize,
      chunkSize: meta.chunkSize,
      totalChunks: meta.totalChunks,
      uploadedChunks: meta.uploadedChunks,
      completed: meta.completed,
      fileId: meta.fileId || null,
    };
  }

  async writeChunk(uploadId, chunkIndex, reqStream) {
    const meta = await this._readMeta(uploadId);
    if (meta.completed) {
      return { alreadyCompleted: true, chunkIndex };
    }
    if (chunkIndex < 0 || chunkIndex >= meta.totalChunks) {
      throw new Error(`Chunk index ${chunkIndex} out of bounds (0..${meta.totalChunks - 1})`);
    }

    const dataPath = path.join(this._sessionDir(uploadId), 'payload.part');
    const offset = chunkIndex * meta.chunkSize;

    // Stream request directly into file at exact offset (zero full-file RAM buffering)
    await new Promise((resolve, reject) => {
      const ws = fs.createWriteStream(dataPath, {
        flags: 'r+',
        start: offset,
      });
      reqStream.on('error', reject);
      ws.on('error', reject);
      ws.on('finish', resolve);
      reqStream.pipe(ws);
    });

    if (!meta.uploadedChunks.includes(chunkIndex)) {
      meta.uploadedChunks.push(chunkIndex);
      meta.uploadedChunks.sort((a, b) => a - b);
      await this._writeMeta(uploadId, meta);
    }

    return {
      uploadId,
      chunkIndex,
      uploadedCount: meta.uploadedChunks.length,
      totalChunks: meta.totalChunks,
    };
  }

  async completeUpload(uploadId) {
    const meta = await this._readMeta(uploadId);
    if (meta.completed && meta.fileId) {
      return this.filesIndex[meta.fileId];
    }

    if (meta.uploadedChunks.length < meta.totalChunks) {
      const missing = [];
      const set = new Set(meta.uploadedChunks);
      for (let i = 0; i < meta.totalChunks; i++) {
        if (!set.has(i)) missing.push(i);
      }
      const err = new Error(`Missing ${missing.length} chunks`);
      err.missingChunks = missing;
      throw err;
    }

    const fileId = 'file_' + crypto.randomBytes(12).toString('hex');
    const safeName = meta.fileName.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
    const storedName = `${fileId}_${safeName}`;
    const srcPath = path.join(this._sessionDir(uploadId), 'payload.part');
    const destPath = path.join(this.filesDir, storedName);

    await fsp.rename(srcPath, destPath);
    const stat = await fsp.stat(destPath);

    const record = {
      fileId,
      fileName: meta.fileName,
      storedName,
      fileSize: stat.size,
      mimeType: meta.mimeType,
      senderId: meta.senderId,
      roomId: meta.roomId,
      encrypted: meta.encrypted,
      e2eeMeta: meta.e2eeMeta,
      createdAt: Date.now(),
      downloadUrl: `/api/files/${fileId}`,
    };

    this.filesIndex[fileId] = record;
    await this._saveIndex();

    meta.completed = true;
    meta.fileId = fileId;
    await this._writeMeta(uploadId, meta);

    // Clean up temporary upload directory
    await fsp.rm(this._sessionDir(uploadId), { recursive: true, force: true }).catch(() => {});

    return record;
  }

  getFileRecord(fileId) {
    return this.filesIndex[fileId] || null;
  }

  getFilePath(fileId) {
    const rec = this.filesIndex[fileId];
    if (!rec) return null;
    return path.join(this.filesDir, rec.storedName);
  }

  async deleteFile(fileId) {
    if (!fileId || !this.filesIndex[fileId]) return false;
    const filePath = this.getFilePath(fileId);
    delete this.filesIndex[fileId];
    await this._saveIndex().catch(() => {});
    if (filePath) {
      await fsp.unlink(filePath).catch(() => {});
    }
    return true;
  }

  streamFile(fileId, req, res) {
    const rec = this.getFileRecord(fileId);
    if (!rec) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'File not found' }));
      return;
    }

    const filePath = this.getFilePath(fileId);
    if (!fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'File missing on disk' }));
      return;
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    const range = req.headers.range;
    const encodedName = encodeURIComponent(rec.fileName);

    const commonHeaders = {
      'Content-Type': rec.mimeType || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Content-Disposition': `inline; filename*=UTF-8''${encodedName}`,
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
    };

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? parseInt(match[2], 10) : total - 1;
      if (start >= total || end >= total || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      const chunkLen = end - start + 1;
      res.writeHead(206, {
        ...commonHeaders,
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': chunkLen,
      });
      const stream = fs.createReadStream(filePath, { start, end });
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.destroy();
      });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } else {
      res.writeHead(200, {
        ...commonHeaders,
        'Content-Length': total,
      });
      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.destroy();
      });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    }
  }
}

module.exports = { FileStore };
