'use strict';

const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { URLSearchParams } = require('node:url');
const { escapeHtml, processProfileInput } = require('./lib/profileProcessor');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY_BYTES = 64 * 1024;
const MAX_STORED_PROFILES = 20;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

/**
 * Sends a JSON HTTP response.
 * @param {http.ServerResponse} res
 * @param {number} statusCode
 * @param {unknown} payload
 */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

/**
 * Reads and parses the incoming request body as JSON or URL-encoded form data.
 * @param {http.IncomingMessage} req
 * @returns {Promise<{ ok: true, data: Record<string, unknown>, contentType: string } | { ok: false, statusCode: number, message: string }>}
 */
async function readRequestBody(req) {
  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_BODY_BYTES) {
      return {
        ok: false,
        statusCode: 413,
        message: 'Request payload exceeds the 64 KB limit.'
      };
    }
    chunks.push(chunk);
  }

  const rawText = Buffer.concat(chunks).toString('utf8');
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();

  if (contentType === 'application/x-www-form-urlencoded') {
    const params = new URLSearchParams(rawText);
    const data = {};
    for (const [key, value] of params.entries()) {
      data[key] = value;
    }
    return { ok: true, data, contentType };
  }

  if (!rawText.trim()) {
    return { ok: true, data: {}, contentType: contentType || 'application/json' };
  }

  if (contentType === 'application/json' || !contentType) {
    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {
          ok: false,
          statusCode: 400,
          message: 'JSON body must be an object.'
        };
      }
      return { ok: true, data: parsed, contentType: 'application/json' };
    } catch {
      return {
        ok: false,
        statusCode: 400,
        message: 'Malformed JSON in request body.'
      };
    }
  }

  return {
    ok: false,
    statusCode: 415,
    message: 'Unsupported Content-Type. Use application/json or application/x-www-form-urlencoded.'
  };
}

/**
 * Serves static files from the public directory safely.
 * @param {string} pathname
 * @param {http.ServerResponse} res
 */
async function serveStaticFile(pathname, res) {
  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolvedPath = path.resolve(PUBLIC_DIR, relativePath);

  if (!resolvedPath.startsWith(PUBLIC_DIR + path.sep) && resolvedPath !== PUBLIC_DIR) {
    sendJson(res, 403, { success: false, message: 'Forbidden.' });
    return;
  }

  try {
    const stat = await fs.stat(resolvedPath);
    if (!stat.isFile()) {
      sendJson(res, 404, { success: false, message: 'Not found.' });
      return;
    }
    const content = await fs.readFile(resolvedPath);
    const ext = path.extname(resolvedPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': content.length
    });
    res.end(content);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      sendJson(res, 404, { success: false, message: 'Resource not found.' });
      return;
    }
    sendJson(res, 500, { success: false, message: 'Internal server error.' });
  }
}

/**
 * Renders a standalone HTML response page for traditional form POST fallback (/profile).
 * @param {object} result
 * @returns {string}
 */
function renderFormPostPage(result) {
  const bodyContent = result.ok
    ? `
      <p class="status-banner success">POST /profile processed by backend &mdash; formatted card returned.</p>
      ${result.card.cardHtml}
    `
    : `
      <div class="status-banner error">
        <strong>Validation failed:</strong>
        <ul>
          ${Object.entries(result.errors)
            .map(([field, msg]) => `<li><code>${escapeHtml(field)}</code>: ${escapeHtml(msg)}</li>`)
            .join('')}
        </ul>
      </div>
    `;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Profile Card Result</title>
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <main class="fallback-shell">
    <div class="fallback-header">
      <a class="btn-secondary" href="/">&larr; Back to Profile Builder</a>
    </div>
    ${bodyContent}
  </main>
</body>
</html>`;
}

/**
 * Creates the HTTP application server with isolated in-memory state.
 */
function createAppServer() {
  const profiles = [];

  function saveProfile(card) {
    profiles.unshift(card);
    if (profiles.length > MAX_STORED_PROFILES) {
      profiles.length = MAX_STORED_PROFILES;
    }
  }

  return http.createServer(async (req, res) => {
    const requestUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = requestUrl.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'GET' && pathname === '/api/health') {
      sendJson(res, 200, { status: 'ok', storedProfiles: profiles.length });
      return;
    }

    if (method === 'GET' && pathname === '/api/profiles') {
      sendJson(res, 200, { success: true, count: profiles.length, profiles });
      return;
    }

    if (method === 'POST' && pathname === '/api/profile') {
      const parsed = await readRequestBody(req);
      if (!parsed.ok) {
        sendJson(res, parsed.statusCode, { success: false, message: parsed.message });
        return;
      }

      const result = processProfileInput(parsed.data);
      if (!result.ok) {
        sendJson(res, 400, {
          success: false,
          message: 'Please fix the highlighted form fields.',
          errors: result.errors
        });
        return;
      }

      saveProfile(result.card);
      sendJson(res, 201, {
        success: true,
        card: result.card,
        meta: {
          method: 'POST',
          endpoint: '/api/profile',
          receivedContentType: parsed.contentType,
          processedAt: result.card.createdAt
        }
      });
      return;
    }

    if (method === 'POST' && pathname === '/profile') {
      const parsed = await readRequestBody(req);
      if (!parsed.ok) {
        sendJson(res, parsed.statusCode, { success: false, message: parsed.message });
        return;
      }

      const result = processProfileInput(parsed.data);
      if (result.ok) {
        saveProfile(result.card);
      }

      const html = renderFormPostPage(result);
      res.writeHead(result.ok ? 201 : 400, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': Buffer.byteLength(html)
      });
      res.end(html);
      return;
    }

    if (method === 'GET' || method === 'HEAD') {
      await serveStaticFile(pathname, res);
      return;
    }

    sendJson(res, 405, { success: false, message: `Method ${method} not allowed.` });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`Profile Card Studio running at http://${host}:${port}`);
  });
}

module.exports = { createAppServer };
