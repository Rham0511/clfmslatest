(() => {
  const target = document.getElementById('borrowRequestsState');
  const requestFilter = document.getElementById('facultyBorrowRequestFilter');
  const requestSelect = document.getElementById('facultyBorrowRequestSelect');
  if (!target || !requestFilter || !requestSelect) return;
  const detailsDialog = document.getElementById('borrowRequestDetailsDialog');
  const detailsContent = document.getElementById('borrowRequestDetailsContent');
  const detailsSubtitle = document.getElementById('borrowRequestDetailsSubtitle');

  const userRole = String(window.__CURRENT_USER__?.role || '').trim().toLowerCase();
  const isFaculty = ['faculty', 'instructor'].includes(userRole);
  const state = { records: [], page: 1, pageSize: 10, tab: 'mine' };
  const statusClasses = {
    pending: 'border-amber-400/20 bg-amber-400/10 text-amber-200',
    approved: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200',
    borrowed: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200',
    rejected: 'border-rose-400/20 bg-rose-400/10 text-rose-200',
    returned: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200',
    overdue: 'border-rose-400/20 bg-rose-400/10 text-rose-200',
    lost: 'border-rose-400/20 bg-rose-400/10 text-rose-200'
  };

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);

  const formatDateValue = (value) => {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? String(value)
      : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  };

  const formatDate = (value) => escapeHtml(formatDateValue(value));

  const formatDateTime = (date, time) => {
    const formattedDate = date ? formatDateValue(date) : '';
    const formattedTime = time ? String(time) : '';
    return [formattedDate, formattedTime].filter(Boolean).join(' ') || null;
  };

  const viewButton = (record) => `<button type="button" class="borrow-request-view-button" data-view-borrow-request="${escapeHtml(record.id)}" aria-label="View full details for ${escapeHtml(record.equipmentName || 'borrow request')}" aria-haspopup="dialog" aria-controls="borrowRequestDetailsDialog">
    <i class="fas fa-eye" aria-hidden="true"></i><span>View</span>
  </button>`;

  const renderDetails = (record) => {
    const borrowerDetails = [
      record.borrowerCollege,
      record.borrowerProgram,
      record.borrowerYear,
      record.borrowerSection,
      record.borrowerIdentifier
    ].filter(Boolean).join(' · ');
    const requestStatus = String(record.status || '').toLowerCase();
    const reason = record.purpose || record.reason ||
      (requestStatus === 'rejected' ? record.rejectionReason || record.remarks : null);
    const createdAt = record.createdAt || record.created_at;
    const takeover = record.takenOverFrom
      ? `${record.borrowerName || 'Borrower'} took over this item from ${record.takenOverFrom}`
      : null;
    const details = [
      { label: 'Request ID', value: record.id },
      { label: 'Equipment', value: record.equipmentName },
      { label: 'Equipment ID', value: record.equipmentId },
      { label: 'Serial number', value: record.serialNumber },
      { label: 'Quantity', value: record.quantity },
      { label: 'Requester', value: record.borrowerName },
      { label: 'Requester type', value: record.requesterRole || record.borrowerType },
      { label: 'Program / section / ID', value: borrowerDetails },
      { label: 'Laboratory', value: record.laboratoryRoom },
      { label: 'Current borrower', value: record.currentBorrowerName },
      { label: 'Status', value: record.effectiveStatus || record.status || 'Pending' },
      { label: 'Reason', value: reason || '—', wide: true },
      { label: 'Borrow date', value: formatDateTime(record.borrowDate, record.borrowStartTime) },
      { label: 'Return date', value: formatDateTime(
        record.returnDate || record.expectedReturnDate,
        record.returnTime || record.expectedReturnTime
      ) },
      { label: 'Accountable', value: record.currentAccountableFacultyName || record.accountableFacultyName },
      { label: 'Accountability note', value: record.isLastBorrower ? 'You are the last borrower; accountability is assigned to you.' : null, wide: true },
      { label: 'Takeover history', value: takeover, wide: true },
      { label: 'Transferred to', value: record.takenOverBy },
      { label: 'Approved by', value: record.approvedByName },
      { label: 'Decision recorded', value: record.approvedAt ? formatDateValue(record.approvedAt) : null },
      { label: 'Rejection reason', value: record.rejectionReason || (requestStatus === 'rejected' ? record.remarks : null), wide: true },
      { label: 'Return requested at', value: record.returnRequestedAt ? formatDateValue(record.returnRequestedAt) : null },
      { label: 'Return requested by', value: record.returnRequestedBy },
      { label: 'Return request notes', value: record.returnRequestRemarks, wide: true },
      { label: 'Return condition', value: record.returnCondition || record.condition },
      { label: 'Created at', value: createdAt ? formatDateValue(createdAt) : null }
    ].filter(({ value }) => value !== null && value !== undefined && value !== '');

    return `<dl class="borrow-request-details-grid">${details.map(({ label, value, wide }) => `
      <div class="borrow-request-detail${wide ? ' borrow-request-detail-wide' : ''}">
        <dt>${escapeHtml(label)}</dt>
        <dd>${escapeHtml(value)}</dd>
      </div>
    `).join('')}</dl>`;
  };

  const visibleRecords = () => {
    const mine = state.records.filter((record) => record.isMyRequest);
    const studentRequests = state.records.filter((record) =>
      !record.isMyRequest &&
      String(record.requesterRole || record.borrowerType || '').toLowerCase() === 'student' &&
      (record.canApprove || record.canReturnStudentBorrow) &&
      ['pending', 'borrowed'].includes(String(record.status || '').toLowerCase())
    );
    requestSelect.querySelector('[data-borrow-request-count="mine"]').textContent = `My Requests (${mine.length})`;
    requestSelect.querySelector('[data-borrow-request-count="students"]').textContent = `Student Requests (${studentRequests.length})`;
    return state.tab === 'students' ? studentRequests : mine;
  };

  const pagination = (totalPages) => {
    const makeButton = (label, page, { disabled = false, current = false, ariaLabel = label } = {}) =>
      `<button type="button" class="borrow-request-page-button" data-page="${page}" aria-label="${ariaLabel}" ${
        disabled || totalPages <= 1 ? 'disabled' : ''
      } ${current ? 'aria-current="page"' : ''}>${label}</button>`;
    const pageNumbers = new Set([1]);
    if (totalPages > 1) pageNumbers.add(totalPages);
    for (let page = Math.max(1, state.page - 2); page <= Math.min(totalPages, state.page + 2); page += 1) {
      pageNumbers.add(page);
    }

    let previousPage = 0;
    const numberedButtons = [...pageNumbers]
      .sort((first, second) => first - second)
      .map((page) => {
        const ellipsis = previousPage && page - previousPage > 1
          ? '<span class="borrow-request-page-ellipsis" aria-hidden="true">…</span>'
          : '';
        previousPage = page;
        return `${ellipsis}${makeButton(String(page), page, {
          disabled: page === state.page,
          current: page === state.page,
          ariaLabel: `Go to page ${page}`
        })}`;
      }).join('');

    return `<nav class="borrow-request-pagination" aria-label="Borrow request pages">
      ${makeButton('Previous', 'previous', { disabled: state.page <= 1, ariaLabel: 'Go to previous page' })}
      ${numberedButtons}
      ${makeButton('Next', 'next', { disabled: state.page >= totalPages, ariaLabel: 'Go to next page' })}
    </nav>`;
  };

  const render = () => {
    const records = visibleRecords();
    const totalPages = Math.max(1, Math.ceil(records.length / state.pageSize));
    state.page = Math.min(state.page, totalPages);
    requestSelect.value = state.tab;

    if (!records.length) {
      target.innerHTML = `<div class="borrow-request-empty">${
        state.tab === 'students'
          ? 'No Student requests awaiting your approval.'
          : 'You have no borrow requests yet.'
      }</div>`;
      return;
    }

    const pageRecords = records.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);
    const isStudentTab = isFaculty && state.tab === 'students';
    const headings = isStudentTab
      ? ['Student', 'Equipment', 'Take over from', 'Requested', 'Status', 'Action']
      : ['Equipment', 'Laboratory', 'Borrow date', 'Return date', 'Status', 'Action'];

    const rows = pageRecords.map((record) => {
      const status = String(record.status || 'Pending');
      const requestStatus = status.trim().toLowerCase();
      const statusClass = statusClasses[requestStatus] || 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200';
      const chairQuantity = /\bchairs?\b/i.test(record.equipmentName || '')
        ? `${Number(record.quantity || 1)} chair${Number(record.quantity || 1) === 1 ? '' : 's'}`
        : '';
      const equipment = `<div class="borrow-request-name">${escapeHtml(record.equipmentName || '—')}</div><div class="borrow-request-meta">${escapeHtml(record.equipmentId || '')}${chairQuantity ? ` · ${escapeHtml(chairQuantity)}` : ''}</div>`;
      const statusBadge = `<span class="borrow-request-status ${statusClass}">${escapeHtml(status)}</span>`;
      if (isStudentTab) {
        const studentDetails = [record.borrowerProgram, record.borrowerYear, record.borrowerSection].filter(Boolean).join(' · ');
        const actions = [viewButton(record)];
        if (record.canApprove) {
          actions.push(`<button type="button" data-borrow-decision="approve" data-record-id="${escapeHtml(record.id)}">Approve</button>`);
          actions.push(`<button type="button" data-borrow-decision="reject" data-record-id="${escapeHtml(record.id)}">Reject</button>`);
        }
        if (record.canReturnStudentBorrow) {
          actions.push(`<button type="button" data-return-student="${escapeHtml(record.id)}">Mark returned</button>`);
        }
        return `<tr>
          <td data-label="Student"><div class="borrow-request-name">${escapeHtml(record.borrowerName || 'Student')}</div><div class="borrow-request-meta">${escapeHtml(studentDetails || 'Program details unavailable')}</div></td>
          <td data-label="Equipment">${equipment}</td>
          <td data-label="Take over from">${escapeHtml(record.takenOverFrom || (status.toLowerCase() === 'pending' ? record.currentBorrowerName : '') || '—')}</td>
          <td data-label="Requested">${formatDate(record.borrowDate)} ${escapeHtml(record.borrowStartTime || '')}</td>
          <td data-label="Status">${statusBadge}</td>
          <td data-label="Action"><div class="borrow-request-actions">${actions.join('') || (['returned', 'rejected', 'cancelled'].includes(requestStatus) ? '—' : 'No action available')}</div></td>
        </tr>`;
      }

      const isCurrentBorrow = ['borrowed', 'active', 'checked out', 'overdue'].includes(requestStatus) ||
        (requestStatus === 'approved' && !record.returnDate);
      const canManageCurrentBorrow = record.canReturnBorrow === true ||
        (record.isMyRequest === true && isCurrentBorrow);
      const returnAction = canManageCurrentBorrow
        ? `<div class="borrow-request-action-row"><button type="button" data-return-current-borrow="${escapeHtml(record.id)}"><i class="fas fa-rotate-left" aria-hidden="true"></i> Return</button></div>`
        : requestStatus === 'pending'
          ? 'Waiting for approval'
          : ['returned', 'rejected', 'cancelled'].includes(requestStatus)
            ? '—'
            : requestStatus === 'pending replacement'
              ? 'Replacement review'
              : requestStatus === 'lost'
                ? 'Contact the MR / Accountable Officer'
                : 'No action available';
      return `<tr>
        <td data-label="Equipment">${equipment}</td>
        <td data-label="Laboratory">${escapeHtml(record.laboratoryRoom || '—')}</td>
        <td data-label="Borrow date">${formatDate(record.borrowDate)} ${escapeHtml(record.borrowStartTime || '')}</td>
        <td data-label="Return date">${formatDate(record.returnDate || record.expectedReturnDate)} ${escapeHtml(record.returnTime || record.expectedReturnTime || '')}</td>
        <td data-label="Status">${statusBadge}${record.approvedByName ? `<div class="borrow-request-meta">${status.toLowerCase() === 'rejected' ? 'Rejected' : 'Approved'} by ${escapeHtml(record.approvedByName)}</div>` : ''}</td>
        <td data-label="Action"><div class="borrow-request-actions">${viewButton(record)}${returnAction === '—' ? '' : returnAction}</div></td>
      </tr>`;
    }).join('');

    const start = (state.page - 1) * state.pageSize + 1;
    const end = Math.min(state.page * state.pageSize, records.length);
    const requestLabel = records.length === 1 ? 'request' : 'requests';
    target.innerHTML = `<div class="borrow-request-scroll" role="region" aria-label="Scrollable borrow requests table" tabindex="0">
      <table class="borrow-request-table ${isStudentTab ? 'student-request-table' : 'my-request-table'}">
        <thead><tr>${headings.map((heading) => `<th scope="col">${heading}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="borrow-request-footer">
      <p class="borrow-request-count" aria-live="polite">Showing ${start}–${end} of ${records.length} ${requestLabel}</p>
      ${pagination(totalPages)}
    </div>`;
  };

  const load = async () => {
    try {
      const response = await fetch('/api/borrow-records', { cache: 'no-store' });
      const records = await response.json().catch(() => null);
      if (!response.ok) throw new Error(records?.error || `Unable to load borrow requests (HTTP ${response.status}).`);
      if (!Array.isArray(records)) throw new Error('The server returned an unexpected borrow request response.');
      state.records = records.filter((record) =>
        ['pending', 'approved', 'borrowed', 'rejected', 'returned', 'overdue', 'lost', 'pending replacement']
          .includes(String(record.status || '').toLowerCase())
      );
      render();
    } catch (error) {
      console.error('Failed to load Faculty borrow requests:', error);
      target.innerHTML = '<div class="borrow-request-empty text-rose-300" role="alert">Could not load borrow requests. Please try again later.</div>';
    }
  };

  const requestAction = async (url, options, button) => {
    button.disabled = true;
    try {
      const response = await fetch(url, options);
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Unable to update this borrow request.');
      await load();
    } catch (error) {
      window.alert(error.message || 'Unable to update this borrow request.');
      button.disabled = false;
    }
  };

  requestFilter.hidden = !isFaculty;
  requestSelect.addEventListener('change', () => {
    if (!['mine', 'students'].includes(requestSelect.value)) return;
    state.tab = requestSelect.value;
    state.page = 1;
    render();
  });

  target.addEventListener('click', async (event) => {
    const viewButtonElement = event.target.closest('[data-view-borrow-request]');
    if (viewButtonElement) {
      const record = state.records.find((item) => String(item.id) === viewButtonElement.dataset.viewBorrowRequest);
      if (!record) {
        window.alert('This borrow request is no longer available. Please reload the page.');
        return;
      }
      detailsSubtitle.textContent = record.equipmentName || `Request #${record.id}`;
      detailsContent.innerHTML = renderDetails(record);
      detailsDialog.showModal();
      return;
    }

    const pageButton = event.target.closest('[data-page]');
    if (pageButton) {
      const pageCount = Math.max(1, Math.ceil(visibleRecords().length / state.pageSize));
      const requestedPage = pageButton.dataset.page === 'next'
        ? state.page + 1
        : pageButton.dataset.page === 'previous'
          ? state.page - 1
          : Number(pageButton.dataset.page);
      if (!Number.isSafeInteger(requestedPage)) return;
      state.page = Math.min(Math.max(requestedPage, 1), pageCount);
      render();
      target.querySelector('.borrow-request-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const decisionButton = event.target.closest('[data-borrow-decision]');
    if (decisionButton) {
      const dialog = document.getElementById('rejectBorrowRequestDialog');
      if (decisionButton.dataset.borrowDecision === 'reject') {
        dialog.dataset.recordId = decisionButton.dataset.recordId;
        document.getElementById('rejectBorrowReason').value = '';
        dialog.showModal();
        return;
      }
      await requestAction(`/api/borrow-records/${encodeURIComponent(decisionButton.dataset.recordId)}/approve`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' }
      }, decisionButton);
      return;
    }

    const returnedButton = event.target.closest('[data-return-student]');
    if (returnedButton) {
      if (!await window.appDialogs.confirm('Confirm that the Student returned this equipment to you?')) return;
      await requestAction(`/api/borrow-records/${encodeURIComponent(returnedButton.dataset.returnStudent)}/return`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ condition: 'Good' })
      }, returnedButton);
      return;
    }

    const returnButton = event.target.closest('[data-return-current-borrow]');
    if (!returnButton) return;
    if (!await window.appDialogs.confirm('Return this equipment to the laboratory? This will close your active borrow.')) return;
    await requestAction(`/api/borrow-records/${encodeURIComponent(returnButton.dataset.returnCurrentBorrow)}/return`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ condition: 'Good' })
    }, returnButton);
  });

  document.getElementById('rejectBorrowRequestForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const dialog = document.getElementById('rejectBorrowRequestDialog');
    const reasonField = document.getElementById('rejectBorrowReason');
    const reason = reasonField.value.trim();
    if (!reason) {
      reasonField.setCustomValidity('Please provide a reason for rejecting this request.');
      reasonField.reportValidity();
      return;
    }
    reasonField.setCustomValidity('');
    const submitButton = event.currentTarget.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      const response = await fetch(`/api/borrow-records/${encodeURIComponent(dialog.dataset.recordId)}/reject`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Unable to reject this request.');
      dialog.close();
      await load();
    } catch (error) {
      window.alert(error.message || 'Unable to reject this request.');
    } finally {
      submitButton.disabled = false;
    }
  });
  document.getElementById('rejectBorrowReason').addEventListener('input', (event) => {
    event.currentTarget.setCustomValidity('');
  });
  document.getElementById('cancelRejectBorrowRequest').addEventListener('click', () => {
    document.getElementById('rejectBorrowRequestDialog').close();
  });
  document.getElementById('closeBorrowRequestDetails').addEventListener('click', () => detailsDialog.close());
  document.getElementById('closeBorrowRequestDetailsFooter').addEventListener('click', () => detailsDialog.close());

  load();
})();
