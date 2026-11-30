'use strict';

const crypto = require('node:crypto');

const ALLOWED_ACCENTS = new Set(['indigo', 'emerald', 'amber', 'rose', 'slate']);

/**
 * Escapes HTML special characters to prevent XSS when rendering user content.
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Normalizes a string input by trimming outer whitespace and unifying newlines.
 * @param {unknown} value
 * @returns {string}
 */
function normalizeText(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.replace(/\r\n?/g, '\n').trim();
}

/**
 * Validates that an image URL uses http: or https: (or is empty for fallback avatar).
 * @param {string} rawUrl
 * @returns {{ valid: boolean, normalized: string, error?: string }}
 */
function validateImageUrl(rawUrl) {
  const trimmed = normalizeText(rawUrl);
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Image URL must be a valid URL starting with http:// or https://.'
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Only http:// and https:// image URLs are allowed.'
    };
  }

  if (trimmed.length > 2048) {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Image URL must be 2048 characters or fewer.'
    };
  }

  return { valid: true, normalized: parsed.toString() };
}

/**
 * Computes up to 2 uppercase initials from a display name.
 * @param {string} name
 * @returns {string}
 */
function computeInitials(name) {
  const parts = normalizeText(name)
    .split(/\s+/)
    .map((part) => part.replace(/[^a-zA-Z0-9]/g, ''))
    .filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Generates a URL-safe @handle from the user's name.
 * @param {string} name
 * @returns {string}
 */
function createHandle(name) {
  const slug = normalizeText(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return `@${slug || 'member'}`;
}

/**
 * Formats an ISO timestamp into a concise human-readable label.
 * @param {Date} date
 * @returns {string}
 */
function formatTimestamp(date) {
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

/**
 * Builds an HTML fragment representing the formatted profile card.
 * @param {object} card
 * @returns {string}
 */
function renderCardHtml(card) {
  const safeName = escapeHtml(card.name);
  const safeHandle = escapeHtml(card.handle);
  const safeRole = escapeHtml(card.role || 'Community Member');
  const safeLocation = card.location ? escapeHtml(card.location) : '';
  const safeInitials = escapeHtml(card.initials);
  const safeTimestamp = escapeHtml(card.formattedTimestamp);
  const safeAccent = ALLOWED_ACCENTS.has(card.accent) ? card.accent : 'indigo';
  const bioHtml = card.bioParagraphs
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join('');

  const avatarMarkup = card.imageUrl
    ? `<img class="profile-avatar-img" src="${escapeHtml(card.imageUrl)}" alt="${safeName}'s profile avatar" loading="lazy" />`
    : `<span class="profile-avatar-initials">${safeInitials}</span>`;

  const locationMarkup = safeLocation
    ? `<span class="profile-meta-pill">${safeLocation}</span>`
    : '';

  return [
    `<article class="profile-card accent-${safeAccent}" data-profile-id="${escapeHtml(card.id)}">`,
    `  <div class="profile-card-banner"></div>`,
    `  <div class="profile-card-body">`,
    `    <div class="profile-card-header">`,
    `      <div class="profile-avatar" data-initials="${safeInitials}">${avatarMarkup}</div>`,
    `      <div class="profile-identity">`,
    `        <h2 class="profile-name">${safeName}</h2>`,
    `        <p class="profile-handle">${safeHandle}</p>`,
    `      </div>`,
    `      <span class="profile-badge">${safeRole}</span>`,
    `    </div>`,
    `    <div class="profile-bio">${bioHtml}</div>`,
    `    <div class="profile-footer">`,
    `      <div class="profile-meta-group">`,
    locationMarkup,
    `        <span class="profile-meta-pill">${card.stats.wordCount} words</span>`,
    `        <span class="profile-meta-pill">${card.stats.charCount} chars</span>`,
    `      </div>`,
    `      <time class="profile-timestamp" datetime="${escapeHtml(card.createdAt)}">Generated ${safeTimestamp}</time>`,
    `    </div>`,
    `  </div>`,
    `</article>`
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Validates and transforms submitted form data into a formatted profile card object.
 * @param {Record<string, unknown>} rawInput
 * @returns {{ ok: true, card: object } | { ok: false, errors: Record<string, string> }}
 */
function processProfileInput(rawInput) {
  const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
  const errors = {};

  const name = normalizeText(input.name);
  const role = normalizeText(input.role);
  const location = normalizeText(input.location);
  const bio = normalizeText(input.bio);
  const accentInput = normalizeText(input.accent).toLowerCase();
  const accent = ALLOWED_ACCENTS.has(accentInput) ? accentInput : 'indigo';
  const imageCheck = validateImageUrl(input.imageUrl);

  if (!name) {
    errors.name = 'Name is required.';
  } else if (name.length < 2) {
    errors.name = 'Name must be at least 2 characters.';
  } else if (name.length > 80) {
    errors.name = 'Name must be 80 characters or fewer.';
  }

  if (role.length > 60) {
    errors.role = 'Role / Title must be 60 characters or fewer.';
  }

  if (location.length > 60) {
    errors.location = 'Location must be 60 characters or fewer.';
  }

  if (!bio) {
    errors.bio = 'Bio is required.';
  } else if (bio.length < 10) {
    errors.bio = 'Bio must be at least 10 characters.';
  } else if (bio.length > 600) {
    errors.bio = 'Bio must be 600 characters or fewer.';
  }

  if (!imageCheck.valid) {
    errors.imageUrl = imageCheck.error;
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const now = new Date();
  const bioParagraphs = bio
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n/g, ' ').trim())
    .filter(Boolean);

  const words = bio.split(/\s+/).filter(Boolean);
  const card = {
    id: crypto.randomUUID(),
    name,
    handle: createHandle(name),
    initials: computeInitials(name),
    role: role || 'Community Member',
    location,
    bio,
    bioParagraphs,
    imageUrl: imageCheck.normalized,
    accent,
    stats: {
      wordCount: words.length,
      charCount: bio.length
    },
    createdAt: now.toISOString(),
    formattedTimestamp: formatTimestamp(now)
  };

  card.cardHtml = renderCardHtml(card);

  return { ok: true, card };
}

module.exports = {
  ALLOWED_ACCENTS,
  computeInitials,
  createHandle,
  escapeHtml,
  processProfileInput,
  renderCardHtml,
  validateImageUrl
};
