'use strict';

(() => {
  const form = document.getElementById('profile-form');
  const submitBtn = document.getElementById('submit-btn');
  const resetBtn = document.getElementById('reset-btn');
  const fillSampleBtn = document.getElementById('fill-sample-btn');
  const bioInput = document.getElementById('bio');
  const bioCounter = document.getElementById('bio-counter');
  const formBanner = document.getElementById('form-banner');
  const responseStatus = document.getElementById('response-status');
  const cardStage = document.getElementById('card-stage');
  const historyList = document.getElementById('history-list');
  const historyCount = document.getElementById('history-count');
  const inspectorRequest = document.getElementById('inspector-request');
  const inspectorResponse = document.getElementById('inspector-response');
  const inspectorStatusCode = document.getElementById('inspector-status-code');

  let activeProfileId = null;
  let sampleIndex = 0;

  const SAMPLES = [
    {
      name: 'Ada Lovelace',
      role: 'Analytical Engine Pioneer',
      location: 'London, UK',
      bio: 'Mathematician and writer exploring the intersection of symbolic logic, music, and general-purpose computing.\n\nPassionate about turning abstract algorithms into expressive, human-centered tools.',
      imageUrl: `${window.location.origin}/sample-avatar.svg`,
      accent: 'indigo'
    },
    {
      name: 'Maya Lin',
      role: 'Product Designer',
      location: 'San Francisco, CA',
      bio: 'Designing calm, accessible interfaces for developer tools and creative communities. Always prototyping with real data and clean HTTP APIs.',
      imageUrl: '',
      accent: 'emerald'
    }
  ];

  function updateBioCounter() {
    bioCounter.textContent = `${bioInput.value.length} / 600`;
  }

  function clearErrors() {
    formBanner.className = 'status-banner hidden';
    formBanner.textContent = '';

    for (const el of form.querySelectorAll('.field-error')) {
      el.textContent = '';
    }
    for (const el of form.querySelectorAll('.invalid')) {
      el.classList.remove('invalid');
    }
  }

  function showBanner(type, message) {
    formBanner.className = `status-banner ${type}`;
    formBanner.textContent = message;
  }

  function showFieldErrors(errors) {
    if (!errors || typeof errors !== 'object') {
      return;
    }
    for (const [field, message] of Object.entries(errors)) {
      const errorEl = form.querySelector(`[data-error-for="${field}"]`);
      const inputEl = form.elements[field];
      if (errorEl) {
        errorEl.textContent = message;
      }
      if (inputEl && inputEl.classList) {
        inputEl.classList.add('invalid');
      }
    }
  }

  function setStatusPill(text, tone) {
    responseStatus.textContent = text;
    responseStatus.className = `status-pill ${tone}`;
  }

  function createProfileCardElement(card) {
    const article = document.createElement('article');
    article.className = `profile-card accent-${card.accent || 'indigo'}`;
    article.dataset.profileId = card.id;

    const banner = document.createElement('div');
    banner.className = 'profile-card-banner';
    article.appendChild(banner);

    const body = document.createElement('div');
    body.className = 'profile-card-body';

    const header = document.createElement('div');
    header.className = 'profile-card-header';

    const avatar = document.createElement('div');
    avatar.className = 'profile-avatar';

    const initialsSpan = document.createElement('span');
    initialsSpan.className = 'profile-avatar-initials';
    initialsSpan.textContent = card.initials || '?';

    if (card.imageUrl) {
      const img = document.createElement('img');
      img.className = 'profile-avatar-img';
      img.src = card.imageUrl;
      img.alt = `${card.name}'s profile avatar`;
      img.addEventListener('error', () => {
        img.remove();
        avatar.appendChild(initialsSpan);
        const note = document.createElement('p');
        note.className = 'image-fallback-note';
        note.textContent = 'Image URL could not be loaded in browser — showing backend-generated initials fallback.';
        body.appendChild(note);
      });
      avatar.appendChild(img);
    } else {
      avatar.appendChild(initialsSpan);
    }

    const identity = document.createElement('div');
    identity.className = 'profile-identity';

    const nameEl = document.createElement('h2');
    nameEl.className = 'profile-name';
    nameEl.textContent = card.name;

    const handleEl = document.createElement('p');
    handleEl.className = 'profile-handle';
    handleEl.textContent = card.handle;

    identity.append(nameEl, handleEl);

    const badge = document.createElement('span');
    badge.className = 'profile-badge';
    badge.textContent = card.role || 'Community Member';

    header.append(avatar, identity, badge);

    const bioContainer = document.createElement('div');
    bioContainer.className = 'profile-bio';
    const paragraphs = Array.isArray(card.bioParagraphs) && card.bioParagraphs.length > 0
      ? card.bioParagraphs
      : [card.bio];
    for (const paragraphText of paragraphs) {
      const p = document.createElement('p');
      p.textContent = paragraphText;
      bioContainer.appendChild(p);
    }

    const footer = document.createElement('div');
    footer.className = 'profile-footer';

    const metaGroup = document.createElement('div');
    metaGroup.className = 'profile-meta-group';

    if (card.location) {
      const locPill = document.createElement('span');
      locPill.className = 'profile-meta-pill';
      locPill.textContent = card.location;
      metaGroup.appendChild(locPill);
    }

    const wordsPill = document.createElement('span');
    wordsPill.className = 'profile-meta-pill';
    wordsPill.textContent = `${card.stats.wordCount} words`;

    const charsPill = document.createElement('span');
    charsPill.className = 'profile-meta-pill';
    charsPill.textContent = `${card.stats.charCount} chars`;

    metaGroup.append(wordsPill, charsPill);

    const timeEl = document.createElement('time');
    timeEl.className = 'profile-timestamp';
    timeEl.dateTime = card.createdAt;
    timeEl.textContent = `Generated ${card.formattedTimestamp}`;

    footer.append(metaGroup, timeEl);
    body.append(header, bioContainer, footer);
    article.appendChild(body);

    return article;
  }

  function renderProfileCard(card) {
    activeProfileId = card.id;
    cardStage.replaceChildren(createProfileCardElement(card));
  }

  function renderHistory(profiles) {
    historyCount.textContent = String(profiles.length);

    if (profiles.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'history-empty';
      empty.textContent = 'Submitted cards will appear here.';
      historyList.replaceChildren(empty);
      return;
    }

    const chips = profiles.map((card) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `history-chip${card.id === activeProfileId ? ' active' : ''}`;

      const badge = document.createElement('span');
      badge.className = 'history-chip-initials';
      badge.textContent = card.initials || '?';

      const label = document.createElement('span');
      label.textContent = card.name;

      btn.append(badge, label);
      btn.addEventListener('click', () => {
        renderProfileCard(card);
        setStatusPill('Loaded from backend', 'ok');
        renderHistory(profiles);
      });
      return btn;
    });

    historyList.replaceChildren(...chips);
  }

  async function refreshHistory() {
    try {
      const res = await fetch('/api/profiles');
      if (!res.ok) {
        return;
      }
      const data = await res.json();
      if (Array.isArray(data.profiles)) {
        renderHistory(data.profiles);
      }
    } catch {
      // Non-fatal: history list simply stays as-is
    }
  }

  function updateInspector(requestPayload, statusCode, responsePayload) {
    inspectorRequest.textContent = JSON.stringify(requestPayload, null, 2);
    inspectorStatusCode.textContent = `HTTP ${statusCode}`;
    inspectorResponse.textContent = JSON.stringify(responsePayload, null, 2);
  }

  function readFormPayload() {
    const formData = new FormData(form);
    return {
      name: String(formData.get('name') || ''),
      role: String(formData.get('role') || ''),
      location: String(formData.get('location') || ''),
      bio: String(formData.get('bio') || ''),
      imageUrl: String(formData.get('imageUrl') || ''),
      accent: String(formData.get('accent') || 'indigo')
    };
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors();

    const payload = readFormPayload();
    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending POST...';
    setStatusPill('Sending POST...', 'muted');

    try {
      const response = await fetch('/api/profile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(payload)
      });

      const data = await response.json();
      updateInspector(payload, response.status, data);

      if (!response.ok || !data.success) {
        setStatusPill(`${response.status} Validation Error`, 'error');
        showBanner('error', data.message || 'Could not process profile.');
        showFieldErrors(data.errors);
        return;
      }

      setStatusPill(`${response.status} Created`, 'ok');
      showBanner('success', 'Profile processed by backend and card rendered.');
      renderProfileCard(data.card);
      await refreshHistory();
    } catch (err) {
      setStatusPill('Network Error', 'error');
      showBanner('error', 'Failed to reach backend server. Ensure the server is running.');
      updateInspector(payload, 'ERR', { error: err.message });
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Generate Profile Card';
    }
  });

  fillSampleBtn.addEventListener('click', () => {
    clearErrors();
    const sample = SAMPLES[sampleIndex % SAMPLES.length];
    sampleIndex += 1;

    form.elements.name.value = sample.name;
    form.elements.role.value = sample.role;
    form.elements.location.value = sample.location;
    form.elements.bio.value = sample.bio;
    form.elements.imageUrl.value = sample.imageUrl;

    const radio = form.querySelector(`input[name="accent"][value="${sample.accent}"]`);
    if (radio) {
      radio.checked = true;
    }
    updateBioCounter();
  });

  resetBtn.addEventListener('click', () => {
    setTimeout(() => {
      clearErrors();
      updateBioCounter();
    }, 0);
  });

  bioInput.addEventListener('input', updateBioCounter);

  updateBioCounter();
  refreshHistory();
})();
