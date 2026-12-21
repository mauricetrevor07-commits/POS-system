/**
 * Admin Payments Module
 * Handles Pending Payment Approvals and Credit Alerts.
 */
const AdminPayments = {
  payments: [],
  creditAlerts: null,
  activeTab: 'pending', // 'pending' or 'credit'

  /**
   * Entry point. Fetches the HTML template and injects it, then loads data.
   */
  async render() {
    const container = document.getElementById('page-content');
    container.innerHTML = '<div style="padding:40px; text-align:center;">Loading...</div>';

    try {
      const response = await fetch('/templates/pending-payments.html');
      if (!response.ok) throw new Error('Template not found');
      
      container.innerHTML = await response.text();

      document.getElementById('btnRefreshPayments')?.addEventListener('click', () => this.refresh());
      document.getElementById('tabPendingBtn')?.addEventListener('click', () => this.switchTab('pending'));
      document.getElementById('tabCreditBtn')?.addEventListener('click', () => this.switchTab('credit'));


      // Apply the correct tab styling and render the active tab content
      this.switchTab(this.activeTab);

    } catch (error) {
      console.error('Failed to render AdminPayments:', error);
      container.innerHTML = `<p style="color: var(--danger); padding:20px;">Failed to load credit alerts: ${error.message}</p>`;
    }
  },

  /**
   * Fetches data from the backend and updates the views.
   */
  async refresh() {
    // Show loading state in the tab content area
    const content = document.getElementById('adminPaymentsTabContent');
    if (content) content.innerHTML = '<div class="loading-spinner"></div>';

    // Fetch both endpoints concurrently for speed
    await Promise.all([this.loadPending(), this.loadCreditAlerts()]);
    
    // Re-render the currently active tab
    this.renderCurrentTab();
  },

  /**
   * Switches between 'pending' and 'credit' tabs.
   */
  switchTab(tab) {
    this.activeTab = tab;
    
    // Update button styles
    const pendingBtn = document.getElementById('tabPendingBtn');
    const creditBtn = document.getElementById('tabCreditBtn');

    if (pendingBtn && creditBtn) {
      pendingBtn.className = tab === 'pending' ? 'btn btn-primary' : 'btn btn-outline';
      creditBtn.className = tab === 'credit' ? 'btn btn-primary' : 'btn btn-outline';
    }

    // Load fresh data for the tab
    this.refresh();
  },

  /**
   * API Call: Load pending payments.
   */
  async loadPending() {
    try {
      this.payments = await DB._fetch('/api/payments/pending');
      
      const badge = document.getElementById('pendingCountBadge');
      if (badge) badge.textContent = this.payments.length;
    } catch (e) {
      console.error('Failed to load pending payments:', e);
      Utils.toast('Failed to load pending payments', 'danger');
    }
  },

  /**
   * API Call: Load credit alerts and update the alert banner.
   */
  async loadCreditAlerts() {
    try {
      this.creditAlerts = await DB._fetch('/api/payments/credit-alerts');
      const banner = document.getElementById('creditAlertBanner');
      const overdueBadge = document.getElementById('creditOverdueBadge');

      if (!banner) return;

      // Handle Overdue Alerts
      if (this.creditAlerts?.overdue_count > 0) {
        if (overdueBadge) {
          overdueBadge.textContent = `${this.creditAlerts.overdue_count} Overdue`;
          overdueBadge.style.display = 'inline-block';
        }
        
        banner.style.display = 'block';
        banner.innerHTML = `
          <div style="background:#fef2f2; border:1px solid #f87171; border-radius:8px; padding:14px 18px; display:flex; align-items:center; justify-content:space-between; color:#991b1b;">
            <div style="display:flex; align-items:center; gap:12px;">
              <i class="bi bi-exclamation-octagon-fill" style="font-size:1.6rem; color:#dc2626;"></i>
              <div>
                <strong style="font-size:1rem;">Credit Payment Alert: ${this.creditAlerts.overdue_count} sale(s) have passed their due date!</strong>
                <div style="font-size:0.85rem; color:#b91c1c; margin-top:2px;">Immediate follow-up required with customers. Click tab to review and record settlements.</div>
              </div>
            </div>
            <button class="btn btn-sm btn-danger" id="btnViewOverdue">View Credit Due</button>
          </div>
        `;
        
        // Bind event listener properly
        document.getElementById('btnViewOverdue')?.addEventListener('click', () => this.switchTab('credit'));

      } 
      // Handle Due Today Alerts
      else if (this.creditAlerts?.due_today_count > 0) {
        banner.style.display = 'block';
        banner.innerHTML = `
          <div style="background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:12px 18px; display:flex; align-items:center; justify-content:space-between; color:#92400e;">
            <div style="display:flex; align-items:center; gap:12px;">
              <i class="bi bi-clock-history" style="font-size:1.4rem; color:#d97706;"></i>
              <div><strong>${this.creditAlerts.due_today_count} Credit Sale(s) are due TODAY.</strong></div>
            </div>
            <button class="btn btn-sm btn-warning" id="btnViewDueToday">View</button>
          </div>
        `;
        
        // Bind event listener properly
        document.getElementById('btnViewDueToday')?.addEventListener('click', () => this.switchTab('credit'));
      } 
      // No alerts
      else {
        banner.style.display = 'none';
      }
    } catch (e) {
      console.error('Failed to load credit alerts:', e);
    }
  },

  /**
   * Delegates rendering to the correct tab function.
   */
  renderCurrentTab() {
    const content = document.getElementById('adminPaymentsTabContent');
    if (!content) return;

    if (this.activeTab === 'pending') {
      this.renderPendingTab(content);
    } else {
      this.renderCreditTab(content);
    }
  },

  /**
   * Renders the Pending Payments tab using <template> tags.
   */
  renderPendingTab(container) {
    let totalPendingAmount = 0;
    this.payments.forEach(p => totalPendingAmount += parseFloat(p.total || 0));

    // Setup the layout
    container.innerHTML = `
      <div class="card no-print" style="margin-bottom:16px;">
        <div class="card-body" style="padding:14px 20px; display:flex; justify-content:space-between; align-items:center;">
          <div style="font-size:0.95rem; font-weight:600; color:var(--primary);">
            <strong>${this.payments.length}</strong> Pending Orders (Total: <strong>KES ${Utils.formatCurrency(totalPendingAmount)}</strong>)
          </div>
        </div>
      </div>
      <div class="card"><div class="card-body" id="pendingListContainer" style="padding:0;"></div></div>
    `;

    const listContainer = document.getElementById('pendingListContainer');
    
    if (this.payments.length === 0) {
      listContainer.innerHTML = `
        <div style="padding:40px; text-align:center; color:#64748b;">
          <i class="bi bi-check-circle" style="font-size:2.5rem; color:var(--success); display:block; margin-bottom:8px;"></i>
          All payments have been reviewed and approved. No pending sales!
        </div>`;
      return;
    }

    const template = document.getElementById('tpl-pending-row');
    const fragment = document.createDocumentFragment();

    this.payments.forEach(p => {
      const clone = template.content.cloneNode(true);
      
      // Populate text securely
      clone.querySelector('.data-sale-id').textContent = `Sale #${p.id.slice(0, 8).toUpperCase()}`;
      clone.querySelector('.data-branch').textContent = p.branch_name || `Branch ${p.branch_id || 1}`;
      clone.querySelector('.data-time').textContent = new Date(p.timestamp).toLocaleString();
      clone.querySelector('.data-customer').textContent = p.customer_name || 'Walk-in Customer';
      
      const itemsStr = (p.items || []).map(i => `${i.productname} (x${i.quantity})`).join(', ');
      clone.querySelector('.data-items').textContent = itemsStr || 'No items listed';
      clone.querySelector('.data-method').textContent = (p.paymentMethod || 'Mobile Money').toUpperCase();
      clone.querySelector('.data-ref').textContent = p.payment_reference || 'N/A';
      clone.querySelector('.data-total').textContent = `KES ${Utils.formatCurrency(p.total)}`;

      // Bind events via addEventListener (No more inline onclick)
      clone.querySelector('.btn-approve').addEventListener('click', () => this.approve(p.id));
      clone.querySelector('.btn-reject').addEventListener('click', () => this.reject(p.id));
      clone.querySelector('.btn-print').addEventListener('click', () => Utils.showPrintDialog(p));

      fragment.appendChild(clone);
    });

    listContainer.appendChild(fragment);
  },

  /**
   * Renders the Credit Alerts tab using <template> tags.
   */
  renderCreditTab(container) {
    if (!this.creditAlerts?.all?.length) {
      container.innerHTML = `
        <div class="card">
          <div class="card-body" style="padding:40px; text-align:center; color:#64748b;">
            <i class="bi bi-check2-all" style="font-size:3rem; color:var(--success); display:block; margin-bottom:10px;"></i>
            <h3>No Outstanding Credit Sales</h3>
            <p>All credit sales have either been paid or none are due at this time.</p>
          </div>
        </div>`;
      return;
    }

    // Setup the table layout
    container.innerHTML = `
      <div class="card">
        <div class="card-body" style="padding:0; overflow-x:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Sale ID & Branch</th>
                <th>Customer & Contact</th>
                <th>Credit Terms & Due Date</th>
                <th>Due Status</th>
                <th class="text-right">Amount (KES)</th>
                <th class="text-right">Actions</th>
              </tr>
            </thead>
            <tbody id="creditListContainer"></tbody>
          </table>
        </div>
      </div>
    `;

    const listContainer = document.getElementById('creditListContainer');
    const template = document.getElementById('tpl-credit-row');
    const fragment = document.createDocumentFragment();

    this.creditAlerts.all.forEach(sale => {
      const clone = template.content.cloneNode(true);
      const tr = clone.querySelector('tr');
      
      clone.querySelector('.data-sale-id').textContent = `Sale #${sale.id.slice(0, 8).toUpperCase()}`;
      clone.querySelector('.data-time').textContent = new Date(sale.timestamp).toLocaleString();
      clone.querySelector('.data-branch').innerHTML = `<i class="bi bi-geo-alt"></i> ${Utils.escapeHtml(sale.branch_name || `Branch ${sale.branch_id}`)}`;
      
      clone.querySelector('.data-customer').textContent = sale.customer_name || 'Walk-in Customer';
      if (sale.customer_phone) {
        clone.querySelector('.data-contact').innerHTML = `<i class="bi bi-telephone"></i> <a href="tel:${Utils.escapeHtml(sale.customer_phone)}">${Utils.escapeHtml(sale.customer_phone)}</a>`;
      } else if (sale.customer_kra_pin) {
        clone.querySelector('.data-contact').textContent = `PIN: ${sale.customer_kra_pin}`;
      }

      clone.querySelector('.data-terms').textContent = sale.credit_terms || 'Standard Credit';
      clone.querySelector('.data-due-date').innerHTML = `Due Date: <strong>${sale.due_date ? new Date(sale.due_date).toLocaleDateString() : 'Not Set'}</strong>`;
      
      // Status Badge Logic
      let statusBadge = '<span class="badge badge-secondary">Upcoming</span>';
      if (sale.alert_level === 'overdue') {
        statusBadge = `<span class="badge badge-danger" style="background:#ef4444; color:#fff; font-weight:700;"><i class="bi bi-exclamation-diamond-fill"></i> OVERDUE (${Math.abs(Math.floor(sale.days_until_due))} days)</span>`;
        tr.style.background = '#fff5f5';
      } else if (sale.alert_level === 'due_today') {
        statusBadge = '<span class="badge badge-warning" style="background:#f59e0b; color:#fff; font-weight:700;"><i class="bi bi-clock-fill"></i> DUE TODAY</span>';
        tr.style.background = '#fffbeb';
      }
      
      clone.querySelector('.data-status').innerHTML = statusBadge;
      clone.querySelector('.data-total').textContent = `KES ${Utils.formatCurrency(sale.total)}`;

      // Bind events
      clone.querySelector('.btn-settle').addEventListener('click', () => this.showSettleModal(sale.id, sale.customer_name || 'Customer', sale.total));
      clone.querySelector('.btn-print').addEventListener('click', () => Utils.showPrintDialog(sale));

      fragment.appendChild(clone);
    });

    listContainer.appendChild(fragment);
  },

  /**
   * Shows a modal to confirm settling a credit sale.
   */
  showSettleModal(saleId, customerName, amount) {
    const content = `
      <div style="padding:10px 0;">
        <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:8px; padding:14px; margin-bottom:16px;">
          <div style="font-size:0.85rem; color:#166534;">Settle Credit Sale</div>
          <div style="font-size:1.2rem; font-weight:700; color:#15803d; margin-top:2px;">Customer: ${Utils.escapeHtml(customerName)}</div>
          <div style="font-size:1rem; font-weight:600; color:#166534; margin-top:4px;">Total Amount: KES ${Utils.formatCurrency(amount)}</div>
        </div>
        <div class="form-group">
          <label style="font-weight:600; margin-bottom:4px; display:block;">Payment / Settlement Reference *</label>
          <input id="settlePaymentRef" class="form-control" placeholder="e.g. MPESA Ref / Bank Cheque No. / Cash Receipt" value="SETTLED-MPESA-${new Date().toISOString().slice(0,10)}" />
          <small style="color:#64748b; font-size:0.75rem;">This reference will be permanently recorded against this sale invoice.</small>
        </div>
      </div>
    `;

    const { close } = Utils.showModal({
      title: '<i class="bi bi-cash-coin" style="color:#16a34a;"></i> Settle Credit Payment',
      content,
      footer: `
        <button class="btn btn-outline" id="btnCancelSettle">Cancel</button>
        <button class="btn btn-success" id="confirmSettleCreditBtn"><i class="bi bi-check-circle"></i> Confirm Full Payment</button>
      `
    });

    document.getElementById('btnCancelSettle')?.addEventListener('click', () =>
  {
    document.querySelector('.modal-overlay')?.remove();
  });
    document.getElementById('confirmSettleCreditBtn')?.addEventListener('click', async () => {
      const ref = document.getElementById('settlePaymentRef')?.value.trim();
      if (!ref) return Utils.toast('Payment Reference is required to settle credit', 'warning');

      try {
        await DB._fetch(`/api/sales/${saleId}/settle-credit`, {
          method: 'PUT',
          body: JSON.stringify({ payment_reference: ref })
        });
        Utils.toast('Credit sale settled and marked paid successfully', 'success');
        close();
        this.refresh();
      } catch (e) {
        Utils.toast(e.message, 'danger');
      }
    });
  },

  /**
   * Action: Reject a pending payment.
   */
  async reject(saleId) {
    if (!confirm('Reject this sale and payment reference?')) return;
    try {
      await DB._fetch(`/api/payments/${saleId}/reject`, { method: 'PUT' });
      Utils.toast('Sale and payment rejected', 'warning');
      this.refresh();
    } catch (e) {
      Utils.toast(e.message, 'danger');
    }
  },

  approve(saleId) {
    const sale = this.payments.find(p => p.id === saleId);
    if (!sale) return;

    const total = parseFloat(sale.total || 0);
    const defaultMethod = sale.paymentmethod || sale.paymentMethod || 'cash';
    const initCash = defaultMethod === 'mobile_money' ? 0 : (parseFloat(sale.cash_amount) || total);
    let currentMpesaAmt = defaultMethod === 'cash' ? 0 : (parseFloat(sale.mpesa_amount) || (defaultMethod === 'mobile_money' ? total : 0));
    let stkReceipt = sale.payment_reference || null;

    const { close } = Utils.showModal({
      title: `<i class="bi bi-cash-coin" style="color:var(--success);"></i> Confirm Payment — Order #${sale.id.slice(0, 8).toUpperCase()}`,
      content: `
        <div style="background:var(--bg-body); padding:12px 14px; border-radius:8px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center;">
          <div>
            <strong>${Utils.escapeHtml(sale.customer_name || 'Walk-in Customer')}</strong>
            <div style="font-size:0.8rem; color:var(--text-muted);">Order Total (Incl. 16% VAT)</div>
          </div>
          <div style="font-size:1.45rem; font-weight:800; color:var(--primary);">KES ${Utils.formatCurrency(total)}</div>
        </div>

        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">Payment Mode</label>
          <select id="cashierPayMode" class="form-control">
            <option value="cash" ${defaultMethod === 'cash' ? 'selected' : ''}>Cash Only</option>
            <option value="mobile_money" ${defaultMethod === 'mobile_money' ? 'selected' : ''}>M-Pesa Only</option>
            <option value="split" ${defaultMethod === 'split' ? 'selected' : ''}>Split (Cash + M-Pesa)</option>
          </select>
        </div>

        <div id="cashierCashFields" style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:12px;">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Cash Applied (KES)</label>
            <input type="number" id="cashierCashApplied" class="form-control" value="${initCash}" step="any" />
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Cash Tendered by Customer</label>
            <input type="number" id="cashierCashTendered" class="form-control" value="${initCash}" step="any" />
          </div>
        </div>

        <div id="cashierMpesaFields" style="background:#f0fdf4; border:1px solid #bbf7d0; padding:10px 12px; border-radius:8px; margin-bottom:12px;">
          <div style="display:flex; justify-content: sapce-between; align-items: center; margin-bottom:8px;">
            <span style = "font-size: 0.82rem; font-weight: 700; color:#166534;">M-PESA amount deducted:</span>
            <strong id="cashierMpesaDisplay" style="font-size: 1.05rem; color: #15803d;">KES 0.00</strong>
          </div>
          <input type="text" id="cashierMpesaRef" class="form-control" value="${Utils.escapeHtml(sale.payment_reference || '')}" placeholder="M-Pesa Transaction Code (e.g. SJK82910PL)" />
        </div>

        <div style="display:flex; justify-content:space-between; font-weight:700; font-size:1rem; padding:8px 12px; background:#fefce8; border-radius:6px;">
          <span>Change Due to Customer:</span>
          <span id="cashierChangeDisplay" style="color:#166534;">KES 0.00</span>
        </div>
      `,
      footer: `
        <button class="btn btn-secondary" id="btnCancelCashierModal">Cancel</button>
        <button class="btn btn-success" id="btnConfirmAndPrintReceipt">
          <i class="bi bi-printer"></i> Confirm Payment &amp; Print Receipt
        </button>
      `
    });

    const modeSel = document.getElementById('cashierPayMode');
    const cashFields = document.getElementById('cashierCashFields');
    const mpesaFields = document.getElementById('cashierMpesaFields');
    const cashApplied = document.getElementById('cashierCashApplied');
    const cashTendered = document.getElementById('cashierCashTendered');
    const mpesaAmt = document.getElementById('cashierMpesaAmt');
    const changeEl = document.getElementById('cashierChangeDisplay');

    const syncUI = () => {
      const m = modeSel.value;
      cashFields.style.display = m === 'mobile_money' ? 'none' : 'grid';
      mpesaFields.style.display = m === 'cash' ? 'none' : 'block';
      if (m === 'cash') { cashApplied.value = total; mpesaAmt.value = 0; }
      if (m === 'mobile_money') { cashApplied.value = 0; cashTendered.value = 0; mpesaAmt.value = total; }
      recalcChange();
    };

    const recalcChange = () => {
      const cApp = parseFloat(cashApplied.value) || 0;
      const cTend = parseFloat(cashTendered.value) || 0;
      const chg = Math.max(0, cTend - cApp);
      changeEl.textContent = `KES ${Utils.formatCurrency(chg)}`;
    };

    modeSel.addEventListener('change', syncUI);
    cashApplied.addEventListener('input', () => {
      if (modeSel.value === 'split') {
        mpesaAmt.value = Math.max(0, Math.round((total - (parseFloat(cashApplied.value) || 0)) * 100) / 100);
      }
      recalcChange();
    });
    cashTendered.addEventListener('input', recalcChange);
    syncUI();

    document.getElementById('btnCashierStkDemo')?.addEventListener('click', async (e) => {
      const phone = document.getElementById('cashierStkPhone').value.trim();
      const amt = parseFloat(mpesaAmt.value) || 0;
      if (!phone || amt <= 0) return Utils.toast('Enter phone number and M-Pesa amount', 'warning');
      e.target.disabled = true;
      try {
        const res = await DB._fetch('/api/payments/mpesa-stk-demo', {
          method: 'POST',
          body: JSON.stringify({ phone, amount: amt })
        });
        Utils.toast(res.CustomerMessage, 'success');
        document.getElementById('cashierMpesaRef').value = res.simulated_receipt;
      } catch (err) {
        Utils.toast(err.message, 'danger');
      } finally {
        e.target.disabled = false;
      }
    });

    document.getElementById('btnCancelCashierModal').addEventListener('click', close);

    document.getElementById('btnConfirmAndPrintReceipt').addEventListener('click', async (e) => {
      const btn = e.target;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> Confirming...';

      try {
        const res = await DB._fetch(`/api/payments/${saleId}/approve`, {
          method: 'PUT',
          body: JSON.stringify({
            paymentMethod: modeSel.value,
            cash_amount: parseFloat(cashApplied.value) || 0,
            mpesa_amount: parseFloat(mpesaAmt.value) || 0,
            cash_tendered: parseFloat(cashTendered.value) || 0,
            payment_reference: document.getElementById('cashierMpesaRef')?.value.trim() || null
          })
        });

        close();
        Utils.toast('Payment confirmed & stock updated!', 'success');
        this.refresh();

        // Automatically print the 80mm Thermal Tax Invoice / Sale Receipt
        if (res.sale) {
          PrintDocs.printThermalInvoice(res.sale);
        }
      } catch (err) {
        Utils.toast(err.message, 'danger');
        btn.disabled = false;
        btn.innerHTML = '<i class="bi bi-printer"></i> Confirm Payment & Print Receipt';
      }
    });
  },
};

// Expose to global window so app.js can access it
window.AdminPayments = AdminPayments;