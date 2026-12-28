const Transfers = {
  transfers: [],
  branches: [],
  products: [],

  async render() {
    const container = document.getElementById('page-content');
    container.innerHTML = '<div style="padding:40px; text-align:center;">Loading Transfers...</div>';

    try {
      const response = await fetch('/templates/transfers.html');
      if (!response.ok) throw new Error('Transfers template not found');

      container.innerHTML = await response.text();

      this.attachEvents();
      await this.load();
    } catch (error) {
      console.error(error);
      container.innerHTML = `<p style="color:red; padding:20px;">Failed to load Transfers: ${error.message}</p>`;
    }
  },

  attachEvents() {
    // Top Toolbar
    document.getElementById('btnRefreshTransfers')?.addEventListener('click', () => this.load());
    document.getElementById('btnNewTransfer')?.addEventListener('click', () => this.showNewTransferModal());

    // Live Search & Suggestion Dropdown
    const searchInput = document.getElementById('transferSearch');
    const dropdown = document.getElementById('transferSearchSuggestions');

    searchInput?.addEventListener('input', () => {
      this.applyFilter();
      this.renderSearchSuggestions(searchInput.value.trim());
    });
    searchInput?.addEventListener('focus', () => {
      if (searchInput.value.trim()) this.renderSearchSuggestions(searchInput.value.trim());
    });
    document.addEventListener('click', (e) => {
      if (!searchInput?.contains(e.target) && !dropdown?.contains(e.target)) {
        if (dropdown) dropdown.style.display = 'none';
      }
    });

    document.getElementById('transferStatusFilter')?.addEventListener('change', () => this.applyFilter());

    // Table Buttons (Event Delegation)
    document.getElementById('transfersListContainer')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;

      const action = btn.dataset.action;
      const id = btn.dataset.id;

      if (action === 'print') this.printVoucher(id);
      if (action === 'receive') this.receiveTransfer(id);
      if (action === 'cancel') this.cancelTransfer(id);
    });
  },

  async load() {
    const container = document.getElementById('transfersListContainer');
    if (container) container.innerHTML = '<div style="padding:20px; text-align:center;">Loading...</div>';

    try {
      const [transfers, branches, products] = await Promise.all([
        DB._fetch('/api/transfers'),
        DB._fetch('/api/branches').catch(() => [{ id: 1, name: 'Branch 1' }, { id: 2, name: 'Branch 2' }]),
        DB._fetch('/api/products')
      ]);

      this.transfers = transfers || [];
      this.branches = branches || [];
      this.products = products || [];

      if (localStorage.getItem('userRole') === 'admin') {
        DB._fetch('/api/transfers/mark-seen', { method: 'PUT' }).catch(() => {});
        const tbadge = document.getElementById('transferAlertBadge');
        if (tbadge) tbadge.style.display = 'none';
      }

      this.updateKPIs();
      this.applyFilter();
    } catch (e) {
      if (container) container.innerHTML = `<p style="padding:20px; color:var(--danger);">Failed to load transfers: ${e.message}</p>`;
    }
  },

  updateKPIs() {
    const total = this.transfers.length;
    const pending = this.transfers.filter(t => t.status === 'pending').length;
    const received = this.transfers.filter(t => t.status === 'received').length;
    const cancelled = this.transfers.filter(t => t.status === 'cancelled').length;

    const elTotal = document.getElementById('kpiTotalTransfers');
    const elPending = document.getElementById('kpiPendingTransfers');
    const elReceived = document.getElementById('kpiReceivedTransfers');
    const elCancelled = document.getElementById('kpiCancelledTransfers');

    if (elTotal) elTotal.textContent = total;
    if (elPending) elPending.textContent = pending;
    if (elReceived) elReceived.textContent = received;
    if (elCancelled) elCancelled.textContent = cancelled;
  },

  applyFilter() {
    const query = (document.getElementById('transferSearch')?.value || '').toLowerCase();
    const statusFilter = document.getElementById('transferStatusFilter')?.value || '';

    const filtered = this.transfers.filter(t => {
      if (statusFilter && t.status !== statusFilter) return false;
      if (!query) return true;

      const id = (t.id || '').toLowerCase();
      const fromName = (t.from_branch_name || '').toLowerCase();
      const toName = (t.to_branch_name || '').toLowerCase();
      const createdBy = (t.created_by || '').toLowerCase();
      const itemsStr = (t.items || []).map(i => (i.product_name || '').toLowerCase()).join(' ');

      return id.includes(query) || fromName.includes(query) || toName.includes(query) || createdBy.includes(query) || itemsStr.includes(query);
    });

    this.renderTable(filtered);
  },

  renderSearchSuggestions(query) {
    const dropdown = document.getElementById('transferSearchSuggestions');
    if (!dropdown) return;
    const q = (query || '').toLowerCase().trim();
    if (!q) {
      dropdown.style.display = 'none';
      return;
    }

    const matches = this.transfers.filter(t => {
      const id = (t.id || '').toLowerCase();
      const fromName = (t.from_branch_name || '').toLowerCase();
      const toName = (t.to_branch_name || '').toLowerCase();
      const createdBy = (t.created_by || '').toLowerCase();
      const itemsStr = (t.items || []).map(i => (i.product_name || '').toLowerCase()).join(' ');
      return id.includes(q) || fromName.includes(q) || toName.includes(q) || createdBy.includes(q) || itemsStr.includes(q);
    }).slice(0, 8);

    if (!matches.length) {
      dropdown.innerHTML = '<div style="padding:10px 14px; font-size:0.85rem; color:var(--text-muted);">No matching transfers found.</div>';
      dropdown.style.display = 'block';
      return;
    }

    dropdown.innerHTML = matches.map(t => `
      <div class="trf-suggest-item" data-id="${t.id}" style="padding:10px 14px; border-bottom:1px solid var(--border,#f1f5f9); cursor:pointer; display:flex; justify-content:space-between; align-items:center;">
        <div>
          <strong>TRF-${t.id.slice(0, 8).toUpperCase()}</strong>
          <div style="font-size:0.75rem; color:var(--text-muted);">${Utils.escapeHtml(t.from_branch_name || `Branch ${t.from_branch_id}`)} &rarr; ${Utils.escapeHtml(t.to_branch_name || `Branch ${t.to_branch_id}`)}</div>
        </div>
        <span class="badge badge-neutral">${(t.status || '').toUpperCase()}</span>
      </div>
    `).join('');
    dropdown.style.display = 'block';

    dropdown.querySelectorAll('.trf-suggest-item').forEach(el => {
      el.addEventListener('click', () => {
        dropdown.style.display = 'none';
        this.printVoucher(el.dataset.id);
      });
    });
  },

  renderTable(list) {
    const container = document.getElementById('transfersListContainer');
    if (!container) return;

    if (!list.length) {
      container.innerHTML = `
        <div style="padding:40px; text-align:center; color:var(--text-muted);">
          <i class="bi bi-arrow-left-right" style="font-size:2.5rem; color:var(--text-muted); display:block; margin-bottom:8px;"></i>
          <h4>No Stock Transfers Found</h4>
          <p>Click "New Transfer" above to dispatch items from one branch to another.</p>
        </div>
      `;
      return;
    }

    const role = (typeof currentUser !== 'undefined' && currentUser?.role) || localStorage.getItem('userRole') || 'staff';
    const userBranch = (typeof currentUser !== 'undefined' && currentUser?.branch_id) || parseInt(localStorage.getItem('userBranchId') || '1', 10);

    const rows = list.map(t => {
      const isPending = t.status === 'pending';
      const isReceived = t.status === 'received';
      const isCancelled = t.status === 'cancelled';

      let statusBadge = '<span class="badge badge-neutral">Pending</span>';
      if (isPending) statusBadge = '<span class="badge badge-warning"><i class="bi bi-truck"></i> In Transit</span>';
      else if (isReceived) statusBadge = '<span class="badge badge-success"><i class="bi bi-check-circle-fill"></i> Received</span>';
      else if (isCancelled) statusBadge = '<span class="badge badge-danger"><i class="bi bi-x-circle"></i> Cancelled</span>';
      else if (t.status === 'issue_reported') {
        statusBadge = '<span class="badge badge-danger"><i class="bi bi-exclamation-triangle-fill"></i> Issue Reported</span>';
     }

      const itemsSummary = (t.items || []).map(i => `<strong>${Utils.escapeHtml(i.product_name || 'Item')}</strong> &times; ${i.quantity}`).join('<br>');

      const canReceive = isPending && (role === 'admin' || userBranch === t.to_branch_id);
      const canCancel = isPending && (role === 'admin' || userBranch === t.from_branch_id || userBranch === t.to_branch_id);

      return `
        <tr>
          <td>
            <strong>TRF-${t.id.slice(0, 8).toUpperCase()}</strong>
            <div style="font-size:0.75rem; color:var(--text-muted);">${new Date(t.created_at).toLocaleString()}</div>
          </td>
          <td>
            <div style="font-weight:600; color:#0284c7;"><i class="bi bi-box-arrow-up-right"></i> ${Utils.escapeHtml(t.from_branch_name || `Branch ${t.from_branch_id}`)}</div>
            <div style="font-size:0.75rem; color:var(--text-muted);">By: ${Utils.escapeHtml(t.created_by || 'Staff')}</div>
          </td>
          <td>
            <div style="font-weight:600; color:#166534;"><i class="bi bi-box-arrow-in-down-left"></i> ${Utils.escapeHtml(t.to_branch_name || `Branch ${t.to_branch_id}`)}</div>
            ${t.received_by ? `<div style="font-size:0.75rem; color:var(--text-muted);">Received By: ${Utils.escapeHtml(t.received_by)}</div>` : ''}
          </td>
          <td style="font-size:0.85rem;">
            ${itemsSummary || 'No items'}
            ${t.notes ? `<div style="font-size:0.75rem; color:var(--text-muted); margin-top:2px;"><em>Note: ${Utils.escapeHtml(t.notes)}</em></div>` : ''}
          </td>
          <td>${statusBadge}</td>
          <td class="text-right">
            <div style="display:flex; gap:6px; justify-content:flex-end;">
              <button class="btn btn-sm btn-outline" data-action="print" data-id="${t.id}" title="Print">
                <i class="bi bi-printer"></i>
              </button>
              ${canReceive ? `
                <button class="btn btn-sm btn-success" data-action="receive" data-id="${t.id}">
                  <i class="bi bi-box-arrow-in-down"></i> Receive
                </button>
              ` : ''}
              ${canCancel ? `
                <button class="btn btn-sm btn-danger" data-action="cancel" data-id="${t.id}">
                  <i class="bi bi-x-circle"></i> Cancel
                </button>
              ` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');

    container.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Transfer # / Date</th>
            <th>Source Branch</th>
            <th>Destination Branch</th>
            <th>Transferred Items &amp; Qty</th>
            <th>Status</th>
            <th class="text-right">Actions</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  },

  showNewTransferModal() {
    const role = (typeof currentUser !== 'undefined' && currentUser?.role) || localStorage.getItem('userRole') || 'staff';
    const userBranch = (typeof currentUser !== 'undefined' && currentUser?.branch_id) || parseInt(localStorage.getItem('userBranchId') || '1', 10);

    const fromBranchSelect = role === 'admin'
      ? `<select id="modalFromBranch" class="form-control">
          <option value="1" ${userBranch === 1 ? 'selected' : ''}>Branch 1 (Nairobi - KPCU Godowns)</option>
          <option value="2" ${userBranch === 2 ? 'selected' : ''}>Branch 2</option>
        </select>`
      : `<input type="hidden" id="modalFromBranch" value="${userBranch}" />
         <div class="form-control" style="background:var(--bg-body); font-weight:600; border-color:transparent;">
           Branch ${userBranch} (${userBranch === 1 ? 'Nairobi - KPCU Godowns' : 'Branch 2'})
         </div>`;

    const destDefault = userBranch === 1 ? 2 : 1;

    Utils.showModal({
      title: '<i class="bi bi-truck" style="color:var(--primary);"></i> Initiate Stock Transfer',
      size: 'large',
      content: `
        <div style="padding:10px 0;">
          <div style="display:flex; gap:16px; margin-bottom:16px;">
            <div class="form-group" style="flex:1;">
              <label class="form-label">Source Branch (Origin) *</label>
              ${fromBranchSelect}
            </div>
            <div class="form-group" style="flex:1;">
              <label class="form-label">Destination Branch *</label>
              <select id="modalToBranch" class="form-control">
                <option value="1" ${destDefault === 1 ? 'selected' : ''}>Branch 1 (Nairobi - KPCU Godowns)</option>
                <option value="2" ${destDefault === 2 ? 'selected' : ''}>Branch 2</option>
              </select>
            </div>
          </div>

          <div class="form-group" style="margin-bottom:16px;">
            <label class="form-label">Transfer Reason / Notes</label>
            <input id="modalTransferNotes" class="form-control" placeholder="e.g. Stock replenishment..." />
          </div>

          <div style="border-top:1px solid var(--border); padding-top:14px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
              <label style="font-weight:700; color:var(--text-main);">Items to Transfer</label>
              <button type="button" class="btn btn-sm btn-outline" id="btnAddAnotherItem">
                <i class="bi bi-plus-lg"></i> Add Another Item
              </button>
            </div>
            <div id="transferItemsRows" style="display:flex; flex-direction:column; gap:10px;"></div>
          </div>
        </div>
      `,
      footer: `
        <button class="btn btn-secondary" onclick="document.querySelector('.modal-overlay')?.remove()">Cancel</button>
        <button class="btn btn-primary" id="submitTransferBtn"><i class="bi bi-printer"></i> Dispatch &amp; Print Transfer</button>
      `
    });

    document.getElementById('btnAddAnotherItem')?.addEventListener('click', () => this.addItemRow());
    this.addItemRow();

    document.getElementById('submitTransferBtn')?.addEventListener('click', async (e) => {
      const btn = e.target;
      const fromBranch = parseInt(document.getElementById('modalFromBranch')?.value || userBranch, 10);
      const toBranch = parseInt(document.getElementById('modalToBranch')?.value, 10);
      const notes = document.getElementById('modalTransferNotes')?.value.trim();

      if (fromBranch === toBranch) {
        return Utils.toast('Source and destination branches cannot be the same', 'warning');
      }

      const rows = document.querySelectorAll('.transfer-item-row');
      const items = [];
      for (const r of rows) {
        const prodId = r.querySelector('.transfer-prod-id')?.value;
        const qty = parseFloat(r.querySelector('.transfer-qty-input')?.value || 0);
        const condition = r.querySelector('.transfer-condition-select')?.value || 'Open';
        if (!prodId) continue;
        if (qty <= 0) return Utils.toast('Transfer quantity must be greater than 0', 'warning');
        items.push({ product_id: prodId, quantity: qty, condition });
      }

      if (!items.length) return Utils.toast('Please select at least one item to transfer', 'warning');

      btn.innerHTML = '<span class="spinner"></span> Processing...';
      btn.disabled = true;

      try {
        const createdTransfer = await DB._fetch('/api/transfers', {
          method: 'POST',
          body: JSON.stringify({ from_branch_id: fromBranch, to_branch_id: toBranch, notes, items })
        });

        document.querySelector('.modal-overlay')?.remove();
        Utils.toast('Stock transfer initiated — printing transfer document...', 'success');

        // Print the physical transfer document immediately on initiation
        Utils.printHTML(
          Utils.generateTransferNoteHTML(createdTransfer, 2),
          `Transfer_${(createdTransfer.id || '').slice(0, 8)}`
        );

        await this.load();
      } catch (error) {
        Utils.toast(error.message, 'danger');
        btn.innerHTML = '<i class="bi bi-printer"></i> Dispatch & Print Transfer';
        btn.disabled = false;
      }
    });
  },

  addItemRow() {
    const container = document.getElementById('transferItemsRows');
    if (!container) return;

    const row = document.createElement('div');
    row.className = 'transfer-item-row';
    row.style.cssText = 'display:flex; gap:10px; align-items:center; background:var(--bg-body); padding:10px 12px; border-radius:8px; border:1px solid var(--border);';

    row.innerHTML = `
      <div style="flex:3; position:relative;">
        <input type="hidden" class="transfer-prod-id" />
        <input type="text" class="form-control transfer-prod-search" autocomplete="off" placeholder="Type product name or barcode..." />
        <div class="transfer-prod-suggestions" style="
          display:none; position:absolute; top:100%; left:0; right:0; z-index:60;
          background:var(--bg-card,#fff); border:1px solid var(--border,#cbd5e1);
          border-radius:6px; box-shadow:0 8px 20px rgba(0,0,0,0.12);
          max-height:220px; overflow-y:auto; margin-top:2px;
        "></div>
      </div>
      <div style="flex:1; min-width:80px;">
        <input type="number" min="0.1" step="any" class="form-control transfer-qty-input" placeholder="Qty" />
      </div>
      <div style="flex:1; min-width:100px;">
        <select class="form-control transfer-condition-select">
          <option value="Open" selected>Open</option>
          <option value="Closed">Closed</option>
        </select>
      </div>
      <div>
        <button type="button" class="btn btn-danger btn-sm btn-remove-row">
          <i class="bi bi-trash"></i>
        </button>
      </div>
    `;

    const searchInp = row.querySelector('.transfer-prod-search');
    const hiddenId = row.querySelector('.transfer-prod-id');
    const box = row.querySelector('.transfer-prod-suggestions');

    searchInp.addEventListener('input', () => {
      hiddenId.value = '';
      const q = searchInp.value.toLowerCase().trim();
      if (!q) {
        box.style.display = 'none';
        return;
      }

      const matches = (this.products || []).filter(p =>
        (p.name || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q)
      ).slice(0, 15);

      if (!matches.length) {
        box.innerHTML = '<div style="padding:8px 12px; font-size:0.82rem; color:var(--text-muted);">No matching products</div>';
      } else {
        box.innerHTML = matches.map(p => `
          <div class="prod-pick-item" data-id="${p.id}" data-name="${Utils.escapeHtml(p.name)}" style="padding:8px 12px; border-bottom:1px solid #f1f5f9; cursor:pointer; font-size:0.85rem;">
            <strong>${Utils.escapeHtml(p.name)}</strong>
            <span style="color:var(--text-muted); font-size:0.78rem; margin-left:6px;">Avail: ${p.stock || 0}</span>
          </div>
        `).join('');
      }
      box.style.display = 'block';

      box.querySelectorAll('.prod-pick-item').forEach(el => {
        el.addEventListener('click', () => {
          hiddenId.value = el.dataset.id;
          searchInp.value = el.dataset.name;
          box.style.display = 'none';
        });
      });
    });

    row.querySelector('.btn-remove-row').addEventListener('click', () => row.remove());
    container.appendChild(row);
  },

  receiveTransfer(id) {
  const t = this.transfers.find(item => item.id === id);
  if (!t) return Utils.toast('Transfer not found', 'danger');

  const items = t.items || [];
  const { close } = Utils.showModal({
    title: `<i class="bi bi-box-arrow-in-down" style="color:var(--success);"></i> Verify &amp; Receive — TRF-${t.id.slice(0, 8).toUpperCase()}`,
    content: `
      <p style="font-size:0.85rem; color:var(--text-muted); margin-bottom:12px;">
        Check off each item you have physically received in good condition. If any item is missing or damaged, leave it unchecked and report an issue to the sender.
      </p>
      <div id="receiveChecklist" style="display:flex; flex-direction:column; gap:8px; margin-bottom:14px;">
        ${items.map((it, idx) => `
          <label style="display:flex; justify-content:space-between; align-items:center; padding:10px 12px; background:var(--bg-body); border:1px solid var(--border); border-radius:8px; cursor:pointer;">
            <span style="display:flex; align-items:center; gap:10px;">
              <input type="checkbox" class="rcv-item-cb" data-idx="${idx}" />
              <strong>${Utils.escapeHtml(it.product_name || 'Item')}</strong>
            </span>
            <span class="badge badge-neutral">Qty: ${it.quantity}</span>
          </label>
        `).join('')}
      </div>
      <div class="form-group" style="margin-bottom:0;">
        <label class="form-label">Issue / Discrepancy Note (only if there is a problem)</label>
        <textarea id="rcvIssueNote" class="form-control" rows="2" placeholder="e.g. 2 couplers missing or damaged in transit..."></textarea>
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" id="btnCancelRcv">Cancel</button>
      <button class="btn btn-danger" id="btnReportRcvIssue"><i class="bi bi-exclamation-triangle"></i> Report Issue to Sender</button>
      <button class="btn btn-success" id="btnConfirmRcvAll" disabled><i class="bi bi-check-circle"></i> Receive All &amp; Add Stock</button>
    `
  });

  const checkboxes = document.querySelectorAll('.rcv-item-cb');
  const btnConfirm = document.getElementById('btnConfirmRcvAll');

  const syncConfirmState = () => {
    const allChecked = checkboxes.length > 0 && Array.from(checkboxes).every(cb => cb.checked);
    btnConfirm.disabled = !allChecked;
  };

  checkboxes.forEach(cb => cb.addEventListener('change', syncConfirmState));
  document.getElementById('btnCancelRcv').addEventListener('click', close);

  document.getElementById('btnReportRcvIssue').addEventListener('click', async () => {
    const issue_note = document.getElementById('rcvIssueNote').value.trim();
    if (!issue_note) return Utils.toast('Please describe the missing or damaged items first.', 'warning');

    try {
      await DB._fetch(`/api/transfers/${id}/report-issue`, {
        method: 'PUT',
        body: JSON.stringify({ issue_note })
      });
      close();
      Utils.toast('Issue alert sent to the sender. Stock was not added.', 'warning');
      this.load();
    } catch (e) {
      Utils.toast(e.message, 'danger');
    }
  });

  btnConfirm.addEventListener('click', async () => {
    try {
      await DB._fetch(`/api/transfers/${id}/receive`, { method: 'PUT' });
      close();
      Utils.toast('All items verified, received, and added to stock!', 'success');
      this.load();
    } catch (e) {
      Utils.toast(e.message, 'danger');
    }
  });
},

  async cancelTransfer(id) {
    if (!confirm('Cancel this transfer and return items to source branch?')) return;
    try {
      await DB._fetch(`/api/transfers/${id}/cancel`, { method: 'PUT' });
      Utils.toast('Transfer cancelled and stock refunded', 'warning');
      this.load();
    } catch (e) {
      Utils.toast(e.message, 'danger');
    }
  },

  printVoucher(id) {
    const t = this.transfers.find(item => item.id === id);
    if (!t) return Utils.toast('Transfer details not found', 'danger');
    Utils.printHTML(Utils.generateTransferNoteHTML(t, 2), `Transfer_${t.id.slice(0, 8)}`);
  }
};

window.Transfers = Transfers;