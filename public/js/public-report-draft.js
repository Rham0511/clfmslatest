(() => {
  const description = document.getElementById('issueDescription');
  if (!description) return;

  let draft;
  try {
    draft = JSON.parse(localStorage.getItem('comlab-public-report-draft') || 'null');
  } catch (error) {
    console.warn('Unable to read the report assistant draft.', error);
    return;
  }
  if (!draft || typeof draft !== 'object') return;

  const categoryLabels = {
    equipment: 'Equipment issue',
    pc_station: 'PC station issue',
    laboratory_facility: 'Laboratory / facility issue'
  };
  if (!categoryLabels[draft.category] || String(draft.equipmentId || '').trim().length < 2 || !draft.description) {
    localStorage.removeItem('comlab-public-report-draft');
    return;
  }

  const card = document.createElement('section');
  card.className = 'public-report-draft-notice mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm text-slate-200';
  card.setAttribute('aria-label', 'Report Assistant draft');
  const title = document.createElement('h3');
  title.className = 'mb-2 font-bold text-emerald-300';
  title.textContent = 'Chat details filled in';
  const summary = document.createElement('p');
  summary.className = 'mb-3 text-xs leading-relaxed text-slate-300';
  const assetReferenceLabel = draft.category === 'pc_station'
    ? 'PC station'
    : draft.category === 'laboratory_facility'
      ? 'Related equipment/PC'
      : 'Equipment';
  summary.textContent = `${categoryLabels[draft.category]} · ${assetReferenceLabel}: ${draft.equipmentId}${draft.location ? ` · Location: ${draft.location}` : ''}. The system will search inventory and submit after it verifies one matching item. If multiple items match, choose the correct one below.`;
  card.append(title, summary);
  description.closest('.mb-5')?.before(card);

  const categorySelect = document.getElementById('issueCategory');
  if (categorySelect) categorySelect.value = 'Other';
  const details = [
    `[${categoryLabels[draft.category]}]`,
    `${assetReferenceLabel}: ${draft.equipmentId}`,
    draft.location ? `Room/location: ${draft.location}` : '',
    '',
    draft.description
  ].filter((line, index) => line || index === 3).join('\n');
  description.value = details.slice(0, 3000);
  description.dispatchEvent(new Event('input', { bubbles: true }));

  const equipmentInput = document.getElementById('equipmentInput');
  if (equipmentInput && draft.category !== 'pc_station') {
    equipmentInput.value = draft.equipmentId;
    equipmentInput.dispatchEvent(new Event('input', { bubbles: true }));
    window.dispatchEvent(new CustomEvent('public-report-draft-equipment-search', {
      detail: {
        query: draft.equipmentId,
        location: draft.location,
        description: draft.description
      }
    }));
  }

  let submissionStarted = false;
  const confirmationEvent = draft.category === 'pc_station'
    ? 'public-report-pc-target-confirmed'
    : 'public-report-equipment-verified';
  window.addEventListener(confirmationEvent, () => {
    if (submissionStarted || typeof window.submitReport !== 'function') return;
    submissionStarted = true;
    title.textContent = 'Submitting your report...';
    window.submitReport();
  });

  window.addEventListener('public-report-report-submitted', () => {
    localStorage.removeItem('comlab-public-report-draft');
    card.remove();
  }, { once: true });
})();
